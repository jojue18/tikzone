// Escaparate animado de regalos: un «universo» dibujado en canvas (galaxia en espiral + líneas de
// velocidad) con alertas de regalos de usuarios inventados alrededor. Animación propia de TikZone; solo
// usa las imágenes de los regalos. Se usa en la web (web/index.html) y en el inicio del launcher
// (src/launcher/Login.jsx). Uso: const parar = montarEscaparate(div, { gifts: 'assets/gifts/' });
const BIG = [
  ['9072', 'Universo', 44999], ['6369', 'León', 29999], ['6149', 'Interestelar', 10000],
  ['13061', 'Deportivo', 4999], ['11046', 'Galaxia', 1000], ['7168', 'Pistola de dinero', 500],
];
const SMALL = [['5655', 'Rosa', 1], ['5487', 'Corazón', 5], ['5879', 'Dónut', 30], ['5585', 'Confeti', 100], ['6267', 'Corgi', 299], ['5658', 'Perfume', 20]];
const A = ['luna', 'toro', 'cami', 'xavi', 'reina', 'pepe', 'sofi', 'dani', 'nico', 'vale', 'mateo', 'abril', 'leo', 'mia', 'santi', 'emma', 'bruno', 'gael'];
const B = ['_gamer', '.vlogs', '_mx', '.live', '_tz', '.07', '_plays', '22', '.oficial', '_fan', '.xd', '_99', '.zzz', '_co'];
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const user = () => rnd(A) + rnd(B);
const fmt = (n) => Math.round(n).toLocaleString('es-MX');
const COIN = '<svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#f5c542"/><circle cx="8" cy="8" r="4.6" fill="none" stroke="#b7861b" stroke-width="1.4"/></svg>';

const CSS = `
.tzx{position:relative;width:100%;height:100%;container-type:size;min-height:420px;overflow:hidden;border-radius:20px;background:radial-gradient(120% 90% at 50% 45%,#16122b 0%,#0b0c12 62%);border:1px solid rgba(255,255,255,.08);font-family:Inter,'Inter Variable',system-ui,sans-serif;color:#e7e9f0;isolation:isolate}
.tzx canvas{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.tzx *{box-sizing:border-box}
.tzx .x-card{position:absolute;background:rgba(14,15,22,.82);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:10px 12px;backdrop-filter:blur(6px);box-shadow:0 18px 40px -20px rgba(0,0,0,.8);animation:tzxFloat 6s ease-in-out infinite}
.tzx .x-lbl{font-size:10px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#a79bff}
.tzx .x-feed{position:absolute;left:50%;top:7%;transform:translateX(-50%);white-space:nowrap;padding:7px 12px;border-radius:8px;background:rgba(10,10,16,.85);border-left:3px solid #7c6cff;font-size:13px;font-weight:600}
.tzx .x-feed b{color:#c4b8ff}.tzx .x-feed i{font-style:normal;color:#f5c542}
.tzx .x-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;pointer-events:none;padding-top:28px}
.tzx .x-top{font-size:clamp(20px,3.2vw,30px);font-weight:800;letter-spacing:.04em;background:linear-gradient(180deg,#fff,#b9aefc);-webkit-background-clip:text;background-clip:text;color:transparent}
.tzx .x-gift{width:clamp(100px,22vh,160px);aspect-ratio:1;margin:6px auto 0;position:relative}
.tzx .x-gift img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 0 26px rgba(150,120,255,.65))}
.tzx .x-ring{position:absolute;inset:-18%;border-radius:50%;border:2px solid rgba(167,139,250,.5);opacity:0}
.tzx .x-name{font-size:clamp(18px,2.6vw,26px);font-weight:800;color:#fff;text-shadow:0 2px 12px rgba(0,0,0,.6)}
.tzx .x-coins{display:inline-flex;align-items:center;gap:6px;font-size:clamp(18px,2.4vw,24px);font-weight:800;color:#f5c542;font-variant-numeric:tabular-nums}
.tzx .x-pop{animation:tzxPop .6s cubic-bezier(.2,.9,.3,1.3) both}
.tzx .x-pop .x-ring{animation:tzxRing 1.2s ease-out .15s both}
.tzx .x-goal{left:4%;top:12%;width:170px}
.tzx .x-goal .x-row{display:flex;align-items:center;gap:10px;margin-top:8px}
.tzx .x-goal img{width:44px;height:44px;object-fit:contain}
.tzx .x-num{white-space:nowrap;font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}
.tzx .x-bar{height:6px;border-radius:9px;background:rgba(255,255,255,.08);margin-top:8px;overflow:hidden}
.tzx .x-bar>span{display:block;height:100%;background:#7c6cff;border-radius:9px;transition:width .5s ease-out}
.tzx .x-rank{left:4%;bottom:8%;width:200px;animation-delay:-2s}
.tzx .x-rank ol{list-style:none;margin:8px 0 0;padding:0;font-size:12px}
.tzx .x-rank li{display:flex;align-items:center;gap:8px;padding:4px 0;border-top:1px solid rgba(255,255,255,.06);transition:transform .35s}
.tzx .x-rank li:first-child{border-top:0}
.tzx .x-rank .x-pos{width:16px;color:#8d92a3;font-weight:700}
.tzx .x-rank .x-av{width:20px;height:20px;border-radius:50%;flex:none}
.tzx .x-rank .x-u{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tzx .x-rank .x-c{color:#f5c542;font-weight:700;font-variant-numeric:tabular-nums}
.tzx .x-streak{right:4%;bottom:14%;width:190px;display:flex;align-items:center;gap:10px;animation-delay:-3.5s}
.tzx .x-streak img{width:48px;height:48px;object-fit:contain}
.tzx .x-streak .x-x{font-size:24px;font-weight:800;color:#fff}
.tzx .x-gal{right:4%;top:12%;width:150px;text-align:center;animation-delay:-1s}
.tzx .x-dial{position:relative;width:84px;height:84px;margin:8px auto 4px}
.tzx .x-dial svg{position:absolute;inset:0;transform:rotate(-90deg)}
.tzx .x-dial img{position:absolute;inset:16px;width:52px;height:52px;object-fit:contain}
.tzx .x-done{display:inline-block;font-size:9px;font-weight:700;letter-spacing:.1em;padding:2px 7px;border-radius:99px;background:#7c6cff;color:#fff}
.tzx .x-small{font-size:11px;color:#8d92a3}
.tzx.x-bleed{border:0;border-radius:0;min-height:0;background:radial-gradient(60% 60% at var(--cx,50%) 46%,rgba(124,108,255,.16),transparent 70%)}.tzx.x-solo{cursor:crosshair}.tzx.x-solo .x-center{padding-top:0}.tzx.x-solo .x-gift{width:clamp(150px,40cqmin,260px);will-change:transform}.tzx.x-solo .x-gname{margin-top:10px;font-size:13px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:#a79bff}.tzx.x-solo .x-coins{font-size:clamp(28px,7cqmin,44px);margin-top:4px}
@keyframes tzxPop{0%{opacity:0;transform:scale(.6)}100%{opacity:1;transform:scale(1)}}
@keyframes tzxRing{0%{opacity:.9;transform:scale(.6)}100%{opacity:0;transform:scale(1.5)}}
@keyframes tzxFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@container (max-width:620px){.tzx .x-card{padding:8px 10px}.tzx .x-goal{width:140px;top:5%;left:3%}.tzx .x-gal{width:118px;top:5%;right:3%}.tzx .x-dial{width:64px;height:64px}.tzx .x-dial img{inset:12px;width:40px;height:40px}.tzx .x-rank{width:150px;left:3%;bottom:4%}.tzx .x-rank ol{font-size:11px}.tzx .x-rank li:nth-child(4){display:none}.tzx .x-streak{width:150px;right:3%;bottom:4%}.tzx .x-feed{font-size:12px}.tzx .x-center{padding-top:0;padding-bottom:40px}.tzx .x-gift{width:clamp(90px,26cqh,140px)}}
@container (max-width:520px){.tzx .x-goal,.tzx .x-rank,.tzx .x-gal{display:none}.tzx .x-streak{right:50%;transform:translateX(50%);bottom:5%;animation:none}}
@media (prefers-reduced-motion:reduce){.tzx .x-card{animation:none}}
`;

// simple: true → solo un regalo (por defecto Galaxia) con sus monedas, sin tarjetas alrededor.
// marco: false → sin borde ni esquinas (para usarlo de fondo). centro: posición horizontal de la galaxia (0–1).
export function montarEscaparate(root, { gifts = 'assets/gifts/', simple = false, regalo = ['11046', 'Galaxia', 1000], marco = true, centro = 0.5 } = {}) {
  if (!document.getElementById('tzx-css')) {
    const st = document.createElement('style');
    st.id = 'tzx-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const img = (id) => `${gifts}${id}.png`;
  const hue = () => `hsl(${Math.floor(Math.random() * 360)} 70% 60%)`;
  root.innerHTML = simple ? `
  <div class="tzx x-solo${marco ? '' : ' x-bleed'}" role="img" aria-label="Regalo ${regalo[1]} de TikTok LIVE: ${fmt(regalo[2])} monedas">
    <canvas></canvas>
    <div class="x-center"><div class="x-gift"><div class="x-ring"></div><img alt="" data-bi src="${img(regalo[0])}"></div><div class="x-gname">${regalo[1]}</div><div class="x-coins">${COIN}<span data-bc>0</span></div></div>
  </div>` : `
  <div class="tzx" role="img" aria-label="Animación de ejemplo: regalos de TikTok LIVE llegando a la pantalla">
    <canvas></canvas>
    <div class="x-feed"></div>
    <div class="x-card x-goal"><div class="x-lbl">Meta de regalos</div><div class="x-row"><img alt="" src="${img('11046')}"><div><div class="x-num"><span data-g>0</span> / 50</div><div class="x-small">Galaxias</div></div></div><div class="x-bar"><span data-gb style="width:0"></span></div></div>
    <div class="x-card x-gal"><div class="x-lbl">Galería</div><div class="x-dial"><svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="38" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="5"/><circle data-dial cx="42" cy="42" r="38" fill="none" stroke="#7c6cff" stroke-width="5" stroke-linecap="round" stroke-dasharray="238.8" stroke-dashoffset="238.8" style="transition:stroke-dashoffset .6s ease-out"/></svg><img alt="" data-gi></div><span class="x-done">Completado</span><div class="x-small" data-gn style="margin-top:4px"></div></div>
    <div class="x-center"><div class="x-top">Regalo top</div><div class="x-gift"><div class="x-ring"></div><img alt="" data-bi></div><div class="x-name" data-bu></div><div class="x-coins">${COIN}<span data-bc>0</span></div></div>
    <div class="x-card x-rank"><div class="x-lbl">Ranking del directo</div><ol data-rank></ol></div>
    <div class="x-card x-streak"><img alt="" data-si><div><div class="x-lbl">Racha</div><div class="x-small" data-su></div><div class="x-x">x<span data-sx>1</span></div></div></div>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timers = [];
  const every = (ms, fn) => { fn(); timers.push(setInterval(fn, ms)); };

  // ---- canvas: galaxia en espiral + líneas de velocidad ----
  const cv = $('canvas');
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, raf = 0, boost = 0;
  // el ratón inclina y desplaza la galaxia y el regalo
  let mx = 0, my = 0, tx = 0, ty = 0, hover = false;
  const box = root.firstElementChild;
  const onMove = (e) => { const r = box.getBoundingClientRect(); tx = ((e.clientX - r.left) / r.width - 0.5) * 2; ty = ((e.clientY - r.top) / r.height - 0.5) * 2; hover = true; };
  const onLeave = () => { tx = 0; ty = 0; hover = false; };
  box.addEventListener('pointermove', onMove);
  box.addEventListener('pointerleave', onLeave);
  const giftEl = () => root.querySelector('.x-gift');
  const stars = Array.from({ length: 520 }, (_, i) => {
    const arm = i % 3, r = Math.pow(Math.random(), 0.7);
    return { arm, r, a: arm * 2.094 + r * 5.2 + (Math.random() - 0.5) * 0.7, s: Math.random() * 1.6 + 0.4, c: rnd(['167,139,250', '124,108,255', '99,212,255', '255,120,200', '255,255,255']) };
  });
  const streaks = Array.from({ length: 90 }, () => ({ a: Math.random() * Math.PI * 2, d: Math.random(), v: 0.15 + Math.random() * 0.35, c: rnd(['124,108,255', '99,212,255', '255,120,200', '245,197,66']) }));
  const resize = () => { const r = cv.getBoundingClientRect(); const dpr = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  const ro = new ResizeObserver(resize);
  ro.observe(cv);
  resize();
  let last = performance.now();
  const draw = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    boost = Math.max(hover ? 0.35 : 0, boost - dt * 0.8);
    const k = Math.min(1, dt * 6); mx += (tx - mx) * k; my += (ty - my) * k;
    const ge = giftEl();
    if (ge) ge.style.transform = `perspective(700px) translate(${mx * 16}px, ${my * 16}px) rotateY(${mx * 22}deg) rotateX(${-my * 22}deg)`;
    const cx = W * centro + mx * W * 0.05, cy = H * (simple ? 0.46 : 0.52) + my * H * 0.05, R = Math.min(W, H) * 0.62, t = now / 1000;
    ctx.clearRect(0, 0, W, H);
    // líneas de velocidad que salen del centro
    ctx.lineCap = 'round';
    for (const s of streaks) {
      s.d += dt * s.v * (1 + boost * 4);
      if (s.d > 1) { s.d = 0.05; s.a = Math.random() * Math.PI * 2; }
      const r0 = R * 0.35 + s.d * R * 0.9, len = 10 + s.d * 40 * (1 + boost * 2);
      const x = cx + Math.cos(s.a) * r0, y = cy + Math.sin(s.a) * r0 * 0.75;
      ctx.strokeStyle = `rgba(${s.c},${0.08 + s.d * 0.35})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(s.a) * len, y + Math.sin(s.a) * len * 0.75); ctx.stroke();
    }
    // galaxia
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.45);
    g.addColorStop(0, `rgba(190,170,255,${0.35 + boost * 0.3})`); g.addColorStop(0.4, 'rgba(124,108,255,.12)'); g.addColorStop(1, 'rgba(124,108,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const rot = reduce ? 0 : t * 0.08;
    for (const s of stars) {
      const a = s.a + rot * (1.4 - s.r), rr = s.r * R * 0.55;
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * (0.55 + my * 0.2);
      ctx.fillStyle = `rgba(${s.c},${0.25 + (1 - s.r) * 0.6})`;
      ctx.fillRect(x, y, s.s, s.s);
    }
    if (!reduce) raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  const stop = () => { cancelAnimationFrame(raf); timers.forEach(clearInterval); ro.disconnect(); box.removeEventListener('pointermove', onMove); box.removeEventListener('pointerleave', onLeave); root.innerHTML = ''; };
  if (simple) {
    if (centro !== 0.5) { const c = root.querySelector('.x-center'); c.style.right = 'auto'; c.style.width = `${centro * 200}%`; }
    box.style.setProperty('--cx', `${centro * 100}%`);
    const el = $('[data-bc]'), t0 = performance.now();
    const count = (now) => { const q = Math.min(1, (now - t0) / 1200); el.textContent = fmt(regalo[2] * (1 - Math.pow(1 - q, 3))); if (q < 1) requestAnimationFrame(count); };
    requestAnimationFrame(count);
    root.querySelector('.x-center').classList.add('x-pop');
    return stop;
  }

  // ---- regalo top ----
  let big = 0;
  const center = $('.x-center');
  every(4200, () => {
    const [id, name, coins] = BIG[big++ % BIG.length];
    const u = user();
    $('[data-bi]').src = img(id);
    $('[data-bu]').textContent = u;
    $('.x-feed').innerHTML = `<b>@${u}</b> envió <i>${name}</i>`;
    center.classList.remove('x-pop'); void center.offsetWidth; center.classList.add('x-pop');
    boost = 1;
    const el = $('[data-bc]'), t0 = performance.now();
    const count = (now) => { const k = Math.min(1, (now - t0) / 900); el.textContent = fmt(coins * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(count); };
    requestAnimationFrame(count);
  });

  // ---- meta de regalos ----
  let goal = 18;
  every(1600, () => { goal = goal >= 50 ? 12 : goal + 1 + Math.floor(Math.random() * 2); const v = Math.min(goal, 50); $('[data-g]').textContent = v; $('[data-gb]').style.width = `${(v / 50) * 100}%`; });

  // ---- galería ----
  let gi = 0;
  every(3000, () => { const [id, n] = SMALL[gi++ % SMALL.length]; $('[data-gi]').src = img(id); $('[data-gn]').textContent = n; const d = $('[data-dial]'); d.style.strokeDashoffset = '238.8'; setTimeout(() => { d.style.strokeDashoffset = '0'; }, 60); });

  // ---- racha ----
  let sx = 1, su = user(), sg = SMALL[0][0];
  every(900, () => { sx++; if (sx > 12) { sx = 1; su = user(); sg = rnd(SMALL)[0]; } $('[data-sx]').textContent = sx; $('[data-su]').textContent = `@${su}`; $('[data-si]').src = img(sg); });

  // ---- ranking ----
  const rank = Array.from({ length: 4 }, () => ({ u: user(), c: 2000 + Math.floor(Math.random() * 30000), h: hue() }));
  every(2200, () => {
    rnd(rank).c += Math.floor(Math.random() * 6000);
    rank.sort((a, b) => b.c - a.c);
    $('[data-rank]').innerHTML = rank.map((r, i) => `<li><span class="x-pos">${i + 1}</span><span class="x-av" style="background:${r.h}"></span><span class="x-u">${r.u}</span><span class="x-c">${fmt(r.c)}</span></li>`).join('');
  });

  return stop;
}

// En la web se monta solo: <div data-escaparate="assets/gifts/"></div>
const auto = typeof document !== 'undefined' && document.querySelector('[data-escaparate]');
if (auto) montarEscaparate(auto, { gifts: auto.dataset.escaparate || 'assets/gifts/' });
