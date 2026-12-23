// JSON export and import of a full duel log: pretty serialization, structural validation,
// hash re-computation and, when both bots are known to this build, a full re-simulation check.
(function (global) {
  'use strict';

  const Engine = global.BotArenaEngine;
  const Bots = global.BotArenaBots;

  /** A duel log as pretty JSON, ready to paste or download. */
  function toJSON(log) {
    return JSON.stringify(log, null, 2);
  }

  /** Structural checks for an imported log; returns a list of problems (empty = sound shape). */
  function validateStructure(log) {
    const problems = [];
    const isInt = (v) => Number.isInteger(v);
    if (!log || typeof log !== 'object' || Array.isArray(log)) return ['the log is not an object'];
    if (log.version !== Engine.LOG_VERSION) problems.push(`unknown log version "${log.version}" (expected ${Engine.LOG_VERSION})`);
    if (typeof log.seed !== 'string' || log.seed.length === 0) problems.push('seed is missing');
    if (!log.bots || typeof log.bots.A?.name !== 'string' || typeof log.bots.B?.name !== 'string') {
      problems.push('bots.A.name / bots.B.name are missing');
    }
    if (!Array.isArray(log.orders) || log.orders.length !== Engine.ORDER_COUNT) {
      problems.push(`orders must hold ${Engine.ORDER_COUNT} orders`);
    } else {
      log.orders.forEach((o, i) => {
        if (!o || o.index !== i || !isInt(o.size) || o.size < Engine.MIN_SIZE || o.size > Engine.MAX_SIZE
          || !isInt(o.ceiling) || o.ceiling < Engine.MIN_CEILING || o.ceiling > Engine.MAX_CEILING) {
          problems.push(`orders[${i}] is not a BotArena order (size ${Engine.MIN_SIZE}–${Engine.MAX_SIZE}, ceiling ${Engine.MIN_CEILING}–${Engine.MAX_CEILING})`);
        }
      });
    }
    if (!Array.isArray(log.rounds) || log.rounds.length !== 2) {
      problems.push('rounds must hold 2 playings');
    } else {
      log.rounds.forEach((r, ri) => {
        if (!r || (r.round !== 1 && r.round !== 2)) problems.push(`rounds[${ri}].round must be 1 or 2`);
        if (!Array.isArray(r.steps) || r.steps.length !== Engine.ORDER_COUNT) {
          problems.push(`rounds[${ri}].steps must hold ${Engine.ORDER_COUNT} steps`);
          return;
        }
        r.steps.forEach((s, si) => {
          if (!s || s.orderIndex !== si || !isInt(s.size) || !isInt(s.ceiling)) {
            problems.push(`rounds[${ri}].steps[${si}] is not a step`);
            return;
          }
          for (const side of ['A', 'B']) {
            const seat = s[side];
            if (!seat || typeof seat.name !== 'string'
              || !(seat.bid === null || seat.bid === undefined || isInt(seat.bid))) {
              problems.push(`rounds[${ri}].steps[${si}].${side} is not a seat entry`);
            }
          }
          if (s.winner !== null && s.winner !== 'A' && s.winner !== 'B') {
            problems.push(`rounds[${ri}].steps[${si}].winner must be A, B or null`);
          }
        });
      });
    }
    if (!log.totals || !Number.isFinite(log.totals.A) || !Number.isFinite(log.totals.B)) {
      problems.push('totals.A / totals.B are missing');
    }
    if (typeof log.hash !== 'string' || !/^[0-9a-f]{8}$/.test(log.hash)) problems.push('hash is not 8 hex digits');
    return problems;
  }

  /**
   * Parse and check an exported log. Returns {ok:false, error} or
   * {ok:true, log, verify} where verify says whether the hash matched and whether a
   * re-simulation with this build's bots reproduced the log exactly.
   */
  function fromJSON(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      return { ok: false, error: `Not valid JSON: ${err.message}` };
    }
    const problems = validateStructure(data);
    if (problems.length > 0) return { ok: false, error: problems.join(' ') };
    const log = data;
    const recomputedHash = Engine.hashLog(log);
    const verify = { recordedHash: log.hash, recomputedHash, hashMatches: recomputedHash === log.hash, resimulates: null };
    if (!verify.hashMatches) verify.note = 'Hash mismatch: the log was edited or written by another build.';
    const knownA = Bots.ALL_BOTS.find((b) => b.name === log.bots.A.name);
    const knownB = Bots.ALL_BOTS.find((b) => b.name === log.bots.B.name);
    if (knownA && knownB) {
      const replayed = Engine.playDuel(knownA, knownB, log.seed);
      verify.resimulates = JSON.stringify(replayed) === JSON.stringify(log);
      if (!verify.resimulates) verify.note = 'The log does not match a fresh simulation with this build’s bots.';
    } else {
      verify.note = 'One or both bots are not in this build; showing the log as recorded.';
    }
    return { ok: true, log, verify };
  }

  /** Offer a text file for download via a blob URL (no network involved). */
  function downloadText(filename, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  global.BotArenaLog = { toJSON, fromJSON, validateStructure, downloadText };
})(globalThis);
