// API de TikZone en Cloudflare (Pages Functions + base de datos D1). Encendida 24/7 y sin servidor propio.
// Solo usa lo estándar de la web (fetch, WebCrypto), así que también corre en Node para las pruebas
// (scripts/nube-local.mjs y scripts/prueba-nube.mjs).
//
// Cuentas:
//   - Registro con correo + contraseña → código de 6 dígitos al correo (Resend) → cuenta confirmada.
//   - Entrar con Google o Discord (OAuth). En la app: la app abre el navegador con un «sid» aleatorio y pregunta a
//     /api/google/app hasta que el usuario termina en Google.
//   - Olvidé mi contraseña: código al correo y contraseña nueva.
// VIP:
//   - Suscripción mensual de PayPal al precio de PRICE. La web manda el subscriptionID; el servidor NO se fía: lo pide a
//     PayPal con su secreto y comprueba plan, estado y dueño. Los webhooks (firma comprobada con PayPal)
//     renuevan, cancelan o suspenden.
//   - La app recibe una licencia firmada con Ed25519 (3 días, se renueva sola). La clave pública está en
//     la app (electron/licenseKey.cjs); sin la privada nadie puede fabricar una licencia.
//   - Las sesiones de la web y del panel de admin se firman aparte, con WEB_TOKEN_SECRET (HMAC, solo en Cloudflare).
//   - Los códigos de acceso (TZ-XXXXX-…) los crea el servidor desde el panel de admin y se guardan cifrados (hash).
//
// Variables (Cloudflare → tu proyecto de Pages → Settings → Variables and Secrets). Ver nube/README.md.

// Precio del VIP al mes: el ÚNICO sitio donde se cambia. De aquí salen el plan de PayPal (al cambiarlo, el
// servidor crea solo un plan nuevo con este precio) y todos los textos de precio de la web (/api/precio).
export const PRICE = { amount: 5, currency: 'USD' };
// Prueba gratis: días con todo incluido antes del primer cobro (0 = sin prueba). PayPal no cobra nada hasta que
// terminan; si la persona cancela antes, no paga. Una sola prueba por cuenta y por cuenta de PayPal (tabla pruebas).
export const TRIAL_DAYS = 7;
const TRIAL_GRACE_MS = 864e5; // margen tras el fin de la prueba mientras PayPal hace el primer cobro
const APP_LICENSE_DAYS = 3;
const WEB_TOKEN_DAYS = 7;
const GRACE_MS = 2 * 864e5; // margen tras la fecha de cobro por si PayPal tarda
const CODE_MIN = 15; // validez de los códigos por correo
// Clave pública de las licencias (la misma que lleva la app). La privada se pega como secreto en Cloudflare.
const PUBLIC_X = 'gjogeLYyaRVdFDN-9PnxtAPS8zDKgdQonoV6HZf36n8';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS usuarios (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, hash TEXT, google TEXT UNIQUE,
     verificado INTEGER NOT NULL DEFAULT 0, creado INTEGER NOT NULL, vip_hasta INTEGER NOT NULL DEFAULT 0, vip_src TEXT,
     sub_id TEXT, sub_estado TEXT)`,
  'CREATE TABLE IF NOT EXISTS codigos (email TEXT NOT NULL, tipo TEXT NOT NULL, hash TEXT NOT NULL, expira INTEGER NOT NULL, intentos INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, tipo))',
  'CREATE TABLE IF NOT EXISTS subs (id TEXT PRIMARY KEY, uid TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS enlaces (sid TEXT PRIMARY KEY, uid TEXT NOT NULL, expira INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS intentos (k TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS ajustes (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  // historial del panel de admin (VIP regalados o quitados a mano)
  // caracteres de voz en la nube gastados (por usuario y día, y de toda la app por mes)
  'CREATE TABLE IF NOT EXISTS tts_uso (k TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL)',
  // mensajes leídos con cada voz en la nube, por semana (para la «Tendencia» del catálogo)
  'CREATE TABLE IF NOT EXISTS tts_voz (voz TEXT NOT NULL, semana INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (voz, semana))',
  'CREATE TABLE IF NOT EXISTS regalos (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, dias INTEGER NOT NULL, hasta INTEGER NOT NULL, admin TEXT NOT NULL, nota TEXT, t INTEGER NOT NULL)',
  // códigos de acceso ya canjeados (o anulados por un admin): cada código vale UNA vez y queda atado a una cuenta
  'CREATE TABLE IF NOT EXISTS codigos_canjeados (uid TEXT PRIMARY KEY, email TEXT NOT NULL, user_id TEXT NOT NULL, t INTEGER NOT NULL)',
  // códigos de acceso creados por el servidor desde el panel (TZ-XXXXX-…): solo se guarda su huella, nunca el código
  // pruebas gratis ya usadas, por cuenta de PayPal (payer_id): otra cuenta de TikZone con el mismo PayPal no repite
  'CREATE TABLE IF NOT EXISTS pruebas (payer TEXT PRIMARY KEY, uid TEXT NOT NULL, sub TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS codigos_acceso (hash TEXT PRIMARY KEY, uid TEXT UNIQUE NOT NULL, email TEXT NOT NULL, hasta INTEGER NOT NULL, fin TEXT NOT NULL, admin TEXT NOT NULL, nota TEXT, creado INTEGER NOT NULL)',
];

// ---------- utilidades ----------
class HttpError extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }
const fail = (code, msg, extra) => { throw new HttpError(code, msg, extra); };
const enc = new TextEncoder();
const b64u = (buf) => {
  const a = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const jsonB64u = (o) => b64u(enc.encode(JSON.stringify(o)));
const parseB64u = (s) => JSON.parse(new TextDecoder().decode(unb64u(s)));
const randomId = (bytes = 16) => b64u(crypto.getRandomValues(new Uint8Array(bytes)));
const sha = async (s) => b64u(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const sameStr = (a, b) => { a = String(a); b = String(b); let d = a.length ^ b.length; for (let i = 0; i < Math.min(a.length, b.length); i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const TIKTOK_RE = /^[a-z0-9._]{2,24}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{12,128}$/;
const cleanEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 254);
const cleanTikTok = (u) => String(u || '').trim().replace(/^@+/, '').toLowerCase();
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now();

// ---------- llaves y tokens (JWT EdDSA) ----------
let keyCache = null;
async function keys(env) {
  if (keyCache) return keyCache;
  // vale el .pem completo o solo la línea del medio (por si al pegar se quedaron fuera las cabeceras)
  const body = String(env.LICENSE_PRIVATE_KEY || '').replace(/-----[^-]+-----/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (!body) fail(503, 'Falta la llave de licencias en el servidor (LICENSE_PRIVATE_KEY).');
  let priv;
  try {
    const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    priv = await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
  } catch {
    fail(503, 'La llave de licencias del servidor está incompleta o mal copiada (LICENSE_PRIVATE_KEY).');
  }
  const x = env.LICENSE_PUBLIC_X || PUBLIC_X; // LICENSE_PUBLIC_X solo para pruebas con una llave de usar y tirar
  const pub = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x }, { name: 'Ed25519' }, false, ['verify']);
  // la llave privada tiene que ser la pareja de la pública de la app: si no, la app rechazaría todo
  const probe = enc.encode('tikzone');
  if (!(await crypto.subtle.verify({ name: 'Ed25519' }, pub, await crypto.subtle.sign({ name: 'Ed25519' }, priv, probe), probe))) {
    fail(503, 'La llave del servidor no es la de la app de TikZone.');
  }
  return (keyCache = { priv, pub });
}
async function sign(env, payload) {
  const { priv } = await keys(env);
  const body = `${jsonB64u({ alg: 'EdDSA', typ: 'JWT' })}.${jsonB64u(payload)}`;
  return `${body}.${b64u(await crypto.subtle.sign({ name: 'Ed25519' }, priv, enc.encode(body)))}`;
}
async function verify(env, jwt, aud) {
  try {
    const [h, p, s] = String(jwt || '').split('.');
    if (!h || !p || !s || jwt.length > 4096) return null;
    const { pub } = await keys(env);
    if (!(await crypto.subtle.verify({ name: 'Ed25519' }, pub, unb64u(s), enc.encode(`${h}.${p}`)))) return null;
    const d = parseB64u(p);
    if (d.aud !== aud || !(Number(d.exp) * 1000 > now())) return null;
    return d;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    return null;
  }
}

// ---------- sesiones de la web (HMAC con su propio secreto) ----------
// Las sesiones de la web y del panel de admin, y el «state» de Google/Discord, se firman con WEB_TOKEN_SECRET: un
// secreto aparte que solo vive en Cloudflare. Así la llave de licencias (la que fabrica VIP para la app) no sirve
// para fabricarse una sesión de admin, y una fuga de este secreto no sirve para fabricar licencias.
// Sin WEB_TOKEN_SECRET se sigue firmando con la llave de licencias, como antes, para no romper nada al desplegar.
let webKeyCache = null;
const webSecret = (env) => { const s = String(env.WEB_TOKEN_SECRET || ''); return s.length >= 32 ? s : ''; };
async function webKey(env) {
  const s = webSecret(env);
  if (!s) return null;
  if (webKeyCache?.s !== s) webKeyCache = { s, k: await crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']) };
  return webKeyCache.k;
}
async function signWeb(env, payload) {
  const k = await webKey(env);
  if (!k) return sign(env, payload);
  const body = `${jsonB64u({ alg: 'HS256', typ: 'JWT' })}.${jsonB64u(payload)}`;
  return `${body}.${b64u(await crypto.subtle.sign('HMAC', k, enc.encode(body)))}`;
}
async function verifyWeb(env, jwt, aud) {
  const k = await webKey(env);
  if (!k) return verify(env, jwt, aud);
  try {
    const [h, p, s] = String(jwt || '').split('.');
    if (!h || !p || !s || jwt.length > 4096) return null;
    if (parseB64u(h).alg !== 'HS256') return null; // una sesión firmada con la llave de licencias ya no vale
    if (!(await crypto.subtle.verify('HMAC', k, unb64u(s), enc.encode(`${h}.${p}`)))) return null;
    const d = parseB64u(p);
    if (d.aud !== aud || !(Number(d.exp) * 1000 > now())) return null;
    return d;
  } catch {
    return null;
  }
}

// ---------- contraseñas (PBKDF2-SHA256; Cloudflare admite hasta 100.000 iteraciones) ----------
const PBKDF2_IT = 100000;
async function derive(pw, salt, it) {
  const k = await crypto.subtle.importKey('raw', enc.encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, 256));
}
async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_IT}$${b64u(salt)}$${await derive(pw, salt, PBKDF2_IT)}`;
}
async function checkPassword(pw, stored) {
  const [alg, it, salt, h] = String(stored || '').split('$');
  if (alg !== 'pbkdf2' || !h) { await derive(pw, new Uint8Array(16), PBKDF2_IT); return false; } // mismo tiempo
  return sameStr(await derive(pw, unb64u(salt), Number(it)), h);
}
function checkNewPassword(pw) {
  pw = String(pw || '');
  if (pw.length < 8) fail(400, 'La contraseña debe tener al menos 8 caracteres.');
  if (pw.length > 200) fail(400, 'Contraseña demasiado larga.');
  return pw;
}

// ---------- base de datos ----------
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();
const schemaReady = new WeakSet();
async function ensureSchema(env) {
  if (!env.DB) fail(503, 'Falta la base de datos (enlace D1 llamado DB).');
  if (schemaReady.has(env.DB)) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  // columnas añadidas después; ALTER falla si ya existen
  for (const col of [
    'discord TEXT',
    'tiktok TEXT',
    'tiktok_at INTEGER',
    'device_id TEXT',
    'token_ver INTEGER NOT NULL DEFAULT 0',
    'regalo_hasta INTEGER NOT NULL DEFAULT 0',
    'sub_bloqueada TEXT',
    'prueba_usada INTEGER NOT NULL DEFAULT 0', // cuándo empezó su prueba gratis (0 = nunca)
    'prueba_sub TEXT', // la suscripción con la que la usó
    'prueba_hasta INTEGER NOT NULL DEFAULT 0', // fin de la prueba (el primer cobro de PayPal)
  ]) {
    try { await env.DB.prepare(`ALTER TABLE usuarios ADD COLUMN ${col}`).run(); } catch { /* ya existe */ }
  }
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS usuarios_discord ON usuarios (discord)').run();
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS usuarios_tiktok ON usuarios (tiktok)').run();
  schemaReady.add(env.DB);
}
const byEmail = (env, email) => one(env, 'SELECT * FROM usuarios WHERE email = ?', email);
const byId = (env, id) => one(env, 'SELECT * FROM usuarios WHERE id = ?', String(id || ''));

// Límite de intentos atómico guardado en D1 (los Workers no comparten memoria)
async function limited(env, k, max, windowMs) {
  const t = now();
  await run(
    env,
    'INSERT INTO intentos (k, n, t) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ? - intentos.t > ? THEN 1 ELSE intentos.n + 1 END, t = CASE WHEN ? - intentos.t > ? THEN ? ELSE intentos.t END',
    k, t, t, windowMs, t, windowMs, t,
  );
  if (Math.random() < 0.02) await run(env, 'DELETE FROM intentos WHERE t < ?', t - 864e5);
  const r = await one(env, 'SELECT n FROM intentos WHERE k = ?', k);
  return (Number(r?.n) || 0) > max;
}

// ---------- estado de la cuenta y licencias ----------
const isPro = (u) => Number(u.vip_hasta) > now();
const status = (u) => ({
  id: u.id, // va en custom_id de la suscripción de PayPal
  email: u.email,
  google: !!u.google,
  discord: !!u.discord,
  tiktok: u.tiktok || null,
  password: !!u.hash,
  pro: isPro(u),
  until: Number(u.vip_hasta) || null,
  source: u.vip_src || null,
  subscription: u.sub_id ? { id: u.sub_id, state: u.sub_estado || null } : null,
  // prueba gratis: enCurso = ahora mismo es VIP por la prueba (hasta = primer cobro); disponible = aún puede empezarla
  prueba: {
    dias: TRIAL_DAYS,
    disponible: trialFor(u),
    enCurso: Number(u.prueba_hasta) > now() && u.vip_src === 'paypal',
    hasta: Number(u.prueba_hasta) || null,
  },
});
// ¿Le toca la prueba gratis? Solo si nunca la usó ni tuvo una suscripción de PayPal.
const trialFor = (u) => TRIAL_DAYS > 0 && !Number(u.prueba_usada) && !u.sub_id;
function webToken(env, u) {
  const t = Math.floor(now() / 1000);
  return signWeb(env, { sub: u.email, uid: u.id, tv: Number(u.token_ver) || 0, aud: 'web', iat: t, exp: t + WEB_TOKEN_DAYS * 86400 });
}
function appLicense(env, u) {
  const t = Math.floor(now() / 1000);
  const until = Number(u.vip_hasta) || 0;
  const exp = Math.min(t + APP_LICENSE_DAYS * 86400, Math.floor(until / 1000));
  return sign(env, {
    sub: u.email,
    uid: u.id,
    plan: 'pro',
    src: u.vip_src || 'paypal',
    until,
    ...(u.tiktok ? { tiktok: u.tiktok, linkedAt: Number(u.tiktok_at) || undefined } : {}),
    ...(u.device_id ? { did: u.device_id } : {}),
    aud: 'app',
    iat: t,
    exp,
  });
}
const precioTexto = (u) => (u && trialFor(u) ? `${TRIAL_DAYS} días gratis, luego ${PRICE.amount} ${PRICE.currency}/mes` : `${PRICE.amount} ${PRICE.currency}/mes`);
const noVip = (u) => fail(402, `Tu cuenta no tiene VIP activo. Actívalo en la web de TikZone (${precioTexto(u)}) y vuelve a entrar.`);

// ---------- correos (Resend con dominio propio, o Brevo gratis sin dominio) ----------
const mailOn = (env) => !!(env.RESEND_API_KEY || env.BREVO_API_KEY);
async function sendMail(env, to, subject, code, intro) {
  const text = `${intro}\n\nTu código: ${code}\n\nCaduca en ${CODE_MIN} minutos. Si no fuiste tú, ignora este correo.\n\nTikZone`;
  const html = `<!doctype html><html><body style="margin:0;background:#0b0d12;font-family:Inter,Segoe UI,Arial,sans-serif;color:#e8eaf0">
<div style="max-width:460px;margin:0 auto;padding:36px 24px">
<div style="font-weight:700;font-size:18px;color:#fff;margin-bottom:24px"><span style="color:#8b5cf6">&#9632;</span> TikZone</div>
<p style="font-size:15px;line-height:1.55;color:#c9cdd8;margin:0 0 20px">${intro}</p>
<div style="font:700 34px/1 Consolas,monospace;letter-spacing:8px;color:#fff;background:#151821;border:1px solid #2a2f3c;border-radius:12px;padding:20px;text-align:center">${code}</div>
<p style="font-size:13px;color:#9298a8;margin:20px 0 0">Caduca en ${CODE_MIN} minutos. Si no fuiste tú, ignora este correo.</p>
</div></body></html>`;
  if (!mailOn(env)) {
    if (env.DEV === '1') return; // pruebas locales: el código vuelve en la respuesta (devCodigo)
    fail(503, 'El envío de correos aún no está configurado. Inténtalo más tarde.');
  }
  const from = env.MAIL_FROM || 'TikZone <no-responder@tikzone.app>';
  // Brevo: el remitente es un correo verificado en Brevo (sirve un Gmail), «Nombre <correo>» o solo el correo.
  const fm = /^\s*(?:(.*?)\s*<([^>]+)>|([^<>\s]+))\s*$/.exec(from) || [];
  const r = env.RESEND_API_KEY
    ? await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
    })
    : await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: fm[1] || 'TikZone', email: fm[2] || fm[3] }, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
    });
  if (!r.ok) fail(502, 'No se pudo enviar el correo. Inténtalo en un minuto.');
}
const MAILS = {
  registro: ['Tu código para crear tu cuenta de TikZone', 'Escribe este código en la web para confirmar tu correo y terminar de crear tu cuenta.'],
  recuperar: ['Tu código para cambiar la contraseña de TikZone', 'Escribe este código en la web para poner una contraseña nueva.'],
};
async function sendCode(env, email, tipo) {
  if (await limited(env, `mail:${email}`, 6, 3600e3)) fail(429, 'Ya te enviamos varios códigos. Revisa tu correo (y la carpeta de spam) o espera una hora.');
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
  await run(env, 'INSERT OR REPLACE INTO codigos (email, tipo, hash, expira, intentos) VALUES (?, ?, ?, ?, 0)',
    email, tipo, await sha(`${tipo}:${email}:${code}`), now() + CODE_MIN * 60e3);
  await sendMail(env, email, MAILS[tipo][0], code, MAILS[tipo][1]);
  return env.DEV === '1' && !mailOn(env) ? { devCodigo: code } : {};
}
async function useCode(env, email, tipo, code) {
  const c = await one(env, 'SELECT * FROM codigos WHERE email = ? AND tipo = ?', email, tipo);
  if (!c || c.expira < now()) fail(400, 'El código ha caducado o no existe. Pide uno nuevo.');
  if (c.intentos >= 5) fail(429, 'Demasiados intentos con este código. Pide uno nuevo.');
  const clean = String(code || '').replace(/\D/g, '');
  if (!sameStr(await sha(`${tipo}:${email}:${clean}`), c.hash)) {
    await run(env, 'UPDATE codigos SET intentos = intentos + 1 WHERE email = ? AND tipo = ?', email, tipo);
    fail(400, 'Código incorrecto.');
  }
  await run(env, 'DELETE FROM codigos WHERE email = ? AND tipo = ?', email, tipo);
}

// ---------- PayPal ----------
const ppBase = (env) => env.PAYPAL_API_BASE || (env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
let ppToken = { v: '', exp: 0 };
async function paypal(env, pathname, { method = 'GET', body } = {}) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_SECRET) fail(503, 'PayPal aún no está configurado en el servidor.');
  if (now() > ppToken.exp) {
    const r = await fetch(`${ppBase(env)}/v1/oauth2/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_SECRET}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    });
    if (!r.ok) fail(502, 'No se pudo conectar con PayPal.');
    const j = await r.json();
    ppToken = { v: j.access_token, exp: now() + (Number(j.expires_in) - 60) * 1000 };
  }
  const r = await fetch(`${ppBase(env)}${pathname}`, {
    method,
    headers: { authorization: `Bearer ${ppToken.v}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = JSON.parse(await r.text()); } catch { /* vacío */ }
  return { ok: r.ok, status: r.status, data };
}

// Cancela una suscripción en PayPal para que deje de cobrar. Si ya estaba cancelada o caducada, cuenta como hecho.
async function cancelSub(env, subId, reason) {
  if (!/^I-[A-Z0-9]{6,40}$/.test(String(subId || ''))) return false;
  try {
    const g = await paypal(env, `/v1/billing/subscriptions/${subId}`);
    if (g.ok && ['CANCELLED', 'EXPIRED'].includes(String(g.data?.status || ''))) return true;
    const r = await paypal(env, `/v1/billing/subscriptions/${subId}/cancel`, { method: 'POST', body: { reason: String(reason || 'Cancelada por TikZone').slice(0, 120) } });
    return r.ok || r.status === 422; // 422 SUBSCRIPTION_STATUS_INVALID: PayPal ya la había cancelado
  } catch { return false; }
}

// Plan «TikZone VIP» mensual al precio de PRICE. El servidor lo crea él solo la primera vez (con las
// credenciales de PayPal) y lo guarda en D1, así no hace falta ejecutar nada a mano. La clave lleva el precio:
// si cambias PRICE, crea otro plan con el precio nuevo, y los de antes siguen valiendo para quien ya estaba
// suscrito (ver oldPlan). PAYPAL_PLAN_ID fija un plan hecho a mano, pero solo se usa si está activo y cobra
// lo mismo que PRICE; si no, se ignora, para no cobrar nunca un precio distinto del que enseña la web.
const planPrefix = (env) => `paypal_plan_${env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox'}_${String(env.PAYPAL_CLIENT_ID || '').slice(0, 12)}`;
const samePrice = (p) => !!p && Number(p.value) === PRICE.amount && p.currency_code === PRICE.currency;
// ¿El plan de PayPal es el que toca? Activo, cobra PRICE al mes y, con prueba, empieza con TRIAL_DAYS días gratis;
// sin prueba, no tiene ningún tramo de prueba.
function planMatches(data, prueba) {
  if (data?.status !== 'ACTIVE') return false;
  const cycles = data.billing_cycles || [];
  const regular = cycles.find((c) => c.tenure_type === 'REGULAR');
  if (!samePrice(regular?.pricing_scheme?.fixed_price)) return false;
  const trials = cycles.filter((c) => c.tenure_type === 'TRIAL');
  if (!prueba) return trials.length === 0;
  const t = trials[0];
  const free = !t?.pricing_scheme?.fixed_price || Number(t.pricing_scheme.fixed_price.value) === 0;
  return trials.length === 1 && free && t.frequency?.interval_unit === 'DAY' && Number(t.frequency?.interval_count) === TRIAL_DAYS && Number(t.total_cycles) === 1;
}
const planCache = {};
// prueba=true: el plan con TRIAL_DAYS días gratis (para quien aún no la usó); si no, el de siempre.
// PAYPAL_PLAN_ID / PAYPAL_PLAN_PRUEBA_ID fijan planes hechos a mano, pero solo si coinciden (planMatches).
async function planId(env, prueba = false) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_SECRET) return '';
  prueba = prueba && TRIAL_DAYS > 0;
  const k = `${planPrefix(env)}_${PRICE.amount}${PRICE.currency}${prueba ? `_prueba${TRIAL_DAYS}d` : ''}`;
  const fixed = prueba ? env.PAYPAL_PLAN_PRUEBA_ID : env.PAYPAL_PLAN_ID;
  const ck = `${k}|${fixed || ''}`;
  if (planCache[prueba]?.k === ck) return planCache[prueba].v;
  if (fixed) {
    const r = await paypal(env, `/v1/billing/plans/${encodeURIComponent(fixed)}`).catch(() => null);
    if (!r?.ok) return ''; // PayPal no responde: se vuelve a intentar en la próxima petición
    if (planMatches(r.data, prueba)) {
      planCache[prueba] = { k: ck, v: fixed };
      return fixed;
    }
    console.warn(prueba ? 'PAYPAL_PLAN_PRUEBA_ID' : 'PAYPAL_PLAN_ID', 'no está activo o no cobra', PRICE.amount, PRICE.currency, prueba ? `con ${TRIAL_DAYS} días gratis` : 'sin prueba', '- se usa el plan automático');
  }
  const saved = (await one(env, 'SELECT v FROM ajustes WHERE k = ?', k))?.v;
  if (saved) { planCache[prueba] = { k: ck, v: saved }; return saved; }
  const prod = await paypal(env, '/v1/catalogs/products', { method: 'POST', body: { name: 'TikZone VIP', description: 'Juegos 3D interactivos para TikTok LIVE', type: 'SERVICE', category: 'SOFTWARE' } });
  if (!prod.data?.id) return '';
  const regular = { frequency: { interval_unit: 'MONTH', interval_count: 1 }, tenure_type: 'REGULAR', sequence: prueba ? 2 : 1, total_cycles: 0, pricing_scheme: { fixed_price: { value: String(PRICE.amount), currency_code: PRICE.currency } } };
  // tramo de prueba sin pricing_scheme = gratis (así lo pide PayPal)
  const trial = { frequency: { interval_unit: 'DAY', interval_count: TRIAL_DAYS }, tenure_type: 'TRIAL', sequence: 1, total_cycles: 1 };
  const plan = await paypal(env, '/v1/billing/plans', { method: 'POST', body: {
    product_id: prod.data.id,
    name: prueba ? `TikZone VIP mensual (${TRIAL_DAYS} días gratis)` : 'TikZone VIP mensual',
    description: prueba
      ? `TikZone Pro - ${TRIAL_DAYS} días gratis, luego ${PRICE.amount} ${PRICE.currency} al mes, cancela cuando quieras`
      : `TikZone Pro - ${PRICE.amount} ${PRICE.currency} al mes, cancela cuando quieras`,
    status: 'ACTIVE',
    billing_cycles: prueba ? [trial, regular] : [regular],
    payment_preferences: { auto_bill_outstanding: true, setup_fee_failure_action: 'CANCEL', payment_failure_threshold: 2 },
  } });
  if (!plan.data?.id) return '';
  await run(env, 'INSERT OR IGNORE INTO ajustes (k, v) VALUES (?, ?)', k, plan.data.id);
  const v = (await one(env, 'SELECT v FROM ajustes WHERE k = ?', k))?.v || plan.data.id; // si dos lo crearon a la vez, gana el primero
  planCache[prueba] = { k: ck, v };
  return v;
}
const planOrEmpty = (env, prueba = false) => planId(env, prueba).catch(() => '');

// ¿Es un plan de TikZone de un precio anterior (creado por el servidor o puesto en PAYPAL_PLAN_ID)?
// Solo cuenta para suscripciones que ya estaban registradas: así siguen renovando con su precio, pero nadie
// puede suscribirse ahora a un plan viejo más barato.
async function oldPlan(env, id) {
  if (!id) return false;
  if (id === env.PAYPAL_PLAN_ID || id === env.PAYPAL_PLAN_PRUEBA_ID) return true;
  const p = planPrefix(env);
  return !!(await one(env, 'SELECT 1 AS x FROM ajustes WHERE substr(k, 1, ?) = ? AND v = ?', p.length, p, id));
}

// Lee la suscripción en PayPal y actualiza el VIP de su dueño. Devuelve el usuario actualizado o null.
async function syncSubscription(env, subId, expectUid) {
  subId = String(subId || '');
  if (!/^I-[A-Z0-9]{6,40}$/.test(subId)) fail(400, 'Suscripción no válida.');
  const r = await paypal(env, `/v1/billing/subscriptions/${subId}`);
  if (!r.ok || !r.data) fail(r.status === 404 ? 404 : 502, 'PayPal no encuentra esa suscripción.');
  const s = r.data;
  const plan = await planId(env);
  if (!plan) fail(503, 'No se pudo verificar el plan de PayPal.');
  const planPrueba = TRIAL_DAYS > 0 ? await planId(env, true) : '';
  const owner = (await one(env, 'SELECT uid FROM subs WHERE id = ?', subId))?.uid || null;
  if (s.plan_id !== plan && !(planPrueba && s.plan_id === planPrueba) && !(owner && await oldPlan(env, s.plan_id))) fail(400, 'La suscripción no es de TikZone VIP.');
  const uid = s.custom_id || owner;
  if (expectUid && uid !== expectUid) fail(403, 'Esa suscripción pertenece a otra cuenta.');
  if (owner && owner !== uid) fail(403, 'Esa suscripción pertenece a otra cuenta.');
  const u = await byId(env, uid);
  if (!u) return null;
  if (u.sub_bloqueada && u.sub_bloqueada === subId) fail(403, 'Esta suscripción fue desactivada por soporte.');
  await run(env, 'INSERT OR IGNORE INTO subs (id, uid) VALUES (?, ?)', subId, u.id);
  const next = Date.parse(s.billing_info?.next_billing_time || '') || 0;
  const last = Date.parse(s.billing_info?.last_payment?.time || '') || 0;
  const failed = Number(s.billing_info?.failed_payments_count || 0);
  const st = String(s.status || '');
  let hasta = Number(u.vip_hasta) || 0;
  let src = u.vip_src || null;
  const reg = Number(u.regalo_hasta) || 0;
  // ¿Suscripción con días gratis? (el plan tiene un tramo TRIAL). Mientras dure no hay ningún pago.
  const execs = s.billing_info?.cycle_executions || [];
  const trialExec = execs.find((c) => c.tenure_type === 'TRIAL');
  const conPrueba = !!trialExec || (!!planPrueba && s.plan_id === planPrueba);
  // un «pago» de 0 durante la prueba no cuenta como pago
  const paid = !!last && Number(s.billing_info?.last_payment?.amount?.value ?? 1) > 0;
  // La prueba dura TRIAL_DAYS desde que empezó (no se fía solo de next_billing_time, que tras un cobro fallido
  // pasa a la fecha del reintento) y se acaba al primer cobro fallido.
  const inicio = Number(u.prueba_usada) && u.prueba_sub === subId ? Number(u.prueba_usada) : (Date.parse(s.start_time || '') || now());
  const finPrueba = Math.min(next || Infinity, inicio + TRIAL_DAYS * 864e5);
  const enPrueba = conPrueba && !paid && failed === 0 && finPrueba > now();
  if (conPrueba && !paid && st === 'ACTIVE') {
    // Una prueba por cuenta de TikZone y por cuenta de PayPal. Si ya la usó, se cancela esta suscripción
    // (no le cobramos sin avisar) y la web le ofrece el plan normal.
    const payer = String(s.subscriber?.payer_id || '');
    const otraCuenta = payer ? (await one(env, 'SELECT uid FROM pruebas WHERE payer = ?', payer))?.uid : null;
    const repetida = (Number(u.prueba_usada) && u.prueba_sub !== subId) || (otraCuenta && otraCuenta !== u.id) || (!Number(u.prueba_usada) && u.sub_id && u.sub_id !== subId);
    if (repetida) {
      const cancelada = await cancelSub(env, subId, 'La prueba gratis ya se usó');
      await run(env, 'UPDATE usuarios SET prueba_usada = CASE WHEN prueba_usada > 0 THEN prueba_usada ELSE ? END, sub_bloqueada = ?, sub_estado = ? WHERE id = ?',
        now(), subId, cancelada ? 'CANCELLED' : st, u.id);
      fail(409, 'Tu cuenta o tu cuenta de PayPal ya usó la prueba gratis. Cancelamos esa suscripción para que no se te cobre: recarga la página y activa el VIP sin prueba.', { pruebaUsada: true });
    }
    if (enPrueba) {
      if (!Number(u.prueba_usada)) await run(env, 'UPDATE usuarios SET prueba_usada = ?, prueba_sub = ? WHERE id = ?', inicio, subId, u.id);
      if (payer) await run(env, 'INSERT OR IGNORE INTO pruebas (payer, uid, sub, t) VALUES (?, ?, ?, ?)', payer, u.id, subId, now());
      // VIP hasta el primer cobro (fin de la prueba) y un día de margen; el cobro, al llegar, alarga como siempre
      const fin = finPrueba + TRIAL_GRACE_MS;
      await run(env, 'UPDATE usuarios SET vip_hasta = ?, vip_src = ?, prueba_hasta = ?, sub_id = ?, sub_estado = ? WHERE id = ?',
        Math.max(hasta, reg, fin), 'paypal', finPrueba, subId, st, u.id);
      return byId(env, u.id);
    }
    // terminó la prueba y aún no hay ningún pago (PayPal reintenta el cobro): no se alarga más el VIP
    await run(env, 'UPDATE usuarios SET sub_id = ?, sub_estado = ? WHERE id = ?', subId, st, u.id);
    return byId(env, u.id);
  }
  // ya pagó el primer mes: la prueba terminó
  if (conPrueba && paid && Number(u.prueba_hasta) > now()) await run(env, 'UPDATE usuarios SET prueba_hasta = ? WHERE id = ?', now(), u.id);
  if (st === 'ACTIVE' && failed < 2) {
    // pagado hasta el próximo cobro (+ margen); si PayPal aún no da la fecha, un mes desde el último pago
    hasta = Math.max(hasta, reg, next ? next + GRACE_MS : (last || now()) + 31 * 864e5);
    src = 'paypal';
  } else if ((st === 'SUSPENDED' || st === 'EXPIRED' || (st === 'ACTIVE' && failed >= 2)) && src === 'paypal') {
    hasta = reg > now() ? reg : Math.min(hasta, now());
    if (reg > now()) src = 'regalo';
  }
  // CANCELLED: el VIP sigue hasta el final de lo ya pagado
  await run(env, 'UPDATE usuarios SET vip_hasta = ?, vip_src = ?, sub_id = ?, sub_estado = ? WHERE id = ?', hasta, src, subId, st, u.id);
  return byId(env, u.id);
}

async function verifyWebhook(env, request, raw) {
  if (!env.PAYPAL_WEBHOOK_ID) return false;
  const h = (k) => request.headers.get(k);
  let event;
  try { event = JSON.parse(raw); } catch { return false; }
  const r = await paypal(env, '/v1/notifications/verify-webhook-signature', {
    method: 'POST',
    body: {
      auth_algo: h('paypal-auth-algo'), cert_url: h('paypal-cert-url'), transmission_id: h('paypal-transmission-id'),
      transmission_sig: h('paypal-transmission-sig'), transmission_time: h('paypal-transmission-time'),
      webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: event,
    },
  });
  return r.ok && r.data?.verification_status === 'SUCCESS';
}

// ---------- Google y Discord (OAuth) ----------
const origin = (env, request) => String(env.PUBLIC_URL || new URL(request.url).origin).replace(/\/+$/, '');
const googleOn = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const discordOn = (env) => !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET);
const SID_RE = /^[A-Za-z0-9_-]{32,64}$/;

// Cada proveedor devuelve { id, email, verified } a partir del código que manda de vuelta.
const PROVIDERS = {
  google: {
    name: 'Google',
    on: googleOn,
    auth: (env, redirect, state) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'code', scope: 'openid email', state, prompt: 'select_account',
    })}`,
    async profile(env, code, redirect) {
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirect, grant_type: 'authorization_code' }),
      });
      const j = await r.json().catch(() => ({}));
      // el id_token llega directamente de Google por HTTPS con nuestro secreto: basta con revisar sus datos
      let g = null;
      try { g = parseB64u(String(j.id_token || '').split('.')[1]); } catch { /* sin token */ }
      const okIss = g && (g.iss === 'https://accounts.google.com' || g.iss === 'accounts.google.com');
      if (!r.ok || !g || !okIss || g.aud !== env.GOOGLE_CLIENT_ID || !(g.exp * 1000 > now()) || !g.sub) return null;
      return { id: String(g.sub), email: g.email, verified: !!g.email_verified };
    },
  },
  discord: {
    name: 'Discord',
    on: discordOn,
    auth: (env, redirect, state) => `https://discord.com/oauth2/authorize?${new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID, redirect_uri: redirect, response_type: 'code', scope: 'identify email', state, prompt: 'none',
    })}`,
    async profile(env, code, redirect) {
      const r = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, redirect_uri: redirect, grant_type: 'authorization_code' }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) return null;
      const me = await fetch('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${j.access_token}` } });
      const d = await me.json().catch(() => ({}));
      if (!me.ok || !d.id) return null;
      return { id: String(d.id), email: d.email, verified: d.verified === true };
    },
  },
};
// Sin servicio de correo no hay códigos: la cuenta con contraseña se usa sin confirmar el correo y, si se
// olvida la contraseña, se abre un ticket en Discord y un admin pone una temporal (POST /api/admin/clave).
const SUPPORT_URL = 'https://discord.gg/NsYTbGNSMX';
const otherLogin = (u) => (u.discord ? 'Discord' : u.google ? 'Google' : '');

// Página sencilla para terminar el inicio desde la app
function page(title, text, ok = true) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · TikZone</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d12;color:#e8eaf0;font:15px/1.55 Inter,Segoe UI,system-ui,sans-serif}
.c{max-width:420px;margin:24px;padding:32px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:#151821;text-align:center}
.i{width:44px;height:44px;margin:0 auto 14px;border-radius:50%;display:grid;place-items:center;background:${ok ? 'rgba(52,211,153,.12);color:#34d399' : 'rgba(251,113,133,.12);color:#fb7185'}}
h1{font-size:20px;margin:0 0 8px;color:#fff}p{margin:0;color:#9298a8}</style></head><body><div class="c">
<div class="i"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ok ? '<path d="M20 6 9 17l-5-5"/>' : '<path d="M18 6 6 18M6 6l12 12"/>'}</svg></div>
<h1>${title}</h1><p>${text}</p></div></body></html>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SEC_HEADERS, 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
}

const cookieName = (prov) => `tz_${prov[0]}`; // tz_g (Google), tz_d (Discord)

async function oauthStart(env, request, url, prov) {
  const P = PROVIDERS[prov];
  if (!P.on(env)) return page(`${P.name} no está activado`, `El inicio con ${P.name} aún no está configurado.`, false);
  const sid = url.searchParams.get('sid') || '';
  if (sid && !SID_RE.test(sid)) return page('Enlace no válido', `Vuelve a la app y pulsa otra vez «Continuar con ${P.name}».`, false);
  const nonce = randomId(16);
  const t = Math.floor(now() / 1000);
  const state = await signWeb(env, { aud: `${prov[0]}-state`, sid: sid || null, n: nonce, iat: t, exp: t + 600 });
  return new Response(null, {
    status: 302,
    headers: {
      location: P.auth(env, `${origin(env, request)}/api/${prov}/vuelta`, state),
      // el navegador que empezó es el único que puede terminar (evita que te metan en la cuenta de otro)
      'set-cookie': `${cookieName(prov)}=${nonce}; Path=/api/${prov}; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
      'cache-control': 'no-store',
    },
  });
}

async function oauthBack(env, request, url, prov) {
  const P = PROVIDERS[prov];
  const st = await verifyWeb(env, url.searchParams.get('state'), `${prov[0]}-state`);
  const cookie = new RegExp(`(?:^|;\\s*)${cookieName(prov)}=([A-Za-z0-9_-]+)`).exec(request.headers.get('cookie') || '')?.[1];
  if (!st || !cookie || !sameStr(cookie, st.n)) return page('El enlace ha caducado', `Vuelve a pulsar «Continuar con ${P.name}».`, false);
  if (url.searchParams.get('error')) return page('Inicio cancelado', `No se completó el inicio con ${P.name}. Puedes cerrar esta pestaña.`, false);
  const g = await P.profile(env, url.searchParams.get('code') || '', `${origin(env, request)}/api/${prov}/vuelta`);
  if (!g) return page(`No se pudo entrar con ${P.name}`, 'Inténtalo de nuevo en un momento.', false);
  const email = cleanEmail(g.email);
  if (!g.verified || !EMAIL_RE.test(email)) {
    return page('Correo sin verificar', prov === 'discord'
      ? 'Tu cuenta de Discord no tiene el correo verificado. Verifícalo en Discord (Ajustes de usuario, Mi cuenta) y vuelve a intentarlo.'
      : `Tu cuenta de ${P.name} no tiene un correo verificado.`, false);
  }

  let u = await one(env, `SELECT * FROM usuarios WHERE ${prov} = ?`, g.id);
  if (!u) {
    u = await byEmail(env, email);
    if (u) {
      // mismo correo ya registrado: si estaba sin verificar se borra la contraseña pendiente y se cierran sus
      // sesiones (token_ver + 1), para que quien la creó sin probar que el correo era suyo no se quede dentro
      if (u.verificado) await run(env, `UPDATE usuarios SET ${prov} = ?, verificado = 1 WHERE id = ?`, g.id, u.id);
      else await run(env, `UPDATE usuarios SET ${prov} = ?, hash = NULL, verificado = 1, token_ver = token_ver + 1 WHERE id = ?`, g.id, u.id);
    } else {
      await run(env, `INSERT INTO usuarios (id, email, hash, ${prov}, verificado, creado) VALUES (?, ?, NULL, ?, 1, ?)`, crypto.randomUUID(), email, g.id, now());
    }
    u = await byEmail(env, email);
  }
  const clear = `${cookieName(prov)}=; Path=/api/${prov}; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
  if (st.sid) {
    await run(env, 'INSERT OR REPLACE INTO enlaces (sid, uid, expira) VALUES (?, ?, ?)', st.sid, u.id, now() + 10 * 60e3);
    const res = isPro(u)
      ? page('Listo', 'Ya puedes cerrar esta pestaña y volver a la app de TikZone.')
      : page('Tu cuenta aún no tiene VIP', `Entraste como ${escHtml(email)}. Activa el VIP en la web de TikZone y vuelve a la app.`, false);
    res.headers.append('set-cookie', clear);
    return res;
  }
  return new Response(null, { status: 302, headers: { location: `${origin(env, request)}/cuenta.html#sesion=${await webToken(env, u)}`, 'cache-control': 'no-store', 'set-cookie': clear } });
}

// ---------- códigos de acceso ----------
// Nuevos: TZ-XXXXX-XXXXX-XXXXX-XXXXX (100 bits al azar), creados por el servidor desde el panel de admin. En la base solo
// se guarda su huella (SHA-256), así que ni quien lea la base puede sacar los códigos. Antiguos: firmados con la llave
// de licencias (eyJ…) por scripts/codigo-acceso.mjs o la antigua página codigos.html (ya retirada); se siguen aceptando.
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 signos, sin 0/O ni 1/I
const VIDA_MS = Date.UTC(2100, 0, 1); // «de por vida» (la app lo muestra así)
const UID_CODIGO_RE = /^codigo-[A-Za-z0-9-]{8,64}$/;
const codeCanon = (c) => { const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^TZ[A-Z2-9]{20}$/.test(s) ? s : ''; };
const codeHash = (canon) => sha(`tz-codigo:${canon}`);
function newAccessCode() {
  const s = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => CODE_ABC[b & 31]).join('');
  return `TZ-${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10, 15)}-${s.slice(15)}`;
}
// { uid, email, until } del código, o null si no es un código de acceso
async function accessCode(env, raw) {
  const canon = codeCanon(raw);
  if (canon) {
    const c = await one(env, 'SELECT * FROM codigos_acceso WHERE hash = ?', await codeHash(canon));
    return c ? { uid: c.uid, email: c.email, until: Number(c.hasta) || 0 } : null;
  }
  const d = await verify(env, String(raw || '').replace(/\s+/g, ''), 'app');
  if (!d || d.plan !== 'pro' || d.src !== 'codigo' || !UID_CODIGO_RE.test(String(d.uid || ''))) return null;
  return { uid: d.uid, email: cleanEmail(d.sub), until: Number(d.until) || Number(d.exp) * 1000 };
}

// ---------- rutas ----------
async function auth(env, request, withToken = false) {
  const m = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
  const d = m && (await verifyWeb(env, m[1], 'web'));
  const u = d && (await byId(env, d.uid));
  if (!u || Number(d.tv || 0) !== Number(u.token_ver || 0)) fail(401, 'Tu sesión ha caducado. Vuelve a entrar.');
  return withToken ? { u, d } : u;
}
// Poner la primera contraseña a una cuenta de Google o Discord solo con una sesión recién abierta
const FRESH_LOGIN_S = 15 * 60;

// ---------- panel de admin ----------
// Administradores: variable ADMIN_EMAILS (correos separados por comas) y la cuenta con el correo confirmado.
const adminList = (env) => String(env.ADMIN_EMAILS || '').split(',').map(cleanEmail).filter(Boolean);
// Para quien no es admin (o no ha entrado) estas rutas responden igual que una que no existe.
async function admin(env, request) {
  const u = await auth(env, request).catch(() => fail(404, 'No existe.'));
  if (!u.verificado || !adminList(env).includes(u.email)) fail(404, 'No existe.');
  return u;
}
const adminRow = (u) => ({ ...status(u), creado: Number(u.creado) || null, registrado: !!u.verificado || !!u.hash, confirmado: !!u.verificado });
const ADMIN_PAGE = 100;
const DAY = 864e5;

async function bindDevice(env, u, rawDeviceId) {
  if (!DEVICE_RE.test(String(rawDeviceId || ''))) return u;
  const did = await sha(String(rawDeviceId));
  await run(env, 'UPDATE usuarios SET device_id = ? WHERE id = ?', did, u.id);
  return { ...u, device_id: did };
}

// ---------- voz en la nube (Azure Speech) ----------
// La app no lleva ninguna clave: pide la voz aquí con su licencia y el servidor llama a Azure con los secretos
// AZURE_SPEECH_KEY y AZURE_SPEECH_REGION. Límites para que el coste no se dispare: TTS_DIA_MAX caracteres por
// usuario y día y TTS_MES_MAX por mes para toda la app (por defecto, por debajo del nivel gratis de Azure).
const ttsOn = (env) => !!(env.AZURE_SPEECH_KEY && /^[a-z0-9]{3,30}$/.test(String(env.AZURE_SPEECH_REGION || '')));
const ttsHost = (env) => `https://${env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com`;
const TTS_VOICE_RE = /^[a-z]{2,3}-[A-Z]{2,4}(?:-[A-Za-z]+)?-[A-Za-z0-9]+Neural$/;
const xml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
let voiceCache = null; // { t, list } en la memoria del Worker
async function azureVoices(env) {
  if (voiceCache && now() - voiceCache.t < 6 * 3600e3) return voiceCache.list;
  const saved = await one(env, "SELECT v FROM ajustes WHERE k = 'tts_voces'");
  if (saved) {
    try { const c = JSON.parse(saved.v); if (now() - c.t < 864e5) { voiceCache = c; return c.list; } } catch { /* se vuelve a pedir */ }
  }
  const r = await fetch(`${ttsHost(env)}/cognitiveservices/voices/list`, { headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY } });
  if (!r.ok) fail(502, 'No se pudo leer la lista de voces.');
  const list = (await r.json())
    .filter((v) => v.VoiceType === 'Neural' && TTS_VOICE_RE.test(v.ShortName || '') && v.Status !== 'Deprecated')
    .map((v) => ({ id: v.ShortName, name: v.LocalName || v.DisplayName, gender: v.Gender === 'Female' ? 'f' : v.Gender === 'Male' ? 'm' : '', lang: v.Locale, region: v.LocaleName }));
  voiceCache = { t: now(), list };
  await run(env, "INSERT OR REPLACE INTO ajustes (k, v) VALUES ('tts_voces', ?)", JSON.stringify(voiceCache));
  return list;
}
// Las voces más usadas en los directos de las dos últimas semanas (mínimo 10 mensajes para contar).
const week = () => Math.floor(now() / (7 * 864e5));
let trendCache = null;
async function ttsTrend(env) {
  if (trendCache?.list.length && now() - trendCache.t < 10 * 60e3) return trendCache.list;
  const w = week();
  const rows = (await env.DB.prepare('SELECT voz, SUM(n) AS n FROM tts_voz WHERE semana >= ? GROUP BY voz HAVING SUM(n) >= 10 ORDER BY n DESC LIMIT 6').bind(w - 1).all()).results || [];
  trendCache = { t: now(), list: rows.map((r) => ({ id: r.voz, n: Number(r.n) || 0 })) };
  return trendCache.list;
}
// La licencia tiene que ser de una cuenta que existe y que tiene VIP AHORA (un código de acceso suelto o una cuenta a
// la que se le quitó el VIP ya no gastan voces, aunque su licencia firmada aún no haya caducado).
async function ttsUser(env, body) {
  const d = await verify(env, body.licencia, 'app');
  if (!d?.uid || d.plan !== 'pro') fail(401, 'Vuelve a iniciar sesión para usar las voces en la nube.');
  const u = await byId(env, d.uid);
  if (!u) fail(401, 'Vuelve a iniciar sesión para usar las voces en la nube.');
  if (!isPro(u)) fail(402, 'Tu VIP ha terminado. Renuévalo en la web de TikZone.');
  return d;
}
const ttsGet = async (env, k) => Number((await one(env, 'SELECT n FROM tts_uso WHERE k = ?', k))?.n) || 0;
const ttsAdd = (env, k, n) => run(env, 'INSERT INTO tts_uso (k, n, t) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET n = tts_uso.n + excluded.n, t = excluded.t', k, n, now());
async function ttsSpeak(env, body, ip) {
  if (!ttsOn(env)) fail(503, 'Las voces en la nube no están activadas.');
  if (await limited(env, `tts:${ip}`, 90, 60e3)) fail(429, 'Demasiadas voces seguidas. Espera un momento.');
  const d = await ttsUser(env, body);
  const voice = String(body.voz || '');
  const text = String(body.texto || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!TTS_VOICE_RE.test(voice) || !text || text.length > 300) fail(400, 'Petición de voz no válida.');
  const day = new Date().toISOString().slice(0, 10);
  const dayKey = `u:${d.uid}:${day}`, monthKey = `mes:${day.slice(0, 7)}`;
  const dayMax = Number(env.TTS_DIA_MAX) || 15000, monthMax = Number(env.TTS_MES_MAX) || 450000;
  if (await ttsGet(env, dayKey) + text.length > dayMax) fail(429, 'Has usado todas las voces en la nube de hoy. Mañana vuelven; mientras, se usa una voz del PC.');
  if (await ttsGet(env, monthKey) + text.length > monthMax) fail(429, 'Las voces en la nube están agotadas este mes. Se usa una voz del PC.');
  const lang = voice.split('-').slice(0, 2).join('-');
  const pitch = Math.round((Math.min(2, Math.max(0, Number(body.tono) || 1)) - 1) * 50);
  const ssml = `<speak version='1.0' xml:lang='${lang}'><voice name='${voice}'><prosody pitch='${pitch >= 0 ? '+' : ''}${pitch}%'>${xml(text)}</prosody></voice></speak>`;
  const r = await fetch(`${ttsHost(env)}/cognitiveservices/v1`, {
    method: 'POST',
    headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'TikZone' },
    body: ssml,
  });
  if (r.status === 429) fail(429, 'Las voces en la nube están ocupadas. Se usa una voz del PC.');
  if (!r.ok) fail(502, 'La voz en la nube no respondió.');
  const audio = await r.arrayBuffer();
  await ttsAdd(env, dayKey, text.length);
  await ttsAdd(env, monthKey, text.length);
  await run(env, 'INSERT INTO tts_voz (voz, semana, n) VALUES (?, ?, 1) ON CONFLICT(voz, semana) DO UPDATE SET n = tts_voz.n + 1', voice, week());
  if (Math.random() < 0.02) await run(env, 'DELETE FROM tts_uso WHERE t < ?', now() - 40 * 864e5);
  return new Response(audio, { status: 200, headers: { ...SEC_HEADERS, 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
}

const routes = {
  // Voces en la nube disponibles para la app (vacía si el servidor no tiene la clave de Azure)
  'POST /api/voces': async (env, { body, ip }) => {
    if (await limited(env, `voces:${ip}`, 20, 60e3)) fail(429, 'Demasiados intentos.');
    await ttsUser(env, body);
    if (!ttsOn(env)) return { voces: [], tendencia: [] };
    return { voces: await azureVoices(env), tendencia: await ttsTrend(env) };
  },
  'GET /api/salud': async (env) => ({ ok: await keys(env).then(() => true, () => false), llaveWeb: !!webSecret(env), paypal: !!(env.PAYPAL_CLIENT_ID && env.PAYPAL_SECRET && await planOrEmpty(env)), google: googleOn(env), discord: discordOn(env), correo: mailOn(env) }),
  // Precio del VIP para los textos de la web (sale de PRICE, sin base de datos ni PayPal)
  'GET /api/precio': async () => ({ ...PRICE, trialDays: TRIAL_DAYS }),
  // Solo datos públicos: el Client ID de PayPal es público por diseño; los secretos nunca salen
  'GET /api/config': async (env) => ({ paypalClientId: env.PAYPAL_CLIENT_ID || '', paypalPlanId: await planOrEmpty(env), paypalEnv: env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox', price: PRICE, google: googleOn(env), discord: discordOn(env), registro: true, codigoCorreo: mailOn(env), soporte: SUPPORT_URL }),

  'POST /api/registro': async (env, { body, ip }) => {
    if (await limited(env, `reg:${ip}`, 8, 10 * 60e3)) fail(429, 'Demasiados registros desde esta conexión. Prueba más tarde.');
    const email = cleanEmail(body.email);
    if (!EMAIL_RE.test(email)) fail(400, 'Introduce un correo válido.');
    const pw = checkNewPassword(body.password);
    if (body.password2 !== undefined && String(body.password2) !== pw) fail(400, 'Las contraseñas no coinciden.');
    const u = await byEmail(env, email);
    if (u?.verificado) fail(409, u.hash ? 'Ya hay una cuenta con ese correo. Inicia sesión.' : `Ese correo ya tiene cuenta con ${otherLogin(u)}. Entra con «Continuar con ${otherLogin(u)}».`);
    if (!mailOn(env)) {
      // Sin códigos por correo: la cuenta queda lista al momento (sin confirmar). Un correo que ya existe no se
      // puede volver a registrar: ni el de otra persona ni uno con VIP regalado a la espera (eso solo lo reclama
      // quien entra con Discord o Google con ese correo, que sí prueban que es suyo).
      if (u?.hash) fail(409, 'Ya hay una cuenta con ese correo. Inicia sesión.');
      if (u) fail(409, 'Ese correo tiene un VIP guardado. Entra con «Continuar con Discord» o «Continuar con Google» usando ese mismo correo.');
      await run(env, 'INSERT INTO usuarios (id, email, hash, verificado, creado) VALUES (?, ?, ?, 0, ?)', crypto.randomUUID(), email, await hashPassword(pw), now());
      const v = await byEmail(env, email);
      return { token: await webToken(env, v), cuenta: status(v) };
    }
    // sin confirmar: se puede volver a registrar (el correo solo se confirma con el código)
    if (u) await run(env, 'UPDATE usuarios SET hash = ? WHERE id = ?', await hashPassword(pw), u.id);
    else await run(env, 'INSERT INTO usuarios (id, email, hash, verificado, creado) VALUES (?, ?, ?, 0, ?)', crypto.randomUUID(), email, await hashPassword(pw), now());
    return { pendiente: true, email, ...(await sendCode(env, email, 'registro')) };
  },

  'POST /api/verificar': async (env, { body, ip }) => {
    if (await limited(env, `ver:${ip}`, 20, 10 * 60e3)) fail(429, 'Demasiados intentos. Prueba más tarde.');
    const email = cleanEmail(body.email);
    const u = await byEmail(env, email);
    if (!u) fail(400, 'El código ha caducado o no existe. Pide uno nuevo.');
    await useCode(env, email, 'registro', body.codigo);
    await run(env, 'UPDATE usuarios SET verificado = 1 WHERE id = ?', u.id);
    const v = await byId(env, u.id);
    return { token: await webToken(env, v), cuenta: status(v) };
  },

  // Reenvía el código de registro o manda uno para cambiar la contraseña. Nunca dice si el correo existe.
  'POST /api/codigo-correo': async (env, { body, ip }) => {
    if (await limited(env, `cc:${ip}`, 10, 10 * 60e3)) fail(429, 'Demasiados intentos. Prueba más tarde.');
    const email = cleanEmail(body.email);
    if (!EMAIL_RE.test(email)) fail(400, 'Introduce un correo válido.');
    const tipo = body.tipo === 'recuperar' ? 'recuperar' : 'registro';
    const u = await byEmail(env, email);
    let extra = {};
    if (u && (tipo === 'recuperar' || !u.verificado)) extra = await sendCode(env, email, tipo);
    return { ok: true, ...extra };
  },

  'POST /api/restablecer': async (env, { body, ip }) => {
    if (await limited(env, `rst:${ip}`, 20, 10 * 60e3)) fail(429, 'Demasiados intentos. Prueba más tarde.');
    const email = cleanEmail(body.email);
    const pw = checkNewPassword(body.password);
    const u = await byEmail(env, email);
    if (!u) fail(400, 'El código ha caducado o no existe. Pide uno nuevo.');
    await useCode(env, email, 'recuperar', body.codigo);
    await run(env, 'UPDATE usuarios SET hash = ?, verificado = 1, token_ver = token_ver + 1 WHERE id = ?', await hashPassword(pw), u.id);
    const v = await byId(env, u.id);
    return { token: await webToken(env, v), cuenta: status(v) };
  },

  // La web y la app entran por aquí. Con app:true devuelve la licencia (solo con VIP activo).
  'POST /api/entrar': async (env, { body, ip }) => {
    const email = cleanEmail(body.email);
    if (await limited(env, `login:${ip}`, 12, 60e3) || (email && await limited(env, `login_em:${email}`, 12, 60e3))) fail(429, 'Demasiados intentos. Espera un minuto.');
    let u = await byEmail(env, email);
    const ok = await checkPassword(body.password, u?.hash);
    if (u && !u.hash && otherLogin(u)) fail(401, `Esta cuenta se creó con ${otherLogin(u)}. Entra con «Continuar con ${otherLogin(u)}».`);
    if (!u || !ok) fail(401, 'Correo o contraseña incorrectos.');
    if (!u.verificado && mailOn(env)) {
      const extra = await sendCode(env, email, 'registro').catch(() => ({}));
      fail(403, 'Confirma tu correo: te enviamos un código de 6 dígitos.', { verificar: true, ...extra });
    }
    if (body.app) {
      if (!isPro(u)) noVip(u);
      u = await bindDevice(env, u, body.deviceId);
      return { licencia: await appLicense(env, u), cuenta: status(u) };
    }
    return { token: await webToken(env, u), cuenta: status(u) };
  },

  // La app renueva su licencia con la que aún vale (sin guardar la contraseña)
  'POST /api/renovar': async (env, { body, ip }) => {
    if (await limited(env, `renew:${ip}`, 30, 60e3)) fail(429, 'Demasiados intentos.');
    const d = await verify(env, body.licencia, 'app');
    let u = d && (await byId(env, d.uid));
    if (!u) fail(401, 'Licencia no válida. Vuelve a iniciar sesión.');
    const reqDid = DEVICE_RE.test(String(body.deviceId || '')) ? await sha(String(body.deviceId)) : '';
    if (u.device_id && ((d.did && d.did !== u.device_id) || (reqDid && reqDid !== u.device_id))) {
      fail(401, 'Tu cuenta se abrió en otro equipo. Vuelve a iniciar sesión.');
    }
    if (!isPro(u)) fail(402, 'Tu VIP ha terminado. Renuévalo en la web de TikZone.');
    if (!u.device_id && reqDid) u = await bindDevice(env, u, body.deviceId);
    return { licencia: await appLicense(env, u), cuenta: status(u) };
  },

  // Código de acceso (scripts/codigo-acceso.mjs o el panel de códigos): la app lo canjea aquí la primera vez. El código
  // se convierte en VIP regalado de la cuenta de ese correo (se crea vacía si no existe) y desde ese momento la app
  // funciona como una cuenta normal: licencia de 3 días que se renueva y se pierde si un admin quita el VIP.
  // Cada código vale UNA vez: después solo lo vuelve a aceptar el mismo equipo que lo canjeó (reinstalar la app).
  'POST /api/canjear': async (env, { body, ip }) => {
    if (await limited(env, `canje:${ip}`, 10, 10 * 60e3)) fail(429, 'Demasiados intentos. Espera unos minutos.');
    const email = cleanEmail(body.email);
    const d = await accessCode(env, body.codigo);
    if (!d) fail(400, 'Código no válido o caducado.');
    if (d.email !== email) fail(400, 'Este código es de otro correo.');
    const until = d.until;
    if (!(until > now())) fail(400, 'Código no válido o caducado.');
    const reqDid = DEVICE_RE.test(String(body.deviceId || '')) ? await sha(String(body.deviceId)) : '';
    const usado = await one(env, 'SELECT * FROM codigos_canjeados WHERE uid = ?', d.uid);
    let u;
    if (usado) {
      if (usado.user_id === 'anulado') fail(403, 'Este código fue anulado. Pide uno nuevo en el Discord de TikZone.');
      u = await byId(env, usado.user_id);
      // el mismo equipo que lo canjeó puede volver a entrar con él (por ejemplo, tras reinstalar); nadie más
      if (!u || !reqDid || u.device_id !== reqDid) {
        fail(409, `Este código ya se usó. Entra con «Continuar con Discord» o «Continuar con Google» usando ${email}.`);
      }
    } else {
      u = await byEmail(env, email);
      if (!u) {
        await run(env, 'INSERT OR IGNORE INTO usuarios (id, email, hash, verificado, creado) VALUES (?, ?, NULL, 0, ?)', crypto.randomUUID(), email, now());
        u = await byEmail(env, email);
      }
      // primero se marca como usado (clave única): si dos lo canjean a la vez, solo uno gana
      try {
        await run(env, 'INSERT INTO codigos_canjeados (uid, email, user_id, t) VALUES (?, ?, ?, ?)', d.uid, email, u.id, now());
      } catch { fail(409, `Este código ya se usó. Entra con «Continuar con Discord» o «Continuar con Google» usando ${email}.`); }
      const hasta = Math.max(Number(u.vip_hasta) || 0, until);
      const regaloHasta = Math.max(Number(u.regalo_hasta) || 0, until);
      const src = isPro(u) && u.vip_src === 'paypal' ? 'paypal' : 'regalo';
      await run(env, 'UPDATE usuarios SET vip_hasta = ?, regalo_hasta = ?, vip_src = ? WHERE id = ?', hasta, regaloHasta, src, u.id);
      await run(env, 'INSERT INTO regalos (email, dias, hasta, admin, nota, t) VALUES (?, ?, ?, ?, ?, ?)', email, Math.max(0, Math.round((until - now()) / DAY)), hasta, 'código de acceso', 'Código canjeado en la app', now());
      u = await byId(env, u.id);
    }
    if (!isPro(u)) noVip(u);
    u = await bindDevice(env, u, body.deviceId);
    return { licencia: await appLicense(env, u), cuenta: status(u) };
  },

  // La app pregunta aquí (cada 2 s) si el usuario ya terminó de entrar con Google o Discord en el navegador
  'POST /api/google/app': async (env, { body, ip }) => {
    if (await limited(env, `gapp:${ip}`, 120, 60e3)) fail(429, 'Demasiados intentos.');
    const sid = String(body.sid || '');
    if (!SID_RE.test(sid)) fail(400, 'Petición no válida.');
    const e = await one(env, 'SELECT * FROM enlaces WHERE sid = ? AND expira > ?', sid, now());
    if (!e) return { esperando: true };
    await run(env, 'DELETE FROM enlaces WHERE sid = ? OR expira < ?', sid, now());
    let u = await byId(env, e.uid);
    if (!u) fail(401, 'No se encontró la cuenta.');
    if (!isPro(u)) fail(402, `Tu cuenta (${u.email}) no tiene VIP activo. Actívalo en la web de TikZone (${precioTexto(u)}) y vuelve a entrar.`);
    u = await bindDevice(env, u, body.deviceId);
    return { licencia: await appLicense(env, u), cuenta: status(u) };
  },

  // Vinculación permanente de la cuenta de TikTok en el servidor (una por suscripción)
  'POST /api/tiktok': async (env, { body, ip }) => {
    if (await limited(env, `tt:${ip}`, 20, 60e3)) fail(429, 'Demasiados intentos.');
    const d = await verify(env, body.licencia, 'app');
    let u = d && (await byId(env, d.uid));
    if (!u) fail(401, 'Sesión no válida.');
    if (!isPro(u)) fail(402, 'Tu VIP ha terminado.');
    const reqDid = DEVICE_RE.test(String(body.deviceId || '')) ? await sha(String(body.deviceId)) : '';
    if (u.device_id && ((d.did && d.did !== u.device_id) || (reqDid && reqDid !== u.device_id))) {
      fail(401, 'Tu cuenta se abrió en otro equipo. Vuelve a iniciar sesión.');
    }
    const user = cleanTikTok(body.username);
    if (!TIKTOK_RE.test(user)) fail(400, 'Usuario de TikTok no válido (solo letras, números, punto y guion bajo).');
    if (u.tiktok && u.tiktok !== user) fail(409, `Tu suscripción ya está vinculada a @${u.tiktok}. Para cambiarla, abre un ticket de soporte en el Discord de TikZone.`);
    if (!u.tiktok) {
      const taken = await one(env, 'SELECT id FROM usuarios WHERE tiktok = ? AND id != ?', user, u.id);
      if (taken) fail(409, `@${user} ya está vinculada a otra cuenta de TikZone. Si es tuya, abre un ticket de soporte en el Discord de TikZone.`);
      // Solo se escribe si sigue vacío: el usuario vincula una vez; después solo un admin la cambia (/api/admin/tiktok).
      // El índice único usuarios_tiktok impide la misma cuenta de TikTok en dos cuentas aunque lleguen a la vez.
      try {
        await run(env, 'UPDATE usuarios SET tiktok = ?, tiktok_at = ? WHERE id = ? AND tiktok IS NULL', user, now(), u.id);
      } catch { fail(409, `@${user} ya está vinculada a otra cuenta de TikZone. Si es tuya, abre un ticket de soporte en el Discord de TikZone.`); }
      u = await byId(env, u.id);
      if (u.tiktok !== user) fail(409, `Tu suscripción ya está vinculada a @${u.tiktok}. Para cambiarla, abre un ticket de soporte en el Discord de TikZone.`);
    }
    return { licencia: await appLicense(env, u), link: { tiktokUsername: u.tiktok, linkedAt: Number(u.tiktok_at) || now() } };
  },

  // Cambiar la contraseña con la sesión abierta (por ejemplo, tras recibir una temporal del soporte).
  'POST /api/cambiar-clave': async (env, { request, body, ip }) => {
    if (await limited(env, `chg:${ip}`, 10, 10 * 60e3)) fail(429, 'Demasiados intentos. Prueba más tarde.');
    const { u, d } = await auth(env, request, true);
    if (u.hash && !(await checkPassword(body.actual, u.hash))) fail(400, 'La contraseña actual no es correcta.');
    // sin contraseña no hay nada que comprobar: se pide haber entrado hace poco, para que una sesión vieja o robada
    // no pueda ponerle una contraseña a la cuenta y quedársela
    if (!u.hash && !(Number(d.iat) > Math.floor(now() / 1000) - FRESH_LOGIN_S)) {
      fail(403, `Por seguridad, vuelve a entrar con ${otherLogin(u) || 'tu cuenta'} y pon la contraseña en los 15 minutos siguientes.`);
    }
    const pw = checkNewPassword(body.password);
    if (String(body.password2 ?? '') !== pw) fail(400, 'Las contraseñas no coinciden.');
    await run(env, 'UPDATE usuarios SET hash = ?, token_ver = token_ver + 1 WHERE id = ?', await hashPassword(pw), u.id);
    const v = await byId(env, u.id);
    return { token: await webToken(env, v), cuenta: status(v) };
  },

  'GET /api/yo': async (env, { request }) => {
    const u = await auth(env, request);
    return { cuenta: status(u), ...(u.verificado && adminList(env).includes(u.email) ? { admin: true } : {}) };
  },

  // Lista del panel: ver=vip (VIP activos), todos (cuentas registradas, las más nuevas primero) o novip
  // (registradas sin VIP); q busca cualquier correo. De 100 en 100 con p (página). Más los totales y el historial.
  'GET /api/admin/vips': async (env, { request, url }) => {
    const a = await admin(env, request);
    const q = cleanEmail(url.searchParams.get('q')).replace(/[%_\\]/g, '');
    const qt = q.replace(/^@+/, ''); // también se busca por la cuenta de TikTok vinculada (con o sin @)
    const ver = ['todos', 'novip'].includes(url.searchParams.get('ver')) ? url.searchParams.get('ver') : 'vip';
    const p = Math.min(1000, Math.max(0, Math.floor(Number(url.searchParams.get('p')) || 0)));
    const t = now();
    const page = (sql, ...args) => env.DB.prepare(`${sql} LIMIT ${ADMIN_PAGE + 1} OFFSET ${p * ADMIN_PAGE}`).bind(...args).all();
    const rows = q
      ? await page('SELECT * FROM usuarios WHERE email LIKE ? OR (? != \'\' AND tiktok LIKE ?) ORDER BY vip_hasta DESC, creado DESC', `%${q}%`, qt, `%${qt}%`)
      : ver === 'todos'
        ? await page('SELECT * FROM usuarios WHERE verificado = 1 OR hash IS NOT NULL ORDER BY creado DESC')
        : ver === 'novip'
          ? await page('SELECT * FROM usuarios WHERE (verificado = 1 OR hash IS NOT NULL) AND vip_hasta <= ? ORDER BY creado DESC', t)
          : await page('SELECT * FROM usuarios WHERE vip_hasta > ? ORDER BY vip_hasta ASC', t);
    const list = rows.results || [];
    const hist = await env.DB.prepare('SELECT email, dias, hasta, admin, nota, t FROM regalos ORDER BY id DESC LIMIT 30').all();
    const tot = await one(env, 'SELECT COUNT(*) AS n, SUM(CASE WHEN vip_src = ? THEN 1 ELSE 0 END) AS pp, SUM(CASE WHEN vip_src = ? AND prueba_hasta > ? THEN 1 ELSE 0 END) AS pr FROM usuarios WHERE vip_hasta > ?', 'paypal', 'paypal', t, t);
    const reg = await one(env, 'SELECT COUNT(*) AS n, SUM(CASE WHEN creado > ? THEN 1 ELSE 0 END) AS sem FROM usuarios WHERE verificado = 1 OR hash IS NOT NULL', t - 7 * DAY);
    return {
      yo: a.email, ver, p, mas: list.length > ADMIN_PAGE,
      usuarios: list.slice(0, ADMIN_PAGE).map(adminRow), historial: hist.results || [],
      activos: Number(tot?.n) || 0, paypal: Number(tot?.pp) || 0, prueba: Number(tot?.pr) || 0, // prueba: en la prueba gratis (cuentan en paypal)
      registrados: Number(reg?.n) || 0, nuevosSemana: Number(reg?.sem) || 0,
    };
  },

  // Regala días de VIP a un correo. Si aún no tiene cuenta, se crea vacía: al entrar con Discord, Google o
  // registrarse con ese correo, ya tendrá el VIP.
  'POST /api/admin/regalar': async (env, { request, body }) => {
    const a = await admin(env, request);
    const email = cleanEmail(body.email);
    if (!EMAIL_RE.test(email)) fail(400, 'Escribe un correo válido.');
    const dias = Math.floor(Number(body.dias));
    if (!(dias >= 1 && dias <= 3660)) fail(400, 'Elige entre 1 día y 10 años.');
    const nota = String(body.nota || '').trim().slice(0, 80) || null;
    let u = await byEmail(env, email);
    const nuevo = !u;
    if (!u) {
      await run(env, 'INSERT INTO usuarios (id, email, hash, verificado, creado) VALUES (?, ?, NULL, 0, ?)', crypto.randomUUID(), email, now());
      u = await byEmail(env, email);
    }
    const hasta = Math.max(Number(u.vip_hasta) || 0, now()) + dias * DAY;
    const regaloHasta = Math.max(Number(u.regalo_hasta) || 0, hasta);
    // si paga con PayPal se queda como «paypal», pero regalo_hasta protege los días regalados si PayPal se suspende
    const src = isPro(u) && u.vip_src === 'paypal' ? 'paypal' : 'regalo';
    await run(env, 'UPDATE usuarios SET vip_hasta = ?, regalo_hasta = ?, vip_src = ? WHERE id = ?', hasta, regaloHasta, src, u.id);
    await run(env, 'INSERT INTO regalos (email, dias, hasta, admin, nota, t) VALUES (?, ?, ?, ?, ?, ?)', email, dias, hasta, a.email, nota, now());
    return { nuevo, usuario: adminRow(await byId(env, u.id)) };
  },

  // Quita el VIP ya (la app lo pierde al renovar la licencia, como mucho en 3 días). Bloquea la sub actual para que no se reactive sola.
  'POST /api/admin/quitar': async (env, { request, body }) => {
    const a = await admin(env, request);
    const u = await byEmail(env, cleanEmail(body.email));
    if (!u) fail(404, 'No hay ninguna cuenta con ese correo.');
    const wasPaypal = !!u.sub_id && ['ACTIVE', 'SUSPENDED', 'APPROVED'].includes(String(u.sub_estado || ''));
    // sin VIP no se puede seguir cobrando: se cancela también en PayPal
    const cancelada = wasPaypal ? await cancelSub(env, u.sub_id, 'VIP retirado por soporte de TikZone') : false;
    await run(env, `UPDATE usuarios SET vip_hasta = ?, regalo_hasta = 0, vip_src = NULL, sub_bloqueada = COALESCE(sub_id, sub_bloqueada)${cancelada ? ", sub_estado = 'CANCELLED'" : ''} WHERE id = ?`, now(), u.id);
    await run(env, 'INSERT INTO regalos (email, dias, hasta, admin, nota, t) VALUES (?, 0, ?, ?, ?, ?)', u.email, now(), a.email, String(body.nota || '').trim().slice(0, 80) || 'VIP quitado', now());
    const v = await byId(env, u.id);
    // avisoPaypal: la suscripción seguía activa y no se pudo cancelar desde aquí (hay que hacerlo a mano en PayPal)
    return { usuario: adminRow(v), paypalCancelada: cancelada, avisoPaypal: wasPaypal && !cancelada };
  },

  // Crea un código de acceso para un correo (para quien no tiene Discord ni Google). El código se enseña UNA vez al admin;
  // en la base solo queda su huella. Vale una vez y en un solo PC, y se puede anular desde la lista.
  'POST /api/admin/crear-codigo': async (env, { request, body }) => {
    const a = await admin(env, request);
    const email = cleanEmail(body.email);
    if (!EMAIL_RE.test(email)) fail(400, 'Escribe un correo válido.');
    const vida = body.dias === 'vida';
    const dias = Math.round(Number(body.dias));
    if (!vida && !(dias >= 1 && dias <= 3650)) fail(400, 'Elige cuánto tiempo de VIP da el código.');
    const hasta = vida ? VIDA_MS : now() + dias * DAY;
    const codigo = newAccessCode();
    const uid = `codigo-${crypto.randomUUID()}`;
    const nota = String(body.nota || '').trim().slice(0, 80) || null;
    await run(env, 'INSERT INTO codigos_acceso (hash, uid, email, hasta, fin, admin, nota, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      await codeHash(codeCanon(codigo)), uid, email, hasta, codigo.slice(-4), a.email, nota, now());
    return { codigo, uid, email, hasta, vida };
  },

  // Últimos códigos creados en el panel, con su estado (sin usar, usado o anulado). El código entero no se puede ver.
  'GET /api/admin/codigos': async (env, { request }) => {
    await admin(env, request);
    const r = await env.DB.prepare(`SELECT ca.uid, ca.email, ca.hasta, ca.fin, ca.nota, ca.creado, ca.admin, cc.user_id, cc.t AS usado_t
      FROM codigos_acceso ca LEFT JOIN codigos_canjeados cc ON cc.uid = ca.uid ORDER BY ca.creado DESC LIMIT 30`).all();
    return {
      codigos: (r.results || []).map((c) => ({
        uid: c.uid, email: c.email, hasta: Number(c.hasta), fin: c.fin, nota: c.nota || '', creado: Number(c.creado), admin: c.admin,
        estado: !c.user_id ? 'sin-usar' : c.user_id === 'anulado' ? 'anulado' : 'usado', usado: Number(c.usado_t) || null,
      })),
    };
  },

  // Anula un código de acceso que se filtró. Si aún no se había usado, ya no se puede canjear. Si ya se usó, también
  // se quita el VIP regalado a esa cuenta (como «Quitar VIP»; la app lo pierde al renovar, como mucho en 3 días).
  'POST /api/admin/anular-codigo': async (env, { request, body }) => {
    const a = await admin(env, request);
    let d = null;
    if (body.uid) {
      // desde la lista de códigos creados en el panel
      const c = UID_CODIGO_RE.test(String(body.uid)) && (await one(env, 'SELECT * FROM codigos_acceso WHERE uid = ?', String(body.uid)));
      d = c ? { uid: c.uid, email: c.email } : null;
    } else {
      // un código antiguo caducado no hace falta anularlo: ya no vale; verify() lo trata igual que uno inválido
      d = await accessCode(env, body.codigo).catch(() => null);
    }
    if (!d) fail(400, 'Eso no es un código de acceso válido (o ya caducó).');
    const email = d.email;
    const usado = await one(env, 'SELECT * FROM codigos_canjeados WHERE uid = ?', d.uid);
    if (usado?.user_id === 'anulado') return { email, yaAnulado: true };
    if (!usado) {
      await run(env, 'INSERT OR IGNORE INTO codigos_canjeados (uid, email, user_id, t) VALUES (?, ?, ?, ?)', d.uid, email, 'anulado', 0); // t = 0: nunca se usó
    } else {
      await run(env, 'UPDATE codigos_canjeados SET user_id = ? WHERE uid = ?', 'anulado', d.uid);
      const u = await byId(env, usado.user_id);
      // solo se quita el VIP regalado: si esa cuenta paga con PayPal, su suscripción sigue
      if (u && u.vip_src !== 'paypal') await run(env, 'UPDATE usuarios SET vip_hasta = ?, regalo_hasta = 0, vip_src = NULL WHERE id = ?', Math.min(Number(u.vip_hasta) || 0, now()), u.id);
      else if (u) await run(env, 'UPDATE usuarios SET regalo_hasta = 0 WHERE id = ?', u.id);
    }
    await run(env, 'INSERT INTO regalos (email, dias, hasta, admin, nota, t) VALUES (?, 0, ?, ?, ?, ?)', email, now(), a.email, 'Código de acceso anulado', now());
    return { email, yaUsado: !!usado };
  },

  // Olvidó la contraseña (ticket en Discord): pone una temporal y cierra sus sesiones. El admin se la pasa
  // por el ticket y la persona la cambia en «Mi cuenta». Se anota en el historial.
  'POST /api/admin/clave': async (env, { request, body }) => {
    const a = await admin(env, request);
    const u = await byEmail(env, cleanEmail(body.email));
    if (!u) fail(404, 'No hay ninguna cuenta con ese correo.');
    const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const temporal = Array.from(bytes, (b) => abc[b % abc.length]).join('');
    await run(env, 'UPDATE usuarios SET hash = ?, token_ver = token_ver + 1 WHERE id = ?', await hashPassword(temporal), u.id);
    await run(env, 'INSERT INTO regalos (email, dias, hasta, admin, nota, t) VALUES (?, 0, ?, ?, ?, ?)', u.email, Number(u.vip_hasta) || 0, a.email, 'Contraseña temporal', now());
    return { temporal, usuario: adminRow(await byId(env, u.id)) };
  },

  // Soporte cambia o quita (tiktok vacío) la cuenta de TikTok vinculada de una cuenta. Solo admins (admin() responde
  // 404 a los demás). La app lo ve al abrirse y, como mucho, en 10 minutos; si quedó sin vincular, pide vincular otra.
  'POST /api/admin/tiktok': async (env, { request, body }) => {
    const a = await admin(env, request);
    const u = await byEmail(env, cleanEmail(body.email));
    if (!u) fail(404, 'No hay ninguna cuenta con ese correo.');
    const tt = cleanTikTok(body.tiktok);
    if (tt && !TIKTOK_RE.test(tt)) fail(400, 'Usuario de TikTok no válido (solo letras, números, punto y guion bajo; de 2 a 24).');
    if ((u.tiktok || '') === tt) return { usuario: adminRow(u), sinCambios: true };
    if (tt) {
      const taken = await one(env, 'SELECT email FROM usuarios WHERE tiktok = ? AND id != ?', tt, u.id);
      if (taken) fail(409, `@${tt} ya está vinculada a otra cuenta (${taken.email}). Quítasela primero.`);
    }
    try {
      await run(env, 'UPDATE usuarios SET tiktok = ?, tiktok_at = ? WHERE id = ?', tt || null, tt ? now() : null, u.id);
    } catch { fail(409, `@${tt} ya está vinculada a otra cuenta.`); }
    const nota = (tt ? (u.tiktok ? `TikTok: @${u.tiktok} → @${tt}` : `TikTok vinculado: @${tt}`) : `TikTok desvinculado: @${u.tiktok}`).slice(0, 80);
    await run(env, 'INSERT INTO regalos (email, dias, hasta, admin, nota, t) VALUES (?, 0, ?, ?, ?, ?)', u.email, Number(u.vip_hasta) || 0, a.email, nota, now());
    return { usuario: adminRow(await byId(env, u.id)) };
  },

  // Plan que le toca a esta cuenta: con días gratis si aún no usó la prueba; si no, el normal.
  'GET /api/paypal/plan': async (env, { request }) => {
    const u = await auth(env, request);
    const prueba = trialFor(u);
    const id = await planOrEmpty(env, prueba);
    return { planId: id, prueba: prueba && !!id, dias: TRIAL_DAYS, price: PRICE };
  },

  'POST /api/paypal/activar': async (env, { request, body }) => {
    const u = await auth(env, request);
    if (await limited(env, `pp_act:${u.id}`, 10, 60e3)) fail(429, 'Demasiados intentos. Espera un minuto.');
    const v = await syncSubscription(env, body.subscriptionID, u.id);
    return { cuenta: status(v || u) };
  },

  'POST /api/paypal/webhook': async (env, { request, raw }) => {
    if (!(await verifyWebhook(env, request, raw))) fail(400, 'Firma no válida.');
    const ev = JSON.parse(raw);
    const type = String(ev.event_type || '');
    const r = ev.resource || {};
    const refund = type === 'PAYMENT.SALE.REFUNDED' || type === 'PAYMENT.SALE.REVERSED';
    let subId = type.startsWith('BILLING.SUBSCRIPTION') ? r.id : r.billing_agreement_id;
    // el reembolso a veces no trae billing_agreement_id: se busca en el cobro original
    if (!subId && refund && /^[A-Z0-9]{6,40}$/.test(String(r.sale_id || ''))) {
      const s = await paypal(env, `/v1/payments/sale/${r.sale_id}`).catch(() => null);
      subId = s?.data?.billing_agreement_id;
    }
    if (!subId) return { ok: true };
    try {
      if (refund) {
        const owner = (await one(env, 'SELECT uid FROM subs WHERE id = ?', String(subId)))?.uid;
        const u = owner && (await byId(env, owner));
        if (u && u.vip_src === 'paypal') {
          const reg = Number(u.regalo_hasta) || 0;
          const keepReg = reg > now();
          // sin VIP no se puede seguir cobrando: se cancela también en PayPal
          const cancelada = await cancelSub(env, subId, 'Pago reembolsado');
          await run(
            env,
            'UPDATE usuarios SET vip_hasta = ?, vip_src = ?, sub_bloqueada = ?, sub_estado = ? WHERE id = ?',
            keepReg ? reg : now(), keepReg ? 'regalo' : null, String(subId), cancelada ? 'CANCELLED' : 'REFUNDED', u.id,
          );
        }
      } else {
        await syncSubscription(env, subId);
      }
    } catch (e) {
      // errores permanentes (suscripción ajena, bloqueada o inexistente): 200 para que PayPal no reintente días
      if (e instanceof HttpError && e.code >= 400 && e.code < 500) return { ok: true, ignorado: e.message };
      throw e;
    }
    return { ok: true };
  },
};

const SEC_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
};
const json = (code, obj) => new Response(JSON.stringify(obj), { status: code, headers: { ...SEC_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function handle(request, env) {
  const url = new URL(request.url);
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  try {
    await ensureSchema(env);
    const om = request.method === 'GET' && /^\/api\/(google|discord)\/(inicio|vuelta)$/.exec(url.pathname);
    if (om) return await (om[2] === 'inicio' ? oauthStart : oauthBack)(env, request, url, om[1]);
    const voz = request.method === 'POST' && url.pathname === '/api/voz';
    const fn = routes[`${request.method} ${url.pathname}`];
    if (!fn && !voz) return json(404, { error: 'No existe.' });
    const raw = request.method === 'POST' ? await request.text() : '';
    if (raw.length > 64e3) return json(413, { error: 'Demasiado grande.' });
    let body = {};
    if (raw) { try { body = JSON.parse(raw); } catch { fail(400, 'JSON no válido.'); } }
    if (typeof body !== 'object' || !body) body = {};
    if (voz) return await ttsSpeak(env, body, ip); // responde con el audio (mp3), no con JSON
    return json(200, await fn(env, { request, body, raw, ip, url }));
  } catch (e) {
    if (e instanceof HttpError) return json(e.code, { error: e.message, ...(e.extra || {}) });
    console.error(url.pathname, e);
    return json(500, { error: 'Error del servidor. Inténtalo de nuevo.' });
  }
}
