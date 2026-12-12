// ROAD RUSH: a neon night-city lane crosser. Colin hops one tile at a time across 5 roads and a glowing
// canal (riding floating platforms) to fill the 5 goal slots. Every gift sends a labeled vehicle down a
// lane (bigger gift = longer + faster; 100+ = a huge rig through every road lane; 300+ also a canal
// storm). Taps send small scooters that only knock Colin back a row. Heart gifts drop a star shield
// next to him. No randomness decides any gift's effect.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const TILE = 72;
export const COLS = 15;
export const ROWS = 14;
export const GOAL_ROW = 0;
export const WATER_ROWS = [1, 2, 3, 4, 5];
export const MEDIAN_ROW = 6;
export const TRAFFIC_ROWS = [7, 8, 9, 10, 11];
export const START_ROW = 12; // row 13 is the HUD strip
export const SLOTS = 5;
export const SLOT_X = Array.from({ length: SLOTS }, (_, i) => 108 + i * 216);
export const INVULN_S = 1.2;
export const HOP_AIR_S = 0.1;
export const HOP_GAP_S = 0.08;
export const HOLD_REPEAT_S = 0.24; // holding a key hops again only this often
export const TURBO_CD_S = 2.5;
export const STORM_S = 8;
export const LIKES_PER_SCOOTER = 8;
export const SCOOTER_MIN_GAP_S = 0.4;
export const MAX_GIFT_VEHICLES = 26;
export const MAX_PENDING = 30;
export const GOAL_POINTS = 500;
export const ROW_POINTS = 10;
export const HIT_PAD = 22; // vehicle half-width padding for the hit test
export const COLIN_HALF = 26;

export const rowY = (r) => ARENA.y + 6 + r * TILE + TILE / 2;
export const isTrafficRow = (r) => r >= 7 && r <= 11;
export const isWaterRow = (r) => r >= 1 && r <= 5;
export const laneDir = (row) => (row % 2 === 0 ? 1 : -1);
export const laneFor = (n) => TRAFFIC_ROWS[((n % TRAFFIC_ROWS.length) + TRAFFIC_ROWS.length) % TRAFFIC_ROWS.length];

/** What one gift sends down the road. len is in tiles, speed in px/s. */
export function vehiclePlan(delta) {
  const d = Math.max(1, delta | 0);
  const rig = d >= 100;
  return {
    count: rig ? TRAFFIC_ROWS.length : d < 30 ? 1 : 2,
    len: rig ? 5 : d < 5 ? 1.4 : d < 30 ? 1.8 : 2.8,
    speed: rig ? 520 : clamp(Math.round(170 + Math.sqrt(d) * 22), 170, 480),
    rig,
    storm: d >= 300,
  };
}

/** Tap scooters the like counter has earned (before the per-second throttle). */
export const scootersFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_SCOOTER);

/** Index of the open goal slot Colin is lined up with, or -1. */
export function goalSlotAt(x, filled) {
  let best = -1;
  let bd = 85;
  for (let i = 0; i < SLOT_X.length; i++) {
    if (filled[i]) continue;
    const d = Math.abs(x - SLOT_X[i]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** First platform that Colin's x is standing on, or null. */
export function platformUnder(x, platforms, row) {
  for (const p of platforms) if (p.row === row && Math.abs(x - p.x) < p.w / 2 - 8) return p;
  return null;
}

/** Does a vehicle at (vx, width w) hit Colin at cx? */
export const vehicleHits = (vx, w, cx) => Math.abs(vx - cx) < w / 2 + HIT_PAD + COLIN_HALF * 0.4;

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
export const SPRITES = {
  car: [
    '...BBBBBB...',
    '..BBWWBWWB..',
    '.BBBBBBBBBBB',
    'BBAAAAAAAAAH',
    'BBBBBBBBBBBB',
    '.KK......KK.',
  ],
  truck: [
    'TTTTTTTTTTTBBB..',
    'TTTTTTTTTTTBWWB.',
    'TTTTTTTTTTTBWWBB',
    'TTTTTTTTTTTBBBBH',
    'AAAAAAAAAAAAAAAA',
    '.KK..KK....KK...',
  ],
  scooter: [
    '..WB.',
    '..BB.',
    '.BBBB',
    'KBBBK',
  ],
  star: [
    '...Y...',
    '...Y...',
    'YYYYYYY',
    '.YYWYY.',
    '..YYY..',
    '.YY.YY.',
    'YY...YY',
  ],
  runner: [
    '..BBB..',
    '.BBBBB.',
    'BBBBBBB',
    'B.BBB.B',
    '..B.B..',
    '.KK.KK.',
  ],
};

const cache = new Map();
/** Draw a sprite centered at (x, y), `w` wide, `h` tall (defaults to its aspect). Cached offscreen in the browser. */
function sprite(g, name, pal, x, y, w, h) {
  const rows = SPRITES[name];
  const cols = rows[0].length;
  const hh = h || (w / cols) * rows.length;
  const key = name + JSON.stringify(pal);
  let img = cache.get(key);
  if (!img && typeof OffscreenCanvas !== 'undefined') {
    img = new OffscreenCanvas(cols, rows.length);
    paint(img.getContext('2d'), rows, pal, 0, 0, 1, 1);
    if (cache.size > 300) cache.clear();
    cache.set(key, img);
  }
  if (img) {
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(img, x - w / 2, y - hh / 2, w, hh);
    g.imageSmoothingEnabled = smooth;
  } else paint(g, rows, pal, x - w / 2, y - hh / 2, w / cols, hh / rows.length);
}
function paint(c, rows, pal, ox, oy, px, py) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const col = pal[row[i]];
      if (!col) continue;
      c.fillStyle = col;
      c.fillRect(ox + i * px, oy + j * py, Math.ceil(px), Math.ceil(py));
    }
  });
}
const vPal = (col) => ({ B: col, T: col, W: '#bff6ff', A: '#ffffff', H: '#fff7a8', K: '#05050a' });

export default {
  id: 'roadrush',
  title: 'ROAD RUSH',
  hook: 'Send a 🌹 = a truck with your name on it',
  howTo: ['Arrows / WASD hop · SPACE = turbo hop', 'Gifts send named trucks · taps = scooters', '❤️ gift = star shield · 100+ = giant rig'],
  durationMs: 150_000,

  create(ctx) {
    const colin = { x: W / 2, row: START_ROW, dispY: rowY(START_ROW), air: 0, face: { dx: 0, dy: -1 } };
    let lives = LIVES;
    let inv = 0;
    let shield = false;
    let t = 0;
    let ended = false;
    let score = 0;
    let bestRow = START_ROW;
    let likeAcc = 0;
    let scooterCd = 0;
    let hopCd = 0;
    let turboCd = 0;
    let stormT = 0;
    let stormUser = null;
    let giftN = 0;
    let lastHitBy = null;
    let bonk = 0;
    const held = new Map(); // code -> seconds held
    const filled = new Array(SLOTS).fill(false);
    const filledCount = () => filled.filter(Boolean).length;
    const vehicles = []; // { row, x, w, v, label, user, tier, amb, kind }
    const platforms = []; // { row, x, w, v0 }
    const pending = []; // { at, spec }
    const pickups = []; // { row, x, vx, user, tier, ttl }
    const booms = [];
    const board = new Map();

    const rec = (e) => {
      const r = board.get(e.user) || { diamonds: 0, hits: 0, tier: e.tier };
      r.tier = e.tier;
      board.set(e.user, r);
      return r;
    };

    // Ambient traffic and platforms are always there.
    for (const row of TRAFFIC_ROWS) {
      const dir = laneDir(row);
      const sp = 110 + ((row * 37) % 70);
      for (let i = 0; i < 2; i++) {
        const len = i ? 1.5 : 2.2;
        vehicles.push({ row, x: i * (W / 2) + ((row * 131) % 300) + 80, w: len * TILE, v: dir * sp, amb: true, kind: len > 2 ? 'truck' : 'car', col: ['#6a3cff', '#1fb6c9', '#b0186a', '#4a5cff'][(row + i) % 4] });
      }
    }
    for (const row of WATER_ROWS) {
      const dir = laneDir(row + 1);
      const sp = 70 + ((row * 29) % 60);
      for (let i = 0; i < 3; i++) {
        platforms.push({ row, x: i * (W / 3) + ((row * 53) % 100) + 60, w: (i % 2 ? 2 : 3) * TILE, v0: dir * sp });
      }
    }

    function boom(x, y, col, size) {
      booms.push({ x, y, age: 0, col, size });
      if (booms.length > 24) booms.shift();
    }

    function spawn(spec) {
      const dir = laneDir(spec.row);
      const w = spec.len * TILE;
      vehicles.push({
        row: spec.row,
        x: dir > 0 ? -w / 2 - 10 : W + w / 2 + 10,
        w,
        v: dir * spec.speed,
        label: spec.label,
        user: spec.user,
        tier: spec.tier,
        kind: spec.len >= 2 ? 'truck' : spec.kind || 'car',
        rig: !!spec.rig,
        col: spec.col,
        amb: false,
      });
      let n = 0;
      for (const v of vehicles) if (!v.amb && !v.scooter) n++;
      if (n > MAX_GIFT_VEHICLES) {
        const i = vehicles.findIndex((v) => !v.amb && !v.scooter);
        if (i >= 0) vehicles.splice(i, 1);
      }
    }

    function respawn() {
      colin.row = START_ROW;
      colin.x = W / 2;
      colin.air = 0;
      bestRow = START_ROW;
    }

    function endGame(res) {
      ended = true;
      ctx.end(res);
    }

    function lose(user, why) {
      if (ended || inv > 0) return;
      if (shield) {
        shield = false;
        inv = 0.8;
        ctx.fx.burst(colin.x, colin.dispY, COLORS.cyan, 30, 500);
        ctx.fx.popText(colin.x, colin.dispY - 90, 'SHIELD!', COLORS.cyan, 56);
        if (why === 'water') respawn();
        return;
      }
      lives -= 1;
      inv = INVULN_S;
      if (user) {
        lastHitBy = user;
        const r = board.get(user);
        if (r) r.hits += 1;
      }
      const water = why === 'water';
      const col = water ? COLORS.cyan : COLORS.red;
      boom(colin.x, colin.dispY, col, 130);
      ctx.fx.burst(colin.x, colin.dispY, col, 30, 450);
      ctx.fx.shake(0.7);
      ctx.fx.flash(col, 0.35);
      ctx.fx.popText(colin.x, colin.dispY - 90, water ? 'SPLASH!' : 'SPLAT!', col, 54);
      respawn();
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        const mvp = pickMvp(board);
        endGame({
          winner: 'chat',
          title: water ? 'COLIN SWAM WITH THE FISH' : 'COLIN GOT FLATTENED',
          sub: `finished off by ${lastHitBy || mvp || 'the traffic'} · score ${score}`,
          mvp,
        });
      }
    }

    function fillSlot(i) {
      filled[i] = true;
      score += GOAL_POINTS;
      const cx = SLOT_X[i];
      const cy = rowY(GOAL_ROW);
      boom(cx, cy, COLORS.gold, 160);
      ctx.fx.burst(cx, cy, COLORS.gold, 40, 600);
      ctx.fx.popText(cx, cy + 70, `HOME! +${GOAL_POINTS}`, COLORS.gold, 48);
      ctx.fx.flash(COLORS.gold, 0.25);
      respawn();
      inv = 0.8;
      if (filledCount() >= SLOTS && !ended) {
        endGame({ winner: 'colin', title: 'COLIN MADE IT HOME', sub: `all ${SLOTS} slots filled · score ${score}`, mvp: pickMvp(board) });
      }
    }

    function hop(dx, dy, n = 1) {
      if (ended || hopCd > 0 || colin.air > 0.04) return false;
      colin.face = { dx, dy };
      let row = clamp(colin.row + dy * n, GOAL_ROW, START_ROW);
      const nx = clamp(colin.x + dx * TILE * n, 40, W - 40);
      if (row === GOAL_ROW) {
        const slot = goalSlotAt(nx, filled);
        if (slot < 0) { // wall or taken slot: bump, stay put
          hopCd = HOP_GAP_S;
          ctx.fx.popText(colin.x, colin.dispY - 80, 'BONK', COLORS.white, 36);
          return false;
        }
        colin.x = SLOT_X[slot];
        colin.row = GOAL_ROW;
        fillSlot(slot);
        hopCd = HOP_GAP_S;
        return true;
      }
      if (row === colin.row && nx === colin.x) return false;
      colin.row = row;
      colin.x = nx;
      colin.air = HOP_AIR_S;
      hopCd = HOP_GAP_S;
      if (row < bestRow) {
        score += (bestRow - row) * ROW_POINTS;
        bestRow = row;
      }
      return true;
    }

    function laneSpeedMul(row) {
      return isWaterRow(row) && stormT > 0 ? 1 + 1.4 * Math.min(1, stormT / 1.2) : 1;
    }

    function startStorm(user, tier) {
      stormT = STORM_S;
      stormUser = user;
      ctx.fx.shake(0.9);
      ctx.fx.flash('#6a3cff', 0.4);
      ctx.fx.popText(W / 2, ARENA.y + 330, `⚡ ${user}'s STORM!`, tierColor(tier), 54);
      ctx.say(`${user} whipped up a canal storm!`, 3);
    }

    function queueRig(e, delayBase = 0) {
      TRAFFIC_ROWS.forEach((row, i) => {
        if (pending.length >= MAX_PENDING) return;
        const p = vehiclePlan(Math.max(100, e.delta || 100));
        pending.push({ at: t + delayBase + i * 0.7, spec: { row, len: p.len, speed: p.speed, label: e.user, user: e.user, tier: e.tier, kind: 'truck', rig: true, col: tierColor(e.tier) } });
      });
    }

    return {
      // test hooks only
      debug: {
        hit: (user) => lose(user, 'car'),
        drown: (user) => lose(user, 'water'),
        fill: (i) => { if (!filled[i]) fillSlot(i); },
        get state() { return { lives, row: colin.row, x: colin.x, shield, filled: filledCount(), vehicles: vehicles.length, platforms: platforms.length, pickups: pickups.length, stormT, score }; },
        colin,
      },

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
          // a star on a tile right next to Colin, in his row
          const side = colin.x > W / 2 ? -1 : 1;
          const water = isWaterRow(colin.row);
          pickups.push({ row: colin.row, x: clamp(colin.x + side * TILE * 1.5, 50, W - 50), vx: water ? laneDir(colin.row + 1) * (70 + ((colin.row * 29) % 60)) : 0, user: e.user, tier: e.tier, ttl: 14 });
          if (pickups.length > 5) pickups.shift();
          ctx.fx.popText(W / 2, ARENA.y + 330, `⭐ ${e.user} sent a shield`, col, 44);
          return;
        }
        const p = vehiclePlan(e.delta);
        if (p.rig) {
          queueRig(e);
          ctx.fx.popText(W / 2, ARENA.y + 330, `🚛 ${e.user}'s GIANT RIG!`, COLORS.red, 50);
          if (p.storm) startStorm(e.user, e.tier);
        } else {
          for (let i = 0; i < p.count; i++) {
            const row = laneFor(giftN++);
            if (pending.length < MAX_PENDING) pending.push({ at: t + i * 0.5, spec: { row, len: p.len, speed: p.speed, label: e.user, user: e.user, tier: e.tier, kind: 'car', col } });
          }
          ctx.fx.popText(W / 2, ARENA.y + 330, `🚚 ${e.user} +${e.delta}💎`, col, 44);
        }
      },

      onBreak(e) {
        if (ended) return;
        const user = e?.user || null;
        if (user) rec(e);
        // whale: canal storm plus two waves of giant rigs through every road lane
        startStorm(user || 'A WHALE', e?.tier);
        const ev = { user: user || '???', tier: e?.tier, delta: Math.max(100, e?.delta || 500) };
        queueRig(ev, 0);
        queueRig(ev, 4);
        ctx.fx.shake(1.2);
        ctx.fx.flash(COLORS.red, 0.5);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        hopCd = Math.max(0, hopCd - dt);
        turboCd = Math.max(0, turboCd - dt);
        scooterCd = Math.max(0, scooterCd - dt);
        colin.air = Math.max(0, colin.air - dt);
        bonk = Math.max(0, bonk - dt);
        if (stormT > 0) {
          stormT = Math.max(0, stormT - dt);
          if (stormT === 0) stormUser = null;
        }

        // delayed spawns
        for (let i = pending.length - 1; i >= 0; i--) {
          if (pending[i].at <= t) {
            spawn(pending[i].spec);
            pending.splice(i, 1);
          }
        }
        // tap scooters (throttled)
        if (scooterCd <= 0 && scootersFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_SCOOTER;
          scooterCd = SCOOTER_MIN_GAP_S;
          const row = laneFor(giftN++);
          const dir = laneDir(row);
          let n = 0;
          for (const v of vehicles) if (v.scooter) n++;
          if (n < 12) vehicles.push({ row, x: dir > 0 ? -40 : W + 40, w: TILE * 0.9, v: dir * 300, kind: 'scooter', scooter: true, amb: false, col: '#ffd84a' });
        }

        // lanes move; ambient wrap around, gift vehicles leave
        for (let i = vehicles.length - 1; i >= 0; i--) {
          const v = vehicles[i];
          v.x += v.v * dt;
          const off = v.v > 0 ? v.x - v.w / 2 > W + 20 : v.x + v.w / 2 < -20;
          if (off) {
            if (v.amb) v.x = v.v > 0 ? -v.w / 2 - rand(20, 260) : W + v.w / 2 + rand(20, 260);
            else vehicles.splice(i, 1);
          }
        }
        for (const p of platforms) {
          p.x += p.v0 * laneSpeedMul(p.row) * dt;
          if (p.v0 > 0 && p.x - p.w / 2 > W + 20) p.x = -p.w / 2 - 20;
          if (p.v0 < 0 && p.x + p.w / 2 < -20) p.x = W + p.w / 2 + 20;
        }

        // input: fresh presses hop; holding repeats slowly
        const k = ctx.keys;
        const dirs = [['ArrowUp', 0, -1], ['ArrowDown', 0, 1], ['ArrowLeft', -1, 0], ['ArrowRight', 1, 0]];
        for (const [code, dx, dy] of dirs) {
          const fresh = ctx.pressed(code);
          const isDown = k.has(code);
          const h = isDown ? (held.get(code) || 0) + dt : 0;
          held.set(code, h);
          if (fresh) {
            held.set(code, 0.0001);
            hop(dx, dy);
          } else if (isDown && h >= HOLD_REPEAT_S) {
            held.set(code, 0.0001);
            hop(dx, dy);
          }
        }
        if (ctx.pressed('Space') && turboCd <= 0 && !ended) {
          if (hop(colin.face.dx, colin.face.dy, 2)) {
            turboCd = TURBO_CD_S;
            ctx.fx.burst(colin.x, colin.dispY, COLORS.gold, 18, 380);
            ctx.fx.popText(colin.x, colin.dispY - 80, 'TURBO!', COLORS.gold, 40);
          }
        }
        if (ended) return;

        // visual hop
        const ty = rowY(colin.row);
        colin.dispY += (ty - colin.dispY) * Math.min(1, dt * 22);

        // canal: ride a platform or drown
        if (isWaterRow(colin.row) && colin.air <= 0) {
          const p = platformUnder(colin.x, platforms, colin.row);
          if (p) {
            colin.x += p.v0 * laneSpeedMul(p.row) * dt;
            if (colin.x < 10 || colin.x > W - 10) lose(null, 'water');
          } else lose(null, 'water');
          if (ended) return;
        }

        // traffic
        if (isTrafficRow(colin.row)) {
          for (let i = vehicles.length - 1; i >= 0; i--) {
            const v = vehicles[i];
            if (v.row !== colin.row || !vehicleHits(v.x, v.w, colin.x)) continue;
            if (inv > 0) break;
            if (v.scooter) {
              // a scooter only shoves Colin back one row
              vehicles.splice(i, 1);
              colin.row = Math.min(START_ROW, colin.row + 1);
              colin.air = HOP_AIR_S;
              bonk = 0.5;
              ctx.fx.burst(colin.x, colin.dispY, COLORS.white, 10, 260);
              ctx.fx.popText(colin.x, colin.dispY - 90, 'BONK!', COLORS.white, 44);
              break;
            }
            boom(v.x, rowY(v.row), v.col || COLORS.pink, 120);
            if (!v.amb) vehicles.splice(i, 1);
            lose(v.user, 'car');
            break;
          }
          if (ended) return;
        }

        // star pickups
        for (let i = pickups.length - 1; i >= 0; i--) {
          const p = pickups[i];
          p.ttl -= dt;
          p.x += p.vx * laneSpeedMul(p.row) * dt;
          if (p.ttl <= 0 || p.x < -40 || p.x > W + 40) { pickups.splice(i, 1); continue; }
          if (p.row === colin.row && Math.abs(p.x - colin.x) < 46) {
            pickups.splice(i, 1);
            shield = true;
            ctx.fx.burst(colin.x, colin.dispY, COLORS.cyan, 30, 450);
            ctx.fx.popText(colin.x, colin.dispY - 100, `${p.user} saved Colin!`, tierColor(p.tier), 50);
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
        g.fillStyle = '#05060f';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);

        const top = (r) => ARENA.y + 6 + r * TILE;
        // rows
        for (let r = 0; r < ROWS; r++) {
          const y = top(r);
          if (r === GOAL_ROW) {
            g.fillStyle = '#0a1230';
            g.fillRect(0, y, W, TILE);
            g.fillStyle = '#2a1050';
            g.fillRect(0, y, W, 8);
          } else if (isWaterRow(r)) {
            g.fillStyle = r % 2 ? '#06284a' : '#073258';
            g.fillRect(0, y, W, TILE);
            g.fillStyle = stormT > 0 ? '#9a7bff' : '#22e6ff';
            g.globalAlpha = 0.35;
            const sp = stormT > 0 ? 90 : 30;
            for (let x = -60; x < W + 60; x += 90) {
              const xx = x + ((t * sp * laneDir(r + 1)) % 90);
              g.fillRect(xx, y + 16 + Math.sin(xx * 0.05 + t * 2) * 5, 36, 4);
              g.fillRect(xx + 45, y + 48 + Math.sin(xx * 0.05 + t * 2) * 5, 24, 4);
            }
            g.globalAlpha = 1;
          } else if (isTrafficRow(r)) {
            g.fillStyle = '#121226';
            g.fillRect(0, y, W, TILE);
            g.fillStyle = 'rgba(255,216,74,0.45)';
            if (r < 11) for (let x = 0; x < W; x += 80) g.fillRect(x, y + TILE - 3, 40, 4);
          } else {
            g.fillStyle = r === MEDIAN_ROW ? '#1d1240' : '#160e30';
            g.fillRect(0, y, W, TILE);
            g.fillStyle = 'rgba(255,255,255,0.05)';
            for (let x = (r % 2) * TILE; x < W; x += TILE * 2) g.fillRect(x, y, TILE, TILE);
          }
        }
        // neon edges
        g.fillStyle = COLORS.pink;
        g.fillRect(0, top(7) - 2, W, 4);
        g.fillRect(0, top(12) - 2, W, 4);
        g.fillStyle = COLORS.cyan;
        g.fillRect(0, top(6) - 2, W, 4);
        g.fillRect(0, top(1) - 2, W, 4);

        // goal slots
        const gy = top(GOAL_ROW);
        for (let i = 0; i < SLOTS; i++) {
          const cx = SLOT_X[i];
          g.fillStyle = '#02030a';
          g.fillRect(cx - 52, gy + 6, 104, TILE - 6);
          g.strokeStyle = filled[i] ? COLORS.gold : COLORS.cyan;
          g.lineWidth = 4;
          g.strokeRect(cx - 52, gy + 8, 104, TILE - 10);
          if (filled[i]) drawColin(g, cx, gy + TILE / 2 + 4, 52, 'ok', t * 1000, false);
          else text(g, 'HOME', cx, gy + TILE / 2 + 6, { size: 22, color: 'rgba(34,230,255,0.6)' });
        }

        // platforms
        for (const p of platforms) {
          const y = top(p.row) + 8;
          g.fillStyle = '#3b2a78';
          g.fillRect(p.x - p.w / 2, y, p.w, TILE - 16);
          g.fillStyle = '#6a52c8';
          g.fillRect(p.x - p.w / 2, y, p.w, 10);
          g.fillStyle = 'rgba(0,0,0,0.35)';
          for (let x = p.x - p.w / 2 + 24; x < p.x + p.w / 2 - 8; x += 24) g.fillRect(x, y + 12, 3, TILE - 30);
          g.strokeStyle = COLORS.cyan;
          g.lineWidth = 3;
          g.strokeRect(p.x - p.w / 2, y, p.w, TILE - 16);
        }

        // vehicles
        for (const v of vehicles) {
          const y = rowY(v.row);
          const dir = v.v > 0 ? 1 : -1;
          g.save();
          g.translate(v.x, y);
          g.scale(dir, 1);
          const col = v.amb ? v.col : v.col || '#ff2d95';
          if (v.kind === 'scooter') sprite(g, 'scooter', vPal(col), 0, 4, v.w, v.w * 0.7);
          else sprite(g, v.kind === 'truck' ? 'truck' : 'car', vPal(col), 0, 2, v.w, TILE * 0.78);
          g.restore();
          // headlight glow
          g.fillStyle = 'rgba(255,247,168,0.22)';
          g.fillRect(dir > 0 ? v.x + v.w / 2 : v.x - v.w / 2 - 50, y - 8, 50, 16);
          if (v.label) text(g, v.label, clamp(v.x, 170, W - 170), y - TILE * 0.5 - 8, { size: v.rig ? 36 : 30, color: tierColor(v.tier), stroke: '#000', maxW: 320 });
        }

        // star pickups
        for (const p of pickups) {
          const y = rowY(p.row);
          const s = 1 + 0.12 * Math.sin(t * 8);
          sprite(g, 'star', { Y: COLORS.gold, W: '#fff' }, p.x, y, 54 * s);
          text(g, p.user, clamp(p.x, 170, W - 170), y - 50, { size: 28, color: tierColor(p.tier), stroke: '#000', maxW: 320 });
        }

        // pixel explosions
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

        // Colin: small pixel runner body + his face
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          const bob = colin.air > 0 ? -10 : 0;
          sprite(g, 'runner', { B: '#ff2d95', K: '#22e6ff' }, colin.x, colin.dispY + 18 + bob, 40, 34);
          drawColin(g, colin.x, colin.dispY - 8 + bob, 46, inv > 0.6 || bonk > 0 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
          if (shield) {
            g.save();
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 5;
            g.setLineDash([10, 8]);
            g.lineDashOffset = -t * 60;
            g.beginPath();
            g.arc(colin.x, colin.dispY + 4, 50, 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }

        // storm banner
        if (stormT > 0) {
          g.fillStyle = 'rgba(106,60,255,0.18)';
          g.fillRect(0, top(1), W, TILE * 5);
          text(g, `⚡ STORM · ${stormUser || ''}`, W / 2, top(3) + TILE / 2, { size: 40, color: '#d8ccff', stroke: '#000', maxW: 700 });
        }

        // HUD strip (row 13): lives, score, turbo
        const hy = top(13) + TILE / 2;
        g.fillStyle = '#0a0818';
        g.fillRect(0, top(13), W, ROWS * 0 + TILE);
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          drawColin(g, 50 + i * 62, hy, 46, 'ok', t * 1000, false);
        }
        g.globalAlpha = 1;
        text(g, `SCORE ${String(score).padStart(6, '0')}`, W - 30, hy, { size: 38, align: 'right', color: '#fff' });
        text(g, `HOME ${filledCount()}/${SLOTS}`, 560, hy - 14, { size: 28, color: COLORS.gold });
        bar(g, 460, hy + 8, 200, 12, 1 - turboCd / TURBO_CD_S, turboCd > 0 ? COLORS.pink : COLORS.cyan);
        if (shield) text(g, 'SHIELD', 270, hy, { size: 30, color: COLORS.cyan, glow: COLORS.cyan, align: 'left' });
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED THE ROAD',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · ${filledCount()}/${SLOTS} home · score ${score}`,
          mvp: top ? top.user : null,
        };
      },
    };
  },
};
