import { test } from 'node:test';
import assert from 'node:assert/strict';
import tug, { parseTeam, tugPull, underdogTeam } from '../public/game/modes/tug.js';
import breaker, { BREAK_GOAL, breakStage, acceptDarePick, DARES, dareOptions } from '../public/game/modes/breaker.js';

function stubCtx() {
  const log = { ended: [], said: [], pops: [] };
  const noop = () => {};
  const presses = new Set();
  return {
    log,
    presses,
    keys: new Set(),
    pressed: (c) => presses.delete(c),
    fx: { burst: noop, popText: (...a) => log.pops.push(a), shake: noop, flash: noop },
    say: (s) => log.said.push(s),
    king: () => null,
    end: (r) => log.ended.push(r),
  };
}
const gift = (user, delta, extra = {}) => ({ type: 'gift', user, gift: 'Rose', diamonds: delta, count: 1, delta, value: delta, comboId: 'c', final: true, tier: null, ...extra });
const validResult = (r) => {
  assert.ok(r && typeof r === 'object');
  assert.ok(['colin', 'chat', null].includes(r.winner));
  assert.equal(typeof r.title, 'string');
  assert.equal(typeof r.sub, 'string');
  assert.ok(r.mvp === null || typeof r.mvp === 'string');
};

test('parseTeam', () => {
  assert.equal(parseTeam('1'), 1);
  assert.equal(parseTeam(' Pink!'), 1);
  assert.equal(parseTeam('2'), 2);
  assert.equal(parseTeam('blue pls'), 2);
  assert.equal(parseTeam('12'), null);
  assert.equal(parseTeam('hello'), null);
  assert.equal(parseTeam(''), null);
});

test('tugPull', () => {
  assert.equal(tugPull(0), 0);
  assert.equal(tugPull(-5), 0);
  assert.equal(tugPull(1), 7);
  assert.ok(Math.abs(tugPull(30) - 24.9) < 0.1);
  assert.ok(Math.abs(tugPull(100) - 43) < 0.1);
  assert.equal(tugPull(1_000_000), 60);
});

test('underdog auto-join: gifter without a team joins the losing side', () => {
  assert.equal(underdogTeam(-30), 2);
  assert.equal(underdogTeam(30), 1);
  assert.equal(underdogTeam(0, { 1: 5, 2: 2 }), 2);
  const ctx = stubCtx();
  const m = tug.create(ctx);
  m.onEvent({ type: 'chat', user: '@a', text: '1', tier: null });
  m.onEvent({ type: 'like', user: '@a', count: 10 }); // pink pulls: rope < 0, blue is the underdog
  m.onEvent(gift('@newbie', 10));
  assert.ok(ctx.log.pops.some((p) => /@newbie joins BLUE!/.test(p[2])));
});

test('breakStage', () => {
  assert.equal(breakStage(0, 300), 0);
  assert.equal(breakStage(74.9, 300), 0);
  assert.equal(breakStage(75, 300), 1);
  assert.equal(breakStage(150, 300), 2);
  assert.equal(breakStage(225, 300), 3);
  assert.equal(breakStage(300, 300), 4);
  assert.equal(breakStage(999, 300), 4);
});

test('dares', () => {
  assert.ok(DARES.length >= 9);
  for (let n = 0; n < 6; n++) assert.equal(new Set(dareOptions(n)).size, 3);
});

test('dare pick only accepted from the top contributor', () => {
  assert.equal(acceptDarePick('@top', '@top', '2'), 1);
  assert.equal(acceptDarePick('@other', '@top', '2'), null);
  assert.equal(acceptDarePick('@top', '@top', '4'), null);
  assert.equal(acceptDarePick('@top', null, '1'), null);

  const ctx = stubCtx();
  const m = breaker.create(ctx);
  m.onEvent(gift('@big', 200));
  m.onEvent(gift('@small', 100));
  m.onEvent({ type: 'chat', user: '@small', text: '3' }); // meter full, but @small is not the picker
  m.update(3); // shatter -> pick
  m.onEvent({ type: 'chat', user: '@small', text: '3' });
  m.update(0.1);
  assert.equal(ctx.log.ended.length, 0);
  m.onEvent({ type: 'chat', user: '@big', text: '3' });
  m.update(6);
  assert.equal(ctx.log.ended.length, 1);
  assert.ok(DARES.includes(ctx.log.ended[0].sub));
  assert.equal(ctx.log.ended[0].title, 'COLIN IS BROKEN');
  assert.equal(ctx.log.ended[0].mvp, '@big');
});

test('breaker: no pick in 20s defaults to option 1', () => {
  const ctx = stubCtx();
  const m = breaker.create(ctx);
  m.onEvent(gift('@x', 300));
  for (let i = 0; i < 400; i++) m.update(0.1);
  assert.equal(ctx.log.ended.length, 1);
  assert.ok(DARES.includes(ctx.log.ended[0].sub));
});

test('breaker: onBreak fills to 100%', () => {
  const ctx = stubCtx();
  const m = breaker.create(ctx);
  m.onEvent(gift('@w', 10));
  m.onBreak(gift('@w', 10));
  m.update(3);
  assert.ok(ctx.log.said.length > 0);
  const r = m.timeUp();
  assert.equal(r.title, 'COLIN IS BROKEN');
});

test('breaker: survives with taps only', () => {
  const ctx = stubCtx();
  const m = breaker.create(ctx);
  m.onEvent({ type: 'like', user: '@t', count: 100 });
  const r = m.timeUp();
  validResult(r);
  assert.equal(r.title, 'COLIN SURVIVED');
  assert.equal(r.mvp, '@t');
});

for (const mode of [tug, breaker]) {
  test(`${mode.id} smoke`, () => {
    assert.equal(typeof mode.hook, 'string');
    assert.equal(mode.howTo.length, 3);
    const ctx = stubCtx();
    const m = mode.create(ctx);
    m.onEvent({ type: 'join', user: '@j' });
    m.onEvent({ type: 'chat', user: '@a', text: '2', tier: 'Fan' });
    m.onEvent({ type: 'chat', user: '@b', text: '1', tier: null });
    m.onEvent({ type: 'like', user: '@a', count: 12 });
    m.onEvent(gift('@a', 5, { tier: 'Hero' }));
    m.onEvent({ type: 'follow', user: '@f' });
    for (let i = 0; i < 200; i++) m.update(0.016);
    m.onBreak(gift('@a', 500));
    for (let i = 0; i < 200; i++) m.update(0.016);
    validResult(m.timeUp());
  });
}

test('tug: rope win ends the round once; timeUp picks the leading side', () => {
  const ctx = stubCtx();
  const m = tug.create(ctx);
  ctx.presses.add('ArrowRight');
  m.update(0.016); // Colin cheers blue
  m.onEvent({ type: 'chat', user: '@p', text: 'blue' });
  for (let i = 0; i < 10; i++) m.onEvent(gift('@p', 100));
  assert.equal(ctx.log.ended.length, 1);
  assert.equal(ctx.log.ended[0].title, 'BLUE WINS');
  assert.equal(ctx.log.ended[0].winner, 'colin');
  assert.equal(ctx.log.ended[0].mvp, '@p');

  const c2 = stubCtx();
  const m2 = tug.create(c2);
  m2.onEvent({ type: 'chat', user: '@q', text: '1' });
  m2.onEvent(gift('@q', 30));
  const r = m2.timeUp();
  assert.equal(r.title, 'PINK WINS');
  assert.equal(r.winner, null); // Colin never chose
});
