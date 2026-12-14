// Colin's side panels, in the empty space left and right of the 9:16 game (LIVE Studio crops to the game,
// so viewers never see them):
//   left  = big chat: every comment, follow, join and like, so nothing in chat is missed
//   right = every gift by the sender's display name, newest first; click one to mark it thanked
// Plus the skip meter (challenge skips Colin has banked).

import { SKIP_COST, skipsAvailable, tierColor } from './rules.js';

const CHAT_MAX = 250;
const GIFT_MAX = 300;
const THANKED_KEY = 'cvc-thanked';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nameOf = (e) => e.nick || String(e.user || '?').replace(/^@/, '');
const handleOf = (e) => {
  const h = String(e.user || '');
  return e.nick && h && h !== e.nick && h.replace(/^@/, '').toLowerCase() !== e.nick.toLowerCase() ? h : '';
};

export function createSide() {
  const chatEl = document.getElementById('side-chat-list');
  const giftEl = document.getElementById('side-gift-list');
  const giftHead = document.getElementById('side-gift-head');
  const skipEl = document.getElementById('side-skip');
  if (!chatEl || !giftEl) return { onEvent() {}, restore() {}, setSkip() {} };

  let thanked = new Set();
  try {
    thanked = new Set(JSON.parse(localStorage.getItem(THANKED_KEY) || '[]'));
  } catch {}
  const saveThanked = () => localStorage.setItem(THANKED_KEY, JSON.stringify([...thanked].slice(-600)));

  const gifts = new Map(); // key -> { el, g }
  let lastLike = null; // { user, el, n }

  // ---------- chat ----------
  function stickToBottom(fn) {
    const atBottom = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 80;
    fn();
    while (chatEl.children.length > CHAT_MAX) chatEl.firstChild.remove();
    if (atBottom) chatEl.scrollTop = chatEl.scrollHeight;
  }
  function addLine(cls, html) {
    stickToBottom(() => {
      const div = document.createElement('div');
      div.className = `line ${cls}`;
      div.innerHTML = html;
      chatEl.appendChild(div);
    });
    return chatEl.lastChild;
  }
  const who = (e) =>
    `<span class="who" style="color:${tierColor(e.tier)}">${esc(nameOf(e))}</span>${handleOf(e) ? `<span class="handle">${esc(handleOf(e))}</span>` : ''}`;

  function chat(e) {
    lastLike = null;
    addLine('comment', `${who(e)}<span class="msg">${esc(e.text)}</span>`);
  }
  function like(e) {
    // Likes come in bursts: one growing line per person instead of a wall.
    const n = e.count || 1;
    if (lastLike && lastLike.user === e.user && chatEl.lastChild === lastLike.el) {
      lastLike.n += n;
      lastLike.el.querySelector('.n').textContent = `×${lastLike.n}`;
      return;
    }
    const el = addLine('event like', `❤️ ${who(e)} tapped <span class="n">×${n}</span>`);
    lastLike = { user: e.user, el, n };
  }

  // ---------- gifts ----------
  const giftKey = (g) => `${g.comboId}|${g.user}|${g.gift}`;
  function renderGift(item) {
    const { g, el } = item;
    const done = thanked.has(item.key);
    el.className = `gift ${done ? 'done' : ''} ${g.value >= 1500 ? 'huge' : g.value >= 100 ? 'big' : ''}`;
    el.innerHTML = `<div class="gname" style="color:${done ? '' : tierColor(g.tier)}">${esc(nameOf(g))}</div>
      <div class="gwhat">🎁 ${esc(g.gift)} ×${g.count} <span class="coins">${Number(g.value || 0).toLocaleString()} 🪙</span></div>
      ${handleOf(g) ? `<div class="ghandle">${esc(handleOf(g))}</div>` : ''}
      <div class="gtick">${done ? '✓ thanked' : 'click when thanked'}</div>`;
  }
  function updateHead() {
    let open = 0;
    for (const it of gifts.values()) if (!thanked.has(it.key)) open++;
    giftHead.textContent = open ? `GIFTS · ${open} to thank` : 'GIFTS · all thanked ✓';
  }
  function makeItem(key, g) {
    const el = document.createElement('div');
    const item = { key, g, el };
    el.addEventListener('click', () => {
      if (thanked.has(key)) thanked.delete(key);
      else thanked.add(key);
      saveThanked();
      renderGift(item);
      updateHead();
    });
    gifts.set(key, item);
    giftEl.prepend(el);
    return item;
  }
  function gift(g) {
    const key = giftKey(g);
    let item = gifts.get(key);
    if (!item) {
      item = makeItem(key, g);
      while (giftEl.children.length > GIFT_MAX) {
        const lastEl = giftEl.lastChild;
        for (const [k, it] of gifts) if (it.el === lastEl) gifts.delete(k);
        lastEl.remove();
      }
    }
    item.g = { ...item.g, ...g };
    renderGift(item);
    updateHead();
    if (g.final !== false) addLine('event giftline', `🎁 ${who(g)} sent ${esc(g.gift)} ×${g.count}`); // once per combo, when it ends
  }

  function onEvent(e) {
    switch (e.type) {
      case 'chat':
        return chat(e);
      case 'gift':
        return gift(e);
      case 'like':
        return like(e);
      case 'follow':
        lastLike = null;
        return addLine('event follow', `➕ ${who(e)} followed`);
      case 'join':
        lastLike = null;
        return addLine('event join', `👋 ${who(e)} joined`);
      default:
        return undefined;
    }
  }

  function restore(state) {
    if (chatEl.children.length || gifts.size) return; // reconnects: keep what's on screen
    for (const c of state.chats || []) chat(c);
    for (const g of state.gifts || []) {
      renderGift(makeItem(giftKey(g), g));
    }
    updateHead();
  }

  function setSkip(meter) {
    if (!skipEl) return;
    const n = skipsAvailable(meter);
    const into = (meter.points || 0) % SKIP_COST;
    skipEl.innerHTML = `<b>⏭ SKIPS: ${n}</b> <span class="bar"><span style="width:${(into / SKIP_COST) * 100}%"></span></span> ${into}/${SKIP_COST} pts<div class="keys">SPACE = start next game${n ? ' · X = skip this challenge' : ''}</div>`;
  }

  return { onEvent, restore, setSkip };
}
