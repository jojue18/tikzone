// Panel de administración de TikZone: da VIP firmando un código (licencia Ed25519, el mismo formato que
// scripts/codigo-acceso.mjs) EN ESTE NAVEGADOR con la llave privada que elige el administrador.
// La llave solo vive en memoria mientras la pestaña está abierta: no se sube, no se guarda.
// Sin la llave, esta página no sirve para nada (por eso puede estar publicada junto a la web).
(() => {
  const PUBLIC_X = 'gjogeLYyaRVdFDN-9PnxtAPS8zDKgdQonoV6HZf36n8'; // clave pública de la app (electron/licenseKey.cjs)
  const DESCARGA = 'https://github.com/jojue18/tikzone-releases/releases/latest/download/TikZone-Setup.exe';
  const HIST = 'tz-admin-vip';
  const VIDA = Math.floor(Date.UTC(2100, 0, 1) / 1000); // «de por vida» (la app lo muestra así)

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const enc = new TextEncoder();
  const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const b64uJson = (o) => b64u(enc.encode(JSON.stringify(o)));
  const fmtDate = (s) => new Date(s * 1000).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  const hasta = (exp) => (exp >= VIDA ? 'De por vida' : `Hasta el ${fmtDate(exp)}`);
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.k);
    toast.k = setTimeout(() => el.classList.remove('show'), 2600);
  }
  const hist = {
    get() { try { return JSON.parse(localStorage.getItem(HIST) || '[]'); } catch { return []; } },
    add(item) { try { localStorage.setItem(HIST, JSON.stringify([item, ...hist.get()].slice(0, 500))); } catch { /* sin almacenamiento */ } },
  };

  // ---------- 1. llave ----------
  let key = null;
  async function loadKey(file) {
    const msg = $('#msg-llave');
    msg.className = 'form-msg';
    msg.textContent = '';
    try {
      if (!crypto?.subtle) throw new Error('Este navegador no permite firmar aquí. Abre el panel con Chrome o Edge actualizados.');
      const pem = await file.text();
      const m = pem.match(/-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/);
      if (!m) throw new Error('Ese archivo no es una llave privada. Elige «licencias.pem» de la carpeta claves-privadas.');
      const der = Uint8Array.from(atob(m[1].replace(/\s+/g, '')), (c) => c.charCodeAt(0));
      let k;
      try { k = await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, true, ['sign']); } catch {
        throw new Error('No se pudo leer la llave. Usa Chrome o Edge actualizados y el archivo «licencias.pem».');
      }
      const jwk = await crypto.subtle.exportKey('jwk', k);
      if (jwk.x !== PUBLIC_X) throw new Error('Esta llave no es la de TikZone: los códigos que creara no funcionarían en la app.');
      key = k;
      $('#paso-llave').hidden = true;
      $('#panel').hidden = false;
      $('#cerrar').hidden = false;
      renderHist();
      $('#form-vip').email.focus();
      toast('Llave correcta. Ya puedes dar VIP.');
    } catch (err) {
      msg.textContent = err.message;
    } finally {
      $('#llave').value = '';
    }
  }
  $('#llave').addEventListener('change', (e) => e.target.files[0] && loadKey(e.target.files[0]));
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && loadKey(e.dataTransfer.files[0]));
  $('#cerrar').addEventListener('click', () => { key = null; location.reload(); });

  // ---------- 2. dar VIP ----------
  let dias = 30;
  $$('#dur button').forEach((b) => b.addEventListener('click', () => {
    dias = Number(b.dataset.d);
    $$('#dur button').forEach((x) => x.classList.toggle('on', x === b));
  }));

  async function firmar(email) {
    const iat = Math.floor(Date.now() / 1000);
    const exp = dias === 0 ? VIDA : iat + dias * 86400;
    const payload = { sub: email, uid: `vip-${crypto.randomUUID()}`, plan: 'pro', src: 'codigo', until: exp * 1000, aud: 'app', iat, exp };
    if (dias === 0) payload.vida = true;
    const h = b64uJson({ alg: 'EdDSA', typ: 'JWT' });
    const p = b64uJson(payload);
    const s = await crypto.subtle.sign({ name: 'Ed25519' }, key, enc.encode(`${h}.${p}`));
    return { code: `${h}.${p}.${b64u(s)}`, iat, exp };
  }

  let ultimo = null;
  const mensaje = (v) => [
    'Tu VIP de TikZone ya está activo.',
    '',
    `1. Descarga la app: ${DESCARGA}`,
    '2. Ábrela y pulsa «Tengo un código VIP».',
    `3. Correo: ${v.email}`,
    `4. Código: ${v.code}`,
    '',
    `Duración: ${hasta(v.exp)}.`,
  ].join('\n');

  $('#form-vip').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = $('#msg-vip');
    msg.textContent = '';
    const email = f.email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Escribe un correo válido.'; return; }
    if (!key) { msg.textContent = 'Vuelve a abrir tu llave.'; return; }
    try {
      const r = await firmar(email);
      ultimo = { email, ...r, nota: f.nota.value.trim() };
      hist.add(ultimo);
      $('#res-email').textContent = email;
      $('#res-hasta').textContent = hasta(r.exp);
      $('#res-codigo').value = r.code;
      $('#resultado').hidden = false;
      f.reset();
      renderHist();
      toast('VIP creado');
    } catch {
      msg.textContent = 'No se pudo firmar el código. Recarga el panel y vuelve a abrir la llave.';
    }
  });

  const copy = async (text, ok) => {
    try { await navigator.clipboard.writeText(text); toast(ok); } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(ok);
    }
  };
  $('#copiar-codigo').addEventListener('click', () => ultimo && copy(ultimo.code, 'Código copiado'));
  $('#copiar-mensaje').addEventListener('click', () => ultimo && copy(mensaje(ultimo), 'Mensaje copiado'));
  $('#bajar-codigo').addEventListener('click', () => {
    if (!ultimo) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([mensaje(ultimo) + '\n'], { type: 'text/plain' }));
    a.download = `TikZone-VIP-${ultimo.email.replace(/[^a-z0-9._-]/gi, '_')}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---------- 3. historial ----------
  function renderHist() {
    const q = $('#buscar').value.trim().toLowerCase();
    const now = Date.now() / 1000;
    const rows = hist.get().filter((v) => !q || v.email.includes(q));
    const box = $('#historial');
    box.textContent = '';
    if (!rows.length) {
      const d = document.createElement('div');
      d.className = 'vacio';
      d.textContent = q ? 'Ningún VIP con ese correo.' : 'Aún no has dado ningún VIP desde este navegador.';
      box.append(d);
      return;
    }
    for (const v of rows) {
      const row = document.createElement('div');
      row.className = 'fila';
      const who = document.createElement('div');
      const em = document.createElement('div'); em.className = 'em'; em.textContent = v.email;
      const sub = document.createElement('div'); sub.className = 'sub'; sub.textContent = `Dado el ${fmtDate(v.iat)}${v.nota ? ` · ${v.nota}` : ''}`;
      who.append(em, sub);
      const st = document.createElement('div');
      const activo = v.exp > now;
      st.className = `st ${activo ? 'ok' : 'off'}`;
      st.textContent = activo ? hasta(v.exp) : `Venció el ${fmtDate(v.exp)}`;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn ghost sm'; btn.textContent = 'Copiar mensaje';
      btn.addEventListener('click', () => copy(mensaje(v), 'Mensaje copiado'));
      row.append(who, st, btn);
      box.append(row);
    }
  }
  $('#buscar').addEventListener('input', renderHist);
})();
