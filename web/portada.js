// Directo jugable de la portada (index.html): el visitante envía regalos o toca la pantalla y ve lo que vería
// en su TikTok LIVE con TikZone: alerta con @usuario, efecto del juego, barra de ayuda contra sabotaje y chat.
// Si nadie toca nada, el «público» de mentira juega solo. Sin dependencias.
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
  const CHAT = ['vamos vamos', 'jajaja enterradlo', 'esa rosa es mía', 'dale que tú puedes', 'nooo la tormenta', 'GG', 'otra galaxia porfa', 'quién mandó el león??', 'ayudaaa', 'eso no vale jaja', 'te quedan 2 minutos', 'saludos desde México', 'más nieve, más nieve'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const user = () => pick(NAMES) + pick(ENDS);
  const hue = () => `hsl(${Math.floor(Math.random() * 360)} 65% 58%)`;
  const fmt = (n) => Math.round(n).toLocaleString('es-ES');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const COIN = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#f5c542"/><circle cx="8" cy="8" r="4.6" fill="none" stroke="#b7861b" stroke-width="1.4"/></svg>';
  const HEART = '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.2 5.2 3 1.6-1.8 3.1-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z"/></svg>';

  const phone = $('#phone');
  const video = phone.querySelector('video');
  const alerts = $('[data-alerts]'), big = $('[data-big]'), chat = $('[data-chat]'), hearts = $('[data-hearts]'), flash = $('[data-flash]');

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

  // ---- chat ----
  const say = (who, text) => {
    const p = document.createElement('p');
    p.innerHTML = `<b>${esc(who)}</b>${esc(text)}`;
    chat.appendChild(p);
    while (chat.children.length > 3) chat.firstElementChild.remove();
  };

  // ---- alertas (máximo 3) ----
  const alert = (who, g) => {
    const [id, name, , hero, fx] = g;
    const el = document.createElement('div');
    el.className = 'alert2';
    el.style.setProperty('--c', hero ? HERO : VILLAIN);
    el.style.setProperty('--h', hue());
    el.innerHTML = `<span class="av"></span><div class="t"><div><b>@${esc(who)}</b> envió ${esc(name)}</div><span>${hero ? 'Ayuda' : 'Sabotaje'}: ${esc(fx)}</span></div><img alt="" src="assets/gifts/${id}.png">`;
    alerts.appendChild(el);
    while (alerts.children.length > 3) alerts.firstElementChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 3600);
  };

  // ---- regalo grande en el centro (99 monedas o más) ----
  let bigT = 0;
  const showBig = (who, g) => {
    const [id, , coins, hero, fx] = g;
    clearTimeout(bigT);
    big.innerHTML = `<div class="big2" style="--c:${hero ? HERO : VILLAIN}"><img alt="" src="assets/gifts/${id}.png"><div class="who">@${esc(who)}</div><div class="coins">${COIN}<span>0</span></div><div class="fxname">${esc(fx)}</div></div>`;
    const span = big.querySelector('.coins span'), t0 = performance.now();
    const count = (now) => { const k = Math.min(1, (now - t0) / 800); span.textContent = fmt(coins * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(count); };
    requestAnimationFrame(count);
    bigT = setTimeout(() => { const b = big.firstElementChild; if (b) { b.classList.add('out'); setTimeout(() => b.remove(), 400); } }, 2600);
  };

  const effect = (g) => {
    const [, , coins, hero] = g;
    const power = Math.min(0.32, 0.05 + Math.log10(coins + 1) * 0.06); // más monedas, más empuje
    setTug(tug + (hero ? power : -power));
    flash.style.setProperty('--c', hero ? 'rgba(52,211,153,.55)' : 'rgba(251,113,133,.6)');
    flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
    if (!hero && coins >= 99 && !reduce) {
      const cls = coins >= 1000 ? 'shake-big' : 'shake';
      phone.classList.remove('shake', 'shake-big'); void phone.offsetWidth; phone.classList.add(cls);
    }
  };

  const send = (who, g) => {
    alert(who, g);
    effect(g);
    if (g[2] >= 99) showBig(who, g);
  };

  // ---- likes: tocar la pantalla ----
  const like = () => {
    if (hearts.children.length > 24) return;
    const h = document.createElement('span');
    h.className = 'heart';
    h.style.setProperty('--c', pick(['#fe2c55', '#ff7eb6', '#c4b5fd', '#f5c542', '#7dd3fc']));
    h.style.setProperty('--dx', `${(Math.random() - 0.5) * 60}px`);
    h.style.setProperty('--r', `${(Math.random() - 0.5) * 50}deg`);
    h.innerHTML = HEART;
    hearts.appendChild(h);
    h.addEventListener('animationend', () => h.remove());
  };

  // ---- interacción del visitante: pausa el público de mentira un rato ----
  let quietUntil = 0;
  const touched = () => { quietUntil = performance.now() + 6000; $('[data-taphint]').classList.add('gone'); };

  let likes = 0;
  $('[data-tap]').addEventListener('click', () => {
    touched();
    like();
    if (++likes % 15 === 0) { say('TikZone', `¡${likes} likes! Meta de likes cumplida`); setTug(tug + 0.06); }
  });

  const tray = $('[data-tray]');
  tray.innerHTML = GIFTS.map((g, i) => `<button type="button" class="gbtn" data-i="${i}" style="--c:${g[3] ? HERO : VILLAIN}" aria-label="Enviar ${g[1]}: ${g[3] ? 'ayuda' : 'sabotaje'}, ${fmt(g[2])} monedas"><img alt="" src="assets/gifts/${g[0]}.png"><span>${g[1]}</span><span class="c">${COIN}${fmt(g[2])}</span></button>`).join('');
  tray.addEventListener('click', (e) => {
    const b = e.target.closest('.gbtn');
    if (!b) return;
    touched();
    const g = GIFTS[Number(b.dataset.i)];
    send('tú', g);
    setTimeout(() => say(user(), g[3] ? pick(['GRACIAS', 'buenísimo', 'eso sí ayuda', 'vamooos']) : pick(['nooo jajaja', 'quién fue??', 'qué maldad', 'jajaja'])), 500);
  });

  // ---- público de mentira (solo si nadie está tocando y la portada se ve) ----
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(phone);
  const weights = [28, 20, 15, 10, 9, 6, 8, 4]; // los regalos baratos llegan más a menudo
  const randomGift = () => { let r = Math.random() * 100; for (let i = 0; i < GIFTS.length; i++) { r -= weights[i]; if (r <= 0) return GIFTS[i]; } return GIFTS[0]; };
  say(user(), 'hola!!');
  if (!reduce) {
    setInterval(() => {
      if (!visible || document.hidden || performance.now() < quietUntil) return;
      const r = Math.random();
      if (r < 0.5) send(user(), randomGift());
      else if (r < 0.85) say(user(), pick(CHAT));
      else for (let i = 0; i < 4; i++) setTimeout(like, i * 120);
    }, 1700);
  }
})();
