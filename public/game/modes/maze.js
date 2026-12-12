// MAZE CHASE: a neon city grid. Colin runs the streets eating data dots. Every gift releases a robot
// chaser from the center pen, labeled with the gifter's @name (sure, visible, immediate). 100+ also
// releases a big named hunter that tracks Colin by the shortest path. Taps surge every chaser's speed
// (decays). Heart gifts drop a power pellet next to Colin: for 6s he eats chasers. Space = dash.
// No randomness decides any prize; chaser steering is fully deterministic.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const COLS = 19;
export const ROWS = 17;
export const TILE = 54;
export const OX = Math.round((W - COLS * TILE) / 2);
export const OY = ARENA.y + 92;
export const COLIN_SPEED = 5.2; // tiles per second
export const DASH_SPEED = 11;
export const DASH_S = 0.28;
export const DASH_COOLDOWN_S = 2.6;
export const INVULN_S = 2;
export const POWER_S = 6;
export const MAX_CHASERS = 8;
export const MAX_HUNTERS = 3;
export const MAX_PELLETS = 4;
export const LIKES_PER_SURGE = 10;
export const SURGE_MIN_GAP_S = 0.5;
export const CHASER_SPEED_CAP = 4.8;
export const POINTS = { dot: 10, pellet: 50, chaser: 200, hunter: 500 };

// '#' wall, '.' street. The pen is the 3 tiles at row 8, columns 8-10 (chasers only).
export const MAZE = [
  '###################',
  '#........#........#',
  '#.##.###.#.###.##.#',
  '#.................#',
  '#.##.#.#####.#.##.#',
  '#....#...#...#....#',
  '####.#.#...#.#.####',
  '#....#.......#....#',
  '#.##.#.#...#.#.##.#',
  '#....#.#####.#....#',
  '####.#.#...#.#.####',
  '#....#...#...#....#',
  '#.##.#.#####.#.##.#',
  '#.................#',
  '#.##.###.#.###.##.#',
  '#........#........#',
  '###################',
];
export const START = { c: 9, r: 13 };
export const PEN_EXIT = { c: 9, r: 6 };
export const PEN_SPAWN = { c: 9, r: 8 };
export const isPen = (c, r) => r === 8 && c >= 8 && c <= 10;
export const isOpen = (c, r) => r >= 0 && r < ROWS && c >= 0 && c < COLS && MAZE[r][c] !== '#';
const colinOpen = (c, r) => isOpen(c, r) && !isPen(c, r);

const DIRS = [
  { dc: 0, dr: -1, name: 'ArrowUp' },
  { dc: -1, dr: 0, name: 'ArrowLeft' },
  { dc: 0, dr: 1, name: 'ArrowDown' },
  { dc: 1, dr: 0, name: 'ArrowRight' },
];
const OFFSETS = [[3, 0], [-3, 0], [0, 3], [0, -3], [4, 4], [-4, -4], [4, -4], [-4, 4]];

/** What one gift event releases. delta = diamonds this event adds. */
export function chaserPlan(delta) {
  const d = Math.max(1, delta | 0);
  const hunter = d >= 100;
  const count = d < 30 ? 1 : d < 100 ? 2 : 1; // 100+: one normal chaser plus the named hunter
  const speed = clamp(2.8 + Math.sqrt(d) * 0.22, 2.8, 4.6);
  const hunterSpeed = clamp(3.4 + Math.sqrt(d) * 0.05, 3.4, 4.2);
  return { count, speed, hunter, hunterSpeed };
}

/** Surge steps earned by the like counter (before the throttle). */
export const surgeFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_SURGE);
/** Speed multiplier for all chasers at a surge level 0..1. */
export const surgeMult = (s) => 1 + 0.3 * clamp(s, 0, 1);

/** Shortest-path tiles (BFS). Returns Map "c,r" -> distance from (c0,r0). */
export function bfsDist(c0, r0, pass) {
  const dist = new Map([[`${c0},${r0}`, 0]]);
  const q = [[c0, r0]];
  for (let i = 0; i < q.length; i++) {
    const [c, r] = q[i];
    const d = dist.get(`${c},${r}`);
    for (const m of DIRS) {
      const nc = c + m.dc, nr = r + m.dr;
      if (!pass(nc, nr) || dist.has(`${nc},${nr}`)) continue;
      dist.set(`${nc},${nr}`, d + 1);
      q.push([nc, nr]);
    }
  }
  return dist;
}

/** First step of a shortest path from (c,r) to (tc,tr), or null if already there / no path. */
export function bfsNext(c, r, tc, tr, pass) {
  if (c === tc && r === tr) return null;
  const dist = bfsDist(tc, tr, pass); // distance to the target
  let best = null, bd = Infinity;
  for (const m of DIRS) {
    const nc = c + m.dc, nr = r + m.dr;
    const d = dist.get(`${nc},${nr}`);
    if (d !== undefined && pass(nc, nr) && d < bd) { bd = d; best = { c: nc, r: nr }; }
  }
  return best;
}

/** Who chased Colin hardest (hits), tie/none -> biggest gifter. board: Map(user -> {diamonds, hits}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.hits > best.r.hits || (r.hits === best.r.hits && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

/** Tiles reachable from Colin's tile, in order of path distance. Used to place power pellets near him. */
export function pelletSpot(c, r, taken = []) {
  const dist = bfsDist(c, r, colinOpen);
  const list = [...dist.entries()].filter(([, d]) => d >= 2).sort((a, b) => a[1] - b[1]);
  for (const [k] of list) {
    if (!taken.includes(k)) {
      const [pc, pr] = k.split(',').map(Number);
      return { c: pc, r: pr };
    }
  }
  return null;
}

export const dotCount = () => {
  let n = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (colinOpen(c, r) && !(c === START.c && r === START.r)) n++;
  return n;
};

const cx = (c) => OX + (c + 0.5) * TILE;
const cy = (r) => OY + (r + 0.5) * TILE;
const rand = (a, b) => a + Math.random() * (b - a);

// ---------- pixel sprites (original designs) ----------
const SPRITES = {
  bot1: [
    '.....X.....',
    '..XXXXXXX..',
    '.XYEYYYEYX.',
    'XXYYYYYYYXX',
    'XYYYYYYYYYX',
    '.XYYYYYYYX.',
    '..X.X.X.X..',
  ],
  bot2: [
    '.....X.....',
    '..XXXXXXX..',
    '.XYEYYYEYX.',
    'XXYYYYYYYXX',
    'XYYYYYYYYYX',
    '.XYYYYYYYX.',
    '.X.X...X.X.',
  ],
  hunter1: [
    'X....XXX....X',
    'XX.XXXXXXX.XX',
    '.XXXYYYYYXXX.',
    '.XYEEYYYEEYX.',
    'XXYYYYYYYYYXX',
    '.XXYYYYYYYXX.',
    '..X.XX.XX.X..',
  ],
  hunter2: [
    'X....XXX....X',
    'XX.XXXXXXX.XX',
    '.XXXYYYYYXXX.',
    '.XYEEYYYEEYX.',
    'XXYYYYYYYYYXX',
    '.XXYYYYYYYXX.',
    '.X..XX.XX..X.',
  ],
};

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
const botPal = (col, mode) =>
  mode === 'scared' ? { X: '#3b6cff', Y: '#0c1a52', E: '#fff' }
    : mode === 'flash' ? { X: '#fff', Y: '#4b5a99', E: '#ff2d95' }
      : { X: col, Y: '#241a3d', E: '#fff' };
const hunterPal = (col, mode) =>
  mode === 'scared' ? { X: '#3b6cff', Y: '#0c1a52', E: '#fff' }
    : mode === 'flash' ? { X: '#fff', Y: '#4b5a99', E: '#ff2d95' }
      : { X: col, Y: '#1a0f2e', E: '#ff3b3b' };

// wall tiles that border a street, with which sides glow
const WALLS = [];
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    if (isOpen(c, r)) continue;
    WALLS.push({ c, r, up: isOpen(c, r - 1), dn: isOpen(c, r + 1), lf: isOpen(c - 1, r), rt: isOpen(c + 1, r) });
  }
}

export default {
  id: 'maze',
  title: 'MAZE CHASE',
  hook: 'Send a 🌹 = release a robot chaser on Colin',
  howTo: ['Arrows / WASD run the maze · SPACE dashes', 'Gifts release chasers with YOUR name on them', 'Taps = speed surge · ❤️ gift = power pellet'],
  durationMs: 150_000,

  create(ctx) {
    const colin = { c: START.c, r: START.r, nc: null, nr: null, p: 0, dir: null, want: null };
    let lives = LIVES;
    let inv = 0;
    let t = 0;
    let ended = false;
    let score = 0;
    let power = 0;
    let combo = 0;
    let dash = 0;
    let dashCd = 0;
    let likeAcc = 0;
    let tapCd = 0;
    let surge = 0;
    let spawnN = 0;
    let lastHitBy = null;
    let ambientCd = 0;
    const dots = new Set();
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (colinOpen(c, r) && !(c === START.c && r === START.r)) dots.add(`${c},${r}`);
    const totalDots = dots.size;
    const chasers = [];
    const pellets = [];
    const booms = [];
    const board = new Map();

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };
    const pos = (e) => {
      const n = e.nc == null ? { c: e.c, r: e.r } : { c: e.nc, r: e.nr };
      return { x: cx(e.c) + (cx(n.c) - cx(e.c)) * e.p, y: cy(e.r) + (cy(n.r) - cy(e.r)) * e.p };
    };
    const colinPos = () => pos(colin);

    function boom(x, y, col, size) {
      booms.push({ x, y, age: 0, col, size });
      if (booms.length > 24) booms.shift();
    }

    // generic tile-to-tile mover: spends `dist` tiles of travel
    function advance(e, dist, choose, onArrive) {
      let guard = 0;
      while (dist > 1e-6 && guard++ < 8) {
        if (e.nc == null) {
          const n = choose(e);
          if (!n) { e.p = 0; return; }
          e.nc = n.c; e.nr = n.r; e.p = 0;
        }
        const left = 1 - e.p;
        if (dist >= left) {
          dist -= left;
          e.pc = e.c; e.pr = e.r;
          e.c = e.nc; e.r = e.nr; e.nc = null; e.nr = null; e.p = 0;
          onArrive(e);
        } else { e.p += dist; dist = 0; }
      }
    }

    function addChaser(o) {
      if (chasers.length >= MAX_CHASERS) {
        // at the cap a new arrival replaces an ambient one first, then the oldest normal chaser
        let i = chasers.findIndex((x) => !x.user);
        if (i < 0) i = chasers.findIndex((x) => !x.hunter);
        if (i < 0) i = 0;
        chasers.splice(i, 1);
      }
      if (o.hunter && chasers.filter((x) => x.hunter).length >= MAX_HUNTERS) {
        const i = chasers.findIndex((x) => x.hunter);
        chasers.splice(i, 1);
      }
      chasers.push({
        c: PEN_SPAWN.c, r: PEN_SPAWN.r, nc: null, nr: null, p: 0, pc: null, pr: null,
        wait: 0.5, user: null, tier: null, hunter: false, speed: 3, k: spawnN++ % OFFSETS.length, age: 0, ...o,
      });
    }

    function chooseChaser(e) {
      const inPen = isPen(e.c, e.r);
      if (inPen) return bfsNext(e.c, e.r, PEN_EXIT.c, PEN_EXIT.r, isOpen);
      const pass = (c, r) => isOpen(c, r) && !isPen(c, r);
      const cp = { c: colin.nc ?? colin.c, r: colin.nr ?? colin.r };
      if (e.hunter && power <= 0) return bfsNext(e.c, e.r, cp.c, cp.r, pass);
      const opts = [];
      for (const m of DIRS) {
        const nc = e.c + m.dc, nr = e.r + m.dr;
        if (pass(nc, nr)) opts.push({ c: nc, r: nr, back: nc === e.pc && nr === e.pr });
      }
      if (!opts.length) return null;
      const fwd = opts.filter((o) => !o.back);
      const use = fwd.length ? fwd : opts;
      const frightened = power > 0;
      const near = Math.abs(e.c - cp.c) + Math.abs(e.r - cp.r) <= 4;
      const off = OFFSETS[e.k];
      const tc = near ? cp.c : cp.c + off[0];
      const tr = near ? cp.r : cp.r + off[1];
      let best = null, bs = frightened ? -Infinity : Infinity;
      for (const o of use) {
        const d = frightened ? (o.c - cp.c) ** 2 + (o.r - cp.r) ** 2 : (o.c - tc) ** 2 + (o.r - tr) ** 2;
        if (frightened ? d > bs : d < bs) { bs = d; best = o; }
      }
      return best;
    }

    function spawnForGift(e) {
      const p = chaserPlan(e.delta);
      for (let i = 0; i < p.count; i++) {
        addChaser({ user: e.user, tier: e.tier, speed: p.speed, wait: 0.5 + i * 0.7 });
      }
      if (p.hunter) addChaser({ user: e.user, tier: e.tier, hunter: true, speed: p.hunterSpeed, wait: 0.5 + p.count * 0.7 });
      return p;
    }

    function lose(user) {
      if (ended) return;
      lives -= 1;
      inv = INVULN_S;
      const pp = colinPos();
      if (user) {
        lastHitBy = user;
        const r = board.get(user);
        if (r) r.hits += 1;
      }
      boom(pp.x, pp.y, COLORS.red, 140);
      ctx.fx.burst(pp.x, pp.y, COLORS.red, 30, 450);
      ctx.fx.shake(0.8);
      ctx.fx.flash(COLORS.red, 0.35);
      // back to the start tile
      Object.assign(colin, { c: START.c, r: START.r, nc: null, nr: null, p: 0, dir: null, want: null });
      power = 0;
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({
          winner: 'chat',
          title: 'COLIN GOT CAUGHT',
          sub: `caught by ${lastHitBy || mvp || 'a robot'} · ${totalDots - dots.size}/${totalDots} dots · score ${score}`,
          mvp,
        });
      }
    }

    function eatChaser(e) {
      const pts = (e.hunter ? POINTS.hunter : POINTS.chaser) * Math.pow(2, Math.min(combo, 3));
      combo += 1;
      score += pts;
      const pp = pos(e);
      const col = tierColor(e.tier);
      boom(pp.x, pp.y, col, 150);
      ctx.fx.burst(pp.x, pp.y, col, 18, 380);
      ctx.fx.popText(pp.x, pp.y - 30, `+${pts}`, COLORS.gold, 46);
      if (e.user) ctx.fx.popText(W / 2, ARENA.y + 240, `Colin ate ${e.user}'s chaser`, col, 40);
      // back into the pen, released again after a pause
      Object.assign(e, { c: PEN_SPAWN.c, r: PEN_SPAWN.r, nc: null, nr: null, p: 0, pc: null, pr: null, wait: 3 });
    }

    function onColinArrive(e) {
      const k = `${e.c},${e.r}`;
      if (dots.delete(k)) {
        score += POINTS.dot;
        if (dots.size === 0 && !ended) {
          ended = true;
          let top = null;
          for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
          ctx.fx.flash(COLORS.gold, 0.5);
          ctx.end({ winner: 'colin', title: 'COLIN CLEARED THE CITY', sub: `every dot eaten · score ${score}`, mvp: top ? top.user : null });
          return;
        }
      }
      for (let i = pellets.length - 1; i >= 0; i--) {
        const p = pellets[i];
        if (p.c === e.c && p.r === e.r) {
          pellets.splice(i, 1);
          power = POWER_S;
          combo = 0;
          score += POINTS.pellet;
          ctx.fx.burst(cx(p.c), cy(p.r), COLORS.cyan, 30, 450);
          ctx.fx.flash(COLORS.cyan, 0.25);
          ctx.fx.popText(W / 2, ARENA.y + 240, `${p.user} powered Colin up!`, tierColor(p.tier), 50);
        }
      }
    }

    function chooseColin(e) {
      for (const d of [e.want, e.dir]) {
        if (!d) continue;
        const nc = e.c + d.dc, nr = e.r + d.dr;
        if (colinOpen(nc, nr)) { e.dir = d; return { c: nc, r: nr }; }
      }
      return null;
    }

    return {
      onEvent(e) {
        if (ended) return;
        if (e.type === 'like') {
          likeAcc = Math.min(120, likeAcc + (e.count || 1));
          return;
        }
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        const r = rec(e);
        r.diamonds += e.delta;
        const col = tierColor(e.tier);
        if (isHeartGift(e.gift)) {
          const n = e.delta >= 30 ? 2 : 1;
          for (let i = 0; i < n; i++) {
            const taken = pellets.map((p) => `${p.c},${p.r}`);
            const spot = pelletSpot(colin.c, colin.r, taken);
            if (!spot) continue;
            pellets.push({ ...spot, user: e.user, tier: e.tier });
            if (pellets.length > MAX_PELLETS) pellets.shift();
          }
          ctx.fx.popText(W / 2, ARENA.y + 240, `❤️ ${e.user} dropped a power pellet`, col, 44);
          return;
        }
        const p = spawnForGift(e);
        if (p.hunter) ctx.fx.popText(W / 2, ARENA.y + 300, `${e.user}'s HUNTER IS LOOSE`, COLORS.red, 50);
        ctx.fx.popText(W / 2, ARENA.y + 240, `🤖 ${e.user} +${e.delta}💎`, col, 44);
      },

      onBreak(e) {
        // a hunter plus three chasers, all credited to the whale, and Colin loses power
        if (ended) return;
        const user = e?.user || null;
        if (user) rec(e);
        const tier = e?.tier;
        power = 0;
        for (let i = 0; i < 3; i++) addChaser({ user, tier, speed: 4.2, wait: 0.4 + i * 0.5 });
        addChaser({ user, tier, hunter: true, speed: 4.4, wait: 1.9 });
        surge = 1;
        ctx.fx.shake(1.2);
        ctx.fx.flash(COLORS.red, 0.6);
        ctx.fx.popText(W / 2, ARENA.y + 300, `${user || 'A WHALE'} FLOODS THE CITY`, COLORS.red, 56);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        power = Math.max(0, power - dt);
        if (power <= 0) combo = 0;
        dash = Math.max(0, dash - dt);
        dashCd = Math.max(0, dashCd - dt);
        tapCd = Math.max(0, tapCd - dt);
        surge = Math.max(0, surge - 0.04 * dt);
        for (let i = booms.length - 1; i >= 0; i--) {
          booms[i].age += dt;
          if (booms[i].age > 0.45) booms.splice(i, 1);
        }

        // taps: throttled surge for every chaser
        if (tapCd <= 0 && surgeFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_SURGE;
          tapCd = SURGE_MIN_GAP_S;
          surge = Math.min(1, surge + 0.12);
        }

        // keep at least two chasers alive so a quiet stream is never empty
        ambientCd = Math.max(0, ambientCd - dt);
        if (chasers.length < 2 && ambientCd <= 0) {
          ambientCd = 1;
          addChaser({ user: null, speed: 3 + chasers.length * 0.2, wait: 0.5 });
        }
        if (t < 0.05) {
          addChaser({ user: null, speed: 3, wait: 1.2 });
          addChaser({ user: null, speed: 3.2, wait: 3.5 });
        }

        // input: buffered turn (fresh press wins over held)
        const k = ctx.keys;
        let want = null;
        for (const d of DIRS) if (k.has(d.name)) want = d;
        for (const d of DIRS) if (ctx.pressed(d.name)) want = d;
        if (want) {
          colin.want = want;
          const dir = colin.dir;
          if (dir && colin.nc != null && want.dc === -dir.dc && want.dr === -dir.dr) {
            // reverse mid-street
            [colin.c, colin.nc] = [colin.nc, colin.c];
            [colin.r, colin.nr] = [colin.nr, colin.r];
            colin.p = 1 - colin.p;
            colin.dir = want;
          }
        }
        if ((ctx.pressed('Space') || k.has('Space')) && dashCd <= 0) {
          dash = DASH_S;
          dashCd = DASH_COOLDOWN_S;
          const pp = colinPos();
          ctx.fx.burst(pp.x, pp.y, COLORS.cyan, 14, 300);
        }
        advance(colin, (dash > 0 ? DASH_SPEED : COLIN_SPEED) * dt, chooseColin, onColinArrive);
        if (ended) return;

        // chasers
        const mult = surgeMult(surge);
        for (const e of chasers) {
          e.age += dt;
          if (e.wait > 0) { e.wait -= dt; continue; }
          const sp = Math.min(CHASER_SPEED_CAP, e.speed * mult) * (power > 0 ? 0.55 : 1);
          advance(e, sp * dt, chooseChaser, () => {});
        }

        // collisions
        const cp = colinPos();
        for (const e of chasers) {
          if (e.wait > 0) continue;
          const ep = pos(e);
          if ((ep.x - cp.x) ** 2 + (ep.y - cp.y) ** 2 > (TILE * 0.62) ** 2) continue;
          if (power > 0) eatChaser(e);
          else if (inv <= 0) {
            lose(e.user);
            if (ended) return;
            break;
          }
        }
      },

      draw(g) {
        g.save();
        g.beginPath();
        g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        g.clip();

        // night city backdrop
        g.fillStyle = '#05040f';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        g.fillStyle = 'rgba(34,230,255,0.05)';
        for (let x = OX % 54; x < W; x += 54) g.fillRect(x, ARENA.y, 2, ARENA.h);
        for (let y = ARENA.y; y < ARENA.y + ARENA.h; y += 54) g.fillRect(0, y, W, 2);

        // walls: dark blocks with neon edges toward the streets
        for (const w of WALLS) {
          const x = OX + w.c * TILE, y = OY + w.r * TILE;
          g.fillStyle = '#10112e';
          g.fillRect(x, y, TILE, TILE);
          g.fillStyle = '#7a2cff';
          if (w.up) g.fillRect(x, y, TILE, 5);
          if (w.dn) g.fillRect(x, y + TILE - 5, TILE, 5);
          if (w.lf) g.fillRect(x, y, 5, TILE);
          if (w.rt) g.fillRect(x + TILE - 5, y, 5, TILE);
          g.fillStyle = '#22e6ff';
          if (w.up) g.fillRect(x, y, TILE, 2);
          if (w.dn) g.fillRect(x, y + TILE - 2, TILE, 2);
          if (w.lf) g.fillRect(x, y, 2, TILE);
          if (w.rt) g.fillRect(x + TILE - 2, y, 2, TILE);
        }
        // pen gate
        g.fillStyle = 'rgba(255,45,149,0.25)';
        g.fillRect(OX + 8 * TILE, OY + 8 * TILE, TILE * 3, TILE);
        g.fillStyle = '#ff2d95';
        g.fillRect(OX + 8 * TILE, OY + 8 * TILE + TILE - 3, TILE * 3, 3);

        // dots
        g.fillStyle = '#ffe9a8';
        for (const k of dots) {
          const [c, r] = k.split(',').map(Number);
          g.fillRect(cx(c) - 4, cy(r) - 4, 8, 8);
        }

        // power pellets
        for (const p of pellets) {
          const s = 1 + 0.15 * Math.sin(t * 8);
          g.fillStyle = COLORS.cyan;
          g.beginPath();
          g.arc(cx(p.c), cy(p.r), 17 * s, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#fff';
          g.beginPath();
          g.arc(cx(p.c) - 5, cy(p.r) - 5, 6, 0, Math.PI * 2);
          g.fill();
          text(g, p.user, clamp(cx(p.c), 170, W - 170), cy(p.r) - 36, { size: 30, color: tierColor(p.tier), stroke: '#000', maxW: 320 });
        }

        // chasers
        for (const e of chasers) {
          const pp = pos(e);
          const col = e.user ? tierColor(e.tier) : '#9aa4c4';
          const scared = power > 0 && e.wait <= 0;
          const mode = scared ? (power < 2 && Math.floor(t * 8) % 2 ? 'flash' : 'scared') : 'normal';
          const f = Math.floor(e.age * 6) % 2 ? '1' : '2';
          if (e.hunter) sprite(g, 'hunter' + f, hunterPal(col, mode), pp.x, pp.y, TILE * 1.5);
          else sprite(g, 'bot' + f, botPal(col, mode), pp.x, pp.y, TILE * 1.05);
          if (e.user) text(g, e.user, clamp(pp.x, 170, W - 170), pp.y - TILE * (e.hunter ? 0.95 : 0.8), { size: e.hunter ? 40 : 30, color: tierColor(e.tier), stroke: '#000', maxW: 340 });
        }

        // explosions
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

        // Colin
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          const cp = colinPos();
          if (power > 0) {
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 5;
            g.setLineDash([10, 8]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(cp.x, cp.y, 36, 0, Math.PI * 2);
            g.stroke();
            g.setLineDash([]);
          }
          if (dash > 0 && colin.dir) {
            g.fillStyle = 'rgba(34,230,255,0.4)';
            for (let i = 1; i <= 3; i++) g.fillRect(cp.x - colin.dir.dc * i * 18 - 12, cp.y - colin.dir.dr * i * 18 - 12, 24, 24);
          }
          drawColin(g, cp.x, cp.y, 52, inv > 0.8 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
        }

        // arcade HUD
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          drawColin(g, 50 + i * 60, ARENA.y + 42, 46, 'ok', t * 1000, false);
        }
        g.globalAlpha = 1;
        text(g, `SCORE ${String(score).padStart(6, '0')}`, W - 40, ARENA.y + 38, { size: 38, align: 'right', color: '#fff' });
        text(g, `DOTS ${totalDots - dots.size}/${totalDots}`, W / 2, ARENA.y + 38, { size: 30, color: '#ffe9a8' });
        const hy = ARENA.y + 74;
        text(g, `SURGE x${surgeMult(surge).toFixed(2)}`, 210, ARENA.y + 38, { size: 26, align: 'left', color: surge > 0.5 ? COLORS.red : '#ff9ad0' });
        text(g, dashCd <= 0 ? 'DASH READY' : 'DASH ...', W - 40, hy, { size: 26, align: 'right', color: dashCd <= 0 ? COLORS.cyan : '#7d7a99' });
        if (power > 0) {
          bar(g, W / 2 - 150, hy - 14, 300, 20, power / POWER_S, COLORS.cyan);
          text(g, 'POWER', W / 2, hy - 28, { size: 22, color: COLORS.cyan });
        }
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN OUTRAN THE CITY',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · ${totalDots - dots.size}/${totalDots} dots · score ${score}`,
          mvp: top ? top.user : null,
        };
      },
    };
  },
};
