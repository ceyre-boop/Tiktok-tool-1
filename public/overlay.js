// Overlay page: listens to the local WebSocket fed by src/listen.js and draws the scene.
// All user-supplied text goes in via textContent, never innerHTML.
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  const CHAT_KEEP = 10;
  const TIER = { small: 10, medium: 100 }; // value < 10 small, < 100 medium, else takeover
  const LIFE = { small: 2800, medium: 2400, big: 3000 };

  let clockOffset = 0; // server time - local time
  const now = () => Date.now() + clockOffset;

  // ---------- goal + countdown ----------
  let goal = { text: '', endsAt: null };
  function setGoal(g) {
    goal = g || goal;
    $('goal').textContent = goal.text || ' ';
    $('timer').hidden = !goal.endsAt;
    tickTimer();
  }
  function tickTimer() {
    if (!goal.endsAt) return;
    const t = $('timer');
    const left = Math.max(0, goal.endsAt - now());
    const s = Math.ceil(left / 1000);
    t.textContent = left === 0 ? 'TIME!' : `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    t.classList.toggle('low', left > 0 && s <= 10);
    t.classList.toggle('done', left === 0);
  }
  setInterval(tickTimer, 200);

  // ---------- diamond total ----------
  let totalShown = 0;
  let totalTarget = 0;
  let tweenFrom = 0;
  let tweenStart = 0;
  const TWEEN_MS = 900;
  function setTotal(n, animate) {
    if (n === totalTarget) return;
    if (!animate) {
      totalShown = totalTarget = n;
      $('totalNum').textContent = n.toLocaleString();
      return;
    }
    tweenFrom = totalShown;
    totalTarget = n;
    tweenStart = performance.now();
    const t = $('total');
    t.classList.remove('pop');
    void t.offsetWidth;
    t.classList.add('pop');
  }
  function stepTotal(ts) {
    if (totalShown === totalTarget) return;
    const k = Math.min(1, (ts - tweenStart) / TWEEN_MS);
    const ease = 1 - Math.pow(1 - k, 3);
    totalShown = k >= 1 ? totalTarget : Math.round(tweenFrom + (totalTarget - tweenFrom) * ease);
    $('totalNum').textContent = totalShown.toLocaleString();
  }

  // ---------- tempo (likes) ----------
  let heat = 0; // decays when taps stop
  let phase = 0;
  let bpm = 60;
  const HEAT_HALF_LIFE = 1.6; // seconds
  function addLikes(n) { heat += n; }
  function stepTempo(dt) {
    heat *= Math.pow(0.5, dt / HEAT_HALF_LIFE);
    bpm = 60 + 120 * (1 - Math.exp(-heat / 60)); // 60 at rest, up to ~180
    phase = (phase + dt * bpm / 60) % 1;
    const beat = Math.pow((Math.cos(phase * Math.PI * 2) + 1) / 2, 3);
    root.style.setProperty('--pulse', beat.toFixed(3));
  }
  setInterval(() => { $('bpm').textContent = Math.round(bpm); }, 200);

  // ---------- chat ----------
  function addChat(c) {
    const li = el('li');
    li.append(el('span', 'h', c.user), el('span', 't', c.text));
    const list = $('chat');
    list.append(li);
    while (list.children.length > CHAT_KEEP) list.firstElementChild.remove();
  }

  // ---------- gift reactions ----------
  const reactions = new Map(); // comboId -> { tier, node, timer }

  function tierOf(value) {
    if (value < TIER.small) return 'small';
    if (value < TIER.medium) return 'medium';
    return 'big';
  }

  function flash(strength) {
    const f = $('flash');
    f.style.setProperty('--flash', strength);
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
  }

  const giftText = (e) => `${e.gift} x${e.count}`;

  function restartAnim(node) {
    node.style.animation = 'none';
    void node.offsetWidth;
    node.style.animation = '';
  }

  function makeSmall(e) {
    const n = el('div', 'float');
    n.style.left = `${20 + Math.random() * 60}%`;
    n.append(el('span', 'u', e.user), el('span', 'g', giftText(e)));
    $('fx').append(n);
    return n;
  }
  function updateSmall(n, e) {
    n.querySelector('.g').textContent = giftText(e);
    restartAnim(n);
  }

  function particles(n, count) {
    const colors = ['#ffd84a', '#ff2d95', '#22e4ff', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const p = el('span', 'p');
      p.style.setProperty('--a', `${(360 / count) * i + Math.random() * 10}deg`);
      p.style.setProperty('--d', `${22 + Math.random() * 18}vmin`);
      p.style.setProperty('--c', colors[i % colors.length]);
      n.append(p);
      setTimeout(() => p.remove(), 1200);
    }
  }
  function makeMedium(e) {
    const n = el('div', 'burst');
    n.style.left = `${35 + Math.random() * 30}%`;
    // The band above the goal line, so a burst never covers it.
    const portrait = matchMedia('(orientation: portrait)').matches;
    n.style.top = `${(portrait ? 9 : 13) + Math.random() * 5}%`;
    const label = el('div', 'label', e.user);
    label.append(el('span', 'g', giftText(e)));
    n.append(label);
    particles(n, 18);
    $('fx').append(n);
    return n;
  }
  function updateMedium(n, e) {
    n.querySelector('.label .g').textContent = giftText(e);
    restartAnim(n.querySelector('.label'));
    particles(n, 10);
  }

  // Takeover: one at a time, queued; a running combo updates the one on screen.
  const toQueue = [];
  let toCurrent = null; // { comboId, timer }
  function showTakeover(e) {
    const t = $('takeover');
    const u = t.querySelector('.to-user');
    u.textContent = e.user;
    // Shrink long handles so they fit on one line instead of breaking mid-name.
    u.style.fontSize = `min(12vmin, ${(150 / Math.max(e.user.length, 1)).toFixed(2)}vw)`;
    t.querySelector('.to-gift').textContent = giftText(e);
    t.querySelector('.to-value').textContent = `💎 ${e.value.toLocaleString()}`;
  }
  function startTakeover(e) {
    const t = $('takeover');
    showTakeover(e);
    t.hidden = false;
    t.classList.remove('enter');
    void t.offsetWidth;
    t.classList.add('enter');
    flash(0.8);
    toCurrent = { comboId: e.comboId, timer: setTimeout(endTakeover, LIFE.big) };
  }
  function endTakeover() {
    toCurrent = null;
    const next = toQueue.shift();
    if (next) startTakeover(next);
    else $('takeover').hidden = true;
  }
  function takeover(e) {
    if (toCurrent && toCurrent.comboId === e.comboId) {
      showTakeover(e);
      clearTimeout(toCurrent.timer);
      toCurrent.timer = setTimeout(endTakeover, LIFE.big);
      return;
    }
    const queued = toQueue.findIndex((q) => q.comboId === e.comboId);
    if (queued >= 0) toQueue[queued] = e;
    else if (toCurrent) {
      toQueue.push(e);
      // During a gift raid, keep only the newest few so the screen stays current.
      if (toQueue.length > 3) toQueue.shift();
    }
    else startTakeover(e);
  }

  function onGift(e) {
    const tier = tierOf(e.value);
    let r = reactions.get(e.comboId);

    if (tier === 'big') {
      if (r && r.node) r.node.remove();
      if (r) clearTimeout(r.timer);
      takeover(e);
      reactions.set(e.comboId, { tier, node: null, timer: null });
      if (e.final) setTimeout(() => reactions.delete(e.comboId), LIFE.big);
      return;
    }

    if (r && r.tier === tier && r.node && r.node.isConnected) {
      (tier === 'small' ? updateSmall : updateMedium)(r.node, e);
      flash(tier === 'small' ? 0.08 : 0.2);
    } else {
      if (r && r.node) r.node.remove();
      if (r) clearTimeout(r.timer);
      r = { tier, node: tier === 'small' ? makeSmall(e) : makeMedium(e), timer: null };
      reactions.set(e.comboId, r);
      flash(tier === 'small' ? 0.12 : 0.3);
    }
    clearTimeout(r.timer);
    const node = r.node;
    r.timer = setTimeout(() => {
      node.remove();
      if (reactions.get(e.comboId) === r) reactions.delete(e.comboId);
    }, LIFE[tier]);
  }

  // ---------- status ----------
  let statusTimer;
  function status(text) {
    const s = $('status');
    s.textContent = text;
    s.classList.add('show');
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => s.classList.remove('show'), 4000);
  }

  // ---------- socket ----------
  function handle(msg) {
    if (typeof msg.now === 'number') clockOffset = msg.now - Date.now();
    switch (msg.type) {
      case 'state':
        setGoal(msg.goal);
        setTotal(msg.total || 0, false);
        $('chat').replaceChildren();
        (msg.chats || []).forEach(addChat);
        break;
      case 'goal': setGoal(msg.goal); break;
      case 'chat': addChat(msg); break;
      case 'like': addLikes(msg.count); break;
      case 'gift':
        onGift(msg);
        setTotal(msg.total, true);
        break;
      case 'status': status(msg.text); break;
    }
  }

  function connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onmessage = (ev) => {
      try { handle(JSON.parse(ev.data)); } catch (err) { console.error(err); }
    };
    ws.onclose = () => setTimeout(connect, 1000);
  }
  connect();

  // ---------- frame loop ----------
  let last = performance.now();
  function frame(ts) {
    const dt = Math.min(0.1, (ts - last) / 1000);
    last = ts;
    stepTempo(dt);
    stepTotal(ts);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // For local testing in the browser console.
  window.overlay = { handle };
})();
