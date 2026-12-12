import test from 'node:test';
import assert from 'node:assert/strict';
import rocks, { rockPlan, rockRadius, splitLevel, pebblesFromLikes, circlesHit, wrap, edgeSpawn, pickMvp, LIVES, MAX_ROCKS, SPAWN_MIN_DIST } from '../public/game/modes/rocks.js';
import { ARENA } from '../public/game/rules.js';

function stubG() {
  const p = new Proxy(function () {}, {
    get: (_, k) => (k === 'measureText' ? () => ({ width: 100 }) : k === 'globalAlpha' ? 1 : p),
    set: () => true,
    apply: () => p,
  });
  return p;
}

function stubCtx() {
  const log = { ended: [], said: [], pops: [] };
  const keys = new Set();
  const ctx = {
    keys,
    pressed: () => false,
    fx: { burst() {}, popText: (...a) => log.pops.push(a), shake() {}, flash() {} },
    say: (t) => log.said.push(t),
    king: () => null,
    end: (r) => log.ended.push(r),
  };
  return { ctx, log, keys };
}

const gift = (user, delta, extra = {}) => ({ type: 'gift', user, gift: 'Rose', diamonds: 1, count: delta, delta, value: delta, comboId: 'c', final: true, tier: 'Fan', ...extra });
const validResult = (r) => {
  assert.ok(['colin', 'chat'].includes(r.winner));
  assert.equal(typeof r.title, 'string');
  assert.equal(typeof r.sub, 'string');
  assert.ok(r.mvp === null || typeof r.mvp === 'string');
};

test('rockPlan scales with diamonds', () => {
  const a = rockPlan(1), b = rockPlan(30), c = rockPlan(150);
  assert.equal(a.count, 1);
  assert.ok(!a.saucer && c.saucer);
  assert.ok(b.count > a.count && b.scale > a.scale);
  assert.ok(c.count > b.count);
  assert.ok(rockPlan(100000).count <= 6);
  assert.ok(rockPlan(100000).saucerHp <= 10);
});

test('rock sizes and splitting', () => {
  assert.ok(rockRadius(3) > rockRadius(2) && rockRadius(2) > rockRadius(1));
  assert.ok(rockRadius(3, 1.4) > rockRadius(3));
  assert.equal(splitLevel(3), 2);
  assert.equal(splitLevel(2), 1);
  assert.equal(splitLevel(1), 0);
});

test('pebblesFromLikes, circlesHit, wrap, pickMvp', () => {
  assert.equal(pebblesFromLikes(7), 0);
  assert.equal(pebblesFromLikes(33), 4);
  assert.ok(circlesHit(0, 0, 10, 15, 0, 10));
  assert.ok(!circlesHit(0, 0, 10, 25, 0, 10));
  assert.equal(wrap(-10, 0, 100), 90);
  assert.equal(wrap(110, 0, 100), 10);
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  assert.equal(pickMvp(new Map()), null);
});

test('edgeSpawn stays on the edge and away from Colin', () => {
  const cx = ARENA.x + ARENA.w / 2, cy = ARENA.y + ARENA.h / 2;
  for (let i = 0; i < 200; i++) {
    const p = edgeSpawn(cx, cy);
    assert.ok(Math.hypot(p.x - cx, p.y - cy) >= SPAWN_MIN_DIST);
    assert.ok(p.x >= ARENA.x && p.x <= ARENA.x + ARENA.w && p.y >= ARENA.y && p.y <= ARENA.y + ARENA.h);
  }
});

test('rocks smoke', () => {
  const { ctx, log, keys } = stubCtx();
  const inst = rocks.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 15 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  keys.add('ArrowLeft'); keys.add('ArrowUp'); keys.add('Space');
  for (let i = 0; i < 60; i++) inst.update(0.016);
  keys.delete('ArrowLeft'); keys.add('ArrowDown');
  for (let i = 0; i < 20; i++) inst.update(0.016);
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 30; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('rocks: a gift flood never lags (rock cap) and the game survives it', () => {
  const { ctx } = stubCtx();
  const inst = rocks.create(ctx);
  for (let i = 0; i < 80; i++) inst.onEvent(gift(`@u${i}`, 500));
  for (let i = 0; i < 10; i++) inst.update(0.016);
  inst.draw(stubG());
  assert.ok(MAX_ROCKS === 60);
});

test('rocks: chat wins when lives run out, and ends only once', () => {
  const { ctx, log } = stubCtx();
  const inst = rocks.create(ctx);
  // a flood of big rocks vs. a ship that never moves; invulnerability lets each life go one at a time
  for (let i = 0; i < 12; i++) inst.onEvent(gift('@whale', 500));
  for (let i = 0; i < 20000 && !log.ended.length; i++) inst.update(0.016);
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
  for (let i = 0; i < 100; i++) inst.update(0.016);
  inst.onBreak(gift('@whale', 600));
  assert.equal(log.ended.length, 1);
  assert.ok(LIVES === 3);
});

test('rocks: Colin survives to the timer and wins', () => {
  const { ctx, log } = stubCtx();
  const inst = rocks.create(ctx);
  inst.onEvent({ type: 'like', user: '@l', count: 40 });
  inst.onEvent(gift('@top', 10));
  for (let i = 0; i < 20; i++) inst.update(0.016);
  const r = inst.timeUp();
  assert.equal(r.winner, 'colin');
  assert.equal(r.mvp, '@top');
  assert.equal(log.ended.length, 0);
});
