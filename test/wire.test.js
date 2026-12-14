import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { WebcastEvent } from 'tiktok-live-connector';
import { wire } from '../src/listen.js';

const rose = { id: '5655', name: 'Rose', diamondCount: 1, type: 1 };
const doughnut = { id: '5879', name: 'Doughnut', diamondCount: 30, type: 2 };
const amy = { id: '1', displayId: 'amy' };
const bob = { id: '2', displayId: 'bob' };
const gift = (user, g, repeatCount, repeatEnd = 0) => ({ user, giftId: g.id, gift: g, repeatCount, repeatEnd });

function setup() {
  const src = new EventEmitter();
  const out = [];
  const origLog = console.log;
  console.log = () => {};
  wire(src, (e) => out.push(e));
  return { src, out, done: () => (console.log = origLog) };
}

test('a combo counts each rose once and keeps one comboId', () => {
  const { src, out, done } = setup();
  for (let i = 1; i <= 3; i++) src.emit(WebcastEvent.GIFT, gift(amy, rose, i));
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 3, 1)); // end marker repeats the final count
  done();
  assert.deepEqual(out.map((e) => e.total), [1, 2, 3, 3]);
  assert.equal(new Set(out.map((e) => e.comboId)).size, 1);
  assert.deepEqual(out.map((e) => e.final), [false, false, false, true]);
  assert.equal(out.at(-1).value, 3);
});

test('a new combo after the end gets a new comboId', () => {
  const { src, out, done } = setup();
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 1));
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 1, 1));
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 1));
  done();
  assert.notEqual(out[0].comboId, out[2].comboId);
  assert.equal(out.at(-1).total, 2);
});

test('a missed end marker does not lose diamonds', () => {
  const { src, out, done } = setup();
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 5)); // combo of 5, end never arrives
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 2)); // new combo restarts at a lower count
  done();
  assert.equal(out.at(-1).total, 7);
  assert.notEqual(out[0].comboId, out[1].comboId);
});

test('combos from different people run side by side', () => {
  const { src, out, done } = setup();
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 1));
  src.emit(WebcastEvent.GIFT, gift(bob, rose, 1));
  src.emit(WebcastEvent.GIFT, gift(amy, rose, 2));
  done();
  assert.equal(out[0].comboId, out[2].comboId);
  assert.notEqual(out[0].comboId, out[1].comboId);
  assert.equal(out.at(-1).total, 3);
});

test('non-combo gifts each count and are final', () => {
  const { src, out, done } = setup();
  src.emit(WebcastEvent.GIFT, gift(amy, doughnut, 1));
  src.emit(WebcastEvent.GIFT, gift(amy, doughnut, 1));
  done();
  assert.equal(out.at(-1).total, 60);
  assert.ok(out.every((e) => e.final));
  assert.notEqual(out[0].comboId, out[1].comboId);
});

test('each gift event carries only the diamonds it adds (delta)', () => {
  const { src, out, done } = setup();
  src.emit(WebcastEvent.GIFT, gift(amy, doughnut, 1));
  src.emit(WebcastEvent.GIFT, gift(amy, doughnut, 1));
  done();
  assert.deepEqual(out.map((e) => e.delta), [30, 30]);
  assert.equal(out.reduce((a, e) => a + e.delta, 0), 60);
});

test('chat, like, follow and join are normalized', () => {
  const { src, out, done } = setup();
  src.emit(WebcastEvent.CHAT, { user: amy, content: ' hi ' });
  src.emit(WebcastEvent.CHAT, { user: amy, content: '', emotes: [{}] });
  src.emit(WebcastEvent.LIKE, { user: bob, count: 15, total: '100' });
  src.emit(WebcastEvent.FOLLOW, { user: bob });
  src.emit(WebcastEvent.MEMBER, { user: { nickname: 'No Handle' }, memberCount: 9 });
  src.emit(WebcastEvent.CHAT, { user: { ...amy, nickname: ' Amy Rose ' }, content: 'yo' });
  done();
  assert.deepEqual(out, [
    { type: 'chat', user: '@amy', nick: null, userId: '1', text: 'hi' },
    { type: 'chat', user: '@amy', nick: null, userId: '1', text: '[emote]' },
    { type: 'like', user: '@bob', nick: null, count: 15, total: 100 },
    { type: 'follow', user: '@bob', nick: null, userId: '2' },
    { type: 'join', user: 'No Handle', nick: 'No Handle', userId: null, viewers: 9 },
    { type: 'chat', user: '@amy', nick: 'Amy Rose', userId: '1', text: 'yo' },
  ]);
});

test('a gift with a broken diamond value counts as 0 and the total stays a number', () => {
  const { src, out, done } = setup();
  src.emit(WebcastEvent.GIFT, gift(amy, { id: '9', name: 'Odd', diamondCount: 'abc', type: 2 }, 1));
  src.emit(WebcastEvent.GIFT, gift(bob, doughnut, 1));
  done();
  assert.deepEqual(out.map((e) => e.total), [0, 30]);
});

test('an event with no data is skipped instead of crashing', () => {
  const { src, out, done } = setup();
  const origErr = console.error;
  console.error = () => {};
  assert.doesNotThrow(() => {
    src.emit(WebcastEvent.GIFT, null);
    src.emit(WebcastEvent.CHAT, undefined);
  });
  src.emit(WebcastEvent.GIFT, gift(bob, doughnut, 1));
  console.error = origErr;
  done();
  assert.equal(out.at(-1).total, 30);
});
