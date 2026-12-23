// The built-in bot families and their versions. Every bot is a pure, deterministic function of
// the visible view: same view in, same bid out — no clock, no Math.random, no hidden state.
// Each family ships two versions so the Versions screen can compare them on identical tasks.
(function (global) {
  'use strict';

  const RNG = global.BotArenaRNG;

  // ---- Sprint: chase volume ----

  /** Sprint v1: whenever a legal bid exists, bid the lowest legal price (cost + 1). */
  function sprintV1(view) {
    if (view.capacity < view.size) return { pass: true };
    const bid = view.size * 3 + 1;
    if (bid > view.ceiling) return { pass: true };
    return { bid };
  }

  /** Sprint v2: as v1, but saves capacity by skipping orders whose whole margin is 1 point. */
  function sprintV2(view) {
    const margin = view.ceiling - view.size * 3;
    if (margin < 2) return { pass: true };
    return sprintV1(view);
  }

  // ---- Marge: chase margin ----

  /** Marge bids a fixed share of the order's possible margin, and never for less than 2. */
  function margeBid(view, share) {
    const margin = view.ceiling - view.size * 3;
    if (view.capacity < view.size || margin < 2) return { pass: true };
    const bid = view.size * 3 + Math.max(2, Math.ceil(margin * share));
    return { bid };
  }

  const margeV1 = (view) => margeBid(view, 0.6);
  const margeV2 = (view) => margeBid(view, 0.45);

  // ---- Taktik: adapt to capacity left and orders to come ----

  /**
   * Taktik compares its capacity with a rough need of the orders still ahead. Roomy, it bids
   * the full ceiling for the best margin; tight, it spends capacity only on clearly profitable
   * orders and grabs them as cheaply as possible.
   */
  function taktikBid(view, reservePerOrder) {
    if (view.capacity < view.size) return { pass: true };
    const margin = view.ceiling - view.size * 3;
    const expectedNeed = view.ordersLeft * reservePerOrder;
    if (view.capacity > expectedNeed) {
      if (margin < 1) return { pass: true };
      return { bid: view.ceiling };
    }
    if (margin < view.size) return { pass: true };
    return { bid: view.size * 3 + 1 };
  }

  const taktikV1 = (view) => taktikBid(view, 2);
  const taktikV2 = (view) => taktikBid(view, 1.5);

  // ---- Zufall-fix: seeded pseudo-random ----

  /**
   * Zufall-fix draws its randomness from the duel seed, the playing and the order index —
   * the same duel therefore produces the same bids every time it is replayed.
   */
  function zufallBid(view, passShare) {
    if (view.capacity < view.size) return { pass: true };
    const margin = view.ceiling - view.size * 3;
    if (margin < 1) return { pass: true };
    const rng = RNG.streamFor(view.seed, `zufall:${view.round}:${view.orderIndex}`);
    if (rng() < passShare) return { pass: true };
    const bid = view.size * 3 + 1 + Math.floor(rng() * margin);
    return { bid: Math.min(bid, view.ceiling) };
  }

  const zufallV1 = (view) => zufallBid(view, 0.25);
  const zufallV2 = (view) => zufallBid(view, 0.1);

  // ---- Chef: pick the big orders, let the crumbs go ----

  /** Chef only bids on orders whose margin per unit clears a bar, and bids a share of the margin. */
  function chefBid(view, minMarginPerUnit, share) {
    const margin = view.ceiling - view.size * 3;
    if (view.capacity < view.size) return { pass: true };
    if (margin < view.size * minMarginPerUnit) return { pass: true };
    const bid = view.size * 3 + Math.max(1, Math.ceil(margin * share));
    return { bid: Math.min(bid, view.ceiling) };
  }

  const chefV1 = (view) => chefBid(view, 1.5, 0.4);
  const chefV2 = (view) => chefBid(view, 1.0, 0.5);

  // ---- The registry the app reads ----

  const FAMILIES = [
    {
      id: 'sprint',
      label: 'Sprint',
      blurb: 'Bids the lowest valid price (cost + 1) to win as many orders as possible.',
      versions: [
        { id: 'v1', label: 'Sprint v1', bot: sprintV1 },
        { id: 'v2', label: 'Sprint v2', bot: sprintV2 },
      ],
    },
    {
      id: 'marge',
      label: 'Marge',
      blurb: 'Bids for margin: a fixed share of each order’s possible profit.',
      versions: [
        { id: 'v1', label: 'Marge v1', bot: margeV1 },
        { id: 'v2', label: 'Marge v2', bot: margeV2 },
      ],
    },
    {
      id: 'taktik',
      label: 'Taktik',
      blurb: 'Adapts to remaining capacity and orders left: full-price bids when roomy, cheap grabs when tight.',
      versions: [
        { id: 'v1', label: 'Taktik v1', bot: taktikV1 },
        { id: 'v2', label: 'Taktik v2', bot: taktikV2 },
      ],
    },
    {
      id: 'zufall',
      label: 'Zufall-fix',
      blurb: 'Seeded pseudo-random bids — deterministic for a given seed, playing and order.',
      versions: [
        { id: 'v1', label: 'Zufall-fix v1', bot: zufallV1 },
        { id: 'v2', label: 'Zufall-fix v2', bot: zufallV2 },
      ],
    },
    {
      id: 'chef',
      label: 'Chef',
      blurb: 'Only bids on orders with a fat margin per unit; leaves the crumbs alone.',
      versions: [
        { id: 'v1', label: 'Chef v1', bot: chefV1 },
        { id: 'v2', label: 'Chef v2', bot: chefV2 },
      ],
    },
  ];

  // The version a family fields on the arena and the leaderboard: its latest.
  for (const family of FAMILIES) {
    family.current = family.versions[family.versions.length - 1];
    for (const version of family.versions) {
      version.family = family.id;
      version.familyLabel = family.label;
      version.name = version.label; // the name the engine records in the duel log
    }
  }

  const ALL_BOTS = FAMILIES.flatMap((f) => f.versions);

  /** A bot by its display name, e.g. 'Taktik v2'; throws on an unknown name. */
  function findBot(name) {
    const bot = ALL_BOTS.find((b) => b.name === name || b.label === name);
    if (!bot) throw new Error(`unknown bot: ${name}`);
    return bot;
  }

  /** The names of the versions fielded by default (one per family, latest version). */
  function currentNames() {
    return FAMILIES.map((f) => f.current.name ?? f.current.label);
  }

  global.BotArenaBots = { FAMILIES, ALL_BOTS, findBot, currentNames };
})(globalThis);
