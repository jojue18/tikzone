// Demo de la portada (index.html): el vídeo del juego se ve limpio, sin nada encima. Al lado, el visitante
// envía regalos: la barra de Ayuda contra Sabotaje se mueve y la alerta (@usuario, regalo y efecto) sale en
// la lista de debajo, fuera del vídeo. Si nadie toca nada, el «público» de mentira manda regalos solo.
(() => {
  const root = document.getElementById('demo');
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const HERO = '#34d399', VILLAIN = '#fb7185';
  // [id, nombre, monedas, héroe?, efecto en Navidad en Blanco]
  const GIFTS = [
    ['5655', 'Rosa', 1, false, 'Cae más nieve'],
    ['6064', 'GG', 1, true, 'Turbo del quitanieves'],
    ['5879', 'Dona', 30, true, 'Quita un montón de nieve'],
    ['6104', 'Gorra', 99, false, 'Cárcel de hielo'],
    ['5585', 'Confeti', 100, true, 'Mega Quitanieves'],
    ['5978', 'Tren', 899, true, 'Arrasa con la nieve'],
    ['11046', 'Galaxia', 1000, false, 'Tormenta de nieve'],
    ['6369', 'León', 29999, false, 'Meteorito'],
  ];
  const NAMES = ['luna', 'toro', 'cami', 'xavi', 'reina', 'pepe', 'sofi', 'dani', 'nico', 'vale', 'mateo', 'abril', 'leo', 'mia', 'santi', 'emma', 'bruno', 'gael'];
  const ENDS = ['_gamer', '.vlogs', '_mx', '.live', '_tz', '.07', '_plays', '22', '_fan', '.xd', '_99', '_co'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const user = () => pick(NAMES) + pick(ENDS);
  const hue = () => `hsl(${Math.floor(Math.random() * 360)} 65% 58%)`;
  const fmt = (n) => Math.round(n).toLocaleString('es-ES');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const COIN = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#f5c542"/><circle cx="8" cy="8" r="4.6" fill="none" stroke="#b7861b" stroke-width="1.4"/></svg>';

  const phone = $('#phone');
  const video = phone.querySelector('video');
  const feed = $('[data-alerts]');

  // ---- vídeo: solo se reproduce cuando se ve (y nunca con movimiento reducido) ----
  if (!reduce) {
    new IntersectionObserver(([e]) => { if (e.isIntersecting) video.play().catch(() => {}); else video.pause(); }, { threshold: 0.2 }).observe(phone);
  }

  // ---- barra de ayuda contra sabotaje: 0 = todo sabotaje, 1 = todo ayuda ----
  let tug = 0.5;
  const setTug = (v) => {
    tug = Math.max(0.04, Math.min(0.96, v));
    $('[data-tug]').style.transform = `scaleX(${tug})`;
    $('[data-tugmark]').parentElement.style.setProperty('--p', tug);
  };
  setTug(0.5);
  setInterval(() => setTug(tug + (0.5 - tug) * 0.08), 1000); // vuelve poco a poco al centro

  // ---- espectadores ----
  let viewers = 1284;
  setInterval(() => { viewers += Math.round((Math.random() - 0.4) * 12); $('[data-viewers]').textContent = fmt(viewers); }, 2000);

  // ---- alertas en la lista bajo la bandeja (máximo 3) ----
  const send = (who, g, mine) => {
    const [id, name, coins, hero, fx] = g;
    const el = document.createElement('div');
    el.className = 'alert2' + (mine ? ' mine' : '');
    el.style.setProperty('--c', hero ? HERO : VILLAIN);
    el.style.setProperty('--h', hue());
    el.innerHTML = `<span class="av"></span><div class="t"><div><b>@${esc(who)}</b> envió ${esc(name)}</div><span>${hero ? 'Ayuda' : 'Sabotaje'}: ${esc(fx)}</span></div><img alt="" src="assets/gifts/${id}.png">`;
    feed.prepend(el);
    while (feed.children.length > 3) feed.lastElementChild.remove();
    const power = Math.min(0.32, 0.05 + Math.log10(coins + 1) * 0.06); // más monedas, más empuje
    setTug(tug + (hero ? power : -power));
  };

  // ---- bandeja: pausa el público de mentira un rato cuando el visitante juega ----
  let quietUntil = 0;
  const tray = $('[data-tray]');
  tray.innerHTML = GIFTS.map((g, i) => `<button type="button" class="gbtn" data-i="${i}" style="--c:${g[3] ? HERO : VILLAIN}" aria-label="Enviar ${g[1]}: ${g[3] ? 'ayuda' : 'sabotaje'}, ${fmt(g[2])} monedas"><img alt="" src="assets/gifts/${g[0]}.png"><span>${g[1]}</span><span class="c">${COIN}${fmt(g[2])}</span></button>`).join('');
  tray.addEventListener('click', (e) => {
    const b = e.target.closest('.gbtn');
    if (!b) return;
    quietUntil = performance.now() + 6000;
    send('tú', GIFTS[Number(b.dataset.i)], true);
  });

  // ---- público de mentira (solo si nadie está tocando y la portada se ve) ----
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(phone);
  const weights = [28, 20, 15, 10, 9, 6, 8, 4]; // los regalos baratos llegan más a menudo
  const randomGift = () => { let r = Math.random() * 100; for (let i = 0; i < GIFTS.length; i++) { r -= weights[i]; if (r <= 0) return GIFTS[i]; } return GIFTS[0]; };
  send(user(), GIFTS[1]);
  if (!reduce) {
    setInterval(() => {
      if (!visible || document.hidden || performance.now() < quietUntil) return;
      send(user(), randomGift());
    }, 2600);
  }
})();
