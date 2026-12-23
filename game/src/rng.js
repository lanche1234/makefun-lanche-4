// Deterministic primitives shared by the duel engine, the bots and the log hash.
// No Math.random and no clock anywhere: every number the game draws comes from a seeded stream.
(function (global) {
  'use strict';

  /** FNV-1a, 32 bit: a short stable digest of a string, shown as 8 hex digits. */
  function hashString(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  /** Map an arbitrary seed string onto a 32-bit PRNG state. */
  function seedToInt(text) {
    return parseInt(hashString(String(text)), 16) >>> 0;
  }

  /**
   * mulberry32: a tiny seeded PRNG. Calling it twice with the same integer yields the
   * same infinite stream of numbers in [0, 1).
   */
  function mulberry32(state) {
    let a = state >>> 0;
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** A seeded stream for one scope, e.g. one order of one duel: mulberry32 over hash(seed + '|' + scope). */
  function streamFor(seed, scope) {
    return mulberry32(seedToInt(seed + '|' + scope));
  }

  global.BotArenaRNG = { hashString, seedToInt, mulberry32, streamFor };
})(globalThis);
