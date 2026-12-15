// Always-on layers, drawn over every game mode:
//   HUD (the Throne, mode name, round timer, tonight's diamonds), gift moments (small float,
//   medium burst, spotlight takeovers), BREAK COLIN, VIP entrances, tier-ups, dethronings,
//   the hook banner for new viewers (alternating with a no-pressure gift reminder) and the frame for
//   Colin's camera. Chat is not drawn here: it covered viewers' own TikTok chat; it lives in side.js.
//   ~$20/$50/$100 gifts get a full-screen takeover that freezes the game (hypeActive).
// Gifts, kings, VIPs and (in small rooms) new joiners are also read aloud through voice.js, with
// lines picked from rules.js LINES so they don't repeat.

import { ARENA, GIFT_REMINDERS, H, W, fillLine, fmtTime, greetPlan, isHype, momentRank, momentTier, pickLine, speakableName, tierColor } from './rules.js';
import { COLORS, drawCrown, easeOut, font, panel, text } from './draw.js';

const HOOK_AFTER_MS = 20_000;
const SPOT_MS = { big: 3000, break: 4200, dethrone: 3600, vip: 4200, tierUp: 3000, crowned: 2600, banner: 3200, hype20: 8000, hype50: 11000, hype100: 15000 };
const SPOT_RANK = { banner: 1, crowned: 1, big: 2, tierUp: 2, vip: 3, dethrone: 3, break: 4, hype20: 5, hype50: 6, hype100: 7 };
const HYPE_LABEL = { hype20: 'HUGE GIFT', hype50: 'INSANE GIFT', hype100: 'LEGENDARY GIFT' };
const REMIND_EVERY = 8; // seconds each idle banner line shows (mode hook, then the gift reminders)
const MAX_SPOT_QUEUE = 4;
// Colin's LIVE Studio camera, flush in the bottom-right corner. LIVE Studio only allows these two
// sizes (measured with its guides on the 1080x1920 canvas); the control page picks one.
export const CAM_SIZES = {
  big: { x: 774, y: 1363, w: W - 774, h: H - 1363 },
  small: { x: 841, y: 1483, w: W - 841, h: H - 1483 },
};
let CAM = CAM_SIZES.big;
// Medium gifts show one at a time in the gift lane, the strip between the arena and the chat,
// so they never cover a game's own panels. The idle hook banner uses the same strip; it only
// shows when nobody has gifted for a while, so the two never meet.
const LANE_FULL = { x: 30, y: 1362, w: W - 60, h: 116 };
let LANE = LANE_FULL;
/** The lane stops short of the camera when the big camera reaches up into it. */
export function laneFor(cam) {
  if (cam.y >= LANE_FULL.y + LANE_FULL.h) return LANE_FULL;
  return { ...LANE_FULL, w: cam.x - 16 - LANE_FULL.x };
}
function setCam(size) {
  CAM = CAM_SIZES[size] || CAM_SIZES.big;
  LANE = laneFor(CAM);
}
const BURST_LIFE = 2.6; // seconds a burst stays when nothing is waiting
const BURST_MIN = 1.3; // seconds each burst gets when others are waiting
const BURST_QUEUE = 4;

const giftLine = (e) => `${e.gift} x${e.count}`;


export function createLayers({ fx, voice }) {
  let throne = null;
  let total = 0;
  let lastGiftAt = performance.now();
  let hookText = '';
  let rules = []; // the current game's how-to lines, shown in the lane while playing
  const comboTop = new Map(); // comboId -> highest moment rank reached
  const floats = []; // small gifts: { e, age, x }
  const bursts = []; // medium gifts: [showing, ...waiting], each { e, age }
  const spotQueue = []; // { kind, e, ... }
  let spot = null; // { kind, ..., age, life }
  let cracks = []; // break cracks drawn over everything for a while: { pts, age }
  let t = 0;
  let viewers = null; // people watching now (TikTok room count), null until the first count
  const opts = { greet: true, shoutouts: true, viewers: true }; // control page switches
  const lastLine = new Map(); // pool -> last line said, so the next pick differs
  let lastHiAt = 0;
  const line = (pool, vars) => fillLine(pickLine(pool, lastLine), vars);
  const shout = (pool, vars, prio = 3) => opts.shoutouts && voice.say(line(pool, vars), prio);

  // ---------- spotlight queue ----------
  function enqueueSpot(s) {
    s.life = SPOT_MS[s.kind];
    // A running combo updates the spotlight it already has instead of queueing another.
    if (s.comboId) {
      if (spot && spot.comboId === s.comboId) {
        const upgrade = SPOT_RANK[s.kind] > SPOT_RANK[spot.kind];
        Object.assign(spot, s, { age: upgrade ? 0 : Math.min(spot.age, 600) });
        return;
      }
      const q = spotQueue.find((x) => x.comboId === s.comboId);
      if (q) return Object.assign(q, s);
    }
    if (!spot) return startSpot(s);
    // A bigger moment cuts a smaller card short (it fades out in ~0.35s) instead of waiting.
    if (SPOT_RANK[s.kind] > SPOT_RANK[spot.kind]) spot.life = Math.min(spot.life, spot.age + 350);
    spotQueue.push(s);
    spotQueue.sort((a, b) => SPOT_RANK[b.kind] - SPOT_RANK[a.kind]);
    if (spotQueue.length > MAX_SPOT_QUEUE) spotQueue.pop(); // gift raid: drop the smallest waiting moment
  }
  function startSpot(s) {
    spot = { ...s, age: 0 };
    if (isHype(s.kind)) hypeEffects(s.kind);
    else if (s.kind === 'break') breakEffects();
    else if (s.kind === 'dethrone' || s.kind === 'vip') fx.flash(COLORS.gold, 0.35);
    else fx.flash('#fff', 0.3);
  }
  function breakEffects() {
    fx.shake(1.4);
    fx.flash('#fff', 0.85);
    for (let i = 0; i < 6; i++) fx.burst(Math.random() * W, ARENA.y + Math.random() * ARENA.h, null, 30, 1400);
    cracks = makeCracks(W / 2 + (Math.random() - 0.5) * 300, ARENA.y + ARENA.h * 0.45);
  }
  function hypeEffects(kind) {
    fx.shake(kind === 'hype100' ? 2.2 : 1.6);
    fx.flash('#fff', 1);
    for (let i = 0; i < 10; i++) fx.burst(Math.random() * W, Math.random() * H, null, 34, 1600);
  }
  function makeCracks(cx, cy) {
    const out = [];
    for (let i = 0; i < 14; i++) {
      const pts = [[cx, cy]];
      let a = (Math.PI * 2 * i) / 14 + Math.random() * 0.3;
      let x = cx;
      let y = cy;
      for (let k = 0; k < 7; k++) {
        a += (Math.random() - 0.5) * 0.7;
        const len = 60 + Math.random() * 120;
        x += Math.cos(a) * len;
        y += Math.sin(a) * len;
        pts.push([x, y]);
      }
      out.push(pts);
    }
    return { lines: out, age: 0 };
  }

  // ---------- gifts ----------
  /** Returns the moment tier this event newly reached ('small'..'break'), or null. */
  function onGift(e) {
    lastGiftAt = performance.now();
    if (typeof e.total === 'number') total = e.total;
    const m = momentTier(e.value);
    const prev = comboTop.get(e.comboId) ?? -1;
    const reached = momentRank(m) > prev ? m : null;
    if (reached) comboTop.set(e.comboId, momentRank(m));
    if (e.final) setTimeout(() => comboTop.delete(e.comboId), 10_000);
    const name = speakableName(e.user);

    if (m === 'small') {
      const f = floats.find((x) => x.e.comboId === e.comboId);
      if (f) Object.assign(f, { e, age: 0 });
      else floats.push({ e, age: 0, x: 140 + Math.random() * 800 });
      if (floats.length > 12) floats.shift();
      fx.flash('#fff', 0.08);
    } else if (m === 'medium') {
      const i = floats.findIndex((x) => x.e.comboId === e.comboId);
      if (i >= 0) floats.splice(i, 1);
      const b = bursts.find((x) => x.e.comboId === e.comboId);
      if (b) {
        b.e = e;
        // A growing combo re-pops while it's showing, unless others are waiting for the lane.
        if (b === bursts[0] && bursts.length === 1) b.age = 0;
        if (b === bursts[0]) fx.burst(LANE.x + LANE.w / 2, LANE.y + LANE.h / 2, null, 10, 800);
      } else {
        bursts.push({ e, age: 0 });
        if (bursts.length > BURST_QUEUE + 1) bursts.splice(1, 1); // drop the oldest waiting one
        if (bursts.length === 1) fx.burst(LANE.x + LANE.w / 2, LANE.y + LANE.h / 2, null, 22, 800);
      }
      fx.flash('#fff', 0.18);
    } else {
      for (const list of [floats, bursts]) {
        const i = list.findIndex((x) => x.e.comboId === e.comboId);
        if (i >= 0) list.splice(i, 1);
      }
      enqueueSpot({ kind: m, comboId: e.comboId, e });
      if (reached === 'big') shout('big', { name, gift: e.gift });
      if (reached === 'break') shout('break', { name, gift: e.gift });
      if (isHype(reached)) shout('hype', { name, gift: e.gift });
    }

    // Status moments ride on the gift that caused them.
    if (e.tierUp === 'Fan') {
      fx.popText(W / 2, ARENA.y + ARENA.h - 120, `🎉 ${e.user} joined the FAN CLUB`, tierColor('Fan'), 50);
    } else if (e.tierUp) {
      enqueueSpot({ kind: 'tierUp', e, tier: e.tierUp });
      shout('tierUp', { name, tier: e.tierUp });
    }
    if (e.dethroned) {
      enqueueSpot({ kind: 'dethrone', from: e.dethroned.from, to: e.dethroned.to, e });
      if (opts.shoutouts) voice.say(`${speakableName(e.dethroned.to)} just stole the throne from ${speakableName(e.dethroned.from)}!`, 3);
    } else if (e.crowned) {
      enqueueSpot({ kind: 'crowned', e });
    }
    if (e.throne) throne = e.throne;
    return reached;
  }

  function onEvent(e) {
    switch (e.type) {
      case 'gift':
        return onGift(e);
      case 'chat':
        voice.chat(e.user, e.text);
        return null;
      case 'join':
        if (e.viewers != null) setViewers(e.viewers);
        greet(e);
        return null;
      case 'viewers':
        setViewers(e.count);
        return null;
      case 'follow':
        fx.popText(W / 2, ARENA.y + ARENA.h - 60, `+ ${e.user} followed`, COLORS.cyan, 44);
        return null;
      default:
        return null;
    }
  }

  function setViewers(n) {
    const v = Number(n);
    if (Number.isFinite(v) && v >= 0) viewers = Math.round(v);
  }

  // VIPs get the red carpet; everyone else maybe a quick hi, depending on how full the room is.
  function greet(e) {
    if (e.vip) enqueueSpot({ kind: 'vip', e, tier: e.tier });
    if (!opts.greet) return;
    const plan = greetPlan(viewers);
    const name = speakableName(e.user);
    if (e.vip) {
      const love = Math.random() < plan.loveChance ? ` ${line('love', { name })}` : '';
      voice.say(`${line('vipEnter', { name, tier: e.tier })}${love}`, 3);
      return;
    }
    const now = performance.now();
    if (!name || now - lastHiAt < plan.hiGapMs) return;
    lastHiAt = now;
    voice.say(line('hi', { name }), 1);
  }

  /** A big centred banner from the engine (round start, results, votes). */
  function banner(title, sub, color = COLORS.pink) {
    enqueueSpot({ kind: 'banner', title, sub, color });
  }

  function update(dt) {
    t += dt;
    for (let i = floats.length - 1; i >= 0; i--) {
      floats[i].age += dt;
      if (floats[i].age > 2.8) floats.splice(i, 1);
    }
    if (bursts.length) {
      bursts[0].age += dt;
      if (bursts[0].age > (bursts.length > 1 ? BURST_MIN : BURST_LIFE)) {
        bursts.shift();
        if (bursts.length) {
          bursts[0].age = 0;
          fx.burst(LANE.x + LANE.w / 2, LANE.y + LANE.h / 2, null, 22, 800);
        }
      }
    }
    if (spot && isHype(spot.kind) && Math.random() < dt * 9) {
      fx.burst(Math.random() * W, 200 + Math.random() * (H - 400), null, 26, 1300);
    }
    if (spot) {
      spot.age += dt * 1000;
      if (spot.age >= spot.life) {
        spot = null;
        const n = spotQueue.shift();
        if (n) startSpot(n);
      }
    }
    if (cracks.lines) cracks.age += dt;
  }

  // ---------- drawing ----------
  function drawHud(g, { title, timeLeftMs, sub }) {
    // Throne (top left)
    const tx = 24;
    const ty = 140;
    panel(g, tx, ty, 520, 170, { border: throne ? 'rgba(255,216,74,0.7)' : 'rgba(255,255,255,0.15)' });
    drawCrown(g, tx + 70, ty + 70, 84, throne ? COLORS.gold : 'rgba(255,255,255,0.3)');
    if (throne) {
      text(g, 'KING OF THE STREAM', tx + 130, ty + 42, { size: 26, align: 'left', color: COLORS.gold });
      text(g, throne.user, tx + 130, ty + 92, { size: 50, align: 'left', color: '#fff', maxW: 370 });
      text(g, `💎 ${throne.diamonds.toLocaleString()}  ·  beat it to steal the crown`, tx + 130, ty + 140, { size: 24, align: 'left', color: COLORS.dim, maxW: 370, weight: 700 });
    } else {
      text(g, 'THE THRONE IS EMPTY', tx + 130, ty + 62, { size: 36, align: 'left', color: '#fff', maxW: 370 });
      text(g, 'First gift takes the crown 👑', tx + 130, ty + 112, { size: 28, align: 'left', color: COLORS.gold, maxW: 370, weight: 700 });
    }
    // Mode + timer (top right)
    const mx = 560;
    panel(g, mx, ty, 496, 170);
    text(g, title || '', mx + 248, ty + 50, { size: 50, color: COLORS.pink, maxW: 460, glow: COLORS.pink });
    if (timeLeftMs != null) {
      const low = timeLeftMs < 10_000;
      text(g, fmtTime(timeLeftMs), mx + 248, ty + 112, { size: 64, color: low ? COLORS.red : '#fff' });
    } else if (sub) {
      text(g, sub, mx + 248, ty + 112, { size: 36, color: '#fff', maxW: 460 });
    }
    const watching = opts.viewers && viewers != null ? `  ·  👀 ${viewers.toLocaleString()} watching` : '';
    text(g, `💎 ${total.toLocaleString()} tonight${watching}`, mx + 248, ty + 152, { size: 26, color: watching ? '#fff' : COLORS.dim, weight: 800, maxW: 470 });
  }

  function drawMoments(g) {
    for (const f of floats) {
      const k = f.age / 2.8;
      const y = ARENA.y + ARENA.h - 80 - easeOut(k) * 520;
      const a = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      text(g, f.e.user, f.x, y, { size: 44, color: tierColor(f.e.tier), stroke: '#000', alpha: a, maxW: 480 });
      text(g, `🎁 ${giftLine(f.e)}`, f.x, y + 46, { size: 34, color: '#fff', stroke: '#000', alpha: a, maxW: 480 });
    }
    const b = bursts[0];
    if (b) {
      const life = bursts.length > 1 ? BURST_MIN : BURST_LIFE;
      const a = Math.min(1, b.age / 0.12, (life - b.age) / 0.25);
      const pop = 1 + 0.12 * Math.max(0, 1 - b.age * 5);
      const cy = LANE.y + LANE.h / 2;
      const giftW = Math.min(400, LANE.w * 0.4);
      const userW = Math.min(540, LANE.w - 88 - giftW);
      g.save();
      g.globalAlpha = Math.max(0, a);
      panel(g, LANE.x, LANE.y, LANE.w, LANE.h, { fill: 'rgba(40,8,48,0.92)', border: COLORS.gold, lw: 4 });
      g.restore();
      text(g, b.e.user, LANE.x + 34, cy, { size: 58 * pop, align: 'left', color: tierColor(b.e.tier), stroke: '#000', glow: COLORS.pink, alpha: Math.max(0, a), maxW: userW });
      text(g, `🎁 ${giftLine(b.e)}  💎${b.e.value}`, LANE.x + LANE.w - 34, cy, { size: 44, align: 'right', color: COLORS.gold, stroke: '#000', alpha: Math.max(0, a), maxW: giftW });
    }
  }

  function drawCracks(g) {
    if (!cracks.lines || cracks.age > 6) return;
    const a = cracks.age < 4.5 ? 1 : 1 - (cracks.age - 4.5) / 1.5;
    g.save();
    g.globalAlpha = a;
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.shadowColor = '#fff';
    g.shadowBlur = 12;
    g.lineWidth = 5;
    for (const pts of cracks.lines) {
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (const [x, y] of pts.slice(1)) g.lineTo(x, y);
      g.stroke();
    }
    g.restore();
  }

  // Spinning rainbow rays behind a hype takeover.
  function drawHypeBack(g, a) {
    g.save();
    g.globalAlpha = 0.55 * a;
    g.translate(W / 2, H / 2);
    g.rotate(t * 0.8);
    for (let i = 0; i < 24; i++) {
      g.fillStyle = `hsl(${(i * 15 + t * 120) % 360},100%,55%)`;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 1600, (i * Math.PI * 2) / 24, ((i + 0.5) * Math.PI * 2) / 24);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  function drawSpot(g) {
    drawCracks(g);
    if (!spot) return;
    const k = spot.age / spot.life;
    const enter = easeOut(spot.age / 260);
    const out = k > 0.88 ? (1 - k) / 0.12 : 1;
    const a = Math.min(enter, out);
    const cy = ARENA.y + ARENA.h * 0.42;
    const hype = isHype(spot.kind);
    const full = hype || spot.kind === 'break' || spot.kind === 'vip' || spot.kind === 'dethrone';
    if (hype) drawHypeBack(g, a);
    g.save();
    g.globalAlpha = a * (full ? 0.92 : 0.86);
    g.fillStyle = spot.kind === 'break' ? '#2a0010' : hype ? 'rgba(5,4,12,0.35)' : '#05040c';
    g.fillRect(0, full ? 0 : cy - 330, W, full ? H : 660);
    g.restore();
    g.save();
    g.globalAlpha = a;
    const scale = 0.7 + 0.3 * enter;
    g.translate(W / 2, cy);
    g.scale(scale, scale);
    g.translate(-W / 2, -cy);
    const pulse = 1 + 0.04 * Math.sin(t * 12);
    const e = spot.e || {};
    const name = (u, y, size = 120) =>
      text(g, u, W / 2, y, { size: size * pulse, color: tierColor(e.tier), stroke: '#000', glow: tierColor(e.tier), maxW: 1000 });

    switch (spot.kind) {
      case 'big':
        text(g, '🎁 MEGA GIFT 🎁', W / 2, cy - 200, { size: 64, color: COLORS.gold, glow: COLORS.gold });
        name(e.user, cy - 50);
        text(g, giftLine(e), W / 2, cy + 80, { size: 66, color: '#fff', stroke: '#000', maxW: 980 });
        text(g, `💎 ${e.value.toLocaleString()}`, W / 2, cy + 175, { size: 72, color: COLORS.cyan, glow: COLORS.cyan });
        break;
      case 'break':
        text(g, '💥 MASSIVE GIFT 💥', W / 2, cy - 260, { size: 84 * pulse, color: COLORS.red, stroke: '#000', glow: COLORS.red, maxW: 1020 });
        text(g, 'SENT BY', W / 2, cy - 140, { size: 50, color: '#fff' });
        name(e.user, cy - 20, 140);
        text(g, giftLine(e), W / 2, cy + 120, { size: 64, color: '#fff', stroke: '#000', maxW: 980 });
        text(g, `💎 ${e.value.toLocaleString()}`, W / 2, cy + 220, { size: 84, color: COLORS.gold, glow: COLORS.gold });
        if (e.tier) text(g, `${e.tier.toUpperCase()} · ${(e.lifetime || 0).toLocaleString()} lifetime`, W / 2, cy + 320, { size: 40, color: tierColor(e.tier) });
        break;
      case 'dethrone':
        drawCrown(g, W / 2, cy - 260, 180);
        text(g, 'THE THRONE HAS BEEN STOLEN', W / 2, cy - 110, { size: 56, color: COLORS.gold, maxW: 1000 });
        name(spot.to, cy + 10, 130);
        text(g, `knocked ${spot.from} off the throne`, W / 2, cy + 130, { size: 48, color: '#fff', stroke: '#000', maxW: 980 });
        text(g, `💎 ${(e.throne?.diamonds ?? 0).toLocaleString()} tonight — who's next?`, W / 2, cy + 220, { size: 42, color: COLORS.cyan, maxW: 980 });
        break;
      case 'crowned':
        drawCrown(g, W / 2, cy - 160, 130);
        text(g, 'FIRST KING OF THE NIGHT', W / 2, cy - 40, { size: 52, color: COLORS.gold });
        name(e.user, cy + 70, 100);
        break;
      case 'vip': {
        // Red carpet: a gold-edged red band across the screen.
        g.fillStyle = '#7a0019';
        g.fillRect(0, cy - 200, W, 400);
        g.fillStyle = COLORS.gold;
        g.fillRect(0, cy - 210, W, 10);
        g.fillRect(0, cy + 200, W, 10);
        text(g, `✨ ${String(spot.tier || '').toUpperCase()} ✨`, W / 2, cy - 120, { size: 70, color: tierColor(spot.tier), glow: tierColor(spot.tier) });
        name(e.user, cy, 130);
        text(g, 'HAS ENTERED', W / 2, cy + 120, { size: 60, color: '#fff' });
        text(g, `💎 ${(e.lifetime || 0).toLocaleString()} lifetime`, W / 2, cy + 290, { size: 44, color: COLORS.gold });
        break;
      }
      case 'tierUp':
        text(g, 'LEVEL UP', W / 2, cy - 170, { size: 64, color: '#fff', glow: tierColor(spot.tier) });
        name(e.user, cy - 40);
        text(g, `is now a ${String(spot.tier).toUpperCase()}`, W / 2, cy + 90, { size: 76, color: tierColor(spot.tier), glow: tierColor(spot.tier) });
        text(g, `💎 ${(e.lifetime || 0).toLocaleString()} lifetime`, W / 2, cy + 190, { size: 44, color: COLORS.dim });
        break;
      case 'hype20':
      case 'hype50':
      case 'hype100': {
        const big = spot.kind === 'hype100' ? 1.25 : spot.kind === 'hype50' ? 1.12 : 1;
        const hue = (t * 240) % 360;
        const rainbow = `hsl(${hue},100%,62%)`;
        text(g, '⏸ GAME PAUSED ⏸', W / 2, cy - 420, { size: 46, color: '#fff', stroke: '#000' });
        text(g, `🚨 ${HYPE_LABEL[spot.kind]} 🚨`, W / 2, cy - 300, { size: 92 * pulse * big, color: rainbow, stroke: '#000', glow: rainbow, maxW: 1040 });
        name(e.nick || e.user, cy - 120, 150 * big);
        text(g, `sent ${giftLine(e)}`, W / 2, cy + 40, { size: 70, color: '#fff', stroke: '#000', maxW: 1000 });
        text(g, `💎 ${(e.value || 0).toLocaleString()}`, W / 2, cy + 160, { size: 110 * pulse, color: COLORS.gold, stroke: '#000', glow: COLORS.gold });
        text(g, 'THANK YOU!!!', W / 2, cy + 300, { size: 100 * pulse * big, color: rainbow, stroke: '#000', glow: rainbow });
        const left = Math.ceil((spot.life - spot.age) / 1000);
        text(g, `game resumes in ${left}`, W / 2, cy + 430, { size: 40, color: COLORS.dim });
        break;
      }
      case 'banner':
        text(g, spot.title, W / 2, cy - 50, { size: 110 * pulse, color: spot.color, stroke: '#000', glow: spot.color, maxW: 1000 });
        if (spot.sub) text(g, spot.sub, W / 2, cy + 80, { size: 52, color: '#fff', maxW: 1000 });
        break;
    }
    g.restore();
  }

  // Rules box geometry: from the top of the gift lane to the bottom edge, left of the camera.
  function rulesBox() {
    const x = 30;
    const y = LANE_FULL.y;
    return { x, y, w: CAM.x - 16 - x, h: H - 24 - y };
  }

  /** Splits str into lines no wider than maxW at the given font size. */
  function wrap(g, str, size, maxW) {
    g.font = font(size, 900);
    const lines = [];
    let line = '';
    for (const word of String(str).split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && g.measureText(next).width > maxW) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawRulesBox(g) {
    const box = rulesBox();
    panel(g, box.x, box.y, box.w, box.h, { fill: 'rgba(10,8,24,0.9)', border: COLORS.pink, lw: 5 });
    const headH = 56;
    text(g, 'HOW TO PLAY', box.x + box.w / 2, box.y + 34, { size: 34, color: COLORS.pink, weight: 900 });
    const pad = 26;
    const innerW = box.w - pad * 2;
    const innerH = box.h - headH - pad;
    const gap = 0.45; // space between rules, in line heights
    // Largest font where every rule, wrapped, fits the box.
    let size = 96;
    let blocks;
    for (; size >= 24; size -= 2) {
      blocks = rules.map((r) => wrap(g, r, size, innerW));
      const lines = blocks.reduce((n, b) => n + b.length, 0);
      if (lines * size * 1.12 + (blocks.length - 1) * size * gap <= innerH) break;
    }
    const lh = size * 1.12;
    const total = blocks.reduce((n, b) => n + b.length, 0) * lh + (blocks.length - 1) * size * gap;
    let y = box.y + headH + (innerH - total) / 2 + lh / 2;
    blocks.forEach((b, i) => {
      const color = i % 2 ? COLORS.gold : '#fff';
      for (const line of b) {
        text(g, line, box.x + box.w / 2, y, { size, color, stroke: '#000' });
        y += lh;
      }
      y += size * gap;
    });
  }

  function drawBottom(g, { showHook, showRules }) {
    // While a game is on, the rules box (drawn under the gift bursts by drawRules) has this space.
    const idle = performance.now() - lastGiftAt > HOOK_AFTER_MS;
    if (!(showRules && rules.length) && showHook && idle && !bursts.length) {
      // Idle banner when no one has gifted for a while: the game's hook (cheapest way to play),
      // then the no-pressure gift reminders, in turn.
      const lines = [hookText, ...GIFT_REMINDERS].filter(Boolean);
      const line = lines[Math.floor(t / REMIND_EVERY) % lines.length];
      const p = 0.5 + 0.5 * Math.sin(t * 5);
      panel(g, LANE.x, 1370, LANE.w, 100, { fill: `rgba(255,45,149,${0.55 + 0.3 * p})`, border: '#fff', lw: 4 });
      text(g, line, LANE.x + LANE.w / 2, 1420, { size: 50, color: '#fff', stroke: '#000', maxW: LANE.w - 50 });
    }
    // Camera frame: put the LIVE Studio camera source here.
    g.save();
    g.strokeStyle = COLORS.pink;
    g.shadowColor = COLORS.pink;
    g.shadowBlur = 18;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(CAM.x, CAM.y, CAM.w, CAM.h, 26);
    g.stroke();
    g.restore();
    text(g, 'COLIN CAM', CAM.x + CAM.w / 2, CAM.y + CAM.h - 26, { size: 24, color: 'rgba(255,255,255,0.35)' });
  }

  return {
    onEvent,
    banner,
    update,
    drawHud,
    drawMoments,
    drawSpot,
    drawBottom,
    /** Every rule of the current game, as big as fits beside the camera; call before drawMoments so gift bursts show on top. */
    drawRules: (g) => rules.length && drawRulesBox(g),
    setCam,
    /** Control-page switches: greet, shoutouts, viewers. */
    setOptions(o = {}) {
      for (const k of Object.keys(opts)) if (typeof o[k] === 'boolean') opts[k] = o[k];
    },
    get viewers() {
      return viewers;
    },
    setHook: (s) => (hookText = s || ''),
    setRules: (lines) => (rules = Array.isArray(lines) ? lines : []),
    king: () => throne,
    get spotActive() {
      return !!spot;
    },
    /** A ~$20+ gift takeover is on screen: the engine freezes the game until it ends. */
    get hypeActive() {
      return !!spot && isHype(spot.kind);
    },
    restore(state) {
      total = state.total || 0;
      throne = state.throne || null;
      if (state.viewers != null) setViewers(state.viewers);
    },
    /** Pretend a gift just happened (round start) so the hook waits a bit. */
    touch() {
      lastGiftAt = performance.now();
    },
  };
}
