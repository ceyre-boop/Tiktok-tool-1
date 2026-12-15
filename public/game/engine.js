// The show runner. Draws a 1080x1920 canvas scaled to the window, reads the keyboard, and runs
// the round loop:  intro → play → result → chat vote (next game, or Colin's punishment) → ready → …
// The next game never starts by itself: the ready screen waits for Colin to press SPACE (time to do
// a challenge). Every round banks skip points; X on the punishment/ready screen spends a skip.
// A ~$20+ gift freezes the game (and its timer) while its takeover plays.
// Battle mode (control page) pauses the games for a real TikTok battle.
// Stream events arrive over the local WebSocket from src/server.js.

import { ARENA, H, W, leastRecent, roundPoints, skipsAvailable, parseVote, punishmentOptions, tallyVotes, voteOptions, winningOption, tierColor, speakableName, soundById, pickTaunt, TAUNTS, TAUNT_QUIET_MS, SWITCHES, defaultControl } from './rules.js';
import { COLORS, bar, drawColin, font, panel, text } from './draw.js';
import { createFx } from './fx.js';
import { createVoice } from './voice.js';
import { createSound } from './sound.js';
import { createLayers } from './layers.js';
import { createSide } from './side.js';
import boss from './modes/boss.js';
import highway from './modes/highway.js';
import battle from './modes/battle.js';
import bugstorm from './modes/bugstorm.js';
import maze from './modes/maze.js';
import rocks from './modes/rocks.js';
import girder from './modes/girder.js';

const MODES = { bugstorm, maze, rocks, girder, boss, highway, battle };
const INTRO_MS = 3500;
const RESULT_MS = 5500;
const VOTE_MS = 15_000;
const PUNISH_MS = 7000;
const params = new URLSearchParams(location.search);

// ---------- canvas ----------
const canvas = document.getElementById('game');
const g = canvas.getContext('2d');
canvas.width = W;
canvas.height = H;
function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${Math.floor(W * s)}px`;
  canvas.style.height = `${Math.floor(H * s)}px`;
}
addEventListener('resize', fit);
fit();

// ---------- input ----------
const KEYMAP = { KeyA: 'ArrowLeft', KeyD: 'ArrowRight', KeyW: 'ArrowUp', KeyS: 'ArrowDown' };
const keys = new Set();
const presses = new Set();
addEventListener('keydown', (ev) => {
  const code = KEYMAP[ev.code] || ev.code;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) ev.preventDefault();
  sound.unlock();
  if (!keys.has(code)) presses.add(code);
  keys.add(code);
  if (phase === 'idle') start();
  else if (code === 'Space' && (phase === 'ready' || phase === 'punish')) startNext();
  else if (code === 'KeyX' && (phase === 'ready' || phase === 'punish')) useSkip();
});
addEventListener('keyup', (ev) => keys.delete(KEYMAP[ev.code] || ev.code));
addEventListener('blur', () => keys.clear());
addEventListener('pointerdown', () => {
  sound.unlock();
  voice.unlock();
});
canvas.addEventListener('pointerdown', () => phase === 'idle' && start());

// ---------- show state ----------
const fx = createFx();
const voice = createVoice();
const sound = createSound();
let lastTaunt = null;
const layers = createLayers({ fx, voice });
const side = createSide();
let phase = 'idle'; // idle | intro | play | result | vote | punish | ready
let phaseAt = performance.now();
let paused = false;
let battleOn = false;
let mode = null; // the mode definition
let inst = null; // its running instance
let result = null;
let history = []; // mode ids played, oldest first
let punishCounter = 0;
let vote = null; // { kind: 'mode'|'punish', options, votes: Map }
let punishment = null;
let nextMode = null; // the game the ready screen will start
let skipped = false; // Colin spent a skip on the current punishment
let round = null; // stats for /api/round
let lastPlayed = null;
let form = { wins: 0, played: 0, level: 0 }; // Colin's recent wins -> difficulty (/api/form)
const loadForm = () =>
  fetch('/api/form').then((r) => r.json()).then((f) => { if (Number.isInteger(f?.level)) form = f; }).catch(() => {});
loadForm();

// Skip meter: kept in this browser so a reload mid-stream keeps it; a new stream (6h+ gap) starts at 0.
const SKIP_KEY = 'cvc-skip';
const STREAM_GAP_MS = 6 * 3600_000;
let skipMeter = (() => {
  try {
    const m = JSON.parse(localStorage.getItem(SKIP_KEY) || 'null');
    if (m && Date.now() - m.at < STREAM_GAP_MS) return m;
  } catch {}
  return { points: 0, used: 0, at: Date.now() };
})();
const saveSkip = () => {
  skipMeter.at = Date.now();
  localStorage.setItem(SKIP_KEY, JSON.stringify(skipMeter));
  side.setSkip(skipMeter);
};
saveSkip();

const sinceMs = () => performance.now() - phaseAt;
const setPhase = (p) => {
  phase = p;
  phaseAt = performance.now();
};

function makeCtx() {
  let ended = false;
  const ctx = {
    owner: null, // the instance this ctx belongs to; a stale instance can't end a newer round
    keys,
    pressed: (code) => presses.has(code),
    fx,
    say: (s, prio = 2, opts) => voice.say(s, prio, opts),
    sound: (id, opts) => sound.play(id, opts),
    king: () => layers.king(),
    level: form.level, // 0..5: how hard to make it, from Colin's recent wins
    end: (r) => {
      if (ended || ctx.owner !== inst) return;
      ended = true;
      finishRound(r);
    },
  };
  return ctx;
}

function startMode(id) {
  mode = MODES[id];
  const ctx = makeCtx();
  inst = mode.create(ctx);
  ctx.owner = inst;
  result = null;
  round = { roundId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, mode: id, startedAt: performance.now(), diamonds: 0, gifters: new Map(), chats: 0, likes: 0 };
  layers.setHook(mode.hook);
  layers.setRules(mode.howTo);
  layers.touch();
  setPhase('intro');
  sound.play('whoosh');
  voice.say(id === 'battle' ? 'Battle mode! Every gift gets a shoutout!' : `Next game: ${mode.title}. Chat, show him no mercy.`, 2);
}

function postRound(winner) {
  if (!round) return;
  const r = round;
  round = null;
  const body = {
    roundId: r.roundId,
    mode: r.mode,
    ms: Math.round(performance.now() - r.startedAt),
    diamonds: r.diamonds,
    gifters: r.gifters.size,
    chats: r.chats,
    likes: r.likes,
    winner: winner ?? null,
  };
  fetch('/api/round', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(loadForm)
    .catch(() => {});
}

function roundMvp() {
  if (!round) return null;
  let best = null;
  for (const [u, d] of round.gifters) if (!best || d > best[1]) best = [u, d];
  return best ? best[0] : null;
}

function finishRound(r) {
  if (phase !== 'play' && phase !== 'intro') return;
  result = { winner: null, title: 'ROUND OVER', sub: '', ...r };
  result.mvp = result.mvp || roundMvp();
  postRound(result.winner);
  if (mode.id !== 'battle') {
    const before = skipsAvailable(skipMeter);
    skipMeter.points += roundPoints(result.winner);
    saveSkip();
    if (skipsAvailable(skipMeter) > before) layers.banner('SKIP EARNED', 'Colin can now skip one challenge ⏭', COLORS.gold);
  }
  lastPlayed = mode.id;
  if (mode.id !== 'battle') history.push(mode.id);
  setPhase('result');
  fx.flash(result.winner === 'colin' ? COLORS.gold : COLORS.pink, 0.5);
  for (let i = 0; i < 4; i++) fx.burst(200 + i * 230, ARENA.y + 400, null, 26, 1100);
  if (result.winner === 'colin') sound.play('fanfare');
  else if (result.winner === 'chat') sound.play('womp');
  const said = result.winner === 'colin' ? 'Colin wins this one. Chat, that was embarrassing.' : result.winner === 'chat' ? 'Chat wins! Colin is cooked!' : '';
  voice.say(`${said} ${result.mvp ? `M V P: ${speakableName(result.mvp)}!` : ''}`.trim(), 3);
}

/** Abandon the current round without a result (control page jumped somewhere else). */
function abortRound() {
  if (round) postRound(null);
  if (mode && mode.id !== 'battle' && (phase === 'play' || phase === 'intro')) history.push(mode.id);
  inst = null;
}

function startVote() {
  if (result?.winner === 'chat') {
    vote = { kind: 'punish', options: punishmentOptions(punishCounter++), votes: new Map() };
    sound.play('drumroll');
    voice.say('Colin lost. Chat, pick his punishment! Type 1, 2 or 3.', 2);
  } else {
    vote = { kind: 'mode', options: voteOptions(lastPlayed, history), votes: new Map() };
    voice.say('Vote for the next game! Type 1, 2 or 3 in chat.', 2);
  }
  setPhase('vote');
}

function endVote() {
  const counts = tallyVotes(vote.votes, vote.options.length, layers.king()?.user);
  const i = winningOption(counts, 0);
  if (vote.kind === 'punish') {
    punishment = vote.options[i];
    sound.play('buzzer');
    voice.say(`Chat has spoken. Colin must: ${punishment}!`, 3);
    vote = null;
    skipped = false;
    nextMode = leastRecent(history);
    setPhase('punish');
  } else {
    nextMode = vote.options[i];
    vote = null;
    punishment = null;
    setPhase('ready');
  }
}

/** SPACE (or Next on the control page) on the punishment/ready screen: start the next game. */
function startNext() {
  if (phase !== 'ready' && phase !== 'punish') return;
  const id = nextMode && MODES[nextMode] ? nextMode : leastRecent(history);
  nextMode = null;
  punishment = null;
  startMode(id);
}

/** X on the punishment/ready screen: spend a banked skip on the current punishment. */
function useSkip() {
  if (!punishment || skipped || skipsAvailable(skipMeter) < 1) return;
  skipMeter.used += 1;
  skipped = true;
  saveSkip();
  fx.flash(COLORS.gold, 0.6);
  sound.play('ding');
  for (let i = 0; i < 5; i++) fx.burst(150 + i * 200, ARENA.y + 500, null, 24, 1000);
  voice.say('Colin used a skip! No punishment this time!', 3);
  if (phase === 'punish') setPhase('ready');
}

function setBattle(on) {
  if (on === battleOn) return;
  battleOn = on;
  if (on) {
    abortRound();
    startMode('battle');
  } else if (mode?.id === 'battle' && inst) {
    finishRound(inst.timeUp());
  }
}

// ---------- events ----------
function handleEvent(e) {
  side.onEvent(e);
  if (e.type === 'gift' || e.type === 'chat' || e.type === 'like') countForRound(e);
  const reached = layers.onEvent(e);
  if (e.type === 'gift' && e.delta > 0) sound.gift(reached);
  if (phase === 'vote' && e.type === 'chat') {
    const i = parseVote(e.text, vote.options.length);
    if (i !== null) vote.votes.set(e.user, i);
  }
  if (inst && (phase === 'play' || phase === 'intro')) {
    safe(() => inst.onEvent(e));
    if (reached === 'break') safe(() => inst.onBreak(e));
  }
}
function countForRound(e) {
  if (!round) return;
  if (e.type === 'gift' && e.delta > 0) {
    round.diamonds += e.delta;
    round.gifters.set(e.user, (round.gifters.get(e.user) || 0) + e.delta);
  } else if (e.type === 'chat') round.chats += 1;
  else if (e.type === 'like') round.likes += e.count || 1;
}
function safe(fn) {
  try {
    fn();
  } catch (err) {
    console.error(`[${mode?.id}]`, err);
  }
}

function handle(msg) {
  switch (msg.type) {
    case 'state':
      layers.restore(msg);
      side.restore(msg);
      paused = !!msg.control?.paused;
      layers.setCam(msg.control?.camSmall ? 'small' : 'big');
      applySwitches(msg.control);
      if (msg.control?.battle && phase !== 'idle') setBattle(true);
      else battleOn = !!msg.control?.battle;
      break;
    case 'control':
      onControl(msg);
      break;
    case 'status':
      layers.banner('STREAM', msg.text, COLORS.cyan);
      break;
    case 'gift':
    case 'chat':
    case 'like':
    case 'join':
    case 'follow':
      handleEvent(msg);
      break;
    case 'viewers':
      layers.onEvent(msg);
      break;
  }
}

// Control-page on/off switches (rules.js SWITCHES). Missing keys fall back to their defaults.
let switches = defaultControl();
function applySwitches(c = {}) {
  switches = { ...defaultControl(), ...switches, ...pickBools(c) };
  voice.setEnabled(switches.voice);
  voice.setReadChat(switches.readChat);
  sound.setEnabled(switches.sfx);
  sound.setGiftEnabled(switches.giftSfx);
  fx.setEnabled(switches.fx);
  layers.setOptions(switches);
}
const pickBools = (c) => Object.fromEntries(Object.entries(c || {}).filter(([, v]) => typeof v === 'boolean'));

function onControl({ action, value, control }) {
  if (control) applySwitches(control);
  if (Object.hasOwn(SWITCHES, action) && !['battle', 'paused', 'camSmall'].includes(action)) return;
  if (action === 'all') return;
  if (action === 'sound') return playBoard(value);
  if (action === 'camSmall') return layers.setCam(value ? 'small' : 'big');
  if (action === 'pause') return void (paused = value);
  if (phase === 'idle') {
    if (action === 'battle') battleOn = value;
    return;
  }
  if (action === 'battle') return setBattle(value);
  if (battleOn) return; // games are off during a battle
  if (action === 'next') {
    if ((phase === 'play' || phase === 'intro') && inst) finishRound(inst.timeUp());
    else if (phase === 'result') startVote();
    else if (phase === 'vote') endVote();
    else if (phase === 'punish' || phase === 'ready') startNext();
  } else if (action === 'mode' && MODES[value] && value !== 'battle') {
    abortRound();
    vote = null;
    startMode(value);
  }
}

/** A control-page soundboard button: a sound effect or a Jarvis line. */
function playBoard(id) {
  const s = soundById(id);
  if (s?.sfx) sound.play(s.sfx);
  else if (s?.say) voice.say(s.say, 3);
}

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onmessage = (ev) => {
    try {
      handle(JSON.parse(ev.data));
    } catch (err) {
      console.error(err);
    }
  };
  ws.onclose = () => setTimeout(connect, 1000);
}
connect();

function start() {
  voice.unlock();
  sound.unlock();
  if (battleOn) startMode('battle');
  else startMode(params.get('mode') && MODES[params.get('mode')] ? params.get('mode') : leastRecent(history));
}

// ---------- frame ----------
let lastUpdateAt = performance.now();
function update(dt) {
  const now = performance.now();
  const realMs = now - lastUpdateAt; // wall time, not the capped dt: a hidden tab updates only ~4x a second
  lastUpdateAt = now;
  fx.update(dt);
  layers.update(dt);
  if (paused) return;
  if (layers.hypeActive) {
    // A big-gift takeover: freeze the game and hold every timer still until it ends.
    phaseAt += realMs;
    return;
  }
  const ms = sinceMs();
  if (phase === 'intro' && ms >= INTRO_MS) setPhase('play');
  else if (phase === 'play' && inst) {
    safe(() => inst.update(dt));
    // Quiet game: Jarvis needles chat.
    if (switches.taunts && mode.id !== 'battle' && ms > 10_000 && voice.quietMs > TAUNT_QUIET_MS) {
      lastTaunt = pickTaunt(lastTaunt, mode.taunts || TAUNTS);
      voice.say(lastTaunt, 1);
    }
    if (phase === 'play' && mode.durationMs && ms >= mode.durationMs) finishRound(inst.timeUp());
  } else if (phase === 'result' && ms >= RESULT_MS) {
    inst = null;
    if (battleOn) startMode('battle');
    else startVote();
  } else if (phase === 'vote' && ms >= VOTE_MS) endVote();
  else if (phase === 'punish' && ms >= PUNISH_MS) setPhase('ready');
}

function drawBackground(t) {
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#120a2a');
  grd.addColorStop(0.5, '#07060d');
  grd.addColorStop(1, '#0d0618');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // moving grid floor in the arena
  g.save();
  g.beginPath();
  g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  g.clip();
  g.strokeStyle = 'rgba(139,92,255,0.14)';
  g.lineWidth = 2;
  const off = (t / 30) % 80;
  for (let y = ARENA.y - 80 + off; y < ARENA.y + ARENA.h; y += 80) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  for (let x = 0; x <= W; x += 90) {
    g.beginPath();
    g.moveTo(x, ARENA.y);
    g.lineTo(x, ARENA.y + ARENA.h);
    g.stroke();
  }
  g.restore();
  g.strokeStyle = 'rgba(255,45,149,0.35)';
  g.lineWidth = 3;
  g.strokeRect(ARENA.x + 1.5, ARENA.y, ARENA.w - 3, ARENA.h);
}

function drawIntro() {
  const k = Math.min(1, sinceMs() / 400);
  g.save();
  g.globalAlpha = 0.86 * k;
  g.fillStyle = '#05040c';
  g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  g.restore();
  const cy = ARENA.y + 260;
  text(g, mode.id === 'battle' ? 'BATTLE TIME' : 'NEXT GAME', W / 2, cy - 110, { size: 48, color: COLORS.dim });
  text(g, mode.title, W / 2, cy, { size: 140, color: COLORS.pink, stroke: '#000', glow: COLORS.pink, maxW: 1000 });
  mode.howTo.forEach((line, i) => text(g, line, W / 2, cy + 160 + i * 80, { size: 50, color: '#fff', maxW: 980 }));
  const left = Math.ceil((INTRO_MS - sinceMs()) / 1000);
  text(g, left > 0 ? String(left) : 'GO!', W / 2, cy + 520, { size: 130, color: COLORS.gold, glow: COLORS.gold });
}

function drawResult() {
  g.save();
  g.globalAlpha = 0.8;
  g.fillStyle = '#05040c';
  g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  g.restore();
  const cy = ARENA.y + 330;
  const colinWon = result.winner === 'colin';
  const color = colinWon ? COLORS.gold : result.winner === 'chat' ? COLORS.pink : COLORS.cyan;
  text(g, result.title, W / 2, cy - 140, { size: 110, color, stroke: '#000', glow: color, maxW: 1000 });
  if (result.sub) text(g, result.sub, W / 2, cy - 20, { size: 52, color: '#fff', maxW: 980 });
  if (result.winner) drawColin(g, W / 2, cy + 170, 190, colinWon ? 'win' : 'dead');
  if (result.mvp) {
    text(g, '⭐ ROUND MVP ⭐', W / 2, cy + 400, { size: 46, color: COLORS.gold });
    text(g, result.mvp, W / 2, cy + 480, { size: 86, color: '#fff', stroke: '#000', glow: COLORS.gold, maxW: 980 });
  }
}

function drawVote() {
  const counts = tallyVotes(vote.votes, vote.options.length, layers.king()?.user);
  const sum = counts.reduce((a, b) => a + b, 0) || 1;
  const leader = winningOption(counts, -1);
  const left = Math.max(0, VOTE_MS - sinceMs());
  text(g, vote.kind === 'punish' ? "PICK COLIN'S PUNISHMENT" : 'VOTE THE NEXT GAME', W / 2, ARENA.y + 70, { size: 66, color: vote.kind === 'punish' ? COLORS.red : COLORS.cyan, glow: vote.kind === 'punish' ? COLORS.red : COLORS.cyan, maxW: 1000 });
  text(g, 'type 1, 2 or 3 in chat', W / 2, ARENA.y + 140, { size: 44, color: '#fff' });
  vote.options.forEach((opt, i) => {
    const y = ARENA.y + 210 + i * 210;
    const lead = i === leader;
    panel(g, 60, y, W - 120, 180, { border: lead ? COLORS.gold : 'rgba(255,255,255,0.15)', lw: lead ? 6 : 3 });
    text(g, String(i + 1), 130, y + 90, { size: 110, color: lead ? COLORS.gold : COLORS.pink });
    const label = vote.kind === 'mode' ? MODES[opt].title : opt;
    text(g, label, 210, y + 62, { size: vote.kind === 'mode' ? 64 : 42, align: 'left', color: '#fff', maxW: W - 400 });
    bar(g, 210, y + 112, W - 330, 34, counts[i] / sum, lead ? COLORS.gold : 'rgba(34,228,255,0.7)');
    text(g, `${counts[i]}`, W - 100, y + 62, { size: 48, align: 'right', color: COLORS.dim });
  });
  const king = layers.king();
  text(g, king ? `👑 ${king.user}'s vote counts x3` : '👑 The king\'s vote counts x3', W / 2, ARENA.y + 880, { size: 40, color: COLORS.gold, maxW: 980 });
  text(g, `${Math.ceil(left / 1000)}`, W / 2, ARENA.y + 965, { size: 90, color: left < 4000 ? COLORS.red : '#fff' });
}

function drawPunish() {
  const cy = ARENA.y + 380;
  text(g, 'CHAT HAS SPOKEN', W / 2, cy - 220, { size: 70, color: COLORS.red, glow: COLORS.red });
  text(g, 'COLIN MUST:', W / 2, cy - 110, { size: 60, color: '#fff' });
  // Wrap the punishment over up to 3 lines.
  g.font = font(76);
  const words = punishment.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const tryLine = line ? `${line} ${w}` : w;
    if (g.measureText(tryLine).width > 960 && line) {
      lines.push(line);
      line = w;
    } else line = tryLine;
  }
  lines.push(line);
  lines.slice(0, 3).forEach((l, i) => text(g, l, W / 2, cy + 20 + i * 96, { size: 76, color: COLORS.gold, stroke: '#000', maxW: 1000 }));
  drawColin(g, W / 2, cy + 400, 170, 'scared');
}

// Waits for Colin: shows what's next (and the punishment he's doing), never starts on its own.
function drawReady() {
  g.save();
  g.globalAlpha = 0.86;
  g.fillStyle = '#05040c';
  g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  g.restore();
  const p = 1 + 0.05 * Math.sin(performance.now() / 180);
  let y = ARENA.y + 110;
  if (punishment) {
    text(g, skipped ? '⏭ CHALLENGE SKIPPED ⏭' : 'COLIN IS DOING:', W / 2, y, { size: 56, color: skipped ? COLORS.gold : COLORS.red, glow: skipped ? COLORS.gold : COLORS.red });
    text(g, punishment, W / 2, y + 100, { size: 58, color: skipped ? COLORS.dim : COLORS.gold, stroke: '#000', maxW: 1000 });
    y += 230;
  } else y += 60;
  text(g, 'NEXT GAME', W / 2, y, { size: 48, color: COLORS.dim });
  const title = nextMode && MODES[nextMode] ? MODES[nextMode].title : '';
  text(g, title, W / 2, y + 120, { size: 120 * p, color: COLORS.pink, stroke: '#000', glow: COLORS.pink, maxW: 1000 });
  drawColin(g, W / 2, y + 360, 150, punishment && !skipped ? 'scared' : 'win');
  text(g, 'starts when Colin is ready', W / 2, y + 560, { size: 50, color: '#fff' });
  text(g, 'get your votes and gifts ready 👀', W / 2, y + 630, { size: 40, color: COLORS.dim, maxW: 1000 });
}

function drawIdle() {
  g.save();
  g.globalAlpha = 0.9;
  g.fillStyle = '#05040c';
  g.fillRect(0, 0, W, H);
  g.restore();
  const p = 1 + 0.04 * Math.sin(performance.now() / 200);
  text(g, 'CHAT', W / 2, 560, { size: 200 * p, color: COLORS.pink, glow: COLORS.pink });
  text(g, 'vs', W / 2, 720, { size: 90, color: '#fff' });
  text(g, 'COLIN', W / 2, 880, { size: 200 * p, color: COLORS.gold, glow: COLORS.gold });
  drawColin(g, W / 2, 1160, 220, 'scared');
  text(g, 'Click or press any key to start', W / 2, 1460, { size: 56, color: '#fff' });
}

let last = performance.now();
let lastFrameAt = 0;
let lastDrawError = '';
function frame(now) {
  // Schedule the next frame first: one bad event must never freeze the stream screen.
  requestAnimationFrame(frame);
  lastFrameAt = performance.now();
  try {
    drawFrame(now);
  } catch (err) {
    if (String(err) !== lastDrawError) console.error('[frame]', err);
    lastDrawError = String(err);
    g.setTransform(1, 0, 0, 1, 0, 0); // undo any save()/translate() the failed draw left behind
  }
}
function drawFrame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  update(dt);
  presses.clear();

  const [sx, sy] = fx.shakeOffset();
  g.save();
  g.translate(sx, sy);
  drawBackground(now);
  if (inst && phase !== 'idle') {
    g.save();
    g.beginPath();
    g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
    g.clip();
    safe(() => inst.draw(g));
    g.restore();
  }
  if (phase === 'intro') drawIntro();
  else if (phase === 'result') drawResult();
  else if (phase === 'vote') drawVote();
  else if (phase === 'punish') drawPunish();
  else if (phase === 'ready') drawReady();
  if (phase === 'play') layers.drawRules(g);
  layers.drawMoments(g);
  fx.draw(g);
  const timeLeftMs = phase === 'play' && mode?.durationMs ? Math.max(0, mode.durationMs - sinceMs()) : null;
  const hudTitle = phase === 'vote' ? 'CHAT VOTE' : phase === 'punish' ? 'PUNISHMENT' : phase === 'ready' ? 'GET READY' : mode?.title || 'CHAT vs COLIN';
  const hudSub = phase === 'intro' ? 'get ready' : phase === 'vote' ? `${Math.ceil(Math.max(0, VOTE_MS - sinceMs()) / 1000)}s left` : mode?.id === 'battle' ? 'shoutouts on' : '';
  layers.drawHud(g, { title: hudTitle, timeLeftMs, sub: hudSub });
  layers.drawBottom(g, { showHook: phase === 'play' || phase === 'intro', showRules: phase === 'play' });
  layers.drawSpot(g);
  g.restore();
  fx.drawFlash(g, W, H);
  if (paused) {
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(0, 0, W, H);
    text(g, 'PAUSED', W / 2, H / 2, { size: 150, color: '#fff' });
  }
  if (phase === 'idle') drawIdle();
}
requestAnimationFrame(frame);
// Chrome stops animation frames when the window is hidden; keep the game clock running
// (slower) so rounds still end and the vote still closes.
setInterval(() => {
  if (performance.now() - lastFrameAt > 500) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    update(dt);
    presses.clear();
  }
}, 250);

if (params.has('autostart')) start();

// For checking in the browser console.
window.game = {
  handle,
  get phase() {
    return phase;
  },
  get mode() {
    return mode?.id;
  },
  spoken: () => voice.spoken(),
  played: () => sound.played(),
  sound,
  get timeLeftMs() {
    return phase === 'play' && mode?.durationMs ? Math.max(0, mode.durationMs - sinceMs()) : null;
  },
  get skip() {
    return { ...skipMeter, available: skipsAvailable(skipMeter) };
  },
  start,
  tierColor,
};
