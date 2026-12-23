// BotArena engine self-tests, run with Node 22.18+ (Node's native TypeScript/ESM support):
//   node tests/engine.test.mjs
//
// The game sources are plain classic scripts that attach to globalThis, so importing them as
// ES modules here exercises exactly the code the browser runs.
import assert from 'node:assert/strict';

await import('../game/src/rng.js');
await import('../game/src/engine.js');
await import('../game/src/bots.js');
await import('../game/src/league.js');
await import('../game/src/logio.js');

const RNG = globalThis.BotArenaRNG;
const Engine = globalThis.BotArenaEngine;
const Bots = globalThis.BotArenaBots;
const League = globalThis.BotArenaLeague;
const LogIO = globalThis.BotArenaLog;

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok    ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}`);
    console.error(err?.stack ?? err);
  }
}

const sprint = Bots.findBot('Sprint v2');
const marge = Bots.findBot('Marge v2');
const taktik = Bots.findBot('Taktik v2');
const zufall = Bots.findBot('Zufall-fix v2');
const chef = Bots.findBot('Chef v2');

// ---- orders ----

test('buildOrders yields 30 in-range orders fixed by the seed', () => {
  const a = Engine.buildOrders('seed-x');
  assert.equal(a.length, Engine.ORDER_COUNT);
  for (const [i, o] of a.entries()) {
    assert.equal(o.index, i);
    assert.ok(o.size >= 1 && o.size <= 5);
    assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
  }
  assert.deepEqual(a, Engine.buildOrders('seed-x'));
  assert.notDeepEqual(a, Engine.buildOrders('seed-y'));
});

// ---- determinism ----

for (const [a, b] of [[sprint, zufall], [taktik, marge], [chef, sprint], [zufall, chef]]) {
  test(`playDuel(${a.name}, ${b.name}) is byte-identical across runs`, () => {
    const x = Engine.playDuel(a, b, 'det-seed');
    const y = Engine.playDuel(a, b, 'det-seed');
    assert.equal(JSON.stringify(x), JSON.stringify(y));
    assert.equal(x.hash, y.hash);
  });
}

test('every built-in bot answers the same view with the same bid', () => {
  const view = Engine.makeView('b', 1, 7, 23, { index: 7, size: 3, ceiling: 20 }, 18);
  for (const bot of Bots.ALL_BOTS) {
    const first = JSON.stringify(bot.bot(view));
    for (let i = 0; i < 50; i++) assert.equal(JSON.stringify(bot.bot(view)), first, bot.name);
  }
});

test('Zufall-fix varies across orders but repeats for the same order', () => {
  const bids = [];
  for (let i = 0; i < 30; i++) {
    const order = { index: i, size: 2, ceiling: 20 };
    const view = Engine.makeView('s', 1, i, 30 - i, order, 24);
    bids.push(JSON.stringify(zufall.bot(view)));
  }
  assert.ok(new Set(bids).size > 1, 'a seeded bot should not bid identically everywhere');
});

// ---- rules fidelity ----

test('winning bids respect cost, ceiling and capacity; capacity is spent', () => {
  for (const seed of ['r1', 'r2', 'r3']) {
    const log = Engine.playDuel(taktik, zufall, seed);
    for (const round of log.rounds) {
      let capA = Engine.START_CAPACITY;
      let capB = Engine.START_CAPACITY;
      for (const step of round.steps) {
        assert.equal(step.A.capacityBefore, capA);
        assert.equal(step.B.capacityBefore, capB);
        if (step.winner === 'A') {
          assert.ok(step.A.bid > step.size * Engine.COST_PER_UNIT, 'bid must be above cost');
          assert.ok(step.A.bid <= step.ceiling, 'bid must not exceed the ceiling');
          assert.ok(step.A.bid === Math.min(step.A.bid, step.B.bid ?? Infinity) || step.A.bid < step.B.bid || !step.B.valid);
        }
        if (step.winner === 'A') capA -= step.size;
        if (step.winner === 'B') capB -= step.size;
        assert.equal(step.capacityAfterA, capA);
        assert.equal(step.capacityAfterB, capB);
        const loserBid = step.winner === 'A' ? step.B : step.winner === 'B' ? step.A : null;
        if (loserBid) {
          assert.ok(!Engine.isValidBid(loserBid.bid, step, loserBid.capacityBefore)
            || (step.winner === 'A' ? step.A.bid : step.A.bid) <= loserBid.bid,
            'a valid loser bid must not be lower than the winner bid');
        }
      }
      assert.ok(capA <= Engine.START_CAPACITY && capB <= Engine.START_CAPACITY);
    }
  }
});

test('profits and totals add up across the seat-swap playings', () => {
  const log = Engine.playDuel(marge, chef, 'totals');
  // Bot A sits on seat A in playing 1 and on seat B in playing 2 (seats swapped).
  let a = 0;
  let b = 0;
  for (const step of log.rounds[0].steps) {
    a += step.profitA ?? 0;
    b += step.profitB ?? 0;
  }
  for (const step of log.rounds[1].steps) {
    a += step.profitB ?? 0;
    b += step.profitA ?? 0;
  }
  assert.equal(log.totals.A, a);
  assert.equal(log.totals.B, b);
  assert.equal(log.totals.A, log.rounds[0].scoreA + log.rounds[1].scoreB);
  assert.equal(log.totals.B, log.rounds[0].scoreB + log.rounds[1].scoreA);
  assert.ok(['A', 'B', 'draw'].includes(log.totals.outcome));
});

test('each playing starts from 24 capacity independently', () => {
  const log = Engine.playDuel(sprint, marge, 'caps');
  for (const round of log.rounds) {
    assert.equal(round.steps[0].A.capacityBefore, Engine.START_CAPACITY);
    assert.equal(round.steps[0].B.capacityBefore, Engine.START_CAPACITY);
  }
});

test('a low-ceiling order nobody can bid goes to nobody', () => {
  const order = { index: 0, size: 5, ceiling: 8 }; // cost 15 > ceiling 8: no valid bid exists
  const view = Engine.makeView('s', 1, 0, 30, order, 24);
  for (const bot of Bots.ALL_BOTS) {
    const answer = bot.bot(view);
    assert.ok(!answer || !Number.isInteger(answer.bid), `${bot.name} must pass`);
  }
  assert.ok(Engine.buildOrders('any').every((o) => o.ceiling >= 8));
});

test('equal valid bids go to the left seat, in both playings', () => {
  // Both bots bid the order's ceiling − 1 (a valid, equal bid wherever a bid is possible).
  const flat = (name) => ({ name, bot: (view) => ({ bid: view.ceiling - 1 }) });
  const custom = Engine.playDuel(flat('Flat A'), flat('Flat B'), 'ties');
  let tiesSeen = 0;
  for (const round of custom.rounds) {
    for (const step of round.steps) {
      if (step.A.valid && step.B.valid && step.A.bid === step.B.bid) {
        tiesSeen++;
        assert.equal(step.winner, 'A', 'seat priority is fixed: left seat wins equal bids');
      }
    }
  }
  assert.ok(tiesSeen >= 10, 'the flat bots should tie often');
});

test('isValidBid rejects out-of-range, below-cost and short-capacity bids', () => {
  const order = { index: 0, size: 3, ceiling: 20 };
  assert.equal(Engine.isValidBid(10, order, 24), true); // cost 9 < 10 <= 20
  assert.equal(Engine.isValidBid(9, order, 24), false); // must be strictly above cost
  assert.equal(Engine.isValidBid(21, order, 24), false); // above ceiling
  assert.equal(Engine.isValidBid(10.5, order, 24), false); // not an integer
  assert.equal(Engine.isValidBid(10, order, 2), false); // not enough capacity
  assert.equal(Engine.isValidBid(0, order, 24), false);
});

// ---- hash ----

test('the duel-log hash is stable and sensitive to a single bid', () => {
  const log = Engine.playDuel(taktik, marge, 'hash');
  const tampered = JSON.parse(JSON.stringify(log));
  tampered.rounds[0].steps[3].A.bid = (tampered.rounds[0].steps[3].A.bid ?? 4) + 1;
  assert.equal(/^[0-9a-f]{8}$/.test(log.hash), true);
  assert.equal(Engine.hashLog(log), log.hash);
  assert.notEqual(Engine.hashLog(tampered), log.hash);
});

// ---- leaderboard ----

test('round-robin plays every pair, both seat orders, every seed', () => {
  const names = [sprint.name, marge.name, chef.name];
  const result = League.runRoundRobin(names, ['l1', 'l2', 'l3']);
  assert.equal(result.duels.length, 3 * 2 * 3); // pairs × seat orders × seeds
  for (const row of result.rows) {
    assert.equal(row.played, 2 * 3 * (names.length - 1));
    assert.equal(row.points, row.wins * 3 + row.draws);
    assert.equal(row.wins + row.draws + row.losses, row.played);
  }
  const points = result.rows.map((r) => r.points);
  assert.deepEqual(points, [...points].sort((x, y) => y - x));
});

// ---- version comparison ----

test('compareVersions runs both versions on identical opponents and seeds', () => {
  const result = League.compareVersions('marge', 'v1', 'v2');
  assert.equal(result.opponents.length, League.COMPARE_OPPONENT_COUNT);
  assert.equal(result.seeds.length, League.COMPARE_SEEDS.length);
  assert.equal(result.X.played, result.opponents.length * result.seeds.length);
  assert.equal(result.Y.played, result.X.played);
  for (const c of result.changed) {
    assert.ok(['A', 'B', null].includes(c.X.winner));
    assert.ok(['A', 'B', null].includes(c.Y.winner));
  }
});

// ---- JSON export / import ----

test('a duel log round-trips through JSON with a full re-simulation match', () => {
  const log = Engine.playDuel(sprint, chef, 'export-1');
  const text = LogIO.toJSON(log);
  const back = LogIO.fromJSON(text);
  assert.equal(back.ok, true);
  assert.equal(back.verify.hashMatches, true);
  assert.equal(back.verify.resimulates, true);
  assert.deepEqual(back.log, log);
});

test('an edited log is flagged (hash mismatch / simulation mismatch)', () => {
  const log = Engine.playDuel(taktik, zufall, 'export-2');
  const tampered = JSON.parse(LogIO.toJSON(log));
  tampered.rounds[1].steps[10].B.bid = 27;
  const back = LogIO.fromJSON(JSON.stringify(tampered));
  assert.equal(back.ok, true);
  assert.equal(back.verify.hashMatches, false);
});

test('malformed logs are rejected with a reason', () => {
  assert.equal(LogIO.fromJSON('nope').ok, false);
  assert.equal(LogIO.fromJSON('{}').ok, false);
  assert.equal(LogIO.fromJSON(JSON.stringify({ version: Engine.LOG_VERSION })).ok, false);
});

// ---- RNG sanity ----

test('mulberry32 streams are reproducible', () => {
  const mk = () => {
    const rng = RNG.mulberry32(123456789);
    return [rng(), rng(), rng()];
  };
  assert.deepEqual(mk(), mk());
  assert.equal(RNG.hashString('abc'), RNG.hashString('abc'));
  assert.notEqual(RNG.hashString('abc'), RNG.hashString('abd'));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
