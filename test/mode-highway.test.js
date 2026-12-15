import test from 'node:test';
import assert from 'node:assert/strict';
import highway, {
  giftPlan, stageAt, overlaps, freeLanes, topDrivers, pickMvp, isHonk, carsFromLikes,
  STAGES, LIVES, LANES, COLIN_D, SIZE, COLIN_SIZE, MAX_OBJS, POLICE_CHASE_S, DURATION_MS,
} from '../public/game/modes/highway.js';

function stubG() {
  const p = new Proxy(function () {}, {
    get: (_, k) => (k === 'measureText' ? () => ({ width: 100 }) : k === 'globalAlpha' ? 1 : p),
    set: () => true,
    apply: () => p,
  });
  return p;
}

function stubCtx(level = 0) {
  const log = { ended: [], said: [], pops: [], sounds: [] };
  const keys = new Set();
  const ctx = {
    keys,
    level,
    pressed: () => false,
    fx: { burst() {}, popText: (...a) => log.pops.push(a[2]), shake() {}, flash() {} },
    say: (t) => log.said.push(t),
    sound: (id) => log.sounds.push(id),
    king: () => null,
    end: (r) => log.ended.push(r),
  };
  return { ctx, log, keys };
}

const gift = (user, delta, extra = {}) => ({ type: 'gift', user, gift: 'Rose', diamonds: 1, count: delta, delta, value: delta, comboId: user + delta, final: true, tier: 'Fan', ...extra });
const step = (inst, secs, dt = 1 / 60) => { for (let i = 0; i < secs / dt; i++) inst.update(dt); };
const validResult = (r) => {
  assert.ok(['colin', 'chat'].includes(r.winner));
  assert.equal(typeof r.title, 'string');
  assert.equal(typeof r.sub, 'string');
  assert.ok(r.mvp === null || typeof r.mvp === 'string');
};

test('giftPlan: small = oil, 30+ = truck, 100+ = police', () => {
  assert.deepEqual(giftPlan(1), { police: false, truck: 0, oil: 1 });
  assert.equal(giftPlan(10).oil, 2);
  assert.equal(giftPlan(30).truck, 1);
  assert.ok(!giftPlan(99).police);
  assert.ok(giftPlan(100).police);
  assert.ok(giftPlan(0).oil >= 1); // a zero/odd delta still does something visible
});

test('stages run in order and end on the boss', () => {
  assert.equal(stageAt(0).id, 1);
  assert.equal(stageAt(STAGES[0].until).id, 2);
  assert.equal(stageAt(STAGES[2].until).boss, true);
  assert.equal(stageAt(10_000).boss, true);
  assert.ok(DURATION_MS / 1000 > STAGES[2].until + 30, 'the boss stage lasts at least 30s');
});

test('helpers: overlaps, freeLanes, topDrivers, pickMvp, isHonk, likes', () => {
  assert.ok(overlaps({ d: 6, x: 0 }, SIZE.car, { d: 7, x: 0.1 }, COLIN_SIZE));
  assert.ok(!overlaps({ d: 6, x: 0.66 }, SIZE.car, { d: 6, x: 0 }, COLIN_SIZE));
  assert.ok(!overlaps({ d: 20, x: 0 }, SIZE.car, { d: 6, x: 0 }, COLIN_SIZE));
  assert.deepEqual(freeLanes([{ lane: 1, d: 100, kind: 'car' }], 90, 110), [0, 2]);
  assert.deepEqual(freeLanes([{ lane: 1, d: 100, kind: 'heart' }], 90, 110), [0, 1, 2]);
  const board = new Map([['a', { diamonds: 5, hits: 0 }], ['b', { diamonds: 50, hits: 0 }], ['c', { diamonds: 1, hits: 2 }], ['z', { diamonds: 0, hits: 0 }]]);
  assert.deepEqual(topDrivers(board).map((d) => d.user), ['b', 'a', 'c']);
  assert.equal(pickMvp(board), 'c');
  assert.ok(isHonk('HONK honk'));
  assert.ok(isHonk('📯'));
  assert.ok(!isHonk('honky tonk'));
  assert.equal(carsFromLikes(25), 2);
});

test('a full run with every kind of chat input never throws and ends cleanly', () => {
  const { ctx, log, keys } = stubCtx(3);
  const inst = highway.create(ctx);
  const g = stubG();
  const dirs = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  let maxObjs = 0;
  for (let f = 0; f < (DURATION_MS / 1000) * 30 && !log.ended.length; f++) {
    if (f % 40 === 0) { keys.clear(); keys.add(dirs[(f / 40) % 4]); }
    if (f % 25 === 0) inst.onEvent({ type: 'like', user: 'tapper', count: 12 });
    if (f % 90 === 0) inst.onEvent(gift('rosey', 1));
    if (f % 300 === 0) inst.onEvent(gift('trucker', 30));
    if (f % 700 === 0) inst.onEvent(gift('copcaller', 100));
    if (f % 500 === 0) inst.onEvent(gift('sweet', 5, { gift: 'Heart Me' }));
    if (f % 150 === 0) inst.onEvent({ type: 'chat', user: 'loud', text: 'honk' });
    if (f === 2000) inst.onBreak({ user: 'whale', tier: 'Legend' });
    inst.update(1 / 30);
    if (f % 5 === 0) inst.draw(g);
    maxObjs = Math.max(maxObjs, inst.state.objs.length);
  }
  assert.ok(maxObjs <= MAX_OBJS * 2, `road held ${maxObjs} things`);
  const r = log.ended[0] || inst.timeUp();
  validResult(r);
});

test('three crashes end the run, chat wins, MVP is who wrecked him most', () => {
  const { ctx, log } = stubCtx();
  const inst = highway.create(ctx);
  inst.onEvent(gift('bigspender', 50)); // on the board, but no hits
  for (let i = 0; i < LIVES; i++) {
    inst.state.objs.push({ kind: 'truck', d: COLIN_D, x: inst.state.colin.x, lane: 1, v: 0, user: 'wrecker', tier: 'Fan', passed: false, minGap: 9, hit: false });
    inst.update(1 / 60);
    step(inst, 2.2); // invulnerable after each crash
  }
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, 'wrecker');
  assert.ok(log.sounds.includes('crash'));
});

test('oil spins Colin without costing a life; a heart shield eats one crash', () => {
  const { ctx } = stubCtx();
  const inst = highway.create(ctx);
  const x = inst.state.colin.x;
  inst.state.objs.push({ kind: 'oil', d: COLIN_D, x, lane: 1, v: 0, user: 'slick', passed: false, minGap: 9, hit: false });
  inst.update(1 / 60);
  assert.ok(inst.state.spin > 0);
  assert.equal(inst.state.lives, LIVES);
  step(inst, 2);
  inst.state.objs.push({ kind: 'heart', d: COLIN_D, x: inst.state.colin.x, lane: 1, v: 0, user: 'sweet', passed: false, minGap: 9, hit: false });
  inst.update(1 / 60);
  assert.equal(inst.state.shield, true);
  inst.state.objs.push({ kind: 'car', d: COLIN_D, x: inst.state.colin.x, lane: 1, v: 0, user: 'bump', passed: false, minGap: 9, hit: false });
  inst.update(1 / 60);
  assert.equal(inst.state.shield, false);
  assert.equal(inst.state.lives, LIVES);
});

test('a 100+ gift sends a named police car that gives up after the chase time', () => {
  const { ctx, log } = stubCtx();
  const inst = highway.create(ctx);
  inst.onEvent(gift('copcaller', 100));
  const cop = inst.state.objs.find((o) => o.kind === 'police');
  assert.ok(cop && cop.user === 'copcaller' && cop.d < COLIN_D);
  assert.ok(log.said.some((s) => s.includes('copcaller')));
  cop.x = 5; // keep it off Colin so the test is about the timer
  for (let i = 0; i < (POLICE_CHASE_S + 1) * 60; i++) { cop.x = 5; inst.update(1 / 60); }
  assert.notEqual(cop.state, 'chase');
});

test('named gift objects always get on the road, even when it is full', () => {
  const { ctx } = stubCtx();
  const inst = highway.create(ctx);
  for (let i = 0; i < MAX_OBJS + 10; i++) inst.onEvent(gift(`u${i}`, 1));
  const named = inst.state.objs.filter((o) => o.user && o.kind === 'oil').length;
  assert.ok(named >= MAX_OBJS, `${named} named slicks`);
});

test('the boss stage puts the top gifter behind the wheel of the big rig', () => {
  const { ctx, log } = stubCtx();
  const inst = highway.create(ctx);
  inst.onEvent(gift('small', 5));
  inst.onEvent(gift('kingpin', 60));
  // Teleport through the stages: keep Colin alive by clearing the road each second.
  for (let s = 0; s < STAGES[2].until + 2; s++) {
    inst.state.objs.length = 0;
    step(inst, 1, 1 / 20);
  }
  assert.equal(inst.state.stage, STAGES[3].id);
  assert.equal(inst.state.boss?.driver, 'kingpin');
  assert.ok(log.said.some((s) => /final stage/i.test(s)));
  assert.equal(log.ended.length, 0);
  const r = inst.timeUp();
  validResult(r);
  assert.equal(r.winner, 'colin');
  assert.equal(r.mvp, 'kingpin');
});

test('lanes are symmetric and Colin starts in the middle', () => {
  assert.equal(LANES.length, 3);
  assert.equal(LANES[0], -LANES[2]);
  const { ctx } = stubCtx();
  assert.equal(highway.create(ctx).state.colin.x, 0);
});

test('a cop ram is dodged by switching lanes, and lands if Colin stays put', () => {
  const run = (dodge) => {
    const { ctx, keys } = stubCtx();
    const inst = highway.create(ctx);
    inst.onEvent(gift('copcaller', 100));
    inst.state.objs.splice(0, inst.state.objs.length, ...inst.state.objs.filter((o) => o.kind === 'police'));
    const cop = inst.state.objs[0];
    for (let i = 0; i < 6 * 60 && inst.state.lives === LIVES; i++) {
      inst.state.objs.splice(0, inst.state.objs.length, cop); // nothing else on the road
      if (dodge && cop.ramX != null && !cop.lunge) keys.add(cop.ramX <= 0 ? 'ArrowRight' : 'ArrowLeft');
      else keys.clear();
      inst.update(1 / 60);
    }
    return inst.state.lives;
  };
  assert.equal(run(false), LIVES - 1);
  assert.equal(run(true), LIVES);
});
