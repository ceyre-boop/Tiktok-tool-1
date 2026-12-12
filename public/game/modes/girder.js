// GIRDER CLIMB: a night-time construction-site climber. Colin starts at the bottom girder and must
// climb ladders to the top where the villain robot CHAT-BOT lives. Every gift makes CHAT-BOT throw
// crates labeled with the gifter's @name (more diamonds = more and faster crates). 100+ also lights a
// named fireball that hunts Colin along the girders. Taps rain bolts that only stun. Heart gifts hand
// Colin a hammer. No randomness decides any gift's effect.

import { ARENA, W, isHeartGift, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const LIVES = 3;
export const INVULN_S = 1.6;
export const GIRDERS = 6;
export const BASE_Y = 1295; // surface of the bottom girder (centre)
export const GAP_Y = 150; // vertical distance between girders
export const TILT = 18; // half of the slope drop across a girder
export const WALK = 230;
export const CLIMB = 140;
export const JUMP_V = 700;
export const GRAVITY = 2400;
export const GOAL_X = 300; // Colin wins by reaching this spot on the top girder
export const START_X = 560;
export const LIKES_PER_BOLT = 8;
export const BOLT_MIN_GAP_S = 0.34;
export const HAMMER_S = 6;
export const HAMMER_MAX_S = 14;
export const MAX_CRATES = 36;
export const MAX_BOLTS = 14;
export const MAX_FIREBALLS = 3;
export const MAX_QUEUE = 30;
export const AMBIENT_CRATE_S = 2.8;
export const POINTS = { jump: 100, crate: 200, bolt: 10, fireball: 500 };

/** Rolling direction on girder i: odd girders roll right, even roll left (so crates zig-zag down). */
export const dirOf = (i) => (i % 2 === 1 ? 1 : -1);
/** Walkable x range of girder i: the downhill end stops short so crates can drop off it. */
export const girderSpan = (i) => (dirOf(i) === 1 ? [0, W - 120] : [120, W]);
/** Surface height of girder i at x. Sloped toward its rolling direction. */
export const girderY = (i, x) => BASE_Y - i * GAP_Y + dirOf(i) * TILT * ((clamp(x, 0, W) / W - 0.5) * 2);

/** LADDERS[k] = two ladders joining girder k and k+1. */
export const LADDERS = [
  [780, 900],
  [180, 300],
  [800, 920],
  [180, 300],
  [800, 920],
];
/** Deterministic rule: every other crate (even serial, by throw order) takes the ladders, falling through
 *  every other ladder it meets (1st, 3rd, ...). The other crates roll the whole girder and drop off its end.
 *  `crossed` = how many ladders this crate has met so far (1-based). */
export const crateDrops = (serial, crossed) => serial % 2 === 0 && crossed % 2 === 1;

/** What one gift event throws. delta = diamonds this event adds. */
export function cratePlan(delta) {
  const d = Math.max(1, delta | 0);
  const count = d < 5 ? 1 : d < 30 ? 2 : d < 100 ? 3 : Math.min(10, 4 + Math.floor(d / 60));
  const speed = clamp(Math.round(200 + Math.sqrt(d) * 10), 200, 360);
  const r = clamp(Math.round(24 + Math.sqrt(d) * 1.1), 24, 36);
  return { count, speed, r, gap: d >= 100 ? 0.35 : 0.5, fireball: d >= 100 };
}

/** Bolts that the like counter has earned (before the per-second throttle). */
export const boltsFromLikes = (acc) => Math.floor(Math.max(0, acc) / LIKES_PER_BOLT);

/** Circle overlap. */
export const circlesHit = (ax, ay, ar, bx, by, br) => (ax - bx) ** 2 + (ay - by) ** 2 <= (ar + br) ** 2;

/** Hammer seconds after a heart gift (adds to what is left, capped). */
export const hammerTime = (left) => Math.min(HAMMER_MAX_S, Math.max(0, left) + HAMMER_S);

/** Who hurt Colin most (hits), tie/none -> biggest gifter. board: Map(user -> {diamonds, hits}). */
export function pickMvp(board) {
  let best = null;
  for (const [user, r] of board) {
    if (!best || r.hits > best.r.hits || (r.hits === best.r.hits && r.diamonds > best.r.diamonds)) best = { user, r };
  }
  return best ? best.user : null;
}

const rand = (a, b) => a + Math.random() * (b - a);
const TOP = GIRDERS - 1;

// ---------- pixel sprites (original designs) ----------
const SPRITES = {
  robot: [
    '.......RR.......',
    '.......AA.......',
    '...AAAAAAAAAA...',
    '..AAVVVVVVVVAA..',
    '..AAVRRVVRRVAA..',
    '..AAVVVVVVVVAA..',
    '...AAAAAAAAAA...',
    '.....BBBBBB.....',
    '..AAAAAAAAAAAA..',
    'AAAAAPPAAPPAAAAA',
    'AAAA.AAAAAA.AAAA',
    'AA...AAAAAA...AA',
    '.....BB..BB.....',
    '....BBBB.BBBB...',
  ],
  robotUp: [
    '.......RR.......',
    '.......AA.......',
    '...AAAAAAAAAA...',
    '..AAVVVVVVVVAA..',
    '..AAVRRVVRRVAA..',
    '..AAVVVVVVVVAA..',
    'A..AAAAAAAAAA..A',
    'A....BBBBBB....A',
    'AA.AAAAAAAAAA.AA',
    '..AAAPPAAPPAAA..',
    '...AAAAAAAAAA...',
    '...AAAAAAAAAA...',
    '.....BB..BB.....',
    '....BBBB.BBBB...',
  ],
  crate: [
    'DDDDDDDD',
    'DLLLLLLD',
    'DLDLLDLD',
    'DLLDDLLD',
    'DLLDDLLD',
    'DLDLLDLD',
    'DLLLLLLD',
    'DDDDDDDD',
  ],
  worker: [
    '.OOOOOOO.',
    'SOOOOOOOS',
    'SOOWWWOOS',
    'S.OOOOO.S',
    '..OOOOO..',
    '..BB.BB..',
    '..BB.BB..',
    '.KKK.KKK.',
  ],
  fire: [
    '...O...',
    '..OOO..',
    '.OOYOO.',
    '.OYYYO.',
    'OOYWYOO',
    'OYYWYYO',
    'OOYYYOO',
    '.OOOOO.',
  ],
  hammer: [
    '.HHHHH.',
    'HHHHHHH',
    'HHHHHHH',
    '...S...',
    '...S...',
    '...S...',
    '...S...',
  ],
  hat: [
    '..YYYY..',
    '.YYYYYY.',
    'YYYYYYYY',
    'YYYYYYYY',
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
const ROBOT_PAL = { A: '#9aa6c4', V: '#10142a', R: '#ff3b3b', B: '#4a5370', P: '#22e6ff' };
const crateColors = (tier, hit) => (hit ? { D: '#fff', L: '#fff' } : { D: '#5a3a1e', L: tier ? tierColor(tier) : '#b9803c' });
const WORKER_PAL = { O: '#ff8a1a', S: '#ffd84a', W: '#fff', B: '#2c3a66', K: '#222' };

export default {
  id: 'girder',
  title: 'GIRDER CLIMB',
  hook: 'Send a 🌹 = CHAT-BOT throws a crate at Colin',
  howTo: ['← → walk · ↑ ↓ ladders · SPACE jumps', 'Gifts = crates with YOUR name · taps = bolts', '❤️ gift = hammer for Colin'],
  durationMs: 150_000,

  create(ctx) {
    const colin = { x: START_X, y: girderY(0, START_X), gi: 0, vy: 0, air: false, climb: null, face: 1 };
    const arrive = Array.from({ length: GIRDERS }, () => null);
    arrive[0] = START_X;
    let lives = LIVES;
    let inv = 0;
    let stun = 0;
    let stunCd = 0;
    let hammer = 0;
    let hammerUser = null;
    let hammerTier = null;
    let swing = 0;
    let t = 0;
    let ended = false;
    let likeAcc = 0;
    let boltCd = 0;
    let ambientCd = 2;
    let queueCd = 0;
    let serial = 0;
    let throwAnim = 0;
    let score = 0;
    let lastHitBy = null;
    const crates = []; // { x,y,gi,mode:roll|ladder|fall,r,speed,vy,label,user,tier,cross,serial,spin,scored,flash,big }
    const bolts = []; // { x,y,vx,vy,age }
    const fireballs = []; // { x,y,gi,mode:walk|climb,k,up,label,user,tier,age }
    const queue = []; // crates waiting to be thrown { r,speed,label,user,tier,gap,big }
    const booms = [];
    const board = new Map();
    const skyline = Array.from({ length: 14 }, (_, i) => ({ x: i * 82, w: 70, h: rand(120, 360), lit: Array.from({ length: 12 }, () => Math.random() < 0.35) }));
    const stars = Array.from({ length: 60 }, () => ({ x: rand(0, W), y: rand(ARENA.y, ARENA.y + 420), z: Math.random() }));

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

    function throwCrate(q) {
      if (crates.length >= MAX_CRATES) {
        const i = crates.findIndex((c) => !c.label);
        crates.splice(i >= 0 ? i : 0, 1);
      }
      const x = 200;
      crates.push({ x, y: girderY(TOP, x) - q.r, gi: TOP, mode: 'roll', r: q.r, speed: q.speed, vy: 0, label: q.label || null, user: q.user || null, tier: q.tier || null, spin: 0, scored: false, flash: 0, big: !!q.big, cross: 0, serial: serial++ });
      throwAnim = 0.35;
    }

    function addFireball(e) {
      if (fireballs.length >= MAX_FIREBALLS) fireballs.shift();
      const x = 260;
      fireballs.push({ x, y: girderY(TOP, x), gi: TOP, mode: 'walk', k: 0, up: false, label: e.user, user: e.user, tier: e.tier, age: 0 });
    }

    function respawn() {
      const gi = colin.climb ? colin.climb.k : colin.gi;
      colin.gi = gi;
      colin.climb = null;
      colin.x = clamp(arrive[gi] ?? START_X, girderSpan(gi)[0] + 20, girderSpan(gi)[1] - 20);
      colin.y = girderY(gi, colin.x);
      colin.air = false;
      colin.vy = 0;
      // clear the area so the respawn is fair
      for (let i = crates.length - 1; i >= 0; i--) if (Math.abs(crates[i].x - colin.x) < 190 && Math.abs(crates[i].y - colin.y) < 200) crates.splice(i, 1);
      for (let i = fireballs.length - 1; i >= 0; i--) if (Math.abs(fireballs[i].x - colin.x) < 190 && Math.abs(fireballs[i].y - colin.y) < 200) fireballs.splice(i, 1);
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
      boom(colin.x, colin.y - 40, COLORS.red, big ? 160 : 110);
      ctx.fx.burst(colin.x, colin.y - 40, COLORS.red, big ? 60 : 28, big ? 700 : 450);
      ctx.fx.shake(big ? 1.2 : 0.7);
      ctx.fx.flash(COLORS.red, big ? 0.6 : 0.35);
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({ winner: 'chat', title: 'CHAT-BOT WINS', sub: `finished off by ${lastHitBy || mvp || 'a crate'} · score ${score}`, mvp });
        return;
      }
      respawn();
    }

    function win() {
      ended = true;
      let top = null;
      for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
      ctx.fx.flash(COLORS.gold, 0.5);
      ctx.fx.burst(colin.x, colin.y - 50, COLORS.gold, 70, 800);
      ctx.end({ winner: 'colin', title: 'COLIN REACHED THE TOP', sub: `CHAT-BOT shut down · ${lives} ${lives === 1 ? 'life' : 'lives'} left · score ${score}`, mvp: top ? top.user : null });
    }

    function smash(list, i, pts, col, label) {
      const o = list[i];
      list.splice(i, 1);
      score += pts;
      boom(o.x, o.y - (o.r || 24), col, 90);
      ctx.fx.burst(o.x, o.y - (o.r || 24), col, 14, 380);
      ctx.fx.popText(o.x, o.y - 70, `+${pts}${label && o.user ? ' ' + o.user : ''}`, COLORS.gold, 40);
    }

    function queueCrates(e, plan, big = false) {
      for (let i = 0; i < plan.count; i++) {
        if (queue.length >= MAX_QUEUE) break;
        queue.push({ r: plan.r, speed: plan.speed, label: e.user, user: e.user, tier: e.tier, gap: plan.gap, big });
      }
    }

    function canClimb(dirUp) {
      const k = dirUp ? colin.gi : colin.gi - 1;
      if (k < 0 || k >= GIRDERS - 1) return false;
      for (const lx of LADDERS[k]) {
        if (Math.abs(lx - colin.x) <= 32) {
          colin.climb = { k, x: lx };
          colin.x = lx;
          colin.air = false;
          colin.vy = 0;
          return true;
        }
      }
      return false;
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
          hammer = hammerTime(hammer);
          hammerUser = e.user;
          hammerTier = e.tier;
          ctx.fx.burst(colin.x, colin.y - 50, col, 24, 450);
          ctx.fx.popText(W / 2, ARENA.y + 260, `🔨 ${e.user} gave Colin a hammer`, col, 44);
          return;
        }
        const p = cratePlan(e.delta);
        queueCrates(e, p);
        if (p.fireball) {
          addFireball(e);
          ctx.fx.popText(W / 2, ARENA.y + 330, `🔥 ${e.user}'s FIREBALL`, COLORS.red, 54);
        }
        ctx.fx.popText(W / 2, ARENA.y + 260, `📦 ${e.user} +${e.delta}💎`, col, 46);
      },

      onBreak(e) {
        if (ended) return;
        // CHAT-BOT goes berserk: a giant crate, a crate barrage, and a fireball; Colin also loses a life.
        const user = e?.user || null;
        if (user) rec(e);
        lose(user, true);
        if (ended) return;
        const ev = { user, tier: e?.tier };
        throwCrate({ r: 46, speed: 320, label: user, user, tier: e?.tier, big: true });
        for (let i = 0; i < 8 && queue.length < MAX_QUEUE; i++) queue.push({ r: 30, speed: 300, label: user, user, tier: e?.tier, gap: 0.3, big: true });
        addFireball(ev);
        ctx.fx.popText(W / 2, ARENA.y + 330, `${user || 'CHAT'} BROKE CHAT-BOT LOOSE`, COLORS.red, 52);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        stun = Math.max(0, stun - dt);
        stunCd = Math.max(0, stunCd - dt);
        boltCd = Math.max(0, boltCd - dt);
        throwAnim = Math.max(0, throwAnim - dt);
        swing += dt * 12;
        if (hammer > 0) {
          hammer = Math.max(0, hammer - dt);
          if (hammer === 0) hammerUser = null;
        }

        // ---- Colin ----
        const k = ctx.keys;
        const jumpReq = ctx.pressed('Space');
        const left = k.has('ArrowLeft');
        const right = k.has('ArrowRight');
        const up = k.has('ArrowUp');
        const down = k.has('ArrowDown');
        const [lo, hi] = girderSpan(colin.gi);
        if (colin.climb) {
          const L = colin.climb;
          if (stun <= 0) colin.y += ((down ? 1 : 0) - (up ? 1 : 0)) * CLIMB * dt;
          const top = girderY(L.k + 1, L.x);
          const bot = girderY(L.k, L.x);
          if (colin.y <= top) {
            colin.gi = L.k + 1;
            colin.y = top;
            colin.climb = null;
            if (arrive[colin.gi] == null) arrive[colin.gi] = L.x;
          } else if (colin.y >= bot) {
            colin.gi = L.k;
            colin.y = bot;
            colin.climb = null;
          }
        } else {
          if (stun <= 0) {
            const dx = (right ? 1 : 0) - (left ? 1 : 0);
            if (dx) colin.face = dx;
            colin.x = clamp(colin.x + dx * WALK * dt, lo, hi);
          }
          if (!colin.air) {
            colin.y = girderY(colin.gi, colin.x);
            if (stun <= 0) {
              if (jumpReq) {
                colin.air = true;
                colin.vy = -JUMP_V;
              } else if (up && !down) canClimb(true);
              else if (down && !up) canClimb(false);
            }
          }
          if (colin.air) {
            colin.vy += GRAVITY * dt;
            colin.y += colin.vy * dt;
            const ground = girderY(colin.gi, colin.x);
            if (colin.vy > 0 && colin.y >= ground) {
              colin.y = ground;
              colin.air = false;
              colin.vy = 0;
            }
          }
        }
        if (!colin.climb && colin.gi === TOP && !colin.air && colin.x <= GOAL_X) {
          win();
          return;
        }

        // ---- throwing: queued gift crates, then ambient ----
        queueCd -= dt;
        if (queue.length && queueCd <= 0) {
          const q = queue.shift();
          throwCrate(q);
          queueCd = q.gap;
        }
        ambientCd -= dt;
        if (ambientCd <= 0) {
          ambientCd = Math.max(2.0, AMBIENT_CRATE_S - Math.min(1, t / 90));
          throwCrate({ r: 26, speed: 190 + Math.min(40, t / 2) });
        }
        // taps: throttled bolts
        if (boltCd <= 0 && boltsFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_BOLT;
          boltCd = BOLT_MIN_GAP_S;
          if (bolts.length >= MAX_BOLTS) bolts.shift();
          bolts.push({ x: rand(60, W - 60), y: ARENA.y + 70, vx: 0, vy: 0, age: 0 });
        }

        const hamX = colin.x + colin.face * 52;
        const hamY = colin.y - 50;

        // ---- crates ----
        for (let i = crates.length - 1; i >= 0; i--) {
          const c = crates[i];
          c.flash = Math.max(0, c.flash - dt);
          c.spin += (dirOf(c.gi) * c.speed * dt) / Math.max(10, c.r);
          if (c.mode === 'roll') {
            const px = c.x;
            c.x += dirOf(c.gi) * c.speed * dt;
            c.y = girderY(c.gi, c.x) - c.r;
            if (c.gi >= 1) {
              const row = LADDERS[c.gi - 1];
              for (let j = 0; j < row.length; j++) {
                if ((px - row[j]) * (c.x - row[j]) <= 0 && px !== c.x) {
                  c.cross += 1;
                  if (crateDrops(c.serial, c.cross)) {
                    c.mode = 'ladder';
                    c.x = row[j];
                    break;
                  }
                }
              }
            }
            if (c.mode === 'roll') {
              const [slo, shi] = girderSpan(c.gi);
              if (c.x > shi + c.r * 0.4 || c.x < slo - c.r * 0.4) {
                c.mode = 'fall';
                c.vy = 0;
              }
            }
          } else if (c.mode === 'ladder') {
            c.y += 340 * dt;
            const land = girderY(c.gi - 1, c.x) - c.r;
            if (c.y >= land) {
              c.gi -= 1;
              c.y = land;
              c.mode = 'roll';
            }
          } else {
            c.vy += GRAVITY * 0.7 * dt;
            c.y += c.vy * dt;
            c.x += dirOf(c.gi) * 80 * dt;
            if (c.gi >= 1) {
              const land = girderY(c.gi - 1, c.x) - c.r;
              if (c.y >= land) {
                c.gi -= 1;
                c.y = land;
                c.mode = 'roll';
              }
            } else if (c.y > ARENA.y + ARENA.h + 60) {
              crates.splice(i, 1);
              continue;
            }
          }
          const cy = c.y;
          // hammer smash
          if (hammer > 0 && circlesHit(hamX, hamY, 62, c.x, cy, c.r * 0.9)) {
            smash(crates, i, POINTS.crate, tierColor(c.tier) || '#b9803c', true);
            continue;
          }
          // jumped over: Colin is in the air, above the crate, passing it
          if (!c.scored && c.mode === 'roll' && c.gi === colin.gi && colin.air && Math.abs(colin.x - c.x) < 46 && colin.y < cy) {
            c.scored = true;
            score += POINTS.jump;
            ctx.fx.popText(colin.x, colin.y - 110, `+${POINTS.jump}${c.user ? ' ' + c.user : ''}`, COLORS.gold, 40);
          }
          if (inv <= 0 && circlesHit(c.x, cy, c.r * 0.85, colin.x, colin.y - 40, 26)) {
            crates.splice(i, 1);
            lose(c.user, c.big);
            if (ended) return;
          }
        }

        // ---- bolts ----
        for (let i = bolts.length - 1; i >= 0; i--) {
          const b = bolts[i];
          b.age += dt;
          const py = b.y;
          b.vy += 1400 * dt;
          b.y += b.vy * dt;
          b.x += b.vx * dt;
          if (b.vy > 0) {
            for (let gi = 0; gi < GIRDERS; gi++) {
              const [slo, shi] = girderSpan(gi);
              const gy = girderY(gi, b.x);
              if (b.x >= slo && b.x <= shi && py <= gy && b.y >= gy) {
                b.y = gy;
                b.vy = -380;
                b.vx = dirOf(gi) * 110;
                break;
              }
            }
          }
          if (b.age > 9 || b.y > ARENA.y + ARENA.h + 40 || b.x < -30 || b.x > W + 30) {
            bolts.splice(i, 1);
            continue;
          }
          if (hammer > 0 && circlesHit(hamX, hamY, 62, b.x, b.y, 12)) {
            smash(bolts, i, POINTS.bolt, COLORS.gold, false);
            continue;
          }
          if (stun <= 0 && stunCd <= 0 && inv <= 0 && circlesHit(b.x, b.y, 12, colin.x, colin.y - 40, 26)) {
            bolts.splice(i, 1);
            stun = 0.55;
            stunCd = 1.4; // no stun-lock
            ctx.fx.burst(colin.x, colin.y - 80, COLORS.white, 10, 260);
            ctx.fx.popText(colin.x, colin.y - 130, 'BONK!', COLORS.white, 44);
          }
        }

        // ---- fireballs: hunt Colin along girders, climbing ladders ----
        for (let i = fireballs.length - 1; i >= 0; i--) {
          const f = fireballs[i];
          f.age += dt;
          if (f.age > 16) {
            fireballs.splice(i, 1);
            continue;
          }
          const sp = 170;
          if (f.mode === 'walk') {
            const tg = colin.climb ? colin.climb.k : colin.gi;
            const [slo, shi] = girderSpan(f.gi);
            if (f.gi === tg) {
              const d = colin.x - f.x;
              f.x = clamp(f.x + Math.sign(d) * Math.min(Math.abs(d), sp * dt), slo, shi);
            } else {
              const kk = tg > f.gi ? f.gi : f.gi - 1;
              const lx = LADDERS[kk].reduce((a, b) => (Math.abs(b - f.x) < Math.abs(a - f.x) ? b : a));
              const d = lx - f.x;
              if (Math.abs(d) <= sp * dt) {
                f.x = lx;
                f.mode = 'climb';
                f.k = kk;
                f.up = tg > f.gi;
              } else f.x += Math.sign(d) * sp * dt;
            }
            f.y = girderY(f.gi, f.x);
          } else {
            f.y += (f.up ? -1 : 1) * 200 * dt;
            const target = girderY(f.up ? f.k + 1 : f.k, f.x);
            if (f.up ? f.y <= target : f.y >= target) {
              f.gi = f.up ? f.k + 1 : f.k;
              f.y = target;
              f.mode = 'walk';
            }
          }
          if (hammer > 0 && circlesHit(hamX, hamY, 62, f.x, f.y - 24, 26)) {
            smash(fireballs, i, POINTS.fireball, COLORS.red, true);
            continue;
          }
          if (inv <= 0 && circlesHit(f.x, f.y - 24, 24, colin.x, colin.y - 40, 26)) {
            fireballs.splice(i, 1);
            lose(f.user, true);
            if (ended) return;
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

        // night sky + skyline
        g.fillStyle = '#080a1c';
        g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        for (const s of stars) {
          g.fillStyle = `rgba(220,225,255,${0.25 + 0.5 * Math.abs(Math.sin(t * 1.5 + s.x))})`;
          g.fillRect(s.x, s.y, 3, 3);
        }
        const baseline = ARENA.y + ARENA.h;
        for (const b of skyline) {
          g.fillStyle = '#10142e';
          g.fillRect(b.x, baseline - b.h, b.w, b.h);
          g.fillStyle = '#ffd84a55';
          b.lit.forEach((on, i) => {
            if (on) g.fillRect(b.x + 10 + (i % 3) * 20, baseline - b.h + 14 + Math.floor(i / 3) * 26, 10, 14);
          });
        }

        // ladders
        for (let kk = 0; kk < GIRDERS - 1; kk++) {
          LADDERS[kk].forEach((lx) => {
            const yTop = girderY(kk + 1, lx);
            const yBot = girderY(kk, lx);
            g.strokeStyle = '#7dd3fc';
            g.lineWidth = 6;
            g.beginPath();
            g.moveTo(lx - 20, yTop);
            g.lineTo(lx - 20, yBot);
            g.moveTo(lx + 20, yTop);
            g.lineTo(lx + 20, yBot);
            g.stroke();
            g.lineWidth = 4;
            for (let y = yTop + 14; y < yBot - 4; y += 24) {
              g.beginPath();
              g.moveTo(lx - 20, y);
              g.lineTo(lx + 20, y);
              g.stroke();
            }
          });
        }

        // girders
        for (let i = 0; i < GIRDERS; i++) {
          const [lo, hi] = girderSpan(i);
          g.fillStyle = '#56627f';
          g.beginPath();
          g.moveTo(lo, girderY(i, lo));
          g.lineTo(hi, girderY(i, hi));
          g.lineTo(hi, girderY(i, hi) + 26);
          g.lineTo(lo, girderY(i, lo) + 26);
          g.closePath();
          g.fill();
          g.strokeStyle = '#a9b6d6';
          g.lineWidth = 5;
          g.beginPath();
          g.moveTo(lo, girderY(i, lo));
          g.lineTo(hi, girderY(i, hi));
          g.stroke();
          g.fillStyle = '#c8d2ea';
          for (let x = lo + 24; x < hi; x += 64) g.fillRect(x, girderY(i, x) + 10, 6, 6);
          // arrow on the downhill end shows where crates drop off
          g.fillStyle = '#ffd84a';
          const ex = dirOf(i) === 1 ? hi : lo;
          g.fillRect(ex - 6, girderY(i, ex) - 4, 12, 8);
        }

        // goal flag on the top girder
        {
          const fx = GOAL_X - 40;
          const fy = girderY(TOP, fx);
          g.fillStyle = '#ddd';
          g.fillRect(fx - 3, fy - 120, 6, 120);
          g.fillStyle = Math.floor(t * 4) % 2 ? COLORS.gold : '#ffb800';
          g.fillRect(fx + 3, fy - 120, 76, 44);
          text(g, 'GOAL', fx + 41, fy - 98, { size: 28, color: '#000' });
        }

        // CHAT-BOT
        {
          const rx = 110;
          const ry = girderY(TOP, rx);
          sprite(g, throwAnim > 0 ? 'robotUp' : 'robot', ROBOT_PAL, rx, ry - 82, 160);
          text(g, 'CHAT-BOT', rx, ry - 190, { size: 30, color: COLORS.red, stroke: '#000', maxW: 220 });
          if (queue.length) text(g, `x${queue.length}`, rx + 110, ry - 130, { size: 30, color: COLORS.gold, stroke: '#000' });
        }

        // crates
        for (const c of crates) {
          g.save();
          g.translate(c.x, c.y);
          g.rotate(c.spin);
          sprite(g, 'crate', crateColors(c.tier, c.flash > 0), 0, 0, c.r * 2);
          g.restore();
          if (c.label) text(g, c.label, clamp(c.x, 170, W - 170), c.y - c.r - 22, { size: c.big ? 38 : 30, color: tierColor(c.tier), stroke: '#000', maxW: 300 });
        }

        // bolts
        for (const b of bolts) {
          g.fillStyle = '#d9a82b';
          g.fillRect(b.x - 11, b.y - 11, 22, 22);
          g.fillStyle = '#10142a';
          g.fillRect(b.x - 4, b.y - 4, 8, 8);
        }

        // fireballs
        for (const f of fireballs) {
          const w = 70 + Math.sin(t * 14) * 6;
          sprite(g, 'fire', { O: '#ff5a1a', Y: '#ffd84a', W: '#fff' }, f.x, f.y - 30, w);
          text(g, f.label, clamp(f.x, 170, W - 170), f.y - 84, { size: 32, color: tierColor(f.tier), stroke: '#000', maxW: 300 });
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

        // Colin (blinks while invulnerable)
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          sprite(g, 'worker', WORKER_PAL, colin.x, colin.y - 28, 63);
          drawColin(g, colin.x, colin.y - 78, 56, stun > 0 || inv > 0.8 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
          if (hammer > 0) {
            g.save();
            g.translate(colin.x + colin.face * 50, colin.y - 56);
            g.rotate(colin.face * (0.6 + Math.sin(swing) * 0.8));
            sprite(g, 'hammer', { H: '#cfd6e6', S: '#8a5a2b' }, 0, -20, 70);
            g.restore();
          }
        }
        if (hammer > 0 && hammerUser) {
          text(g, hammerUser, clamp(colin.x, 170, W - 170), colin.y - 138, { size: 32, color: tierColor(hammerTier), stroke: '#000', maxW: 300 });
        }

        // arcade HUD: hard hats as lives, score, hammer timer
        for (let i = 0; i < LIVES; i++) {
          g.globalAlpha = i < lives ? 1 : 0.2;
          sprite(g, 'hat', { Y: '#ffd84a' }, 56 + i * 64, ARENA.y + 46, 50);
        }
        g.globalAlpha = 1;
        text(g, `SCORE ${String(score).padStart(6, '0')}`, W - 40, ARENA.y + 46, { size: 40, align: 'right', color: '#fff' });
        if (hammer > 0) {
          text(g, `HAMMER ${hammerUser || ''}`, 250, ARENA.y + 46, { size: 30, color: COLORS.cyan, align: 'left', maxW: 380 });
          bar(g, 250, ARENA.y + 70, 300, 14, hammer / HAMMER_MAX_S, COLORS.cyan);
        }
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN HELD OUT',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left · score ${score}`,
          mvp: top ? top.user : null,
        };
      },

      // read-only snapshot for tests
      state: () => ({ colin: { ...colin }, lives, score, hammer, crates: crates.map((c) => ({ ...c })), bolts: bolts.length, fireballs: fireballs.length, queue: queue.length, ended }),
    };
  },
};
