// Web de TikZone (estática, sin servidor): descarga de la app y cómo pedir el VIP.
// El VIP lo da el administrador desde admin.html (firma un código con su llave) y la app solo deja entrar con él.
// La versión con cuentas y PayPal (server/cuentas.cjs) está en el historial de Git para cuando haya servidor.
const CONFIG = {
  downloadUrl: 'https://github.com/jojue18/tikzone-releases/releases/latest/download/TikZone-Setup.exe',
  discordUrl: 'https://discord.gg/NsYTbGNSMX',
  tiktokUrl: 'https://www.tiktok.com/@tikzone.soporte',
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------- enlaces ----------
$$('[data-descarga]').forEach((a) => { a.href = CONFIG.downloadUrl; a.rel = 'noopener'; });
$$('[data-discord]').forEach((a) => { a.href = CONFIG.discordUrl; a.target = '_blank'; a.rel = 'noopener'; });
$$('[data-tiktok]').forEach((a) => { a.href = CONFIG.tiktokUrl; a.target = '_blank'; a.rel = 'noopener'; });

// ---------- aparición al hacer scroll ----------
const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { threshold: 0.12 });
$$('.sec .card, .sec .gift, .sec-head, .faq details').forEach((el) => { el.classList.add('reveal'); io.observe(el); });

// ---------- fondo: matriz de puntos con un barrido, como el launcher ----------
(function backdrop() {
  const cv = $('#fondo');
  const ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GAP = 28;
  let w = 0, h = 0, raf = 0, last = 0;
  const resize = () => { w = cv.width = innerWidth; h = cv.height = innerHeight; draw(performance.now()); };
  function draw(now) {
    ctx.clearRect(0, 0, w, h);
    const t = now / 1000;
    const sweep = ((t % 12) / 12) * (h + 300) - 150;
    for (let y = GAP / 2; y < h; y += GAP) {
      const d = sweep - y;
      const k = d > -20 && d < 150 ? 1 - Math.abs(d) / 150 : 0;
      for (let x = GAP / 2; x < w; x += GAP) {
        const a = 0.1 + 0.05 * Math.sin(x * 0.013 + y * 0.021 + t * 0.4) + 0.4 * k * k;
        ctx.fillStyle = k > 0.3 ? `rgba(167,139,250,${a})` : `rgba(255,255,255,${a})`;
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  }
  const loop = (now) => { raf = requestAnimationFrame(loop); if (now - last < 40) return; last = now; draw(now); };
  addEventListener('resize', resize);
  resize();
  if (!reduce) raf = requestAnimationFrame(loop);
})();
