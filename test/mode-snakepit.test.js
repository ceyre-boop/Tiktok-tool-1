import test from 'node:test';
import assert from 'node:assert/strict';
import snakepit, { wallPlan, blocksFromLikes, tickSeconds, canTurn, stepWrap, placeWall, pickMvp, cellDist, GW, GH, LIVES, SAFE_DIST } from '../public/game/modes/snakepit.js';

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
  const fresh = new Set();
  const ctx = {
    keys,
    pressed: (c) => fresh.delete(c),
    fx: { burst() {}, popText: (...a) => log.pops.push(a), shake() {}, flash() {} },
    say: (t) => log.said.push(t),
    king: () => null,
    end: (r) => log.ended.push(r),
  };
  return { ctx, log, keys, fresh };
}
const gift = (user, delta, extra = {}) => ({ type: 'gift', user, gift: 'Rose', diamonds: 1, count: delta, delta, value: delta, comboId: 'c', final: true, tier: 'Fan', ...extra });
const validResult = (r) => {
  assert.ok(['colin', 'chat'].includes(r.winner));
  assert.equal(typeof r.title, 'string');
  assert.equal(typeof r.sub, 'string');
  assert.ok(r.mvp === null || typeof r.mvp === 'string');
};

test('wallPlan scales; 100+ adds a rival', () => {
  const a = wallPlan(1), b = wallPlan(30), c = wallPlan(150);
  assert.equal(a.walls, 1);
  assert.equal(a.rival, 0);
  assert.ok(b.walls >= a.walls && b.len > a.len && b.rival === 0);
  assert.ok(c.rival > 0 && c.walls > b.walls && c.len > b.len);
  assert.ok(wallPlan(1e6).walls <= 5 && wallPlan(1e6).len <= 9);
});

test('blocksFromLikes, tickSeconds, canTurn, stepWrap', () => {
  assert.equal(blocksFromLikes(3), 0);
  assert.equal(blocksFromLikes(9), 2);
  assert.ok(tickSeconds(100) < tickSeconds(0));
  assert.ok(tickSeconds(1e6, 100) >= 0.1);
  assert.ok(!canTurn({ x: 1, y: 0 }, { x: -1, y: 0 }));
  assert.ok(canTurn({ x: 1, y: 0 }, { x: 0, y: 1 }));
  assert.deepEqual(stepWrap(0, 0, { x: -1, y: 0 }), { x: GW - 1, y: 0 });
  assert.deepEqual(stepWrap(3, GH - 1, { x: 0, y: 1 }), { x: 3, y: 0 });
});

test('placeWall keeps clear of the head and honors free()', () => {
  const head = { x: 10, y: 10 };
  for (let i = 0; i < 100; i++) {
    const cells = placeWall({ len: 6, head, free: () => true });
    assert.ok(cells && cells.length === 6);
    for (const c of cells) assert.ok(cellDist(c.x, c.y, head.x, head.y) > SAFE_DIST);
  }
  assert.equal(placeWall({ len: 3, head, free: () => false }), null);
});

test('pickMvp', () => {
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  assert.equal(pickMvp(new Map()), null);
});

test('snakepit smoke', () => {
  const { ctx, log, keys, fresh } = stubCtx();
  const inst = snakepit.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 15 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  keys.add('ArrowDown');
  fresh.add('Space');
  for (let i = 0; i < 60; i++) inst.update(0.016);
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 30; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('gift flood stays bounded and does not throw', () => {
  const { ctx, log } = stubCtx();
  const inst = snakepit.create(ctx);
  for (let i = 0; i < 400; i++) inst.onEvent(gift('@f' + i, i % 3 ? 5 : 300));
  for (let i = 0; i < 200; i++) inst.update(0.016);
  inst.draw(stubG());
  assert.ok(log.ended.length <= 1);
});

test('chat wins when lives run out, ending exactly once', () => {
  const { ctx, log } = stubCtx();
  const inst = snakepit.create(ctx);
  for (let i = 0; i < LIVES + 2; i++) inst.onBreak(gift('@whale', 600));
  inst.update(0.1);
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
});

test('timeUp is a colin win', () => {
  const { ctx } = stubCtx();
  const inst = snakepit.create(ctx);
  inst.onEvent(gift('@top', 20));
  const r = inst.timeUp();
  assert.equal(r.winner, 'colin');
  assert.equal(r.mvp, '@top');
});
