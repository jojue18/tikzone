// Panel de administración de TikZone: regalar, alargar o quitar VIP por correo y ver, cambiar o quitar la cuenta de
// TikTok vinculada de cada usuario (API /api/admin/*, nube/api.js).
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
  const origen = (u) => (u.source === 'paypal'
    ? (u.prueba?.enCurso ? (u.subscription?.state === 'ACTIVE' ? 'Prueba gratis' : 'Prueba gratis (cancelada)') : u.subscription?.state === 'ACTIVE' ? 'PayPal' : 'PayPal (cancelado)')
    : 'Regalo');
  const como = (u) => [u.discord && 'Discord', u.google && 'Google', u.password && 'correo'].filter(Boolean).join(' · ') || 'aún no ha entrado';
  const alta = (u) => (u.registrado
    ? (u.creado ? `registrado el ${fmt(u.creado)}` : 'registrado') + (u.confirmado ? '' : ' · correo sin confirmar')
    : 'sin registrar (VIP guardado)');
  function fila(u) {
    const st = u.pro ? `<span class="st ok">Hasta el ${fmt(u.until)}</span>` : `<span class="st off">${u.until ? `Terminó el ${fmt(u.until)}` : 'Sin VIP'}</span>`;
    const tt = u.tiktok
      ? `<div class="tt"><span>TikTok</span> <b>@${esc(u.tiktok)}</b></div>`
      : '<div class="tt none">Sin cuenta de TikTok vinculada</div>';
    return `<div class="fila fila-u">
      <div><div class="em">${esc(u.email)}</div>${tt}<div class="sub">${u.pro ? `${origen(u)} · ` : ''}${esc(como(u))} · ${alta(u)}</div></div>
      ${st}
      <div class="acc">
        <button type="button" class="btn ghost xs" data-tt="${esc(u.email)}" data-tt-val="${esc(u.tiktok || '')}">${u.tiktok ? 'Cambiar TikTok' : 'Vincular TikTok'}</button>
        <button type="button" class="btn ghost xs" data-mas="${esc(u.email)}">+1 mes</button>
        ${u.password ? `<button type="button" class="btn ghost xs" data-clave="${esc(u.email)}" title="Para quien olvidó su contraseña (ticket en Discord)">Contraseña temporal</button>` : ''}
        ${u.pro ? `<button type="button" class="btn ghost xs bad" data-quitar="${esc(u.email)}">Quitar</button>` : ''}
      </div>
    </div>`;
  }
  // Historial: VIP regalado o quitado, contraseña temporal y cambios de la cuenta de TikTok
  const soloNota = (h) => !h.dias && h.nota && (h.nota === 'Contraseña temporal' || h.nota === 'VIP quitado' || h.nota.startsWith('TikTok'));
  const detalle = (h) => (soloNota(h) ? h.nota : `${h.dias ? `+${durTxt(h.dias)}` : 'VIP quitado'}${h.nota ? ` · ${h.nota}` : ''}`);
  const TITULO = { vip: 'VIP activos', todos: 'Todos los registrados', novip: 'Registrados sin VIP' };
  const VACIO = { vip: 'Todavía no hay nadie con VIP.', todos: 'Todavía no se ha registrado nadie.', novip: 'Todos los registrados tienen VIP.' };
  function pintar(d, q, sumar) {
    $('#n-registrados').textContent = d.registrados;
    $('#n-semana').textContent = d.nuevosSemana ? `+${d.nuevosSemana} esta semana` : '';
    $('#n-activos').textContent = d.activos;
    $('#n-paypal').textContent = d.paypal - (d.prueba || 0);
    $('#n-prueba').textContent = d.prueba ? `+${d.prueba} en prueba gratis` : '';
    $('#n-regalo').textContent = d.activos - d.paypal;
    $('#lista-t').textContent = q ? `Resultados para «${q}»` : TITULO[ver];
    $('#ver').hidden = !!q;
    const html = d.usuarios.map(fila).join('');
    if (sumar) $('#lista').insertAdjacentHTML('beforeend', html);
    else $('#lista').innerHTML = html || `<div class="vacio">${q ? 'Ningún correo ni cuenta de TikTok coincide.' : VACIO[ver]}</div>`;
    $('#mas').hidden = !d.mas;
    $('#historial').innerHTML = d.historial.length ? d.historial.map((h) => `<div class="fila">
        <div><div class="em">${esc(h.email)}</div><div class="sub">${esc(detalle(h))} · por ${esc(h.admin)}</div></div>
        <span class="st">${fmt(h.t)}</span><span></span>
      </div>`).join('') : '<div class="vacio">Aún no hay movimientos.</div>';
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
  $('#form-anular').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = $('#msg-anular');
    msg.textContent = '';
    const codigo = f.codigo.value.replace(/\s+/g, '');
    if (!/^TZ[A-Z2-9]{20}$/i.test(codigo.replace(/-/g, '')) && codigo.split('.').length !== 3) { msg.textContent = 'Pega el código completo.'; return; }
    if (!confirm('¿Anular este código? No se puede deshacer.')) return;
    $('#anular').disabled = true;
    try {
      const r = await api('/api/admin/anular-codigo', { codigo });
      f.reset();
      msg.textContent = r.yaAnulado ? `Ese código (${r.email}) ya estaba anulado.` : r.yaUsado ? `Anulado. ${r.email} ya lo había usado: se le quitó el VIP regalado.` : `Anulado. Era de ${r.email} y nadie lo había usado.`;
      toast('Código anulado');
      await Promise.all([cargar(), cargarCodigos()]);
    } catch (err) { msg.textContent = err.message; } finally { $('#anular').disabled = false; }
  });

  // ---------- códigos de acceso (los crea el servidor; aquí no hay ninguna llave) ----------
  const DESCARGA = 'https://github.com/jojue18/tikzone-releases/releases/latest/download/TikZone-Setup.exe';
  const VIDA = Date.UTC(2100, 0, 1);
  const hastaTxt = (ms) => (ms >= VIDA ? 'de por vida' : `hasta el ${fmt(ms)}`);
  let diasCodigo = 30;
  let codigoHecho = null;
  const mensajeCodigo = (c) => [
    'Tu VIP de TikZone ya está activo.',
    '',
    `1. Descarga la app: ${DESCARGA}`,
    '2. Ábrela y pulsa «Tengo un código VIP».',
    `3. Correo: ${c.email}`,
    `4. Código: ${c.codigo}`,
    '',
    `Duración: ${hastaTxt(c.hasta)}.`,
    '',
    'El código se activa una sola vez (con internet) y queda en ese PC. Si cambias de PC, entra con «Continuar con Discord» o «Continuar con Google» usando este mismo correo. No lo compartas: si se usa en otro PC, no funcionará.',
  ].join('\n');
  $('#dur-codigo').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-d]');
    if (!b) return;
    diasCodigo = b.dataset.d === 'vida' ? 'vida' : Number(b.dataset.d);
    for (const x of $('#dur-codigo').children) { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }
    $('#crear-codigo').textContent = diasCodigo === 'vida' ? 'Crear código de por vida' : `Crear código de ${durTxt(diasCodigo)}`;
  });
  const ESTADO = { 'sin-usar': ['ok', 'Sin usar'], usado: ['', 'Usado'], anulado: ['off', 'Anulado'] };
  async function cargarCodigos() {
    const d = await api('/api/admin/codigos');
    $('#lista-codigos').innerHTML = d.codigos.length ? d.codigos.map((c) => `<div class="fila fila-u">
      <div><div class="em">${esc(c.email)}</div><div class="sub">…${esc(c.fin)} · ${hastaTxt(c.hasta)} · creado el ${fmt(c.creado)}${c.usado ? ` · usado el ${fmt(c.usado)}` : ''}${c.nota ? ` · ${esc(c.nota)}` : ''}</div></div>
      <span class="st ${ESTADO[c.estado][0]}">${ESTADO[c.estado][1]}</span>
      <div class="acc">${c.estado === 'anulado' ? '' : `<button type="button" class="btn ghost xs bad" data-anular-uid="${esc(c.uid)}" data-email="${esc(c.email)}">Anular</button>`}</div>
    </div>`).join('') : '<p class="fine">Aún no has creado códigos desde aquí.</p>';
  }
  $('#lista-codigos').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-anular-uid]');
    if (!b) return;
    if (!confirm(`¿Anular el código de ${b.dataset.email}? No se puede deshacer. Si ya lo usó, pierde el VIP regalado.`)) return;
    b.disabled = true;
    try {
      const r = await api('/api/admin/anular-codigo', { uid: b.dataset.anularUid });
      toast(r.yaUsado ? 'Anulado: se le quitó el VIP regalado' : 'Código anulado');
      await Promise.all([cargar(), cargarCodigos()]);
    } catch (err) { toast(err.message); b.disabled = false; }
  });
  $('#form-codigo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = $('#msg-codigo');
    msg.textContent = '';
    const email = f.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Escribe un correo válido.'; return; }
    $('#crear-codigo').disabled = true;
    try {
      codigoHecho = await api('/api/admin/crear-codigo', { email, dias: diasCodigo, nota: f.nota.value });
      $('#res-codigo-texto').textContent = `Código para ${codigoHecho.email}, ${hastaTxt(codigoHecho.hasta)}. Solo se ve ahora:`;
      $('#codigo-nuevo').textContent = codigoHecho.codigo;
      $('#res-codigo').hidden = false;
      f.reset();
      await cargarCodigos();
    } catch (err) { msg.textContent = err.message; } finally { $('#crear-codigo').disabled = false; }
  });
  $('#copiar-codigo').addEventListener('click', async () => {
    if (!codigoHecho) return;
    try { await navigator.clipboard.writeText(mensajeCodigo(codigoHecho)); toast('Mensaje copiado'); } catch { toast('No se pudo copiar'); }
  });
  $('#txt-codigo').addEventListener('click', () => {
    if (!codigoHecho) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([mensajeCodigo(codigoHecho) + '\n'], { type: 'text/plain' }));
    a.download = `TikZone-VIP-${codigoHecho.email.replace(/[^a-z0-9._-]/gi, '_')}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('#copiar-mensaje').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ultimo); toast('Mensaje copiado'); } catch { toast('No se pudo copiar'); }
  });

  // ---------- cuenta de TikTok vinculada ----------
  // Se edita en una fila que se abre debajo del usuario. El servidor comprueba que quien guarda es admin.
  const cerrarTikTok = () => { for (const f of document.querySelectorAll('.tt-edit')) f.remove(); };
  function abrirTikTok(btn) {
    const abierta = btn.closest('.fila').nextElementSibling;
    cerrarTikTok();
    if (abierta?.classList.contains('tt-edit')) return; // segundo clic: se cierra
    const email = btn.dataset.tt;
    const actual = btn.dataset.ttVal;
    btn.closest('.fila').insertAdjacentHTML('afterend', `<form class="tt-edit" novalidate>
      <div class="tt-head">Cuenta de TikTok de <b>${esc(email)}</b></div>
      <div class="tt-row">
        <div class="tt-in"><span aria-hidden="true">@</span><input name="tiktok" value="${esc(actual)}" maxlength="25" autocomplete="off" spellcheck="false" placeholder="usuario_de_tiktok" aria-label="Usuario de TikTok" /></div>
        <button type="submit" class="btn primary xs">Guardar</button>
        ${actual ? '<button type="button" class="btn ghost xs bad" data-tt-quitar>Desvincular</button>' : ''}
        <button type="button" class="btn ghost xs" data-tt-cancelar>Cancelar</button>
      </div>
      <p class="tt-msg" role="alert"></p>
      <p class="tt-fine">La app de esta persona usa la cuenta nueva al abrirse o en unos minutos, y se desconecta del LIVE de la anterior. Si la desvinculas, la app le pide vincular otra.</p>
    </form>`);
    const f = btn.closest('.fila').nextElementSibling;
    f.dataset.email = email;
    f.dataset.actual = actual;
    const inp = f.tiktok;
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
  async function guardarTikTok(f, valor) {
    const msg = f.querySelector('.tt-msg');
    const nuevo = String(valor).trim().replace(/^@+/, '').toLowerCase();
    msg.textContent = '';
    if (nuevo && !/^[a-z0-9._]{2,24}$/.test(nuevo)) { msg.textContent = 'Solo letras, números, punto y guion bajo (de 2 a 24).'; return; }
    if (nuevo === f.dataset.actual) { cerrarTikTok(); return; }
    if (!nuevo && !confirm(`¿Desvincular @${f.dataset.actual} de ${f.dataset.email}? Su app le pedirá vincular otra cuenta.`)) return;
    if (nuevo && f.dataset.actual && !confirm(`¿Cambiar la cuenta de ${f.dataset.email} de @${f.dataset.actual} a @${nuevo}? Hazlo solo si te lo pidió por soporte y comprobaste que es su cuenta.`)) return;
    for (const b of f.querySelectorAll('button')) b.disabled = true;
    try {
      await api('/api/admin/tiktok', { email: f.dataset.email, tiktok: nuevo });
      await cargar();
      toast(nuevo ? `Cuenta de TikTok: @${nuevo}` : 'Cuenta de TikTok desvinculada');
    } catch (err) {
      msg.textContent = err.message;
      for (const b of f.querySelectorAll('button')) b.disabled = false;
    }
  }
  $('#lista').addEventListener('submit', (e) => {
    const f = e.target.closest('.tt-edit');
    if (!f) return;
    e.preventDefault();
    guardarTikTok(f, f.tiktok.value);
  });
  $('#lista').addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.closest('.tt-edit')) cerrarTikTok(); });

  // ---------- acciones de la lista ----------
  $('#lista').addEventListener('click', async (e) => {
    const ttBtn = e.target.closest('[data-tt]');
    if (ttBtn) { abrirTikTok(ttBtn); return; }
    if (e.target.closest('[data-tt-cancelar]')) { cerrarTikTok(); return; }
    if (e.target.closest('[data-tt-quitar]')) { guardarTikTok(e.target.closest('.tt-edit'), ''); return; }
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
      cargarCodigos().catch((err) => toast(err.message));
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
