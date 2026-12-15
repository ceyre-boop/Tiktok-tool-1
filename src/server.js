// Local game server: serves public/ (the game page and control page) and pushes stream events
// to the page over a WebSocket. Events come from src/listen.js; this adds what only the server
// can know: lifetime gifter tiers (data/gifters.json) and tonight's Throne. It also records each
// round (data/rounds.jsonl) so we can see which game modes earn and which chat enjoys.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createGifterBook, VIP_TIERS } from './gifters.js';
import { createSession } from './session.js';
import { createTts, cleanTtsText } from './tts.js';
import { SOUNDBOARD, SOUND_AND_FX, SWITCHES, TAUNTS, defaultControl, soundById } from '../public/game/rules.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const CHAT_KEEP = 80; // the side chat panel shows these after a reload
const GIFTS_KEEP = 300; // the side gift list (one entry per combo), so nobody is missed after a reload
export const MODES = ['bugstorm', 'maze', 'rocks', 'girder', 'boss', 'highway', 'battle'];

export const FORM_ROUNDS = 10;
export const MAX_LEVEL = 5;
/** Colin's recent form: his wins over the last 10 rounds that had a winner, turned into a
 *  difficulty level 0..5 (0 until 3 rounds are decided). The more he wins, the harder chat hits. */
export function colinForm(rounds) {
  const decided = rounds.filter((r) => r.winner === 'colin' || r.winner === 'chat').slice(-FORM_ROUNDS);
  const wins = decided.filter((r) => r.winner === 'colin').length;
  const played = decided.length;
  const level = played < 3 ? 0 : Math.round((wins / played) * MAX_LEVEL);
  return { wins, played, level };
}

/** Per-mode totals from round summaries: what earns, what chat talks in, who wins. */
export function modeStats(rounds) {
  const by = new Map();
  for (const r of rounds) {
    const s = by.get(r.mode) || { mode: r.mode, rounds: 0, minutes: 0, diamonds: 0, chats: 0, likes: 0, colinWins: 0 };
    s.rounds += 1;
    s.minutes += r.ms / 60_000;
    s.diamonds += r.diamonds;
    s.chats += r.chats;
    s.likes += r.likes;
    if (r.winner === 'colin') s.colinWins += 1;
    by.set(r.mode, s);
  }
  return [...by.values()]
    .map((s) => ({
      ...s,
      minutes: Math.round(s.minutes * 10) / 10,
      diamondsPerMin: s.minutes ? Math.round((s.diamonds / s.minutes) * 10) / 10 : 0,
      chatsPerMin: s.minutes ? Math.round((s.chats / s.minutes) * 10) / 10 : 0,
    }))
    .sort((a, b) => b.diamondsPerMin - a.diamondsPerMin);
}

function readRounds(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

const num = (v) => (Number.isFinite(v) && v >= 0 && v < 1e9 ? v : null);

export function startOverlayServer({
  port = Number(process.env.PORT) || 4370,
  host = '127.0.0.1',
  dataDir = process.env.DATA_DIR || path.join(root, 'data'),
  tts = createTts({ cacheDir: path.join(root, 'data', 'tts-cache') }), // shared by the live and fake servers
} = {}) {
  const book = createGifterBook({ file: path.join(dataDir, 'gifters.json') });
  const session = createSession();
  const roundsFile = path.join(dataDir, 'rounds.jsonl');
  const seenRounds = new Set();
  const state = {
    total: 0,
    chats: [],
    gifts: [],
    throne: null,
    top: [],
    viewers: null,
    control: defaultControl(),
  };

  const app = express();
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(publicDir));

  app.get('/api/state', (_req, res) => res.json(state));

  // Control page buttons. Body: { action, value }
  //   next            end this round now (or skip the result / close the vote)
  //   mode  <id>      start this game now (the current round is dropped)
  //   battle <bool>   battle mode on/off (pauses the games, shoutouts + MVP board)
  //   <switch> <bool> any rules.js SWITCHES key (voice, readChat, greet, shoutouts, taunts, sfx,
  //                   giftSfx, fx, viewers, battle, camSmall; 'pause' sets paused)
  //   all <bool>      every sound + screen-effect switch at once (rules.js SOUND_AND_FX)
  //   sound <id>      play one soundboard sound now (rules.js SOUNDBOARD)
  app.post('/api/control', (req, res) => {
    const { action, value } = req.body || {};
    if (action === 'mode' && !MODES.includes(value)) return res.status(400).json({ error: 'unknown mode' });
    if (action === 'sound' && !soundById(value)) return res.status(400).json({ error: 'unknown sound' });
    const key = action === 'pause' ? 'paused' : action;
    if (key === 'all' || (Object.hasOwn(SWITCHES, key) && key !== 'paused') || action === 'pause') {
      if (typeof value !== 'boolean') return res.status(400).json({ error: `${action} needs true or false` });
      if (key === 'all') for (const k of SOUND_AND_FX) state.control[k] = value;
      else state.control[key] = value;
    } else if (!['next', 'mode', 'sound'].includes(action)) {
      return res.status(400).json({ error: 'unknown action' });
    }
    send({ type: 'control', action, value, control: state.control });
    res.json(state.control);
  });

  // The game page posts one summary per finished round.
  app.post('/api/round', (req, res) => {
    const b = req.body || {};
    const r = {
      at: new Date().toISOString(),
      mode: b.mode,
      ms: num(b.ms),
      diamonds: num(b.diamonds),
      gifters: num(b.gifters),
      chats: num(b.chats),
      likes: num(b.likes),
      winner: ['colin', 'chat'].includes(b.winner) ? b.winner : null,
    };
    const id = typeof b.roundId === 'string' ? b.roundId.slice(0, 40) : '';
    if (!MODES.includes(r.mode) || !id || [r.ms, r.diamonds, r.gifters, r.chats, r.likes].includes(null)) {
      return res.status(400).json({ error: 'bad round summary' });
    }
    if (seenRounds.has(id)) return res.json({ ok: true, duplicate: true }); // two game tabs open
    seenRounds.add(id);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.appendFileSync(roundsFile, `${JSON.stringify(r)}\n`);
    res.json({ ok: true });
  });

  // Jarvis voice: the mp3 for one line (rendered on this Mac, cached in data/tts-cache).
  app.get('/api/tts', (req, res) => {
    const text = cleanTtsText(req.query.text);
    if (!text) return res.status(400).json({ error: 'text needed' });
    tts.render(text).then(
      (file) => res.type('audio/mpeg').set('cache-control', 'public, max-age=86400').sendFile(file),
      (err) => res.status(503).json({ error: err.message }),
    );
  });
  // Fixed lines are rendered at start-up so they play with no wait.
  tts.warm([...SOUNDBOARD.filter((s) => s.say).map((s) => s.say), ...TAUNTS]);

  app.get('/api/stats', (_req, res) => res.json(modeStats(readRounds(roundsFile))));
  app.get('/api/form', (_req, res) => res.json(colinForm(readRounds(roundsFile))));

  const server = http.createServer(app);
  // Only pages served from this computer may read the feed (stops other websites in the
  // same browser from connecting to ws://localhost). No Origin = a non-browser client.
  const localOrigin = (origin) => {
    if (!origin) return true;
    try {
      return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
    } catch {
      return false;
    }
  };
  const wss = new WebSocketServer({ server, path: '/ws', verifyClient: ({ origin }) => localOrigin(origin) });
  wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'state', ...state, now: Date.now() })));

  function send(evt) {
    const msg = JSON.stringify({ ...evt, now: Date.now() });
    for (const ws of wss.clients) if (ws.readyState === WebSocket.OPEN) ws.send(msg);
  }

  // Called by listen.js for every normalized event. Adds tier / throne / VIP info, then sends.
  function broadcast(evt) {
    const key = evt.userId ?? evt.user;
    if (evt.type === 'viewers') state.viewers = evt.count;
    else if (evt.type === 'join' && Number.isFinite(evt.viewers)) state.viewers = evt.viewers;
    if (evt.type === 'gift') {
      if (typeof evt.total === 'number') state.total = evt.total;
      const delta = evt.delta > 0 ? evt.delta : 0;
      const rec = delta ? book.add(key, evt.user, delta) : book.lookup(key) || { lifetime: 0, tier: null };
      const s = session.addGift(evt.user, delta);
      evt = {
        ...evt,
        lifetime: rec.lifetime,
        tier: rec.tier,
        tierUp: delta && rec.prevTier !== rec.tier ? rec.tier : null,
        throne: s.throne,
        crowned: s.crowned,
        dethroned: s.dethroned,
      };
      state.throne = s.throne;
      state.top = session.top(5);
      const g = { comboId: evt.comboId, user: evt.user, nick: evt.nick ?? null, gift: evt.gift, count: evt.count, value: evt.value, tier: evt.tier, at: Date.now() };
      const i = state.gifts.findIndex((x) => x.comboId === evt.comboId);
      if (i >= 0) state.gifts[i] = { ...g, at: state.gifts[i].at };
      else state.gifts = [...state.gifts, g].slice(-GIFTS_KEEP);
    } else if (evt.type === 'join' || evt.type === 'chat' || evt.type === 'follow') {
      const rec = book.lookup(key);
      evt = { ...evt, tier: rec?.tier ?? null, lifetime: rec?.lifetime ?? 0 };
      if (evt.type === 'join') evt.vip = VIP_TIERS.has(evt.tier) && session.shouldAnnounceEntrance(key);
      if (evt.type === 'chat') state.chats = [...state.chats, { user: evt.user, nick: evt.nick ?? null, text: evt.text, tier: evt.tier }].slice(-CHAT_KEEP);
    }
    send(evt);
  }

  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const url = `http://${host === '127.0.0.1' ? 'localhost' : host}:${port}`;

  return {
    broadcast,
    ready,
    url,
    close: () =>
      new Promise((r) => {
        book.flush();
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        tts.close();
        server.close(() => r());
      }),
  };
}
