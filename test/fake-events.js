// Replays a scripted TikTok LIVE so the overlay can be built without being live.
// Events are shaped like real tiktok-live-connector 2.5.0 data and go through the same
// wire() as a live stream, so the page sees exactly what it would see live.
//
// Usage: npm run fake            (loops forever, overlay at http://localhost:4370)
//        FAKE_SPEED=2 npm run fake   (twice as fast)
//        FAKE_LOOPS=1 npm run fake   (play the script once, then exit)

import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';
import { WebcastEvent } from 'tiktok-live-connector';
import { wire, log } from '../src/listen.js';
import { startOverlayServer } from '../src/server.js';

const people = [
  ['1001', 'kady_1111_', 'Kady ♡'],
  ['1002', 'leon.walker207', 'Leon Walker'],
  ['1003', 'jessi_c14', 'Jessi'],
  ['1004', 'nightowl.gg', 'night owl'],
  ['1005', 'bigtipper_mike', 'Mike'],
  ['1006', 'sniper_szn', 'SNIPER'],
].map(([id, displayId, nickname]) => ({ id, displayId, nickname }));
const P = Object.fromEntries(people.map((p) => [p.displayId, p]));

// type 1 = streakable (combos); anything else arrives as single events.
const gifts = {
  rose: { id: '5655', name: 'Rose', diamondCount: 1, type: 1 },
  heartMe: { id: '7934', name: 'Heart Me', diamondCount: 1, type: 4 },
  fingerHeart: { id: '5487', name: 'Finger Heart', diamondCount: 5, type: 1 },
  doughnut: { id: '5879', name: 'Doughnut', diamondCount: 30, type: 2 },
  perfume: { id: '5658', name: 'Perfume', diamondCount: 20, type: 1 },
  handHearts: { id: '5660', name: 'Hand Hearts', diamondCount: 100, type: 2 },
  galaxy: { id: '11046', name: 'Galaxy', diamondCount: 1000, type: 2 },
};

const chatLines = [
  'yooo we live', 'LETS GOOO', 'who are we battling', 'tap tap tap 👆', 'the music slaps',
  'turn it up', '🔥🔥🔥', 'snipe incoming', 'hold the line!!', 'gg', 'first time here hi',
  'that galaxy tho 😳', 'chat is evil tonight', 'do the dance', 'W stream',
];

function makeScript() {
  const s = []; // [waitMs, event, data]
  const chat = (wait, u, content) => s.push([wait, WebcastEvent.CHAT, { user: P[u], content, emotes: [] }]);
  const likes = (wait, u, count) => s.push([wait, WebcastEvent.LIKE, { user: P[u], count, total: 0 }]);
  const single = (wait, u, g, repeatCount = 1) =>
    s.push([wait, WebcastEvent.GIFT, { user: P[u], giftId: g.id, repeatCount, repeatEnd: 0, groupId: '0', gift: g }]);
  const combo = (wait, u, g, n, step = 350) => {
    for (let i = 1; i <= n; i++)
      s.push([i === 1 ? wait : step, WebcastEvent.GIFT, { user: P[u], giftId: g.id, repeatCount: i, repeatEnd: 0, groupId: '0', gift: g }]);
    s.push([900, WebcastEvent.GIFT, { user: P[u], giftId: g.id, repeatCount: n, repeatEnd: 1, groupId: '0', gift: g }]);
  };
  const join = (wait, u) => s.push([wait, WebcastEvent.MEMBER, { user: P[u], memberCount: 20 }]);
  const follow = (wait, u) => s.push([wait, WebcastEvent.FOLLOW, { user: P[u] }]);

  join(300, 'kady_1111_');
  chat(600, 'kady_1111_', chatLines[0]);
  join(500, 'leon.walker207');
  chat(900, 'leon.walker207', chatLines[1]);
  single(800, 'jessi_c14', gifts.heartMe); // small
  likes(400, 'nightowl.gg', 15);
  chat(700, 'nightowl.gg', chatLines[3]);
  for (let i = 0; i < 8; i++) likes(250, people[i % 4].displayId, 15); // tap burst → tempo up
  combo(600, 'kady_1111_', gifts.rose, 12); // small combo that climbs into the 10–99 tier
  chat(500, 'jessi_c14', chatLines[2]);
  follow(600, 'sniper_szn');
  single(900, 'leon.walker207', gifts.doughnut); // 10–99 burst
  chat(800, 'sniper_szn', chatLines[7]);
  combo(700, 'jessi_c14', gifts.fingerHeart, 6); // 5 → 30: small, then medium
  chat(600, 'kady_1111_', chatLines[8]);
  single(1200, 'bigtipper_mike', gifts.handHearts); // 100+ takeover
  chat(3400, 'nightowl.gg', chatLines[11]);
  for (let i = 0; i < 4; i++) chat(700, people[(i + 2) % 6].displayId, chatLines[(i + 4) % chatLines.length]);
  // Taps stop here for a while so the tempo decays.
  combo(3000, 'sniper_szn', gifts.perfume, 7); // 20 → 140: medium, then climbs into takeover
  chat(2500, 'leon.walker207', chatLines[12]);
  single(1500, 'bigtipper_mike', gifts.galaxy); // big takeover
  chat(3500, 'kady_1111_', chatLines[13]);
  for (let i = 0; i < 12; i++) likes(200, people[i % 6].displayId, 15);
  chat(400, 'jessi_c14', chatLines[14]);
  likes(3000, 'kady_1111_', 5); // trickle, so tempo falls back
  return s;
}

export async function run({ speed = Number(process.env.FAKE_SPEED) || 1, loops = Number(process.env.FAKE_LOOPS) || Infinity } = {}) {
  const overlay = startOverlayServer();
  await overlay.ready;
  log('STATUS', `FAKE stream — overlay running at ${overlay.url}`);

  const source = new EventEmitter();
  wire(source, overlay.broadcast);
  const script = makeScript();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms / speed));

  const stop = async () => { await overlay.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  for (let loop = 0; loop < loops; loop++) {
    for (const [ms, event, data] of script) {
      await wait(ms);
      source.emit(event, data);
    }
    await wait(2000);
  }
  await overlay.close();
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) run();
