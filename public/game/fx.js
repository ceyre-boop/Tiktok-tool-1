// Screen effects shared by every mode: particles, floating text, screen shake, colour flash.

import { text } from './draw.js';
import { W } from './rules.js';

const PALETTE = ['#ffd84a', '#ff2d95', '#22e4ff', '#ffffff', '#8b5cff'];
const MAX_PARTICLES = 700;

export function createFx() {
  const parts = [];
  const pops = [];
  let shakeAmt = 0;
  let flashColor = '#fff';
  let flashAmt = 0;
  let on = true; // control page '✨ Screen flashes & shake' (floating text always shows)

  return {
    /** Particles flying out of (x, y). */
    burst(x, y, color, n = 24, speed = 900) {
      if (!on) return;
      for (let i = 0; i < n && parts.length < MAX_PARTICLES; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = speed * (0.3 + Math.random() * 0.7);
        parts.push({
          x, y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - speed * 0.3,
          life: 0.7 + Math.random() * 0.6,
          age: 0,
          size: 6 + Math.random() * 10,
          color: color || PALETTE[(Math.random() * PALETTE.length) | 0],
        });
      }
    },
    /** Floating text that rises and fades. */
    popText(x, y, str, color = '#fff', size = 56, life = 1.4) {
      pops.push({ x, y, str, color, size, life, age: 0 });
      if (pops.length > 40) pops.shift();
    },
    shake(amount = 0.5) {
      if (!on) return;
      shakeAmt = Math.min(1.5, shakeAmt + amount);
    },
    flash(color = '#fff', amount = 0.4) {
      if (!on) return;
      flashColor = color;
      flashAmt = Math.min(0.9, Math.max(flashAmt, amount));
    },
    setEnabled(v) {
      on = !!v;
      if (!on) { parts.length = 0; shakeAmt = 0; flashAmt = 0; }
    },
    update(dt) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.age += dt;
        if (p.age >= p.life) {
          parts.splice(i, 1);
          continue;
        }
        p.vy += 1400 * dt;
        p.vx *= 1 - 1.2 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      for (let i = pops.length - 1; i >= 0; i--) {
        pops[i].age += dt;
        if (pops[i].age >= pops[i].life) pops.splice(i, 1);
      }
      shakeAmt = Math.max(0, shakeAmt - dt * 1.8);
      flashAmt = Math.max(0, flashAmt - dt * 2.2);
    },
    /** Offset to apply to the whole frame for screen shake. */
    shakeOffset() {
      if (shakeAmt <= 0) return [0, 0];
      const m = 38 * shakeAmt * shakeAmt;
      return [(Math.random() * 2 - 1) * m, (Math.random() * 2 - 1) * m];
    },
    draw(g) {
      for (const p of parts) {
        g.globalAlpha = 1 - p.age / p.life;
        g.fillStyle = p.color;
        g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      g.globalAlpha = 1;
      for (const p of pops) {
        const k = p.age / p.life;
        text(g, p.str, p.x, p.y - k * 160, { size: p.size * (1 + 0.2 * Math.min(1, k * 6)), color: p.color, stroke: '#000', alpha: 1 - k * k, maxW: Math.max(200, 2 * Math.min(p.x, W - p.x) - 40) });
      }
    },
    drawFlash(g, w, h) {
      if (flashAmt <= 0) return;
      g.globalAlpha = flashAmt;
      g.fillStyle = flashColor;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
    },
  };
}
