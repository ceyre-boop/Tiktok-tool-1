// TUG OF WAR: chat splits into PINK (1) and BLUE (2). Taps and gifts pull the rope toward their side.
// Rope runs from -100 (pink wins) to +100 (blue wins). Colin cheers for one side with the arrow keys.

import { ARENA, W, speakableName, tierColor } from '../rules.js';
import { COLORS, clamp, drawColin, lerp, panel, text } from '../draw.js';

export const ROPE_MAX = 100;
export const TAP_PULL = 0.15;
export const BREAK_PULL = 40;
export const ALMOST_AT = 20;
const TEAM_NAME = { 1: 'PINK', 2: 'BLUE' };
const TEAM_COLOR = { 1: '#ff2d95', 2: '#22a7ff' };
const MAX_MEMBERS = 3000;

/** "1", "pink", "Team Blue!" -> 1 | 2 | null. */
export function parseTeam(txt) {
  const s = String(txt || '').trim().toLowerCase();
  if (!s) return null;
  if (/^(1|pink)(?![a-z0-9])/.test(s)) return 1;
  if (/^(2|blue)(?![a-z0-9])/.test(s)) return 2;
  return null;
}

/** Rope pull from a gift's diamonds: rose 7, 30 dia ~25, 100 ~43, capped at 60. */
export function tugPull(diamonds) {
  return diamonds <= 0 ? 0 : Math.min(60, 3 + 4 * Math.sqrt(diamonds));
}

/** The team currently losing. rope < 0 means pink leads, so blue is the underdog. Dead even: smaller team. */
export function underdogTeam(rope, counts = { 1: 0, 2: 0 }) {
  if (rope < 0) return 2;
  if (rope > 0) return 1;
  return counts[2] < counts[1] ? 2 : 1;
}

export default {
  id: 'tug',
  title: 'TUG OF WAR',
  hook: 'Type 1 for PINK, 2 for BLUE — a 🌹 pulls the rope',
  howTo: ['Type 1 = PINK, 2 = BLUE', 'Taps and gifts pull your side', 'Pull the knot to the end to win'],
  durationMs: 120_000,

  create(ctx) {
    let rope = 0;
    let disp = 0;
    let t = 0;
    let done = false;
    let ropeShake = 0;
    let colinTeam = null; // 1 | 2 | null
    const near = { 1: false, 2: false }; // "almost" already announced for this approach
    const members = new Map(); // user -> { team, diamonds, pull, tier }

    const counts = () => {
      const c = { 1: 0, 2: 0 };
      for (const m of members.values()) c[m.team]++;
      return c;
    };
    const sideX = (team) => (team === 1 ? 270 : 810);

    function topOf(team, key) {
      let best = null;
      for (const [user, m] of members) {
        if (m.team !== team || !(m[key] > 0)) continue;
        if (!best || m[key] > best.v) best = { user, v: m[key], tier: m.tier };
      }
      return best;
    }

    function setTeam(user, team, tier) {
      let m = members.get(user);
      if (!m) {
        if (members.size >= MAX_MEMBERS) return null;
        m = { team, diamonds: 0, pull: 0, tier: tier || null };
        members.set(user, m);
      }
      m.team = team;
      if (tier) m.tier = tier;
      return m;
    }

    function result(team) {
      const topPuller = topOf(team, 'pull');
      const topGifter = topOf(team, 'diamonds') || topPuller;
      let winner = null;
      if (team && colinTeam) winner = colinTeam === team ? 'colin' : 'chat';
      return {
        winner,
        title: team ? `${TEAM_NAME[team]} WINS` : 'DEAD EVEN',
        sub: topPuller ? `top puller ${topPuller.user}` : 'nobody pulled',
        mvp: topGifter?.user ?? null,
      };
    }

    function pull(team, amount) {
      if (done || !(amount > 0)) return;
      rope = clamp(rope + (team === 1 ? -amount : amount), -ROPE_MAX, ROPE_MAX);
      checkEnd();
    }

    function checkEnd() {
      if (done) return;
      if (Math.abs(rope) >= ROPE_MAX) {
        done = true;
        const team = rope < 0 ? 1 : 2;
        ctx.fx.flash(TEAM_COLOR[team], 0.7);
        ctx.fx.burst(sideX(team), ARENA.y + 420, TEAM_COLOR[team], 60, 700);
        ctx.end(result(team));
      }
    }

    function checkAlmost() {
      for (const team of [1, 2]) {
        const dist = team === 1 ? rope - -ROPE_MAX : ROPE_MAX - rope; // distance of the rope from this team's win end
        if (dist <= ALMOST_AT) {
          if (!near[team]) {
            near[team] = true;
            ctx.say(`${TEAM_NAME[team] === 'PINK' ? 'Pink' : 'Blue'} is about to win!`, 2);
          }
        } else if (dist > ALMOST_AT + 15) near[team] = false;
      }
    }

    return {
      onEvent(e) {
        if (done) return;
        if (e.type === 'chat') {
          const team = parseTeam(e.text);
          if (team) setTeam(e.user, team, e.tier);
        } else if (e.type === 'like') {
          const m = members.get(e.user);
          if (m) {
            const amt = TAP_PULL * (e.count || 1);
            m.pull += amt;
            pull(m.team, amt);
          }
        } else if (e.type === 'gift' && e.delta > 0) {
          let m = members.get(e.user);
          if (!m) {
            const team = underdogTeam(rope, counts());
            m = setTeam(e.user, team, e.tier);
            if (m) ctx.fx.popText(sideX(team), ARENA.y + 300, `${e.user} joins ${TEAM_NAME[team]}!`, TEAM_COLOR[team], 44);
          }
          if (!m) return;
          m.tier = e.tier || m.tier;
          m.diamonds += e.delta;
          const p = tugPull(e.delta);
          m.pull += p;
          ctx.fx.popText(sideX(m.team), ARENA.y + 520, `+${Math.round(p)} ${TEAM_NAME[m.team]} ${e.user}`, TEAM_COLOR[m.team], 56);
          ctx.fx.burst(540 + disp * 4.8, ARENA.y + 420, TEAM_COLOR[m.team], 16, 420);
          pull(m.team, p);
        }
        if (!done) checkAlmost();
      },

      onBreak(e) {
        if (done) return;
        const m = members.get(e.user);
        const team = m ? m.team : underdogTeam(rope, counts());
        ropeShake = 2;
        ctx.fx.shake(1.5);
        ctx.fx.popText(sideX(team), ARENA.y + 640, `+${BREAK_PULL} ${TEAM_NAME[team]} MEGA PULL`, TEAM_COLOR[team], 60);
        pull(team, BREAK_PULL);
        if (!done) checkAlmost();
      },

      update(dt) {
        t += dt;
        ropeShake = Math.max(0, ropeShake - dt);
        disp = lerp(disp, rope, 1 - Math.pow(0.001, dt));
        if (ctx.pressed('ArrowLeft')) colinTeam = 1;
        if (ctx.pressed('ArrowRight')) colinTeam = 2;
      },

      draw(g) {
        const c = counts();
        const cx = W / 2;
        text(g, 'TUG OF WAR', cx, ARENA.y + 45, { size: 56, color: '#fff', stroke: '#000' });

        // team panels
        for (const team of [1, 2]) {
          const x = team === 1 ? 24 : W / 2 + 12;
          const col = TEAM_COLOR[team];
          panel(g, x, ARENA.y + 90, W / 2 - 36, 190, { border: col, lw: 5 });
          const mx = x + (W / 2 - 36) / 2;
          text(g, `${TEAM_NAME[team]} · ${c[team]}`, mx, ARENA.y + 135, { size: 54, color: col, glow: col });
          const tg = topOf(team, 'diamonds');
          text(g, tg ? `👑 ${tg.user}` : 'type ' + team + ' to join', mx, ARENA.y + 200, {
            size: 34, color: tg ? tierColor(tg.tier) : COLORS.dim, maxW: W / 2 - 80,
          });
          if (tg) text(g, `💎 ${tg.v}`, mx, ARENA.y + 248, { size: 30, color: '#fff' });
        }

        // rope
        const ry = ARENA.y + 430;
        const jit = ropeShake > 0 ? (Math.random() - 0.5) * 30 * Math.min(1, ropeShake) : 0;
        const x0 = 60;
        const x1 = W - 60;
        const kx = cx + (disp / ROPE_MAX) * (x1 - x0) / 2;
        // end posts
        for (const [x, col] of [[x0, TEAM_COLOR[1]], [x1, TEAM_COLOR[2]]]) {
          g.fillStyle = col;
          g.shadowColor = col;
          g.shadowBlur = 24;
          g.fillRect(x - 8, ry - 70, 16, 140);
          g.shadowBlur = 0;
        }
        g.save();
        g.lineCap = 'round';
        const grad = g.createLinearGradient(x0, 0, x1, 0);
        grad.addColorStop(0, TEAM_COLOR[1]);
        grad.addColorStop(clamp(0.5 + disp / 200, 0.02, 0.98), '#f4e3c4');
        grad.addColorStop(1, TEAM_COLOR[2]);
        g.strokeStyle = grad;
        g.lineWidth = 38;
        g.beginPath();
        g.moveTo(x0, ry + jit);
        g.lineTo(kx, ry - jit);
        g.lineTo(x1, ry + jit);
        g.stroke();
        g.strokeStyle = 'rgba(0,0,0,0.35)';
        g.lineWidth = 4;
        for (let x = x0 + 20; x < x1; x += 34) {
          g.beginPath();
          g.moveTo(x, ry - 17);
          g.lineTo(x + 14, ry + 17);
          g.stroke();
        }
        g.restore();
        // centre mark + knot flag
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.fillRect(cx - 2, ry - 55, 4, 110);
        g.fillStyle = COLORS.gold;
        g.shadowColor = COLORS.gold;
        g.shadowBlur = 24;
        g.beginPath();
        g.arc(kx, ry, 30, 0, Math.PI * 2);
        g.fill();
        g.fillRect(kx - 3, ry - 110, 6, 80);
        g.beginPath();
        g.moveTo(kx + 3, ry - 110);
        g.lineTo(kx + 3 + 60 * (disp > 0 ? 1 : -1), ry - 90);
        g.lineTo(kx + 3, ry - 70);
        g.fill();
        g.shadowBlur = 0;

        // almost
        const lead = Math.abs(rope) >= ROPE_MAX - ALMOST_AT;
        if (lead) {
          const team = rope < 0 ? 1 : 2;
          const k = 1 + 0.12 * Math.sin(t * 12);
          text(g, `ALMOST! ${TEAM_NAME[team]}`, cx, ARENA.y + 330, { size: 70 * k, color: TEAM_COLOR[team], stroke: '#000', glow: TEAM_COLOR[team] });
        }

        // Colin
        const colinX = colinTeam ? sideX(colinTeam) : cx;
        let mood = 'ok';
        if (colinTeam) {
          const leading = colinTeam === 1 ? rope < -5 : rope > 5;
          const trailing = colinTeam === 1 ? rope > 5 : rope < -5;
          mood = leading ? 'win' : trailing ? 'scared' : 'ok';
        }
        drawColin(g, colinX, ARENA.y + 700, 200, mood, t * 1000);
        text(g, colinTeam ? `COLIN CHEERS ${TEAM_NAME[colinTeam]}` : '← → COLIN PICKS A SIDE', cx, ARENA.y + 870, {
          size: 48, color: colinTeam ? TEAM_COLOR[colinTeam] : '#fff', stroke: '#000', glow: colinTeam ? TEAM_COLOR[colinTeam] : undefined, maxW: W - 80,
        });
        text(g, '👆 taps pull your team · 1 = PINK · 2 = BLUE', cx, ARENA.y + 960, { size: 34, color: COLORS.cyan, maxW: W - 80 });
      },

      timeUp() {
        if (done) return result(rope < 0 ? 1 : rope > 0 ? 2 : null);
        done = true;
        const team = rope < 0 ? 1 : rope > 0 ? 2 : null;
        if (team) ctx.say(`${speakableName(TEAM_NAME[team])} wins the tug of war!`, 2);
        return result(team);
      },
    };
  },
};
