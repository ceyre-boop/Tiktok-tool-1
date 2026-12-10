// BATTLE: turned on from the control page while Colin is in a real TikTok battle.
// The games stop. Every gift gets a shoutout, a live MVP board runs, and when battle mode is
// turned off the MVP is crowned and read aloud.

import { ARENA, W, speakableName, tierColor } from '../rules.js';
import { COLORS, bar, panel, text } from '../draw.js';

export default {
  id: 'battle',
  title: '⚔️ BATTLE',
  hook: 'Every gift counts in the battle — send a 🌹 and get a shoutout',
  howTo: ['Every gift gets a shoutout', 'Top gifter = BATTLE MVP', 'TAP TAP TAP'],
  durationMs: null, // runs until battle mode is turned off

  create(ctx) {
    const board = new Map(); // user -> { diamonds, tier }
    let diamonds = 0;
    let likes = 0;
    let t = 0;

    function top(n) {
      return [...board].sort((a, b) => b[1].diamonds - a[1].diamonds).slice(0, n);
    }

    return {
      onEvent(e) {
        if (e.type === 'like') likes += e.count || 1;
        if (e.type !== 'gift' || !(e.delta > 0)) return;
        diamonds += e.delta;
        const r = board.get(e.user) || { diamonds: 0, tier: e.tier };
        r.diamonds += e.delta;
        r.tier = e.tier;
        board.set(e.user, r);
        // In a battle every gift gets a spoken shoutout (100+ is announced by the gift layer).
        if (e.final && e.value < 100) ctx.say(`${speakableName(e.user)}, thank you for the ${e.gift}!`, 2);
        ctx.fx.popText(W / 2, ARENA.y + 330, `+${e.delta} 💎 ${e.user}`, tierColor(e.tier), 52);
      },
      onBreak() {
        ctx.fx.shake(1);
      },
      update(dt) {
        t += dt;
      },
      draw(g) {
        const cx = W / 2;
        const pulse = 1 + 0.05 * Math.sin(t * 8);
        text(g, '⚔️ BATTLE MODE ⚔️', cx, ARENA.y + 70, { size: 86 * pulse, color: COLORS.red, stroke: '#000', glow: COLORS.red });
        text(g, `💎 ${diamonds.toLocaleString()}`, cx, ARENA.y + 210, { size: 130, color: COLORS.gold, glow: COLORS.gold });
        text(g, 'this battle', cx, ARENA.y + 300, { size: 36, color: COLORS.dim });

        const list = top(5);
        const px = 90;
        const pw = W - 180;
        panel(g, px, ARENA.y + 380, pw, 520);
        text(g, 'BATTLE MVP BOARD', cx, ARENA.y + 430, { size: 44, color: COLORS.gold });
        if (!list.length) text(g, 'First gift takes #1', cx, ARENA.y + 600, { size: 54, color: '#fff' });
        const max = list[0]?.[1].diamonds || 1;
        list.forEach(([user, r], i) => {
          const y = ARENA.y + 490 + i * 82;
          text(g, i === 0 ? '👑' : `${i + 1}`, px + 50, y + 24, { size: 44, color: '#fff' });
          bar(g, px + 100, y, pw - 140, 50, r.diamonds / max, i === 0 ? COLORS.gold : 'rgba(34,228,255,0.6)');
          text(g, user, px + 120, y + 26, { size: 34, align: 'left', color: i === 0 ? '#000' : tierColor(r.tier), maxW: pw - 340 });
          text(g, `💎 ${r.diamonds.toLocaleString()}`, px + pw - 60, y + 26, { size: 32, align: 'right', color: i === 0 ? '#000' : '#fff' });
        });
        text(g, `👆 TAP TAP TAP  ·  ${likes.toLocaleString()} taps`, cx, ARENA.y + 960, { size: 44, color: COLORS.cyan, glow: COLORS.cyan });
      },
      timeUp() {
        const [mvp] = top(1);
        if (mvp) ctx.say(`Battle M V P: ${speakableName(mvp[0])}! ${mvp[1].diamonds} diamonds. Thank you!`, 3);
        return {
          winner: null,
          title: mvp ? 'BATTLE MVP' : 'BATTLE OVER',
          sub: mvp ? `${mvp[0]} · 💎 ${mvp[1].diamonds.toLocaleString()}` : `💎 ${diamonds.toLocaleString()} this battle`,
          mvp: mvp?.[0] ?? null,
        };
      },
    };
  },
};
