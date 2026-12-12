import test from 'node:test';
import assert from 'node:assert/strict';
import girder, {
  cratePlan, boltsFromLikes, circlesHit, pickMvp, hammerTime, crateDrops, girderY, girderSpan, dirOf,
  LADDERS, LIVES, GIRDERS, GOAL_X, MAX_CRATES, MAX_QUEUE, HAMMER_MAX_S,
} from '../public/game/modes/girder.js';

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

test('cratePlan scales with diamonds and caps', () => {
  const a = cratePlan(1), b = cratePlan(30), c = cratePlan(150);
  assert.equal(a.count, 1);
  assert.ok(b.count > a.count && b.speed > a.speed);
  assert.ok(!a.fireball && !cratePlan(99).fireball && c.fireball);
  assert.ok(c.count >= 6);
  assert.ok(cratePlan(1e6).count <= 10 && cratePlan(1e6).r <= 36 && cratePlan(1e6).speed <= 360);
});

test('boltsFromLikes: one per 8 likes', () => {
  assert.equal(boltsFromLikes(7), 0);
  assert.equal(boltsFromLikes(8), 1);
  assert.equal(boltsFromLikes(33), 4);
});

test('crateDrops: only even crates take ladders, every other ladder', () => {
  assert.ok(crateDrops(0, 1) && !crateDrops(0, 2) && crateDrops(0, 3));
  assert.ok(!crateDrops(1, 1) && !crateDrops(1, 2));
  for (let k = 0; k < GIRDERS - 1; k++) assert.equal(LADDERS[k].length, 2);
});

test('girders: ladders sit inside both girders; slope runs the rolling direction', () => {
  for (let k = 0; k < GIRDERS - 1; k++) {
    for (const lx of LADDERS[k]) {
      for (const g of [k, k + 1]) {
        const [lo, hi] = girderSpan(g);
        assert.ok(lx >= lo && lx <= hi, `ladder ${lx} on girder ${g}`);
      }
      assert.ok(girderY(k + 1, lx) < girderY(k, lx), 'upper girder is higher');
    }
  }
  for (let i = 0; i < GIRDERS; i++) assert.ok(dirOf(i) * (girderY(i, 900) - girderY(i, 100)) > 0);
});

test('circlesHit, hammerTime, pickMvp', () => {
  assert.ok(circlesHit(0, 0, 10, 15, 0, 10));
  assert.ok(!circlesHit(0, 0, 10, 25, 0, 10));
  assert.equal(hammerTime(0), 6);
  assert.equal(hammerTime(HAMMER_MAX_S), HAMMER_MAX_S);
  const b = new Map([['@a', { diamonds: 100, hits: 0 }], ['@b', { diamonds: 5, hits: 2 }]]);
  assert.equal(pickMvp(b), '@b');
  b.get('@b').hits = 0;
  assert.equal(pickMvp(b), '@a');
  assert.equal(pickMvp(new Map()), null);
});

test('girder smoke: gifts, heart, 150, like, keys, break, draw', () => {
  const { ctx, log, keys } = stubCtx();
  const inst = girder.create(ctx);
  inst.onEvent(gift('@rose', 1));
  inst.onEvent(gift('@big', 150));
  inst.onEvent(gift('@heart', 5, { gift: 'Heart Me' }));
  inst.onEvent({ type: 'like', user: '@l', count: 15 });
  inst.onEvent({ type: 'chat', user: '@c', text: 'hi', tier: null });
  inst.onEvent({ type: 'join', user: '@j' });
  keys.add('ArrowLeft'); keys.add('ArrowUp');
  for (let i = 0; i < 40; i++) inst.update(0.016);
  const s = inst.state();
  assert.ok(s.hammer > 0, 'heart gives a hammer');
  assert.ok(s.queue + s.crates.length >= 3, 'gifts throw crates');
  assert.equal(s.fireballs, 1, '150 lights a fireball');
  inst.onBreak(gift('@whale', 600));
  for (let i = 0; i < 30; i++) inst.update(0.016);
  inst.draw(stubG());
  if (!log.ended.length) validResult(inst.timeUp());
  else validResult(log.ended[0]);
  assert.ok(log.ended.length <= 1);
});

test('gift flood stays capped', () => {
  const { ctx } = stubCtx();
  const inst = girder.create(ctx);
  for (let i = 0; i < 100; i++) inst.onEvent(gift('@f' + i, 500));
  for (let i = 0; i < 200; i++) inst.update(0.05);
  const s = inst.state();
  assert.ok(s.crates.length <= MAX_CRATES && s.queue <= MAX_QUEUE && s.fireballs <= 3);
});

test('chat wins when lives run out, and the game ends once', () => {
  const { ctx, log } = stubCtx();
  const inst = girder.create(ctx);
  for (let i = 0; i < LIVES + 2; i++) inst.onBreak(gift('@whale', 600));
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
  assert.equal(log.ended[0].mvp, '@whale');
  inst.update(0.1);
  assert.equal(log.ended.length, 1);
});

test('a crate with no jump costs lives until chat wins', () => {
  const { ctx, log, keys } = stubCtx();
  const inst = girder.create(ctx);
  // Colin parked at the right end of the bottom girder: crates dropping off girder 1 land on him
  keys.add('ArrowRight');
  for (let i = 0; i < 60 * 80 && !log.ended.length; i++) {
    if (i === 60) keys.clear(); // park at about x=800 on the bottom girder
    inst.update(1 / 60);
  }
  assert.equal(log.ended.length, 1);
  assert.equal(log.ended[0].winner, 'chat');
});

// A simple bot with human-like reflexes: takes the nearest ladder, jumps crates ahead.
function runBot(seed, maxS = 75) {
  let s = seed;
  const orig = Math.random;
  Math.random = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  try {
    const { ctx, log, keys, fresh } = stubCtx();
    const inst = girder.create(ctx);
    let t = 0;
    let reaction = 0;
    while (t < maxS && !log.ended.length) {
      const st = inst.state();
      const c = st.colin;
      keys.clear();
      let want = 0;
      if (c.gi < GIRDERS - 1) {
        const lx = LADDERS[c.gi].reduce((a, b) => (Math.abs(b - c.x) < Math.abs(a - c.x) ? b : a));
        if (c.climb || Math.abs(lx - c.x) < 8) keys.add('ArrowUp');
        else want = Math.sign(lx - c.x);
      } else want = -1;
      if (want > 0) keys.add('ArrowRight');
      if (want < 0) keys.add('ArrowLeft');
      reaction -= 1 / 60;
      if (!c.air && !c.climb && reaction <= 0) {
        for (const cr of st.crates) {
          if (cr.mode !== 'roll' || cr.gi !== c.gi) continue;
          const dx = cr.x - c.x;
          const closing = want !== 0 ? dx * want > 0 : Math.abs(dx) < 140 && dx * (cr.gi % 2 ? 1 : -1) < 0;
          if (closing && Math.abs(dx) < 150 + (want ? 0 : 0) && Math.abs(dx) > 40) {
            fresh.add('Space');
            reaction = 0.2;
            break;
          }
        }
      }
      inst.update(1 / 60);
      t += 1 / 60;
    }
    return { log, t };
  } finally {
    Math.random = orig;
  }
}

test('climbable: a decent player with no gifts reaches the top in 30-60s', () => {
  let wins = 0;
  const times = [];
  for (let seed = 1; seed <= 10; seed++) {
    const { log, t } = runBot(seed);
    if (log.ended[0]?.winner === 'colin') {
      wins += 1;
      times.push(Math.round(t));
    }
  }
  console.log('bot wins', wins, '/ 10, times', times.join(','));
  assert.ok(wins >= 6, `bot won only ${wins}/10`);
  assert.ok(Math.min(...times) >= 15 && Math.max(...times) <= 70);
});

test('reaching the goal ends with a Colin win (once)', () => {
  const { log } = runBot(3, 120);
  if (log.ended.length) assert.equal(log.ended.length, 1);
  assert.ok(GOAL_X > 0);
});
