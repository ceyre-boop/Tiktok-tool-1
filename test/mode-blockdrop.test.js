import test from 'node:test';
import assert from 'node:assert/strict';
import blockdrop, {
  planGift, awkwardPiece, gravityInterval, boostFromLikes, lineScore, pickMvp, pieceCells,
  newGrid, collides, clearFullRows, clearBottomRow, pushJunk, COLS, ROWS, SURGE_MULT,
} from '../public/game/modes/blockdrop.js';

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
  const presses = new Set();
  const ctx = {
    keys,
    pressed: (c) => presses.delete(c),
    fx: { burst() {}, popText: (...a) => log.pops.push(a), shake() {}, flash() {} },
    say: (t) => log.said.push(t),
    king: () => null,
    end: (r) => log.ended.push(r),
  };
  return { ctx, log, keys, presses };
}
const gift = (user, delta, extra = {}) => ({ type: 'gift', user, gift: 'Rose', diamonds: 1, count: delta, delta, value: delta, comboId: 'c', final: true, tier: 'Fan', ...extra });
const validResult = (r) => {
  assert.ok(['colin', 'chat'].includes(r.winner));
  assert.equal(typeof r.title, 'string');
  assert.equal(typeof r.sub, 'string');
  assert.ok(r.mvp === null || typeof r.mvp === 'string');
};

test('planGift: small picks, 30+ junk rows capped at 4, 100+ surge, heart clears', () => {
  assert.equal(planGift(1).kind, 'pick');
  assert.equal(planGift(29).kind, 'pick');
  assert.deepEqual([planGift(30).kind, planGift(30).rows], ['junk', 1]);
  assert.equal(planGift(90).rows, 3);
  const s = planGift(100);
  assert.deepEqual([s.kind, s.surgeS > 0, s.rows], ['surge', true, 3]);
  assert.equal(planGift(99999).rows, 4);
  assert.equal(planGift(5, true).kind, 'heart');
});

test('awkwardPiece alternates S and Z', () => {
  assert.deepEqual([0, 1, 2, 3].map(awkwardPiece), ['S', 'Z', 'S', 'Z']);
});

test('gravity: taps and surge speed it up, never below the floor', () => {
  const base = gravityInterval(0, 0, false);
  assert.ok(gravityInterval(0, 1, false) < base);
  assert.ok(Math.abs(gravityInterval(0, 0, true) - base / SURGE_MULT) < 1e-9);
  assert.ok(gravityInterval(1e6, 5, true) >= 0.08);
  assert.equal(boostFromLikes(5), 0);
  assert.equal(boostFromLikes(13), 2);
});

test('pieces rotate in place and keep four cells', () => {
  for (const t of ['I', 'O', 'T', 'S', 'Z', 'J', 'L']) {
    for (let r = 0; r < 4; r++) assert.equal(new Set(pieceCells(t, r).map((c) => c.join())).size, 4);
    assert.deepEqual(pieceCells(t, 4), pieceCells(t, 0));
  }
});

test('collides: walls, floor, locked cells', () => {
  const g = newGrid();
  assert.ok(collides(g, 'O', 0, -1, 0));
  assert.ok(collides(g, 'O', 0, COLS - 1, 0));
  assert.ok(collides(g, 'O', 0, 0, ROWS - 1));
  assert.ok(!collides(g, 'O', 0, 0, ROWS - 2));
  g[5][3] = { c: '#fff' };
  assert.ok(collides(g, 'O', 0, 3, 4));
});

test('clearFullRows and clearBottomRow', () => {
  const g = newGrid();
  g[ROWS - 1] = g[ROWS - 1].map(() => ({ c: 'x' }));
  g[ROWS - 2][0] = { c: 'x' };
  assert.equal(clearFullRows(g), 1);
  assert.ok(g[ROWS - 1][0] && !g[ROWS - 1][1]);
  clearBottomRow(g);
  assert.ok(g[ROWS - 1].every((c) => !c));
  assert.equal(g.length, ROWS);
});

test('pushJunk adds labeled rows with one gap; overflow flagged', () => {
  const g = newGrid();
  assert.equal(pushJunk(g, 2, '@j', 'Fan', [3, 7]), false);
  assert.equal(g.length, ROWS);
  assert.equal(g[ROWS - 1][7], null);
  assert.equal(g[ROWS - 1].filter(Boolean).length, COLS - 1);
  assert.equal(g[ROWS - 1][0].label, '@j');
  g[0][0] = { c: 'x' };
  assert.equal(pushJunk(g, 1, '@j', 'Fan', [0]), true);
});

test('lineScore and pickMvp', () => {
  assert.equal(lineScore(4), 800);
  assert.equal(lineScore(0), 0);
  const b = new Map([['@a', { diamonds: 100, impact: 0 }], ['@b', { diamonds: 5, impact: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  b.get('@b').impact = 0;
  assert.equal(pickMvp(b), '@a');
  assert.equal(pickMvp(new Map()), null);
});

test('blockdrop smoke', () => {
  const { ctx, log, keys, presses } = stubCtx();
  const inst = blockdrop.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@mid', 40));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 40 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  keys.add('ArrowLeft'); keys.add('ArrowDown');
  presses.add('ArrowUp');
  for (let i = 0; i < 40; i++) inst.update(0.016);
  presses.add('Space');
  inst.update(0.016);
  inst.draw(stubG());
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 20; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('small gift replaces the next box with a labeled awkward piece', () => {
  const { ctx, log, presses } = stubCtx();
  const inst = blockdrop.create(ctx);
  inst.onEvent(gift('@pick', 3));
  assert.ok(log.pops.some((p) => String(p[2]).includes('@pick')));
  presses.add('Space'); // slam current piece so the forced one spawns
  inst.update(0.016);
  inst.draw(stubG());
  assert.equal(log.ended.length, 0);
});

test('chat wins when junk tops out the stack, and the game ends once', () => {
  const { ctx, log } = stubCtx();
  const inst = blockdrop.create(ctx);
  for (let i = 0; i < 12; i++) inst.onEvent(gift('@flood', 120));
  inst.onBreak(gift('@whale', 600));
  inst.update(0.016);
  inst.onEvent(gift('@late', 120));
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@flood');
  validResult(log.ended[0]);
});

test('colin can win by surviving the timer', () => {
  const { ctx, log } = stubCtx();
  const inst = blockdrop.create(ctx);
  inst.onEvent(gift('@top', 20));
  const r = inst.timeUp();
  assert.equal(r.winner, 'colin');
  assert.equal(r.mvp, '@top');
  assert.equal(log.ended.length, 0);
});

test('slamming pieces runs and ends at most once (15-line win not simulated)', () => {
  const { ctx, log, presses } = stubCtx();
  const inst = blockdrop.create(ctx);
  // Without steering, random slams in the middle will eventually top out; just prove the loop runs and ends at most once.
  for (let i = 0; i < 400 && !log.ended.length; i++) {
    presses.add('Space');
    inst.update(0.016);
  }
  assert.ok(log.ended.length <= 1);
  if (log.ended.length) validResult(log.ended[0]);
});
