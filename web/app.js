// Web de TikZone: enlaces (descarga, Discord, TikTok), y aparición al hacer scroll.
// Lo usan index.html y cuenta.html. La cuenta y el pago están en cuenta.js (API en /api, nube/api.js).
const CONFIG = {
  downloadUrl: 'https://github.com/jojue18/tikzone-releases/releases/latest/download/TikZone-Setup.exe',
  discordUrl: 'https://discord.gg/NsYTbGNSMX',
  tiktokUrl: 'https://www.tiktok.com/@tikzone.soporte',
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.k);
  toast.k = setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------- enlaces ----------
$$('[data-descarga]').forEach((a) => { a.href = CONFIG.downloadUrl; a.rel = 'noopener'; });
$$('[data-discord]').forEach((a) => { a.href = CONFIG.discordUrl; a.target = '_blank'; a.rel = 'noopener'; });
$$('[data-tiktok]').forEach((a) => { a.href = CONFIG.tiktokUrl; a.target = '_blank'; a.rel = 'noopener'; });
// con sesión guardada, el botón de la barra lleva a la cuenta
try { if (localStorage.getItem('tz-web-token') && $('#nav-cuenta')) { $('#nav-cuenta').textContent = 'Mi cuenta'; $('#nav-cuenta').href = 'cuenta.html'; } } catch { /* sin almacenamiento */ }

// ---------- precio del VIP ----------
// El precio solo está en la API (PRICE en api.js). Cada [data-precio] es una plantilla: {n} = cantidad,
// {m} = moneda, {d} = días de prueba gratis (TRIAL_DAYS), por ejemplo data-precio="{n} {m} al mes". Los
// [data-precio-box] esperan ocultos hasta tenerlo. Los [data-prueba] solo se ven si hay prueba gratis.
if ($('[data-precio]')) {
  fetch('/api/precio').then((r) => (r.ok ? r.json() : Promise.reject())).then((p) => {
    const a = Number(p.amount);
    if (!(a > 0) || !p.currency) throw new Error('precio');
    const n = a.toLocaleString('es', { minimumFractionDigits: Number.isInteger(a) ? 0 : 2, maximumFractionDigits: 2 });
    const d = Math.max(0, Math.floor(Number(p.trialDays) || 0));
    $$('[data-precio]').forEach((el) => { el.textContent = el.dataset.precio.replaceAll('{n}', n).replaceAll('{m}', p.currency).replaceAll('{d}', d); });
    $$('[data-precio-box]').forEach((el) => el.classList.add('precio-listo'));
    $$('[data-prueba]').forEach((el) => { if (d > 0) el.classList.add('prueba-lista'); else el.remove(); });
  }).catch(() => $$('[data-precio-box], [data-prueba]').forEach((el) => { el.hidden = true; }));
}

// ---------- aparición al hacer scroll ----------
const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { threshold: 0.12 });
$$('.sec .card, .sec .gift, .sec-head, .faq details, .band .head2, .band .side, .game2, .soon2 article, .incl li, .steps2 li, .price2, .faq-side, .faq2 details').forEach((el) => { el.classList.add('reveal'); io.observe(el); });
