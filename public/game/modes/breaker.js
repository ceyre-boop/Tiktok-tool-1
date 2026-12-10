// BREAK COLIN: chat fills a diamond meter. Each quarter cracks the screen more. At 100% it shatters
// and the top contributor picks Colin's dare.

import { ARENA, W, parseVote, speakableName, tierColor } from '../rules.js';
import { COLORS, bar, clamp, drawColin, lerp, panel, text } from '../draw.js';

export const BREAK_GOAL = 300;
export const TAP_VALUE = 0.02; // 50 taps = 1 diamond
export const PICK_MS = 20_000;
const SHATTER_S = 2.5;
const RESULT_S = 5;
const MAX_CONTRIB = 3000;

export const DARES = [
  'Do 10 jumping jacks',
  'Talk like a pirate for 3 minutes',
  'Sing your answer to the next 3 chats',
  'Let chat pick your next song',
  'Speak in a robot voice for 2 minutes',
  'Do your best dance for 20 seconds',
  'Wear your shirt backwards for the rest of the stream',
  'Give the next 3 chatters a dramatic shoutout',
  'Narrate everything like a nature documentary for 3 minutes',
];

let rotation = 0;
/** Three different dares; `n` rotates which three. */
export function dareOptions(n = 0) {
  const len = DARES.length;
  return [0, 1, 2].map((k) => DARES[(n * 3 + k) % len]);
}

/** 0: <25%, 1: >=25%, 2: >=50%, 3: >=75%, 4: >=100% */
export function breakStage(fill, goal = BREAK_GOAL) {
  const f = fill / goal;
  return f >= 1 ? 4 : f >= 0.75 ? 3 : f >= 0.5 ? 2 : f >= 0.25 ? 1 : 0;
}

/** A dare pick counts only from the chosen picker. Returns the option index 0..2 or null. */
export function acceptDarePick(user, picker, txt) {
  if (!picker || user !== picker) return null;
  return parseVote(txt, 3);
}

const STAGE_SAY = ['', 'The screen is cracking!', 'Halfway to breaking Colin!', 'One more push!', ''];
const CRACKS_PER_STAGE = [0, 3, 4, 6, 8];

// Small deterministic generator so the crack pattern is stable between frames.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCracks() {
  const r = rng(7);
  const out = [];
  for (let stage = 1; stage <= 4; stage++) {
    for (let i = 0; i < CRACKS_PER_STAGE[stage]; i++) {
      let x = ARENA.x + r() * ARENA.w;
      let y = ARENA.y + r() * ARENA.h;
      let a = r() * Math.PI * 2;
      const pts = [[x, y]];
      const segs = 4 + Math.floor(r() * 4);
      for (let k = 0; k < segs; k++) {
        a += (r() - 0.5) * 1.2;
        const len = 60 + r() * 120;
        x += Math.cos(a) * len;
        y += Math.sin(a) * len;
        pts.push([x, y]);
      }
      out.push({ stage, pts });
    }
  }
  return out;
}

export default {
  id: 'breaker',
  title: 'BREAK COLIN',
  hook: 'Tap the screen to crack Colin — a 🌹 adds to the meter',
  howTo: ['Fill the meter to 300 💎', 'Taps count too: 50 taps = 1 💎', 'Top contributor picks Colin\'s dare'],
  durationMs: 180_000,

  create(ctx) {
    const cracks = makeCracks();
    const contrib = new Map(); // user -> { v, tier }
    const options = dareOptions(rotation++);
    let fill = 0;
    let shown = 0;
    let stage = 0;
    let t = 0;
    let phase = 'play'; // play | shatter | pick | result
    let phaseT = 0;
    let picker = null;
    let pickIdx = null;
    let pickAuto = false;
    let done = false;
    let ended = false;

    function add(user, amount, tier) {
      if (!(amount > 0)) return;
      let c = contrib.get(user);
      if (!c) {
        if (contrib.size >= MAX_CONTRIB) return;
        c = { v: 0, tier: tier || null };
        contrib.set(user, c);
      }
      c.v += amount;
      if (tier) c.tier = tier;
    }
    function top(n) {
      return [...contrib].sort((a, b) => b[1].v - a[1].v).slice(0, n);
    }

    function result(broken) {
      const [best] = top(1);
      const mvp = best ? best[0] : null;
      if (broken) {
        const idx = pickIdx ?? 0;
        return { winner: 'chat', title: 'COLIN IS BROKEN', sub: options[idx], mvp };
      }
      const pct = Math.floor(clamp((fill / BREAK_GOAL) * 100, 0, 99));
      return { winner: 'colin', title: 'COLIN SURVIVED', sub: `${pct}% — so close`, mvp };
    }

    function checkStage() {
      if (phase !== 'play') return;
      const s = breakStage(fill, BREAK_GOAL);
      if (s <= stage) return;
      // One big gift can jump several stages: show and say only the highest one reached.
      stage = s;
      if (stage >= 4) return shatter();
      ctx.fx.shake(0.4 + stage * 0.25);
      ctx.fx.flash('#ffffff', 0.25 + stage * 0.08);
      ctx.fx.burst(ARENA.w / 2, ARENA.y + 560, '#bfefff', 20 + stage * 10, 500);
      ctx.say(STAGE_SAY[stage], 2);
    }

    function shatter() {
      phase = 'shatter';
      phaseT = 0;
      const [best] = top(1);
      picker = best ? best[0] : null;
      ctx.fx.shake(1.5);
      ctx.fx.flash('#ffffff', 0.9);
      ctx.fx.burst(W / 2, ARENA.y + 560, null, 90, 900);
      ctx.say('Colin is broken!', 3);
    }

    function startPick() {
      phase = 'pick';
      phaseT = 0;
      if (!picker) return choose(0, true);
      ctx.say(`${speakableName(picker)}, pick the dare! Type 1, 2 or 3.`, 3);
    }

    function choose(idx, auto = false) {
      pickIdx = idx;
      pickAuto = auto;
      phase = 'result';
      phaseT = 0;
      ctx.fx.burst(W / 2, ARENA.y + 500, null, 50, 600);
      ctx.say(`${picker ? speakableName(picker) + ' picked: ' : 'Colin must: '}${options[idx]}`, 3);
    }

    return {
      onEvent(e) {
        if (done) return;
        if (phase === 'play') {
          if (e.type === 'gift' && e.delta > 0) {
            fill += e.delta;
            add(e.user, e.delta, e.tier);
            ctx.fx.popText(W / 2, ARENA.y + 330, `+${e.delta} 💎 ${e.user}`, tierColor(e.tier), 56);
            ctx.fx.shake(0.3);
          } else if (e.type === 'like') {
            const v = TAP_VALUE * (e.count || 1);
            fill += v;
            add(e.user, v, e.tier);
          }
          checkStage();
        } else if (phase === 'pick' && e.type === 'chat') {
          const i = acceptDarePick(e.user, picker, e.text);
          if (i !== null) choose(i);
        }
      },

      onBreak() {
        if (done || phase !== 'play') return;
        fill = Math.max(fill, BREAK_GOAL);
        ctx.fx.shake(1.5);
        checkStage();
      },

      update(dt) {
        t += dt;
        phaseT += dt;
        shown = lerp(shown, fill, 1 - Math.pow(0.005, dt));
        if (phase === 'shatter' && phaseT >= SHATTER_S) startPick();
        else if (phase === 'pick' && phaseT * 1000 >= PICK_MS) choose(0, true);
        else if (phase === 'result' && phaseT >= RESULT_S && !ended) {
          ended = true;
          done = true;
          ctx.end(result(true));
        }
      },

      draw(g) {
        const cx = W / 2;
        const frac = clamp(fill / BREAK_GOAL, 0, 1);
        const mood = phase !== 'play' ? 'dead' : frac < 0.25 ? 'ok' : frac < 0.6 ? 'scared' : 'hurt';
        const showStage = phase === 'play' ? stage : 4;

        if (phase === 'play' || phase === 'shatter') {
          // meter
          text(g, `💎 ${Math.floor(fill)} / ${BREAK_GOAL}`, cx, ARENA.y + 60, { size: 96, color: COLORS.gold, glow: COLORS.gold, stroke: '#000' });
          bar(g, 60, ARENA.y + 130, W - 120, 64, shown / BREAK_GOAL, frac >= 0.75 ? COLORS.red : COLORS.cyan);
          text(g, `${Math.floor(frac * 100)}%`, cx, ARENA.y + 162, { size: 40, color: '#fff', stroke: '#000' });
          // Colin
          const shake = phase === 'play' ? frac * 10 : 0;
          drawColin(g, cx + (Math.random() - 0.5) * shake, ARENA.y + 490 + (Math.random() - 0.5) * shake, 260, mood, t * 1000);
          text(g, 'sitting in the DANGER CHAIR', cx, ARENA.y + 740, { size: 36, color: COLORS.dim });
          // top contributors
          panel(g, 90, ARENA.y + 770, W - 180, 230);
          const list = top(3);
          text(g, 'TOP BREAKERS', cx, ARENA.y + 800, { size: 34, color: COLORS.gold });
          if (!list.length) text(g, 'Be the first to hit Colin', cx, ARENA.y + 900, { size: 44, color: '#fff' });
          list.forEach(([user, c], i) => {
            const y = ARENA.y + 850 + i * 52;
            text(g, `${i + 1}`, 135, y, { size: 36, color: '#fff' });
            text(g, user, 190, y, { size: 36, align: 'left', color: tierColor(c.tier), maxW: 560 });
            text(g, `💎 ${Math.floor(c.v)}`, W - 130, y, { size: 36, align: 'right', color: '#fff' });
          });
        }

        // cracks
        if (showStage > 0) {
          g.save();
          g.beginPath();
          g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
          g.clip();
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.shadowColor = '#bfefff';
          g.shadowBlur = 12;
          for (const c of cracks) {
            if (c.stage > showStage) continue;
            g.strokeStyle = 'rgba(235,250,255,0.85)';
            g.lineWidth = 5 - c.stage * 0.6;
            g.beginPath();
            c.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
            g.stroke();
          }
          g.restore();
        }

        if (phase === 'shatter') {
          text(g, 'SHATTERED!', cx, ARENA.y + 330, { size: 120, color: COLORS.red, stroke: '#000', glow: COLORS.red });
        } else if (phase === 'pick') {
          const left = Math.max(0, Math.ceil((PICK_MS - phaseT * 1000) / 1000));
          text(g, 'COLIN IS BROKEN', cx, ARENA.y + 70, { size: 84, color: COLORS.red, stroke: '#000', glow: COLORS.red });
          text(g, `${picker} PICKS THE DARE`, cx, ARENA.y + 170, { size: 54, color: COLORS.gold, stroke: '#000', maxW: W - 100 });
          text(g, `type 1, 2 or 3 · ${left}s`, cx, ARENA.y + 240, { size: 44, color: COLORS.cyan });
          options.forEach((d, i) => {
            const y = ARENA.y + 290 + i * 190;
            panel(g, 50, y, W - 100, 160, { border: COLORS.pink, lw: 4 });
            text(g, String(i + 1), 120, y + 80, { size: 90, color: COLORS.pink, glow: COLORS.pink });
            text(g, d, 190, y + 80, { size: 40, align: 'left', color: '#fff', maxW: W - 280 });
          });
          drawColin(g, cx, ARENA.y + 930, 150, 'dead', t * 1000);
        } else if (phase === 'result') {
          text(g, picker ? `${picker} PICKED:` : 'COLIN MUST:', cx, ARENA.y + 300, { size: 64, color: COLORS.gold, stroke: '#000', maxW: W - 80 });
          text(g, options[pickIdx ?? 0], cx, ARENA.y + 520, { size: 80, color: '#fff', stroke: '#000', glow: COLORS.pink, maxW: W - 100 });
          if (pickAuto) text(g, '(no pick — default dare)', cx, ARENA.y + 640, { size: 36, color: COLORS.dim });
          drawColin(g, cx, ARENA.y + 860, 200, 'dead', t * 1000);
        }
      },

      timeUp() {
        if (phase !== 'play') {
          if (pickIdx === null) pickIdx = 0;
          done = true;
          return result(true);
        }
        done = true;
        return result(false);
      },
    };
  },
};
