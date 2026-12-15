// A pretend TikTok LIVE that never ends, so the game can be played and checked without going live.
// Events are shaped like real tiktok-live-connector 2.5.0 data and go through the same wire()
// as a live stream, so the page sees exactly what it would see live.
//
// Fake gifts are kept away from the real gifter memory: everything is saved in data/fake/.
// A returning Legend (@bigtipper_mike) and a Hero (@nightowl.gg) are seeded there so VIP
// entrances show up.
//
// Usage: npm run fake                        game at http://localhost:4370
//        FAKE_PROFILE=whale npm run fake      lots of big gifts
//        FAKE_PROFILE=quiet npm run fake      a slow night: taps, chat, long silences
//        FAKE_PROFILE=raid npm run fake       a crowd arrives and spams small gifts
//        FAKE_SPEED=2 npm run fake            twice as fast

import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebcastEvent } from 'tiktok-live-connector';
import { wire, log } from '../src/listen.js';
import { startOverlayServer } from '../src/server.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const FAKE_DIR = path.join(root, 'data', 'fake');

const handles = [
  'kady_1111_', 'leon.walker207', 'jessi_c14', 'nightowl.gg', 'bigtipper_mike', 'sniper_szn',
  'mia.moves', 'tayy_lor', 'dre_2fast', 'brookie.b', 'xo_nina', 'jaylen_hoops', 'coco.puff',
  'rizzlord99', 'sara_m', 'gamerguy_444', 'lilbean', 'the_real_tj', 'emmaaa.x', 'k1ngkev',
  'hailey.rae', 'noodle_boy', 'vibes.only', 'marcus.g', 'sunny_daze',
];
const people = handles.map((displayId, i) => ({ id: String(2001 + i), userId: String(2001 + i), displayId, nickname: displayId }));
const P = Object.fromEntries(people.map((p) => [p.displayId, p]));
const LEGEND = 'bigtipper_mike';
const HERO = 'nightowl.gg';

// type 1 = streakable (arrives as a combo); anything else arrives as single events.
const gifts = {
  rose: { id: '5655', name: 'Rose', diamondCount: 1, type: 1 },
  tiktok: { id: '5269', name: 'TikTok', diamondCount: 1, type: 1 },
  heartMe: { id: '7934', name: 'Heart Me', diamondCount: 1, type: 4 },
  fingerHeart: { id: '5487', name: 'Finger Heart', diamondCount: 5, type: 1 },
  perfume: { id: '5658', name: 'Perfume', diamondCount: 20, type: 1 },
  doughnut: { id: '5879', name: 'Doughnut', diamondCount: 30, type: 2 },
  handHearts: { id: '5660', name: 'Hand Hearts', diamondCount: 100, type: 2 },
  corgi: { id: '6267', name: 'Corgi', diamondCount: 299, type: 2 },
  galaxy: { id: '11046', name: 'Galaxy', diamondCount: 1000, type: 2 },
};

const chatLines = [
  'yooo we live', 'LETS GOOO', 'what game is this', 'tap tap tap 👆', 'colin is cooked',
  'MOVE LEFT', 'dodge!!', '🔥🔥🔥', 'chat is evil tonight', 'W stream', 'first time here hi',
  'how do i play', 'get him', 'nooo so close', 'he survived 😭', 'again again', 'lol',
  'break him', 'boss fight next pls', 'guard', 'GUARDIAN 🛡', 'gg', 'pink team!!', 'blue team!!',
];
// Digit chats double as votes, team picks and dare picks.
const digitLines = ['1', '2', '3', '1', '2', '1 pls', '2!!', 'pink', 'blue', '3 3 3'];

const PROFILES = {
  //        gap ms (min,max)  weights: chat, digit, like, small, medium, big, join, follow, heart
  normal: { gap: [500, 1800], w: { chat: 26, digit: 14, like: 22, small: 16, medium: 5, big: 1.2, join: 8, follow: 3, heart: 3 }, quietEvery: 70_000 },
  whale: { gap: [500, 1500], w: { chat: 20, digit: 12, like: 18, small: 14, medium: 10, big: 5, join: 8, follow: 3, heart: 3 }, quietEvery: 120_000 },
  quiet: { gap: [1500, 4500], w: { chat: 30, digit: 10, like: 35, small: 8, medium: 1, big: 0.2, join: 10, follow: 2, heart: 2 }, quietEvery: 40_000 },
  raid: { gap: [150, 600], w: { chat: 30, digit: 18, like: 25, small: 25, medium: 4, big: 0.8, join: 20, follow: 6, heart: 4 }, quietEvery: 0 },
};

/** Put a Legend and a Hero in the fake gifter memory so returning-VIP entrances can be seen. */
export function seedFakeGifters(dir = FAKE_DIR) {
  const file = path.join(dir, 'gifters.json');
  if (fs.existsSync(file)) return;
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const users = {
    [P[LEGEND].id]: { handle: `@${LEGEND}`, lifetime: 12_400, firstSeen: now, lastSeen: now },
    [P[HERO].id]: { handle: `@${HERO}`, lifetime: 1_650, firstSeen: now, lastSeen: now },
  };
  fs.writeFileSync(file, JSON.stringify({ users }, null, 2));
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function weighted(w) {
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [k, v] of Object.entries(w)) if ((r -= v) < 0) return k;
  return Object.keys(w)[0];
}

export async function run({
  speed = Number(process.env.FAKE_SPEED) || 1,
  profile = process.env.FAKE_PROFILE || 'normal',
  port,
} = {}) {
  const prof = PROFILES[profile] || PROFILES.normal;
  seedFakeGifters();
  const overlay = startOverlayServer({ port, dataDir: FAKE_DIR });
  await overlay.ready;
  log('STATUS', `FAKE stream (${profile}) — game at ${overlay.url}  ·  controls at ${overlay.url}/control.html`);

  const source = new EventEmitter();
  wire(source, overlay.broadcast);
  let stopped = false;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms / speed));
  const stop = async () => {
    stopped = true;
    await overlay.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  let group = 0;
  const emit = (ev, data) => !stopped && source.emit(ev, data);
  const chat = (u, content) => emit(WebcastEvent.CHAT, { user: P[u], content, emotes: [] });
  const like = (u, count) => emit(WebcastEvent.LIKE, { user: P[u], count, total: 0 });
  // A room that drifts between ~5 and ~80 viewers, so the small/medium/big greeting plans all show.
  let viewers = 8;
  const join = (u) => emit(WebcastEvent.MEMBER, { user: P[u], memberCount: viewers });
  const roomTimer = setInterval(() => {
    viewers = Math.max(3, Math.min(90, Math.round(viewers + rand(-6, 9))));
    emit(WebcastEvent.ROOM_USER, { viewerCount: viewers });
  }, 5000);
  roomTimer.unref();
  const follow = (u) => emit(WebcastEvent.FOLLOW, { user: P[u] });
  async function gift(u, g, n = 1) {
    const groupId = String(++group);
    if (g.type !== 1) {
      for (let i = 0; i < n; i++) emit(WebcastEvent.GIFT, { user: P[u], giftId: g.id, repeatCount: 1, repeatEnd: 0, groupId, gift: g });
      return;
    }
    for (let i = 1; i <= n; i++) {
      emit(WebcastEvent.GIFT, { user: P[u], giftId: g.id, repeatCount: i, repeatEnd: 0, groupId, gift: g });
      await wait(rand(180, 420));
    }
    await wait(700);
    emit(WebcastEvent.GIFT, { user: P[u], giftId: g.id, repeatCount: n, repeatEnd: 1, groupId, gift: g });
  }

  const regulars = handles.filter((h) => h !== LEGEND && h !== HERO);
  // One-off showpieces, played in order on a timer so every big layer gets seen.
  const showpieces = [
    async () => { // a returning Hero walks in and drops a medium gift
      join(HERO);
      await wait(3500);
      await gift(HERO, gifts.doughnut);
    },
    async () => { // someone new climbs onto the throne
      await gift('sniper_szn', gifts.handHearts);
      await wait(2500);
      chat('sniper_szn', 'the throne is mine 👑');
    },
    async () => { // the Legend arrives, gets a red carpet, then breaks Colin
      join(LEGEND);
      await wait(5000);
      chat(LEGEND, 'did you miss me colin');
      await wait(2500);
      await gift(LEGEND, gifts.galaxy);
    },
    async () => { // a rival steals the throne back
      await gift('k1ngkev', gifts.corgi);
      await gift('k1ngkev', gifts.galaxy);
      await wait(2000);
      chat('k1ngkev', 'bow down');
    },
    async () => { // a first-time gifter becomes a Fan
      const u = pick(regulars);
      await gift(u, gifts.rose, 3);
    },
  ];
  let showIdx = 0;
  let nextShowAt = Date.now() + 25_000 / speed;
  let nextQuietAt = prof.quietEvery ? Date.now() + prof.quietEvery / speed : Infinity;

  // Everyone in the room at the start.
  for (const u of regulars.slice(0, 8)) {
    join(u);
    await wait(250);
  }

  while (!stopped) {
    const now = Date.now();
    if (now >= nextQuietAt) {
      // A dead patch: the hook banner for new viewers should come up after ~20s.
      await wait(rand(24_000, 30_000));
      nextQuietAt = Date.now() + prof.quietEvery / speed;
      continue;
    }
    if (now >= nextShowAt) {
      await showpieces[showIdx % showpieces.length]();
      showIdx++;
      nextShowAt = Date.now() + rand(40_000, 60_000) / speed;
      continue;
    }
    const u = pick(regulars);
    switch (weighted(prof.w)) {
      case 'chat': chat(u, pick(chatLines)); break;
      case 'digit': chat(u, pick(digitLines)); break;
      case 'like': like(u, Math.ceil(rand(1, 15))); break;
      case 'small': await gift(u, pick([gifts.rose, gifts.tiktok, gifts.fingerHeart]), Math.ceil(rand(1, 6))); break;
      case 'medium': await gift(u, pick([gifts.perfume, gifts.doughnut, gifts.fingerHeart]), Math.ceil(rand(1, 4))); break;
      case 'big': await gift(u, pick([gifts.handHearts, gifts.corgi, gifts.perfume]), 1 + Math.floor(rand(0, 3))); break;
      case 'join': join(pick(handles.filter((h) => h !== LEGEND))); break;
      case 'follow': follow(u); break;
      case 'heart': await gift(u, gifts.heartMe); break;
    }
    await wait(rand(...prof.gap));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) run();
