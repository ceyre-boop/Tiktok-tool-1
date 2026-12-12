// DIG DEEP: an underground dig-and-pump game. Colin (in a miner helmet) tunnels through layered neon
// soil and blasts critters with an air blaster: hold it on one and it swells, 4 pumps and it pops.
// Every gift sends a critter with the gifter's @name that hunts him through the tunnels (100+ sends a
// named burrower that digs straight at him). Taps drop pebbles down open shafts. Heart gifts drop a gem
// that gives a shield. Loose boulders crush whatever is below them. No randomness decides any gift.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const COLS = 18;
export const ROWS = 16;
export const T = 60; // tile size in px (18 * 60 = 1080)
export const GY0 = ARENA.y + 60; // top of the dirt; above it is the surface strip
export const MAX_CRITTERS = 10;
export const MAX_PEBBLES = 8;
export const POP_GOAL = 15;
export const INVULN_S = 1.6;
export const LIKES_PER_PEBBLE = 8;
export const PEBBLE_MIN_GAP_S = 0.34;
export const BEAM_TILES = 3;
export const PUMP_RATE = 2.6; // pumps per second while the beam is on a critter
export const DEFLATE_RATE = 0.55; // pumps lost per second when released
export const WOBBLE_S = 0.6;
export const GHOST_AFTER_S = 3;
export const POINTS = { pop: 100, crush: 250, gem: 50, pickup: 500 };

/** What one gift event sends. need = pumps to pop each critter. */
export function critterPlan(delta) {
  const d = Math.max(1, delta | 0);
  if (d >= 100) return { count: clamp(2 + Math.floor(d / 200), 2, 4), need: 6, burrower: clamp(10 + Math.floor(d / 60), 10, 20) };
  if (d >= 30) return { count: 3, need: 6, burrower: 0 };
  if (d >= 5) return { count: 2, need: 5, burrower: 0 };
  return { count: 1, need: 4, burrower: 0 };
}

/** Tap pebbles the like counter has earned (before the per-second throttle). */
export const pebblesFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_PEBBLE);

/** Points for popping a critter that needed `need` pumps. */
export const popPoints = (need) => Math.round((POINTS.pop * need) / 4);

/** Circle overlap. */
export const circlesHit = (ax, ay, ar, bx, by, br) => (ax - bx) ** 2 + (ay - by) ** 2 <= (ar + br) ** 2;

export const tileCenter = (c, r) => ({ x: c * T + T / 2, y: GY0 + r * T + T / 2 });
export const tileOf = (x, y) => ({ c: Math.floor(x / T), r: Math.floor((y - GY0) / T) });

/** Who hurt Colin most (hits), tie/none -> biggest gifter. board: Map(user -> {diamonds, hits}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.hits > best.r.hits || (r.hits === best.r.hits && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

/**
 * Beam reach: how many open tiles (max BEAM_TILES) lie in front of tile (c,r) going (dx,dy).
 * isOpen(c,r) says whether a tile is a tunnel.
 */
export function beamTiles(isOpen, c, r, dx, dy) {
  let k = 0;
  for (let i = 1; i <= BEAM_TILES; i++) {
    if (!isOpen(c + dx * i, r + dy * i)) break;
    k = i;
  }
  return k;
}

/** Breadth-first distance (in tunnel tiles) from (sc,sr) over open tiles. -1 = not connected. */
export function distField(isOpen, sc, sr) {
  const dist = new Int16Array(COLS * ROWS).fill(-1);
  if (sc < 0 || sr < 0 || sc >= COLS || sr >= ROWS) return dist;
  const q = [sc + sr * COLS];
  dist[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    const c = i % COLS;
    const r = (i - c) / COLS;
    for (const [dx, dy] of DIRS) {
      const nc = c + dx;
      const nr = r + dy;
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
      const ni = nc + nr * COLS;
      if (dist[ni] >= 0 || !isOpen(nc, nr)) continue;
      dist[ni] = dist[i] + 1;
      q.push(ni);
    }
  }
  return dist;
}
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Pre-dug pockets: critters appear here. { c, r, w, h } in tiles.
export const POCKETS = [
  { c: 2, r: 4, w: 3, h: 1 },
  { c: 13, r: 5, w: 3, h: 2 },
  { c: 7, r: 9, w: 3, h: 1 },
  { c: 1, r: 12, w: 3, h: 2 },
  { c: 14, r: 12, w: 3, h: 1 },
  { c: 8, r: 14, w: 2, h: 1 },
];
export const START = { c: 9, r: 2 }; // Colin's start tile; shaft above him is open to the surface

const rand = (a, b) => a + Math.random() * (b - a);

// ---------- pixel sprites (original designs) ----------
const SPRITES = {
  mole: [
    '...AAAAA...',
    '..AAAAAAA..',
    '.AAWKAWKAA.',
    '.AAAAAAAAA.',
    '.AAAANAAAA.',
    '..AAAAAAA..',
    '.CAAAAAAAC.',
    'CC.DD.DD.CC',
    'C.........C',
  ],
  slime: [
    '...GGGGG...',
    '..GGGGGGG..',
    '.GGWKGWKGG.',
    '.GGGGGGGGG.',
    'GGGGGHGGGGG',
    'GGGGGGGGGGG',
    '.GG.GGG.GG.',
  ],
  boulder: [
    '...BBBBB...',
    '..BHHBBBB..',
    '.BHHBBBBBB.',
    'BBHBBBBDBBB',
    'BBBBBBBDDBB',
    'BBBBDBBBBBB',
    '.BBBBBBBDB.',
    '..DBBBBDD..',
  ],
  gem: [
    '..AAA..',
    '.AWAAA.',
    'AAWAAAA',
    '.AAAAA.',
    '..AAA..',
    '...A...',
  ],
};
export const SPRITE_NAMES = Object.keys(SPRITES);
export const spriteRowsOk = () => Object.values(SPRITES).every((rows) => rows.every((row) => row.length === rows[0].length));

const cache = new Map();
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
const critterPal = (col, flash) => (flash ? { A: '#fff', G: '#fff', W: '#fff', K: '#fff', N: '#fff', C: '#fff', D: '#fff', H: '#fff' } : { A: col, G: col, W: '#fff', K: '#1a0d00', N: '#ff6fa8', C: '#ffe0b0', D: '#1a0d00', H: '#ffffff88' });
const BOULDER_PAL = { B: '#8d86a8', H: '#c9c3de', D: '#4f4968' };
const GEM_COLS = ['#22e4ff', '#ff2d95', '#ffd84a', '#b57bff'];

// layered neon soil: [base, accent] per band of 3 rows
const STRATA = [
  ['#4a2a52', '#ff2d95'],
  ['#35306b', '#8b5cff'],
  ['#1f4c63', '#22e4ff'],
  ['#17594a', '#3dffb0'],
  ['#5c2447', '#ffd84a'],
  ['#3d2a5c', '#ff9f1a'],
];
const strata = (r) => STRATA[Math.min(STRATA.length - 1, Math.floor(r / 3))];
const hash = (c, r) => (Math.imul(c + 1, 73856093) ^ Math.imul(r + 7, 19349663)) >>> 0;

/** Miner helmet drawn over Colin's head. (x,y) = Colin's centre, size = body diameter. */
function drawHelmet(g, x, y, size, lampOn = true, t = 0) {
  const r = size / 2;
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, -r * 0.42, r * 0.95, Math.PI, Math.PI * 2);
  g.closePath();
  g.fillStyle = '#ffd21f';
  g.fill();
  g.lineWidth = r * 0.08;
  g.strokeStyle = '#6b4300';
  g.stroke();
  g.fillStyle = '#e0a800';
  g.fillRect(-r * 1.08, -r * 0.46, r * 2.16, r * 0.13); // brim
  g.fillStyle = '#6b4300';
  g.fillRect(-r * 0.06, -r * 1.36, r * 0.12, r * 0.4); // centre ridge
  g.beginPath();
  g.arc(0, -r * 0.82, r * 0.22, 0, Math.PI * 2); // lamp
  g.fillStyle = lampOn && Math.floor(t * 6) % 9 !== 0 ? '#fffbe0' : '#b8b080';
  g.shadowColor = '#fff6a0';
  g.shadowBlur = lampOn ? r * 0.6 : 0;
  g.fill();
  g.restore();
}

export default {
  id: 'digdeep',
  title: 'DIG DEEP',
  hook: 'Send a gift = a critter with YOUR name hunts Colin',
  howTo: ['Arrows / WASD dig · hold SPACE to pump critters', 'Gifts send critters with YOUR name; 100+ = burrower', 'Taps = pebbles · ❤️ gift = shield gem'],
  durationMs: 150_000,

  create(ctx) {
    let lives = LIVES;
    let inv = 0;
    let shield = false;
    let t = 0;
    let ended = false;
    let score = 0;
    let pops = 0;
    let likeAcc = 0;
    let pebbleCd = 0;
    let pebbleSeq = 0;
    let stun = 0;
    let ambientCd = 4;
    let beamCd = 0;
    let lastHitBy = null;
    let nextId = 1;
    let fieldAge = 99;
    let fieldDirty = true;
    let dist = new Int16Array(COLS * ROWS).fill(-1);
    const board = new Map();
    const critters = [];
    const pebbles = [];
    const pickups = []; // heart gems { c, r, user, tier }
    const boulders = []; // { c, r, y, vy, state: rest|wobble|fall|crumble, t, fell, hitColin }
    const dust = []; // little drawn puffs { x, y, age }
    let beam = null;

    // ---------- level ----------
    const dirt = Array.from({ length: ROWS }, () => new Array(COLS).fill(true));
    const gemAt = Array.from({ length: ROWS }, () => new Array(COLS).fill(0)); // 0 none, else color index + 1
    const pocketTiles = [];
    for (const p of POCKETS) {
      for (let j = 0; j < p.h; j++) {
        for (let i = 0; i < p.w; i++) {
          dirt[p.r + j][p.c + i] = false;
          pocketTiles.push({ c: p.c + i, r: p.r + j });
        }
      }
    }
    for (let r = 0; r <= START.r; r++) dirt[r][START.c] = false; // starting shaft up to the surface
    const reserved = (c, r) => pocketTiles.some((p) => Math.abs(p.c - c) <= 1 && Math.abs(p.r - r) <= 1) || (Math.abs(c - START.c) <= 1 && r <= START.r + 2);
    for (let tries = 0; tries < 400 && boulders.length < 9; tries++) {
      const c = Math.floor(rand(0, COLS));
      const r = 1 + Math.floor(rand(0, 13));
      if (!dirt[r][c] || !dirt[r + 1][c] || reserved(c, r) || reserved(c, r + 1)) continue;
      if (boulders.some((b) => Math.abs(b.c - c) <= 1 && Math.abs(b.r - r) <= 1)) continue;
      boulders.push({ c, r, y: tileCenter(c, r).y, vy: 0, state: 'rest', t: 0, fell: 0, hitColin: false });
    }
    for (let tries = 0, placed = 0; tries < 300 && placed < 22; tries++) {
      const c = Math.floor(rand(0, COLS));
      const r = 1 + Math.floor(rand(0, ROWS - 1));
      if (dirt[r][c] && !gemAt[r][c] && !boulders.some((b) => b.c === c && b.r === r)) {
        gemAt[r][c] = 1 + Math.floor(rand(0, GEM_COLS.length));
        placed++;
      }
    }

    const colin = { c: START.c, r: START.r, ...tileCenter(START.c, START.r), goal: null, dx: 0, dy: 1 };

    const boulderAt = (c, r) => boulders.find((b) => b.c === c && b.r === r && b.state !== 'crumble') || null;
    const isOpen = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS && !dirt[r][c] && !boulderAt(c, r);

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };

    function dustPuff(x, y) {
      dust.push({ x, y, age: 0 });
      if (dust.length > 24) dust.shift();
    }

    function digTile(c, r) {
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS || !dirt[r][c]) return;
      dirt[r][c] = false;
      fieldDirty = true;
      const p = tileCenter(c, r);
      dustPuff(p.x, p.y);
      ctx.fx.burst(p.x, p.y, strata(r)[1], 4, 160);
      if (gemAt[r][c]) {
        gemAt[r][c] = 0;
        score += POINTS.gem;
        ctx.fx.popText(p.x, p.y - 30, `+${POINTS.gem}`, COLORS.gold, 30);
      }
      const b = boulders.find((o) => o.c === c && o.r === r - 1 && o.state === 'rest');
      if (b) {
        b.state = 'wobble';
        b.t = 0;
        dirt[b.r][b.c] = false; // the boulder tile itself is now a hollow it sits in
      }
    }

    function hurt(user, big) {
      if (ended || inv > 0) return;
      if (shield) {
        shield = false;
        inv = 1.2;
        ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 500);
        ctx.fx.popText(colin.x, colin.y - 90, 'SHIELD!', COLORS.cyan, 56);
        return;
      }
      lives -= 1;
      inv = INVULN_S;
      if (user) {
        lastHitBy = user;
        const r = board.get(user);
        if (r) r.hits += 1;
      }
      ctx.fx.burst(colin.x, colin.y, COLORS.red, big ? 60 : 28, big ? 700 : 450);
      ctx.fx.shake(big ? 1.2 : 0.7);
      ctx.fx.flash(COLORS.red, big ? 0.6 : 0.35);
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({ winner: 'chat', title: 'COLIN GOT BURIED', sub: `finished off by ${lastHitBy || mvp || 'the cave'} · ${pops} popped · score ${score}`, mvp });
      }
    }

    function removeCritter(c) {
      const i = critters.indexOf(c);
      if (i >= 0) critters.splice(i, 1);
    }

    function popCritter(c, how) {
      if (ended) return;
      removeCritter(c);
      pops += 1;
      const pts = how === 'crush' ? POINTS.crush : popPoints(c.need);
      score += pts;
      const col = c.user ? tierColor(c.tier) : '#b9b2c9';
      ctx.fx.burst(c.x, c.y, col, c.big ? 50 : 18, c.big ? 700 : 400);
      ctx.fx.popText(c.x, c.y - 30, how === 'crush' ? `SQUASHED +${pts}` : `POP! +${pts}`, COLORS.gold, c.big ? 54 : 38);
      if (c.big) {
        ctx.fx.shake(0.7);
        ctx.fx.popText(W / 2, ARENA.y + 300, `${c.user}'s BURROWER POPPED!`, tierColor(c.tier), 46);
      }
      if (pops >= POP_GOAL && !ended) {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        ctx.end({ winner: 'colin', title: 'COLIN DUG DEEP', sub: `${pops} critters popped · ${lives} ${lives === 1 ? 'life' : 'lives'} left · score ${score}`, mvp: top ? top.user : null });
      }
    }

    function pickSpawnTile() {
      let best = null;
      const ct = tileOfColin();
      for (const p of pocketTiles) {
        if (!isOpen(p.c, p.r)) continue;
        const d = Math.abs(p.c - ct.c) + Math.abs(p.r - ct.r);
        const crowd = critters.filter((k) => Math.abs(k.c - p.c) + Math.abs(k.r - p.r) <= 2).length;
        const score2 = (d < 5 ? d - 20 : d) - crowd * 5;
        if (!best || score2 > best.s) best = { ...p, s: score2 };
      }
      return best || { c: 2, r: 4 };
    }
    const tileOfColin = () => tileOf(colin.x, colin.y);

    function spawn(o) {
      if (critters.length >= MAX_CRITTERS) {
        let i = critters.findIndex((k) => !k.user);
        if (i < 0) i = critters.findIndex((k) => !k.big);
        if (i < 0) i = 0;
        critters.splice(i, 1);
      }
      const tile = o.tile || pickSpawnTile();
      const p = tileCenter(tile.c, tile.r);
      const kind = o.kind || (nextId % 2 ? 'mole' : 'slime');
      const k = {
        id: nextId++, x: p.x + rand(-6, 6), y: p.y, c: tile.c, r: tile.r, goal: null, user: o.user || null, tier: o.tier || null,
        need: o.need || 4, inf: 0, kind, big: !!o.big, stun: 0.6, stuck: 0, ghost: false, beamed: false, age: 0, ph: rand(0, 6.28),
        flash: 0, face: 1,
      };
      critters.push(k);
      ctx.fx.burst(p.x, p.y, o.user ? tierColor(o.tier) : '#b9b2c9', 10, 260);
      return k;
    }

    function ambient() {
      spawn({ need: 4 });
    }

    function pebble(c) {
      if (pebbles.length >= MAX_PEBBLES) pebbles.shift();
      pebbles.push({ c, y: GY0 - 8, vy: 0 });
    }

    function colinOnOpenShaft() {
      const ct = tileOfColin();
      for (let r = 0; r <= ct.r; r++) if (!isOpen(ct.c, r) && !(r === ct.r)) return false;
      return ct.c >= 0 && ct.c < COLS;
    }

    function pebbleColumn() {
      const n = pebbleSeq++;
      const shafts = [];
      for (let c = 0; c < COLS; c++) if (isOpen(c, 0)) shafts.push(c);
      if (n % 2 === 0 && colinOnOpenShaft()) return tileOfColin().c;
      if (shafts.length) return shafts[n % shafts.length];
      return tileOfColin().c;
    }

    function startBoulderDrop(b) {
      if (b.state !== 'rest') return;
      b.state = 'wobble';
      b.t = 0;
      dirt[b.r][b.c] = false;
    }

    ambient();
    ambient(); // 2 ambient critters at the start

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
          const ct = tileOfColin();
          let spot = null;
          const cand = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
          for (const [dx, dy] of cand) {
            const c = ct.c + dx;
            const rr = ct.r + dy;
            if (isOpen(c, rr) && !pickups.some((p) => p.c === c && p.r === rr)) { spot = { c, r: rr }; break; }
          }
          if (!spot) {
            for (const [dx, dy] of cand.slice(0, 4)) {
              const c = ct.c + dx;
              const rr = ct.r + dy;
              if (c < 0 || rr < 0 || c >= COLS || rr >= ROWS || boulderAt(c, rr)) continue;
              digTile(c, rr);
              spot = { c, r: rr };
              break;
            }
          }
          if (spot) pickups.push({ ...spot, user: e.user, tier: e.tier });
          if (pickups.length > 4) pickups.splice(0, pickups.length - 4);
          ctx.fx.popText(W / 2, ARENA.y + 300, `💎 ${e.user} dropped a shield gem`, col, 44);
          return;
        }
        const p = critterPlan(e.delta);
        for (let i = 0; i < p.count; i++) spawn({ user: e.user, tier: e.tier, need: p.need });
        if (p.burrower) {
          spawn({ user: e.user, tier: e.tier, need: p.burrower, kind: 'burrower', big: true });
          ctx.fx.popText(W / 2, ARENA.y + 360, 'BURROWER DIGGING IN', COLORS.red, 52);
          ctx.say(`${e.user} sent a burrower!`, 2);
        }
        ctx.fx.popText(W / 2, ARENA.y + 300, `🐛 ${e.user} +${e.delta}💎`, col, 46);
      },

      onBreak(e) {
        if (ended) return;
        const user = e?.user || null;
        if (user) rec(e);
        const tier = e?.tier || null;
        // EARTHQUAKE: the dirt under every boulder crumbles so they all drop, and a giant burrower digs in.
        for (const b of boulders) if (b.state === 'rest') digTile(b.c, b.r + 1);
        spawn({ user, tier, need: 14, kind: 'burrower', big: true });
        for (let i = 0; i < 3; i++) spawn({ user, tier, need: 6 });
        ctx.fx.shake(1.4);
        ctx.fx.flash(COLORS.gold, 0.5);
        ctx.fx.popText(W / 2, ARENA.y + 360, `${user || 'CHAT'} CAVED IT IN!`, COLORS.red, 60);
        ctx.say(`${user || 'Someone'} triggered an earthquake!`, 3);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        stun = Math.max(0, stun - dt);
        pebbleCd = Math.max(0, pebbleCd - dt);
        beamCd = Math.max(0, beamCd - dt);
        fieldAge += dt;
        const k = ctx.keys;

        // ----- Colin: tile-by-tile movement, digging as he goes -----
        if (colin.goal) {
          const g = colin.goal;
          const tc = tileCenter(g.c, g.r);
          const sp = (g.dug ? 200 : 290) * dt;
          const ddx = tc.x - colin.x;
          const ddy = tc.y - colin.y;
          const dd = Math.hypot(ddx, ddy);
          if (dd <= sp) {
            colin.x = tc.x;
            colin.y = tc.y;
            colin.c = g.c;
            colin.r = g.r;
            colin.goal = null;
            fieldDirty = true;
          } else {
            colin.x += (ddx / dd) * sp;
            colin.y += (ddy / dd) * sp;
          }
        }
        if (!colin.goal) {
          const dx = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
          const dy = dx ? 0 : (k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0);
          if (dx || dy) {
            colin.dx = dx;
            colin.dy = dy;
            const nc = colin.c + dx;
            const nr = colin.r + dy;
            if (stun <= 0 && nc >= 0 && nr >= 0 && nc < COLS && nr < ROWS && !boulderAt(nc, nr)) {
              const dug = dirt[nr][nc];
              if (dug) digTile(nc, nr);
              colin.goal = { c: nc, r: nr, dug };
            }
          }
        }

        // field of distances to Colin through the tunnels
        if (fieldDirty || fieldAge > 0.3) {
          const ct = tileOfColin();
          dist = distField(isOpen, ct.c, ct.r);
          fieldDirty = false;
          fieldAge = 0;
        }

        // ----- air blaster -----
        const fire = k.has('Space') || ctx.pressed('Space');
        if (fire) beamCd = 0.12;
        beam = null;
        for (const c of critters) c.beamed = false;
        if (beamCd > 0) {
          const ct = tileOfColin();
          const n = beamTiles(isOpen, ct.c, ct.r, colin.dx, colin.dy);
          const len = n * T + 34;
          beam = { x: colin.x, y: colin.y, dx: colin.dx, dy: colin.dy, len };
          let target = null;
          let bestAlong = Infinity;
          for (const c of critters) {
            if (c.ghost && !isOpen(c.c, c.r)) continue;
            const rx = c.x - colin.x;
            const ry = c.y - colin.y;
            const along = rx * colin.dx + ry * colin.dy;
            const perp = Math.abs(rx * colin.dy) + Math.abs(ry * colin.dx);
            if (along > 6 && along <= len + 14 && perp < 30 && along < bestAlong) { bestAlong = along; target = c; }
          }
          if (target) {
            target.beamed = true;
            target.inf += PUMP_RATE * dt;
            target.flash = 0.05;
            if (target.inf >= target.need) popCritter(target, 'pump');
            if (ended) return;
          }
        }

        // ----- critters -----
        for (let i = critters.length - 1; i >= 0; i--) {
          const c = critters[i];
          c.age += dt;
          c.stun = Math.max(0, c.stun - dt);
          c.flash = Math.max(0, c.flash - dt);
          if (!c.beamed) c.inf = Math.max(0, c.inf - DEFLATE_RATE * dt);
          if (c.beamed || c.stun > 0) continue;
          const speed = (c.big ? 80 : c.kind === 'slime' ? 90 : 105) * (1 - 0.5 * (c.inf / c.need));

          if (c.ghost) {
            // stuck critters seep through the dirt toward Colin
            const ddx = colin.x - c.x;
            const ddy = colin.y - c.y;
            const dd = Math.hypot(ddx, ddy) || 1;
            c.x += (ddx / dd) * 42 * dt;
            c.y += (ddy / dd) * 42 * dt;
            const tt = tileOf(c.x, c.y);
            c.c = clamp(tt.c, 0, COLS - 1);
            c.r = clamp(tt.r, 0, ROWS - 1);
            if (isOpen(c.c, c.r) && dist[c.c + c.r * COLS] >= 0) {
              c.ghost = false;
              c.stuck = 0;
              c.goal = { c: c.c, r: c.r };
            }
          } else {
            if (c.goal) {
              const tc = tileCenter(c.goal.c, c.goal.r);
              const sp = speed * (c.goal.dig ? 0.6 : 1) * dt;
              const ddx = tc.x - c.x;
              const ddy = tc.y - c.y;
              const dd = Math.hypot(ddx, ddy);
              if (ddx) c.face = ddx > 0 ? 1 : -1;
              if (dd <= sp) {
                c.x = tc.x;
                c.y = tc.y;
                c.c = c.goal.c;
                c.r = c.goal.r;
                c.goal = null;
              } else {
                c.x += (ddx / dd) * sp;
                c.y += (ddy / dd) * sp;
              }
            }
            if (!c.goal) {
              const d = dist[c.c + c.r * COLS];
              let next = null;
              if (d > 0) {
                for (const [dx, dy] of DIRS) {
                  const nc = c.c + dx;
                  const nr = c.r + dy;
                  if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
                  if (dist[nc + nr * COLS] === d - 1 && isOpen(nc, nr)) { next = { c: nc, r: nr }; break; }
                }
              }
              if (next) {
                c.goal = next;
                c.stuck = 0;
              } else if (d === 0) {
                const ddx = colin.x - c.x;
                const ddy = colin.y - c.y;
                const dd = Math.hypot(ddx, ddy) || 1;
                c.x += (ddx / dd) * speed * dt;
                c.y += (ddy / dd) * speed * dt;
              } else if (c.kind === 'burrower') {
                // no tunnel route: dig straight at Colin
                const ct = tileOfColin();
                const ddc = ct.c - c.c;
                const ddr = ct.r - c.r;
                const opts = Math.abs(ddc) >= Math.abs(ddr) ? [[Math.sign(ddc), 0], [0, Math.sign(ddr)]] : [[0, Math.sign(ddr)], [Math.sign(ddc), 0]];
                for (const [dx, dy] of opts) {
                  if (!dx && !dy) continue;
                  const nc = c.c + dx;
                  const nr = c.r + dy;
                  if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS || boulderAt(nc, nr)) continue;
                  const dig = dirt[nr][nc];
                  if (dig) digTile(nc, nr);
                  c.goal = { c: nc, r: nr, dig };
                  break;
                }
              } else {
                c.stuck += dt;
                if (c.stuck > GHOST_AFTER_S) c.ghost = true;
              }
            }
          }

          // touching Colin
          if (!ended && circlesHit(c.x, c.y, c.big ? 44 : 26, colin.x, colin.y, 24)) {
            if (inv <= 0) {
              hurt(c.user, c.big);
              c.stun = 1.2;
              if (ended) return;
            }
          }
        }

        // ----- boulders -----
        for (let i = boulders.length - 1; i >= 0; i--) {
          const b = boulders[i];
          if (b.state === 'wobble') {
            b.t += dt;
            if (b.t >= WOBBLE_S) {
              if (b.r + 1 < ROWS && isOpen(b.c, b.r + 1)) {
                b.state = 'fall';
                b.vy = 0;
                fieldDirty = true;
              } else {
                b.state = 'rest';
                dirt[b.r][b.c] = true;
              }
            }
          } else if (b.state === 'fall') {
            b.vy += 1800 * dt;
            b.y += b.vy * dt;
            while (b.state === 'fall' && b.y >= tileCenter(b.c, b.r + 1).y) {
              if (b.r + 1 < ROWS && isOpen(b.c, b.r + 1)) {
                b.r += 1;
                b.fell += 1;
              } else {
                b.y = tileCenter(b.c, b.r).y;
                b.state = 'crumble';
                b.t = 0;
                ctx.fx.shake(0.35);
                ctx.fx.burst(tileCenter(b.c, b.r).x, b.y, '#c9c3de', 14, 380);
                fieldDirty = true;
              }
            }
            if (b.state === 'fall') {
              const bx = tileCenter(b.c, 0).x;
              for (let j = critters.length - 1; j >= 0; j--) {
                const c = critters[j];
                if (Math.abs(c.x - bx) < 40 && Math.abs(c.y - b.y) < 48) {
                  popCritter(c, 'crush');
                  if (ended) return;
                }
              }
              if (!b.hitColin && Math.abs(colin.x - bx) < 40 && Math.abs(colin.y - b.y) < 48) {
                b.hitColin = true;
                hurt(null, true);
                if (ended) return;
              }
            }
          } else if (b.state === 'crumble') {
            b.t += dt;
            if (b.t > 0.35) boulders.splice(i, 1);
          }
        }

        // ----- tap pebbles (throttled) + ambient -----
        if (pebbleCd <= 0 && pebblesFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_PEBBLE;
          pebbleCd = PEBBLE_MIN_GAP_S;
          pebble(pebbleColumn());
        }
        if (critters.length < 2) {
          ambientCd -= dt;
          if (ambientCd <= 0) {
            ambientCd = 9;
            ambient();
          }
        }
        for (let i = pebbles.length - 1; i >= 0; i--) {
          const p = pebbles[i];
          p.vy += 1500 * dt;
          p.y += p.vy * dt;
          const px = p.c * T + T / 2;
          const row = Math.floor((p.y + 12 - GY0) / T);
          if (row >= 0 && (row >= ROWS || !isOpen(p.c, row))) {
            pebbles.splice(i, 1);
            dustPuff(px, Math.max(GY0, p.y));
            continue;
          }
          if (Math.abs(px - colin.x) < 30 && Math.abs(p.y - colin.y) < 38) {
            pebbles.splice(i, 1);
            stun = 0.8;
            ctx.fx.burst(colin.x, colin.y - 30, COLORS.white, 10, 260);
            ctx.fx.popText(colin.x, colin.y - 80, 'BONK!', COLORS.white, 44);
          }
        }

        // ----- heart gems -----
        for (let i = pickups.length - 1; i >= 0; i--) {
          const p = pickups[i];
          const pc = tileCenter(p.c, p.r);
          if (circlesHit(pc.x, pc.y, 26, colin.x, colin.y, 28)) {
            pickups.splice(i, 1);
            shield = true;
            score += POINTS.pickup;
            ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 450);
            ctx.fx.popText(colin.x, colin.y - 100, `${p.user} saved Colin! +${POINTS.pickup}`, tierColor(p.tier), 46);
          }
        }

        for (let i = dust.length - 1; i >= 0; i--) {
          dust[i].age += dt;
          if (dust[i].age > 0.5) dust.splice(i, 1);
        }
      },

      draw(g) {
        g.save();
        g.beginPath();
        g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        g.clip();

        // surface strip: night sky, hills, neon grass line
        g.fillStyle = '#120a28';
        g.fillRect(0, ARENA.y, W, 60);
        g.fillStyle = '#1d1245';
        for (let i = 0; i < 6; i++) g.fillRect(i * 190 + 20, ARENA.y + 34 - (i % 3) * 8, 150, 30);
        g.fillStyle = '#ff2d95';
        g.fillRect(0, ARENA.y + 54, W, 6);
        g.fillStyle = '#ffd84a';
        for (let i = 0; i < 18; i++) g.fillRect(i * 60 + 24, ARENA.y + 48, 6, 6);

        // soil
        for (let r = 0; r < ROWS; r++) {
          const [base, accent] = strata(r);
          for (let c = 0; c < COLS; c++) {
            const x = c * T;
            const y = GY0 + r * T;
            if (dirt[r][c]) {
              g.fillStyle = base;
              g.fillRect(x, y, T, T);
              const h = hash(c, r);
              g.globalAlpha = 0.22;
              g.fillStyle = accent;
              g.fillRect(x + (h % 40) + 4, y + ((h >> 6) % 40) + 4, 8, 6);
              g.fillRect(x + ((h >> 12) % 40) + 4, y + ((h >> 3) % 40) + 4, 6, 6);
              if (r % 3 === 0) g.fillRect(x, y, T, 4);
              g.globalAlpha = 1;
              g.fillStyle = 'rgba(0,0,0,0.18)';
              g.fillRect(x, y + T - 3, T, 3);
              if (gemAt[r][c]) sprite(g, 'gem', { A: GEM_COLS[gemAt[r][c] - 1], W: '#fff' }, x + T / 2, y + T / 2, 26);
            } else {
              g.fillStyle = '#0a0614';
              g.fillRect(x, y, T, T);
              g.fillStyle = accent;
              g.globalAlpha = 0.5;
              if (r > 0 && dirt[r - 1][c]) g.fillRect(x, y, T, 4);
              if (r + 1 < ROWS && dirt[r + 1][c]) g.fillRect(x, y + T - 4, T, 4);
              if (c > 0 && dirt[r][c - 1]) g.fillRect(x, y, 4, T);
              if (c + 1 < COLS && dirt[r][c + 1]) g.fillRect(x + T - 4, y, 4, T);
              g.globalAlpha = 1;
            }
          }
        }

        // dust puffs
        for (const d of dust) {
          const k = d.age / 0.5;
          g.globalAlpha = 0.5 * (1 - k);
          g.fillStyle = '#d8c8ff';
          g.fillRect(d.x - 10 - k * 14, d.y - 10 - k * 10, 10, 10);
          g.fillRect(d.x + 4 + k * 14, d.y - 6 - k * 14, 8, 8);
          g.globalAlpha = 1;
        }

        // boulders
        for (const b of boulders) {
          const p = tileCenter(b.c, b.r);
          const wob = b.state === 'wobble' ? Math.sin(t * 60) * 3 : 0;
          const squash = b.state === 'crumble' ? 1 - b.t : 1;
          g.globalAlpha = squash;
          sprite(g, 'boulder', BOULDER_PAL, p.x + wob, (b.state === 'fall' ? b.y : p.y) + 2, 54);
          g.globalAlpha = 1;
        }

        // heart gems
        for (const p of pickups) {
          const pc = tileCenter(p.c, p.r);
          const s = 1 + 0.14 * Math.sin(t * 8);
          sprite(g, 'gem', { A: COLORS.cyan, W: '#fff' }, pc.x, pc.y, 40 * s);
          text(g, p.user, clamp(pc.x, 130, W - 130), pc.y - 36, { size: 26, color: tierColor(p.tier), stroke: '#000', maxW: 230 });
        }

        // pebbles
        for (const p of pebbles) {
          g.fillStyle = '#9a92b0';
          g.fillRect(p.c * T + T / 2 - 9, p.y - 9, 18, 18);
          g.fillStyle = '#d8d2ea';
          g.fillRect(p.c * T + T / 2 - 9, p.y - 9, 8, 8);
        }

        // critters
        for (const c of critters) {
          const col = c.user ? tierColor(c.tier) : '#b9b2c9';
          const frac = c.inf / c.need;
          const base = c.big ? 100 : 52;
          const sc = 1 + 0.9 * frac;
          const hidden = c.ghost && !isOpen(c.c, c.r);
          if (hidden) {
            // eyes only: it is seeping through the dirt
            g.globalAlpha = 0.9;
            for (const sx of [-1, 1]) {
              g.beginPath();
              g.arc(c.x + sx * 11, c.y - 4, 8, 0, Math.PI * 2);
              g.fillStyle = '#fff';
              g.fill();
              g.beginPath();
              g.arc(c.x + sx * 11 + 2, c.y - 3, 4, 0, Math.PI * 2);
              g.fillStyle = '#1a0d00';
              g.fill();
            }
            g.globalAlpha = 1;
          } else {
            g.save();
            g.translate(c.x, c.y);
            g.scale(c.face * 1, 1);
            if (c.kind === 'burrower') {
              g.fillStyle = '#c9c3de';
              g.beginPath();
              g.moveTo(base * 0.5, -10);
              g.lineTo(base * 0.5 + 22, 0);
              g.lineTo(base * 0.5, 10);
              g.fill();
            }
            const wob = c.stun > 0 && !c.beamed ? Math.sin(t * 40) * 2 : 0;
            sprite(g, c.kind === 'slime' ? 'slime' : 'mole', critterPal(col, c.flash > 0 || (frac > 0.8 && Math.floor(t * 14) % 2 === 0)), wob, 0, base * sc);
            g.restore();
            if (frac > 0) {
              const n = Math.ceil(c.need);
              for (let i = 0; i < n; i++) {
                g.fillStyle = i < Math.floor(c.inf) ? COLORS.red : 'rgba(255,255,255,0.35)';
                g.fillRect(c.x - (n * 9) / 2 + i * 9, c.y + base * sc * 0.5 + 6, 7, 7);
              }
            }
          }
          if (c.user) text(g, c.user, clamp(c.x, 120, W - 120), c.y - base * (hidden ? 0.4 : 0.55 * sc) - 14, { size: c.big ? 34 : 26, color: tierColor(c.tier), stroke: '#000', maxW: 230, alpha: hidden ? 0.7 : 1 });
        }

        // air blaster beam
        if (beam) {
          g.save();
          for (let d = 24; d < beam.len; d += 22) {
            const w = 8 + ((d / 22 + t * 18) % 3) * 3;
            g.globalAlpha = 0.85;
            g.strokeStyle = Math.floor(d / 22 + t * 14) % 2 ? '#bff7ff' : '#22e4ff';
            g.lineWidth = 4;
            g.beginPath();
            const bx = beam.x + beam.dx * d;
            const by = beam.y + beam.dy * d;
            g.arc(bx, by, w, 0, Math.PI * 2);
            g.stroke();
          }
          g.restore();
        }

        // Colin with helmet (blinks while invulnerable)
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          // helmet lamp light in the facing direction
          g.fillStyle = 'rgba(255,246,160,0.10)';
          g.beginPath();
          g.moveTo(colin.x, colin.y);
          g.lineTo(colin.x + colin.dx * 150 - colin.dy * 60, colin.y + colin.dy * 150 + colin.dx * 60);
          g.lineTo(colin.x + colin.dx * 150 + colin.dy * 60, colin.y + colin.dy * 150 - colin.dx * 60);
          g.fill();
          drawColin(g, colin.x, colin.y, 52, inv > 0.8 || stun > 0 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
          drawHelmet(g, colin.x, colin.y, 52, true, t);
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 5;
            g.setLineDash([10, 8]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(colin.x, colin.y, 42, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }

        // HUD in the surface strip: lives as helmeted Colins, popped count, score
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.25;
          drawColin(g, 40 + i * 52, ARENA.y + 30, 34, 'ok', 0, false);
          drawHelmet(g, 40 + i * 52, ARENA.y + 30, 34, false, 0);
        }
        g.globalAlpha = 1;
        if (shield) text(g, 'SHIELD', 250, ARENA.y + 30, { size: 28, color: COLORS.cyan, glow: COLORS.cyan, align: 'left' });
        text(g, `POPPED ${pops}/${POP_GOAL}`, 540, ARENA.y + 30, { size: 30, color: '#fff', stroke: '#000' });
        text(g, `SCORE ${String(score).padStart(6, '0')}`, W - 24, ARENA.y + 30, { size: 30, align: 'right', color: '#fff', stroke: '#000' });
        if (critters.some((c) => c.big)) {
          const bb = critters.find((c) => c.big);
          bar(g, 700, ARENA.y + 52, 200, 6, bb.inf / bb.need, COLORS.red);
        }
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED THE DIG',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · ${pops} popped · score ${score}`,
          mvp: top ? top.user : null,
        };
      },

      // hooks for tests only
      debug: {
        state: () => ({ lives, pops, score, shield, critters: critters.length, pebbles: pebbles.length, boulders: boulders.length, pickups: pickups.length, colin: { c: colin.c, r: colin.r }, ended, inv, stun, ghosts: critters.filter((c) => c.ghost).length }),
        dig: (c, r) => digTile(c, r),
        spawn: (c, r, o = {}) => spawn({ ...o, tile: { c, r } }),
        critters: () => critters,
        boulders: () => boulders,
        dirt: () => dirt,
        popAll: (n) => { for (const c of critters.slice(0, n)) popCritter(c, 'pump'); },
        dropBoulder: (i) => { const b = boulders[i]; if (b) { digTile(b.c, b.r + 1); } },
        startDrop: startBoulderDrop,
      },
    };
  },
};
