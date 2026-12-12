// BUG STORM: a shoot-the-worm arcade game. Glowing segmented space-worms snake across a field of
// crystals, dropping a row every time they hit a wall or a crystal, heading down toward Colin. Every
// gift sends a worm with the gifter's @name on its head (more diamonds = longer worm). 100+ also
// sends an armored worm and a zigzagging spider. Shot segments turn into crystals; shooting through
// the middle splits a worm in two. Taps grow crystals. Hearts blast the lowest row of worms.
// No randomness decides any prize.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const INVULN_S = 1.5;
export const SPEED = 640;
export const COLIN_R = 40;
export const CELL = 54;
export const COLS = Math.floor(W / CELL); // 20
export const ROWS = 17;
export const COLIN_ROW = 13; // rows from here down are Colin's zone (no crystals there)
export const LIKES_PER_CRYSTAL = 8;
export const CRYSTAL_MIN_GAP_S = 0.34;
export const MAX_SEGS = 150;
export const MAX_BUGS = 16;
export const MAX_CRYSTALS = 90;
export const MAX_SPIDERS = 4;
export const SHOT_GAP_S = 0.2;
export const POINTS = { seg: 10, head: 25, crystal: 5, spider: 150 };
export const FIELD_TOP = ARENA.y + 80;

/** What one gift event sends: worm count, segments per worm, segment armor, spider. */
export function wormPlan(delta) {
  const d = Math.max(1, delta | 0);
  const bugs = d < 30 ? 1 : d < 60 ? 2 : 3;
  const segs = clamp(Math.round(3 + Math.sqrt(d / bugs) * 1.4), 4, 14);
  const big = d >= 100;
  return {
    bugs,
    segs,
    hp: big ? 2 : 1,
    armored: big,
    spider: big,
    spiderHp: big ? clamp(3 + Math.floor(d / 100), 3, 12) : 0,
  };
}

/** Tap crystals the like counter has earned (before the per-second throttle). */
export const crystalsFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_CRYSTAL);

/** Circle overlap. */
export const circlesHit = (ax, ay, ar, bx, by, br) => (ax - bx) ** 2 + (ay - by) ** 2 <= (ar + br) ** 2;

/** Pixel center of a grid cell. */
export const cellX = (c) => c * CELL + CELL / 2;
export const cellY = (r) => FIELD_TOP + r * CELL + CELL / 2;
export const cellKey = (c, r) => c + ',' + r;

/** Seconds between worm steps: speeds up as the round goes on. */
export const stepInterval = (t) => Math.max(0.075, 0.16 - t * 0.0006);

/**
 * Remove segment indexes from a worm. Returns the runs that survive, in order: the first run keeps the
 * head side (if index 0 survives). Each run is an array of segment objects.
 */
export function splitRuns(segs, removed) {
  const runs = [];
  let cur = [];
  segs.forEach((s, i) => {
    if (removed.has(i)) {
      if (cur.length) runs.push(cur);
      cur = [];
    } else cur.push(s);
  });
  if (cur.length) runs.push(cur);
  return runs;
}

/** Row of the lowest worm segment on the board (or -1). bugs: [{segs:[{r}]}]. */
export function lowestRow(bugs) {
  let m = -1;
  for (const b of bugs) for (const s of b.segs) if (s.c >= 0 && s.c < COLS && s.r > m) m = s.r;
  return m;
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
  head: [
    '.A......A.',
    '..A....A..',
    '.BBBBBBBB.',
    'BBHHBBHHBB',
    'BBHEBBEHBB',
    'BBBBBBBBBB',
    '.BBFFFFBB.',
    '..B.BB.B..',
  ],
  seg: [
    '...BBBB...',
    '..BBLLBB..',
    '.BBLLLLBB.',
    '.BBLBBLBB.',
    '..BBBBBB..',
    '.B.B..B.B.',
  ],
  crystal: [
    '....C....',
    '...CWC...',
    '..CWCCC..',
    '.CWCCCDC.',
    '.CCCCCDC.',
    '..CCCDD..',
    '...CDD...',
  ],
  spider: [
    'X..X...X..X',
    '.X.XXXXX.X.',
    '..XYYYYYX..',
    'XXYEYYYEYXX',
    '..XYYYYYX..',
    '.X.XXXXX.X.',
    'X..X...X..X',
  ],
  cannon: [
    '.....A.....',
    '....ACA....',
    '....ACA....',
    '...AAAAA...',
    '..AAAAAAA..',
    'BAAAPAPAAAB',
    'BAAAAAAAAAB',
    'BB.AAAAA.BB',
  ],
  shield: [
    '.CCCCC.',
    'CCWWWCC',
    'CCWCCCC',
    'CCWWWCC',
    'CCCCWCC',
    'CCWWWCC',
    '.CCCCC.',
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
    const c = img.getContext('2d');
    paint(c, rows, pal, 0, 0, 1);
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
const CANNON_PAL = { A: '#e8e6ff', C: '#22e6ff', P: '#ff2d95', B: '#b0186a' };
const bugPal = (col, hit, armored) =>
  hit
    ? { A: '#fff', B: '#fff', H: '#fff', E: '#fff', L: '#fff', F: '#fff' }
    : { A: col, B: armored ? '#4a3a6e' : '#1f6a3a', L: armored ? '#8d7bd0' : '#47e07a', H: '#0a1a10', E: '#fff', F: '#ff4d4d' };
const crystalPal = (hp) => ({ C: hp >= 3 ? '#b56bff' : hp === 2 ? '#7d8bff' : '#58b6ff', D: '#3a2a7a', W: '#fff' });

export default {
  id: 'bugstorm',
  title: 'BUG STORM',
  hook: 'Send a 🌹 = a space-worm with YOUR name hunts Colin',
  howTo: ['Arrows / WASD move · SPACE shoots', 'Gifts send worms · shoot a segment to split it', 'Taps grow crystals · ❤️ gift = blast the low row'],
  durationMs: 150_000,

  create(ctx) {
    const colin = { x: W / 2, y: ARENA.y + ARENA.h - 110 };
    const minY = cellY(COLIN_ROW) + 20;
    const maxY = ARENA.y + ARENA.h - 70;
    let lives = LIVES;
    let inv = 0;
    let shield = false;
    let t = 0;
    let ended = false;
    let likeAcc = 0;
    let crystalCd = 0;
    let ambientCd = 2;
    let shotCd = 0;
    let score = 0;
    let lastHitBy = null;
    let spawnCount = 0;
    const bugs = []; // { segs:[{c,r,pc,pr,hp}], dir, acc, sp, user, tier, label, armored }
    const spiders = []; // { x,y,age,hp,maxHp,user,tier,flash,ph }
    const crystals = new Map(); // "c,r" -> { c, r, hp }
    const shots = [];
    const booms = [];
    const beams = []; // smart-bomb sweeps { r, age, user, tier }
    const board = new Map();
    const stars = Array.from({ length: 70 }, () => ({ x: rand(0, W), y: rand(ARENA.y, ARENA.y + ARENA.h), z: Math.random() }));

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };
    const totalSegs = () => bugs.reduce((n, b) => n + b.segs.length, 0);

    function boom(x, y, col, size) {
      booms.push({ x, y, age: 0, col, size });
      if (booms.length > 30) booms.shift();
    }

    function addCrystal(c, r, hp) {
      if (c < 0 || c >= COLS || r < 0 || r >= COLIN_ROW) return false;
      const k = cellKey(c, r);
      const old = crystals.get(k);
      if (old) {
        old.hp = Math.max(old.hp, hp);
        return true;
      }
      if (crystals.size >= MAX_CRYSTALS) crystals.delete(crystals.keys().next().value);
      crystals.set(k, { c, r, hp });
      return true;
    }

    /** Spawn a worm entering from the top-left or top-right. */
    function spawnBug({ n, hp = 1, armored = false, user = null, tier = null, label = null, sp = 1 }) {
      let count = clamp(n, 3, 40);
      // keep the total bounded: drop the oldest ambient (unlabeled) worm first, then the oldest of all
      while (bugs.length >= MAX_BUGS || totalSegs() + count > MAX_SEGS) {
        if (!bugs.length) { count = Math.min(count, MAX_SEGS); break; }
        const i = bugs.findIndex((b) => !b.label);
        bugs.splice(i >= 0 ? i : 0, 1);
      }
      const fromLeft = spawnCount++ % 2 === 0;
      const dir = fromLeft ? 1 : -1;
      const c0 = fromLeft ? 0 : COLS - 1;
      const segs = [];
      for (let i = 0; i < count; i++) {
        const c = c0 - dir * i;
        segs.push({ c, r: 0, pc: c - dir, pr: 0, hp });
      }
      bugs.push({ segs, dir, acc: 0, sp, user, tier, label, armored });
    }

    function sendSpider(e, hp) {
      if (spiders.length >= MAX_SPIDERS) spiders.shift();
      spiders.push({ x: clamp(colin.x + rand(-200, 200), 80, W - 80), y: ARENA.y - 30, age: 0, hp, maxHp: hp, user: e.user, tier: e.tier, flash: 0, ph: rand(0, 6.28) });
    }

    function lose(user, big) {
      if (ended) return;
      lives -= 1;
      inv = INVULN_S;
      if (user) {
        lastHitBy = user;
        const r = board.get(user);
        if (r) r.hits += 1;
      }
      boom(colin.x, colin.y, COLORS.red, big ? 160 : 110);
      ctx.fx.burst(colin.x, colin.y, COLORS.red, big ? 60 : 28, big ? 700 : 450);
      ctx.fx.shake(big ? 1.2 : 0.7);
      ctx.fx.flash(COLORS.red, big ? 0.6 : 0.35);
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({
          winner: 'chat',
          title: 'THE BUGS GOT COLIN',
          sub: `swarmed by ${lastHitBy || mvp || 'the storm'} · score ${score}`,
          mvp,
        });
      }
    }

    /** Take segments out of a worm (indexes in `idx`); optionally leave crystals where they were. */
    function removeSegs(bug, idx, crystalHp = 0) {
      const bi = bugs.indexOf(bug);
      if (bi < 0) return;
      for (const i of idx) {
        const s = bug.segs[i];
        if (crystalHp) addCrystal(s.c, s.r, crystalHp);
      }
      const runs = splitRuns(bug.segs, idx);
      bugs.splice(bi, 1);
      runs.forEach((run, k) => {
        let dir = bug.dir;
        if (k > 0 && run.length > 1 && run[0].r === run[1].r) dir = Math.sign(run[0].c - run[1].c) || bug.dir;
        bugs.splice(bi + k, 0, { ...bug, segs: run, dir });
      });
      while (bugs.length > MAX_BUGS) bugs.shift();
    }

    function stepBug(b) {
      const old = b.segs.map((s) => ({ c: s.c, r: s.r }));
      const h = b.segs[0];
      let nc = h.c + b.dir;
      let nr = h.r;
      const blocked = nc < 0 || nc >= COLS || (h.r < COLIN_ROW && crystals.has(cellKey(nc, h.r)));
      if (blocked) {
        nc = h.c;
        nr = h.r + 1;
        b.dir = -b.dir;
        if (nr >= ROWS) nr = COLIN_ROW - 1; // reached the bottom: loop back up above Colin's zone
        crystals.delete(cellKey(nc, nr)); // a worm drops through whatever is below
      }
      h.pc = h.c;
      h.pr = h.r;
      h.c = nc;
      h.r = nr;
      for (let i = 1; i < b.segs.length; i++) {
        const s = b.segs[i];
        s.pc = s.c;
        s.pr = s.r;
        s.c = old[i - 1].c;
        s.r = old[i - 1].r;
      }
    }

    const segPos = (b, s) => {
      const k = clamp(b.acc / (stepInterval(t) * b.sp), 0, 1);
      return { x: cellX(s.pc + (s.c - s.pc) * k), y: cellY(s.pr + (s.r - s.pr) * k) };
    };

    function killSeg(b, i, x, y, byShot) {
      const isHead = i === 0;
      const pts = isHead ? POINTS.head : POINTS.seg;
      score += pts;
      const col = b.tier ? tierColor(b.tier) : '#47e07a';
      boom(x, y, col, 70);
      ctx.fx.burst(x, y, col, 8, 260);
      ctx.fx.popText(x, y - 20, `+${pts}`, COLORS.gold, 34);
      removeSegs(b, new Set([i]), byShot ? 3 : 0);
    }

    function smartBomb(e) {
      const r = lowestRow(bugs);
      const user = e.user;
      beams.push({ r: r < 0 ? COLIN_ROW - 2 : r, age: 0, user, tier: e.tier });
      if (beams.length > 4) beams.shift();
      if (r < 0) return;
      let cleared = 0;
      for (const b of bugs.slice()) {
        const idx = new Set();
        b.segs.forEach((s, i) => {
          if (s.r === r && s.c >= 0 && s.c < COLS) idx.add(i);
        });
        if (!idx.size) continue;
        for (const i of idx) {
          const s = b.segs[i];
          boom(cellX(s.c), cellY(s.r), tierColor(e.tier), 70);
        }
        cleared += idx.size;
        removeSegs(b, idx, 0);
      }
      score += cleared * POINTS.seg;
      if (cleared) ctx.fx.popText(W / 2, cellY(r) - 40, `+${cleared * POINTS.seg}`, COLORS.gold, 44);
    }

    return {
      onEvent(e) {
        if (e.type === 'like') {
          likeAcc = Math.min(80, likeAcc + (e.count || 1));
          return;
        }
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        const r = rec(e);
        r.diamonds += e.delta;
        const col = tierColor(e.tier);
        if (isHeartGift(e.gift)) {
          smartBomb(e);
          if (e.delta >= 10) shield = true;
          ctx.fx.burst(W / 2, cellY(lowestRow(bugs) < 0 ? 6 : lowestRow(bugs)), col, 30, 600);
          ctx.fx.popText(W / 2, ARENA.y + 260, `❤️ ${e.user} BLASTED THE LOW ROW${e.delta >= 10 ? ' + SHIELD' : ''}`, col, 42);
          return;
        }
        const p = wormPlan(e.delta);
        for (let i = 0; i < p.bugs; i++) {
          spawnBug({ n: p.segs, hp: p.hp, armored: p.armored, user: e.user, tier: e.tier, label: e.user, sp: p.armored ? 1.15 : 1 });
        }
        if (p.spider) {
          sendSpider(e, p.spiderHp);
          ctx.fx.popText(W / 2, ARENA.y + 330, 'ARMORED WORM + SPIDER', COLORS.red, 50);
        }
        ctx.fx.popText(W / 2, ARENA.y + 260, `🐛 ${e.user} +${e.delta}💎`, col, 46);
      },

      onBreak(e) {
        // A giant armored worm, fast and long, credited to the whale, plus a spider. Colin loses a life.
        const user = e?.user || null;
        if (user) rec(e);
        const before = lives;
        lose(user, true);
        if (before > 0 && lives > 0) inv = 2;
        if (ended) return;
        spawnBug({ n: 32, hp: 2, armored: true, user, tier: e?.tier, label: user, sp: 0.7 });
        sendSpider({ user, tier: e?.tier }, 8);
        ctx.fx.popText(W / 2, ARENA.y + 330, `${user || 'WHALE'}'S MEGA WORM`, COLORS.red, 54);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        crystalCd = Math.max(0, crystalCd - dt);

        for (const s of stars) {
          s.y += (20 + s.z * 80) * dt;
          if (s.y > ARENA.y + ARENA.h) { s.y = ARENA.y; s.x = rand(0, W); }
        }

        // movement
        const k = ctx.keys;
        const dx = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
        const dy = (k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0);
        colin.x = clamp(colin.x + dx * SPEED * dt, 60, W - 60);
        colin.y = clamp(colin.y + dy * SPEED * dt, minY, maxY);

        // Colin's laser
        shotCd -= dt;
        if ((ctx.pressed('Space') || k.has('Space')) && shotCd <= 0) {
          shotCd = SHOT_GAP_S;
          shots.push({ x: colin.x, y: colin.y - 50 });
          if (shots.length > 20) shots.shift();
        }
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.y -= 1300 * dt;
          let hit = s.y < ARENA.y + 40;
          // crystals
          if (!hit) {
            const c = Math.floor(s.x / CELL);
            const r = Math.floor((s.y - FIELD_TOP) / CELL);
            const cr = crystals.get(cellKey(c, r));
            if (cr) {
              hit = true;
              cr.hp -= 1;
              ctx.fx.burst(s.x, s.y, '#b56bff', 5, 200);
              if (cr.hp <= 0) {
                crystals.delete(cellKey(c, r));
                score += POINTS.crystal;
                boom(cellX(c), cellY(r), '#b56bff', 60);
              }
            }
          }
          // worm segments
          for (let j = bugs.length - 1; j >= 0 && !hit; j--) {
            const b = bugs[j];
            for (let q = 0; q < b.segs.length; q++) {
              const sg = b.segs[q];
              if (sg.c < 0 || sg.c >= COLS) continue;
              const p = segPos(b, sg);
              if (!circlesHit(s.x, s.y, 8, p.x, p.y, 28)) continue;
              hit = true;
              sg.hp -= 1;
              b.flash = 0.08;
              if (sg.hp <= 0) killSeg(b, q, p.x, p.y, true);
              else ctx.fx.burst(p.x, p.y, '#fff', 5, 200);
              break;
            }
          }
          // spiders
          for (let j = spiders.length - 1; j >= 0 && !hit; j--) {
            const sp = spiders[j];
            if (!circlesHit(s.x, s.y, 8, sp.x, sp.y, 44)) continue;
            hit = true;
            sp.hp -= 1;
            sp.flash = 0.08;
            if (sp.hp <= 0) {
              spiders.splice(j, 1);
              score += POINTS.spider;
              boom(sp.x, sp.y, tierColor(sp.tier), 200);
              ctx.fx.burst(sp.x, sp.y, tierColor(sp.tier), 40, 600);
              ctx.fx.popText(sp.x, sp.y - 20, `${sp.user || 'SPIDER'} DOWN +${POINTS.spider}`, COLORS.gold, 46);
            }
          }
          if (hit) shots.splice(i, 1);
        }

        // tap crystals (throttled); never in Colin's zone
        if (crystalCd <= 0 && crystalsFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_CRYSTAL;
          crystalCd = CRYSTAL_MIN_GAP_S;
          for (let tries = 0; tries < 6; tries++) {
            const c = Math.floor(rand(0, COLS));
            const r = 2 + Math.floor(rand(0, COLIN_ROW - 4));
            if (!crystals.has(cellKey(c, r)) && addCrystal(c, r, 2)) {
              boom(cellX(c), cellY(r), '#58b6ff', 50);
              break;
            }
          }
        }

        // ambient worm so a quiet stream is never dead
        ambientCd -= dt;
        if (ambientCd <= 0) {
          ambientCd = rand(5, 8);
          if (totalSegs() < 24) spawnBug({ n: Math.round(rand(4, 7)) });
        }

        // worms
        const si = stepInterval(t);
        for (let i = bugs.length - 1; i >= 0; i--) {
          const b = bugs[i];
          b.flash = Math.max(0, (b.flash || 0) - dt);
          b.acc += dt;
          let n = 0;
          const iv = si * b.sp;
          while (b.acc >= iv && n++ < 3) {
            b.acc -= iv;
            stepBug(b);
          }
          if (b.acc > iv) b.acc = iv;
          const h = b.segs[0];
          if (h.c < 0 || h.c >= COLS) continue;
          const p = segPos(b, h);
          if (circlesHit(p.x, p.y, 26, colin.x, colin.y, COLIN_R) && inv <= 0) {
            if (shield) {
              shield = false;
              inv = 0.8;
              ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 500);
              ctx.fx.popText(colin.x, colin.y - 90, 'SHIELD!', COLORS.cyan, 56);
              removeSegs(b, new Set([0]), 0);
            } else {
              const user = b.user;
              const big = b.armored;
              removeSegs(b, new Set([0]), 0);
              lose(user, big);
              if (ended) return;
            }
          }
        }

        // spiders zigzag at Colin
        for (let i = spiders.length - 1; i >= 0; i--) {
          const sp = spiders[i];
          sp.age += dt;
          sp.flash = Math.max(0, sp.flash - dt);
          sp.y += 150 * dt;
          const tx = colin.x + Math.sin(sp.age * 4 + sp.ph) * 230;
          sp.x += clamp(tx - sp.x, -380 * dt, 380 * dt);
          if (sp.y > ARENA.y + ARENA.h + 60) {
            spiders.splice(i, 1);
            continue;
          }
          if (inv <= 0 && circlesHit(sp.x, sp.y, 36, colin.x, colin.y, COLIN_R)) {
            spiders.splice(i, 1);
            if (shield) {
              shield = false;
              inv = 0.8;
              ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 500);
              ctx.fx.popText(colin.x, colin.y - 90, 'SHIELD!', COLORS.cyan, 56);
            } else {
              lose(sp.user, true);
              if (ended) return;
            }
          }
        }

        for (let i = beams.length - 1; i >= 0; i--) {
          beams[i].age += dt;
          if (beams[i].age > 0.9) beams.splice(i, 1);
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

        g.fillStyle = '#05060f';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        for (const s of stars) {
          g.fillStyle = `rgba(200,210,255,${0.2 + s.z * 0.5})`;
          g.fillRect(Math.round(s.x), Math.round(s.y), 3, 3);
        }
        // Colin's zone floor line
        g.fillStyle = 'rgba(34,230,255,0.12)';
        g.fillRect(0, FIELD_TOP + COLIN_ROW * CELL, W, 4);

        // crystals
        for (const c of crystals.values()) sprite(g, 'crystal', crystalPal(c.hp), cellX(c.c), cellY(c.r), CELL - 4);

        // worms: tail first so heads sit on top
        for (const b of bugs) {
          const col = b.tier ? tierColor(b.tier) : '#47e07a';
          for (let i = b.segs.length - 1; i >= 0; i--) {
            const s = b.segs[i];
            if (s.c < 0 || s.c >= COLS) continue;
            const p = segPos(b, s);
            const hit = (b.flash || 0) > 0;
            if (i === 0) sprite(g, 'head', bugPal(col, hit, b.armored), p.x, p.y, CELL + 4);
            else sprite(g, 'seg', bugPal(col, hit, b.armored), p.x, p.y, CELL - 4);
            if (s.hp > 1) {
              g.strokeStyle = '#ffd84a';
              g.lineWidth = 3;
              g.strokeRect(p.x - 22, p.y - 22, 44, 44);
            }
          }
          const h = b.segs[0];
          if (b.label && h.c >= 0 && h.c < COLS) {
            const p = segPos(b, h);
            text(g, b.label, clamp(p.x, 170, W - 170), p.y - 40, { size: b.armored ? 40 : 32, color: tierColor(b.tier), stroke: '#000', maxW: 340 });
          }
        }

        // spiders
        for (const sp of spiders) {
          const col = tierColor(sp.tier);
          const wob = 1 + 0.08 * Math.sin(sp.age * 18);
          sprite(g, 'spider', sp.flash > 0 ? { X: '#fff', Y: '#fff', E: '#fff' } : { X: col, Y: '#3a2050', E: '#fff' }, sp.x, sp.y, 110 * wob);
          bar(g, sp.x - 40, sp.y - 66, 80, 10, sp.hp / sp.maxHp, COLORS.red);
          if (sp.user) text(g, sp.user, clamp(sp.x, 170, W - 170), sp.y - 84, { size: 32, color: col, stroke: '#000', maxW: 340 });
        }

        // smart-bomb beams
        for (const bm of beams) {
          const k = bm.age / 0.9;
          const y = cellY(bm.r);
          g.globalAlpha = 1 - k;
          g.fillStyle = tierColor(bm.tier);
          g.fillRect(0, y - 22, W, 44);
          g.fillStyle = '#fff';
          g.fillRect(0, y - 8, W, 16);
          g.globalAlpha = 1;
          text(g, `❤️ ${bm.user} BOMB`, W / 2, y - 60 - k * 30, { size: 38, color: tierColor(bm.tier), stroke: '#000', maxW: 700 });
        }

        // lasers
        g.fillStyle = '#7dfcff';
        for (const s of shots) g.fillRect(s.x - 4, s.y - 18, 8, 30);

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

        // Colin's cannon (blinks while invulnerable)
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          sprite(g, 'cannon', CANNON_PAL, colin.x, colin.y + 14, 120);
          drawColin(g, colin.x, colin.y - 56, 62, inv > 0.8 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 6;
            g.setLineDash([12, 10]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(colin.x, colin.y, 88, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }

        // HUD
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          sprite(g, 'cannon', CANNON_PAL, 56 + i * 64, ARENA.y + 40, 50);
        }
        g.globalAlpha = 1;
        text(g, `SCORE ${String(score).padStart(6, '0')}`, W - 40, ARENA.y + 40, { size: 40, align: 'right', color: '#fff' });
        if (shield) text(g, 'SHIELD', 260, ARENA.y + 40, { size: 34, color: COLORS.cyan, glow: COLORS.cyan, align: 'left' });
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED THE STORM',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · score ${score}`,
          mvp: top ? top.user : null,
        };
      },
    };
  },
};
