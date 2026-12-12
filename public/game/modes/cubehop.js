// CUBE HOP: an isometric pyramid-hopping game. Colin springs diagonally between neon cubes,
// flipping each one to the target colour. Chat is the villain: every gift drops a bouncing ball
// (labeled with the gifter's @name) that rolls down the pyramid one cube per beat; 100+ hatches a
// named spring-bot that chases him. Taps send "un-flip" sparks that undo his progress. Heart gifts
// drop a shield heart next to him. No randomness decides any gift's effect.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const ROWS = 7;
export const CUBE_COUNT = (ROWS * (ROWS + 1)) / 2; // 28
export const LEVELS = 2;
export const HOP_S = 0.25;
export const FALL_S = 0.9;
export const RIDE_S = 0.8;
export const INVULN_S = 1.5;
export const STOMP_FREEZE_S = 1.5;
export const STOMP_COOLDOWN_S = 10;
export const ENEMY_CAP = 12;
export const MAX_SPARKS = 6;
export const LIKES_PER_SPARK = 6;
export const SPARK_GAP_S = 0.8;
export const BOT_LIFE_S = 9;
export const MAX_HEARTS = 3;

const HW = 74; // half width of a cube top
const HH = 44; // half height of a cube top
const DY = 98; // row pitch (= HH + side height)
const SIDE = DY - HH;
const TOP_Y = ARENA.y + 215;

const rand = (a, b) => a + Math.random() * (b - a);

// ---------- geometry (pure, exported for tests) ----------
export const cubeIndex = (r, c) => (r * (r + 1)) / 2 + c;
export const isOnPyramid = (r, c) => Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < ROWS && c >= 0 && c <= r;
export const cellPos = (r, c) => ({ x: W / 2 + (c - r / 2) * 2 * HW, y: TOP_Y + r * DY });
export const DIRS = {
  ArrowUp: { dr: -1, dc: 0, name: 'up' }, // up-right
  ArrowRight: { dr: 1, dc: 1, name: 'right' }, // down-right
  ArrowDown: { dr: 1, dc: 0, name: 'down' }, // down-left
  ArrowLeft: { dr: -1, dc: -1, name: 'left' }, // up-left
};
export const hopTarget = (r, c, key) => ({ r: r + DIRS[key].dr, c: c + DIRS[key].dc });
/** All four hop targets from a cell; null where that hop would leave the pyramid. */
export function neighbors(r, c) {
  const out = {};
  for (const [key, d] of Object.entries(DIRS)) {
    const n = { r: r + d.dr, c: c + d.dc };
    out[d.name] = isOnPyramid(n.r, n.c) ? n : null;
  }
  return out;
}
export const allCells = () => {
  const out = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c <= r; c++) out.push({ r, c });
  return out;
};
/** Floating discs just off the left and right edges of row index 3 (the 4th row). */
export const DISCS = [
  { r: 2, c: -1 }, // reached by hopping up-left off the left end of row 3
  { r: 2, c: 3 }, // reached by hopping up-right off the right end of row 3
];
export const discAt = (r, c) => DISCS.findIndex((d) => d.r === r && d.c === c);

// ---------- rules (pure) ----------
export const needFor = (level) => (level >= 2 ? 2 : 1);
/** Land on a cube: returns the new landing count and whether it changed. */
export const landOn = (count, need) => ({ count: Math.min(need, count + 1), flipped: count < need });
export const isCleared = (cubes, need) => cubes.length === CUBE_COUNT && cubes.every((n) => n >= need);
export const countDone = (cubes, need) => cubes.filter((n) => n >= need).length;

/** What one gift event sends: balls (staggered), their beat length, and whether a spring-bot hatches. */
export function giftPlan(delta) {
  const d = Math.max(1, delta | 0);
  const balls = d < 5 ? 1 : d < 30 ? 2 : d < 100 ? 3 : 4;
  const beat = clamp(0.8 - Math.sqrt(d) * 0.025, 0.4, 0.8); // seconds per cube; bigger = faster
  return { balls, beat, bot: d >= 100 };
}
/** The cells a ball visits, from row 1 down and off the bottom (row 7). Alternates left/right by serial. */
export function ballPath(serial) {
  const s = Math.abs(serial | 0);
  let c = s % 2;
  const path = [{ r: 1, c }];
  for (let r = 2; r <= ROWS; r++) {
    c += (s + r) % 2;
    path.push({ r, c });
  }
  return path;
}
/** Shortest hop distance from every cell to `target` (BFS over the pyramid). Map index -> distance. */
export function distancesTo(target) {
  const dist = new Map([[cubeIndex(target.r, target.c), 0]]);
  const q = [target];
  while (q.length) {
    const cur = q.shift();
    const d = dist.get(cubeIndex(cur.r, cur.c));
    for (const n of Object.values(neighbors(cur.r, cur.c))) {
      if (n && !dist.has(cubeIndex(n.r, n.c))) {
        dist.set(cubeIndex(n.r, n.c), d + 1);
        q.push(n);
      }
    }
  }
  return dist;
}
/** One chase step: the neighbour of `from` that is closest to `target` (stays put if already there). */
export function chaseStep(from, target) {
  const dist = distancesTo(target);
  let best = from;
  let bd = dist.get(cubeIndex(from.r, from.c));
  for (const n of Object.values(neighbors(from.r, from.c))) {
    if (!n) continue;
    const d = dist.get(cubeIndex(n.r, n.c));
    if (d < bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}
/** Who hurt Colin most (hits), tie/none -> biggest gifter. board: Map(user -> {diamonds, hits}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.hits > best.r.hits || (r.hits === best.r.hits && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

// ---------- pixel sprites (original designs) ----------
const SPRITES = {
  hopper: [
    '..SSSSS..',
    '.S.....S.',
    '..SSSSS..',
    '.S.....S.',
    '..SSSSS..',
    '.FFFFFFF.',
  ],
  ball: [
    '..AAA..',
    '.AAAAA.',
    'AAWAAAA',
    'AWAAAAA',
    'AAAAAAA',
    '.AAAAA.',
    '..AAA..',
  ],
  bot: [
    '.XXXXXXX.',
    'XXEXXXEXX',
    'XXXXXXXXX',
    '.XXXXXXX.',
    '...YYY...',
    '..Y...Y..',
    '...YYY...',
    '..Y...Y..',
    '...YYY...',
  ],
  heart: [
    '.RR.RR.',
    'RRRRRRR',
    'RRWRRRR',
    'RRRRRRR',
    '.RRRRR.',
    '..RRR..',
    '...R...',
  ],
  spark: [
    '..P..',
    '.PWP.',
    'PWWWP',
    '.PWP.',
    '..P..',
  ],
};
const cache = new Map();
function sprite(g, name, pal, x, y, w, hScale = 1) {
  const rows = SPRITES[name];
  const cols = rows[0].length;
  const px = w / cols;
  const h = rows.length * px * hScale;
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

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.round(clamp(v * f, 0, 255));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
const LEVEL_COLORS = { 1: '#22e4ff', 2: '#ff2d95' };
const BASE_TOP = '#3b2f78';
const MID_TOP = '#ffd84a';
function topColor(count, need, level) {
  if (count <= 0) return BASE_TOP;
  if (count >= need) return LEVEL_COLORS[level] || LEVEL_COLORS[2];
  return MID_TOP;
}
const ease = (k) => 1 - (1 - clamp(k, 0, 1)) ** 2;

export default {
  id: 'cubehop',
  title: 'CUBE HOP',
  hook: 'Send a 🌹 = roll a ball down Colin\'s pyramid',
  howTo: ['Arrows hop diagonally (↑ = up-right) · flip every cube', 'Gifts roll balls with YOUR name · taps un-flip cubes', 'SPACE = stomp (freezes them) · ❤️ gift = shield'],
  durationMs: 150_000,

  create(ctx) {
    let lives = LIVES;
    let level = 1;
    let need = needFor(level);
    let cubes = new Array(CUBE_COUNT).fill(0);
    let cell = { r: 0, c: 0 };
    let hop = null; // { from, to, k }
    let fall = null; // { to, k }
    let ride = null; // { from, k }
    let inv = 0;
    let shield = false;
    let freeze = 0;
    let stompCd = 0;
    let t = 0;
    let ended = false;
    let likeAcc = 0;
    let sparkCd = 0;
    let ambientCd = 3;
    let serial = 0;
    let score = 0;
    let lastHitBy = null;
    let usedDiscs = [false, false];
    const enemies = []; // { kind: ball|bot, path?, step, cell, prev, wait, active, timer, anim, beat, leaving, life, user, tier, label }
    const hearts = []; // { r, c, user, tier }
    const sparks = []; // { idx, k, dur }
    const booms = [];
    const board = new Map();
    const ambient = !ctx.noAmbient;
    cubes[0] = landOn(0, need).count; // Colin starts on the top cube

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };

    function boom(x, y, col, size) {
      booms.push({ x, y, age: 0, col, size });
      if (booms.length > 24) booms.shift();
    }

    function addEnemy(en) {
      if (enemies.length >= ENEMY_CAP) {
        const i = enemies.findIndex((o) => o.kind === 'ball' && !o.big);
        if (i < 0) return false;
        enemies.splice(i, 1);
      }
      enemies.push({ step: 0, wait: 0, active: false, timer: 0, anim: 1, leaving: false, life: 0, user: null, tier: null, label: null, ...en });
      return true;
    }
    function addBall(user, tier, beat, wait) {
      const s = serial++;
      const path = ballPath(s);
      return addEnemy({ kind: 'ball', path, cell: path[0], prev: path[0], beat, wait, user, tier, label: user });
    }
    function addBot(user, tier, beat, wait) {
      const s = serial++;
      const start = { r: 1, c: s % 2 };
      return addEnemy({ kind: 'bot', cell: start, prev: start, beat: Math.max(0.5, beat + 0.1), wait, user, tier, label: user, big: true });
    }

    function colinPos() {
      if (ride) {
        const top = cellPos(0, 0);
        const k = ease(ride.k);
        return { x: ride.from.x + (top.x - ride.from.x) * k, y: ride.from.y + (top.y - ride.from.y) * k - Math.sin(k * Math.PI) * 220 };
      }
      if (fall) {
        const p = cellPos(fall.to.r, fall.to.c);
        return { x: p.x, y: p.y + fall.k * fall.k * 700 };
      }
      if (hop) {
        const a = cellPos(hop.from.r, hop.from.c);
        const b = cellPos(hop.to.r, hop.to.c);
        return { x: a.x + (b.x - a.x) * hop.k, y: a.y + (b.y - a.y) * hop.k - Math.sin(hop.k * Math.PI) * 70 };
      }
      return cellPos(cell.r, cell.c);
    }

    function resetBoard() {
      cubes = new Array(CUBE_COUNT).fill(0);
      usedDiscs = [false, false];
      hearts.length = 0;
    }

    function respawn() {
      cell = { r: 0, c: 0 };
      hop = fall = ride = null;
      enemies.length = 0;
      sparks.length = 0;
      inv = INVULN_S;
    }

    function flipHere() {
      const i = cubeIndex(cell.r, cell.c);
      const res = landOn(cubes[i], need);
      cubes[i] = res.count;
      const p = cellPos(cell.r, cell.c);
      if (res.flipped) {
        score += 25;
        const col = topColor(res.count, need, level);
        ctx.fx.burst(p.x, p.y, col, 8, 260);
      }
      const hi = hearts.findIndex((h) => h.r === cell.r && h.c === cell.c);
      if (hi >= 0) {
        const h = hearts.splice(hi, 1)[0];
        shield = true;
        ctx.fx.burst(p.x, p.y - 30, COLORS.pink, 30, 450);
        ctx.fx.popText(p.x, p.y - 120, `${h.user} shielded Colin!`, tierColor(h.tier), 50);
      }
      if (isCleared(cubes, need)) clearLevel();
    }

    function clearLevel() {
      score += 500 * level;
      ctx.fx.flash(COLORS.gold, 0.4);
      ctx.fx.shake(0.6);
      ctx.fx.burst(W / 2, TOP_Y + 3 * DY, COLORS.gold, 70, 700);
      ctx.fx.popText(W / 2, ARENA.y + 160, `LEVEL ${level} CLEARED! +${500 * level}`, COLORS.gold, 60);
      if (level >= LEVELS) {
        ended = true;
        ctx.end({ winner: 'colin', title: 'COLIN CLEARED THE PYRAMID', sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · score ${score}`, mvp: pickMvp(board) });
        return;
      }
      level += 1;
      need = needFor(level);
      resetBoard();
      respawn();
      cubes[0] = landOn(0, need).count;
      ctx.say('Level 2: every cube needs TWO landings!', 3);
    }

    function lose(user, big) {
      if (ended) return;
      lives -= 1;
      if (user) {
        lastHitBy = user;
        const r = board.get(user);
        if (r) r.hits += 1;
      }
      const p = colinPos();
      boom(p.x, p.y, COLORS.red, big ? 160 : 110);
      ctx.fx.burst(p.x, p.y, COLORS.red, big ? 60 : 28, big ? 700 : 450);
      ctx.fx.shake(big ? 1.2 : 0.7);
      ctx.fx.flash(COLORS.red, big ? 0.6 : 0.35);
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({ winner: 'chat', title: 'CHAT KNOCKED COLIN OFF THE PYRAMID', sub: `finished off by ${lastHitBy || mvp || 'gravity'} · ${countDone(cubes, need)}/${CUBE_COUNT} cubes`, mvp });
        return;
      }
      respawn();
    }

    function startHop(key) {
      const to = hopTarget(cell.r, cell.c, key);
      hop = { from: { ...cell }, to, k: 0 };
    }

    function land(to) {
      hop = null;
      if (isOnPyramid(to.r, to.c)) {
        cell = to;
        flipHere();
        return;
      }
      const di = discAt(to.r, to.c);
      const p = cellPos(to.r, to.c);
      if (di >= 0 && !usedDiscs[di]) {
        usedDiscs[di] = true;
        ride = { from: p, k: 0 };
        inv = Math.max(inv, RIDE_S + 0.3);
        ctx.fx.popText(p.x, p.y - 100, 'DISC LIFT!', COLORS.cyan, 48);
        return;
      }
      fall = { to, k: 0 };
      ctx.say('Colin hopped off the edge!', 2);
    }

    function hitBy(en) {
      if (inv > 0 || freeze > 0) return false;
      const i = enemies.indexOf(en);
      if (i >= 0) enemies.splice(i, 1);
      if (shield) {
        shield = false;
        inv = 0.8;
        ctx.fx.burst(colinPos().x, colinPos().y, COLORS.cyan, 30, 500);
        ctx.fx.popText(colinPos().x, colinPos().y - 100, 'SHIELD!', COLORS.cyan, 56);
        return true;
      }
      lose(en.user, !!en.big);
      return true;
    }

    function stepEnemy(en) {
      en.prev = en.cell;
      en.anim = 0;
      en.timer = 0;
      if (en.kind === 'ball') {
        en.step += 1;
        const nxt = en.path[en.step];
        if (!nxt) {
          en.leaving = true;
          return;
        }
        en.cell = nxt;
        if (nxt.r >= ROWS) en.leaving = true;
      } else {
        en.cell = chaseStep(en.cell, cell);
      }
    }

    function sparkUp(user) {
      const flipped = [];
      cubes.forEach((n, i) => { if (n > 0 && i !== 0) flipped.push(i); });
      if (!flipped.length || sparks.length >= MAX_SPARKS) return false;
      sparks.push({ idx: flipped[Math.floor(Math.random() * flipped.length)], k: 0, dur: 0.55, user });
      return true;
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
          if (hearts.length >= MAX_HEARTS) hearts.shift();
          const ns = Object.values(neighbors(cell.r, cell.c)).filter((n) => n && !hearts.some((h) => h.r === n.r && h.c === n.c));
          const spot = ns.length ? ns[serial++ % ns.length] : { r: 1, c: serial++ % 2 };
          hearts.push({ ...spot, user: e.user, tier: e.tier });
          ctx.fx.popText(W / 2, ARENA.y + 160, `❤️ ${e.user} dropped a shield heart`, col, 44);
          return;
        }
        const p = giftPlan(e.delta);
        for (let i = 0; i < p.balls; i++) addBall(e.user, e.tier, p.beat, i * 0.5);
        if (p.bot) {
          addBot(e.user, e.tier, p.beat, 0.4);
          ctx.fx.popText(W / 2, ARENA.y + 230, 'SPRING-BOT HATCHING', COLORS.red, 52);
        }
        ctx.fx.popText(W / 2, ARENA.y + 160, `🔵 ${e.user} +${e.delta}💎`, col, 46);
      },

      onBreak(e) {
        if (ended) return;
        const user = e?.user || null;
        if (user) rec(e);
        // a wave: every flipped cube loses one landing, a ball per row-1 lane, two spring-bots
        for (let i = 0; i < cubes.length; i++) if (cubes[i] > 0 && i !== 0) cubes[i] -= 1;
        for (let i = 0; i < 4; i++) addBall(user, e?.tier, 0.4, i * 0.3);
        addBot(user, e?.tier, 0.4, 0.2);
        addBot(user, e?.tier, 0.4, 0.8);
        ctx.fx.shake(1.2);
        ctx.fx.flash(COLORS.red, 0.5);
        ctx.fx.popText(W / 2, ARENA.y + 260, `${user || 'CHAT'} SHOOK THE PYRAMID!`, COLORS.red, 56);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        freeze = Math.max(0, freeze - dt);
        stompCd = Math.max(0, stompCd - dt);
        sparkCd = Math.max(0, sparkCd - dt);

        // input: one hop per press
        const idle = !hop && !fall && !ride;
        let pressedKey = null;
        for (const key of Object.keys(DIRS)) if (ctx.pressed(key) && !pressedKey) pressedKey = key;
        if (idle && pressedKey) startHop(pressedKey);
        if (ctx.pressed('Space') && stompCd <= 0) {
          stompCd = STOMP_COOLDOWN_S;
          freeze = STOMP_FREEZE_S;
          const p = colinPos();
          ctx.fx.burst(p.x, p.y, COLORS.gold, 40, 600);
          ctx.fx.popText(p.x, p.y - 110, 'STOMP!', COLORS.gold, 56);
          ctx.fx.shake(0.4);
        }

        // Colin motion
        if (hop) {
          hop.k += dt / HOP_S;
          if (hop.k >= 1) land(hop.to);
        } else if (fall) {
          fall.k += dt / FALL_S;
          if (fall.k >= 1) {
            fall = null;
            lose(null, false);
          }
        } else if (ride) {
          ride.k += dt / RIDE_S;
          if (ride.k >= 1) {
            ride = null;
            cell = { r: 0, c: 0 };
            flipHere();
          }
        }
        if (ended) return;

        // taps: un-flip sparks (throttled)
        if (sparkCd <= 0 && likeAcc >= LIKES_PER_SPARK) {
          if (sparkUp(null)) {
            likeAcc -= LIKES_PER_SPARK;
            sparkCd = SPARK_GAP_S;
          } else likeAcc = Math.min(likeAcc, LIKES_PER_SPARK);
        }
        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.k += dt / s.dur;
          if (s.k >= 1) {
            sparks.splice(i, 1);
            if (cubes[s.idx] > 0) {
              cubes[s.idx] -= 1;
              const rc = rowCol(s.idx);
              const p = cellPos(rc.r, rc.c);
              ctx.fx.burst(p.x, p.y, COLORS.purple, 10, 300);
              ctx.fx.popText(p.x, p.y - 40, 'UN-FLIP', COLORS.purple, 34);
            }
          }
        }

        // ambient balls so a quiet stream is never dead
        if (ambient) {
          ambientCd -= dt;
          if (ambientCd <= 0) {
            ambientCd = rand(3.5, 5.5);
            if (enemies.length < 6) addBall(null, null, 0.7, 0);
          }
        }

        // enemies
        for (let i = enemies.length - 1; i >= 0; i--) {
          const en = enemies[i];
          if (!en.active) {
            en.wait -= dt;
            if (en.wait <= 0) {
              en.active = true;
              en.anim = 0;
              en.timer = 0;
            }
            continue;
          }
          if (freeze <= 0) {
            en.anim += dt;
            en.timer += dt;
          }
          if (en.leaving) {
            if (en.anim > 0.35) enemies.splice(i, 1);
            continue;
          }
          if (en.kind === 'bot') {
            en.life += dt;
            if (en.life > BOT_LIFE_S) {
              boom(cellPos(en.cell.r, en.cell.c).x, cellPos(en.cell.r, en.cell.c).y, COLORS.gold, 80);
              enemies.splice(i, 1);
              continue;
            }
          }
          if (en.timer >= en.beat) stepEnemy(en);
        }
        // contact (frozen enemies are harmless; only when Colin stands on a cube)
        if (!hop && !fall && !ride) {
          for (const en of enemies.slice()) {
            if (en.active && !en.leaving && en.cell.r === cell.r && en.cell.c === cell.c) {
              hitBy(en);
              if (ended) return;
            }
          }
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

        g.fillStyle = '#07041a';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        // faint grid lines for a neon synth backdrop
        g.strokeStyle = 'rgba(139,92,255,0.12)';
        g.lineWidth = 2;
        for (let i = 0; i < 12; i++) {
          const y = ARENA.y + ((i * 90 + t * 20) % ARENA.h);
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(W, y);
          g.stroke();
        }

        // discs
        DISCS.forEach((d, i) => {
          if (usedDiscs[i]) return;
          const p = cellPos(d.r, d.c);
          const bob = Math.sin(t * 3 + i) * 6;
          g.fillStyle = '#0c6f80';
          g.beginPath();
          g.ellipse(p.x, p.y + 12 + bob, 56, 26, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = COLORS.cyan;
          g.beginPath();
          g.ellipse(p.x, p.y + bob, 56, 26, 0, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = '#fff';
          g.lineWidth = 4;
          g.beginPath();
          g.ellipse(p.x, p.y + bob, 34, 15, 0, 0, Math.PI * 2);
          g.stroke();
        });

        // cubes, back to front
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c <= r; c++) {
            const p = cellPos(r, c);
            const col = topColor(cubes[cubeIndex(r, c)], need, level);
            g.fillStyle = shade(col, 0.55);
            g.beginPath();
            g.moveTo(p.x - HW, p.y);
            g.lineTo(p.x, p.y + HH);
            g.lineTo(p.x, p.y + HH + SIDE);
            g.lineTo(p.x - HW, p.y + SIDE);
            g.closePath();
            g.fill();
            g.fillStyle = shade(col, 0.35);
            g.beginPath();
            g.moveTo(p.x + HW, p.y);
            g.lineTo(p.x, p.y + HH);
            g.lineTo(p.x, p.y + HH + SIDE);
            g.lineTo(p.x + HW, p.y + SIDE);
            g.closePath();
            g.fill();
            g.fillStyle = col;
            g.beginPath();
            g.moveTo(p.x, p.y - HH);
            g.lineTo(p.x + HW, p.y);
            g.lineTo(p.x, p.y + HH);
            g.lineTo(p.x - HW, p.y);
            g.closePath();
            g.fill();
            g.strokeStyle = 'rgba(255,255,255,0.35)';
            g.lineWidth = 2;
            g.stroke();
          }
        }

        // hearts
        for (const h of hearts) {
          const p = cellPos(h.r, h.c);
          const bob = Math.sin(t * 5) * 5;
          sprite(g, 'heart', { R: COLORS.pink, W: '#fff' }, p.x, p.y - 30 + bob, 50);
          text(g, h.user, clamp(p.x, 150, W - 150), p.y - 74 + bob, { size: 28, color: tierColor(h.tier), stroke: '#000', maxW: 260 });
        }

        // enemies
        const live = enemies.filter((en) => en.active).sort((a, b) => a.cell.r - b.cell.r);
        for (const en of live) {
          const k = clamp(en.anim / 0.28, 0, 1);
          const a = cellPos(en.prev.r, en.prev.c);
          const b = cellPos(en.cell.r, en.cell.c);
          let x = a.x + (b.x - a.x) * k;
          let y = a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * 46;
          // fresh arrivals drop in from above
          if (en.step === 0 && en.kind === 'ball' && !en.leaving) y = b.y - (1 - ease(en.anim / 0.4)) * 320;
          const col = en.user ? tierColor(en.tier) : '#c9c2e6';
          if (en.kind === 'ball') sprite(g, 'ball', { A: col, W: '#fff' }, x, y - 30, 56);
          else sprite(g, 'bot', { X: col, E: '#fff', Y: '#9a92b0' }, x, y - 36, 74, 1 + Math.sin(t * 14) * 0.08);
          if (freeze > 0) {
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 4;
            g.strokeRect(x - 34, y - 70, 68, 70);
          }
          if (en.label) text(g, en.label, clamp(x, 150, W - 150), y - 86, { size: en.big ? 34 : 28, color: tierColor(en.tier), stroke: '#000', maxW: 280 });
        }

        // Colin
        const cp = colinPos();
        const blink = inv > 0 && !ride && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          const airborne = hop ? Math.sin(hop.k * Math.PI) : 0;
          if (!fall || fall.k < 0.8) {
            sprite(g, 'hopper', { S: '#e8e6ff', F: COLORS.pink }, cp.x, cp.y - 8, 44 - airborne * 6, 1 + airborne * 0.5);
            drawColin(g, cp.x, cp.y - 58 - airborne * 12, 54, lives === 1 ? 'scared' : inv > 0.6 ? 'hurt' : 'ok', t * 1000);
          }
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 6;
            g.setLineDash([12, 10]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(cp.x, cp.y - 40, 62, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }

        // un-flip sparks falling onto cubes
        for (const s of sparks) {
          const rc = rowCol(s.idx);
          const p = cellPos(rc.r, rc.c);
          const y = ARENA.y + 60 + (p.y - (ARENA.y + 60)) * s.k;
          sprite(g, 'spark', { P: COLORS.purple, W: '#fff' }, p.x, y, 44 + Math.sin(t * 20) * 6);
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

        // HUD
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          drawColin(g, 50 + i * 64, ARENA.y + 46, 44, 'ok', 0, false);
        }
        g.globalAlpha = 1;
        text(g, `LEVEL ${level}`, W / 2, ARENA.y + 46, { size: 40, color: LEVEL_COLORS[level] });
        text(g, `${countDone(cubes, need)}/${CUBE_COUNT}`, W - 40, ARENA.y + 46, { size: 40, align: 'right', color: '#fff' });
        const ready = stompCd <= 0;
        bar(g, 40, ARENA.y + 96, 300, 24, ready ? 1 : 1 - stompCd / STOMP_COOLDOWN_S, ready ? COLORS.gold : COLORS.dim);
        text(g, ready ? 'SPACE: STOMP READY' : 'STOMP...', 360, ARENA.y + 108, { size: 28, align: 'left', color: ready ? COLORS.gold : COLORS.dim });
        if (shield) text(g, 'SHIELD', W - 40, ARENA.y + 108, { size: 30, align: 'right', color: COLORS.cyan, glow: COLORS.cyan });
        if (freeze > 0) text(g, 'FROZEN!', W / 2, ARENA.y + 160, { size: 54, color: COLORS.cyan, glow: COLORS.cyan });
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED THE PYRAMID',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · level ${level} · ${countDone(cubes, need)}/${CUBE_COUNT} cubes`,
          mvp: top ? top.user : null,
        };
      },

      // read-only snapshot for tests
      state() {
        return { lives, level, need, cubes: cubes.slice(), cell: { ...cell }, hopping: !!hop, falling: !!fall, riding: !!ride, shield, freeze, stompCd, enemies: enemies.length, hearts: hearts.length, sparks: sparks.length, ended };
      },
    };
  },
};

function rowCol(idx) {
  let r = 0;
  while ((r + 1) * (r + 2) / 2 <= idx) r++;
  return { r, c: idx - (r * (r + 1)) / 2 };
}
