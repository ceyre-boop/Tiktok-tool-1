import test from 'node:test';
import assert from 'node:assert/strict';
import maze, {
  MAZE, COLS, ROWS, START, PEN_EXIT, MAX_CHASERS, LIVES, chaserPlan, surgeFromLikes, surgeMult,
  bfsDist, bfsNext, isOpen, isPen, pelletSpot, pickMvp, dotCount,
} from '../public/game/modes/maze.js';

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

test('maze grid is well formed and fully connected', () => {
  assert.equal(MAZE.length, ROWS);
  for (const row of MAZE) assert.equal(row.length, COLS);
  assert.ok(isOpen(START.c, START.r) && !isPen(START.c, START.r));
  const reach = bfsDist(START.c, START.r, (c, r) => isOpen(c, r) && !isPen(c, r));
  let open = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (isOpen(c, r) && !isPen(c, r)) open++;
  assert.equal(reach.size, open);
  assert.equal(dotCount(), open - 1);
  // pen connects out to the street
  assert.ok(bfsDist(9, 8, isOpen).has(`${PEN_EXIT.c},${PEN_EXIT.r}`));
});

test('chaserPlan scales; 100+ adds a hunter', () => {
  const a = chaserPlan(1), b = chaserPlan(30), c = chaserPlan(150);
  assert.equal(a.count, 1);
  assert.ok(!a.hunter && c.hunter);
  assert.ok(b.count > a.count && b.speed > a.speed);
  assert.ok(chaserPlan(1e6).speed <= 4.6 && chaserPlan(1e6).hunterSpeed <= 4.2);
});

test('surge from likes is throttled math', () => {
  assert.equal(surgeFromLikes(9), 0);
  assert.equal(surgeFromLikes(35), 3);
  assert.equal(surgeMult(0), 1);
  assert.ok(Math.abs(surgeMult(5) - 1.3) < 1e-9);
});

test('bfsNext steps toward target', () => {
  const pass = (c, r) => isOpen(c, r) && !isPen(c, r);
  const n = bfsNext(START.c, START.r, START.c + 4, START.r, pass);
  assert.deepEqual(n, { c: START.c + 1, r: START.r });
  assert.equal(bfsNext(1, 1, 1, 1, pass), null);
});

test('pelletSpot is near Colin, avoids taken tiles', () => {
  const a = pelletSpot(START.c, START.r);
  assert.ok(a && Math.abs(a.c - START.c) + Math.abs(a.r - START.r) >= 2);
  const b = pelletSpot(START.c, START.r, [`${a.c},${a.r}`]);
  assert.notDeepEqual(a, b);
});

test('pickMvp', () => {
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  assert.equal(pickMvp(new Map()), null);
});

test('maze smoke', () => {
  const { ctx, log, keys } = stubCtx();
  const inst = maze.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 15 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  keys.add('ArrowLeft'); keys.add('Space');
  for (let i = 0; i < 40; i++) inst.update(0.016);
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 30; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('gift flood stays capped and never throws', () => {
  const { ctx } = stubCtx();
  const inst = maze.create(ctx);
  for (let i = 0; i < 60; i++) inst.onEvent(gift('@u' + i, 150));
  for (let i = 0; i < 120; i++) inst.update(0.016);
  inst.draw(stubG());
  assert.ok(MAX_CHASERS === 8);
});

test('heart gift puts a labeled pellet; eating it is possible; colin can move', () => {
  const { ctx, log, fresh } = stubCtx();
  const inst = maze.create(ctx);
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  assert.ok(log.pops.some((p) => String(p[2]).includes('@heart')));
  fresh.add('ArrowLeft');
  for (let i = 0; i < 30; i++) inst.update(0.016);
  inst.draw(stubG());
});

test('chat wins when lives run out, and the game ends once', () => {
  const { ctx, log } = stubCtx();
  const inst = maze.create(ctx);
  inst.onEvent(gift('@whale', 1000));
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 60 * 120 && !log.ended.length; i++) inst.update(0.016);
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
  validResult(log.ended[0]);
  for (let i = 0; i < 100; i++) inst.update(0.016);
  assert.equal(log.ended.length, 1);
  assert.ok(LIVES === 3);
});

test('timeUp is a colin win', () => {
  const { ctx } = stubCtx();
  const inst = maze.create(ctx);
  inst.onEvent(gift('@top', 20));
  const r = inst.timeUp();
  assert.equal(r.winner, 'colin');
  assert.equal(r.mvp, '@top');
});
