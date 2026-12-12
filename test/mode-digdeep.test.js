import test from 'node:test';
import assert from 'node:assert/strict';
import digdeep, {
  critterPlan, pebblesFromLikes, circlesHit, pickMvp, popPoints, beamTiles, distField, spriteRowsOk,
  LIVES, COLS, ROWS, POP_GOAL, MAX_CRITTERS, POCKETS, START,
} from '../public/game/modes/digdeep.js';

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

test('critterPlan scales with diamonds and adds a burrower at 100+', () => {
  const a = critterPlan(1), b = critterPlan(10), c = critterPlan(50), d = critterPlan(150);
  assert.equal(a.count, 1);
  assert.ok(b.count > a.count && b.need > a.need);
  assert.ok(c.count > b.count);
  assert.equal(a.burrower, 0);
  assert.ok(d.burrower >= 10);
  assert.ok(critterPlan(1e6).count <= 4 && critterPlan(1e6).burrower <= 20);
});

test('pebblesFromLikes, popPoints, circlesHit, pickMvp', () => {
  assert.equal(pebblesFromLikes(7), 0);
  assert.equal(pebblesFromLikes(33), 4);
  assert.equal(popPoints(4), 100);
  assert.ok(popPoints(8) > popPoints(4));
  assert.ok(circlesHit(0, 0, 10, 15, 0, 10));
  assert.ok(!circlesHit(0, 0, 10, 25, 0, 10));
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  assert.equal(pickMvp(new Map()), null);
});

test('beamTiles stops at dirt and caps at 3; distField follows tunnels only', () => {
  const open = new Set(['1,0', '2,0', '3,0', '4,0', '5,0']);
  const isOpen = (c, r) => open.has(`${c},${r}`);
  assert.equal(beamTiles(isOpen, 0, 0, 1, 0), 3);
  assert.equal(beamTiles(isOpen, 4, 0, 1, 0), 1);
  assert.equal(beamTiles(isOpen, 0, 0, 0, 1), 0);
  const d = distField((c, r) => (c >= 0 && c <= 5 && r === 0) || (c === 8 && r === 0), 0, 0);
  assert.equal(d[5], 5);
  assert.equal(d[8], -1);
});

test('sprites are rectangular and pockets fit the grid', () => {
  assert.ok(spriteRowsOk());
  for (const p of POCKETS) assert.ok(p.c + p.w <= COLS && p.r + p.h <= ROWS);
  assert.ok(START.c < COLS && START.r < ROWS);
});

test('digdeep smoke', () => {
  const { ctx, log, keys } = stubCtx();
  const inst = digdeep.create(ctx);
  assert.equal(inst.debug.state().critters, 2); // ambient at start
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 40 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  assert.equal(inst.debug.state().pickups, 1);
  keys.add('ArrowLeft'); keys.add('Space');
  for (let i = 0; i < 40; i++) inst.update(0.016);
  keys.delete('ArrowLeft'); keys.add('ArrowDown');
  for (let i = 0; i < 40; i++) inst.update(0.016);
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 60; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('critter cap holds under a gift flood', () => {
  const { ctx } = stubCtx();
  const inst = digdeep.create(ctx);
  for (let i = 0; i < 60; i++) inst.onEvent(gift('@f' + i, 150));
  assert.ok(inst.debug.state().critters <= MAX_CRITTERS);
  inst.onEvent({ type: 'like', user: '@l', count: 80 });
  for (let i = 0; i < 20; i++) inst.update(0.016);
  assert.ok(inst.debug.state().pebbles <= 8);
});

test('gift critters carry the gifter name and spawn away from Colin', () => {
  const { ctx } = stubCtx();
  const inst = digdeep.create(ctx);
  inst.onEvent(gift('@rose', 20));
  const mine = inst.debug.critters().filter((c) => c.user === '@rose');
  assert.equal(mine.length, 2);
  for (const c of mine) assert.ok(Math.abs(c.c - START.c) + Math.abs(c.r - START.r) >= 5);
});

test('holding the blaster on a critter pops it (4 pumps), releasing deflates', () => {
  const { ctx, keys } = stubCtx();
  const inst = digdeep.create(ctx);
  inst.debug.critters().length = 0;
  inst.debug.dig(9, 3);
  inst.debug.dig(9, 4);
  const k = inst.debug.spawn(9, 4, { user: '@pump', tier: 'Fan', need: 4 });
  k.stun = 0;
  // brief hold: it inflates but does not pop
  keys.add('Space');
  for (let i = 0; i < 25; i++) inst.update(0.016);
  keys.delete('Space');
  assert.ok(k.inf > 0.5 && k.inf < 4, `inf ${k.inf}`);
  assert.equal(inst.debug.state().pops, 0);
  const before = k.inf;
  for (let i = 0; i < 60; i++) { inst.update(0.016); k.stun = 5; }
  assert.ok(k.inf < before, 'deflates when released');
  k.stun = 0;
  keys.add('Space');
  for (let i = 0; i < 160; i++) inst.update(0.016);
  assert.equal(inst.debug.state().pops, 1);
});

test('a falling boulder crushes a critter below it', () => {
  const { ctx } = stubCtx();
  const inst = digdeep.create(ctx);
  const b = inst.debug.boulders()[0];
  inst.debug.critters().length = 0;
  inst.debug.dig(b.c, b.r + 1);
  inst.debug.dig(b.c, b.r + 2);
  inst.debug.dig(b.c, b.r + 3);
  inst.debug.spawn(b.c, b.r + 3, { need: 4 }).stun = 99;
  for (let i = 0; i < 120; i++) inst.update(0.016);
  assert.ok(inst.debug.state().pops >= 1, 'critter was squashed');
});

test('stuck critters turn into ghosts and reach Colin through the dirt', () => {
  const { ctx } = stubCtx();
  const inst = digdeep.create(ctx);
  for (let i = 0; i < 4 * 60; i++) inst.update(0.016);
  assert.ok(inst.debug.state().ghosts >= 1 || inst.debug.state().lives < LIVES);
});

test('chat can win: burrowers wear Colin down and the game ends once', () => {
  const { ctx, log } = stubCtx();
  const inst = digdeep.create(ctx);
  for (let i = 0; i < 4; i++) inst.onEvent(gift('@whale', 300));
  for (let i = 0; i < 3000 && !log.ended.length; i++) inst.update(0.05);
  for (let i = 0; i < 100; i++) inst.update(0.05);
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
  validResult(log.ended[0]);
  assert.equal(inst.debug.state().lives, 0);
});

test('heart gem gives a shield that absorbs one hit', () => {
  const { ctx, keys } = stubCtx();
  const inst = digdeep.create(ctx);
  inst.onEvent(gift('@love', 2, { gift: 'Heart' }));
  const s0 = inst.debug.state();
  assert.equal(s0.pickups, 1);
  // walk onto the gem: it is next to Colin; try each direction until picked up
  for (const key of ['ArrowUp']) {
    keys.clear();
    keys.add(key);
    for (let i = 0; i < 30 && !inst.debug.state().shield; i++) inst.update(0.016);
    if (inst.debug.state().shield) break;
  }
  keys.clear();
  assert.ok(inst.debug.state().shield, 'shield picked up');
  assert.ok(inst.debug.state().score >= 500);
});

test('colin wins by popping the goal, ending exactly once; timeUp is a colin win', () => {
  const { ctx, log } = stubCtx();
  const inst = digdeep.create(ctx);
  inst.onEvent(gift('@top', 20));
  for (let n = 0; n < POP_GOAL && !log.ended.length; n++) {
    if (!inst.debug.state().critters) inst.onEvent(gift('@x', 1));
    inst.debug.popAll(1);
  }
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'colin');
  validResult(log.ended[0]);
  inst.update(0.1);
  inst.onBreak(gift('@whale', 600));
  assert.equal(log.ended.length, 1);

  const b = stubCtx();
  const i2 = digdeep.create(b.ctx);
  const r = i2.timeUp();
  assert.equal(r.winner, 'colin');
  validResult(r);
});
