// SNAKE PIT: a neon-pit grid game. Colin steers a glowing snake (his face is the head) and eats food.
// Every gift drops a named wall of blocks somewhere in the pit (never right next to his head); 100+
// also releases a named rival snake that wanders. Taps drop single small blocks. Heart gifts give a
// golden food with the gifter's name plus a one-hit shield. No randomness decides any gift's effect.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, clamp, drawColin, text } from '../draw.js';

export const GW = 24;
export const GH = 22;
export const CELL = 45;
export const LIVES = 3;
export const WIN_LEN = 40;
export const START_LEN = 4;
export const RESPAWN_LEN = 3;
export const INVULN_S = 2;
export const FOOD_COUNT = 3;
export const FOOD_GROW = 2;
export const GOLD_GROW = 4;
export const MAX_GOLD = 3;
export const MAX_WALL_BLOCKS = 140;
export const MAX_RIVALS = 3;
export const SAFE_DIST = 3; // walls never appear within this many cells of the head
export const WALL_LIFE_S = 20;
export const TAP_LIFE_S = 10;
export const LIKES_PER_BLOCK = 4;
export const TAP_MIN_GAP_S = 0.4;
export const PHASE_WINDOW_S = 1.6;
export const PHASE_CD_S = 8;
export const PHASE_MISS_CD_S = 3;
export const RIVAL_LIFE_S = 28;

const OX = 0;
const OY = ARENA.y + 15;

export const DIRS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
const DIR_KEYS = Object.keys(DIRS);

/** What one gift event drops: how many walls, how long each, and whether a rival snake comes. */
export function wallPlan(delta) {
  const d = Math.max(1, delta | 0);
  const walls = d < 30 ? 1 : d < 100 ? 2 : Math.min(5, 3 + Math.floor(d / 300));
  const len = d < 5 ? 3 : d < 30 ? 5 : d < 100 ? 6 : Math.min(9, 7 + Math.floor(d / 400));
  const rival = d >= 100 ? clamp(5 + Math.floor(d / 100), 6, 12) : 0; // rival snake length, 0 = none
  return { walls, len, rival };
}

/** Tap blocks the like counter has earned (before the throttle). */
export const blocksFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_BLOCK);

/** Seconds per snake step: starts calm and speeds up slowly with time and length. */
export const tickSeconds = (t, len = START_LEN) => clamp(0.19 - t * 0.00035 - Math.max(0, len - START_LEN) * 0.0006, 0.1, 0.19);

/** A turn is allowed unless it reverses straight back into the neck. */
export const canTurn = (cur, next) => !!next && !(cur.x + next.x === 0 && cur.y + next.y === 0 && (cur.x || cur.y));

/** Step one cell, wrapping around the pit edges. */
export const stepWrap = (x, y, d, gw = GW, gh = GH) => ({ x: (x + d.x + gw) % gw, y: (y + d.y + gh) % gh });

/** Chebyshev distance in cells. */
export const cellDist = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/**
 * Find a straight line of `len` cells that is free and at least SAFE_DIST+1 cells from the head.
 * free(x, y) says whether a cell is open. Returns an array of {x,y} or null. rng() -> [0,1).
 */
export function placeWall({ gw = GW, gh = GH, len, rng = Math.random, head, free, minDist = SAFE_DIST, tries = 60 }) {
  for (let n = 0; n < tries; n++) {
    const horiz = len > 1 ? rng() < 0.5 : true;
    const x0 = Math.floor(rng() * (horiz ? gw - len + 1 : gw));
    const y0 = Math.floor(rng() * (horiz ? gh : gh - len + 1));
    const cells = [];
    let ok = true;
    for (let i = 0; i < len && ok; i++) {
      const c = { x: x0 + (horiz ? i : 0), y: y0 + (horiz ? 0 : i) };
      if (head && cellDist(c.x, c.y, head.x, head.y) <= minDist) ok = false;
      else if (!free(c.x, c.y)) ok = false;
      else cells.push(c);
    }
    if (ok) return cells;
  }
  return null;
}

/** Who gets the credit: most diamonds, ties to whoever put more blocks in the way. board: Map(user -> {diamonds, hits}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.hits > best.r.hits || (r.hits === best.r.hits && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

const rand = (a, b) => a + Math.random() * (b - a);
const cx = (x) => OX + (x + 0.5) * CELL;
const cy = (y) => OY + (y + 0.5) * CELL;

// ---------- pixel sprites (original designs) ----------
const SPRITES = {
  food: [
    '...GG...',
    '..GFF...',
    '.FFFFFF.',
    'FFHFFFFF',
    'FFHFFFFF',
    'FFFFFFFF',
    '.FFFFFF.',
    '..FF.FF.',
  ],
  gold: [
    '...WW...',
    '..YYYY..',
    '.YYWYYY.',
    'YYWYYYYY',
    'YYYYYYYY',
    'YYYYYYOY',
    '.YYYYOY.',
    '..YYYY..',
  ],
  brick: [
    'BBBBBBBB',
    'BLLLLLLB',
    'BLLDDLLB',
    'BLLDDLLB',
    'BLLLLLLB',
    'BBBBBBBB',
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
const FOOD_PAL = { G: '#3dff8a', F: '#ff3b6b', H: '#ffd0dc' };
const GOLD_PAL = { W: '#fff', Y: '#ffd84a', O: '#ff9d1a' };
const brickPal = (col) => ({ B: '#06050f', L: col, D: 'rgba(0,0,0,0.35)' });

export default {
  id: 'snakepit',
  title: 'SNAKE PIT',
  hook: 'Send a 🌹 = drop a wall in Colin\'s pit',
  howTo: ['Arrows / WASD steer · SPACE phases through a wall', 'Gifts drop walls with YOUR name · 100+ = rival snake', 'Taps = little blocks · ❤️ gift = golden food + shield'],
  durationMs: 150_000,

  create(ctx) {
    let lives = LIVES;
    let inv = 0;
    let shield = false;
    let t = 0;
    let ended = false;
    let score = 0;
    let likeAcc = 0;
    let tapCd = 0;
    let ambientCd = 4;
    let tickAcc = 0;
    let phaseT = 0; // > 0 while phase is armed
    let phaseCd = 0;
    let phasedId = null;
    let phaseGrace = 0;
    let lastHitBy = null;
    let nextId = 1;
    let snake = [];
    let dir = { x: 1, y: 0 };
    let queued = null;
    let grow = 0;
    const walls = []; // { x,y,id,user,tier,life,max,label }
    const rivals = []; // { id, cells:[{x,y}], dir, acc, life, user, tier }
    const foods = []; // { x,y,gold,user,tier }
    const booms = [];
    const board = new Map();

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };
    const boom = (x, y, col, size = 90) => {
      booms.push({ x, y, age: 0, col, size });
      if (booms.length > 24) booms.shift();
    };

    const head = () => snake[0];
    const wallAt = (x, y) => walls.find((w) => w.x === x && w.y === y);
    const snakeAt = (x, y, skipTail = false) => {
      const n = skipTail ? snake.length - 1 : snake.length;
      for (let i = 0; i < n; i++) if (snake[i].x === x && snake[i].y === y) return true;
      return false;
    };
    const rivalAt = (x, y) => rivals.find((r) => r.cells.some((c) => c.x === x && c.y === y));
    const foodAt = (x, y) => foods.findIndex((f) => f.x === x && f.y === y);
    const isFree = (x, y) => !wallAt(x, y) && !snakeAt(x, y) && !rivalAt(x, y) && foodAt(x, y) < 0;

    function newSnake(len, x, y) {
      snake = [];
      for (let i = 0; i < len; i++) snake.push({ x: x - i, y });
      dir = { x: 1, y: 0 };
      queued = null;
      grow = 0;
    }
    newSnake(START_LEN, 8, Math.floor(GH / 2));

    function spawnFood(gold = false, e = null) {
      for (let n = 0; n < 80; n++) {
        const x = Math.floor(Math.random() * GW);
        const y = Math.floor(Math.random() * GH);
        if (!isFree(x, y)) continue;
        if (gold && head() && cellDist(x, y, head().x, head().y) < 3) continue;
        foods.push({ x, y, gold, user: e?.user || null, tier: e?.tier || null });
        return true;
      }
      return false;
    }
    const plainFoods = () => foods.filter((f) => !f.gold).length;
    const topUpFood = () => {
      while (plainFoods() < FOOD_COUNT && spawnFood()) { /* keep 2-3 on the board */ }
    };
    topUpFood();

    function dropWall(user, tier, len, life, labeled) {
      if (walls.length + len > MAX_WALL_BLOCKS) {
        // drop the oldest blocks to make room: a gift flood can never lag the page
        const over = walls.length + len - MAX_WALL_BLOCKS;
        walls.sort((a, b) => b.life - a.life);
        walls.splice(0, Math.min(over, walls.length));
      }
      const cells = placeWall({ len, head: head(), free: isFree });
      if (!cells) return null;
      const id = nextId++;
      cells.forEach((c, i) => walls.push({ x: c.x, y: c.y, id, user, tier, life, max: life, label: labeled && i === Math.floor(cells.length / 2) }));
      return cells;
    }

    function spawnRival(e, len) {
      if (rivals.length >= MAX_RIVALS) rivals.shift();
      for (let n = 0; n < 60; n++) {
        const x = 2 + Math.floor(Math.random() * (GW - 4));
        const y = Math.floor(Math.random() * GH);
        const cells = [];
        let ok = true;
        for (let i = 0; i < 3 && ok; i++) {
          const c = { x: x - i, y };
          if (!isFree(c.x, c.y) || cellDist(c.x, c.y, head().x, head().y) <= SAFE_DIST + 1) ok = false;
          cells.push(c);
        }
        if (!ok) continue;
        rivals.push({ id: nextId++, cells, want: len, dir: { x: 1, y: 0 }, acc: 0, life: RIVAL_LIFE_S, user: e.user, tier: e.tier });
        boom(cx(x), cy(y), tierColor(e.tier), 140);
        return true;
      }
      return false;
    }

    function respawn() {
      const dirsOk = [];
      for (let n = 0; n < 200; n++) {
        const x = 3 + Math.floor(Math.random() * (GW - 8));
        const y = 1 + Math.floor(Math.random() * (GH - 2));
        let clear = true;
        for (let dx = -5; dx <= 6 && clear; dx++) {
          for (let dy = -2; dy <= 2 && clear; dy++) {
            const px = x + dx;
            const py = y + dy;
            if (px < 0 || px >= GW) continue;
            if (wallAt(px, py) || rivalAt(px, py)) clear = false;
          }
        }
        if (clear) dirsOk.push({ x, y });
        if (dirsOk.length) break;
      }
      const spot = dirsOk[0];
      if (!spot) {
        // nowhere clear: wipe the walls near the middle so Colin always has room
        for (let i = walls.length - 1; i >= 0; i--) if (cellDist(walls[i].x, walls[i].y, 6, 11) <= 6) walls.splice(i, 1);
        newSnake(RESPAWN_LEN, 6, 11);
      } else newSnake(RESPAWN_LEN, spot.x, spot.y);
      for (let i = foods.length - 1; i >= 0; i--) if (snakeAt(foods[i].x, foods[i].y)) foods.splice(i, 1);
      topUpFood();
      inv = INVULN_S;
    }

    function lose(user, big) {
      if (ended) return;
      lives -= 1;
      if (user) {
        lastHitBy = user;
        const r = board.get(user);
        if (r) r.hits += 1;
      }
      const h = head();
      boom(cx(h.x), cy(h.y), COLORS.red, big ? 220 : 140);
      ctx.fx.burst(cx(h.x), cy(h.y), COLORS.red, big ? 60 : 28, big ? 700 : 450);
      ctx.fx.shake(big ? 1.2 : 0.7);
      ctx.fx.flash(COLORS.red, big ? 0.6 : 0.35);
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({
          winner: 'chat',
          title: 'CHAT FILLED THE PIT',
          sub: `finished off by ${lastHitBy || mvp || 'the pit'} · length ${snake.length}`,
          mvp,
        });
        return;
      }
      respawn();
    }

    function hurt(user, id) {
      // a wall/rival/self hit: phase, shield, then a life
      if (inv > 0) return false;
      if (id != null && (phaseT > 0 || (phaseGrace > 0 && phasedId === id))) {
        if (phaseT > 0) {
          phaseT = 0;
          phaseGrace = 0.9;
          phasedId = id;
          phaseCd = PHASE_CD_S;
          ctx.fx.popText(cx(head().x), cy(head().y) - 60, 'PHASE!', COLORS.cyan, 52);
          ctx.fx.burst(cx(head().x), cy(head().y), COLORS.cyan, 22, 380);
        }
        return false;
      }
      if (shield) {
        shield = false;
        inv = 0.8;
        ctx.fx.burst(cx(head().x), cy(head().y), COLORS.cyan, 30, 500);
        ctx.fx.popText(cx(head().x), cy(head().y) - 70, 'SHIELD!', COLORS.cyan, 56);
        return false;
      }
      lose(user, false);
      return true;
    }

    function step() {
      const nd = queued && canTurn(dir, queued) ? queued : dir;
      queued = null;
      dir = nd;
      const h = head();
      const n = stepWrap(h.x, h.y, dir);
      // collisions (checked before moving; the tail cell is free if we are not growing)
      const w = wallAt(n.x, n.y);
      const rv = rivalAt(n.x, n.y);
      const selfHit = snakeAt(n.x, n.y, grow <= 0);
      if (w && hurt(w.user, w.id)) return;
      if (rv && hurt(rv.user, rv.id)) return;
      if (selfHit && inv <= 0 && hurt(null, null)) return;
      snake.unshift(n);
      if (grow > 0) grow -= 1;
      else snake.pop();
      const fi = foodAt(n.x, n.y);
      if (fi >= 0) {
        const f = foods.splice(fi, 1)[0];
        if (f.gold) {
          grow += GOLD_GROW;
          score += 50;
          ctx.fx.popText(cx(n.x), cy(n.y) - 60, `+50 ${f.user || 'GOLD'}`, COLORS.gold, 46);
          ctx.fx.burst(cx(n.x), cy(n.y), COLORS.gold, 26, 420);
        } else {
          grow += FOOD_GROW;
          score += 10;
          ctx.fx.popText(cx(n.x), cy(n.y) - 50, '+10', COLORS.gold, 36);
          ctx.fx.burst(cx(n.x), cy(n.y), '#ff3b6b', 10, 260);
        }
        topUpFood();
      }
      if (snake.length >= WIN_LEN && !ended) {
        ended = true;
        ctx.end({ winner: 'colin', title: 'COLIN OWNS THE PIT', sub: `length ${WIN_LEN} reached · score ${score}`, mvp: topGifter() });
      }
    }

    function moveRival(r) {
      const cands = [r.dir];
      const turns = [{ x: r.dir.y, y: r.dir.x }, { x: -r.dir.y, y: -r.dir.x }];
      if (Math.random() < 0.3) cands.unshift(turns[Math.floor(Math.random() * 2)]);
      else cands.push(...turns);
      for (const d of cands) {
        const n = stepWrap(r.cells[0].x, r.cells[0].y, d);
        if (wallAt(n.x, n.y) || snakeAt(n.x, n.y) || rivals.some((o) => o.cells.some((c) => c.x === n.x && c.y === n.y))) continue;
        r.dir = d;
        r.cells.unshift(n);
        if (r.cells.length > r.want) r.cells.pop();
        const fi = foodAt(n.x, n.y);
        if (fi >= 0 && !foods[fi].gold) {
          foods.splice(fi, 1); // rivals steal plain food; it respawns
          topUpFood();
        }
        return;
      }
    }

    const topGifter = () => {
      let top = null;
      for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
      return top ? top.user : null;
    };

    return {
      onEvent(e) {
        if (ended) return;
        if (e.type === 'like') {
          likeAcc = Math.min(60, likeAcc + (e.count || 1));
          return;
        }
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        const r = rec(e);
        r.diamonds += e.delta;
        const col = tierColor(e.tier);
        if (isHeartGift(e.gift)) {
          if (foods.filter((f) => f.gold).length >= MAX_GOLD) {
            const i = foods.findIndex((f) => f.gold);
            foods.splice(i, 1);
          }
          spawnFood(true, e);
          shield = true;
          ctx.fx.popText(W / 2, ARENA.y + 260, `❤️ ${e.user} gave Colin a shield + gold food`, col, 42);
          return;
        }
        const p = wallPlan(e.delta);
        let placed = 0;
        for (let i = 0; i < p.walls; i++) if (dropWall(e.user, e.tier, p.len, WALL_LIFE_S, true)) placed += 1;
        if (p.rival) {
          spawnRival(e, p.rival);
          ctx.fx.popText(W / 2, ARENA.y + 330, 'RIVAL SNAKE!', COLORS.red, 54);
        }
        ctx.fx.popText(W / 2, ARENA.y + 260, `🧱 ${e.user} +${e.delta}💎`, col, 46);
        if (placed) ctx.fx.shake(0.15);
      },

      onBreak(e) {
        if (ended) return;
        // Colin loses a life, and the whale's name floods the pit with walls and two rivals.
        const user = e?.user || null;
        if (user) rec(e);
        lose(user, true);
        if (ended) return;
        inv = 2.5;
        for (let i = 0; i < 6; i++) dropWall(user, e?.tier, 9, WALL_LIFE_S, true);
        spawnRival({ user, tier: e?.tier }, 12);
        spawnRival({ user, tier: e?.tier }, 12);
        ctx.fx.popText(W / 2, ARENA.y + 330, `${user || 'WHALE'} FLOODS THE PIT`, COLORS.red, 52);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        phaseCd = Math.max(0, phaseCd - dt);
        phaseGrace = Math.max(0, phaseGrace - dt);
        tapCd = Math.max(0, tapCd - dt);
        if (phaseT > 0) {
          phaseT -= dt;
          if (phaseT <= 0) phaseCd = Math.max(phaseCd, PHASE_MISS_CD_S);
        }

        // input: fresh presses first, held keys as fallback; one buffered turn
        const k = ctx.keys;
        let turn = null;
        for (const code of DIR_KEYS) if (ctx.pressed(code)) turn = DIRS[code];
        if (!turn) for (const code of DIR_KEYS) if (k.has(code) && canTurn(dir, DIRS[code]) && (DIRS[code].x !== dir.x || DIRS[code].y !== dir.y)) turn = DIRS[code];
        if (turn && canTurn(queued || dir, turn)) queued = turn;
        if (ctx.pressed('Space') && phaseCd <= 0 && phaseT <= 0) {
          phaseT = PHASE_WINDOW_S;
          ctx.fx.popText(cx(head().x), cy(head().y) - 60, 'PHASE READY', COLORS.cyan, 40);
        }

        // walls fade out
        for (let i = walls.length - 1; i >= 0; i--) {
          walls[i].life -= dt;
          if (walls[i].life <= 0) walls.splice(i, 1);
        }
        for (let i = rivals.length - 1; i >= 0; i--) {
          const r = rivals[i];
          r.life -= dt;
          if (r.life <= 0) {
            boom(cx(r.cells[0].x), cy(r.cells[0].y), tierColor(r.tier), 120);
            rivals.splice(i, 1);
            continue;
          }
          r.acc += dt;
          if (r.acc >= 0.24) {
            r.acc = 0;
            moveRival(r);
          }
        }

        // taps: one small block per few likes, throttled
        if (tapCd <= 0 && blocksFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_BLOCK;
          tapCd = TAP_MIN_GAP_S;
          dropWall(null, null, 1, TAP_LIFE_S, false);
        }
        // ambient: a small neutral block now and then so a quiet pit still moves
        ambientCd -= dt;
        if (ambientCd <= 0) {
          ambientCd = rand(4, 7);
          dropWall(null, null, 2, 8, false);
        }

        tickAcc += dt;
        const ts = tickSeconds(t, snake.length);
        let guard = 0;
        while (tickAcc >= ts && !ended && guard++ < 4) {
          tickAcc -= ts;
          step();
        }
        if (guard >= 4) tickAcc = 0;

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

        g.fillStyle = '#05030f';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        // neon pit floor
        g.fillStyle = '#0a0620';
        g.fillRect(OX, OY, GW * CELL, GH * CELL);
        g.strokeStyle = 'rgba(80,60,200,0.22)';
        g.lineWidth = 1;
        g.beginPath();
        for (let i = 0; i <= GW; i++) { g.moveTo(OX + i * CELL, OY); g.lineTo(OX + i * CELL, OY + GH * CELL); }
        for (let j = 0; j <= GH; j++) { g.moveTo(OX, OY + j * CELL); g.lineTo(OX + GW * CELL, OY + j * CELL); }
        g.stroke();
        g.strokeStyle = Math.floor(t * 3) % 2 ? '#22e6ff' : '#ff2d95';
        g.lineWidth = 4;
        g.strokeRect(OX + 2, OY + 2, GW * CELL - 4, GH * CELL - 4);

        // walls
        for (const w of walls) {
          const col = w.user ? tierColor(w.tier) : '#7d6bd6';
          const fade = Math.min(1, w.life / 2); // blink out in the last 2s
          g.globalAlpha = w.life < 2 && Math.floor(w.life * 10) % 2 ? 0.35 : 0.35 + 0.65 * fade;
          sprite(g, 'brick', brickPal(col), cx(w.x), cy(w.y), CELL - 2);
        }
        g.globalAlpha = 1;
        for (const w of walls) {
          if (w.label && w.user) text(g, w.user, clamp(cx(w.x), 170, W - 170), cy(w.y) - CELL * 0.75, { size: 28, color: tierColor(w.tier), stroke: '#000', maxW: 320 });
        }

        // food
        for (const f of foods) {
          const pulse = 1 + 0.1 * Math.sin(t * 8);
          if (f.gold) {
            g.save();
            g.shadowColor = COLORS.gold;
            g.shadowBlur = 24;
            sprite(g, 'gold', GOLD_PAL, cx(f.x), cy(f.y), (CELL + 6) * pulse);
            g.restore();
            if (f.user) text(g, f.user, clamp(cx(f.x), 170, W - 170), cy(f.y) - 38, { size: 28, color: tierColor(f.tier), stroke: '#000', maxW: 320 });
          } else sprite(g, 'food', FOOD_PAL, cx(f.x), cy(f.y), (CELL - 6) * pulse);
        }

        // rival snakes
        for (const r of rivals) {
          const col = tierColor(r.tier);
          const fade = r.life < 3 && Math.floor(r.life * 8) % 2 ? 0.4 : 1;
          g.globalAlpha = fade;
          r.cells.forEach((c, i) => {
            g.fillStyle = i === 0 ? '#ff2d4d' : i % 2 ? '#7a1030' : '#a01a42';
            g.fillRect(cx(c.x) - CELL / 2 + 3, cy(c.y) - CELL / 2 + 3, CELL - 6, CELL - 6);
          });
          const h0 = r.cells[0];
          g.fillStyle = '#fff';
          g.fillRect(cx(h0.x) - 12, cy(h0.y) - 10, 8, 8);
          g.fillRect(cx(h0.x) + 4, cy(h0.y) - 10, 8, 8);
          g.fillStyle = col;
          g.fillRect(cx(h0.x) - CELL / 2 + 3, cy(h0.y) + CELL / 2 - 9, CELL - 6, 6);
          g.globalAlpha = 1;
          text(g, r.user || 'RIVAL', clamp(cx(h0.x), 170, W - 170), cy(h0.y) - 40, { size: 30, color: col, stroke: '#000', maxW: 320 });
        }

        // Colin's snake: teal at the neck fading into a glowing magenta tail
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          const n = snake.length;
          for (let i = n - 1; i >= 1; i--) {
            const k = i / Math.max(1, n - 1);
            const c = snake[i];
            const r = Math.round(40 + k * 215);
            const gr = Math.round(230 - k * 190);
            const b = Math.round(255 - k * 60);
            g.save();
            if (i > n - 6) {
              g.shadowColor = '#ff2d95';
              g.shadowBlur = 22;
            }
            g.fillStyle = `rgb(${r},${gr},${b})`;
            const pad = i > n - 4 ? 8 : 4;
            g.fillRect(cx(c.x) - CELL / 2 + pad, cy(c.y) - CELL / 2 + pad, CELL - pad * 2, CELL - pad * 2);
            g.restore();
          }
          const h0 = head();
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 6;
            g.setLineDash([12, 10]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(cx(h0.x), cy(h0.y), 50, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
          if (phaseT > 0) {
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 4;
            g.strokeRect(cx(h0.x) - 34, cy(h0.y) - 34, 68, 68);
          }
          drawColin(g, cx(h0.x), cy(h0.y), 64, inv > 0.8 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
        }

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

        // arcade HUD
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          drawColin(g, 44 + i * 58, ARENA.y + 46, 44, 'ok', t * 1000, false);
        }
        g.globalAlpha = 1;
        text(g, `LEN ${snake.length}/${WIN_LEN}`, 270, ARENA.y + 46, { size: 34, color: '#fff', align: 'left' });
        text(g, `SCORE ${String(score).padStart(5, '0')}`, W - 40, ARENA.y + 46, { size: 34, align: 'right', color: '#fff' });
        const phaseTxt = phaseT > 0 ? 'PHASE ON' : phaseCd > 0 ? `PHASE ${Math.ceil(phaseCd)}s` : 'PHASE: SPACE';
        text(g, phaseTxt, 560, ARENA.y + 46, { size: 30, color: phaseT > 0 || phaseCd <= 0 ? COLORS.cyan : '#8a84a8', align: 'left' });
        if (shield) text(g, 'SHIELD', 560, ARENA.y + 86, { size: 28, color: COLORS.cyan, glow: COLORS.cyan, align: 'left' });
        g.restore();
      },

      timeUp() {
        ended = true;
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED THE PIT',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · length ${snake.length} · score ${score}`,
          mvp: topGifter(),
        };
      },
    };
  },
};
