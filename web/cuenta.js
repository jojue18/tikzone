// Cuenta de TikZone en la web: crear cuenta (código de 6 dígitos al correo), entrar, Google, cambiar la
// contraseña y activar el VIP con PayPal. La API está en el mismo sitio (/api, nube/api.js).
// Necesita app.js antes ($, $$, toast, CONFIG).
const KEY = 'tz-web-token';
const store = {
  get: () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } },
  set: (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ } },
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const fmtDate = (ms) => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(route, body) {
  const token = store.get();
  let r;
  try {
    r = await fetch(route, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No hay conexión con el servidor. Inténtalo de nuevo.');
  }
  const j = await r.json().catch(() => ({}));
  if (j.devCodigo) toast(`Modo pruebas: tu código es ${j.devCodigo}`); // solo en local (npm run nube)
  if (r.status === 401 && token && route === '/api/yo') { store.set(''); }
  if (!r.ok) throw Object.assign(new Error(j.error || 'Algo salió mal. Inténtalo de nuevo.'), { status: r.status, data: j });
  return j;
}

// ---------- vistas ----------
let cfg = {};
let account = null;
let pending = ''; // correo esperando el código
function show(view) {
  $$('[data-view]').forEach((el) => { el.hidden = el.dataset.view !== view; });
}
function go(where) {
  $$('.form-msg').forEach((m) => { m.textContent = ''; m.className = 'form-msg'; });
  if (where === 'crear' || where === 'entrar') {
    const reg = where === 'crear';
    $$('[data-go]', $('.tabs')).forEach((b) => b.classList.toggle('on', b.dataset.go === where));
    // sin correo configurado no se pueden mandar códigos: las cuentas nuevas se crean con Discord/Google
    const social = !!(cfg.discord || cfg.google);
    // sin correo: una sola pantalla (entrar y crear son lo mismo con Discord/Google), sin formulario de correo
    const noForm = cfg.registro === false && social;
    const via = [cfg.discord && 'Discord', cfg.google && 'Google', !noForm && 'tu correo'].filter(Boolean);
    $('.tabs').hidden = noForm;
    $('#auth-h').textContent = noForm ? 'Entra en TikZone' : reg ? 'Crea tu cuenta' : 'Entra en tu cuenta';
    $('#auth-sub').textContent = noForm ? `Con tu cuenta de ${via.join(' o ')}. Si es la primera vez, tu cuenta de TikZone se crea sola.` : reg ? `Con ${via.join(' o ')}. Después activas el VIP.` : 'Con la cuenta que creaste en TikZone.';
    $('#btn-auth').textContent = reg ? 'Crear cuenta' : 'Entrar';
    const pw = $('#form-auth').password;
    pw.autocomplete = reg ? 'new-password' : 'current-password';
    pw.placeholder = reg ? 'Mínimo 8 caracteres' : 'Tu contraseña';
    $('#olvide').hidden = reg || noForm;
    $('#olvide-ayuda').hidden = true;
    $('#lbl-pw2').hidden = !reg;
    $('#discord').hidden = !cfg.discord;
    $('#google').hidden = !cfg.google;
    $('#form-auth').hidden = noForm;
    $('#solo-social').hidden = true;
    $('#or').hidden = !social || noForm;
    show('auth');
  } else if (where === 'verificar') {
    $('#ver-email').textContent = pending;
    show('verificar');
    setTimeout(() => $('#form-ver').codigo.focus(), 50);
  } else if (where === 'recuperar') {
    // sin códigos por correo: se recupera con un ticket en Discord (un admin pone una contraseña temporal)
    if (!cfg.codigoCorreo) { go('entrar'); $('#olvide-ayuda').hidden = false; return; }
    $('#rec-paso2').hidden = true;
    $('#btn-rec').textContent = 'Enviar código';
    $('#rec-sub').textContent = 'Escribe tu correo y te enviamos un código.';
    const em = $('#form-auth').email.value.trim();
    if (em) $('#form-rec').email.value = em;
    show('recuperar');
  } else {
    show('panel');
  }
  history.replaceState(null, '', where === 'panel' ? location.pathname : `#${where}`);
}
$$('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));

const busy = async (btn, fn) => {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
};
function signedIn(j, msg) {
  store.set(j.token);
  render(j.cuenta);
  if (msg) toast(msg);
  api('/api/yo').then((yo) => { $('#ir-admin').hidden = !yo.admin; }).catch(() => {});
}

// ---------- crear / entrar ----------
$('#form-auth').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $('#msg-auth');
  const reg = $('#btn-auth').textContent === 'Crear cuenta';
  const email = f.email.value.trim().toLowerCase();
  const password = f.password.value;
  msg.textContent = '';
  if (!EMAIL_RE.test(email)) { msg.textContent = 'Introduce un correo válido.'; return; }
  if (reg && password.length < 8) { msg.textContent = 'La contraseña debe tener al menos 8 caracteres.'; return; }
  if (!password) { msg.textContent = 'Escribe tu contraseña.'; return; }
  if (reg && password !== f.password2.value) { msg.textContent = 'Las contraseñas no coinciden.'; return; }
  busy($('#btn-auth'), async () => {
    try {
      if (reg) {
        const j = await api('/api/registro', { email, password, password2: f.password2.value });
        f.password2.value = '';
        // sin códigos por correo la cuenta queda lista al momento
        if (j.token) { signedIn(j, 'Cuenta creada'); f.password.value = ''; return; }
        pending = email;
        go('verificar');
      } else {
        signedIn(await api('/api/entrar', { email, password }), 'Sesión iniciada');
      }
      f.password.value = '';
    } catch (err) {
      if (err.data?.verificar) { pending = email; go('verificar'); return; }
      msg.textContent = err.message;
    }
  });
});

$('#google').addEventListener('click', () => { location.href = '/api/google/inicio'; });
$('#discord').addEventListener('click', () => { location.href = '/api/discord/inicio'; });

// ---------- código del correo ----------
const ver = $('#form-ver');
ver.codigo.addEventListener('input', () => {
  ver.codigo.value = ver.codigo.value.replace(/\D/g, '').slice(0, 6);
  if (ver.codigo.value.length === 6) ver.requestSubmit();
});
ver.addEventListener('submit', (e) => {
  e.preventDefault();
  const msg = $('#msg-ver');
  const codigo = ver.codigo.value;
  if (codigo.length !== 6) { msg.textContent = 'El código tiene 6 dígitos.'; return; }
  busy(ver.querySelector('button[type=submit]'), async () => {
    try {
      signedIn(await api('/api/verificar', { email: pending, codigo }), 'Cuenta creada');
      ver.reset();
    } catch (err) {
      msg.textContent = err.message;
      ver.codigo.select();
    }
  });
});
$('#reenviar').addEventListener('click', (e) => busy(e.target, async () => {
  const msg = $('#msg-ver');
  try {
    await api('/api/codigo-correo', { email: pending, tipo: 'registro' });
    msg.className = 'form-msg ok';
    msg.textContent = 'Te enviamos otro código.';
  } catch (err) { msg.className = 'form-msg'; msg.textContent = err.message; }
}));

// ---------- olvidé mi contraseña ----------
$('#form-rec').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $('#msg-rec');
  const email = f.email.value.trim().toLowerCase();
  msg.className = 'form-msg';
  msg.textContent = '';
  if (!EMAIL_RE.test(email)) { msg.textContent = 'Introduce un correo válido.'; return; }
  const step2 = !$('#rec-paso2').hidden;
  busy($('#btn-rec'), async () => {
    try {
      if (!step2) {
        await api('/api/codigo-correo', { email, tipo: 'recuperar' });
        $('#rec-paso2').hidden = false;
        $('#btn-rec').textContent = 'Cambiar contraseña';
        $('#rec-sub').textContent = 'Si ese correo tiene cuenta, te llegó un código. Escríbelo con tu contraseña nueva.';
        f.codigo.focus();
      } else {
        const cleanCode = f.codigo.value.replace(/\D/g, '');
        if (cleanCode.length !== 6) { msg.textContent = 'Escribe el código de 6 dígitos.'; return; }
        if (f.password.value.length < 8) { msg.textContent = 'La contraseña debe tener al menos 8 caracteres.'; return; }
        signedIn(await api('/api/restablecer', { email, codigo: cleanCode, password: f.password.value }), 'Contraseña cambiada');
        f.reset();
      }
    } catch (err) { msg.textContent = err.message; }
  });
});

// ---------- cambiar contraseña ----------
$('#form-clave').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $('#msg-clave');
  msg.textContent = '';
  if (f.password.value.length < 8) { msg.textContent = 'La contraseña debe tener al menos 8 caracteres.'; return; }
  if (f.password.value !== f.password2.value) { msg.textContent = 'Las contraseñas no coinciden.'; return; }
  busy($('#btn-clave'), async () => {
    try {
      signedIn(await api('/api/cambiar-clave', { actual: f.actual.value, password: f.password.value, password2: f.password2.value }), 'Contraseña guardada');
      f.reset();
      $('#clave').open = false;
    } catch (err) { msg.textContent = err.message; }
  });
});

$('#salir').addEventListener('click', () => { store.set(''); account = null; $('#ir-admin').hidden = true; go('entrar'); });

// ---------- panel ----------
function render(cuenta) {
  account = cuenta;
  if (!cuenta) return go('entrar');
  $('#acc-email').textContent = cuenta.email;
  const st = $('#acc-status');
  st.className = `status${cuenta.pro ? ' pro' : ''}`;
  const precio = cfg.price ? `${cfg.price.amount} ${cfg.price.currency}` : '';
  if (cuenta.pro && cuenta.prueba?.enCurso && cuenta.subscription?.state !== 'CANCELLED') {
    st.textContent = `Prueba gratis activa hasta el ${fmtDate(cuenta.prueba.hasta)}. Ese día PayPal cobra${precio ? ` ${precio}` : ''} el primer mes; si cancelas antes en PayPal, no pagas nada.`;
  } else if (cuenta.pro && cuenta.prueba?.enCurso) {
    st.textContent = `Prueba gratis hasta el ${fmtDate(cuenta.prueba.hasta)} (cancelada, no se te cobrará).`;
  } else if (cuenta.pro) {
    const via = cuenta.source === 'paypal'
      ? (cuenta.subscription?.state === 'CANCELLED' ? 'cancelado, sin más cobros' : 'se renueva cada mes con PayPal')
      : 'regalado por TikZone';
    st.textContent = `VIP activo hasta el ${fmtDate(cuenta.until)} (${via}).`;
  } else {
    st.textContent = cuenta.until ? `Tu VIP terminó el ${fmtDate(cuenta.until)}. Renuévalo para volver a jugar.` : 'Tu cuenta está lista. Activa el VIP para poder entrar en la app.';
  }
  $('#pagar').hidden = cuenta.pro;
  $('#listo').hidden = !cuenta.pro;
  $('#gestionar').hidden = cuenta.source !== 'paypal';
  const prov = cuenta.discord ? 'Discord' : cuenta.google ? 'Google' : '';
  $('#lbl-actual').hidden = !cuenta.password;
  $('#clave').querySelector('summary').textContent = cuenta.password ? 'Cambiar contraseña' : 'Poner una contraseña (para entrar también con tu correo)';
  $('#como-entrar').textContent = prov && !cuenta.password ? ` (botón «Continuar con ${prov}»)` : '';
  go('panel');
  if (!cuenta.pro) loadPayPal();
}

// ---------- PayPal ----------
let ppState = 'idle';
function loadPayPal() {
  if (ppState !== 'idle') return;
  const box = $('#paypal-buttons');
  if (!cfg.paypalClientId || !cfg.paypalPlanId) {
    box.innerHTML = '<div class="pp-off">El pago con PayPal se activará muy pronto. Si necesitas el VIP ya, escríbenos en Discord.</div>';
    return;
  }
  ppState = 'loading';
  // el plan depende de la cuenta: con días gratis si aún no usó la prueba
  api('/api/paypal/plan').catch(() => ({ planId: cfg.paypalPlanId, prueba: false })).then((pl) => showPayPal(pl));
}
function showPayPal(pl) {
  const box = $('#paypal-buttons');
  const planId = pl.planId || cfg.paypalPlanId;
  const precio = cfg.price ? `${cfg.price.amount} ${cfg.price.currency}` : '';
  const nota = $('#pay-prueba');
  nota.hidden = !pl.prueba;
  nota.textContent = pl.prueba ? `${pl.dias} días gratis con todo incluido. Luego ${precio} al mes.` : '';
  $('#pay-info').textContent = pl.prueba
    ? `Hoy no pagas nada. PayPal cobra el primer mes cuando terminan los ${pl.dias} días; si cancelas antes en PayPal, no se te cobra. Puedes usar tu saldo o una tarjeta.`
    : 'Paga con PayPal o con tarjeta. El VIP se activa solo en unos segundos.';
  if (window.paypal?.Buttons) { renderButtons(planId); return; }
  const s = document.createElement('script');
  s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(cfg.paypalClientId)}&vault=true&intent=subscription&currency=USD&locale=es_ES`;
  s.onload = () => renderButtons(planId);
  s.onerror = () => { ppState = 'idle'; box.innerHTML = '<div class="pp-off">No se pudo cargar PayPal. Revisa tu conexión o desactiva el bloqueador de anuncios.</div>'; };
  document.head.appendChild(s);
}
function renderButtons(planId) {
  ppState = 'ready';
  $('#paypal-buttons').innerHTML = '';
  window.paypal.Buttons({
    style: { shape: 'rect', color: 'gold', layout: 'vertical', label: 'subscribe', height: 48 },
    createSubscription: (data, actions) => actions.subscription.create({
      plan_id: planId,
      custom_id: account.id, // así el servidor sabe de qué cuenta es el pago
      application_context: { brand_name: 'TikZone', shipping_preference: 'NO_SHIPPING', user_action: 'SUBSCRIBE_NOW' },
    }),
    onApprove: (data) => confirmPayment(data.subscriptionID),
    onError: () => { $('#msg-pago').textContent = 'PayPal no pudo completar el pago. Inténtalo de nuevo.'; },
    onCancel: () => toast('Pago cancelado'),
    }).render('#paypal-buttons').catch(() => {
    $('#msg-pago').textContent = 'No se pudieron mostrar los botones de PayPal. Recarga la página o desactiva el bloqueador.';
    });
}

// PayPal tarda unos segundos en marcar la suscripción como activa: se reintenta y, si no, el aviso
// de PayPal (webhook) la activa en cuanto llegue.
async function confirmPayment(id) {
  const msg = $('#msg-pago');
  msg.className = 'form-msg ok';
  msg.textContent = 'Confirmando tu pago con PayPal…';
  for (let i = 0; i < 8; i++) {
    try {
      const j = await api('/api/paypal/activar', { subscriptionID: id });
      if (j.cuenta.pro) { msg.textContent = ''; render(j.cuenta); toast(j.cuenta.prueba?.enCurso ? 'Prueba gratis activada' : 'VIP activado'); return; }
    } catch (err) {
      // la prueba gratis ya se usó: la suscripción se canceló sola; se enseñan los botones del plan normal
      if (err.data?.pruebaUsada) { msg.className = 'form-msg'; msg.textContent = err.message.replace(/ recarga la página y/, ''); ppState = 'idle'; loadPayPal(); return; }
      if (err.status && err.status !== 404 && err.status < 500) { msg.className = 'form-msg'; msg.textContent = err.message; return; }
    }
    await sleep(3000);
  }
  msg.textContent = `Pago recibido (${id}). La activación puede tardar unos minutos: recarga esta página en un rato. Si no se activa, escríbenos en Discord con ese número.`;
}

// ---------- arranque ----------
(async () => {
  // vuelta de Discord o Google: #sesion=<token> (#google= en versiones anteriores)
  const m = /^#(?:sesion|google)=([\w.-]+)$/.exec(location.hash);
  if (m) { store.set(m[1]); history.replaceState(null, '', location.pathname); }
  // sin respuesta (vista previa sin API): Discord es la vía principal, sin formulario de correo
  try { cfg = await api('/api/config'); } catch { cfg = { discord: true, registro: false }; }
  const hash = location.hash.slice(1);
  if (store.get()) {
    try { const yo = await api('/api/yo'); render(yo.cuenta); $('#ir-admin').hidden = !yo.admin; if (m) toast('Sesión iniciada'); return; } catch { store.set(''); }
  }
  go(['crear', 'entrar', 'recuperar'].includes(hash) ? hash : 'entrar');
})();
