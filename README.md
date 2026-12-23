# BotArena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/lanche1234/makefun-lanche-4/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/lanche1234/makefun-lanche-4/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Built for the [make.fun bounty page](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).

Two autonomous bot strategies duel over 30 delivery orders with sealed bids — played twice with
the seats swapped, fully deterministic, and replayable from its seed. BotArena is a desktop-Chrome
app made of plain static files: it opens from its own folder, makes **no network request**, and
needs no build step.

## Rules of the duel

- A duel has exactly **30 delivery orders**; each order needs **1–5 capacity units** and pays at
  most **8–28 points**.
- Each bot starts every playing with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their own remaining capacity,
  and submit one **hidden integer bid** (or pass).
- A bid is valid only **above the bot's cost** (3 points per capacity unit), **not above the
  ceiling**, and **with enough capacity left**.
- The **lowest valid bid wins**; on equal bids a **fixed seat priority** decides (the left seat —
  shown on every screen).
- The winner spends the capacity and earns **its bid minus its cost**.
- The same order sequence is played **twice with the seats swapped**; the higher total wins,
  equal totals are a draw.

## Built-in bots (deterministic)

| Family | Behaviour |
| --- | --- |
| **Sprint** | Bids the lowest valid price (cost + 1) to win volume; v2 skips 1-point-margin orders. |
| **Marge** | Bids for margin: a fixed share of each order's possible profit. |
| **Taktik** | Adapts to remaining capacity and orders left: full-ceiling bids when roomy, cheap grabs when tight. |
| **Zufall-fix** | Seeded pseudo-random bids — derived from the duel seed, playing and order index, so replays are exact. |
| **Chef** | Only bids on orders with a fat margin per unit. |

Every family ships two versions (v1/v2) so the Versions screen can compare them on identical tasks.

## Screens

1. **Arena** — choose bot A, bot B and a seed; play, pause, step forward/back; both bids, the
   winner, capacity bars and running scores are visible for every order. Seed and duel-log hash
   are shown prominently.
2. **Replay** — reopen any duel from its seed (or an imported log) and step order by order; each
   step shows *why* the order was won, lost, or went to nobody.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat orders, fixed seeds)
   with wins, draws, losses, league points (3/win, 1/draw) and average score.
4. **Versions** — run version X and version Y of a family against the same three opponents on the
   same seeds; totals, per-opponent records, and the list of orders where the result changed.
5. **Developer** — the bot interface, how to add a bot, plus JSON export and import of a full
   duel log (with hash re-computation and re-simulation check on import).

## Opening the app

- **From disk**: double-click `game/index.html`. The app uses plain classic scripts, so Chrome
  loads it straight from `file://` with no server and no build.
- **Or serve it**: `node serve.ts` then open <http://localhost:8080>.

## Determinism

There is no `Math.random` and no clock anywhere in the engine. All randomness comes from seeded
mulberry32 streams (`game/src/rng.js`); Zufall-fix derives its per-order randomness from
`seed + playing + orderIndex`. The same seed with the same two bots therefore produces a
byte-identical duel log every time, and the log's 8-hex-digit FNV-1a hash (`Duel-log hash`) is
stable across machines and runs.

## The bot interface

A bot is a pure JavaScript function from the visible state of one order to one sealed bid:

```js
/**
 * @param view  {{ seed: string, round: 1|2, orderIndex: number, ordersLeft: number,
 *                 size: number, ceiling: number, capacity: number }}
 * @returns {{ bid: number }} an integer bid, or { pass: true } to pass.
 */
function myBot(view) {
  const cost = view.size * 3;               // 3 points per capacity unit
  if (view.capacity < view.size) return { pass: true };
  const bid = cost + 1;                     // lowest valid bid
  if (bid > view.ceiling) return { pass: true };
  return { bid };
}
```

Validity rules are enforced by the engine: a bid must be a whole number above cost (3 × size), not
above the ceiling, with enough capacity. Anything else — including a thrown error — counts as a
pass. Bots never see the opponent's bid (sealed bidding).

### How to add a bot

1. Open `game/src/bots.js` and write your function: pure, deterministic, `(view) → { bid }` or
   `{ pass: true }`. Derive any randomness from `view.seed` like Zufall-fix does — never call
   `Math.random`.
2. Add a family (or a new version to an existing one) to the `FAMILIES` registry:
   `{ id, label, blurb, versions: [{ id, label, bot }] }`.
3. Reload the page — the bot appears in the Arena selectors, the Leaderboard and the Versions
   comparison automatically.

## Duel-log JSON

Developer → **Export a duel log (JSON)** copies or downloads the current Arena duel's full log
(orders, both playings, every step's bids, winner, capacities, totals, hash). **Import** validates
the structure, re-computes the hash, and — when both bots are known to this build — re-simulates
the duel and checks it matches, then opens the log on the Replay screen.

## Repository layout

```
main.ts                  Node 22 entry program: copies game/ and screenshots/ to /output
                         (MAKEFUN_OUTPUT_DIR stands in locally) and writes dossier.json
                         with the vendored make.fun library. Deterministic: two runs write
                         identical bytes.
vendor/makefun-game.ts   make.fun's dossier library, vendored unchanged as the kit requires.
game/                    The app itself: index.html + src/*.js, plain static files, no build.
serve.ts                 Tiny local static server (optional convenience).
tests/engine.test.mjs    Engine self-tests (node tests/engine.test.mjs).
screenshots/             3–4 real captures of the running app (first by name = cover).
```

### Screenshots

Capture 3–4 PNG/JPEG screenshots of the running app into `screenshots/`, named so the cover comes
first (suggested: `1-arena.png`, `2-replay.png`, `3-board.png`, `4-versions.png`). Each is at most
256 KiB, its long side at most 1280 px and its short side at least 480 px. The seed and duel-log
hash must be readable in the arena and replay captures.

## Testing

```sh
node tests/engine.test.mjs     # 20 checks: determinism, rules, seat priority, hashes, league, import/export
MAKEFUN_OUTPUT_DIR=out node main.ts   # then run it again: both outputs must be identical
```

## License

MIT — see [LICENSE](LICENSE). No third-party libraries are used; `vendor/makefun-game.ts` is
make.fun's own dossier library, vendored unchanged as the kit requires.
