// Panel de administración de TikZone: regalar, alargar o quitar VIP por correo (API /api/admin/*, nube/api.js).
// Usa la misma sesión que «Mi cuenta» (cuenta.html). Solo funciona con una cuenta de ADMIN_EMAILS.
(() => {
  const KEY = 'tz-web-token';
  const WEB = location.origin;
  const $ = (s) => document.querySelector(s);
  const token = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const fmt = (ms) => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  const DUR = { 7: '7 días', 30: '1 mes', 90: '3 meses', 365: '1 año' };
  const durTxt = (d) => DUR[d] || `${d} días`;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.k);
    toast.k = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function api(route, body) {
    let r;
    try {
      r = await fetch(route, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token()}` },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch { throw Object.assign(new Error('No hay conexión con el servidor.'), { code: 0 }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Algo salió mal.'), { code: r.status });
    return j;
  }

  function aviso(t, p, btn) {
    $('#aviso').hidden = false;
    $('#panel').hidden = true;
    $('#aviso-t').textContent = t;
    $('#aviso-p').textContent = p;
    $('#aviso-btn').hidden = !btn;
  }

  // ---------- lista y estadísticas ----------
  const origen = (u) => (u.source === 'paypal' ? (u.subscription?.state === 'ACTIVE' ? 'PayPal' : 'PayPal (cancelado)') : 'Regalo');
  const como = (u) => [u.discord && 'Discord', u.google && 'Google', u.password && 'correo'].filter(Boolean).join(' · ') || 'aún no ha entrado';
  function fila(u) {
    const st = u.pro ? `<span class="st ok">Hasta el ${fmt(u.until)}</span>` : `<span class="st off">${u.until ? `Terminó el ${fmt(u.until)}` : 'Sin VIP'}</span>`;
    return `<div class="fila fila-u">
      <div><div class="em">${esc(u.email)}</div><div class="sub">${u.pro ? `${origen(u)} · ` : ''}${esc(como(u))}</div></div>
      ${st}
      <div class="acc">
        <button type="button" class="btn ghost xs" data-mas="${esc(u.email)}">+1 mes</button>
        ${u.pro ? `<button type="button" class="btn ghost xs bad" data-quitar="${esc(u.email)}">Quitar</button>` : ''}
      </div>
    </div>`;
  }
  function pintar(d, q) {
    $('#n-activos').textContent = d.activos;
    $('#n-paypal').textContent = d.paypal;
    $('#n-regalo').textContent = d.activos - d.paypal;
    $('#lista-t').textContent = q ? `Resultados para «${q}»` : 'VIP activos';
    $('#lista').innerHTML = d.usuarios.length ? d.usuarios.map(fila).join('')
      : `<div class="vacio">${q ? 'Ningún correo coincide.' : 'Todavía no hay nadie con VIP.'}</div>`;
    $('#historial').innerHTML = d.historial.length ? d.historial.map((h) => `<div class="fila">
        <div><div class="em">${esc(h.email)}</div><div class="sub">${h.dias ? `+${durTxt(h.dias)}` : 'VIP quitado'}${h.nota && h.dias ? ` · ${esc(h.nota)}` : ''} · por ${esc(h.admin)}</div></div>
        <span class="st">${fmt(h.t)}</span><span></span>
      </div>`).join('') : '<div class="vacio">Aún no has regalado ni quitado VIP.</div>';
  }
  let q = '';
  async function cargar() {
    pintar(await api(`/api/admin/vips${q ? `?q=${encodeURIComponent(q)}` : ''}`), q);
  }

  // ---------- regalar ----------
  let dias = 30;
  let ultimo = '';
  $('#dur').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-d]');
    if (!b) return;
    dias = Number(b.dataset.d);
    for (const x of $('#dur').children) { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }
    $('#dar').textContent = `Dar ${durTxt(dias)} de VIP`;
  });
  async function regalar(email, d, nota) {
    const r = await api('/api/admin/regalar', { email, dias: d, nota });
    ultimo = `Hola, ya tienes TikZone VIP hasta el ${fmt(r.usuario.until)}. Descarga la app en ${WEB}/ y entra con «Continuar con Discord» usando el correo ${r.usuario.email}.`;
    $('#res-texto').textContent = `${r.usuario.email} tiene VIP hasta el ${fmt(r.usuario.until)}.${r.nuevo ? ' Aún no tenía cuenta: lo tendrá al entrar con Discord con ese correo.' : ''}`;
    $('#resultado').hidden = false;
    await cargar();
    return r;
  }
  $('#form-vip').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = $('#msg-vip');
    msg.textContent = '';
    const email = f.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Escribe un correo válido.'; return; }
    $('#dar').disabled = true;
    try {
      await regalar(email, dias, f.nota.value);
      f.reset();
      toast('VIP regalado');
    } catch (err) { msg.textContent = err.message; } finally { $('#dar').disabled = false; }
  });
  $('#copiar-mensaje').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ultimo); toast('Mensaje copiado'); } catch { toast('No se pudo copiar'); }
  });

  // ---------- acciones de la lista ----------
  $('#lista').addEventListener('click', async (e) => {
    const mas = e.target.closest('[data-mas]');
    const quitar = e.target.closest('[data-quitar]');
    if (!mas && !quitar) return;
    const btn = mas || quitar;
    btn.disabled = true;
    try {
      if (mas) { await regalar(mas.dataset.mas, 30, ''); toast('Un mes más de VIP'); }
      if (quitar) {
        const email = quitar.dataset.quitar;
        if (!confirm(`¿Quitar el VIP a ${email} ahora? En la app lo perderá en un máximo de 3 días.`)) return;
        const r = await api('/api/admin/quitar', { email });
        await cargar();
        toast('VIP quitado');
        if (r.avisoPaypal) alert('Ojo: esa persona tiene una suscripción de PayPal activa y seguirá pagando. Cancélala desde tu PayPal (Actividad, la suscripción, Cancelar) si ya no debe cobrarse.');
      }
    } catch (err) { toast(err.message); } finally { btn.disabled = false; }
  });
  let t;
  $('#buscar').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { q = e.target.value.trim(); cargar().catch((err) => toast(err.message)); }, 300);
  });

  // ---------- inicio ----------
  (async () => {
    if (!token()) return aviso('Entra primero', 'Inicia sesión en tu cuenta de TikZone (con Discord) y vuelve a esta página.', true);
    try {
      await cargar();
      $('#aviso').hidden = true;
      $('#panel').hidden = false;
    } catch (err) {
      if (err.code === 401) aviso('Tu sesión ha caducado', 'Vuelve a entrar en tu cuenta y abre otra vez el panel.', true);
      else if (err.code === 403) aviso('Sin permiso', 'Esta cuenta no es administradora de TikZone.', false);
      else aviso('No se pudo cargar', err.message, false);
    }
  })();
})();
