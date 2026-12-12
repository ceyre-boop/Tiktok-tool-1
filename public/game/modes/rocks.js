// ROCK BLASTER: rotate-and-thrust space shooter. Colin's ship floats in the middle of the arena (inertia +
// drag, screen wraps). Every gift sends big chunky rocks labeled with the gifter's @name drifting in from an
// edge; shot rocks split into smaller ones (the name stays on the first child). 100+ also sends a named
// saucer that fires at Colin. Taps send small harmless-ish pebbles. Heart gifts float in a shield bubble.
// No randomness decides any prize: every gift has a sure, visible result.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const INVULN_S = 1.5;
export const COLIN_R = 34;
export const TURN_RATE = 3.8; // rad/s
export const THRUST = 560; // px/s^2
export const MAX_SPEED = 620;
export const DRAG = 0.55; // per second, exp falloff
export const BRAKE = 3.2;
export const SHOT_GAP_S = 0.2;
export const SHOT_SPEED = 960;
export const SHOT_LIFE_S = 0.85;
export const MAX_ROCKS = 60;
export const MAX_SHOTS = 24;
export const MAX_SAUCERS = 3;
export const MAX_BOLTS = 30;
export const SPAWN_MIN_DIST = 320;
export const LIKES_PER_PEBBLE = 8;
export const PEBBLE_MIN_GAP_S = 0.34;
export const POINTS = { 1: 40, 2: 20, 3: 10, 4: 5 }; // by rock level: smaller = harder to hit = more points
export const SAUCER_POINTS = 500;

const LEVEL_R = { 1: 24, 2: 42, 3: 68, 4: 120 };

/** Radius of a rock of this level; `scale` makes big gifts' rocks bigger. */
export const rockRadius = (level, scale = 1) => Math.round(LEVEL_R[clamp(level | 0, 1, 4)] * scale);

/** What one gift event sends. delta = diamonds this event adds. */
export function rockPlan(delta) {
  const d = Math.max(1, delta | 0);
  const count = d < 5 ? 1 : d < 30 ? 2 : d < 100 ? 3 : Math.min(6, 4 + Math.floor(d / 200));
  const scale = clamp(1 + Math.sqrt(d) * 0.03, 1, 1.45);
  return { count, level: 3, scale, saucer: d >= 100, saucerHp: clamp(3 + Math.floor(d / 50), 3, 10) };
}

/** A rock that gets shot splits into 2 of the next size down; smallest vanish. */
export const splitLevel = (level) => (level > 1 ? level - 1 : 0);

/** Tap pebbles that the like counter has earned (before the per-second throttle). */
export const pebblesFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_PEBBLE);

/** Circle overlap. */
export const circlesHit = (ax, ay, ar, bx, by, br) => (ax - bx) ** 2 + (ay - by) ** 2 <= (ar + br) ** 2;

/** Wrap a value into [min, max). */
export const wrap = (v, min, max) => {
  const s = max - min;
  return ((((v - min) % s) + s) % s) + min;
};

/** Pick a point on the arena edge at least `minDist` from (cx, cy). Always returns a point. */
export function edgeSpawn(cx, cy, minDist = SPAWN_MIN_DIST, rnd = Math.random) {
  let best = null;
  for (let i = 0; i < 12; i++) {
    const side = Math.floor(rnd() * 4);
    const u = rnd();
    const p =
      side === 0 ? { x: ARENA.x + u * ARENA.w, y: ARENA.y }
      : side === 1 ? { x: ARENA.x + u * ARENA.w, y: ARENA.y + ARENA.h }
      : side === 2 ? { x: ARENA.x, y: ARENA.y + u * ARENA.h }
      : { x: ARENA.x + ARENA.w, y: ARENA.y + u * ARENA.h };
    const dist = Math.hypot(p.x - cx, p.y - cy);
    if (dist >= minDist) return p;
    if (!best || dist > best.dist) best = { ...p, dist };
  }
  return { x: best.x, y: best.y };
}

/** Who hurt Colin most (hits), tie/none -> biggest gifter. board: Map(user -> {diamonds, hits}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.hits > best.r.hits || (r.hits === best.r.hits && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

const rand = (a, b) => a + Math.random() * (b - a);

// ---------- pixel sprites (original designs) ----------
const SPRITES = {
  ship: [
    '.....A.....',
    '....AAA....',
    '....ACA....',
    '...AACAA...',
    '...AAAAA...',
    '..BAAAAAB..',
    '.BBAAPAABB.',
    'BB.AAPAA.BB',
    'B..AA.AA..B',
  ],
  rockA: [
    '...NNNN....',
    '..NHHRRN...',
    '.NHRRRRRN..',
    'NRRRDRRRRN.',
    'NRRRRRRHRN.',
    'NRHRRRRRRN.',
    'NRRRRRDRRN.',
    '.NRRRRRRN..',
    '..NNDRRN...',
    '....NNN....',
  ],
  rockB: [
    '....NNN.....',
    '..NNHHRNN...',
    '.NHRRRRRRN..',
    'NRRRRDRRRRN.',
    'NRRHRRRRDRN.',
    'NRRRRRRRRRN.',
    '.NRRDRRHRN..',
    '.NRRRRRRRN..',
    '..NNRRRNN...',
    '....NNN.....',
  ],
  saucer: [
    '.....XXXXX.....',
    '...XXYYYYYXX...',
    '..XYYEYYYEYYX..',
    '.XXXXXXXXXXXXX.',
    'XXXZXXXZXXXZXXX',
    '.XXXXXXXXXXXXX.',
    '...X.......X...',
  ],
  bubble: [
    '..CCCCC..',
    '.CWWWCCC.',
    'CWWCCCCCC',
    'CWCCCCCCC',
    'CCCCCCCCC',
    'CCCCCCCWC',
    'CCCCCCWWC',
    '.CCCCCWC.',
    '..CCCCC..',
  ],
};

const cache = new Map();
/** Draw a sprite centered at (x, y), `w` pixels wide. Cached to an offscreen canvas in the browser. */
function sprite(g, name, pal, x, y, w) {
  const rows = SPRITES[name];
  const cols = rows[0].length;
  const px = w / cols;
  const h = rows.length * px;
  const key = name + JSON.stringify(pal);
  let img = cache.get(key);
  if (!img && typeof OffscreenCanvas !== 'undefined') {
    img = new OffscreenCanvas(cols, rows.length);
    paint(img.getContext('2d'), rows, pal, 0, 0, 1);
    if (cache.size > 300) cache.clear();
    cache.set(key, img);
  }
  if (img) {
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(img, x - w / 2, y - h / 2, w, h);
    g.imageSmoothingEnabled = smooth;
  } else paint(g, rows, pal, x - w / 2, y - h / 2, px);
}
function paint(c, rows, pal, ox, oy, px) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const col = pal[row[i]];
      if (!col) continue;
      c.fillStyle = col;
      c.fillRect(ox + i * px, oy + j * px, Math.ceil(px), Math.ceil(px));
    }
  });
}
/** Draw a sprite rotated by `ang` around (x, y). */
function spriteRot(g, name, pal, x, y, w, ang) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  sprite(g, name, pal, 0, 0, w);
  g.restore();
}
const SHIP_PAL = { A: '#e8e6ff', C: '#22e6ff', P: '#ff2d95', B: '#b0186a' };
const rockPal = (neon, flash) => (flash ? { N: '#fff', R: '#fff', H: '#fff', D: '#fff' } : { N: neon, R: '#4a3f66', H: '#7b6ca3', D: '#2c2442' });
const saucerPal = (col, flash) => (flash ? { X: '#fff', Y: '#fff', E: '#fff', Z: '#fff' } : { X: col, Y: '#3a2050', E: '#fff', Z: '#ffd84a' });

export default {
  id: 'rocks',
  title: 'ROCK BLASTER',
  hook: 'Send a 🌹 = a big rock with your name',
  howTo: ['◀ ▶ rotate · ▲ thrust · ▼ brake · SPACE fires', 'Gifts send named rocks (and saucers at 100+)', 'Taps = pebbles · ❤️ gift = shield bubble'],
  durationMs: 150_000,

  create(ctx) {
    const cx = ARENA.x + ARENA.w / 2;
    const cy = ARENA.y + ARENA.h / 2;
    const colin = { x: cx, y: cy, vx: 0, vy: 0, ang: 0 };
    let lives = LIVES;
    let inv = 0;
    let shield = false;
    let t = 0;
    let ended = false;
    let likeAcc = 0;
    let pebbleCd = 0;
    let ambientCd = 1;
    let shotCd = 0;
    let stun = 0;
    let thrusting = false;
    let score = 0;
    let lastHitBy = null;
    const rocks = []; // { x,y,vx,vy,r,level,scale,label,user,tier,pebble,rot,spin,flash,variant }
    const saucers = []; // { x,y,vx,hp,maxHp,label,user,tier,fireCd,flash,age }
    const bolts = []; // saucer shots { x,y,vx,vy,life,user,tier }
    const shots = []; // Colin's lasers { x,y,vx,vy,life }
    const pickups = []; // shield bubbles { x,y,vx,vy,user,tier }
    const booms = [];
    const board = new Map();
    const stars = Array.from({ length: 90 }, () => ({ x: rand(0, W), y: rand(ARENA.y, ARENA.y + ARENA.h), z: Math.random() }));

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };

    function addRock(h) {
      if (rocks.length >= MAX_ROCKS) {
        let i = rocks.findIndex((o) => o.pebble);
        if (i < 0) i = rocks.findIndex((o) => !o.label);
        if (i < 0) return false;
        rocks.splice(i, 1);
      }
      const scale = h.scale || 1;
      rocks.push({ vx: 0, vy: 0, level: 3, scale, label: null, user: null, tier: null, pebble: false, rot: rand(0, 6.28), spin: rand(-1.2, 1.2), flash: 0, variant: Math.random() < 0.5 ? 'rockA' : 'rockB', ...h, r: rockRadius(h.level ?? 3, scale) });
      return true;
    }

    // a rock that drifts in from an edge, away from Colin, aimed roughly through the middle
    function sendRock(level, scale, extra) {
      const p = edgeSpawn(colin.x, colin.y);
      const ang = Math.atan2(cy - p.y, cx - p.x) + rand(-0.7, 0.7);
      const sp = rand(70, 140) * (level === 1 ? 1.6 : 1);
      return addRock({ x: p.x, y: p.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, level, scale, ...extra });
    }

    function boom(x, y, col, size) {
      booms.push({ x, y, age: 0, col, size });
      if (booms.length > 30) booms.shift();
    }

    function lose(user, big) {
      if (ended) return;
      lives -= 1;
      inv = INVULN_S;
      colin.vx = 0;
      colin.vy = 0;
      if (user) {
        lastHitBy = user;
        const r = board.get(user);
        if (r) r.hits += 1;
      }
      boom(colin.x, colin.y, COLORS.red, big ? 180 : 120);
      ctx.fx.burst(colin.x, colin.y, COLORS.red, big ? 60 : 28, big ? 700 : 450);
      ctx.fx.shake(big ? 1.2 : 0.7);
      ctx.fx.flash(COLORS.red, big ? 0.6 : 0.35);
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({ winner: 'chat', title: 'COLIN GOT BLASTED', sub: `finished off by ${lastHitBy || mvp || 'space rocks'} · score ${score}`, mvp });
      }
    }

    function shatter(i) {
      const h = rocks[i];
      rocks.splice(i, 1);
      score += POINTS[h.level] || 0;
      const col = h.pebble ? '#b9b2c9' : tierColor(h.tier);
      boom(h.x, h.y, col, h.r * 2.4);
      ctx.fx.burst(h.x, h.y, col, h.level >= 3 ? 18 : 8, 340);
      ctx.fx.popText(h.x, h.y - 10, `+${POINTS[h.level] || 0}`, COLORS.gold, h.level >= 3 ? 40 : 30);
      const child = splitLevel(h.level);
      if (!child || h.pebble) return;
      for (let k = 0; k < 2; k++) {
        const a = Math.atan2(h.vy, h.vx) + (k ? 1 : -1) * rand(0.6, 1.2);
        const sp = rand(110, 190);
        addRock({ x: h.x, y: h.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, level: child, scale: h.scale, user: h.user, tier: h.tier, label: k === 0 ? h.label : null });
      }
    }

    function killSaucer(i) {
      const s = saucers[i];
      saucers.splice(i, 1);
      score += SAUCER_POINTS;
      boom(s.x, s.y, tierColor(s.tier), 240);
      ctx.fx.burst(s.x, s.y, tierColor(s.tier), 50, 700);
      ctx.fx.shake(0.6);
      ctx.fx.popText(s.x, s.y - 30, `+${SAUCER_POINTS}`, COLORS.gold, 56);
      ctx.fx.popText(W / 2, ARENA.y + 260, `${s.user}'s SAUCER DOWN!`, tierColor(s.tier), 48);
    }

    function addSaucer(user, tier, hp) {
      if (saucers.length >= MAX_SAUCERS) saucers.shift();
      const fromLeft = Math.random() < 0.5;
      saucers.push({ x: fromLeft ? -40 : W + 40, y: ARENA.y + rand(120, 340), vx: fromLeft ? 150 : -150, hp, maxHp: hp, label: user, user, tier, fireCd: 1.2, flash: 0, age: 0, ph: rand(0, 6.28) });
    }

    function hurtColin(user, big) {
      if (inv > 0) return;
      if (shield) {
        shield = false;
        inv = 0.8;
        ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 500);
        ctx.fx.popText(colin.x, colin.y - 90, 'SHIELD!', COLORS.cyan, 56);
      } else lose(user, big);
    }

    return {
      onEvent(e) {
        if (ended) return;
        if (e.type === 'like') {
          likeAcc = Math.min(80, likeAcc + (e.count || 1));
          return;
        }
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        const r = rec(e);
        r.diamonds += e.delta;
        const col = tierColor(e.tier);
        if (isHeartGift(e.gift)) {
          const n = e.delta >= 30 ? 2 : 1;
          for (let i = 0; i < n; i++) {
            const p = edgeSpawn(colin.x, colin.y, 260);
            const a = Math.atan2(cy - p.y, cx - p.x) + rand(-0.5, 0.5);
            pickups.push({ x: p.x, y: p.y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, user: e.user, tier: e.tier, age: 0 });
          }
          if (pickups.length > 6) pickups.splice(0, pickups.length - 6);
          ctx.fx.popText(W / 2, ARENA.y + 260, `❤️ ${e.user} sent a shield`, col, 44);
          return;
        }
        const p = rockPlan(e.delta);
        for (let i = 0; i < p.count; i++) sendRock(p.level, p.scale, { label: i < 2 ? e.user : null, user: e.user, tier: e.tier });
        if (p.saucer) {
          addSaucer(e.user, e.tier, p.saucerHp);
          ctx.fx.popText(W / 2, ARENA.y + 330, 'SAUCER INCOMING', COLORS.red, 54);
        }
        ctx.fx.popText(W / 2, ARENA.y + 260, `☄️ ${e.user} +${e.delta}💎`, col, 46);
      },

      onBreak(e) {
        // A giant boulder with the whale's name, plus a ring of rocks closing in from every side.
        if (ended) return;
        const user = e?.user || null;
        if (user) rec(e);
        ctx.fx.shake(1);
        ctx.fx.flash(COLORS.red, 0.4);
        ctx.fx.popText(W / 2, ARENA.y + 330, `☄️ ${user || 'WHALE'} SENT A BOULDER`, COLORS.red, 54);
        sendRock(4, 1, { label: user, user, tier: e?.tier });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + rand(0, 0.5);
          const x = clamp(cx + Math.cos(a) * 520, ARENA.x + 20, ARENA.x + ARENA.w - 20);
          const y = clamp(cy + Math.sin(a) * 520, ARENA.y + 20, ARENA.y + ARENA.h - 20);
          addRock({ x, y, vx: -Math.cos(a) * 110, vy: -Math.sin(a) * 110, level: 3, label: i % 3 === 0 ? user : null, user, tier: e?.tier });
        }
        if (user) addSaucer(user, e?.tier, 8);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        stun = Math.max(0, stun - dt);
        pebbleCd = Math.max(0, pebbleCd - dt);

        for (const s of stars) {
          s.y += (10 + s.z * 40) * dt;
          if (s.y > ARENA.y + ARENA.h) { s.y = ARENA.y; s.x = rand(0, W); }
        }

        // ship: rotate, thrust (inertia + drag), brake, wrap
        const k = ctx.keys;
        const turn = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
        colin.ang += turn * TURN_RATE * dt;
        thrusting = k.has('ArrowUp');
        if (thrusting) {
          const f = THRUST * (stun > 0 ? 0.4 : 1);
          colin.vx += Math.sin(colin.ang) * f * dt;
          colin.vy += -Math.cos(colin.ang) * f * dt;
        }
        const damp = Math.exp(-(k.has('ArrowDown') ? BRAKE : DRAG) * dt);
        colin.vx *= damp;
        colin.vy *= damp;
        const sp = Math.hypot(colin.vx, colin.vy);
        if (sp > MAX_SPEED) { colin.vx *= MAX_SPEED / sp; colin.vy *= MAX_SPEED / sp; }
        colin.x = wrap(colin.x + colin.vx * dt, ARENA.x, ARENA.x + ARENA.w);
        colin.y = wrap(colin.y + colin.vy * dt, ARENA.y, ARENA.y + ARENA.h);

        // fire
        shotCd -= dt;
        if ((ctx.pressed('Space') || k.has('Space')) && shotCd <= 0 && shots.length < MAX_SHOTS) {
          shotCd = SHOT_GAP_S;
          const nx = Math.sin(colin.ang), ny = -Math.cos(colin.ang);
          shots.push({ x: colin.x + nx * 50, y: colin.y + ny * 50, vx: nx * SHOT_SPEED + colin.vx * 0.3, vy: ny * SHOT_SPEED + colin.vy * 0.3, life: SHOT_LIFE_S });
        }
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.life -= dt;
          s.x = wrap(s.x + s.vx * dt, ARENA.x, ARENA.x + ARENA.w);
          s.y = wrap(s.y + s.vy * dt, ARENA.y, ARENA.y + ARENA.h);
          let hit = s.life <= 0;
          for (let j = rocks.length - 1; j >= 0 && !hit; j--) {
            if (!circlesHit(s.x, s.y, 8, rocks[j].x, rocks[j].y, rocks[j].r * 0.9)) continue;
            hit = true;
            shatter(j);
          }
          for (let j = saucers.length - 1; j >= 0 && !hit; j--) {
            const sc = saucers[j];
            if (!circlesHit(s.x, s.y, 8, sc.x, sc.y, 56)) continue;
            hit = true;
            sc.hp -= 1;
            sc.flash = 0.08;
            if (sc.hp <= 0) killSaucer(j);
          }
          if (hit) shots.splice(i, 1);
        }

        // tap pebbles (throttled) + ambient pebbles so a quiet stream is never dead
        if (pebbleCd <= 0 && pebblesFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_PEBBLE;
          pebbleCd = PEBBLE_MIN_GAP_S;
          sendRock(1, 1, { pebble: true });
        }
        ambientCd -= dt;
        if (ambientCd <= 0) {
          ambientCd = rand(1.4, 2.4);
          if (rocks.length < 8) sendRock(Math.random() < 0.4 ? 2 : 1, 1, { pebble: true });
        }

        // rocks drift, spin, wrap, collide
        for (let i = rocks.length - 1; i >= 0; i--) {
          const h = rocks[i];
          h.flash = Math.max(0, h.flash - dt);
          h.rot += h.spin * dt;
          h.x = wrap(h.x + h.vx * dt, ARENA.x, ARENA.x + ARENA.w);
          h.y = wrap(h.y + h.vy * dt, ARENA.y, ARENA.y + ARENA.h);
          if (!circlesHit(h.x, h.y, h.r * 0.8, colin.x, colin.y, COLIN_R) || inv > 0) continue;
          if (h.pebble) {
            // tap pebbles only bonk: slow thrust for a moment, no life lost
            rocks.splice(i, 1);
            stun = 0.7;
            inv = 0.3;
            ctx.fx.burst(colin.x, colin.y - 30, COLORS.white, 10, 260);
            ctx.fx.popText(colin.x, colin.y - 90, 'BONK!', COLORS.white, 44);
            continue;
          }
          shatter(i);
          hurtColin(h.user, h.level >= 3);
          if (ended) return;
        }

        // saucers drift across, bob, and shoot at Colin
        for (let i = saucers.length - 1; i >= 0; i--) {
          const s = saucers[i];
          s.age += dt;
          s.flash = Math.max(0, s.flash - dt);
          s.x += s.vx * dt;
          if (s.x > W + 60) s.x = -60;
          if (s.x < -60) s.x = W + 60;
          s.y = clamp(s.y + Math.sin(s.age * 1.8 + s.ph) * 40 * dt, ARENA.y + 100, ARENA.y + ARENA.h - 100);
          s.fireCd -= dt;
          if (s.fireCd <= 0 && bolts.length < MAX_BOLTS) {
            s.fireCd = 1.8;
            const a = Math.atan2(colin.y - s.y, colin.x - s.x);
            bolts.push({ x: s.x, y: s.y, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, life: 3, user: s.user, tier: s.tier });
          }
          if (inv <= 0 && circlesHit(s.x, s.y, 50, colin.x, colin.y, COLIN_R)) {
            hurtColin(s.user, true);
            if (ended) return;
          }
        }
        for (let i = bolts.length - 1; i >= 0; i--) {
          const b = bolts[i];
          b.life -= dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < ARENA.y - 20 || b.y > ARENA.y + ARENA.h + 20) { bolts.splice(i, 1); continue; }
          if (circlesHit(b.x, b.y, 10, colin.x, colin.y, COLIN_R)) {
            bolts.splice(i, 1);
            hurtColin(b.user, false);
            if (ended) return;
          }
        }

        // shield bubbles drift; touch one to grab it
        for (let i = pickups.length - 1; i >= 0; i--) {
          const p = pickups[i];
          p.age += dt;
          p.x = wrap(p.x + p.vx * dt, ARENA.x, ARENA.x + ARENA.w);
          p.y = wrap(p.y + p.vy * dt, ARENA.y, ARENA.y + ARENA.h);
          if (circlesHit(p.x, p.y, 40, colin.x, colin.y, COLIN_R)) {
            pickups.splice(i, 1);
            shield = true;
            ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 450);
            ctx.fx.popText(colin.x, colin.y - 110, `${p.user} saved Colin!`, tierColor(p.tier), 54);
          } else if (p.age > 25) pickups.splice(i, 1);
        }

        for (let i = booms.length - 1; i >= 0; i--) {
          booms[i].age += dt;
          if (booms[i].age > 0.45) booms.splice(i, 1);
        }
      },

      draw(g) {
        g.save();
        g.beginPath();
        g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        g.clip();

        g.fillStyle = '#05030c';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        for (const s of stars) {
          g.fillStyle = s.z > 0.85 ? '#ffd84a' : s.z > 0.65 ? '#22e6ff' : `rgba(220,220,255,${0.25 + s.z * 0.5})`;
          g.fillRect(Math.round(s.x), Math.round(s.y), s.z > 0.5 ? 4 : 3, s.z > 0.5 ? 4 : 3);
        }

        // rocks
        for (const h of rocks) {
          const neon = h.pebble ? '#8d86a3' : tierColor(h.tier) || COLORS.pink;
          spriteRot(g, h.variant, rockPal(neon, h.flash > 0), h.x, h.y, h.r * 2.3, h.rot);
          if (h.label) text(g, h.label, clamp(h.x, 170, W - 170), h.y - h.r - 22, { size: h.level >= 3 ? 36 : 28, color: tierColor(h.tier), stroke: '#000', maxW: 340 });
        }

        // saucers
        for (const s of saucers) {
          sprite(g, 'saucer', saucerPal(tierColor(s.tier) || COLORS.pink, s.flash > 0), s.x, s.y, 130);
          bar(g, s.x - 60, s.y + 46, 120, 12, s.hp / s.maxHp, COLORS.red);
          text(g, s.label, clamp(s.x, 170, W - 170), s.y - 56, { size: 34, color: tierColor(s.tier), stroke: '#000', maxW: 340 });
        }
        for (const b of bolts) {
          g.fillStyle = Math.floor(t * 20) % 2 ? '#ff4d4d' : '#ffd84a';
          g.fillRect(b.x - 9, b.y - 9, 18, 18);
          g.fillStyle = '#fff';
          g.fillRect(b.x - 4, b.y - 4, 8, 8);
        }

        // shield bubbles with the gifter's name
        for (const p of pickups) {
          const s = 1 + 0.1 * Math.sin(t * 7);
          sprite(g, 'bubble', { C: 'rgba(34,230,255,0.75)', W: '#fff' }, p.x, p.y, 84 * s);
          text(g, p.user, clamp(p.x, 170, W - 170), p.y - 62, { size: 32, color: tierColor(p.tier), stroke: '#000', maxW: 340 });
        }

        // lasers
        g.fillStyle = '#7dfcff';
        for (const s of shots) g.fillRect(s.x - 5, s.y - 5, 10, 10);

        for (const b of booms) {
          const k = b.age / 0.45;
          const r = b.size * 0.5 * k;
          const sz = Math.max(4, b.size * 0.09 * (1 - k));
          g.fillStyle = k < 0.3 ? '#fff' : b.col;
          for (let a = 0; a < 8; a++) {
            const ang = (a / 8) * Math.PI * 2;
            g.fillRect(b.x + Math.cos(ang) * r - sz / 2, b.y + Math.sin(ang) * r - sz / 2, sz, sz);
          }
        }

        // Colin's ship (blinks while invulnerable)
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          if (thrusting) {
            g.save();
            g.translate(colin.x, colin.y);
            g.rotate(colin.ang);
            const flame = 22 + Math.sin(t * 40) * 9;
            g.fillStyle = '#ffd84a';
            g.fillRect(-10, 34, 20, flame);
            g.fillStyle = '#ff6a1a';
            g.fillRect(-6, 34, 12, flame * 0.6);
            g.restore();
          }
          spriteRot(g, 'ship', SHIP_PAL, colin.x, colin.y, 100, colin.ang);
          drawColin(g, colin.x, colin.y, 46, inv > 0.8 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 6;
            g.setLineDash([12, 10]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(colin.x, colin.y, 78, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }

        // arcade HUD
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          sprite(g, 'ship', SHIP_PAL, 56 + i * 64, ARENA.y + 46, 46);
        }
        g.globalAlpha = 1;
        text(g, `SCORE ${String(score).padStart(6, '0')}`, W - 40, ARENA.y + 46, { size: 40, align: 'right', color: '#fff' });
        if (shield) text(g, 'SHIELD', 260, ARENA.y + 46, { size: 34, color: COLORS.cyan, glow: COLORS.cyan, align: 'left' });
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED THE FIELD',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · score ${score}`,
          mvp: top ? top.user : null,
        };
      },
    };
  },
};
