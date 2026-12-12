// BLOCK DROP: a falling-block puzzle. Colin stacks pieces in a 10-wide well. Small gifts PICK his next
// piece (an awkward S/Z shape labeled with the gifter's @name). 30+ diamonds push labeled junk rows up
// from the bottom. 100+ also speeds the fall for 10s. Taps nudge gravity faster (decays back). Heart
// gifts delete the bottom row. Chat wins if the stack tops out; Colin wins by surviving or clearing 15 lines.
// No randomness decides any gift's effect (only which column a junk row's gap sits in).

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, panel, text } from '../draw.js';

export const COLS = 10;
export const ROWS = 20;
export const CELL = 46;
export const WELL_X = (W - COLS * CELL) / 2; // 310
export const WELL_Y = ARENA.y + 62;
export const LINES_TO_WIN = 15;
export const MAX_JUNK_ROWS = 4;
export const JUNK_PER_ROWS = 30; // diamonds per junk row
export const SURGE_S = 10;
export const SURGE_MULT = 2.2;
export const LIKES_PER_STEP = 6;
export const STEP_MIN_GAP_S = 0.2; // throttle on tap-driven speedups
export const BOOST_PER_STEP = 0.12;
export const BOOST_MAX = 1.2;
export const BOOST_DECAY = 0.25; // per second
export const LOCK_DELAY_S = 0.45;
export const MAX_PICKS = 4; // queued forced pieces
export const MAX_FEED = 4;

// ---------- pieces (own shape table; internal letters are never shown) ----------
const BASE = {
  I: { n: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]], color: '#22e6ff' },
  O: { n: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]], color: '#ffd84a' },
  T: { n: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]], color: '#c05cff' },
  S: { n: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]], color: '#47ff8a' },
  Z: { n: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]], color: '#ff4d6d' },
  J: { n: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]], color: '#4d8dff' },
  L: { n: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]], color: '#ff9a2e' },
};
export const PIECE_TYPES = Object.keys(BASE);
export const pieceColor = (type) => BASE[type].color;

/** Cells of a piece in rotation `rot` (0-3), as [x, y] pairs inside its box. */
export function pieceCells(type, rot = 0) {
  const { n, cells } = BASE[type];
  let c = cells.map(([x, y]) => [x, y]);
  for (let r = 0; r < ((rot % 4) + 4) % 4; r++) c = c.map(([x, y]) => [n - 1 - y, x]);
  return c;
}

export const newGrid = () => Array.from({ length: ROWS }, () => new Array(COLS).fill(null));

/** True if the piece would overlap a wall, the floor or a locked cell. Cells above the well are fine. */
export function collides(grid, type, rot, px, py) {
  for (const [cx, cy] of pieceCells(type, rot)) {
    const x = px + cx;
    const y = py + cy;
    if (x < 0 || x >= COLS || y >= ROWS) return true;
    if (y >= 0 && grid[y][x]) return true;
  }
  return false;
}

/** Remove full rows in place; returns how many were cleared. */
export function clearFullRows(grid) {
  let n = 0;
  for (let y = ROWS - 1; y >= 0; y--) {
    if (grid[y].every(Boolean)) {
      grid.splice(y, 1);
      grid.unshift(new Array(COLS).fill(null));
      n += 1;
      y += 1;
    }
  }
  return n;
}

/** Heart gift: delete the bottom row (whatever is in it). */
export function clearBottomRow(grid) {
  grid.splice(ROWS - 1, 1);
  grid.unshift(new Array(COLS).fill(null));
}

/**
 * Push `rows` junk rows up from the bottom, each with one gap. `holes` = gap column per row.
 * Returns true if something got pushed off the top (stack overflow).
 */
export function pushJunk(grid, rows, label, tier, holes = []) {
  let overflow = false;
  for (let i = 0; i < rows; i++) {
    if (grid[0].some(Boolean)) overflow = true;
    grid.shift();
    const hole = holes[i] ?? ((i * 3 + 4) % COLS);
    grid.push(Array.from({ length: COLS }, (_, x) => (x === hole ? null : { c: '#6b6a80', junk: true, label, tier })));
  }
  return overflow;
}

/** What one gift event does. Pure: same input -> same effect. */
export function planGift(delta, heart = false) {
  const d = Math.max(1, delta | 0);
  if (heart) return { kind: 'heart', rows: 0, surgeS: 0, pick: false };
  if (d < JUNK_PER_ROWS) return { kind: 'pick', rows: 0, surgeS: 0, pick: true };
  const rows = Math.min(MAX_JUNK_ROWS, Math.floor(d / JUNK_PER_ROWS));
  if (d >= 100) return { kind: 'surge', rows, surgeS: SURGE_S, pick: false };
  return { kind: 'junk', rows, surgeS: 0, pick: false };
}

/** The awkward piece a small gift forces. Alternates S, Z, S, Z... by pick count. */
export const awkwardPiece = (n) => (n % 2 === 0 ? 'S' : 'Z');

/** Seconds per row of fall. Slowly ramps with time; taps and surge divide it. */
export function gravityInterval(t, boost = 0, surge = false) {
  const base = Math.max(0.35, 0.85 - t * 0.003);
  return Math.max(0.08, base / (1 + Math.max(0, boost)) / (surge ? SURGE_MULT : 1));
}

export const boostFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_STEP);

export const lineScore = (n) => [0, 100, 300, 500, 800][clamp(n, 0, 4)];

/** Who hurt Colin most (junk rows + picks), tie -> biggest gifter. board: Map(user -> {diamonds, impact}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.impact > best.r.impact || (r.impact === best.r.impact && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

const rand = (a, b) => a + Math.random() * (b - a);

function makeBag() {
  const bag = PIECE_TYPES.slice();
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export default {
  id: 'blockdrop',
  title: 'BLOCK DROP',
  hook: 'Send a 🌹 = pick Colin\'s next piece',
  howTo: ['← → move · ↑ turn · ↓ soft drop · SPACE slam', 'Small gift = YOUR awkward piece · 30+ = junk rows', 'Taps = faster · ❤️ gift = bottom row deleted'],
  durationMs: 150_000,

  create(ctx) {
    const grid = newGrid();
    let bag = [];
    const draw7 = () => {
      if (!bag.length) bag = makeBag();
      return bag.pop();
    };
    let next = { type: draw7(), user: null, tier: null };
    const picks = []; // queued forced pieces beyond the next box
    let pickCount = 0;
    let piece = null; // { type, rot, x, y, user, tier }
    let fall = 0;
    let lockT = 0;
    let lockResets = 0;
    let t = 0;
    let ended = false;
    let score = 0;
    let lines = 0;
    let boost = 0;
    let likeAcc = 0;
    let stepCd = 0;
    let surge = 0;
    let surgeUser = null;
    let surgeTier = null;
    let lastJunkBy = null;
    const hold = { ArrowLeft: -1, ArrowRight: -1 };
    const board = new Map();
    const feed = []; // recent gift lines for the left panel
    const sweeps = []; // line-clear flashes { y, age, col }
    const deco = Array.from({ length: 14 }, () => ({ x: rand(0, W), y: rand(ARENA.y, ARENA.y + ARENA.h), s: rand(24, 60), v: rand(10, 30), type: PIECE_TYPES[Math.floor(Math.random() * 7)], rot: Math.floor(Math.random() * 4) }));

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, impact: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };
    const addFeed = (str, col) => {
      feed.unshift({ str, col });
      if (feed.length > MAX_FEED) feed.pop();
    };

    function spawn() {
      const n = next;
      next = picks.length ? picks.shift() : { type: draw7(), user: null, tier: null };
      const cells = pieceCells(n.type, 0);
      const minY = Math.min(...cells.map((c) => c[1]));
      const maxX = Math.max(...cells.map((c) => c[0]));
      const minX = Math.min(...cells.map((c) => c[0]));
      piece = { type: n.type, rot: 0, x: Math.floor((COLS - (maxX - minX + 1)) / 2) - minX, y: -minY, user: n.user, tier: n.tier };
      fall = 0;
      lockT = 0;
      lockResets = 0;
      if (collides(grid, piece.type, piece.rot, piece.x, piece.y)) topOut(n.user || lastJunkBy);
    }

    function topOut(user) {
      if (ended) return;
      ended = true;
      ctx.fx.shake(1);
      ctx.fx.flash(COLORS.red, 0.5);
      const mvp = pickMvp(board) || user || null;
      ctx.end({ winner: 'chat', title: 'THE STACK TOPPED OUT', sub: `${user || mvp || 'chat'} buried Colin · ${lines} lines · score ${score}`, mvp });
    }

    function lockPiece() {
      for (const [cx, cy] of pieceCells(piece.type, piece.rot)) {
        const x = piece.x + cx;
        const y = piece.y + cy;
        if (y < 0) {
          topOut(piece.user || lastJunkBy);
          return;
        }
        grid[y][x] = { c: pieceColor(piece.type), junk: false };
      }
      // rows that are full right now (for the flash) before they are removed
      const full = [];
      for (let y = 0; y < ROWS; y++) if (grid[y].every(Boolean)) full.push(y);
      const n = clearFullRows(grid);
      if (n) {
        lines += n;
        score += lineScore(n) * (1 + Math.floor(lines / 5));
        for (const y of full.slice(0, 4)) {
          sweeps.push({ y: WELL_Y + y * CELL, age: 0 });
          ctx.fx.burst(W / 2, WELL_Y + y * CELL + CELL / 2, '#ffffff', 16, 420);
        }
        if (sweeps.length > 12) sweeps.splice(0, sweeps.length - 12);
        ctx.fx.popText(W / 2, WELL_Y + (full[0] ?? 10) * CELL, n >= 4 ? 'QUAD CLEAR!' : `${n} LINE${n > 1 ? 'S' : ''}!`, COLORS.gold, n >= 4 ? 64 : 48);
        if (lines >= LINES_TO_WIN && !ended) {
          ended = true;
          ctx.end({ winner: 'colin', title: 'COLIN CLEARED THE WELL', sub: `${LINES_TO_WIN} lines · score ${score}`, mvp: pickMvp(board) });
          return;
        }
      } else score += 10;
      spawn();
    }

    const tryMove = (dx, dy) => {
      if (collides(grid, piece.type, piece.rot, piece.x + dx, piece.y + dy)) return false;
      piece.x += dx;
      piece.y += dy;
      return true;
    };
    const touch = () => {
      if (lockResets < 10) {
        lockT = 0;
        lockResets += 1;
      }
    };
    function rotate() {
      const rot = (piece.rot + 1) % 4;
      for (const k of [0, -1, 1, -2, 2]) {
        if (!collides(grid, piece.type, rot, piece.x + k, piece.y)) {
          piece.rot = rot;
          piece.x += k;
          touch();
          return;
        }
      }
    }
    function hardDrop() {
      let d = 0;
      while (tryMove(0, 1)) d += 1;
      score += d * 2;
      ctx.fx.burst(WELL_X + (piece.x + 1.5) * CELL, WELL_Y + (piece.y + 2) * CELL, '#ffffff', 6, 200);
      lockPiece();
    }

    function afterPush(overflow, user) {
      if (!piece) return;
      let tries = 0;
      while (collides(grid, piece.type, piece.rot, piece.x, piece.y) && tries < MAX_JUNK_ROWS + 1) {
        piece.y -= 1;
        tries += 1;
      }
      const stuck = collides(grid, piece.type, piece.rot, piece.x, piece.y) || pieceCells(piece.type, piece.rot).some(([, cy]) => piece.y + cy < 0);
      if (overflow || stuck) topOut(user);
    }

    function dropJunk(rows, e) {
      const holes = Array.from({ length: rows }, () => Math.floor(Math.random() * COLS));
      const over = pushJunk(grid, rows, e.user, e.tier, holes);
      lastJunkBy = e.user;
      const r = rec(e);
      r.impact += rows;
      ctx.fx.shake(0.4 + rows * 0.15);
      ctx.fx.burst(W / 2, WELL_Y + (ROWS - 1) * CELL, tierColor(e.tier), 14 + rows * 6, 380);
      afterPush(over, e.user);
    }

    spawn();

    return {
      onEvent(e) {
        if (ended) return;
        if (e.type === 'like') {
          likeAcc = Math.min(100, likeAcc + (e.count || 1));
          return;
        }
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        const r = rec(e);
        r.diamonds += e.delta;
        const col = tierColor(e.tier);
        const plan = planGift(e.delta, isHeartGift(e.gift));
        if (plan.kind === 'heart') {
          clearBottomRow(grid);
          if (piece) afterPush(false, e.user);
          ctx.fx.burst(W / 2, WELL_Y + (ROWS - 1) * CELL, COLORS.pink || '#ff2d95', 22, 450);
          ctx.fx.popText(W / 2, WELL_Y + (ROWS - 2) * CELL, `❤️ ${e.user} cleared a row`, col, 44);
          sweeps.push({ y: WELL_Y + (ROWS - 1) * CELL, age: 0 });
          addFeed(`❤️ ${e.user} deleted a row`, col);
          return;
        }
        if (plan.pick) {
          const type = awkwardPiece(pickCount++);
          const forced = { type, user: e.user, tier: e.tier };
          if (!next.user) next = forced; // replaces the next box right now
          else if (picks.length < MAX_PICKS) picks.push(forced);
          r.impact += 1;
          ctx.fx.popText(W / 2, ARENA.y + 250, `${e.user} picked Colin's next piece`, col, 42);
          addFeed(`${e.user} picked a piece`, col);
          return;
        }
        dropJunk(plan.rows, e);
        if (ended) return;
        if (plan.surgeS) {
          surge = plan.surgeS;
          surgeUser = e.user;
          surgeTier = e.tier;
          ctx.fx.flash(COLORS.red, 0.3);
          ctx.fx.popText(W / 2, ARENA.y + 250, `${e.user} SPEED SURGE!`, COLORS.red, 54);
        } else ctx.fx.popText(W / 2, ARENA.y + 250, `${e.user} +${plan.rows} junk row${plan.rows > 1 ? 's' : ''}`, col, 44);
        addFeed(`${e.user} +${plan.rows} junk${plan.surgeS ? ' + SURGE' : ''}`, col);
      },

      onBreak(e) {
        if (ended) return;
        const user = e?.user || null;
        const ev = { user, tier: e?.tier };
        if (user) rec(ev);
        ctx.fx.flash(COLORS.red, 0.6);
        ctx.fx.shake(1.2);
        dropJunk(MAX_JUNK_ROWS, ev);
        if (ended) return;
        surge = SURGE_S;
        surgeUser = user;
        surgeTier = e?.tier;
        ctx.fx.popText(W / 2, ARENA.y + 250, `${user || 'A WHALE'} FLOODS THE WELL!`, COLORS.red, 56);
        addFeed(`${user || 'whale'} FLOOD: ${MAX_JUNK_ROWS} rows + SURGE`, tierColor(e?.tier));
      },

      update(dt) {
        if (ended) return;
        t += dt;
        surge = Math.max(0, surge - dt);
        stepCd = Math.max(0, stepCd - dt);
        boost = Math.max(0, boost - BOOST_DECAY * dt);
        for (const d of deco) {
          d.y += d.v * dt;
          if (d.y > ARENA.y + ARENA.h + 80) { d.y = ARENA.y - 80; d.x = rand(0, W); }
        }
        for (let i = sweeps.length - 1; i >= 0; i--) {
          sweeps[i].age += dt;
          if (sweeps[i].age > 0.4) sweeps.splice(i, 1);
        }
        if (stepCd <= 0 && boostFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_STEP;
          stepCd = STEP_MIN_GAP_S;
          boost = Math.min(BOOST_MAX, boost + BOOST_PER_STEP);
        }
        if (!piece) return;

        const k = ctx.keys;
        for (const code of ['ArrowLeft', 'ArrowRight']) {
          const dir = code === 'ArrowLeft' ? -1 : 1;
          const p = ctx.pressed(code);
          if (p) {
            if (tryMove(dir, 0)) touch();
            hold[code] = 0.17;
          } else if (k.has(code)) {
            if (hold[code] < 0) {
              if (tryMove(dir, 0)) touch();
              hold[code] = 0.17;
            } else {
              hold[code] -= dt;
              if (hold[code] <= 0) {
                if (tryMove(dir, 0)) touch();
                hold[code] = 0.05;
              }
            }
          } else hold[code] = -1;
        }
        if (ctx.pressed('ArrowUp')) rotate();
        if (ctx.pressed('Space')) {
          hardDrop();
          return;
        }

        const soft = k.has('ArrowDown');
        const interval = Math.min(gravityInterval(t, boost, surge > 0), soft ? 0.05 : 9);
        fall += dt;
        while (fall >= interval) {
          if (tryMove(0, 1)) {
            fall -= interval;
            if (soft) score += 1;
          } else {
            fall = 0;
            break;
          }
        }
        if (collides(grid, piece.type, piece.rot, piece.x, piece.y + 1)) {
          lockT += dt * (soft ? 3 : 1);
          if (lockT >= LOCK_DELAY_S) lockPiece();
        } else lockT = 0;
      },

      draw(g) {
        g.save();
        g.beginPath();
        g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        g.clip();
        g.fillStyle = '#05040d';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);

        // drifting outlined shapes (ambient motion)
        g.save();
        g.globalAlpha = 0.12;
        for (const d of deco) {
          g.strokeStyle = pieceColor(d.type);
          g.lineWidth = 3;
          for (const [cx, cy] of pieceCells(d.type, d.rot)) g.strokeRect(d.x + cx * d.s, d.y + cy * d.s, d.s - 4, d.s - 4);
        }
        g.restore();

        const hot = surge > 0;
        const cell = (x, y, color, alpha = 1, junk = false) => {
          const px = WELL_X + x * CELL;
          const py = WELL_Y + y * CELL;
          g.globalAlpha = alpha;
          g.fillStyle = junk ? 'rgba(80,78,100,0.55)' : 'rgba(10,8,24,0.85)';
          g.fillRect(px + 2, py + 2, CELL - 4, CELL - 4);
          g.strokeStyle = color;
          g.lineWidth = 4;
          g.strokeRect(px + 4, py + 4, CELL - 8, CELL - 8);
          if (!junk) {
            g.fillStyle = color;
            g.globalAlpha = alpha * 0.35;
            g.fillRect(px + 12, py + 12, CELL - 24, CELL - 24);
          }
          g.globalAlpha = 1;
        };

        // well
        panel(g, WELL_X - 14, WELL_Y - 14, COLS * CELL + 28, ROWS * CELL + 28, { fill: 'rgba(8,6,20,0.92)', border: hot ? (Math.floor(t * 8) % 2 ? '#ff4d4d' : '#ffd84a') : 'rgba(34,230,255,0.55)', r: 18, lw: 5 });
        g.strokeStyle = 'rgba(255,255,255,0.06)';
        g.lineWidth = 1;
        for (let x = 1; x < COLS; x++) {
          g.beginPath();
          g.moveTo(WELL_X + x * CELL, WELL_Y);
          g.lineTo(WELL_X + x * CELL, WELL_Y + ROWS * CELL);
          g.stroke();
        }
        for (let y = 1; y < ROWS; y++) {
          g.beginPath();
          g.moveTo(WELL_X, WELL_Y + y * CELL);
          g.lineTo(WELL_X + COLS * CELL, WELL_Y + y * CELL);
          g.stroke();
        }
        for (let y = 0; y < ROWS; y++) {
          let label = null;
          let ltier = null;
          for (let x = 0; x < COLS; x++) {
            const c = grid[y][x];
            if (!c) continue;
            cell(x, y, c.junk ? tierColor(c.tier) : c.c, 1, c.junk);
            if (c.junk && c.label && !label) { label = c.label; ltier = c.tier; }
          }
          if (label) text(g, label, WELL_X + (COLS * CELL) / 2, WELL_Y + y * CELL + CELL / 2, { size: 26, color: tierColor(ltier), stroke: '#000', maxW: 380 });
        }

        // ghost + active piece
        if (piece) {
          let gy = piece.y;
          while (!collides(grid, piece.type, piece.rot, piece.x, gy + 1)) gy += 1;
          const cells = pieceCells(piece.type, piece.rot);
          if (gy !== piece.y) for (const [cx, cy] of cells) if (gy + cy >= 0) cell(piece.x + cx, gy + cy, pieceColor(piece.type), 0.22);
          for (const [cx, cy] of cells) if (piece.y + cy >= 0) cell(piece.x + cx, piece.y + cy, pieceColor(piece.type));
          if (piece.user) {
            const top = Math.min(...cells.map((c) => c[1]));
            text(g, piece.user, clamp(WELL_X + (piece.x + 1.5) * CELL, WELL_X + 150, WELL_X + COLS * CELL - 150), WELL_Y + (piece.y + top) * CELL - 20, { size: 26, color: tierColor(piece.tier), stroke: '#000', maxW: 300 });
          }
        }

        // line-clear flashes
        for (const s of sweeps) {
          g.fillStyle = `rgba(255,255,255,${0.8 * (1 - s.age / 0.4)})`;
          g.fillRect(WELL_X, s.y, COLS * CELL, CELL);
        }

        // top HUD
        text(g, `SCORE ${String(score).padStart(6, '0')}`, W - 40, ARENA.y + 30, { size: 38, align: 'right', color: '#fff' });
        text(g, `LINES ${lines}/${LINES_TO_WIN}`, 40, ARENA.y + 30, { size: 38, align: 'left', color: COLORS.cyan });

        // right panel: NEXT
        const rx = WELL_X + COLS * CELL + 30;
        const rw = W - rx - 14;
        panel(g, rx, WELL_Y, rw, 250, { r: 20 });
        text(g, 'NEXT', rx + rw / 2, WELL_Y + 30, { size: 30, color: '#ffffff' });
        const nc = pieceCells(next.type, 0);
        const ns = 34;
        const nminX = Math.min(...nc.map((c) => c[0]));
        const nmaxX = Math.max(...nc.map((c) => c[0]));
        const nminY = Math.min(...nc.map((c) => c[1]));
        const nmaxY = Math.max(...nc.map((c) => c[1]));
        const ox = rx + rw / 2 - ((nmaxX - nminX + 1) * ns) / 2;
        const oy = WELL_Y + 120 - ((nmaxY - nminY + 1) * ns) / 2;
        g.strokeStyle = pieceColor(next.type);
        g.fillStyle = 'rgba(10,8,24,0.85)';
        g.lineWidth = 4;
        for (const [cx, cy] of nc) {
          g.fillRect(ox + (cx - nminX) * ns + 2, oy + (cy - nminY) * ns + 2, ns - 4, ns - 4);
          g.strokeRect(ox + (cx - nminX) * ns + 4, oy + (cy - nminY) * ns + 4, ns - 8, ns - 8);
        }
        if (next.user) {
          text(g, next.user, rx + rw / 2, WELL_Y + 190, { size: 28, color: tierColor(next.tier), stroke: '#000', maxW: rw - 20 });
          text(g, 'PICKED IT', rx + rw / 2, WELL_Y + 224, { size: 22, color: '#bbb' });
        } else text(g, 'random', rx + rw / 2, WELL_Y + 200, { size: 24, color: '#888' });
        if (picks.length) text(g, `+${picks.length} more picks`, rx + rw / 2, WELL_Y + 280, { size: 24, color: COLORS.gold, maxW: rw });

        // surge banner on the right
        if (hot) {
          panel(g, rx, WELL_Y + 310, rw, 150, { r: 20, border: COLORS.red });
          text(g, 'SURGE', rx + rw / 2, WELL_Y + 350, { size: 36, color: COLORS.red, glow: COLORS.red });
          text(g, surgeUser || '', rx + rw / 2, WELL_Y + 396, { size: 26, color: tierColor(surgeTier), maxW: rw - 20 });
          text(g, `${Math.ceil(surge)}s`, rx + rw / 2, WELL_Y + 436, { size: 30, color: '#fff' });
        }

        // left panel: Colin + chat tap meter + recent gifts
        const lw = WELL_X - 44;
        panel(g, 14, WELL_Y, lw + 16, 250, { r: 20 });
        const danger = grid.slice(0, 5).some((r) => r.some(Boolean));
        drawColin(g, 14 + (lw + 16) / 2, WELL_Y + 110, 120, danger ? 'scared' : surge > 0 ? 'hurt' : 'ok', t * 1000);
        panel(g, 14, WELL_Y + 270, lw + 16, 130, { r: 20 });
        text(g, 'CHAT TAPS: FASTER', 14 + (lw + 16) / 2, WELL_Y + 304, { size: 22, color: COLORS.gold, maxW: lw });
        bar(g, 30, WELL_Y + 330, lw - 16, 26, boost / BOOST_MAX, boost > 0.6 ? COLORS.red : COLORS.gold);
        text(g, `x${(1 + boost + (hot ? SURGE_MULT - 1 : 0)).toFixed(1)} speed`, 14 + (lw + 16) / 2, WELL_Y + 378, { size: 22, color: '#ddd' });
        feed.forEach((f, i) => text(g, f.str, 28, WELL_Y + 440 + i * 36, { size: 22, align: 'left', color: f.col, stroke: '#000', maxW: lw }));

        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED THE WELL',
          sub: `${lines} lines · score ${score}`,
          mvp: top ? top.user : null,
        };
      },
    };
  },
};
