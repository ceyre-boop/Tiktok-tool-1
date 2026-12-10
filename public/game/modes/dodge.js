// DODGE: Colin runs around the bottom of the arena while rocks fall. Every gift drops hazards
// labeled with the gifter's @name (sure, visible, immediate). Taps drop small pebbles so free
// viewers play too. Heart gifts drop a shield pickup instead. No randomness decides any prize.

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

export default {
  id: 'dodge',
  title: 'DODGE',
  hook: 'Send a 🌹 = drop a rock on Colin',
  howTo: ['Arrow keys / WASD: Colin dodges', 'Gifts drop rocks with YOUR name on them', 'Taps = pebbles that BONK him · ❤️ gift = shield'],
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
    let stun = 0; // tap pebbles slow Colin down; only gift rocks cost lives
    let lastHitBy = null;
    const hazards = []; // { x,y,vx,vy,r,label,tier,user,big,spin,near }
    const pickups = []; // { x,y,user,tier }
    const board = new Map();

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
      hazards.push({ vx: 0, spin: rand(-3, 3), rot: 0, near: false, label: null, user: null, tier: null, big: false, ...h });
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
      ctx.fx.burst(colin.x, colin.y, COLORS.red, big ? 60 : 28, big ? 700 : 450);
      ctx.fx.shake(big ? 1.2 : 0.7);
      ctx.fx.flash(COLORS.red, big ? 0.6 : 0.35);
      if (lives === 1) ctx.say('Colin is down to one life!', 3);
      if (lives <= 0) {
        ended = true;
        const mvp = pickMvp(board);
        ctx.end({
          winner: 'chat',
          title: 'COLIN GOT CRUSHED',
          sub: `finished off by ${lastHitBy || mvp || 'the rocks'}`,
          mvp,
        });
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
          ctx.fx.popText(W / 2, ARENA.y + 120, `❤️ ${e.user} sent a shield`, col, 44);
          return;
        }
        const p = hazardPlan(e.delta);
        for (let i = 0; i < p.count; i++) {
          // the first rock is aimed at Colin so a gift always matters; the rest spread out
          const x = i === 0 ? clamp(colin.x + rand(-90, 90), 60, W - 60) : rand(60, W - 60);
          add({
            x,
            y: ARENA.y - p.r - i * (p.shower ? 90 : 60),
            vy: rand(380, 560),
            vx: p.shower ? rand(-80, 80) : 0,
            r: p.r,
            label: i < (p.shower ? 3 : 2) ? e.user : null,
            user: e.user,
            tier: e.tier,
          });
        }
        if (p.bigR) {
          add({ x: clamp(colin.x + rand(-60, 60), 100, W - 100), y: ARENA.y - p.bigR, vy: 330, r: p.bigR, label: e.user, user: e.user, tier: e.tier, big: true });
        }
        ctx.fx.popText(W / 2, ARENA.y + 120, `☄️ ${e.user} +${e.delta}💎`, col, 46);
      },

      onBreak(e) {
        // Colin loses a life instantly, and a meteor rain crosses the whole width.
        const user = e?.user || null;
        if (user) rec(e);
        const before = lives;
        lose(user, true);
        if (before > 0 && lives > 0) inv = 1.8;
        const n = 12;
        for (let i = 0; i < n; i++) {
          add({
            x: ((i + 0.5) / n) * W,
            y: ARENA.y - 40 - Math.random() * 700,
            vy: rand(450, 650),
            r: rand(30, 48),
            label: i % 4 === 0 ? user : null,
            user,
            tier: e?.tier,
            big: true,
          });
        }
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        nearCd = Math.max(0, nearCd - dt);
        pebbleCd = Math.max(0, pebbleCd - dt);

        // movement
        const k = ctx.keys;
        const dx = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
        const dy = (k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0);
        stun = Math.max(0, stun - dt);
        const sp = SPEED * (stun > 0 ? 0.35 : 1);
        colin.x = clamp(colin.x + dx * sp * dt, 70, W - 70);
        colin.y = clamp(colin.y + dy * sp * dt, minY, maxY);

        // tap pebbles (throttled)
        if (pebbleCd <= 0 && pebblesFromLikes(likeAcc) > 0) {
          likeAcc -= LIKES_PER_PEBBLE;
          pebbleCd = PEBBLE_MIN_GAP_S;
          add({ x: rand(60, W - 60), y: ARENA.y - 20, vy: rand(300, 420), r: 14, pebble: true });
        }
        // ambient pebbles so a quiet stream is never dead
        ambientCd -= dt;
        if (ambientCd <= 0) {
          ambientCd = rand(1.6, 2.8);
          add({ x: rand(60, W - 60), y: ARENA.y - 20, vy: rand(280, 380), r: 15, pebble: true });
        }

        for (let i = hazards.length - 1; i >= 0; i--) {
          const h = hazards[i];
          h.x += h.vx * dt;
          h.y += h.vy * dt;
          h.rot += h.spin * dt;
          if (h.y - h.r > ARENA.y + ARENA.h) {
            ctx.fx.burst(h.x, ARENA.y + ARENA.h - 10, null, h.big ? 14 : 5, 250);
            hazards.splice(i, 1);
            continue;
          }
          if (circlesHit(h.x, h.y, h.r * 0.85, colin.x, colin.y, COLIN_R)) {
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
      },

      draw(g) {
        g.save();
        g.beginPath();
        g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        g.clip();

        // lives
        for (let i = 0; i < LIVES; i++) {
          text(g, i < lives ? '❤️' : '🖤', 70 + i * 70, ARENA.y + 50, { size: 56 });
        }
        if (shield) text(g, '🛡️ SHIELD', 330, ARENA.y + 50, { size: 38, color: COLORS.cyan, glow: COLORS.cyan, align: 'left' });

        // hazards
        for (const h of hazards) {
          g.save();
          g.translate(h.x, h.y);
          if (h.big) {
            const tg = g.createLinearGradient(0, -h.r * 3, 0, 0);
            tg.addColorStop(0, 'rgba(255,90,20,0)');
            tg.addColorStop(1, 'rgba(255,150,40,0.7)');
            g.fillStyle = tg;
            g.fillRect(-h.r * 0.6, -h.r * 3, h.r * 1.2, h.r * 3);
          }
          g.rotate(h.rot);
          g.beginPath();
          const sides = 8;
          for (let s = 0; s < sides; s++) {
            const a = (s / sides) * Math.PI * 2;
            const rr = h.r * (s % 2 ? 0.88 : 1);
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          g.closePath();
          g.fillStyle = h.big ? '#7a2a1a' : h.label ? '#5a4a66' : '#4a4256';
          g.shadowColor = h.big ? '#ff6a1a' : h.label ? COLORS.pink : '#8b7fa8';
          g.shadowBlur = h.r * 0.8;
          g.fill();
          g.lineWidth = 4;
          g.strokeStyle = h.big ? '#ffb347' : '#cdbfe6';
          g.stroke();
          g.restore();
          if (h.label) {
            text(g, h.label, clamp(h.x, 170, W - 170), h.y - h.r - 26, { size: h.big ? 44 : 34, color: tierColor(h.tier), stroke: '#000', maxW: 340 });
          }
        }

        // shield pickups
        for (const p of pickups) {
          const s = 1 + 0.1 * Math.sin(t * 8);
          text(g, '🛡️', p.x, p.y, { size: 76 * s, glow: COLORS.cyan });
          text(g, p.user, clamp(p.x, 170, W - 170), p.y - 60, { size: 32, color: tierColor(p.tier), stroke: '#000', maxW: 340 });
        }

        // Colin (blinks while invulnerable)
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) {
          if (shield) {
            g.save();
            g.beginPath();
            g.arc(colin.x, colin.y, 78, 0, Math.PI * 2);
            g.strokeStyle = COLORS.cyan;
            g.lineWidth = 6;
            g.shadowColor = COLORS.cyan;
            g.shadowBlur = 30;
            g.stroke();
            g.restore();
          }
          drawColin(g, colin.x, colin.y, 120, inv > 0.6 ? 'hurt' : lives === 1 ? 'scared' : 'ok', t * 1000);
        }
        g.restore();
      },

      timeUp() {
        ended = true;
        let top = null;
        for (const [user, r] of board) if (!top || r.diamonds > top.r.diamonds) top = { user, r };
        return {
          winner: 'colin',
          title: 'COLIN SURVIVED',
          sub: `${lives} ${lives === 1 ? 'life' : 'lives'} left`,
          mvp: top ? top.user : null,
        };
      },
    };
  },
};
