import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGifterBook, tierFor } from '../src/gifters.js';
import { createSession } from '../src/session.js';
import { modeStats, startOverlayServer } from '../src/server.js';
import {
  PLAY_MODES, PUNISHMENTS, leastRecent, momentTier, roundPoints, skipsAvailable, parseVote, punishmentOptions, speakableChat, speakableName,
  tallyVotes, voteOptions, winningOption, SWITCHES, SOUND_AND_FX, LINES, fillLine, pickLine, greetPlan,
} from '../public/game/rules.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'se-test-'));

// ---------- rules ----------
test('votes: digits at the start count, the king counts 3x, ties go to the earlier option', () => {
  assert.equal(parseVote('2', 3), 1);
  assert.equal(parseVote(' 3!! pls', 3), 2);
  assert.equal(parseVote('12', 3), null);
  assert.equal(parseVote('4', 3), null);
  assert.equal(parseVote('i vote 1', 3), null);
  const votes = new Map([['@a', 0], ['@b', 0], ['@king', 1]]);
  assert.deepEqual(tallyVotes(votes, 3, '@king'), [2, 3, 0]);
  assert.equal(winningOption([2, 3, 0]), 1);
  assert.equal(winningOption([2, 2, 0]), 0);
  assert.equal(winningOption([0, 0, 0], 2), 2);
});

test('rotation: the vote never offers the game just played; least recent comes next', () => {
  assert.deepEqual(voteOptions('maze'), PLAY_MODES.filter((m) => m !== 'maze').slice(0, 3));
  // least recently played come first, so every game gets offered
  assert.deepEqual(voteOptions('maze', ['bugstorm', 'rocks', 'maze']), ['girder', 'boss', 'highway']);
  assert.ok(!voteOptions('boss').includes('boss'));
  assert.equal(leastRecent([]), PLAY_MODES[0]);
  assert.equal(leastRecent(['maze', 'boss', 'rocks'], ['maze', 'boss', 'rocks', 'girder']), 'girder');
  assert.equal(leastRecent(['maze', 'boss', 'rocks', 'girder', 'maze'], ['maze', 'boss', 'rocks', 'girder']), 'boss');
  assert.equal(leastRecent([PLAY_MODES[0]]), PLAY_MODES[1]);
  assert.notDeepEqual(punishmentOptions(0), punishmentOptions(1));
  assert.equal(new Set(punishmentOptions(5)).size, 3);
});

test('Jarvis lines: varied, filled in, never the same line twice in a row', () => {
  for (const pool of ['vipEnter', 'love', 'hi', 'big', 'break', 'hype', 'tierUp']) assert.ok(LINES[pool].length >= 4, pool);
  const last = new Map();
  let prev = null;
  for (let i = 0; i < 200; i++) {
    const l = pickLine('vipEnter', last);
    assert.notEqual(l, prev);
    prev = l;
  }
  assert.equal(fillLine('{name} sent a {gift}!', { name: 'Amy', gift: 'Rose' }), 'Amy sent a Rose!');
  // "broke Colin" is Colin's own line for truly insane nights, never Jarvis's
  assert.ok(!JSON.stringify(LINES).match(/\bbr(o|ea)ke\b/i));
});

test('greetings get quieter as the room fills up', () => {
  const small = greetPlan(5), mid = greetPlan(40), big = greetPlan(300);
  assert.deepEqual(greetPlan(null), small);
  assert.ok(small.hiGapMs < mid.hiGapMs && mid.hiGapMs < big.hiGapMs);
  assert.ok(small.loveChance > mid.loveChance && mid.loveChance > big.loveChance);
  assert.equal(big.hiGapMs, Infinity, 'a full room gets no "hi" for every joiner');
});

test('gift moments and tiers have the agreed thresholds', () => {
  assert.deepEqual([1, 9, 10, 99, 100, 499, 500].map(momentTier), ['small', 'small', 'medium', 'medium', 'big', 'big', 'break']);
  assert.deepEqual([1499, 1500, 3500, 7000].map(momentTier), ['break', 'hype20', 'hype50', 'hype100']);
  assert.ok(!PUNISHMENTS.some((p) => /profile picture/i.test(p)));
  assert.equal(roundPoints('colin'), 25);
  assert.equal(roundPoints('chat'), 10);
  assert.equal(skipsAvailable({ points: 99, used: 0 }), 0);
  assert.equal(skipsAvailable({ points: 210, used: 1 }), 1);
  assert.deepEqual([0, 1, 99, 100, 999, 1000, 9999, 10000].map(tierFor), [null, 'Fan', 'Fan', 'Supporter', 'Supporter', 'Hero', 'Hero', 'Legend']);
});

test('speech skips links, emoji and walls of text, and reads handles cleanly', () => {
  assert.equal(speakableName('@kady_1111_'), 'kady');
  assert.equal(speakableName('@leon.walker207'), 'leon walker');
  assert.equal(speakableName('@'), 'someone');
  assert.equal(speakableChat('go to www.spam.com'), null);
  assert.equal(speakableChat('🔥🔥🔥'), null);
  assert.equal(speakableChat('[emote]'), null);
  assert.equal(speakableChat('x'.repeat(121)), null);
  assert.equal(speakableChat('  hi colin  '), 'hi colin');
});

// ---------- gifter memory ----------
test('gifter memory survives a restart and reports tier changes', () => {
  const file = path.join(tmp(), 'gifters.json');
  const a = createGifterBook({ file });
  assert.deepEqual(a.add('1', '@amy', 99), { lifetime: 99, tier: 'Fan', prevTier: null });
  assert.deepEqual(a.add('1', '@amy', 1), { lifetime: 100, tier: 'Supporter', prevTier: 'Fan' });
  a.flush();
  const b = createGifterBook({ file });
  assert.equal(b.lookup('1').lifetime, 100);
  assert.equal(b.lookup('1').tier, 'Supporter');
  assert.equal(b.lookup('nobody'), null);
});

test('an unreadable gifter file is kept aside, not deleted', () => {
  const dir = tmp();
  const file = path.join(dir, 'gifters.json');
  fs.writeFileSync(file, '{broken');
  const orig = console.error;
  console.error = () => {};
  const book = createGifterBook({ file });
  console.error = orig;
  assert.equal(book.lookup('1'), null);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('gifters.json.broken-')));
});

// ---------- throne ----------
test('throne: first gifter is crowned, you must beat the king to take it', () => {
  const s = createSession();
  assert.equal(s.addGift('@amy', 50).crowned, true);
  const tie = s.addGift('@bob', 50);
  assert.equal(tie.dethroned, null);
  assert.equal(tie.throne.user, '@amy');
  const steal = s.addGift('@bob', 1);
  assert.deepEqual(steal.dethroned, { from: '@amy', to: '@bob' });
  assert.equal(s.throne().diamonds, 51);
  assert.deepEqual(s.top(2).map((t) => t.user), ['@bob', '@amy']);
});

test('VIP entrance is announced at most once per 10 minutes', () => {
  const s = createSession();
  assert.equal(s.shouldAnnounceEntrance('1', 0), true);
  assert.equal(s.shouldAnnounceEntrance('1', 9 * 60_000), false);
  assert.equal(s.shouldAnnounceEntrance('1', 11 * 60_000), true);
});

test('modeStats ranks modes by diamonds per minute', () => {
  const stats = modeStats([
    { mode: 'maze', ms: 120_000, diamonds: 100, chats: 20, likes: 0, winner: 'colin' },
    { mode: 'boss', ms: 60_000, diamonds: 300, chats: 5, likes: 0, winner: 'chat' },
  ]);
  assert.deepEqual(stats.map((s) => [s.mode, s.diamondsPerMin]), [['boss', 300], ['maze', 50]]);
  assert.equal(stats[1].colinWins, 1);
});

// ---------- server ----------
// A stand-in for the Jarvis voice: "renders" by writing a tiny file, never loads Kokoro.
function fakeTts(dir) {
  const said = [];
  return {
    said,
    render: async (text) => {
      said.push(text);
      const f = path.join(dir, `${said.length}.mp3`);
      fs.writeFileSync(f, 'ID3fake');
      return f;
    },
    warm: async () => {},
    close: () => {},
  };
}

test('server: control, round and stats endpoints', async () => {
  const dataDir = tmp();
  const tts = fakeTts(dataDir);
  const srv = startOverlayServer({ port: 4399, dataDir, tts });
  await srv.ready;
  const base = 'http://127.0.0.1:4399';
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await post('/api/control', { action: 'mode', value: 'nope' })).status, 400);
    assert.equal((await post('/api/control', { action: 'battle', value: 'yes' })).status, 400);
    const ctl = await (await post('/api/control', { action: 'pause', value: true })).json();
    assert.equal(ctl.paused, true);
    assert.equal((await (await fetch(`${base}/api/state`)).json()).control.paused, true);
    assert.equal((await (await post('/api/control', { action: 'camSmall', value: true })).json()).camSmall, true);
    assert.equal((await (await post('/api/control', { action: 'sfx', value: false })).json()).sfx, false);
    assert.equal((await post('/api/control', { action: 'sound', value: 'airhorn' })).status, 200);
    assert.equal((await post('/api/control', { action: 'sound', value: 'not-a-sound' })).status, 400);
    // every switch on the control page, plus Everything off / on
    assert.equal((await post('/api/control', { action: 'readChat', value: 'yes' })).status, 400);
    assert.equal((await post('/api/control', { action: 'nope', value: true })).status, 400);
    assert.equal((await post('/api/control', { action: 'toString', value: true })).status, 400);
    assert.equal((await (await post('/api/control', { action: 'readChat', value: true })).json()).readChat, true);
    const off = await (await post('/api/control', { action: 'all', value: false })).json();
    for (const k of SOUND_AND_FX) assert.equal(off[k], false, k);
    assert.equal(off.readChat, true, 'Everything off leaves chat read-aloud alone');
    assert.equal(off.paused, true, 'and leaves pause alone');
    const on = await (await post('/api/control', { action: 'all', value: true })).json();
    for (const k of SOUND_AND_FX) assert.equal(on[k], true, k);
    assert.deepEqual(Object.keys(on).sort(), Object.keys(SWITCHES).sort());
    assert.equal((await post('/api/control', { action: 'mode', value: 'highway' })).status, 200);
    // the viewer count reaches the state the overlay restores from
    srv.broadcast({ type: 'viewers', count: 42 });
    assert.equal((await (await fetch(`${base}/api/state`)).json()).viewers, 42);
    srv.broadcast({ type: 'join', user: '@x', userId: '9', viewers: 57 });
    assert.equal((await (await fetch(`${base}/api/state`)).json()).viewers, 57);

    const mp3 = await fetch(`${base}/api/tts?text=${encodeURIComponent('  Chat.   Destroy him. ')}`);
    assert.equal(mp3.status, 200);
    assert.match(mp3.headers.get('content-type'), /audio\/mpeg/);
    assert.deepEqual(tts.said, ['Chat. Destroy him.']);
    assert.equal((await fetch(`${base}/api/tts?text=%20%20`)).status, 400);

    const round = { roundId: 'r1', mode: 'rocks', ms: 60_000, diamonds: 42, gifters: 3, chats: 10, likes: 50, winner: 'chat' };
    assert.equal((await post('/api/round', round)).status, 200);
    assert.equal((await (await post('/api/round', round)).json()).duplicate, true);
    assert.equal((await post('/api/round', { ...round, roundId: 'r2', mode: 'nope' })).status, 400);
    assert.equal((await post('/api/round', { ...round, roundId: 'r3', diamonds: -1 })).status, 400);
    const lines = fs.readFileSync(path.join(dataDir, 'rounds.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    const stats = await (await fetch(`${base}/api/stats`)).json();
    assert.deepEqual(stats.map((s) => [s.mode, s.diamonds]), [['rocks', 42]]);
  } finally {
    await srv.close();
  }
});

test('server: gifts get lifetime tier, tier-ups and throne changes', async () => {
  const dataDir = tmp();
  const srv = startOverlayServer({ port: 4398, dataDir, tts: fakeTts(dataDir) });
  await srv.ready;
  try {
    const sent = [];
    const { WebSocket } = await import('ws');
    const ws = new WebSocket('ws://127.0.0.1:4398/ws');
    await new Promise((r) => ws.once('open', r));
    ws.on('message', (m) => sent.push(JSON.parse(m)));
    srv.broadcast({ type: 'gift', user: '@amy', userId: '1', gift: 'Rose', delta: 99, value: 99, total: 99 });
    srv.broadcast({ type: 'gift', user: '@bob', userId: '2', gift: 'Galaxy', delta: 1000, value: 1000, total: 1099 });
    srv.broadcast({ type: 'join', user: '@bob', userId: '2' });
    srv.broadcast({ type: 'join', user: '@bob', userId: '2' });
    await new Promise((r) => setTimeout(r, 100));
    ws.close();
    const gifts = sent.filter((e) => e.type === 'gift');
    assert.equal(gifts[0].tier, 'Fan');
    assert.equal(gifts[0].crowned, true);
    assert.equal(gifts[1].tierUp, 'Hero');
    assert.deepEqual(gifts[1].dethroned, { from: '@amy', to: '@bob' });
    assert.deepEqual(sent.filter((e) => e.type === 'join').map((e) => e.vip), [true, false]);
  } finally {
    await srv.close();
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'gifters.json'), 'utf8')).users['2'].lifetime, 1000);
});

test('colinForm: recent wins set the difficulty level', async () => {
  const { colinForm } = await import('../src/server.js');
  const R = (w) => ({ winner: w });
  assert.deepEqual(colinForm([]), { wins: 0, played: 0, level: 0 });
  assert.equal(colinForm([R('colin'), R('colin')]).level, 0); // under 3 decided rounds
  assert.equal(colinForm([R('colin'), R('colin'), R('colin'), R(null)]).level, 5);
  assert.equal(colinForm([R('chat'), R('chat'), R('chat')]).level, 0);
  const ten = [...Array(12).fill(R('chat')), ...Array(8).fill(R('colin')), R('chat'), R('chat')];
  assert.deepEqual(colinForm(ten), { wins: 8, played: 10, level: 4 }); // only the last 10 count
});

test('cam box matches the LIVE Studio camera; the lane never runs under it', async () => {
  const { CAM_SIZES, laneFor } = await import('../public/game/layers.js');
  assert.deepEqual(CAM_SIZES.big, { x: 774, y: 1363, w: 306, h: 557 });
  assert.deepEqual(CAM_SIZES.small, { x: 841, y: 1483, w: 239, h: 437 });
  for (const cam of Object.values(CAM_SIZES)) {
    const lane = laneFor(cam);
    const overlaps = lane.x + lane.w > cam.x && lane.y + lane.h > cam.y;
    assert.ok(!overlaps);
  }
  assert.equal(laneFor(CAM_SIZES.small).w, 1020); // small cam: full-width lane
});
