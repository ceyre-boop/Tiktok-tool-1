import test from 'node:test';
import assert from 'node:assert/strict';
import roadrush, {
  vehiclePlan, laneFor, scootersFromLikes, goalSlotAt, platformUnder, vehicleHits, pickMvp,
  SPRITES, LIVES, SLOT_X, SLOTS, TRAFFIC_ROWS, MAX_GIFT_VEHICLES, START_ROW,
} from '../public/game/modes/roadrush.js';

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
    pressed: (c) => (fresh.delete(c) ? true : false),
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

test('sprites are rectangular', () => {
  for (const [name, rows] of Object.entries(SPRITES)) {
    for (const r of rows) assert.equal(r.length, rows[0].length, name);
  }
});

test('vehiclePlan: bigger gifts are longer and faster; 100+ is a rig through every lane', () => {
  const a = vehiclePlan(1), b = vehiclePlan(30), c = vehiclePlan(150), d = vehiclePlan(400);
  assert.ok(b.len > a.len && b.speed > a.speed);
  assert.ok(c.rig && c.count === TRAFFIC_ROWS.length && c.len > b.len && !c.storm);
  assert.ok(d.storm);
  assert.ok(vehiclePlan(1e7).speed <= 520);
});

test('laneFor is round-robin over the road lanes', () => {
  const seq = [0, 1, 2, 3, 4, 5].map(laneFor);
  assert.deepEqual(seq.slice(0, 5), TRAFFIC_ROWS);
  assert.equal(seq[5], TRAFFIC_ROWS[0]);
});

test('scootersFromLikes: one per 8 likes', () => {
  assert.equal(scootersFromLikes(7), 0);
  assert.equal(scootersFromLikes(8), 1);
  assert.equal(scootersFromLikes(33), 4);
});

test('goalSlotAt / platformUnder / vehicleHits', () => {
  const filled = new Array(SLOTS).fill(false);
  assert.equal(goalSlotAt(SLOT_X[2] + 20, filled), 2);
  filled[2] = true;
  assert.equal(goalSlotAt(SLOT_X[2], filled), -1);
  assert.equal(goalSlotAt(0, filled), -1);
  const pl = [{ row: 3, x: 500, w: 144 }];
  assert.ok(platformUnder(520, pl, 3));
  assert.equal(platformUnder(520, pl, 2), null);
  assert.equal(platformUnder(700, pl, 3), null);
  assert.ok(vehicleHits(500, 144, 560));
  assert.ok(!vehicleHits(500, 144, 700));
});

test('pickMvp', () => {
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  b.get('@b').hits = 0;
  assert.equal(pickMvp(b), '@a');
  assert.equal(pickMvp(new Map()), null);
});

test('roadrush smoke', () => {
  const { ctx, log, keys, fresh } = stubCtx();
  const inst = roadrush.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 15 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  keys.add('ArrowLeft'); keys.add('ArrowUp');
  fresh.add('Space');
  for (let i = 0; i < 40; i++) inst.update(0.016);
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 60; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('holding a key does not hop every frame', () => {
  const { ctx, keys, fresh } = stubCtx();
  const inst = roadrush.create(ctx);
  fresh.add('ArrowUp');
  inst.update(0.016);
  assert.equal(inst.debug.state.row, START_ROW - 1);
  keys.add('ArrowUp');
  for (let i = 0; i < 5; i++) inst.update(0.016); // 80ms held: no repeat yet
  assert.equal(inst.debug.state.row, START_ROW - 1);
});

test('heart gift adds a star; grabbing it gives a shield that absorbs one hit', () => {
  const { ctx, log } = stubCtx();
  const inst = roadrush.create(ctx);
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  assert.equal(inst.debug.state.pickups, 1);
  // the star sits 1.5 tiles to the right of Colin's start x (540 + 108)
  inst.debug.colin.x = 648;
  for (let i = 0; i < 3; i++) inst.update(0.016);
  assert.ok(inst.debug.state.shield);
  inst.debug.hit('@x');
  assert.equal(inst.debug.state.lives, LIVES);
  assert.ok(!inst.debug.state.shield);
  assert.equal(log.ended.length, 0);
});

test('gift flood stays capped', () => {
  const { ctx } = stubCtx();
  const inst = roadrush.create(ctx);
  for (let i = 0; i < 400; i++) inst.onEvent(gift('@f' + i, i % 3 ? 5 : 200));
  for (let i = 0; i < 600; i++) inst.update(0.02);
  assert.ok(inst.debug.state.vehicles <= MAX_GIFT_VEHICLES + 10 + 12 + 5);
});

test('chat wins when lives run out, ends once', () => {
  const { ctx, log } = stubCtx();
  const inst = roadrush.create(ctx);
  inst.onEvent(gift('@whale', 600));
  for (let i = 0; i < LIVES + 2; i++) { inst.debug.hit('@whale'); for (let j = 0; j < 100; j++) inst.update(0.02); }
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
  inst.update(0.02);
  assert.equal(log.ended.length, 1);
});

test('colin wins by filling every goal slot', () => {
  const { ctx, log } = stubCtx();
  const inst = roadrush.create(ctx);
  for (let i = 0; i < SLOTS; i++) inst.debug.fill(i);
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'colin');
  validResult(log.ended[0]);
});

test('timeUp is a colin win', () => {
  const { ctx } = stubCtx();
  const inst = roadrush.create(ctx);
  inst.onEvent(gift('@top', 20));
  const r = inst.timeUp();
  assert.equal(r.winner, 'colin');
  assert.equal(r.mvp, '@top');
});
