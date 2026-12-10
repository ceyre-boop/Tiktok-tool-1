// BOSS FIGHT: the round's biggest gifter becomes the boss. Gifts heal the boss and fire
// attacks at Colin (labeled with the gifter); taps chip the boss; Colin shoots with Space.

import { ARENA, W, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, text } from '../draw.js';

export const BOSS_START_HP = 100;
export const BOSS_MAX_HP = 300;
export const HEAL_PER_DIAMOND = 2;
export const COLIN_HP = 5;
export const SHOT_DAMAGE = 2;
export const SHOT_INTERVAL_S = 0.2; // 5 shots/s
export const LIKES_PER_TAP_DAMAGE = 10;
export const ENRAGE_S = 10;
export const MAX_PROJECTILES = 90;

/** Boss HP after a gift heals it (capped). */
export const healBoss = (hp, delta) => Math.min(BOSS_MAX_HP, hp + Math.max(0, delta) * HEAL_PER_DIAMOND);

/** Tap damage earned from an accumulated like count: { dmg, rest }. */
export function tapDamage(acc) {
  const dmg = Math.floor(Math.max(0, acc) / LIKES_PER_TAP_DAMAGE);
  return { dmg, rest: acc - dmg * LIKES_PER_TAP_DAMAGE };
}

/** The attack one gift event launches at Colin. */
export function attackPlan(delta) {
  const d = Math.max(1, delta | 0);
  return {
    count: clamp(1 + Math.floor(d / 10), 1, 14),
    r: clamp(Math.round(10 + Math.sqrt(d) * 2.2), 12, 34),
    labeled: d >= 10,
  };
}

/** Who is the boss: the top gifter so far. Ties keep the current boss. board: Map(user -> {diamonds}). */
export function pickBoss(board, current = null) {
  let best = current && board.has(current) ? current : null;
  let bestD = best ? board.get(best).diamonds : 0;
  for (const [user, r] of board) if (r.diamonds > bestD) { best = user; bestD = r.diamonds; }
  return best;
}

const rand = (a, b) => a + Math.random() * (b - a);

export default {
  id: 'boss',
  title: 'BOSS FIGHT',
  hook: 'Send a 🌹 = heal the boss and shoot Colin',
  howTo: ['← → move, SPACE shoots', 'Top gifter BECOMES the boss', 'Gifts heal + attack · taps hurt the boss'],
  durationMs: 150_000,

  create(ctx) {
    const colin = { x: W / 2, y: ARENA.y + ARENA.h - 170 };
    const boss = { x: W / 2, y: ARENA.y + 250, dir: 1 };
    let hp = BOSS_START_HP;
    let colinHp = COLIN_HP;
    let inv = 0;
    let t = 0;
    let ended = false;
    let shotCd = 0;
    let bossCd = 2;
    let tapAcc = 0;
    let tapCd = 0;
    let enraged = 0;
    let hitFlash = 0;
    let bossUser = null;
    const board = new Map();
    const shots = []; // { x, y }
    const proj = []; // { x,y,vx,vy,r,label,tier }

    const bossTier = () => (bossUser ? board.get(bossUser).tier : null);

    function fire(angleOffset, r, label, tier, speed = 430) {
      if (proj.length >= MAX_PROJECTILES) proj.shift();
      const a = Math.atan2(colin.y - boss.y, colin.x - boss.x) + angleOffset;
      proj.push({ x: boss.x, y: boss.y + 60, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r, label, tier });
    }

    function damageBoss(n, x, y) {
      hp -= n;
      hitFlash = 0.12;
      if (hp <= 0 && !ended) {
        hp = 0;
        ended = true;
        ctx.fx.burst(boss.x, boss.y, COLORS.gold, 80, 800);
        ctx.fx.shake(1.2);
        ctx.end({
          winner: 'colin',
          title: 'BOSS DEFEATED',
          sub: bossUser ? `${bossUser} could not stop Colin` : 'chat could not stop Colin',
          mvp: bossUser,
        });
      }
    }

    return {
      onEvent(e) {
        if (e.type === 'like') {
          tapAcc = Math.min(100, tapAcc + (e.count || 1));
          return;
        }
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        const r = board.get(e.user) || { diamonds: 0, tier: e.tier };
        r.diamonds += e.delta;
        r.tier = e.tier;
        board.set(e.user, r);
        const prev = bossUser;
        bossUser = pickBoss(board, bossUser);
        if (bossUser !== prev) ctx.fx.popText(W / 2, boss.y + 150, `${bossUser} IS THE BOSS!`, tierColor(board.get(bossUser).tier), 56);
        hp = healBoss(hp, e.delta);
        ctx.fx.popText(boss.x, boss.y - 100, `+${e.delta * HEAL_PER_DIAMOND} HP`, COLORS.pink, 46);
        const p = attackPlan(e.delta);
        for (let i = 0; i < p.count; i++) {
          const off = p.count === 1 ? 0 : ((i / (p.count - 1)) - 0.5) * Math.min(1.6, 0.25 * p.count);
          fire(off, p.r, i === 0 && p.labeled ? e.user : i === 0 && p.count === 1 ? e.user : null, e.tier);
        }
      },

      onBreak(e) {
        hp = BOSS_MAX_HP;
        enraged = ENRAGE_S;
        ctx.say('The boss is enraged!', 3);
        ctx.fx.shake(1);
        ctx.fx.flash(COLORS.red, 0.5);
        for (let i = 0; i < 9; i++) fire((i / 8 - 0.5) * 1.6, 26, i === 4 ? e?.user : null, e?.tier, 480);
      },

      update(dt) {
        if (ended) return;
        t += dt;
        inv = Math.max(0, inv - dt);
        hitFlash = Math.max(0, hitFlash - dt);
        const wasEnraged = enraged > 0;
        enraged = Math.max(0, enraged - dt);
        if (wasEnraged && enraged === 0) ctx.fx.popText(W / 2, boss.y + 150, 'boss calms down', COLORS.dim, 40);

        // Colin
        const k = ctx.keys;
        colin.x = clamp(colin.x + ((k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0)) * 650 * dt, 70, W - 70);
        shotCd -= dt;
        const tapped = ctx.pressed('Space');
        if ((tapped || k.has('Space')) && shotCd <= 0) {
          shotCd = SHOT_INTERVAL_S;
          shots.push({ x: colin.x, y: colin.y - 60 });
        }

        // boss moves side to side
        boss.x += boss.dir * (enraged > 0 ? 360 : 210) * dt;
        if (boss.x > 840) { boss.x = 840; boss.dir = -1; }
        if (boss.x < 240) { boss.x = 240; boss.dir = 1; }
        bossCd -= dt;
        if (bossCd <= 0) {
          bossCd = enraged > 0 ? 0.8 : 2.2;
          const n = enraged > 0 ? 3 : 1;
          for (let i = 0; i < n; i++) fire((i - (n - 1) / 2) * 0.28, 16, null, null, enraged > 0 ? 520 : 380);
        }

        // taps chip the boss
        tapCd -= dt;
        if (tapCd <= 0 && tapAcc >= LIKES_PER_TAP_DAMAGE) {
          const { dmg, rest } = tapDamage(tapAcc);
          const n = Math.min(dmg, 10);
          tapAcc = rest + (dmg - n) * LIKES_PER_TAP_DAMAGE;
          tapCd = 0.5;
          ctx.fx.popText(boss.x + rand(-80, 80), boss.y + 40, `-${n} TAP DAMAGE`, COLORS.cyan, 40);
          damageBoss(n);
          if (ended) return;
        }

        // Colin's shots
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.y -= 1150 * dt;
          if (Math.abs(s.x - boss.x) < 170 && Math.abs(s.y - boss.y) < 110) {
            shots.splice(i, 1);
            ctx.fx.burst(s.x, s.y, COLORS.cyan, 6, 300);
            damageBoss(SHOT_DAMAGE);
            if (ended) return;
          } else if (s.y < ARENA.y) shots.splice(i, 1);
        }

        // boss projectiles
        for (let i = proj.length - 1; i >= 0; i--) {
          const p = proj[i];
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.y > ARENA.y + ARENA.h + 40 || p.x < -60 || p.x > W + 60) { proj.splice(i, 1); continue; }
          const dx = p.x - colin.x;
          const dy = p.y - colin.y;
          if (dx * dx + dy * dy <= (p.r + 44) ** 2) {
            proj.splice(i, 1);
            if (inv > 0) continue;
            colinHp -= 1;
            inv = 0.8;
            ctx.fx.burst(colin.x, colin.y, COLORS.red, 24, 450);
            ctx.fx.shake(0.6);
            if (p.label) ctx.fx.popText(colin.x, colin.y - 100, `${p.label} HIT!`, tierColor(p.tier), 48);
            if (colinHp <= 0) {
              ended = true;
              ctx.end({ winner: 'chat', title: 'THE BOSS WINS', sub: `${bossUser || 'chat'} destroyed Colin`, mvp: bossUser });
              return;
            }
          }
        }
      },

      draw(g) {
        g.save();
        g.beginPath();
        g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
        g.clip();
        const hot = enraged > 0;
        const body = hot ? '#ff2a2a' : COLORS.purple;
        const edge = hot ? '#ffb0a0' : '#d6c8ff';

        // boss HP bar + name
        bar(g, 90, ARENA.y + 16, W - 180, 40, hp / BOSS_MAX_HP, hot ? COLORS.red : COLORS.pink);
        text(g, `${Math.ceil(hp)} / ${BOSS_MAX_HP}`, W / 2, ARENA.y + 37, { size: 30, color: '#fff', stroke: '#000' });
        text(g, bossUser ? `BOSS ${bossUser}` : 'BOSS: CHAT', W / 2, ARENA.y + 94, {
          size: 54, color: bossUser ? tierColor(bossTier()) : '#fff', stroke: '#000', glow: hot ? COLORS.red : null, maxW: 900,
        });
        if (hot) text(g, `ENRAGED ${Math.ceil(enraged)}`, W / 2, ARENA.y + 148, { size: 36, color: COLORS.red, glow: COLORS.red });

        // boss body
        g.save();
        g.translate(boss.x, boss.y + 20);
        const wob = Math.sin(t * (hot ? 14 : 6)) * 6;
        g.translate(0, wob);
        g.shadowColor = body;
        g.shadowBlur = 40;
        g.fillStyle = hitFlash > 0 ? '#ffffff' : body;
        g.strokeStyle = edge;
        g.lineWidth = 6;
        g.beginPath();
        // horns + dome head + jagged jaw
        g.moveTo(-150, 20);
        g.lineTo(-170, -90); g.lineTo(-95, -40);
        g.lineTo(-50, -100); g.lineTo(0, -60);
        g.lineTo(50, -100); g.lineTo(95, -40);
        g.lineTo(170, -90); g.lineTo(150, 20);
        g.lineTo(165, 70); g.lineTo(100, 60);
        g.lineTo(90, 100); g.lineTo(45, 70);
        g.lineTo(0, 105); g.lineTo(-45, 70);
        g.lineTo(-90, 100); g.lineTo(-100, 60);
        g.lineTo(-165, 70);
        g.closePath();
        g.fill();
        g.stroke();
        g.shadowBlur = 0;
        // eyes
        g.fillStyle = hot ? '#ffe14a' : COLORS.cyan;
        g.shadowColor = g.fillStyle;
        g.shadowBlur = 20;
        for (const sx of [-1, 1]) {
          g.beginPath();
          g.moveTo(sx * 30, -10);
          g.lineTo(sx * 100, -35);
          g.lineTo(sx * 85, 10);
          g.closePath();
          g.fill();
        }
        g.shadowBlur = 0;
        // teeth
        g.fillStyle = '#fff';
        for (let i = -3; i <= 3; i++) {
          g.beginPath();
          g.moveTo(i * 24 - 10, 40);
          g.lineTo(i * 24 + 10, 40);
          g.lineTo(i * 24, 66);
          g.closePath();
          g.fill();
        }
        g.restore();

        // Colin's shots
        g.fillStyle = COLORS.cyan;
        g.shadowColor = COLORS.cyan;
        g.shadowBlur = 16;
        for (const s of shots) g.fillRect(s.x - 5, s.y - 22, 10, 44);
        g.shadowBlur = 0;

        // boss projectiles
        for (const p of proj) {
          g.beginPath();
          g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          g.fillStyle = p.label ? tierColor(p.tier) : COLORS.red;
          g.shadowColor = g.fillStyle;
          g.shadowBlur = 24;
          g.fill();
          g.shadowBlur = 0;
          if (p.label) text(g, p.label, clamp(p.x, 170, W - 170), p.y - p.r - 24, { size: 32, color: tierColor(p.tier), stroke: '#000', maxW: 340 });
        }

        // Colin + HP
        const blink = inv > 0 && Math.floor(inv * 14) % 2 === 0;
        if (!blink) drawColin(g, colin.x, colin.y, 110, inv > 0.4 ? 'hurt' : colinHp <= 1 ? 'scared' : 'ok', t * 1000);
        const bw = 520;
        bar(g, (W - bw) / 2, ARENA.y + ARENA.h - 50, bw, 30, colinHp / COLIN_HP, COLORS.cyan);
        text(g, `COLIN ${colinHp}/${COLIN_HP}`, W / 2, ARENA.y + ARENA.h - 35, { size: 26, color: '#fff', stroke: '#000' });
        g.restore();
      },

      timeUp() {
        ended = true;
        return {
          winner: 'chat',
          title: 'THE BOSS SURVIVED',
          sub: `${bossUser || 'chat'} still has ${Math.ceil(hp)} HP`,
          mvp: bossUser,
        };
      },
    };
  },
};
