// HIGHWAY CUT-UP: a retro highway rushing toward the screen. Colin weaves his car through traffic,
// scoring CUT-UPs for close passes. One long run in 4 stages: DOWNTOWN, NEON NIGHT, STORM (slippery,
// rain) and a BOSS stage where a big rig driven by the round's top gifter blocks lanes and drops crates.
// Chat builds the traffic:
//   taps          a car with the tapper's name joins the road (one per 10 likes)
//   type HONK     the nearest car ahead swerves toward Colin
//   gift < 30     an oil slick with your name (spin-out, no crash)
//   gift 30-99    a slow truck with your name (plus a slick)
//   gift 100+     a police car chases Colin for 10s (only nitro outruns it)
//   heart gifts   a shield pickup for Colin (also fills his nitro)
//   BREAK (500+)  a named roadblock across two lanes + a police chase
// 3 crashes and chat wins. Survive the boss and Colin wins. Every gift has a sure, visible result.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, roundRect, text } from '../draw.js';

export const LIVES = 3;
export const DURATION_MS = 250_000;
export const LANES = [-0.66, 0, 0.66];
export const COLIN_D = 6; // Colin's car, in world units ahead of the camera
export const D_MAX = 240; // draw distance
export const CAM_D = 12;
export const CRUISE = 55; // world units / s
export const NITRO_SPEED = 88;
export const BRAKE_SPEED = 26;
export const OFFROAD_SPEED = 34;
export const POLICE_MAX = 80; // nitro (88) outruns the police
export const STEER = 2.3; // road units / s
export const INVULN_S = 2;
export const SPIN_S = 1.1;
export const LIKES_PER_CAR = 10;
export const TAP_CAR_GAP_S = 0.45;
export const MAX_OBJS = 30; // taps stop adding cars here; gift objects always get on
export const AMBIENT_MAX = 16; // background traffic stops here
export const POLICE_CHASE_S = 10;
export const RAM_EVERY_S = 2.6; // a chasing cop rams this often
export const RAM_WARN_S = 0.9; // lights flash this long before the ram
export const NEAR_MISS = 0.5; // lateral gap (road units) for a CUT-UP
export const COMBO_S = 3;
export const BOSS_D = 46;
export const SIZE = {
  car: { w: 0.34, len: 4 },
  truck: { w: 0.42, len: 8 },
  police: { w: 0.34, len: 4 },
  oil: { w: 0.42, len: 3 },
  barrier: { w: 0.62, len: 1.5 },
  crate: { w: 0.3, len: 2 },
  heart: { w: 0.3, len: 3 },
  rig: { w: 0.5, len: 12 },
};
export const COLIN_SIZE = { w: 0.3, len: 4 };

export const STAGES = [
  { id: 1, name: 'DOWNTOWN', until: 60, gap: 2.1, laneChange: 0.04, sky: ['#2a0f4a', '#ff4f7b', '#ffb347'], grass: ['#2b1446', '#23103a'], road: ['#3a3550', '#34304a'], say: 'Stage one. Downtown. Chat, fill his road with traffic.' },
  { id: 2, name: 'NEON NIGHT', until: 125, gap: 1.6, laneChange: 0.08, sky: ['#05031a', '#1b0b44', '#3d0d5e'], grass: ['#0d0a26', '#0a081e'], road: ['#1d1b33', '#191729'], say: 'Stage two. Neon night. More cars, less mercy.' },
  { id: 3, name: 'STORM', until: 190, gap: 1.35, laneChange: 0.12, rain: true, slip: true, sky: ['#0b0f18', '#1b2433', '#2c3a4d'], grass: ['#132018', '#0f1a14'], road: ['#262b33', '#22262e'], say: 'Stage three. The storm. The road is wet, Colin. Good luck.' },
  { id: 4, name: 'BOSS: THE BIG RIG', until: Infinity, gap: 2.8, laneChange: 0.05, boss: true, rain: false, sky: ['#1a0505', '#5a0d0d', '#ff5a1f'], grass: ['#2a0d0d', '#220a0a'], road: ['#3a2a2a', '#332424'], say: 'Final stage. The big rig. Chat, this is your last chance.' },
];

/** The stage for a time into the run (seconds). */
export function stageAt(tSec) {
  return STAGES.find((s) => tSec < s.until) || STAGES[STAGES.length - 1];
}

/** Perspective: scale and screen y (ground line) of something d units ahead. */
export const HORIZON_Y = ARENA.y + 250;
export const BOTTOM_Y = ARENA.y + ARENA.h + 40;
export const ROAD_PX = 620; // half road width on screen at d = 0
export const persp = (d) => CAM_D / (CAM_D + Math.max(-CAM_D * 0.6, d));
export const screenY = (d) => HORIZON_Y + (BOTTOM_Y - HORIZON_Y) * persp(d);

/** What one gift sends. delta = diamonds this event adds. */
export function giftPlan(delta) {
  const d = Math.max(1, delta | 0);
  if (d >= 100) return { police: true, truck: 0, oil: 0 };
  if (d >= 30) return { police: false, truck: 1, oil: 1 };
  return { police: false, truck: 0, oil: d < 5 ? 1 : 2 };
}

/** Tap cars earned by the like counter (before the per-second throttle). */
export const carsFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_CAR);

/** Two things on the road touch (d = depth, x = lane position, sizes from SIZE). */
export function overlaps(a, as, b, bs) {
  return Math.abs(a.d - b.d) < (as.len + bs.len) / 2 && Math.abs(a.x - b.x) < (as.w + bs.w) / 2;
}

/** Lanes with nothing in the depth window [d0, d1]. */
export function freeLanes(objs, d0, d1) {
  return LANES.map((_, i) => i).filter((i) => !objs.some((o) => o.lane === i && o.d > d0 && o.d < d1 && o.kind !== 'heart'));
}

/** Who wrecked Colin most (hits), tie/none -> biggest gifter. board: Map(user -> {diamonds, hits}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.hits > best.r.hits || (r.hits === best.r.hits && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

/** Top gifters for the leaderboard: [{ user, diamonds, tier }], biggest first. */
export function topDrivers(board, n = 3) {
  return [...board].filter(([, r]) => r.diamonds > 0).sort((a, b) => b[1].diamonds - a[1].diamonds).slice(0, n).map(([user, r]) => ({ user, diamonds: r.diamonds, tier: r.tier }));
}

export const isHonk = (t) => /\bhonk\b|📯/i.test(t || '');

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const CAR_COLORS = ['#22e4ff', '#8b5cff', '#3ddc84', '#ff9f1a', '#e8ecf5', '#ff5fa2', '#5b7cff', '#c0ff3e'];

// ---------- drawing (original shapes, rear views) ----------
function drawCar(g, x, y, s, o, t) {
  const sz = SIZE[o.kind] || SIZE.car;
  const w = sz.w * ROAD_PX * s;
  const tall = o.kind === 'rig' ? 1.45 : o.kind === 'truck' ? 1.2 : 0.6;
  const h = w * tall;
  g.save();
  g.translate(x, y);
  if (o.tilt) g.rotate(o.tilt);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(-w * 0.55, -h * 0.06, w * 1.1, h * 0.1);
  // wheels
  g.fillStyle = '#0a0a0f';
  g.fillRect(-w * 0.5, -h * (o.kind === 'car' || o.kind === 'police' ? 0.3 : 0.16), w * 0.2, h * (o.kind === 'car' || o.kind === 'police' ? 0.3 : 0.16));
  g.fillRect(w * 0.3, -h * (o.kind === 'car' || o.kind === 'police' ? 0.3 : 0.16), w * 0.2, h * (o.kind === 'car' || o.kind === 'police' ? 0.3 : 0.16));
  if (o.kind === 'truck' || o.kind === 'rig') {
    // box / trailer
    g.fillStyle = o.kind === 'rig' ? '#2b2b33' : o.color;
    roundRect(g, -w / 2, -h, w, h * 0.86, w * 0.04);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = Math.max(1, w * 0.015);
    g.beginPath();
    g.moveTo(0, -h);
    g.lineTo(0, -h * 0.14);
    g.stroke();
    for (const k of [0.3, 0.55]) {
      g.beginPath();
      g.moveTo(-w / 2, -h * k);
      g.lineTo(w / 2, -h * k);
      g.stroke();
    }
    if (o.kind === 'rig') {
      g.fillStyle = '#ffd84a';
      for (let i = 0; i < 8; i++) g.fillRect(-w / 2 + (i * w) / 8, -h * 0.2, w / 16, h * 0.06);
      // angry headlight eyes on the back doors
      const glow = 0.6 + 0.4 * Math.sin(t * 8);
      g.fillStyle = `rgba(255,59,59,${glow})`;
      g.fillRect(-w * 0.36, -h * 0.82, w * 0.22, h * 0.07);
      g.fillRect(w * 0.14, -h * 0.82, w * 0.22, h * 0.07);
    }
    g.fillStyle = '#ff3b3b';
    g.fillRect(-w * 0.48, -h * 0.2, w * 0.1, h * 0.05);
    g.fillRect(w * 0.38, -h * 0.2, w * 0.1, h * 0.05);
  } else {
    // car body, cabin, rear window, tail lights
    g.fillStyle = o.kind === 'police' ? '#f2f4f8' : o.color;
    roundRect(g, -w / 2, -h * 0.72, w, h * 0.5, w * 0.08);
    g.fill();
    g.fillStyle = o.kind === 'police' ? '#111' : 'rgba(0,0,0,0.25)';
    roundRect(g, -w * 0.36, -h, w * 0.72, h * 0.32, w * 0.1);
    g.fill();
    g.fillStyle = 'rgba(160,220,255,0.55)';
    roundRect(g, -w * 0.3, -h * 0.94, w * 0.6, h * 0.22, w * 0.06);
    g.fill();
    g.fillStyle = o.brake ? '#ff6b6b' : '#c81e3a';
    g.fillRect(-w * 0.46, -h * 0.62, w * 0.16, h * 0.12);
    g.fillRect(w * 0.3, -h * 0.62, w * 0.16, h * 0.12);
    g.fillStyle = '#f5f5f5';
    g.fillRect(-w * 0.1, -h * 0.46, w * 0.2, h * 0.1);
    if (o.kind === 'police') {
      const on = Math.floor(t * 8) % 2 === 0;
      g.fillStyle = on ? '#ff2b2b' : '#2b6bff';
      g.fillRect(-w * 0.3, -h * 1.12, w * 0.3, h * 0.12);
      g.fillStyle = on ? '#2b6bff' : '#ff2b2b';
      g.fillRect(0, -h * 1.12, w * 0.3, h * 0.12);
      g.fillStyle = '#111';
      g.fillRect(-w / 2, -h * 0.5, w, h * 0.08);
    }
    if (o.nitro) {
      g.fillStyle = Math.random() < 0.5 ? '#22e4ff' : '#ffd84a';
      g.beginPath();
      g.moveTo(-w * 0.3, -h * 0.25);
      g.lineTo(-w * 0.22, h * (0.15 + Math.random() * 0.25));
      g.lineTo(-w * 0.14, -h * 0.25);
      g.moveTo(w * 0.14, -h * 0.25);
      g.lineTo(w * 0.22, h * (0.15 + Math.random() * 0.25));
      g.lineTo(w * 0.3, -h * 0.25);
      g.fill();
    }
  }
  g.restore();
  return h;
}

function drawFlat(g, x, y, s, o, t) {
  const sz = SIZE[o.kind];
  const w = sz.w * ROAD_PX * s;
  if (o.kind === 'oil') {
    g.save();
    g.fillStyle = '#05050a';
    g.beginPath();
    g.ellipse(x, y - w * 0.08, w / 2, w * 0.13, 0, 0, Math.PI * 2);
    g.fill();
    const grd = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    grd.addColorStop(0, 'rgba(255,45,149,0.35)');
    grd.addColorStop(0.5, 'rgba(34,228,255,0.35)');
    grd.addColorStop(1, 'rgba(255,216,74,0.35)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(x - w * 0.08, y - w * 0.1, w * 0.28, w * 0.05, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    return w * 0.26;
  }
  if (o.kind === 'barrier') {
    const h = w * 0.32;
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? '#ffffff' : '#ff7a1a';
      g.fillRect(x - w / 2 + (i * w) / 6, y - h, w / 6, h * 0.55);
    }
    g.fillStyle = '#333';
    g.fillRect(x - w * 0.42, y - h * 0.45, w * 0.06, h * 0.45);
    g.fillRect(x + w * 0.36, y - h * 0.45, w * 0.06, h * 0.45);
    if (Math.floor(t * 4) % 2) {
      g.fillStyle = '#ffd84a';
      g.beginPath();
      g.arc(x, y - h * 1.08, Math.max(2, w * 0.04), 0, Math.PI * 2);
      g.fill();
    }
    return h;
  }
  if (o.kind === 'crate') {
    const h = w * 0.8;
    g.fillStyle = '#9a6a3a';
    g.fillRect(x - w / 2, y - h, w, h);
    g.strokeStyle = '#5a3a1a';
    g.lineWidth = Math.max(1, w * 0.06);
    g.strokeRect(x - w / 2, y - h, w, h);
    g.beginPath();
    g.moveTo(x - w / 2, y - h);
    g.lineTo(x + w / 2, y);
    g.moveTo(x + w / 2, y - h);
    g.lineTo(x - w / 2, y);
    g.stroke();
    return h;
  }
  if (o.kind === 'heart') {
    const bob = Math.sin(t * 6) * w * 0.08;
    const r = w * 0.28;
    g.save();
    g.shadowColor = COLORS.pink;
    g.shadowBlur = 20;
    g.fillStyle = COLORS.pink;
    g.beginPath();
    const cy = y - w * 0.55 + bob;
    g.moveTo(x, cy + r * 1.2);
    g.bezierCurveTo(x - r * 2, cy - r * 0.2, x - r, cy - r * 1.6, x, cy - r * 0.5);
    g.bezierCurveTo(x + r, cy - r * 1.6, x + r * 2, cy - r * 0.2, x, cy + r * 1.2);
    g.fill();
    g.restore();
    return w * 0.9;
  }
  return 0;
}

export default {
  id: 'highway',
  title: 'HIGHWAY CUT-UP',
  hook: 'Tap = a car with YOUR name on Colin\'s road',
  howTo: ['◀ ▶ steer · ▲ nitro · ▼ brake', 'Taps = cars with your name · type HONK = a car swerves at him', 'Gifts = oil slicks & trucks · 100+ = police chase · ❤️ = shield'],
  durationMs: DURATION_MS,
  taunts: [
    'Type honk in chat. Watch what happens.',
    'Every tap puts another car on his road. With your name on it.',
    'Colin is cutting through traffic like he owns the road. Fix that, chat.',
    'Honk at him, chat. Honk.',
    'Colin, the speed limit is a suggestion, apparently.',
  ],

  create(ctx) {
    const L = clamp(Math.round(Number(ctx.level) || 0), 0, 5);
    const colin = { x: 0, vx: 0, lane: 1 };
    let lives = LIVES;
    let speed = CRUISE;
    let dist = 0;
    let t = 0;
    let ended = false;
    let inv = 0;
    let spin = 0;
    let spinDir = 1;
    let shield = false;
    let nitro = 1;
    let nitroOn = false;
    let score = 0;
    let combo = 0;
    let comboT = 0;
    let likeAcc = 0;
    let lastLiker = null;
    let tapCd = 0;
    let spawnCd = 1.2;
    let honkCd = 0;
    let curve = 0;
    let curveTarget = 0;
    let curveCd = 4;
    let stage = STAGES[0];
    let lastHitBy = null;
    let boss = null; // { d, x, targetX, driver, tier, crateCd, swerveCd, rage }
    let lightning = 0;
    let crashSayCd = 0;
    const objs = []; // { kind, d, x, lane, v, user, tier, color, passed, minGap, hit, state, chaseT, tilt }
    const board = new Map();
    const rain = Array.from({ length: 120 }, () => ({ x: rand(0, W), y: rand(ARENA.y, ARENA.y + ARENA.h), v: rand(1400, 2000) }));
    const skyline = Array.from({ length: 26 }, (_, i) => ({ x: i * 46 - 20 + rand(-8, 8), w: rand(34, 70), h: rand(40, 160), lit: Math.random() }));

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier ?? r.tier;
      board.set(e.user, r);
      return r;
    };

    function add(o) {
      if (objs.length >= MAX_OBJS) {
        // Drop the farthest unnamed ambient car to make room; named things always get on the road.
        const i = objs.findIndex((x) => !x.user && x.kind === 'car' && x.d > COLIN_D + 20);
        if (i >= 0) objs.splice(i, 1);
        else if (!o.user) return null;
      }
      const lane = o.lane ?? 1;
      const obj = { v: 0, passed: false, minGap: 9, hit: false, tilt: 0, x: LANES[lane], ...o, lane };
      objs.push(obj);
      return obj;
    }

    /** A spot far ahead: a free lane if there is one, deeper back if the road there is full. */
    function slot(prefLane = null, depth = D_MAX) {
      for (let d = depth; d < depth + 200; d += 14) {
        const free = freeLanes(objs, d - 12, d + 12);
        if (free.length >= 2 || (free.length === 1 && prefLane === free[0])) {
          const lane = prefLane != null && free.includes(prefLane) ? prefLane : pick(free);
          return { lane, d };
        }
      }
      return { lane: prefLane ?? Math.floor(Math.random() * 3), d: depth + 200 };
    }

    function spawnCar(user = null, tier = null, kind = 'car') {
      const s = slot();
      const v = kind === 'truck' ? rand(16, 22) : rand(24, 34) + stage.id * 2;
      return add({ kind, d: s.d, lane: s.lane, v, user, tier, color: kind === 'truck' ? pick(['#d8d2c2', '#7a8aa0', '#c9a227']) : pick(CAR_COLORS) });
    }

    function spawnOil(user, tier) {
      const s = slot();
      return add({ kind: 'oil', d: s.d, lane: s.lane, v: 0, user, tier });
    }

    function spawnPolice(user, tier) {
      // Starts behind the camera and chases up to Colin's bumper.
      const existing = objs.filter((o) => o.kind === 'police' && o.state === 'chase').length;
      return add({ kind: 'police', d: -18 - existing * 10, lane: colin.lane, x: clamp(colin.x + (existing % 2 ? 0.5 : -0.5), -0.9, 0.9), v: CRUISE + 20, user, tier, state: 'chase', chaseT: POLICE_CHASE_S });
    }

    function spawnRoadblock(user, tier) {
      const gap = Math.floor(Math.random() * 3);
      const d = D_MAX - 20;
      // Clear the gap lane so there's always a way through.
      for (let i = objs.length - 1; i >= 0; i--) if (objs[i].lane === gap && Math.abs(objs[i].d - d) < 22 && objs[i].kind !== 'police') objs.splice(i, 1);
      for (let lane = 0; lane < 3; lane++) if (lane !== gap) add({ kind: 'barrier', d, lane, v: 0, user, tier });
    }

    function spawnHeart(user, tier) {
      const s = slot(null, 120);
      return add({ kind: 'heart', d: s.d, lane: s.lane, v: 0, user, tier });
    }

    function dropCrate(user = null, tier = null) {
      if (!boss) return;
      const lane = LANES.reduce((best, lx, i) => (Math.abs(lx - boss.x) < Math.abs(LANES[best] - boss.x) ? i : best), 0);
      add({ kind: 'crate', d: boss.d - 8, lane, x: boss.x, v: 0, user: user || boss.driver, tier: tier ?? boss.tier });
      ctx.sound?.('boom', { throttleMs: 400 });
    }

    function startBoss() {
      const top = topDrivers(board, 1)[0];
      boss = { d: D_MAX, x: 0, targetX: 0, driver: top?.user || 'CHAT', tier: top?.tier ?? null, crateCd: 3, swerveCd: 2, rage: 0 };
      ctx.fx.flash(COLORS.red, 0.5);
      ctx.fx.shake(1);
      ctx.sound?.('thunder');
      ctx.fx.popText(W / 2, ARENA.y + 330, `${boss.driver} IS DRIVING THE BIG RIG`, tierColor(boss.tier), 50, 2.5);
    }

    function crash(o) {
      if (inv > 0) return;
      if (shield) {
        shield = false;
        inv = 1;
        ctx.fx.burst(W / 2, screenY(COLIN_D) - 60, COLORS.cyan, 30, 500);
        ctx.fx.popText(W / 2, screenY(COLIN_D) - 160, 'SHIELD SAVED HIM', COLORS.cyan, 52);
        ctx.sound?.('zap');
        return;
      }
      lives -= 1;
      inv = INVULN_S;
      speed = CRUISE * 0.35;
      combo = 0;
      lastHitBy = o?.user || null;
      if (o?.user) rec(o).hits += 1;
      ctx.fx.burst(W / 2 + colin.x * ROAD_PX * persp(COLIN_D), screenY(COLIN_D) - 50, COLORS.red, 50, 700);
      ctx.fx.shake(1.1);
      ctx.fx.flash(COLORS.red, 0.5);
      ctx.sound?.('crash');
      ctx.fx.popText(W / 2, ARENA.y + 400, o?.user ? `WRECKED BY ${o.user}` : 'CRASH!', o?.user ? tierColor(o.tier) : COLORS.red, 60);
      if (lives === 1) ctx.say('Colin is down to his last car!', 3);
      else if (crashSayCd <= 0) {
        ctx.say(o?.user ? `${o.user.replace(/^@/, '')} just wrecked Colin. Beautiful.` : 'Crash! Colin, eyes on the road.', 2);
        crashSayCd = 8;
      }
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({ winner: 'chat', title: 'COLIN WRECKED', sub: `taken out by ${lastHitBy || 'traffic'} · ${stage.name} · ${Math.floor(score)} pts`, mvp });
      }
    }

    function honk(user) {
      // The nearest car ahead (not in Colin's lane) swerves into his lane.
      let best = null;
      for (const o of objs) {
        if ((o.kind !== 'car' && o.kind !== 'truck') || o.d < COLIN_D + 25 || o.d > 150 || o.lane === colin.lane) continue;
        if (!best || o.d < best.d) best = o;
      }
      ctx.sound?.('honk', { throttleMs: 300 });
      if (!best) return false;
      best.lane = colin.lane;
      best.swerveBy = user;
      best.user = best.user || user;
      ctx.fx.popText(W / 2, ARENA.y + 300, `📯 ${user} HONKED`, COLORS.gold, 40, 1);
      return true;
    }

    // ---------- the run ----------
    function updateColin(dt) {
      const k = ctx.keys;
      const steer = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
      nitroOn = k.has('ArrowUp') && nitro > 0.02 && spin <= 0;
      nitro = clamp(nitro + (nitroOn ? -0.32 : 0.07) * dt, 0, 1);
      const offroad = Math.abs(colin.x) > 1;
      let target = nitroOn ? NITRO_SPEED : k.has('ArrowDown') ? BRAKE_SPEED : CRUISE;
      if (offroad) target = Math.min(target, OFFROAD_SPEED);
      if (spin > 0) target = Math.min(target, CRUISE * 0.7);
      speed += (target - speed) * Math.min(1, dt * (target > speed ? 1.6 : 3));
      if (spin > 0) {
        spin -= dt;
        colin.vx = spinDir * 1.3;
      } else if (stage.slip) {
        colin.vx += (steer * STEER - colin.vx) * Math.min(1, dt * 2.6); // wet road: steering slides
      } else colin.vx = steer * STEER;
      // the curve pushes the car outward
      colin.x = clamp(colin.x + colin.vx * dt - curve * 0.35 * (speed / CRUISE) * dt, -1.25, 1.25);
      colin.lane = colin.x < -0.33 ? 0 : colin.x > 0.33 ? 2 : 1;
      dist += speed * dt;
      score += speed * dt * 0.2 * (1 + stage.id * 0.25);
    }

    function updateObjs(dt) {
      const me = { d: COLIN_D, x: colin.x };
      for (let i = objs.length - 1; i >= 0; i--) {
        const o = objs[i];
        if (o.kind === 'police') {
          if (o.state === 'chase') {
            // Tail him, then ram: lock onto his lane, flash, lunge. Switching lanes dodges it; nitro outruns it.
            o.chaseT -= dt;
            o.ramCd = (o.ramCd ?? RAM_EVERY_S) - dt;
            if (o.ramCd <= 0 && o.ramX == null) {
              o.ramX = LANES[colin.lane];
              o.ramWarn = RAM_WARN_S;
              ctx.sound?.('honk');
            }
            if (o.ramX != null) {
              o.ramWarn -= dt;
              o.x += clamp(o.ramX - o.x, -1, 1) * Math.min(1, dt * 6);
              if (o.ramWarn <= 0) o.lunge = true;
              if (o.lunge && o.d > COLIN_D + 3) { o.ramX = null; o.lunge = false; o.ramCd = RAM_EVERY_S - L * 0.15; }
            } else o.x += clamp(colin.x - o.x, -1, 1) * (0.9 + L * 0.08) * dt;
            const want = o.lunge ? COLIN_D + 6 : COLIN_D - 7;
            o.v = clamp(speed + (want - o.d) * (o.lunge ? 3 : 1.6), 0, o.lunge ? POLICE_MAX + 30 : POLICE_MAX + L * 2);
            if (o.chaseT <= 0) {
              o.state = 'leave';
              ctx.fx.popText(W / 2, ARENA.y + 300, 'THE COPS GAVE UP', COLORS.cyan, 44);
            }
          } else o.v = speed + 30;
          o.lane = o.x < -0.33 ? 0 : o.x > 0.33 ? 2 : 1;
        } else if (o.kind === 'car' || o.kind === 'truck') {
          // drift into the target lane (honks, random lane changes)
          if (o.d > COLIN_D + 30 && Math.random() < stage.laneChange * dt * (1 + L * 0.2)) {
            const next = clamp(o.lane + (Math.random() < 0.5 ? -1 : 1), 0, 2);
            if (freeLanes(objs.filter((x) => x !== o), o.d - 10, o.d + 10).includes(next)) o.lane = next;
          }
          const tx = LANES[o.lane];
          o.tilt = clamp((tx - o.x) * 0.4, -0.12, 0.12);
          o.x += clamp(tx - o.x, -1, 1) * Math.min(1, dt * (o.swerveBy ? 2.2 : 1.2));
        }
        o.d += (o.v - speed) * dt;
        // collisions
        if (!o.hit && overlaps(o, SIZE[o.kind], me, COLIN_SIZE)) {
          if (o.kind === 'heart') {
            shield = true;
            nitro = 1;
            ctx.fx.burst(W / 2, screenY(COLIN_D) - 60, COLORS.pink, 30, 500);
            ctx.fx.popText(W / 2, ARENA.y + 400, `❤️ ${o.user || 'chat'} gave Colin a shield`, tierColor(o.tier), 46);
            ctx.sound?.('chime');
            objs.splice(i, 1);
            continue;
          }
          if (o.kind === 'oil') {
            if (spin <= 0 && inv <= 0) {
              spin = SPIN_S;
              spinDir = colin.x > 0 ? -1 : 1;
              ctx.fx.popText(W / 2, ARENA.y + 400, `${o.user || 'OIL'}'s OIL SLICK!`, tierColor(o.tier), 50);
              ctx.sound?.('skid');
            }
            o.hit = true;
            continue;
          }
          if (inv <= 0) {
            o.hit = true;
            crash(o);
            if (ended) return;
            if (o.kind === 'police') o.state = 'leave';
          }
        }
        // CUT-UP: Colin passed a moving car close without touching it
        if ((o.kind === 'car' || o.kind === 'truck' || o.kind === 'police') && !o.passed) {
          if (Math.abs(o.d - COLIN_D) < 6) o.minGap = Math.min(o.minGap, Math.abs(o.x - colin.x) - (SIZE[o.kind].w + COLIN_SIZE.w) / 2);
          if (o.d < COLIN_D - SIZE[o.kind].len) {
            o.passed = true;
            if (!o.hit && o.minGap < NEAR_MISS - 0.3 && o.minGap >= -0.01) {
              combo = comboT > 0 ? combo + 1 : 1;
              comboT = COMBO_S;
              const pts = 50 * combo;
              score += pts;
              ctx.fx.popText(W / 2 + colin.x * 300, screenY(COLIN_D) - 170, combo > 1 ? `CUT-UP x${combo}! +${pts}` : `CUT-UP! +${pts}`, COLORS.gold, 44 + Math.min(combo, 6) * 4, 0.9);
              ctx.sound?.('tick');
            }
          }
        }
        const gone = o.d < -20 && !(o.kind === 'police' && o.state === 'chase');
        if (gone || o.d > D_MAX + 400) objs.splice(i, 1);
      }
    }

    function updateBoss(dt) {
      if (!boss) return;
      boss.rage = Math.max(0, boss.rage - dt);
      boss.d += (BOSS_D - boss.d) * Math.min(1, dt * 0.8);
      boss.swerveCd -= dt * (boss.rage > 0 ? 2 : 1);
      if (boss.swerveCd <= 0) {
        boss.targetX = LANES[colin.lane];
        boss.swerveCd = 2.6 - L * 0.15;
      }
      boss.x += clamp(boss.targetX - boss.x, -1, 1) * Math.min(1, dt * 1.4);
      boss.crateCd -= dt * (boss.rage > 0 ? 2 : 1);
      if (boss.crateCd <= 0 && boss.d < BOSS_D + 20) {
        dropCrate();
        boss.crateCd = 2.4 - L * 0.15;
      }
      if (overlaps({ d: boss.d, x: boss.x }, SIZE.rig, { d: COLIN_D, x: colin.x }, COLIN_SIZE)) crash({ user: boss.driver, tier: boss.tier });
    }

    function update(dt) {
      if (ended) return;
      t += dt;
      inv = Math.max(0, inv - dt);
      tapCd = Math.max(0, tapCd - dt);
      honkCd = Math.max(0, honkCd - dt);
      crashSayCd = Math.max(0, crashSayCd - dt);
      comboT = Math.max(0, comboT - dt);
      if (comboT <= 0) combo = 0;
      lightning = Math.max(0, lightning - dt);

      const next = stageAt(t);
      if (next !== stage) {
        stage = next;
        ctx.fx.flash(COLORS.gold, 0.4);
        ctx.fx.popText(W / 2, ARENA.y + 360, `STAGE ${stage.id}: ${stage.name}`, COLORS.gold, 64, 2.4);
        ctx.sound?.('whoosh');
        ctx.say(stage.say, 2);
        score += 500;
        if (lives < LIVES) {
          lives++;
          ctx.fx.popText(W / 2, ARENA.y + 440, '+1 LIFE', COLORS.cyan, 48, 1.6);
        }
        if (stage.boss) startBoss();
      }

      curveCd -= dt;
      if (curveCd <= 0) {
        curveTarget = Math.random() < 0.3 ? 0 : rand(-1, 1) * (0.6 + stage.id * 0.12);
        curveCd = rand(4, 8);
      }
      curve += (curveTarget - curve) * Math.min(1, dt * 0.5);

      updateColin(dt);
      // ambient traffic: the road is never empty, even on a quiet night
      spawnCd -= dt;
      if (spawnCd <= 0 && objs.length < AMBIENT_MAX) {
        spawnCar(null, null, Math.random() < 0.15 ? 'truck' : 'car');
        spawnCd = stage.gap / (1 + L * 0.15) * rand(0.7, 1.3);
      }
      // taps
      // Tap cars wait while the road is full (gift objects never wait).
      if (tapCd <= 0 && carsFromLikes(likeAcc) > 0 && objs.length < MAX_OBJS) {
        likeAcc -= LIKES_PER_CAR;
        tapCd = TAP_CAR_GAP_S;
        if (boss) dropCrate(lastLiker, null);
        else spawnCar(lastLiker, null);
      }
      updateObjs(dt);
      if (ended) return;
      updateBoss(dt);
      if (stage.rain) {
        for (const r of rain) {
          r.y += r.v * dt;
          r.x -= r.v * 0.15 * dt;
          if (r.y > ARENA.y + ARENA.h) { r.y = ARENA.y; r.x = rand(0, W + 200); }
        }
        if (Math.random() < dt * 0.12) {
          lightning = 0.25;
          ctx.sound?.('boom', { throttleMs: 3000 });
        }
      }
    }

    // ---------- drawing ----------
    const roadX = (d) => {
      const s = persp(d);
      const bend = curve * 520 * ((1 - s) ** 2 - (1 - persp(COLIN_D)) ** 2);
      return W / 2 + bend - colin.x * ROAD_PX * persp(COLIN_D) * 0.55;
    };
    const objX = (d, x) => roadX(d) + x * ROAD_PX * persp(d);

    function drawSky(g) {
      const [a, b, c] = stage.sky;
      const grd = g.createLinearGradient(0, ARENA.y, 0, HORIZON_Y);
      grd.addColorStop(0, a);
      grd.addColorStop(0.65, b);
      grd.addColorStop(1, c);
      g.fillStyle = grd;
      g.fillRect(0, ARENA.y, W, HORIZON_Y - ARENA.y + 2);
      const sunX = W / 2 - curve * 160;
      if (stage.id === 1 || stage.boss) {
        // striped retro sun
        g.save();
        g.beginPath();
        g.rect(0, ARENA.y, W, HORIZON_Y - ARENA.y);
        g.clip();
        const sg = g.createLinearGradient(0, HORIZON_Y - 200, 0, HORIZON_Y);
        sg.addColorStop(0, stage.boss ? '#ffcf3a' : '#ffe56b');
        sg.addColorStop(1, stage.boss ? '#ff2a1a' : '#ff2d95');
        g.fillStyle = sg;
        g.beginPath();
        g.arc(sunX, HORIZON_Y + 10, 170, Math.PI, 0);
        g.fill();
        g.fillStyle = c;
        for (let i = 0; i < 6; i++) g.fillRect(sunX - 180, HORIZON_Y - 20 - i * 26, 360, 4 + i * 1.2);
        g.restore();
      } else if (stage.id === 2) {
        g.fillStyle = 'rgba(255,255,255,0.8)';
        for (let i = 0; i < 40; i++) g.fillRect((i * 137 + 50) % W, ARENA.y + ((i * 71) % 200), 3, 3);
      }
      // skyline
      for (const b of skyline) {
        const x = (b.x - curve * 120 + W) % (W + 60) - 30;
        g.fillStyle = stage.id === 2 ? '#120a2e' : stage.id === 3 ? '#0e141d' : 'rgba(20,8,30,0.9)';
        g.fillRect(x, HORIZON_Y - b.h, b.w, b.h);
        if (stage.id === 2) {
          g.fillStyle = b.lit > 0.5 ? 'rgba(255,45,149,0.7)' : 'rgba(34,228,255,0.6)';
          g.fillRect(x, HORIZON_Y - b.h, b.w, 3);
          for (let wy = HORIZON_Y - b.h + 12; wy < HORIZON_Y - 8; wy += 16) for (let wx = x + 6; wx < x + b.w - 6; wx += 12) if ((wx * 7 + wy * 3) % 5 < 2) g.fillRect(wx, wy, 4, 6);
        }
      }
      if (lightning > 0) {
        g.fillStyle = `rgba(220,230,255,${lightning * 2})`;
        g.fillRect(0, ARENA.y, W, ARENA.h);
      }
    }

    function drawRoad(g) {
      const N = 90;
      const sMin = persp(D_MAX);
      let prev = null;
      for (let i = 0; i <= N; i++) {
        const s = sMin + ((1 - sMin) * i) / N;
        const d = CAM_D / s - CAM_D;
        const cur = { d, y: screenY(d), x: roadX(d), hw: ROAD_PX * persp(d) };
        if (prev) {
          const band = Math.floor((dist + d) / 8) % 2;
          // grass
          g.fillStyle = stage.grass[band];
          g.fillRect(0, prev.y, W, cur.y - prev.y + 1);
          const quad = (x1a, x1b, x2a, x2b, color) => {
            g.fillStyle = color;
            g.beginPath();
            g.moveTo(x1a, prev.y);
            g.lineTo(x1b, prev.y);
            g.lineTo(x2b, cur.y + 1);
            g.lineTo(x2a, cur.y + 1);
            g.fill();
          };
          // rumble strips
          quad(prev.x - prev.hw * 1.12, prev.x + prev.hw * 1.12, cur.x - cur.hw * 1.12, cur.x + cur.hw * 1.12, band ? '#ffffff' : stage.id === 2 ? '#ff2d95' : '#ff3b3b');
          // road
          quad(prev.x - prev.hw, prev.x + prev.hw, cur.x - cur.hw, cur.x + cur.hw, stage.road[band]);
          // lane dashes
          if (band) {
            for (const k of [-0.33, 0.33]) {
              const pw = prev.hw * 0.025;
              const cw = cur.hw * 0.025;
              quad(prev.x + prev.hw * k - pw, prev.x + prev.hw * k + pw, cur.x + cur.hw * k - cw, cur.x + cur.hw * k + cw, stage.id === 2 ? 'rgba(34,228,255,0.85)' : 'rgba(255,255,255,0.8)');
            }
          }
        }
        prev = cur;
      }
      // horizon glow line
      g.fillStyle = stage.id === 2 ? 'rgba(255,45,149,0.6)' : 'rgba(255,255,255,0.15)';
      g.fillRect(0, HORIZON_Y - 1, W, 3);
      // roadside lamp posts (speed lines)
      const SP = 30;
      for (let k = Math.ceil(dist / SP) * SP; k < dist + D_MAX; k += SP) {
        const d = k - dist;
        if (d < 1) continue;
        const s = persp(d);
        const y = screenY(d);
        const h = 520 * s;
        for (const side of [-1, 1]) {
          const x = roadX(d) + side * ROAD_PX * s * 1.3;
          g.fillStyle = stage.id === 2 ? '#2a1d5c' : '#1a1622';
          g.fillRect(x - 6 * s, y - h, 12 * s, h);
          g.fillStyle = stage.id === 2 ? COLORS.cyan : '#ffe9a8';
          g.fillRect(x - (side > 0 ? 60 : 0) * s, y - h, 60 * s, 10 * s);
        }
      }
    }

    function drawLabel(g, o, x, y, s) {
      if (!o.user || s < 0.09) return;
      text(g, o.user, x, y - 14, { size: clamp(70 * s, 18, 40), color: tierColor(o.tier), stroke: '#000', maxW: 360 });
    }

    function drawThings(g) {
      const list = objs.filter((o) => o.d > -10 && o.d < D_MAX + 5);
      if (boss) list.push({ kind: 'rig', d: boss.d, x: boss.x, user: boss.driver, tier: boss.tier, isBoss: true });
      list.push({ kind: 'colin', d: COLIN_D, x: colin.x });
      list.sort((a, b) => b.d - a.d);
      for (const o of list) {
        const s = persp(o.d);
        const y = screenY(o.d);
        const x = objX(o.d, o.x);
        if (o.kind === 'colin') {
          if (inv > 0 && Math.floor(t * 12) % 2) continue;
          const tilt = spin > 0 ? Math.sin(t * 30) * 0.5 : clamp(colin.vx * 0.05, -0.12, 0.12);
          const h = drawCar(g, x, y, s * 1.05, { kind: 'car', color: COLORS.gold, tilt, nitro: nitroOn }, t);
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.globalAlpha = 0.6 + 0.3 * Math.sin(t * 8);
            g.lineWidth = 6;
            g.beginPath();
            g.ellipse(x, y - h * 0.5, SIZE.car.w * ROAD_PX * s * 0.75, h * 0.9, 0, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
          text(g, 'COLIN', x, y + 26, { size: 30, color: COLORS.gold, stroke: '#000' });
          continue;
        }
        let h;
        if (o.kind === 'car' || o.kind === 'truck' || o.kind === 'police' || o.kind === 'rig') h = drawCar(g, x, y, s, o, t);
        else h = drawFlat(g, x, y, s, o, t);
        if (o.isBoss) {
          const w = SIZE.rig.w * ROAD_PX * s;
          text(g, 'DRIVEN BY', x, y - h * 0.72, { size: clamp(w * 0.09, 14, 30), color: '#fff', stroke: '#000' });
          text(g, o.user, x, y - h * 0.55, { size: clamp(w * 0.16, 18, 54), color: tierColor(o.tier) === '#e8ecf5' ? COLORS.gold : tierColor(o.tier), stroke: '#000', maxW: w * 0.95 });
        } else drawLabel(g, o, x, y - h, s);
      }
    }

    function drawRain(g) {
      if (!stage.rain) return;
      g.strokeStyle = 'rgba(180,200,255,0.35)';
      g.lineWidth = 2;
      g.beginPath();
      for (const r of rain) {
        g.moveTo(r.x, r.y);
        g.lineTo(r.x - 8, r.y + 34);
      }
      g.stroke();
    }

    function drawHud(g) {
      const top = ARENA.y + 40;
      for (let i = 0; i < LIVES; i++) {
        g.globalAlpha = i < lives ? 1 : 0.2;
        drawCar(g, 60 + i * 74, top + 26, 0.28, { kind: 'car', color: COLORS.gold }, t);
      }
      g.globalAlpha = 1;
      text(g, `STAGE ${stage.id}`, 260, top, { size: 30, color: COLORS.dim, align: 'left' });
      text(g, stage.name, 260, top + 36, { size: 34, color: stage.boss ? COLORS.red : '#fff', align: 'left', maxW: 380 });
      text(g, `${String(Math.floor(score)).padStart(6, '0')}`, W - 40, top, { size: 44, color: '#fff', align: 'right' });
      text(g, `${Math.round(speed * 2.2)} MPH`, W - 40, top + 46, { size: 32, color: nitroOn ? COLORS.cyan : COLORS.dim, align: 'right' });
      text(g, 'NITRO ▲', 40, top + 90, { size: 24, color: COLORS.cyan, align: 'left' });
      bar(g, 160, top + 80, 220, 20, nitro, COLORS.cyan);
      if (shield) text(g, '🛡 SHIELD', 400, top + 90, { size: 26, color: COLORS.cyan, align: 'left' });
      if (combo > 1) text(g, `COMBO x${combo}`, W / 2, top + 150, { size: 48, color: COLORS.gold, glow: COLORS.gold });
      // top drivers (gift leaderboard)
      const tops = topDrivers(board, 3);
      if (tops.length) {
        const bx = W - 340;
        const by = top + 92;
        g.fillStyle = 'rgba(10,8,24,0.7)';
        roundRect(g, bx, by, 310, 44 + tops.length * 40, 14);
        g.fill();
        text(g, '🏁 TOP DRIVERS', bx + 155, by + 24, { size: 24, color: COLORS.gold });
        tops.forEach((d, i) => {
          text(g, `${i + 1}. ${d.user}`, bx + 16, by + 62 + i * 40, { size: 26, color: tierColor(d.tier), align: 'left', maxW: 200 });
          text(g, `${d.diamonds}💎`, bx + 296, by + 62 + i * 40, { size: 24, color: '#fff', align: 'right' });
        });
      }
      // cops behind Colin
      const cops = objs.filter((o) => o.kind === 'police' && o.state === 'chase');
      if (cops.length) {
        const on = Math.floor(t * 6) % 2;
        g.fillStyle = on ? 'rgba(255,43,43,0.85)' : 'rgba(43,107,255,0.85)';
        g.fillRect(0, ARENA.y + ARENA.h - 64, W, 64);
        const left = Math.max(...cops.map((c) => c.chaseT));
        text(g, `🚨 ${cops[0].user || 'POLICE'}'S COPS ON HIS TAIL · ${Math.ceil(left)}s · SWERVE OR NITRO ▲`, W / 2, ARENA.y + ARENA.h - 32, { size: 32, color: '#fff', stroke: '#000', maxW: 1040 });
        // ram warning: a red stripe up the lane the cop is about to ram
        for (const c of cops) {
          if (c.ramX == null || c.lunge) continue;
          const y0 = screenY(COLIN_D + 14), y1 = ARENA.y + ARENA.h - 70;
          const hw = ROAD_PX * persp(COLIN_D) * 0.3;
          const cx = objX(COLIN_D, c.ramX);
          g.fillStyle = Math.floor(t * 12) % 2 ? 'rgba(255,40,40,0.45)' : 'rgba(255,40,40,0.2)';
          g.fillRect(cx - hw, y0, hw * 2, y1 - y0);
          text(g, '⚠ RAM', cx, y0 - 30, { size: 40, color: '#ff4d4d', stroke: '#000' });
        }
      }
    }

    return {
      onEvent(e) {
        if (ended) return;
        if (e.type === 'like') {
          likeAcc = Math.min(80, likeAcc + (e.count || 1));
          lastLiker = e.user || lastLiker;
          return;
        }
        if (e.type === 'chat') {
          if (isHonk(e.text) && honkCd <= 0) {
            honkCd = 1.2;
            if (boss) {
              boss.swerveCd = 0;
              ctx.sound?.('honk');
            } else honk(e.user);
          }
          return;
        }
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        const r = rec(e);
        r.diamonds += e.delta;
        const col = tierColor(e.tier);
        if (isHeartGift(e.gift)) {
          spawnHeart(e.user, e.tier);
          if (e.delta >= 30) spawnHeart(e.user, e.tier);
          ctx.fx.popText(W / 2, ARENA.y + 300, `❤️ ${e.user} sent Colin a shield`, col, 44);
          return;
        }
        const p = giftPlan(e.delta);
        for (let i = 0; i < p.oil; i++) spawnOil(e.user, e.tier);
        for (let i = 0; i < p.truck; i++) spawnCar(e.user, e.tier, 'truck');
        if (p.police) {
          spawnPolice(e.user, e.tier);
          ctx.sound?.('thunder', { throttleMs: 2500 });
          ctx.say(`${e.user.replace(/^@/, '')} called the cops on Colin!`, 2);
        }
        if (boss) {
          dropCrate(e.user, e.tier);
          boss.rage = 5;
        }
        ctx.fx.popText(W / 2, ARENA.y + 300, p.police ? `🚨 ${e.user} SENT THE COPS` : p.truck ? `🚚 ${e.user} sent a truck` : `🛢 ${e.user} spilled oil`, col, 46);
      },

      onBreak(e) {
        if (ended) return;
        const user = e?.user || null;
        if (user) rec(e);
        ctx.fx.shake(1);
        ctx.fx.flash(COLORS.red, 0.4);
        ctx.fx.popText(W / 2, ARENA.y + 360, `🚧 ${user || 'CHAT'} SET UP A ROADBLOCK`, COLORS.red, 52);
        ctx.say('Roadblock ahead! Find the gap, Colin!', 3);
        spawnRoadblock(user, e?.tier);
        spawnPolice(user, e?.tier);
        if (boss) boss.rage = 8;
      },

      update,

      draw(g) {
        g.save();
        drawSky(g);
        drawRoad(g);
        drawThings(g);
        drawRain(g);
        drawHud(g);
        g.restore();
      },

      timeUp() {
        ended = true;
        const top = topDrivers(board, 1)[0];
        return {
          winner: 'colin',
          title: boss ? 'COLIN ESCAPED THE RIG' : 'COLIN MADE IT OUT',
          sub: `${lives} ${lives === 1 ? 'car' : 'cars'} left · ${Math.floor(score)} pts`,
          mvp: top ? top.user : null,
        };
      },

      // for tests
      get state() {
        return { lives, speed, score, stage: stage.id, objs, boss, shield, spin, colin, nitro, combo };
      },
    };
  },
};
