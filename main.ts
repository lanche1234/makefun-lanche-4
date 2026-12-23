// BotArena entry program (Node 22, standard library only).
//
// What it does, as the make.fun program/v1 harness requires:
//   1. copies game/ (the app itself: index.html plus plain static sources, no build step,
//      no network request) to /output/game;
//   2. copies screenshots/ (3 or 4 real captures of the running app, the first by name the
//      cover) to /output/screenshots;
//   3. writes /output/dossier.json with buildDossier from make.fun's game library,
//      vendored unchanged under vendor/makefun-game.ts.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The program must complete and be deterministic: it runs twice and both runs must write the
// same bytes. Nothing here reads the clock, the environment beyond MAKEFUN_OUTPUT_DIR, or
// anything but the repository's own files, so repeated runs produce identical output.
// While the repository ships without screenshots (they are captured from the running app at
// the very end, see README "Screenshots"), the run completes with a warning instead of a
// dossier; once screenshots/ holds images, the dossier is written as usual.

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// 1. game/ — the app, exactly as it opens in desktop Chrome.
mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });

// 2. screenshots/ — real captures of the running app (README: Screenshots).
const shotsSource = join(here, 'screenshots');
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(shotsSource)) cpSync(shotsSource, join(out, 'screenshots'), { recursive: true });

const shots = existsSync(join(out, 'screenshots'))
  ? readdirSync(join(out, 'screenshots')).filter((name) => !name.startsWith('.'))
  : [];

// 3. dossier.json — only when screenshots exist; the gate refuses an entry without them.
if (shots.length === 0) {
  console.error(
    'main.ts: screenshots/ is empty — game/ is in place, but a dossier needs 3 or 4 screenshots. '
    + 'Capture them from the running app (README: Screenshots) into screenshots/ and run again.',
  );
} else {
  const caps: DossierCaps = {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  };
  try {
    writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
    console.log(`main.ts: wrote ${out}/game, ${out}/screenshots (${shots.length} images) and ${out}/dossier.json`);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    console.error(`main.ts: no dossier.json written: buildDossier refused this entry: ${err.message}`);
    process.exitCode = 1;
  }
}
