// Local overlay server: serves public/ and pushes stream events to the page over a WebSocket.
// It only caches what a freshly loaded page needs (goal, diamond total, last chats);
// the events themselves come from src/listen.js.

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const CHAT_KEEP = 10;

function initialGoal() {
  const minutes = Number(process.env.GOAL_MINUTES || 0);
  return {
    text: process.env.GOAL_TEXT || 'Goal: 1,000 diamonds',
    endsAt: minutes > 0 ? Date.now() + minutes * 60_000 : null,
  };
}

export function startOverlayServer({ port = Number(process.env.PORT) || 4370, host = '127.0.0.1' } = {}) {
  const state = { total: 0, chats: [], goal: initialGoal() };

  const app = express();
  app.use(express.json());
  app.use(express.static(publicDir));

  app.get('/api/state', (_req, res) => res.json(state));

  // Set the goal line and/or restart the countdown. Body: { text?, minutes? }
  // minutes: 0 clears the timer; omitted leaves it as is.
  app.post('/api/goal', (req, res) => {
    const { text, minutes } = req.body || {};
    const m = minutes === undefined ? undefined : Number(minutes);
    if (m !== undefined && (!Number.isFinite(m) || m < 0 || m > 600)) {
      return res.status(400).json({ error: 'minutes must be a number from 0 to 600' });
    }
    if (typeof text === 'string') state.goal.text = text.slice(0, 120);
    if (m !== undefined) state.goal.endsAt = m > 0 ? Date.now() + m * 60_000 : null;
    send({ type: 'goal', goal: state.goal });
    res.json(state.goal);
  });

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

  // Called by listen.js for every normalized event.
  function broadcast(evt) {
    if (evt.type === 'gift' && typeof evt.total === 'number') state.total = evt.total;
    if (evt.type === 'chat') state.chats = [...state.chats, { user: evt.user, text: evt.text }].slice(-CHAT_KEEP);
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
    close: () => new Promise((r) => { for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(() => r()); }),
  };
}
