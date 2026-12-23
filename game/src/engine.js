// The BotArena duel engine: order generation, sealed-bid resolution, the seat-swap second playing,
// per-step explanations and the duel-log hash. Pure functions only — the same seed and the same
// two bots always produce byte-identical logs.
(function (global) {
  'use strict';

  const RNG = global.BotArenaRNG;

  const LOG_VERSION = 'botarena-log/v1';
  const ORDER_COUNT = 30;
  const START_CAPACITY = 24;
  const COST_PER_UNIT = 3;
  const MIN_SIZE = 1;
  const MAX_SIZE = 5;
  const MIN_CEILING = 8;
  const MAX_CEILING = 28;

  /** The 30 delivery orders of a duel, fixed by the seed: size 1–5 units, ceiling 8–28 points. */
  function buildOrders(seed) {
    const rng = RNG.streamFor(seed, 'orders');
    const orders = [];
    for (let i = 0; i < ORDER_COUNT; i++) {
      const size = MIN_SIZE + Math.floor(rng() * (MAX_SIZE - MIN_SIZE + 1));
      const ceiling = MIN_CEILING + Math.floor(rng() * (MAX_CEILING - MIN_CEILING + 1));
      orders.push({ index: i, size, ceiling });
    }
    return orders;
  }

  /**
   * A bid is valid only if it is a whole number above the bot's cost (3 points per capacity
   * unit), not above the order's price ceiling, and the bot has enough capacity left.
   */
  function isValidBid(bid, order, capacity) {
    return Number.isInteger(bid)
      && bid >= 1
      && bid > order.size * COST_PER_UNIT
      && bid <= order.ceiling
      && capacity >= order.size;
  }

  /** What a bot sees on one order: the order, its own remaining capacity, where it stands in the duel. */
  function makeView(seed, round, orderIndex, ordersLeft, order, capacity) {
    return {
      seed,
      round,
      orderIndex,
      ordersLeft,
      size: order.size,
      ceiling: order.ceiling,
      capacity,
    };
  }

  /** Ask a seat's bot for its bid; anything but {bid: integer} counts as a pass, never as a crash. */
  function askBot(seat, view) {
    let answer = null;
    try {
      answer = seat.bot(view);
    } catch (err) {
      return null;
    }
    if (answer && typeof answer === 'object' && Number.isInteger(answer.bid)) {
      return answer.bid;
    }
    return null;
  }

  /**
   * One playing of the 30 orders by two bots in fixed seats.
   * Equal valid bids go to the left seat (A): a fixed seat priority, shown in the UI.
   */
  function playRound(seatA, seatB, seed, round, orders) {
    let capacityA = START_CAPACITY;
    let capacityB = START_CAPACITY;
    let scoreA = 0;
    let scoreB = 0;
    const steps = [];
    for (const order of orders) {
      const ordersLeft = orders.length - order.index;
      const bidA = askBot(seatA, makeView(seed, round, order.index, ordersLeft, order, capacityA));
      const bidB = askBot(seatB, makeView(seed, round, order.index, ordersLeft, order, capacityB));
      const validA = isValidBid(bidA, order, capacityA);
      const validB = isValidBid(bidB, order, capacityB);

      let winner = null; // 'A' | 'B' | null (nobody made a valid bid)
      if (validA && validB) {
        if (bidA < bidB) winner = 'A';
        else if (bidB < bidA) winner = 'B';
        else winner = 'A'; // equal bids: fixed seat priority, left seat wins
      } else if (validA) {
        winner = 'A';
      } else if (validB) {
        winner = 'B';
      }

      const step = {
        orderIndex: order.index,
        size: order.size,
        ceiling: order.ceiling,
        A: { name: seatA.name, bid: bidA, valid: validA, capacityBefore: capacityA },
        B: { name: seatB.name, bid: bidB, valid: validB, capacityBefore: capacityB },
        winner,
      };
      if (winner === 'A') {
        capacityA -= order.size;
        step.profitA = bidA - order.size * COST_PER_UNIT;
        scoreA += step.profitA;
      } else if (winner === 'B') {
        capacityB -= order.size;
        step.profitB = bidB - order.size * COST_PER_UNIT;
        scoreB += step.profitB;
      }
      step.capacityAfterA = capacityA;
      step.capacityAfterB = capacityB;
      step.scoreA = scoreA;
      step.scoreB = scoreB;
      steps.push(step);
    }
    return {
      round,
      seatA: seatA.name,
      seatB: seatB.name,
      steps,
      capacityA,
      capacityB,
      scoreA,
      scoreB,
    };
  }

  /**
   * A full duel: the same 30 orders played twice, seats swapped in the second playing, each
   * bot starting again with 24 capacity units. The higher total score wins; equal totals draw.
   */
  function playDuel(botA, botB, seed) {
    const orders = buildOrders(seed);
    const rounds = [
      playRound(botA, botB, seed, 1, orders),
      playRound(botB, botA, seed, 2, orders),
    ];
    const totalA = rounds[0].scoreA + rounds[1].scoreB; // bot A sits on seat B in round 2
    const totalB = rounds[0].scoreB + rounds[1].scoreA;
    const outcome = totalA > totalB ? 'A' : totalB > totalA ? 'B' : 'draw';
    const log = {
      version: LOG_VERSION,
      seed,
      bots: { A: { name: botA.name }, B: { name: botB.name } },
      orders,
      rounds,
      totals: { A: totalA, B: totalB, outcome },
    };
    log.hash = hashLog(log);
    return log;
  }

  /** Total steps in a log: 30 orders × 2 playings = 60. */
  function totalSteps(log) {
    return log.rounds.reduce((sum, r) => sum + r.steps.length, 0);
  }

  /** The i-th step (0-based, across both playings) with the round it belongs to. */
  function stepAt(log, i) {
    for (const round of log.rounds) {
      if (i < round.steps.length) {
        return { round, step: round.steps[i], seatA: round.seatA, seatB: round.seatB };
      }
      i -= round.steps.length;
    }
    throw new Error('step index out of range');
  }

  /** A canonical one-line rendering of a log: the input to its hash. */
  function canonicalText(log) {
    const bidToken = (s) => (s.bid === null || s.bid === undefined ? 'p' : String(s.bid));
    let text = `${log.version}|${log.seed}|${log.bots.A.name}|${log.bots.B.name}`;
    for (const round of log.rounds) {
      for (const step of round.steps) {
        text += `|${round.round}:${step.orderIndex}:${step.size}:${step.ceiling}`
          + `:A:${bidToken(step.A)}:B:${bidToken(step.B)}:W:${step.winner === null ? '-' : step.winner}`;
      }
    }
    return text;
  }

  /** The duel-log hash shown on the arena and replay screens (8 hex digits, stable across runs). */
  function hashLog(log) {
    return RNG.hashString(canonicalText(log));
  }

  /** Why each seat bid as it did (or passed), for the replay's explanation line. */
  function bidNote(step, side) {
    const s = step[side];
    const name = s.name;
    if (s.bid === null || s.bid === undefined) return `${name} passed`;
    if (!s.valid) {
      if (s.capacityBefore < step.size) {
        return `${name} bid ${s.bid} — invalid, only ${s.capacityBefore} capacity left for ${step.size} units`;
      }
      if (s.bid <= step.size * COST_PER_UNIT) {
        return `${name} bid ${s.bid} — invalid, not above cost ${step.size * COST_PER_UNIT}`;
      }
      return `${name} bid ${s.bid} — invalid, above the ceiling ${step.ceiling}`;
    }
    return `${name} bid ${s.bid}`;
  }

  /** Why the order went the way it went: lowest valid bid, seat priority, or nobody. */
  function resultNote(step) {
    const cost = step.size * COST_PER_UNIT;
    if (step.winner === null) return 'No valid bid on either side: the order goes to nobody.';
    const name = step.winner === 'A' ? step.A.name : step.B.name;
    const profit = step.winner === 'A' ? step.profitA : step.profitB;
    const bid = step.winner === 'A' ? step.A.bid : step.B.bid;
    if (step.A.valid && step.B.valid && step.A.bid === step.B.bid) {
      return `${name} wins at equal bids (${bid}): the fixed seat priority gives the left seat the order.`
        + ` Profit ${profit} = bid ${bid} − cost ${cost}.`;
    }
    return `${name} wins with the lowest valid bid ${bid}. Profit ${profit} = bid ${bid} − cost ${cost}.`;
  }

  /** Both explanation lines for one step, for the replay screen. */
  function stepNotes(step) {
    return { A: bidNote(step, 'A'), B: bidNote(step, 'B'), result: resultNote(step) };
  }

  global.BotArenaEngine = {
    LOG_VERSION,
    ORDER_COUNT,
    START_CAPACITY,
    COST_PER_UNIT,
    MIN_SIZE,
    MAX_SIZE,
    MIN_CEILING,
    MAX_CEILING,
    buildOrders,
    isValidBid,
    makeView,
    playDuel,
    totalSteps,
    stepAt,
    hashLog,
    canonicalText,
    stepNotes,
  };
})(globalThis);
