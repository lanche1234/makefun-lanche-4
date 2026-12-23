// Round-robin leaderboard and version comparison over the built-in bots.
// Both are plain simulations through the same duel engine, so they are as deterministic as a duel.
(function (global) {
  'use strict';

  const Engine = global.BotArenaEngine;
  const Bots = global.BotArenaBots;

  /** Fixed seeds: the leaderboard and the comparison always run on the same tasks. */
  const LEAGUE_SEEDS = ['league-1', 'league-2', 'league-3'];
  const COMPARE_SEEDS = ['compare-1', 'compare-2', 'compare-3', 'compare-4', 'compare-5'];
  const COMPARE_OPPONENT_COUNT = 3;

  /** A duel by bot names; throws on an unknown name. */
  function duelByNames(nameA, nameB, seed) {
    return Engine.playDuel(Bots.findBot(nameA), Bots.findBot(nameB), seed);
  }

  /** Credit one finished duel to a bot's row: 3 points a win, 1 a draw. */
  function applyDuel(row, outcome, ownScore) {
    row.played++;
    row.scoreTotal += ownScore;
    if (outcome === 'win') {
      row.wins++;
      row.points += 3;
    } else if (outcome === 'draw') {
      row.draws++;
      row.points += 1;
    } else {
      row.losses++;
    }
  }

  /**
   * Every unordered pair of bots, both seat orders, every seed. Returns sorted rows
   * (points, then wins, then average score) plus the raw duels for inspection.
   */
  function runRoundRobin(names, seeds) {
    const seedList = seeds || LEAGUE_SEEDS;
    const table = new Map();
    for (const name of names) {
      table.set(name, { name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreTotal: 0 });
    }
    const duels = [];
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        for (const seed of seedList) {
          // The pairing runs twice with the seats swapped, as a duel's rules require anyway:
          // each playing below is itself a full seat-swap duel, so both orders of seats appear.
          const ab = duelByNames(names[i], names[j], seed);
          const ba = duelByNames(names[j], names[i], seed);
          duels.push({ seed, home: names[i], away: names[j], log: ab });
          duels.push({ seed, home: names[j], away: names[i], log: ba });
          for (const [home, away, log] of [[names[i], names[j], ab], [names[j], names[i], ba]]) {
            const outcome = log.totals.outcome === 'draw' ? 'draw' : log.totals.outcome === 'A' ? 'win' : 'loss';
            applyDuel(table.get(home), outcome, log.totals.A);
            applyDuel(table.get(away), outcome === 'draw' ? 'draw' : outcome === 'win' ? 'loss' : 'win', log.totals.B);
          }
        }
      }
    }
    const rows = [...table.values()].map((r) => ({
      ...r,
      avgScore: r.played > 0 ? r.scoreTotal / r.played : 0,
    }));
    rows.sort((a, b) =>
      b.points - a.points || b.wins - a.wins || b.avgScore - a.avgScore || a.name.localeCompare(b.name));
    return { rows, duels, seeds: seedList };
  }

  /**
   * Run version X and version Y of one family against the same opponents on the same seeds,
   * and collect the orders where the two duels' results changed.
   */
  function compareVersions(familyId, xId, yId, seeds, opponents) {
    const family = Bots.FAMILIES.find((f) => f.id === familyId);
    if (!family) throw new Error(`unknown family: ${familyId}`);
    const xVersion = family.versions.find((v) => v.id === (xId || 'v1'));
    const yVersion = family.versions.find((v) => v.id === (yId || 'v2'));
    const seedList = seeds || COMPARE_SEEDS;
    const otherFamilies = Bots.FAMILIES.filter((f) => f.id !== familyId).map((f) => f.current);
    const opponentBots = (opponents || otherFamilies).slice(0, COMPARE_OPPONENT_COUNT);

    const tallyX = { label: xVersion.label, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreTotal: 0 };
    const tallyY = { label: yVersion.label, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreTotal: 0 };
    const perOpponent = [];
    const changed = [];

    for (const opponent of opponentBots) {
      const rowX = { wins: 0, draws: 0, losses: 0, scoreTotal: 0 };
      const rowY = { wins: 0, draws: 0, losses: 0, scoreTotal: 0 };
      for (const seed of seedList) {
        const logX = Engine.playDuel(xVersion, opponent, seed);
        const logY = Engine.playDuel(yVersion, opponent, seed);
        for (const [tally, row, log] of [[tallyX, rowX, logX], [tallyY, rowY, logY]]) {
          const outcome = log.totals.outcome === 'draw' ? 'draw' : log.totals.outcome === 'A' ? 'win' : 'loss';
          applyDuel(tally, outcome, log.totals.A);
          if (outcome === 'win') row.wins++;
          else if (outcome === 'draw') row.draws++;
          else row.losses++;
          row.scoreTotal += log.totals.A;
        }
        // Orders where the two duels' results changed: a different winner, or a different profit
        // for either seat (which means the order paid out differently even with the same winner).
        for (let r = 0; r < logX.rounds.length; r++) {
          const stepsX = logX.rounds[r].steps;
          const stepsY = logY.rounds[r].steps;
          for (let i = 0; i < stepsX.length; i++) {
            const sx = stepsX[i];
            const sy = stepsY[i];
            const changedHere = sx.winner !== sy.winner
              || (sx.profitA ?? 0) !== (sy.profitA ?? 0)
              || (sx.profitB ?? 0) !== (sy.profitB ?? 0);
            if (changedHere) {
              changed.push({
                opponent: opponent.label,
                seed,
                round: r + 1,
                orderIndex: sx.orderIndex,
                size: sx.size,
                ceiling: sx.ceiling,
                X: { label: xVersion.label, bid: sx.A.bid, winner: sx.winner },
                Y: { label: yVersion.label, bid: sy.A.bid, winner: sy.winner },
              });
            }
          }
        }
      }
      perOpponent.push({ opponent: opponent.label, X: rowX, Y: rowY });
    }

    return {
      family: family.label,
      vX: xVersion.label,
      vY: yVersion.label,
      opponents: opponentBots.map((o) => o.label),
      seeds: seedList,
      X: tallyX,
      Y: tallyY,
      perOpponent,
      changed,
    };
  }

  global.BotArenaLeague = {
    LEAGUE_SEEDS,
    COMPARE_SEEDS,
    COMPARE_OPPONENT_COUNT,
    duelByNames,
    runRoundRobin,
    compareVersions,
  };
})(globalThis);
