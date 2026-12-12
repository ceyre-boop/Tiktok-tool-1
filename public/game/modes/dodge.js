// SPACE DODGE: a retro arcade shooter. Colin flies a ship at the bottom; every gift launches enemy
// ships labeled with the gifter's @name that swoop down at him (sure, visible, immediate). 100+
// launches a mothership that fires at him. Taps send space junk so free viewers play too. Heart
// gifts drop a shield. Colin can shoot back with Space. No randomness decides any prize.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const INVULN_S = 1.2;
export const SPEED = 700;
export const COLIN_R = 46; // hitbox radius (a bit smaller than the drawn body)
export const LIKES_PER_PEBBLE = 8;
export const PEBBLE_MIN_GAP_S = 0.34; // max ~3 tap pebbles per second
export const MAX_HAZARDS = 70;
export const NEAR_MISS_PX = 30;

/** What one gift event drops. delta = diamonds this event adds. */
export function hazardPlan(delta) {
  const d = Math.max(1, delta | 0);
  const count = d < 5 ? 1 : d < 30 ? 2 : d < 100 ? 4 : Math.min(16, 6 + Math.floor(d / 60));
  const r = clamp(Math.round(20 + Math.sqrt(d) * 3.2), 20, 62); // radius of each rock
  const bigR = d >= 100 ? clamp(Math.round(80 + d / 12), 90, 150) : 0; // the headline meteor
  return { count, r, bigR, shower: d >= 100 };
}

/** Tap pebbles that the like counter has earned (before the per-second throttle). */
export const pebblesFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_PEBBLE);

/** Circle overlap. */
export const circlesHit = (ax, ay, ar, bx, by, br) => (ax - bx) ** 2 + (ay - by) ** 2 <= (ar + br) ** 2;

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
// Each row is one line of pixels; '.' is empty. Letters map to colors per draw call.
const SPRITES = {
  ship: [
    '......A......',
    '.....AAA.....',
    '.....ACA.....',
    '....AACAA....',
    '....AAAAA....',
    '.B..AAAAA..B.',
    '.B.AAAAAAA.B.',
    'BBAAAPAPAAABB',
    'BAAAAPAPAAAAB',
    'BAA.AAAAA.AAB',
    'B...A...A...B',
  ],
  drone1: [
    'X.........X',
    'XX.YYYYY.XX',
    'XXYYYEYYYXX',
    '.XYYYYYYYX.',
    '..X.Y.Y.X..',
  ],
  drone2: [
    '.X.......X.',
    '.XXYYYYYXX.',
    'XXYYYEYYYXX',
    'X.YYYYYYY.X',
    '..X.Y.Y.X..',
  ],
  mother: [
    '.......XXXXXXX.......',
    '....XXXXYYYYYXXXX....',
    '..XXYYYYYYYYYYYYYXX..',
    '.XYYEEYYYYEYYYYEEYYX.',
    'XXXXXXXXXXXXXXXXXXXXX',
    '.X.XX..XX...XX..XX.X.',
    '..X....X.....X....X..',
  ],
  junk: [
    '.GGG.',
    'GGHGG',
    'GHGGG',
    'GGGHG',
    '.GG..',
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
const SHIP_PAL = { A: '#e8e6ff', C: '#22e6ff', P: '#ff2d95', B: '#b0186a' };
const dronePal = (col, hit) => (hit ? { X: '#fff', Y: '#fff', E: '#fff' } : { X: col, Y: '#3a2050', E: '#fff' });

export const SHOT_GAP_S = 0.16;
export const MOTHER_FIRE_S = 1.6;
export const POINTS = { junk: 10, ship: 100, mother: 1000 };
/** Shots it takes to bring a gift ship down: bigger gifts make tougher ships. */
export const shipHp = (delta) => (delta < 5 ? 1 : delta < 30 ? 2 : 3);
export const motherHp = (delta) => clamp(10 + Math.floor(delta / 50), 10, 30);

export default {
  id: 'dodge',
  title: 'SPACE DODGE',
  hook: 'Send a 🌹 = launch a ship at Colin',
  howTo: ['Arrows / WASD fly · SPACE shoots', 'Gifts launch ships with YOUR name on them', 'Taps = space junk · ❤️ gift = shield'],
  durationMs: 150_000,

  create(ctx) {
    const colin = { x: W / 2, y: ARENA.y + ARENA.h - 120 };
    const minY = ARENA.y + ARENA.h * 0.5 + 40;
    const maxY = ARENA.y + ARENA.h - 90;
    let lives = LIVES;
    let inv = 0;
    let shield = false;
    let t = 0;
    let ended = false;
    let likeAcc = 0;
    let pebbleCd = 0;
    let ambientCd = 1.5;
    let nearCd = 0;
    let shotCd = 0;
    let stun = 0; // space junk slows Colin down; only gift ships cost lives
    let warp = 0; // stars rush past after a break
    let score = 0;
    let lastHitBy = null;
    const hazards = []; // { kind: junk|ship|mother|plasma, x,y,vx,vy,r,label,tier,user,big,hp,... }
    const pickups = []; // { x,y,user,tier }
    const shots = []; // Colin's lasers { x,y }
    const booms = []; // pixel explosions { x,y,age,col,size }
    const board = new Map();
    const stars = Array.from({ length: 110 }, () => ({ x: rand(0, W), y: rand(ARENA.y, ARENA.y + ARENA.h), z: Math.random() }));

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };

    function add(h) {
      if (hazards.length >= MAX_HAZARDS) {
        const i = hazards.findIndex((o) => !o.label);
        hazards.splice(i >= 0 ? i : 0, 1);
      }
      hazards.push({ kind: 'ship', vx: 0, near: false, label: null, user: null, tier: null, big: false, hp: 1, age: 0, flash: 0, swoop: 0, ph: rand(0, 6.28), ...h });
    }

    function boom(x, y, col, size) {
      booms.push({ x, y, age: 0, col, size });
      if (booms.length > 30) booms.shift();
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
          title: 'COLIN GOT SHOT DOWN',
          sub: `finished off by ${lastHitBy || mvp || 'space junk'} · score ${score}`,
          mvp,
        });
      }
    }

    function destroy(i) {
      const h = hazards[i];
      hazards.splice(i, 1);
      const pts = POINTS[h.kind] || 0;
      score += pts;
      const col = h.kind === 'junk' ? '#b9b2c9' : tierColor(h.tier);
      boom(h.x, h.y, col, h.kind === 'mother' ? 240 : h.r * 2.4);
      ctx.fx.burst(h.x, h.y, col, h.kind === 'mother' ? 70 : 16, h.kind === 'mother' ? 800 : 380);
      if (pts) ctx.fx.popText(h.x, h.y - 20, `+${pts}`, COLORS.gold, h.kind === 'mother' ? 64 : 40);
      if (h.kind === 'mother') {
        ctx.fx.shake(0.8);
        ctx.fx.popText(W / 2, ARENA.y + 260, `${h.user}'s MOTHERSHIP DOWN!`, tierColor(h.tier), 50);
      }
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
          const n = e.delta >= 30 ? 2 : 1;
          for (let i = 0; i < n; i++) {
            pickups.push({ x: clamp(colin.x + rand(-170, 170), 80, W - 80), y: ARENA.y + 20 - i * 120, user: e.user, tier: e.tier });
          }
          if (pickups.length > 6) pickups.splice(0, pickups.length - 6);
          ctx.fx.popText(W / 2, ARENA.y + 260, `❤️ ${e.user} sent a shield`, col, 44);
          return;
        }
        const p = hazardPlan(e.delta);
        for (let i = 0; i < p.count; i++) {
          // the first ship dives straight at Colin so a gift always matters; the rest swoop in from across the screen
          const x = i === 0 ? clamp(colin.x + rand(-90, 90), 60, W - 60) : rand(90, W - 90);
          add({
            kind: 'ship',
            x,
            x0: x,
            y: ARENA.y - p.r - i * (p.shower ? 90 : 60),
            vy: rand(330, 480),
            swoop: i === 0 ? 0 : rand(70, 160),
            r: p.r,
            hp: shipHp(e.delta),
            label: i < (p.shower ? 3 : 2) ? e.user : null,
            user: e.user,
            tier: e.tier,
          });
        }
        if (p.bigR) {
          add({ kind: 'mother', x: W / 2, x0: W / 2, y: ARENA.y - 80, vy: 140, r: p.bigR, hp: motherHp(e.delta), maxHp: motherHp(e.delta), fireCd: 1, dir: Math.random() < 0.5 ? -1 : 1, label: e.user, user: e.user, tier: e.tier, big: true });
          ctx.fx.popText(W / 2, ARENA.y + 330, 'MOTHERSHIP INCOMING', COLORS.red, 54);
        }
        ctx.fx.popText(W / 2, ARENA.y + 260, `🚀 ${e.user} +${e.delta}💎`, col, 46);
      },

      onBreak(e) {
        // Colin loses a life instantly, warp speed, and a wave of ships crosses the whole width.
        const user = e?.user || null;
        if (user) rec(e);
        const before = lives;
        lose(user, true);
        if (before > 0 && lives > 0) inv = 1.8;
        warp = 2.5;
        const n = 12;
        for (let i = 0; i < n; i++) {
          const x = ((i + 0.5) / n) * W;
          add({ kind: 'ship', x, x0: x, y: ARENA.y - 40 - Math.random() * 700, vy: rand(450, 650), swoop: rand(40, 90), r: rand(30, 48), label: i % 4 === 0 ? user : null, user, tier: e?.tier, big: true });
        }
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        nearCd = Math.max(0, nearCd - dt);
        pebbleCd = Math.max(0, pebbleCd - dt);
        warp = Math.max(0, warp - dt);

        for (const s of stars) {
          s.y += (40 + s.z * 260) * (1 + warp * 3) * dt;
          if (s.y > ARENA.y + ARENA.h) { s.y = ARENA.y; s.x = rand(0, W); }
        }

        // movement
        const k = ctx.keys;
        const dx = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
        const dy = (k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0);
        stun = Math.max(0, stun - dt);
        const sp = SPEED * (stun > 0 ? 0.35 : 1);
        colin.x = clamp(colin.x + dx * sp * dt, 70, W - 70);
        colin.y = clamp(colin.y + dy * sp * dt, minY, maxY);

        // Colin's lasers (two, from the wingtips)
        shotCd -= dt;
        if ((ctx.pressed('Space') || k.has('Space')) && shotCd <= 0) {
          shotCd = SHOT_GAP_S;
          shots.push({ x: colin.x - 34, y: colin.y - 40 }, { x: colin.x + 34, y: colin.y - 40 });
        }
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.y -= 1400 * dt;
          let hit = s.y < ARENA.y - 20;
          for (let j = hazards.length - 1; j >= 0 && !hit; j--) {
            const h = hazards[j];
            if (h.kind === 'plasma' || !circlesHit(s.x, s.y, 8, h.x, h.y, h.r)) continue;
            hit = true;
            h.hp -= 1;
            h.flash = 0.08;
            if (h.hp <= 0) destroy(j);
          }
          if (hit) shots.splice(i, 1);
        }

        // tap junk (throttled)
        if (pebbleCd <= 0 && pebblesFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_PEBBLE;
          pebbleCd = PEBBLE_MIN_GAP_S;
          add({ kind: 'junk', x: rand(60, W - 60), y: ARENA.y - 20, vy: rand(300, 420), r: 16, pebble: true, spin: rand(-3, 3) });
        }
        // ambient junk so a quiet stream is never dead
        ambientCd -= dt;
        if (ambientCd <= 0) {
          ambientCd = rand(1.6, 2.8);
          add({ kind: 'junk', x: rand(60, W - 60), y: ARENA.y - 20, vy: rand(280, 380), r: 16, pebble: true, spin: rand(-3, 3) });
        }

        for (let i = hazards.length - 1; i >= 0; i--) {
          const h = hazards[i];
          h.age += dt;
          h.flash = Math.max(0, h.flash - dt);
          if (h.kind === 'mother') {
            // drops in, then patrols side to side firing plasma; after 14s it dives at Colin
            if (h.age < 14) {
              if (h.y < ARENA.y + 260) h.y += h.vy * dt;
              h.x += h.dir * 220 * dt;
              if (h.x > W - h.r) { h.x = W - h.r; h.dir = -1; }
              if (h.x < h.r) { h.x = h.r; h.dir = 1; }
              h.fireCd -= dt;
              if (h.fireCd <= 0 && h.y > ARENA.y + 60) {
                h.fireCd = MOTHER_FIRE_S;
                const ang = Math.atan2(colin.y - h.y, colin.x - h.x);
                for (const off of [-0.22, 0, 0.22]) {
                  add({ kind: 'plasma', x: h.x, y: h.y + 30, vx: Math.cos(ang + off) * 420, vy: Math.sin(ang + off) * 420, r: 14, user: h.user, tier: h.tier });
                }
              }
            } else h.y += 520 * dt;
          } else {
            if (h.swoop) h.x = clamp(h.x0 + Math.sin(h.age * 2.6 + h.ph) * h.swoop, 40, W - 40);
            else h.x += h.vx * dt;
            h.y += h.vy * dt;
          }
          if (h.y - h.r > ARENA.y + ARENA.h || h.x < -60 || h.x > W + 60) {
            hazards.splice(i, 1);
            continue;
          }
          if (circlesHit(h.x, h.y, h.r * 0.8, colin.x, colin.y, COLIN_R)) {
            if (inv > 0) continue; // blinking: pass through
            hazards.splice(i, 1);
            if (h.pebble) {
              stun = 0.6;
              ctx.fx.burst(colin.x, colin.y - 40, COLORS.white, 10, 260);
              ctx.fx.popText(colin.x, colin.y - 100, 'BONK!', COLORS.white, 44);
              continue;
            }
            if (shield) {
              shield = false;
              inv = 0.6;
              ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 500);
              ctx.fx.popText(colin.x, colin.y - 90, 'SHIELD!', COLORS.cyan, 56);
            } else lose(h.user, h.big);
            if (ended) return;
            continue;
          }
          if (circlesHit(h.x, h.y, h.r, colin.x, colin.y, COLIN_R + NEAR_MISS_PX)) h.near = true;
          if (h.near && !h.counted && h.y > colin.y + 10) {
            h.counted = true;
            if (nearCd <= 0 && inv <= 0) {
              nearCd = 0.7;
              ctx.fx.popText(colin.x, colin.y - 100, 'CLOSE!', COLORS.gold, 52);
            }
          }
        }

        for (let i = pickups.length - 1; i >= 0; i--) {
          const p = pickups[i];
          p.y += 170 * dt;
          if (circlesHit(p.x, p.y, 36, colin.x, colin.y, COLIN_R)) {
            pickups.splice(i, 1);
            shield = true;
            ctx.fx.burst(colin.x, colin.y, COLORS.cyan, 30, 450);
            ctx.fx.popText(colin.x, colin.y - 110, `${p.user} saved Colin!`, tierColor(p.tier), 54);
          } else if (p.y > ARENA.y + ARENA.h + 40) pickups.splice(i, 1);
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

        // deep space + starfield
        g.fillStyle = '#04030a';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        for (const s of stars) {
          const len = 3 + s.z * 4 + warp * 30 * s.z;
          g.fillStyle = s.z > 0.8 ? '#ffd84a' : s.z > 0.6 ? '#22e6ff' : `rgba(220,220,255,${0.3 + s.z * 0.6})`;
          g.fillRect(Math.round(s.x), Math.round(s.y), s.z > 0.5 ? 4 : 3, len);
        }

        // hazards
        for (const h of hazards) {
          const col = tierColor(h.tier) || COLORS.pink;
          if (h.kind === 'junk') {
            sprite(g, 'junk', { G: '#5d566e', H: '#9a92b0' }, h.x, h.y, h.r * 2.2);
          } else if (h.kind === 'plasma') {
            g.fillStyle = Math.floor(t * 20) % 2 ? '#ff4d4d' : '#ffd84a';
            g.fillRect(h.x - 9, h.y - 9, 18, 18);
            g.fillStyle = '#fff';
            g.fillRect(h.x - 4, h.y - 4, 8, 8);
          } else if (h.kind === 'mother') {
            sprite(g, 'mother', dronePal(col, h.flash > 0), h.x, h.y, h.r * 2.4);
            bar(g, h.x - 110, h.y - h.r * 0.75 - 26, 220, 14, h.hp / h.maxHp, COLORS.red);
          } else {
            const frame = Math.floor(h.age * 6 + h.ph) % 2 ? 'drone1' : 'drone2';
            sprite(g, frame, dronePal(col, h.flash > 0), h.x, h.y, h.r * 2.2);
          }
          if (h.label) {
            text(g, h.label, clamp(h.x, 170, W - 170), h.y - h.r * (h.kind === 'mother' ? 0.75 : 0.6) - (h.kind === 'mother' ? 52 : 24), { size: h.big ? 44 : 34, color: tierColor(h.tier), stroke: '#000', maxW: 340 });
          }
        }

        // shield pickups
        for (const p of pickups) {
          const s = 1 + 0.12 * Math.sin(t * 8);
          sprite(g, 'shield', { C: COLORS.cyan, W: '#fff' }, p.x, p.y, 64 * s);
          text(g, p.user, clamp(p.x, 170, W - 170), p.y - 56, { size: 32, color: tierColor(p.tier), stroke: '#000', maxW: 340 });
        }

        // lasers
        g.fillStyle = '#7dfcff';
        for (const s of shots) g.fillRect(s.x - 3, s.y - 18, 6, 26);

        // pixel explosions: squares flying out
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
          const flame = 18 + Math.sin(t * 40) * 8;
          g.fillStyle = '#ffd84a';
          g.fillRect(colin.x - 20, colin.y + 48, 10, flame);
          g.fillRect(colin.x + 10, colin.y + 48, 10, flame);
          g.fillStyle = '#ff6a1a';
          g.fillRect(colin.x - 18, colin.y + 48, 6, flame * 0.6);
          g.fillRect(colin.x + 12, colin.y + 48, 6, flame * 0.6);
          sprite(g, 'ship', SHIP_PAL, colin.x, colin.y + 8, 130);
          drawColin(g, colin.x, colin.y - 64, 64, inv > 0.6 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 6;
            g.setLineDash([12, 10]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(colin.x, colin.y, 92, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }

        // arcade HUD: lives as mini ships, score
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          sprite(g, 'ship', SHIP_PAL, 56 + i * 64, ARENA.y + 46, 50);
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
          title: 'COLIN SURVIVED',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · score ${score}`,
          mvp: top ? top.user : null,
        };
      },
    };
  },
};
