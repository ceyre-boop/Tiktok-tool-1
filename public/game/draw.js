// Canvas drawing helpers shared by the layers and the game modes.
// Everything draws in the 1080x1920 logical space; engine.js scales the canvas to the window.

export const FONT = 'system-ui, -apple-system, "Segoe UI", "Arial Black", sans-serif';
export const COLORS = {
  bg: '#07060d',
  pink: '#ff2d95',
  cyan: '#22e4ff',
  gold: '#ffd84a',
  purple: '#8b5cff',
  red: '#ff3b3b',
  white: '#ffffff',
  dim: 'rgba(255,255,255,0.55)',
};

export const font = (size, weight = 900) => `${weight} ${Math.round(size)}px ${FONT}`;

/** Largest font size <= size at which text fits in maxW. */
export function fitSize(g, str, size, maxW, weight = 900) {
  g.font = font(size, weight);
  const w = g.measureText(str).width;
  return w > maxW ? Math.max(12, Math.floor((size * maxW) / w)) : size;
}

/**
 * Draw text. opts: size, color, align ('center'|'left'|'right'), baseline, weight,
 * maxW (shrinks to fit), stroke (outline color), glow (shadow color), alpha.
 */
export function text(g, str, x, y, opts = {}) {
  const { size = 48, color = '#fff', align = 'center', baseline = 'middle', weight = 900, maxW, stroke, glow, alpha = 1 } = opts;
  str = String(str);
  const s = maxW ? fitSize(g, str, size, maxW, weight) : size;
  g.save();
  g.globalAlpha *= alpha;
  g.font = font(s, weight);
  g.textAlign = align;
  g.textBaseline = baseline;
  if (glow) {
    g.shadowColor = glow;
    g.shadowBlur = s * 0.5;
  }
  if (stroke) {
    g.lineJoin = 'round';
    g.lineWidth = Math.max(4, s * 0.14);
    g.strokeStyle = stroke;
    g.strokeText(str, x, y);
  }
  g.fillStyle = color;
  g.fillText(str, x, y);
  g.restore();
  return s;
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export function panel(g, x, y, w, h, { fill = 'rgba(10,8,24,0.78)', border = 'rgba(255,255,255,0.12)', r = 28, lw = 3 } = {}) {
  roundRect(g, x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
  if (border) {
    g.lineWidth = lw;
    g.strokeStyle = border;
    g.stroke();
  }
}

/** Horizontal bar. frac 0..1. */
export function bar(g, x, y, w, h, frac, color, { back = 'rgba(255,255,255,0.12)', r = h / 2 } = {}) {
  roundRect(g, x, y, w, h, r);
  g.fillStyle = back;
  g.fill();
  const f = Math.max(0, Math.min(1, frac));
  if (f > 0) {
    roundRect(g, x, y, Math.max(h, w * f), h, r);
    g.fillStyle = color;
    g.fill();
  }
}

/**
 * Colin, the player character. mood: 'ok' | 'hurt' | 'dead' | 'win' | 'scared'.
 * (x, y) is the centre; size is the body diameter.
 */
export function drawColin(g, x, y, size, mood = 'ok', t = performance.now(), label = true) {
  const r = size / 2;
  const bob = mood === 'dead' ? 0 : Math.sin(t / 180) * r * 0.05;
  g.save();
  g.translate(x, y + bob);
  if (mood === 'dead') g.rotate(0.5);
  // body
  const grad = g.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r);
  grad.addColorStop(0, mood === 'hurt' ? '#ffb0b0' : '#ffe27a');
  grad.addColorStop(1, mood === 'hurt' ? '#ff3b3b' : '#ff9f1a');
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.shadowColor = mood === 'win' ? '#ffd84a' : 'rgba(255,160,40,0.6)';
  g.shadowBlur = r * 0.5;
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = r * 0.08;
  g.strokeStyle = '#3a1d00';
  g.stroke();
  // eyes
  const ex = r * 0.36;
  const ey = -r * 0.15;
  const er = r * (mood === 'scared' ? 0.24 : 0.2);
  for (const sx of [-1, 1]) {
    if (mood === 'dead' || mood === 'hurt') {
      g.lineWidth = r * 0.09;
      g.strokeStyle = '#3a1d00';
      g.beginPath();
      g.moveTo(sx * ex - er * 0.7, ey - er * 0.7);
      g.lineTo(sx * ex + er * 0.7, ey + er * 0.7);
      g.moveTo(sx * ex + er * 0.7, ey - er * 0.7);
      g.lineTo(sx * ex - er * 0.7, ey + er * 0.7);
      g.stroke();
    } else {
      g.beginPath();
      g.arc(sx * ex, ey, er, 0, Math.PI * 2);
      g.fillStyle = '#fff';
      g.fill();
      g.beginPath();
      g.arc(sx * ex + er * 0.2, ey + er * 0.1, er * (mood === 'scared' ? 0.35 : 0.5), 0, Math.PI * 2);
      g.fillStyle = '#1a0d00';
      g.fill();
    }
  }
  // mouth
  g.lineWidth = r * 0.09;
  g.strokeStyle = '#3a1d00';
  g.beginPath();
  if (mood === 'win') {
    g.arc(0, r * 0.2, r * 0.38, 0.1 * Math.PI, 0.9 * Math.PI);
  } else if (mood === 'scared' || mood === 'hurt') {
    g.ellipse(0, r * 0.42, r * 0.16, r * 0.2, 0, 0, Math.PI * 2);
  } else if (mood === 'dead') {
    g.moveTo(-r * 0.3, r * 0.45);
    g.lineTo(r * 0.3, r * 0.45);
  } else {
    g.arc(0, r * 0.15, r * 0.32, 0.2 * Math.PI, 0.8 * Math.PI);
  }
  g.stroke();
  g.restore();
  if (label) text(g, 'COLIN', x, y + r + size * 0.18, { size: Math.max(22, size * 0.22), color: '#fff', stroke: '#000' });
}

/** A crown, centred on (x, y). */
export function drawCrown(g, x, y, size, color = '#ffd84a') {
  const w = size;
  const h = size * 0.7;
  g.save();
  g.translate(x - w / 2, y - h / 2);
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(0, h * 0.25);
  g.lineTo(w * 0.25, h * 0.6);
  g.lineTo(w * 0.5, 0);
  g.lineTo(w * 0.75, h * 0.6);
  g.lineTo(w, h * 0.25);
  g.lineTo(w, h);
  g.closePath();
  g.fillStyle = color;
  g.shadowColor = color;
  g.shadowBlur = size * 0.4;
  g.fill();
  g.restore();
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const easeOut = (k) => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
