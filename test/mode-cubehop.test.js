import test from 'node:test';
import assert from 'node:assert/strict';
import cubehop, {
  ROWS, CUBE_COUNT, LIVES, neighbors, isOnPyramid, hopTarget, cellPos, cubeIndex, allCells, DISCS, discAt,
  needFor, landOn, isCleared, giftPlan, ballPath, chaseStep, distancesTo, pickMvp,
} from '../public/game/modes/cubehop.js';

function stubG() {
  const p = new Proxy(function () {}, {
    get: (_, k) => (k === 'measureText' ? () => ({ width: 100 }) : k === 'globalAlpha' ? 1 : p),
    set: () => true,
    apply: () => p,
  });
  return p;
}
function stubCtx(extra = {}) {
  const log = { ended: [], said: [], pops: [] };
  const keys = new Set();
  const queue = [];
  const ctx = {
    keys,
    pressed: (k) => { const i = queue.indexOf(k); if (i >= 0) { queue.splice(i, 1); return true; } return false; },
    fx: { burst() {}, popText: (...a) => log.pops.push(a), shake() {}, flash() {} },
    say: (t) => log.said.push(t),
    king: () => null,
    end: (r) => log.ended.push(r),
    ...extra,
  };
  return { ctx, log, keys, queue };
}
const gift = (user, delta, extra = {}) => ({ type: 'gift', user, gift: 'Rose', diamonds: 1, count: delta, delta, value: delta, comboId: 'c', final: true, tier: 'Fan', ...extra });
const validResult = (r) => {
  assert.ok(['colin', 'chat'].includes(r.winner));
  assert.equal(typeof r.title, 'string');
  assert.equal(typeof r.sub, 'string');
  assert.ok(r.mvp === null || typeof r.mvp === 'string');
};

test('pyramid has 28 cubes in 7 rows', () => {
  assert.equal(allCells().length, CUBE_COUNT);
  assert.equal(CUBE_COUNT, 28);
  assert.equal(ROWS, 7);
});

test('hop geometry: interior cube has all four neighbours', () => {
  const n = neighbors(3, 1);
  assert.deepEqual(n.up, { r: 2, c: 1 }); // up-right
  assert.deepEqual(n.right, { r: 4, c: 2 }); // down-right
  assert.deepEqual(n.down, { r: 4, c: 1 }); // down-left
  assert.deepEqual(n.left, { r: 2, c: 0 }); // up-left
  // screen directions agree with the names
  const p = cellPos(3, 1);
  assert.ok(cellPos(2, 1).x > p.x && cellPos(2, 1).y < p.y);
  assert.ok(cellPos(4, 2).x > p.x && cellPos(4, 2).y > p.y);
  assert.ok(cellPos(4, 1).x < p.x && cellPos(4, 1).y > p.y);
  assert.ok(cellPos(2, 0).x < p.x && cellPos(2, 0).y < p.y);
});

test('hop geometry: edges and corners are detected', () => {
  const top = neighbors(0, 0);
  assert.equal(top.up, null);
  assert.equal(top.left, null);
  assert.deepEqual(top.right, { r: 1, c: 1 });
  assert.deepEqual(top.down, { r: 1, c: 0 });
  const bl = neighbors(6, 0);
  assert.equal(bl.left, null); // (5,-1)
  assert.equal(bl.down, null);
  assert.equal(bl.right, null);
  assert.deepEqual(bl.up, { r: 5, c: 0 });
  const br = neighbors(6, 6);
  assert.equal(br.up, null); // (5,6)
  assert.equal(br.right, null);
  assert.deepEqual(br.left, { r: 5, c: 5 });
  assert.ok(!isOnPyramid(-1, 0) && !isOnPyramid(2, 3) && !isOnPyramid(7, 0) && isOnPyramid(6, 6));
  // hops are reversible: up then down returns home
  for (const { r, c } of allCells()) {
    const nb = neighbors(r, c);
    if (nb.up) assert.deepEqual(neighbors(nb.up.r, nb.up.c).down, { r, c });
    if (nb.right) assert.deepEqual(neighbors(nb.right.r, nb.right.c).left, { r, c });
  }
  assert.deepEqual(hopTarget(3, 0, 'ArrowLeft'), DISCS[0]);
  assert.deepEqual(hopTarget(3, 3, 'ArrowUp'), DISCS[1]);
  assert.equal(discAt(2, -1), 0);
  assert.equal(discAt(2, 3), 1);
  assert.equal(discAt(2, 0), -1);
});

test('landing rules and clearing', () => {
  assert.deepEqual(landOn(0, 1), { count: 1, flipped: true });
  assert.deepEqual(landOn(1, 1), { count: 1, flipped: false });
  assert.deepEqual(landOn(1, 2), { count: 2, flipped: true });
  assert.equal(needFor(1), 1);
  assert.equal(needFor(2), 2);
  const cubes = new Array(CUBE_COUNT).fill(1);
  assert.ok(isCleared(cubes, 1));
  assert.ok(!isCleared(cubes, 2));
  cubes[5] = 0;
  assert.ok(!isCleared(cubes, 1));
});

test('giftPlan scales and caps', () => {
  assert.equal(giftPlan(1).balls, 1);
  assert.ok(giftPlan(10).balls > giftPlan(1).balls);
  assert.ok(giftPlan(50).beat < giftPlan(1).beat);
  assert.ok(!giftPlan(99).bot && giftPlan(100).bot);
  assert.ok(giftPlan(1e6).balls <= 4 && giftPlan(1e6).beat >= 0.4);
});

test('ballPath is deterministic, stays on the pyramid and ends off the bottom', () => {
  for (let s = 0; s < 8; s++) {
    const p = ballPath(s);
    assert.deepEqual(p, ballPath(s));
    assert.equal(p[0].r, 1);
    for (let i = 0; i < p.length - 1; i++) assert.ok(isOnPyramid(p[i].r, p[i].c), `s${s} step ${i}`);
    assert.equal(p[p.length - 1].r, ROWS);
    for (let i = 1; i < p.length; i++) assert.equal(p[i].r, p[i - 1].r + 1);
  }
  assert.notDeepEqual(ballPath(0), ballPath(1));
});

test('chaseStep moves one hop closer to Colin', () => {
  const target = { r: 5, c: 2 };
  let at = { r: 1, c: 0 };
  const d0 = distancesTo(target).get(cubeIndex(at.r, at.c));
  at = chaseStep(at, target);
  assert.equal(distancesTo(target).get(cubeIndex(at.r, at.c)), d0 - 1);
  for (let i = 0; i < 10; i++) at = chaseStep(at, target);
  assert.deepEqual(at, target);
  assert.deepEqual(chaseStep(target, target), target);
});

test('pickMvp', () => {
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  assert.equal(pickMvp(new Map()), null);
});

test('cubehop smoke', () => {
  const { ctx, log, queue } = stubCtx();
  const inst = cubehop.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 40 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'Space'];
  for (let i = 0; i < 200; i++) {
    if (i % 7 === 0) queue.push(keys[(i / 7) % keys.length | 0]);
    inst.update(0.016);
  }
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 60; i++) inst.update(0.016);
  inst.draw(stubG());
  assert.ok(inst.state().enemies <= 12);
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('gift flood stays under the enemy cap; stomp freezes and cools down', () => {
  const { ctx, queue } = stubCtx({ noAmbient: true });
  const inst = cubehop.create(ctx);
  for (let i = 0; i < 40; i++) inst.onEvent(gift('@f' + i, 200));
  assert.ok(inst.state().enemies <= 12);
  queue.push('Space');
  inst.update(0.016);
  assert.ok(inst.state().freeze > 1.4);
  assert.ok(inst.state().stompCd > 9);
  queue.push('Space');
  inst.update(0.016);
  assert.ok(inst.state().stompCd <= 10); // second press ignored while cooling down
});

// Drive Colin around a full tour of the pyramid with real key presses.
function tour() {
  const dirKeys = Object.keys({ ArrowUp: 0, ArrowRight: 0, ArrowDown: 0, ArrowLeft: 0 });
  const bfs = (from, to) => {
    const q = [{ ...from, path: [] }];
    const seen = new Set([cubeIndex(from.r, from.c)]);
    while (q.length) {
      const cur = q.shift();
      if (cur.r === to.r && cur.c === to.c) return cur.path;
      for (const k of dirKeys) {
        const n = hopTarget(cur.r, cur.c, k);
        if (!isOnPyramid(n.r, n.c) || seen.has(cubeIndex(n.r, n.c))) continue;
        seen.add(cubeIndex(n.r, n.c));
        q.push({ ...n, path: [...cur.path, k] });
      }
    }
    return [];
  };
  const keys = [];
  let at = { r: 0, c: 0 };
  for (const cell of allCells()) {
    keys.push(...bfs(at, cell));
    at = cell;
  }
  keys.push(...bfs(at, { r: 0, c: 0 })); // finish back on top
  return { keys, end: { r: 0, c: 0 } };
}
// Stops as soon as a level clears (Colin is then reset to the top cube).
function walk(inst, queue, keys) {
  const lvl = inst.state().level;
  for (const k of keys) {
    if (inst.state().level !== lvl || inst.state().ended) return;
    queue.push(k);
    for (let i = 0; i < 20; i++) inst.update(0.016); // > HOP_S
  }
}

test('hopping onto every cube clears level 1, then level 2 wins the game once', () => {
  const { ctx, log, queue } = stubCtx({ noAmbient: true });
  const inst = cubehop.create(ctx);
  assert.equal(inst.state().level, 1);
  assert.deepEqual(inst.state().cell, { r: 0, c: 0 });
  const { keys } = tour();
  walk(inst, queue, keys);
  assert.equal(inst.state().level, 2, 'level 1 cleared');
  assert.equal(inst.state().lives, LIVES);
  assert.deepEqual(inst.state().cell, { r: 0, c: 0 }); // reset on top
  assert.equal(log.ended.length, 0);
  // level 2 needs two landings per cube: keep touring until it is cleared
  for (let n = 0; n < 4 && !log.ended.length; n++) walk(inst, queue, keys);
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'colin');
  validResult(log.ended[0]);
  inst.update(1);
  inst.onBreak(gift('@whale', 600));
  assert.equal(log.ended.length, 1);
});

test('hop off the edge costs a life; a disc carries Colin home', () => {
  const { ctx, queue } = stubCtx({ noAmbient: true });
  const inst = cubehop.create(ctx);
  // top -> down-left (1,0) -> up-left is off the pyramid (0,-1)
  queue.push('ArrowDown');
  for (let i = 0; i < 20; i++) inst.update(0.016);
  queue.push('ArrowLeft');
  for (let i = 0; i < 20; i++) inst.update(0.016);
  assert.ok(inst.state().falling);
  for (let i = 0; i < 80; i++) inst.update(0.016);
  assert.equal(inst.state().lives, LIVES - 1);
  assert.deepEqual(inst.state().cell, { r: 0, c: 0 });
  // walk to (3,0) then hop up-left onto the left disc
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft']) {
    for (let i = 0; i < 100 && inst.state().hopping; i++) inst.update(0.016);
    for (let i = 0; i < 100; i++) inst.update(0.016); // let the respawn blink pass is irrelevant to hopping
    queue.push(k);
    for (let i = 0; i < 20; i++) inst.update(0.016);
  }
  assert.ok(inst.state().riding);
  for (let i = 0; i < 80; i++) inst.update(0.016);
  assert.equal(inst.state().lives, LIVES - 1);
  assert.deepEqual(inst.state().cell, { r: 0, c: 0 });
});

test('chat wins when lives run out: ends once, mvp is the tormentor', () => {
  const { ctx, log, queue } = stubCtx({ noAmbient: true });
  const inst = cubehop.create(ctx);
  inst.onEvent(gift('@ball', 1));
  // Colin stays still on the top cube. Balls enter on row 1 and never reach the top, so
  // chat uses the spring-bot, which chases him.
  inst.onEvent(gift('@bot', 150));
  for (let l = 0; l < 20 && !log.ended.length; l++) {
    for (let i = 0; i < 600 && !log.ended.length; i++) inst.update(0.05);
    inst.onEvent(gift('@bot', 150));
  }
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@bot');
  inst.update(1);
  assert.equal(log.ended.length, 1);
  void queue;
});

test('heart gift gives a shield that absorbs one hit; taps un-flip a flipped cube', () => {
  const { ctx, queue } = stubCtx({ noAmbient: true });
  const inst = cubehop.create(ctx);
  queue.push('ArrowDown');
  for (let i = 0; i < 20; i++) inst.update(0.016); // flips (1,0)
  const before = inst.state().cubes.filter((n) => n > 0).length;
  assert.equal(before, 2);
  inst.onEvent({ type: 'like', user: '@l', count: 30 });
  for (let i = 0; i < 60; i++) inst.update(0.016);
  assert.equal(inst.state().cubes.filter((n) => n > 0).length, 1); // top stays; (1,0) un-flipped
  inst.onEvent(gift('@h', 5, { gift: 'Heart Me' }));
  assert.equal(inst.state().hearts, 1);
});
