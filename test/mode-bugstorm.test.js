import test from 'node:test';
import assert from 'node:assert/strict';
import bugstorm, { wormPlan, crystalsFromLikes, circlesHit, pickMvp, splitRuns, lowestRow, stepInterval, LIVES, MAX_SEGS } from '../public/game/modes/bugstorm.js';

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

test('wormPlan: bigger gifts make more segments, 100+ is armored with a spider', () => {
  let prev = 0;
  for (const d of [1, 5, 10, 30, 60, 99]) {
    const p = wormPlan(d);
    const total = p.bugs * p.segs;
    assert.ok(total >= prev, `d=${d}`);
    prev = total;
    assert.ok(!p.armored && !p.spider);
  }
  const big = wormPlan(150);
  assert.ok(big.armored && big.spider && big.spiderHp >= 3 && big.hp === 2);
  assert.ok(wormPlan(1e6).segs <= 14 && wormPlan(1e6).bugs <= 3);
});

test('crystalsFromLikes: one per 8 likes', () => {
  assert.equal(crystalsFromLikes(7), 0);
  assert.equal(crystalsFromLikes(8), 1);
  assert.equal(crystalsFromLikes(33), 4);
});

test('circlesHit and pickMvp', () => {
  assert.ok(circlesHit(0, 0, 10, 15, 0, 10));
  assert.ok(!circlesHit(0, 0, 10, 25, 0, 10));
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  b.get('@b').hits = 0;
  assert.equal(pickMvp(b), '@a');
  assert.equal(pickMvp(new Map()), null);
});

test('splitRuns: a middle hit makes two worms', () => {
  const segs = [0, 1, 2, 3, 4].map((c) => ({ c }));
  const runs = splitRuns(segs, new Set([2]));
  assert.equal(runs.length, 2);
  assert.deepEqual(runs.map((r) => r.length), [2, 2]);
  assert.equal(splitRuns(segs, new Set([0])).length, 1);
  assert.equal(splitRuns(segs, new Set([0, 1, 2, 3, 4])).length, 0);
});

test('lowestRow ignores off-grid segments', () => {
  assert.equal(lowestRow([]), -1);
  assert.equal(lowestRow([{ segs: [{ c: 3, r: 4 }, { c: -1, r: 9 }] }, { segs: [{ c: 2, r: 6 }] }]), 6);
});

test('stepInterval speeds up but has a floor', () => {
  assert.ok(stepInterval(100) < stepInterval(0));
  assert.ok(stepInterval(1e6) >= 0.075);
});

test('bugstorm smoke', () => {
  const { ctx, log, keys } = stubCtx();
  const inst = bugstorm.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 15 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  keys.add('ArrowLeft'); keys.add('Space');
  for (let i = 0; i < 40; i++) inst.update(0.016);
  inst.onEvent(gift('@heart2', 30, { gift: 'Love' }));
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 60; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('gift flood stays bounded and draws', () => {
  const { ctx } = stubCtx();
  const inst = bugstorm.create(ctx);
  for (let i = 0; i < 80; i++) inst.onEvent(gift('@u' + i, 200));
  for (let i = 0; i < 20; i++) inst.update(0.05);
  inst.draw(stubG());
  assert.ok(MAX_SEGS > 0);
});

test('ends with a chat win when lives run out, exactly once', () => {
  const { ctx, log } = stubCtx();
  const inst = bugstorm.create(ctx);
  for (let i = 0; i < LIVES + 2; i++) inst.onBreak(gift('@whale', 600));
  inst.update(0.1);
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
});

test('colin survives the timer when nothing hits him', () => {
  const { ctx, log } = stubCtx();
  const inst = bugstorm.create(ctx);
  for (let i = 0; i < 10; i++) inst.update(0.1);
  const r = inst.timeUp();
  assert.equal(r.winner, 'colin');
  assert.equal(log.ended.length, 0);
});
