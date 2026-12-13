import test from 'node:test';
import assert from 'node:assert/strict';
import dodge, { hazardPlan, pebblesFromLikes, circlesHit, pickMvp, LIVES } from '../public/game/modes/dodge.js';
import boss, { healBoss, tapDamage, attackPlan, pickBoss, bossTuning, isGuardCall, guardianGift, BOSS_MAX_HP, BOSS_START_HP } from '../public/game/modes/boss.js';

// Minimal canvas stub: every method is a no-op, gradients are stubs, measureText has a width.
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

test('hazardPlan scales with diamonds', () => {
  const a = hazardPlan(1), b = hazardPlan(30), c = hazardPlan(150);
  assert.equal(a.count, 1);
  assert.ok(b.count > a.count && b.r > a.r);
  assert.ok(c.shower && c.bigR > 0 && c.count >= 6);
  assert.ok(hazardPlan(100000).count <= 16);
});

test('pebblesFromLikes: one per 8 likes', () => {
  assert.equal(pebblesFromLikes(7), 0);
  assert.equal(pebblesFromLikes(8), 1);
  assert.equal(pebblesFromLikes(33), 4);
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

test('healBoss caps at max', () => {
  assert.equal(healBoss(100, 10), 120);
  assert.equal(healBoss(290, 100), BOSS_MAX_HP);
});

test('tapDamage: 1 per 10 likes', () => {
  assert.deepEqual(tapDamage(9), { dmg: 0, rest: 9 });
  assert.deepEqual(tapDamage(25), { dmg: 2, rest: 5 });
});

test('attackPlan scales and caps', () => {
  assert.equal(attackPlan(1).count, 1);
  assert.ok(attackPlan(50).count > attackPlan(10).count);
  assert.equal(attackPlan(99999).count, 14);
});

test('pickBoss: top gifter, ties keep current', () => {
  const b = new Map([['@a', { diamonds: 10 }], ['@b', { diamonds: 10 }]]);
  assert.equal(pickBoss(b, '@b'), '@b');
  assert.equal(pickBoss(b, null), '@a');
  b.get('@b').diamonds = 11;
  assert.equal(pickBoss(b, '@a'), '@b');
  assert.equal(pickBoss(new Map(), null), null);
});

for (const mode of [dodge, boss]) {
  test(`${mode.id} smoke`, () => {
    const { ctx, log, keys } = stubCtx();
    const inst = mode.create(ctx);
    inst.onEvent(gift('@rose', 1));
    inst.onEvent(gift('@big', 150));
    inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
    inst.onEvent({ type: 'like', user: '@l', count: 15 });
    inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
    inst.onEvent({ type: 'join', user: '@j' });
    keys.add('ArrowLeft'); keys.add('Space');
    for (let i = 0; i < 20; i++) inst.update(0.016);
    inst.onBreak(gift('@whale', 600));
    for (let i = 0; i < 30; i++) inst.update(0.016);
    inst.draw(stubG());
    if (!log.ended.length) validResult(inst.timeUp());
    else validResult(log.ended[0]);
    assert.ok(log.ended.length <= 1);
  });
}

test('dodge: ends with chat win when lives run out', () => {
  const { ctx, log } = stubCtx();
  const inst = dodge.create(ctx);
  for (let i = 0; i < LIVES + 1; i++) inst.onBreak(gift('@whale', 600));
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
});

test('boss: timeUp is a chat win; onBreak enrages', () => {
  const { ctx, log } = stubCtx();
  const inst = boss.create(ctx);
  inst.onEvent(gift('@top', 20));
  inst.onBreak(gift('@whale', 600));
  assert.ok(log.said.includes('The boss is enraged!'));
  const r = inst.timeUp();
  assert.equal(r.winner, 'chat');
  assert.equal(r.mvp, '@top');
});

const bossHp = (inst) => Number(/still has (\d+) HP/.exec(inst.timeUp().sub)[1]);

test('bossTuning: level 0 is base, wins make it harder, level clamps', () => {
  assert.equal(bossTuning(0).startHp, BOSS_START_HP);
  assert.ok(bossTuning(4).startHp > bossTuning(0).startHp);
  assert.ok(bossTuning(4).fireEvery < bossTuning(0).fireEvery);
  assert.equal(bossTuning(99).level, 5);
  assert.equal(bossTuning(undefined).level, 0);
});

test('isGuardCall / guardianGift', () => {
  for (const t of ['guard', 'Guardian!', ' GUARD colin', '🛡']) assert.ok(isGuardCall(t), t);
  for (const t of ['hi', 'guarded', 'i guard', '', null]) assert.ok(!isGuardCall(t), String(t));
  assert.equal(guardianGift(1), 'shield');
  assert.equal(guardianGift(10), 'life');
});

test('boss: every chat tap heals the boss +1', () => {
  const { ctx } = stubCtx();
  const inst = boss.create(ctx);
  inst.onEvent({ type: 'like', user: '@l', count: 20 });
  assert.equal(bossHp(inst), BOSS_START_HP + 20);
});

test('boss: starts tougher at a higher level', () => {
  const { ctx } = stubCtx();
  ctx.level = 4;
  assert.equal(bossHp(boss.create(ctx)), bossTuning(4).startHp);
});

test('boss: guardians help Colin instead of the boss', () => {
  const { ctx, log } = stubCtx();
  const inst = boss.create(ctx);
  inst.onEvent({ type: 'chat', user: '@g', text: 'guard', tier: null });
  inst.onEvent({ type: 'like', user: '@g', count: 20 }); // guardian taps: no heal
  inst.onEvent(gift('@g', 1)); // guardian gift: shield, no heal, not the boss
  inst.onEvent(gift('@g', 50)); // big guardian gift: extra life
  assert.ok(log.pops.some((a) => /threw a shield/.test(a[2])));
  assert.ok(log.pops.some((a) => /EXTRA LIFE/.test(a[2])));
  for (let i = 0; i < 40; i++) inst.update(0.016); // first tap tick lands: 20 guardian taps = -2
  const r = inst.timeUp();
  assert.equal(r.mvp, null);
  assert.equal(bossHp(inst), BOSS_START_HP - 2);
});

test('boss: a guardian break saves Colin, no enrage', () => {
  const { ctx, log } = stubCtx();
  const inst = boss.create(ctx);
  inst.onEvent({ type: 'chat', user: '@g', text: 'guardian', tier: null });
  inst.onBreak(gift('@g', 600));
  assert.ok(!log.said.includes('The boss is enraged!'));
  assert.equal(bossHp(inst), BOSS_START_HP);
});
