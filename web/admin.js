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

  // A quien no es admin (o no ha entrado) se le enseña una página de «no encontrada»: ni rastro del panel.
  function noExiste() {
    document.title = 'Página no encontrada · TikZone';
    $('#cargando').hidden = true;
    $('#no-existe').hidden = false;
    $('#panel').hidden = true;
  }

  // ---------- lista y estadísticas ----------
  const origen = (u) => (u.source === 'paypal' ? (u.subscription?.state === 'ACTIVE' ? 'PayPal' : 'PayPal (cancelado)') : 'Regalo');
  const como = (u) => [u.discord && 'Discord', u.google && 'Google', u.password && 'correo'].filter(Boolean).join(' · ') || 'aún no ha entrado';
  const alta = (u) => (u.registrado
    ? (u.creado ? `registrado el ${fmt(u.creado)}` : 'registrado') + (u.confirmado ? '' : ' · correo sin confirmar')
    : 'sin registrar (VIP guardado)');
  function fila(u) {
    const st = u.pro ? `<span class="st ok">Hasta el ${fmt(u.until)}</span>` : `<span class="st off">${u.until ? `Terminó el ${fmt(u.until)}` : 'Sin VIP'}</span>`;
    const tt = u.tiktok ? ` · @${esc(u.tiktok)}` : '';
    return `<div class="fila fila-u">
      <div><div class="em">${esc(u.email)}</div><div class="sub">${u.pro ? `${origen(u)} · ` : ''}${esc(como(u))}${tt} · ${alta(u)}</div></div>
      ${st}
      <div class="acc">
        <button type="button" class="btn ghost xs" data-mas="${esc(u.email)}">+1 mes</button>
        ${u.password ? `<button type="button" class="btn ghost xs" data-clave="${esc(u.email)}" title="Para quien olvidó su contraseña (ticket en Discord)">Contraseña temporal</button>` : ''}
        ${u.pro ? `<button type="button" class="btn ghost xs bad" data-quitar="${esc(u.email)}">Quitar</button>` : ''}
      </div>
    </div>`;
  }
  const TITULO = { vip: 'VIP activos', todos: 'Todos los registrados', novip: 'Registrados sin VIP' };
  const VACIO = { vip: 'Todavía no hay nadie con VIP.', todos: 'Todavía no se ha registrado nadie.', novip: 'Todos los registrados tienen VIP.' };
  function pintar(d, q, sumar) {
    $('#n-registrados').textContent = d.registrados;
    $('#n-semana').textContent = d.nuevosSemana ? `+${d.nuevosSemana} esta semana` : '';
    $('#n-activos').textContent = d.activos;
    $('#n-paypal').textContent = d.paypal;
    $('#n-regalo').textContent = d.activos - d.paypal;
    $('#lista-t').textContent = q ? `Resultados para «${q}»` : TITULO[ver];
    $('#ver').hidden = !!q;
    const html = d.usuarios.map(fila).join('');
    if (sumar) $('#lista').insertAdjacentHTML('beforeend', html);
    else $('#lista').innerHTML = html || `<div class="vacio">${q ? 'Ningún correo coincide.' : VACIO[ver]}</div>`;
    $('#mas').hidden = !d.mas;
    $('#historial').innerHTML = d.historial.length ? d.historial.map((h) => `<div class="fila">
        <div><div class="em">${esc(h.email)}</div><div class="sub">${h.dias ? `+${durTxt(h.dias)}` : h.nota === 'Contraseña temporal' ? '' : 'VIP quitado'}${h.nota ? `${h.dias || h.nota !== 'Contraseña temporal' ? ' · ' : ''}${esc(h.nota)}` : ''} · por ${esc(h.admin)}</div></div>
        <span class="st">${fmt(h.t)}</span><span></span>
      </div>`).join('') : '<div class="vacio">Aún no has regalado ni quitado VIP.</div>';
  }
  let q = '';
  let ver = 'vip';
  let pag = 0;
  // sumar: «Cargar más» añade la página siguiente; si no, vuelve a la primera
  async function cargar(sumar = false) {
    pag = sumar ? pag + 1 : 0;
    const qs = new URLSearchParams({ ver, p: String(pag) });
    if (q) qs.set('q', q);
    pintar(await api(`/api/admin/vips?${qs}`), q, sumar);
  }
  $('#ver').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b || b.dataset.v === ver) return;
    ver = b.dataset.v;
    for (const x of $('#ver').children) { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }
    cargar().catch((err) => toast(err.message));
  });
  $('#mas').addEventListener('click', async () => {
    $('#mas').disabled = true;
    try { await cargar(true); } catch (err) { toast(err.message); } finally { $('#mas').disabled = false; }
  });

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
    const clave = e.target.closest('[data-clave]');
    if (!mas && !quitar && !clave) return;
    const btn = mas || quitar || clave;
    btn.disabled = true;
    try {
      if (clave) {
        const email = clave.dataset.clave;
        if (!confirm(`¿Poner una contraseña temporal a ${email}? Se cerrarán sus sesiones abiertas. Hazlo solo si te lo pidió por un ticket en Discord y comprobaste que es su cuenta.`)) return;
        const r = await api('/api/admin/clave', { email });
        const texto = `Hola, tu contraseña temporal de TikZone es: ${r.temporal}
Entra en ${WEB}/cuenta.html con ${email} y cámbiala en «Cambiar contraseña».`;
        await navigator.clipboard?.writeText(texto).catch(() => {});
        await cargar();
        prompt('Contraseña temporal (el mensaje para el ticket ya está copiado):', r.temporal);
      }
      if (mas) { await regalar(mas.dataset.mas, 30, ''); toast('Un mes más de VIP'); }
      if (quitar) {
        const email = quitar.dataset.quitar;
        if (!confirm(`¿Quitar el VIP a ${email} ahora? En la app lo perderá en un máximo de 3 días.`)) return;
        const r = await api('/api/admin/quitar', { email });
        await cargar();
        toast(r.paypalCancelada ? 'VIP quitado y suscripción de PayPal cancelada' : 'VIP quitado');
        if (r.avisoPaypal) alert('Ojo: no se pudo cancelar su suscripción de PayPal y seguirá pagando. Cancélala desde tu PayPal (Actividad, la suscripción, Cancelar).');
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
    if (!token()) return noExiste();
    try {
      await cargar();
      document.title = 'TikZone · Administración';
      $('#aviso').hidden = true;
      $('#tag').hidden = false;
      $('#mi-cuenta').hidden = false;
      $('#panel').hidden = false;
    } catch (err) {
      if (err.code === 0) { $('#cargando').textContent = err.message; toast(err.message); } else noExiste();
    }
  })();
})();
