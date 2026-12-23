// The BotArena app: tab shell plus the five screens — Arena (live duel), Replay, Leaderboard,
// Versions (version comparison) and Developer (bot interface, JSON export/import).
// The UI never computes results of its own: every screen renders logs produced by the engine.
(function (global) {
  'use strict';

  const Engine = global.BotArenaEngine;
  const Bots = global.BotArenaBots;
  const League = global.BotArenaLeague;
  const LogIO = global.BotArenaLog;

  const PAGE_TURN_MS = 380;
  const CHANGED_ROW_LIMIT = 300;

  // Visible page errors, for self-tests.
  const pageErrors = (global.__botarenaErrors = global.__botarenaErrors || []);
  global.addEventListener('error', (e) => pageErrors.push(String(e.message)));
  global.addEventListener('unhandledrejection', (e) => pageErrors.push(String(e.reason)));

  // ---- tiny DOM helpers ----

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function fillSelect(select, values, selected) {
    clear(select);
    for (const value of values) {
      const option = el('option', null, value);
      option.value = value;
      select.appendChild(option);
    }
    select.value = selected ?? values[0];
  }

  function dataTable(headers) {
    const table = el('table', 'data');
    const head = el('tr');
    for (const h of headers) head.appendChild(el('th', null, h));
    table.appendChild(head);
    return table;
  }

  // ---- tab shell ----

  const TABS = ['arena', 'replay', 'board', 'compare', 'dev'];
  const opened = new Set();
  let activeTab = 'arena';

  function showTab(name) {
    activeTab = name;
    opened.add(name);
    for (const tab of TABS) {
      byId(`tab-${tab}`).classList.toggle('active', tab === name);
    }
    const buttons = document.querySelectorAll('#tabs button');
    for (const button of buttons) button.classList.toggle('active', button.dataset.tab === name);
    if (name === 'board' && !byId('board-view').dataset.ran) renderBoard();
    if (name === 'compare' && !byId('compare-view').dataset.ran) initCompare();
    if (name === 'dev' && !byId('dev-view').dataset.ran) renderDev();
  }

  // ---- shared duel view (Arena and Replay) ----

  function flatIndexOf(round, stepIndex) {
    return (round.round - 1) * Engine.ORDER_COUNT + stepIndex;
  }

  function orderStrip(log, revealed, onPick) {
    const wrap = el('div', 'strip');
    for (const round of log.rounds) {
      const row = el('div', 'strip-row');
      row.appendChild(el('span', 'strip-label', round.round === 1 ? 'R1' : 'R2'));
      round.steps.forEach((step, i) => {
        const flat = flatIndexOf(round, i);
        const cell = el('button', 'cell');
        cell.type = 'button';
        cell.textContent = String(step.orderIndex + 1);
        const notes = Engine.stepNotes(step);
        cell.title = `Order ${step.orderIndex + 1} (size ${step.size}, ceiling ${step.ceiling}) — ${notes.result}`;
        if (step.winner === 'A') cell.classList.add('won-a');
        else if (step.winner === 'B') cell.classList.add('won-b');
        else cell.classList.add('won-none');
        if (flat < revealed) cell.classList.add('done');
        if (flat === revealed - 1) cell.classList.add('current');
        cell.addEventListener('click', () => onPick(flat + 1));
        row.appendChild(cell);
      });
      wrap.appendChild(row);
    }
    return wrap;
  }

  function duelTotalSoFar(log, round, step, side) {
    const roundScore = side === 'A' ? step.scoreA : step.scoreB;
    if (round.round === 1) return roundScore;
    return (side === 'A' ? log.rounds[0].scoreB : log.rounds[0].scoreA) + roundScore;
  }

  function botCard(log, round, step, side) {
    const s = step[side];
    const seatName = side === 'A' ? round.seatA : round.seatB;
    const card = el('div', `bot-card ${side === 'A' ? 'seat-a' : 'seat-b'}`);
    if (step.winner === side) card.classList.add('winner');
    card.appendChild(el('div', 'bot-name', seatName));
    card.appendChild(el('div', 'seat-note', side === 'A' ? 'left seat (wins equal bids)' : 'right seat'));
    const bid = el('div', `bid ${s.valid ? 'bid-ok' : 'bid-pass'}`, s.bid === null ? 'pass' : `bid ${s.bid}`);
    card.appendChild(bid);
    const bar = el('div', 'bar');
    const fill = el('div', 'bar-fill');
    const capacityAfter = side === 'A' ? step.capacityAfterA : step.capacityAfterB;
    fill.style.width = `${(capacityAfter / Engine.START_CAPACITY) * 100}%`;
    bar.appendChild(fill);
    card.appendChild(bar);
    card.appendChild(el('div', 'bar-label',
      `capacity ${s.capacityBefore} → ${capacityAfter} of ${Engine.START_CAPACITY}`));
    card.appendChild(el('div', 'score',
      `round score ${side === 'A' ? step.scoreA : step.scoreB} · duel total ${duelTotalSoFar(log, round, step, side)}`));
    if (step.winner === side) {
      const profit = side === 'A' ? step.profitA : step.profitB;
      card.appendChild(el('div', 'profit', `won this order: +${profit} points`));
    }
    return card;
  }

  function renderDuelView(root, log, revealed, onPick) {
    clear(root);
    const head = el('div', 'duel-head');
    const seedBox = el('div', 'seedbox');
    seedBox.appendChild(el('div', 'label', 'Seed'));
    seedBox.appendChild(el('div', 'big', log.seed));
    const hashBox = el('div', 'seedbox');
    hashBox.appendChild(el('div', 'label', 'Duel-log hash'));
    hashBox.appendChild(el('div', 'big', log.hash));
    head.appendChild(seedBox);
    head.appendChild(hashBox);
    head.appendChild(el('div', 'duel-title', `${log.bots.A.name}  vs  ${log.bots.B.name}`));
    root.appendChild(head);

    root.appendChild(orderStrip(log, revealed, onPick));

    const total = Engine.totalSteps(log);
    if (revealed === 0) {
      root.appendChild(el('p', 'hint',
        'Press Play or Step ▶ — each step reveals one order. Click any order above to jump to it.'));
      return;
    }
    const { round, step } = Engine.stepAt(log, revealed - 1);

    const meta = el('div', 'meta');
    meta.appendChild(el('span', 'pill', `Order ${step.orderIndex + 1} of ${Engine.ORDER_COUNT}`));
    meta.appendChild(el('span', 'pill', `Playing ${round.round} of 2 — ${round.round === 2 ? 'seats swapped' : 'original seats'}`));
    meta.appendChild(el('span', 'pill', `${round.seatA} on the left · ${round.seatB} on the right`));
    root.appendChild(meta);

    const orderCard = el('div', 'order-card');
    orderCard.appendChild(el('div', 'order-line',
      `Order #${step.orderIndex + 1} — size ${step.size} capacity units · pays at most ${step.ceiling} points`));
    orderCard.appendChild(el('div', 'order-line muted',
      `Cost ${Engine.COST_PER_UNIT}/unit → cost ${step.size * Engine.COST_PER_UNIT} · valid bids are ${step.size * Engine.COST_PER_UNIT + 1}…${step.ceiling} and need ${step.size} capacity`));
    root.appendChild(orderCard);

    const cards = el('div', 'bot-cards');
    cards.appendChild(botCard(log, round, step, 'A'));
    cards.appendChild(botCard(log, round, step, 'B'));
    root.appendChild(cards);

    const notes = Engine.stepNotes(step);
    const why = el('div', 'why');
    why.appendChild(el('div', 'why-title', 'Why this result'));
    why.appendChild(el('p', 'why-text', notes.result));
    why.appendChild(el('p', 'why-text muted', `${notes.A} · ${notes.B}`));
    root.appendChild(why);

    if (revealed === total) {
      const t = log.totals;
      const banner = el('div', `final ${t.outcome === 'draw' ? 'final-draw' : ''}`);
      banner.appendChild(el('div', 'final-line',
        `Final: ${log.bots.A.name} ${t.A} — ${t.B} ${log.bots.B.name}`));
      const winnerName = t.outcome === 'A' ? log.bots.A.name : t.outcome === 'B' ? log.bots.B.name : null;
      banner.appendChild(el('div', 'final-line',
        winnerName ? `${winnerName} wins the duel` : 'Draw — equal totals after both playings'));
      root.appendChild(banner);
    }
  }

  // ---- Arena: live duel ----

  const arena = { log: null, revealed: 0, timer: null };

  function arenaBotsFromControls() {
    return [
      Bots.findBot(byId('arena-bot-a').value),
      Bots.findBot(byId('arena-bot-b').value),
    ];
  }

  function arenaNewLog() {
    stopArenaPlay();
    const [a, b] = arenaBotsFromControls();
    const seed = byId('arena-seed').value.trim() || 'arena-1';
    arena.log = Engine.playDuel(a, b, seed);
    arena.revealed = 0;
    arenaRender();
  }

  function arenaRender() {
    renderDuelView(byId('arena-view'), arena.log, arena.revealed, (n) => arenaSetRevealed(n));
    byId('arena-step-back').disabled = arena.revealed === 0;
    byId('arena-step-fwd').disabled = arena.revealed >= Engine.totalSteps(arena.log);
    byId('arena-play').textContent = arena.timer ? '⏸ Pause' : '▶ Play';
  }

  function arenaSetRevealed(n) {
    stopArenaPlay();
    const total = Engine.totalSteps(arena.log);
    arena.revealed = Math.max(0, Math.min(total, n));
    arenaRender();
  }

  function stopArenaPlay() {
    if (arena.timer) {
      clearInterval(arena.timer);
      arena.timer = null;
    }
  }

  function arenaPlayPause() {
    if (arena.timer) {
      stopArenaPlay();
      arenaRender();
      return;
    }
    if (arena.revealed >= Engine.totalSteps(arena.log)) arena.revealed = 0;
    arena.timer = setInterval(() => {
      arena.revealed++;
      arenaRender();
      if (arena.revealed >= Engine.totalSteps(arena.log)) stopArenaPlay();
    }, PAGE_TURN_MS);
    arenaRender();
  }

  // ---- Replay: reopen a duel from its seed, or an imported log ----

  const replay = { log: null, revealed: 0, info: null };

  function replayLoad() {
    const a = Bots.findBot(byId('replay-bot-a').value);
    const b = Bots.findBot(byId('replay-bot-b').value);
    const seed = byId('replay-seed').value.trim() || 'replay-1';
    replay.log = Engine.playDuel(a, b, seed);
    replay.revealed = 0;
    replay.info = el('span', null, `Fresh duel from seed “${seed}” — same seed, same log every time.`);
    replayRender();
  }

  function replaySetRevealed(n) {
    const total = Engine.totalSteps(replay.log);
    replay.revealed = Math.max(0, Math.min(total, n));
    replayRender();
  }

  function replayRender() {
    renderDuelView(byId('replay-view'), replay.log, replay.revealed, (n) => replaySetRevealed(n));
    byId('replay-step-back').disabled = replay.revealed === 0;
    byId('replay-step-fwd').disabled = replay.revealed >= Engine.totalSteps(replay.log);
    const status = byId('replay-status');
    clear(status);
    status.appendChild(replay.info ?? el('span', null, ''));
  }

  /** Open an imported log on the replay screen (called from the Developer page). */
  function openImportedLog(log, verify) {
    replay.log = log;
    replay.revealed = 0;
    const badge = verify.hashMatches
      ? (verify.resimulates ? 'verified — re-simulation matches' : 'hash matches — bots not re-simulated')
      : 'hash mismatch — log was edited';
    replay.info = el('span', `import-badge ${verify.hashMatches ? 'ok' : 'bad'}`,
      `Imported log · seed “${log.seed}” · ${log.bots.A.name} vs ${log.bots.B.name} · ${badge}`);
    showTab('replay');
    replayRender();
  }

  // ---- Leaderboard ----

  function renderBoard() {
    const root = byId('board-view');
    clear(root);
    root.dataset.ran = '1';
    root.appendChild(el('p', 'muted',
      `Round-robin: every pair of built-in bots (latest version), both seat orders, on the fixed seeds ${League.LEAGUE_SEEDS.join(', ')}. League points: 3 per win, 1 per draw.`));
    const result = League.runRoundRobin(Bots.currentNames());
    const table = dataTable(['Bot', 'Played', 'Won', 'Drawn', 'Lost', 'Points', 'Avg score / duel']);
    result.rows.forEach((row, i) => {
      const tr = el('tr');
      tr.appendChild(el('td', `rank rank-${i + 1}`, String(i + 1)));
      tr.appendChild(el('td', 'bot-name-cell', row.name));
      tr.appendChild(el('td', null, String(row.played)));
      tr.appendChild(el('td', null, String(row.wins)));
      tr.appendChild(el('td', null, String(row.draws)));
      tr.appendChild(el('td', null, String(row.losses)));
      tr.appendChild(el('td', 'strong', String(row.points)));
      tr.appendChild(el('td', null, row.avgScore.toFixed(1)));
      table.appendChild(tr);
    });
    root.appendChild(table);
    const re = el('button', 'secondary', 'Re-run round-robin');
    re.type = 'button';
    re.addEventListener('click', () => renderBoard());
    root.appendChild(re);
  }

  // ---- Versions: version comparison ----

  function initCompare() {
    const root = byId('compare-view');
    root.dataset.ran = '1';
    const controls = el('div', 'controls');
    const mk = (labelText) => {
      const box = el('label', 'field');
      box.appendChild(el('span', 'field-label', labelText));
      return box;
    };
    const familySel = el('select');
    fillSelect(familySel, Bots.FAMILIES.map((f) => f.id), Bots.FAMILIES[0].id);
    for (const option of familySel.options) option.textContent = Bots.FAMILIES.find((f) => f.id === option.value).label;
    const xSel = el('select');
    const ySel = el('select');
    const fillVersions = () => {
      const family = Bots.FAMILIES.find((f) => f.id === familySel.value);
      fillSelect(xSel, family.versions.map((v) => v.id), 'v1');
      fillSelect(ySel, family.versions.map((v) => v.id), family.versions.length > 1 ? 'v2' : 'v1');
      for (const sel of [xSel, ySel]) {
        for (const option of sel.options) option.textContent = family.versions.find((v) => v.id === option.value).label;
      }
    };
    fillVersions();
    familySel.addEventListener('change', () => { fillVersions(); runCompare(familySel, xSel, ySel); });
    const run = el('button', 'primary', 'Run comparison');
    run.type = 'button';
    run.addEventListener('click', () => runCompare(familySel, xSel, ySel));
    const f1 = mk('Bot family');
    f1.appendChild(familySel);
    const f2 = mk('Version X');
    f2.appendChild(xSel);
    const f3 = mk('Version Y');
    f3.appendChild(ySel);
    controls.appendChild(f1);
    controls.appendChild(f2);
    controls.appendChild(f3);
    controls.appendChild(run);
    root.appendChild(controls);
    root.appendChild(el('div', null, '')).id = 'compare-result';
    runCompare(familySel, xSel, ySel);
  }

  function runCompare(familySel, xSel, ySel) {
    const resultBox = byId('compare-result');
    clear(resultBox);
    const result = League.compareVersions(familySel.value, xSel.value, ySel.value);
    resultBox.appendChild(el('p', 'muted',
      `${result.vX} and ${result.vY} play the same three opponents (${result.opponents.join(', ')}) on the same seeds (${result.seeds.join(', ')}). Each cell below is one full seat-swap duel per seed.`));

    const totals = dataTable(['Version', 'Duels', 'Won', 'Drawn', 'Lost', 'Points', 'Total score']);
    for (const t of [result.X, result.Y]) {
      const tr = el('tr');
      tr.appendChild(el('td', 'bot-name-cell', t.label));
      tr.appendChild(el('td', null, String(t.played)));
      tr.appendChild(el('td', null, String(t.wins)));
      tr.appendChild(el('td', null, String(t.draws)));
      tr.appendChild(el('td', null, String(t.losses)));
      tr.appendChild(el('td', 'strong', String(t.points)));
      tr.appendChild(el('td', null, String(t.scoreTotal)));
      totals.appendChild(tr);
    }
    resultBox.appendChild(el('h3', null, 'Totals over the same tasks'));
    resultBox.appendChild(totals);

    const perOpp = dataTable(['Opponent', `${result.vX} W/D/L`, `${result.vX} score`, `${result.vY} W/D/L`, `${result.vY} score`]);
    for (const row of result.perOpponent) {
      const tr = el('tr');
      tr.appendChild(el('td', 'bot-name-cell', row.opponent));
      tr.appendChild(el('td', null, `${row.X.wins}/${row.X.draws}/${row.X.losses}`));
      tr.appendChild(el('td', null, String(row.X.scoreTotal)));
      tr.appendChild(el('td', null, `${row.Y.wins}/${row.Y.draws}/${row.Y.losses}`));
      tr.appendChild(el('td', null, String(row.Y.scoreTotal)));
      perOpp.appendChild(tr);
    }
    resultBox.appendChild(el('h3', null, 'Per opponent'));
    resultBox.appendChild(perOpp);

    resultBox.appendChild(el('h3', null, `Orders where the result changed (${result.changed.length})`));
    if (result.changed.length === 0) {
      resultBox.appendChild(el('p', 'muted', 'No order changed hands: the two versions played these tasks identically.'));
    } else {
      const changedTable = dataTable(['Seed', 'Opponent', 'Playing', 'Order', 'Size', 'Ceiling', `${result.vX} bid`, `${result.vX} winner`, `${result.vY} bid`, `${result.vY} winner`]);
      const shown = result.changed.slice(0, CHANGED_ROW_LIMIT);
      for (const c of shown) {
        const tr = el('tr');
        tr.appendChild(el('td', null, c.seed));
        tr.appendChild(el('td', null, c.opponent));
        tr.appendChild(el('td', null, String(c.round)));
        tr.appendChild(el('td', null, String(c.orderIndex + 1)));
        tr.appendChild(el('td', null, String(c.size)));
        tr.appendChild(el('td', null, String(c.ceiling)));
        tr.appendChild(el('td', null, c.X.bid === null ? 'pass' : String(c.X.bid)));
        tr.appendChild(el('td', null, c.X.winner === null ? 'nobody' : c.X.winner));
        tr.appendChild(el('td', null, c.Y.bid === null ? 'pass' : String(c.Y.bid)));
        tr.appendChild(el('td', null, c.Y.winner === null ? 'nobody' : c.Y.winner));
        changedTable.appendChild(tr);
      }
      resultBox.appendChild(changedTable);
      if (result.changed.length > shown.length) {
        resultBox.appendChild(el('p', 'muted', `… ${result.changed.length - shown.length} more changed orders not listed.`));
      }
    }
  }

  // ---- Developer page ----

  function renderDev() {
    const root = byId('dev-view');
    root.dataset.ran = '1';
    clear(root);

    const iface = el('section', 'dev-section');
    iface.appendChild(el('h2', null, 'The bot interface'));
    iface.appendChild(el('p', null, 'A bot is a pure JavaScript function that receives the visible state of one order and returns one sealed bid:'));
    const code = el('pre', 'code');
    code.textContent = [
      '/**',
      ' * @param view  {{ seed: string, round: 1|2, orderIndex: number, ordersLeft: number,',
      ' *                 size: number, ceiling: number, capacity: number }}',
      ' * @returns {{ bid: number }} an integer sealed bid, or { pass: true } to pass.',
      ' */',
      'function myBot(view) {',
      '  const cost = view.size * 3;              // 3 points per capacity unit',
      '  if (view.capacity < view.size) return { pass: true };',
      '  const bid = cost + 1;                    // lowest valid bid',
      '  if (bid > view.ceiling) return { pass: true };',
      '  return { bid };',
      '}',
    ].join('\n');
    iface.appendChild(code);
    const viewTable = dataTable(['view field', 'meaning']);
    for (const [field, meaning] of [
      ['seed', 'the duel’s seed — use it to derive any randomness (see Zufall-fix)'],
      ['round', '1 or 2: which playing of the order sequence (seats are swapped in round 2)'],
      ['orderIndex', '0–29, the current order'],
      ['ordersLeft', 'orders still to be played in this round, including the current one'],
      ['size', 'capacity units this order needs (1–5)'],
      ['ceiling', 'the order’s price ceiling (8–28 points)'],
      ['capacity', 'this bot’s remaining capacity (starts at 24 each playing)'],
    ]) {
      const tr = el('tr');
      tr.appendChild(el('td', 'mono', field));
      tr.appendChild(el('td', null, meaning));
      viewTable.appendChild(tr);
    }
    iface.appendChild(viewTable);
    iface.appendChild(el('p', null,
      'Validity rules enforced by the engine: a bid must be a whole number above cost (3 × size), not above the ceiling, and the bot must hold enough capacity. Anything else — or a thrown error — counts as a pass. On equal valid bids the left seat (A) wins; the seat priority is fixed and shown on every screen.'));
    root.appendChild(iface);

    const addBot = el('section', 'dev-section');
    addBot.appendChild(el('h2', null, 'How to add a bot'));
    const steps = el('ol', 'dev-steps');
    for (const step of [
      'Open game/src/bots.js and write your function: pure, deterministic, (view) → { bid } or { pass: true }. Never call Math.random — derive randomness from view.seed like Zufall-fix does.',
      'Add a family (or a new version to an existing family) to the FAMILIES registry: { id, label, blurb, versions: [{ id, label, bot }] }. The latest version of each family fields the arena and the leaderboard by default.',
      'Reload the page — the new bot appears in the Arena selectors, the Leaderboard round-robin and the Versions comparison automatically.',
    ]) {
      steps.appendChild(el('li', null, step));
    }
    addBot.appendChild(steps);
    const families = el('ul', 'dev-bots');
    for (const family of Bots.FAMILIES) {
      families.appendChild(el('li', null, `${family.label}: ${family.blurb}`));
    }
    addBot.appendChild(families);
    root.appendChild(addBot);

    const exportSection = el('section', 'dev-section');
    exportSection.appendChild(el('h2', null, 'Export a duel log (JSON)'));
    const exportControls = el('div', 'controls');
    const refresh = el('button', 'secondary', 'Refresh from Arena');
    refresh.type = 'button';
    const copy = el('button', 'secondary', 'Copy');
    copy.type = 'button';
    const download = el('button', 'secondary', 'Download .json');
    download.type = 'button';
    exportControls.appendChild(refresh);
    exportControls.appendChild(copy);
    exportControls.appendChild(download);
    exportSection.appendChild(exportControls);
    const exportText = el('textarea', 'json-area');
    exportText.id = 'export-text';
    exportText.readOnly = true;
    exportText.rows = 10;
    exportText.spellcheck = false;
    exportSection.appendChild(exportText);
    const exportStatus = el('div', 'status');
    exportSection.appendChild(exportStatus);
    const refreshExport = () => {
      exportText.value = LogIO.toJSON(arena.log ?? Engine.playDuel(Bots.findBot(Bots.currentNames()[0]), Bots.findBot(Bots.currentNames()[1]), 'arena-1'));
      clear(exportStatus);
      exportStatus.appendChild(el('span', null, `Hash ${JSON.parse(exportText.value).hash} · ${exportText.value.length} characters`));
    };
    refresh.addEventListener('click', refreshExport);
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(exportText.value);
        clear(exportStatus);
        exportStatus.appendChild(el('span', null, 'Copied to the clipboard.'));
      } catch (err) {
        exportText.select();
        clear(exportStatus);
        exportStatus.appendChild(el('span', null, 'Clipboard blocked — the JSON is selected, press Ctrl+C.'));
      }
    });
    download.addEventListener('click', () => {
      const seed = (arena.log ?? { seed: 'arena-1' }).seed;
      LogIO.downloadText(`botarena-duel-${seed}.json`, exportText.value);
    });
    root.appendChild(exportSection);
    refreshExport();

    const importSection = el('section', 'dev-section');
    importSection.appendChild(el('h2', null, 'Import a duel log (JSON)'));
    importSection.appendChild(el('p', null,
      'Paste an exported log or choose a file. BotArena validates the structure, re-computes the log hash and — when both bots are known to this build — re-simulates the duel to check it matches, then opens it on the Replay screen.'));
    const importText = el('textarea', 'json-area');
    importText.id = 'import-text';
    importText.rows = 8;
    importText.spellcheck = false;
    importText.placeholder = 'Paste a BotArena duel log here…';
    importSection.appendChild(importText);
    const importControls = el('div', 'controls');
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = 'application/json,.json';
    fileInput.id = 'import-file';
    const loadButton = el('button', 'primary', 'Load into Replay');
    loadButton.type = 'button';
    importControls.appendChild(fileInput);
    importControls.appendChild(loadButton);
    importSection.appendChild(importControls);
    const importStatus = el('div', 'status');
    importSection.appendChild(importStatus);
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        importText.value = String(reader.result);
      };
      reader.readAsText(file);
    });
    loadButton.addEventListener('click', () => {
      const result = LogIO.fromJSON(importText.value);
      clear(importStatus);
      if (!result.ok) {
        importStatus.appendChild(el('span', 'import-badge bad', result.error));
        return;
      }
      importStatus.appendChild(el('span', `import-badge ${result.verify.hashMatches && result.verify.resimulates !== false ? 'ok' : 'bad'}`,
        result.verify.hashMatches && result.verify.resimulates !== false
          ? `Log sound: hash ${result.verify.recomputedHash} re-computed and simulation matches.`
          : (result.verify.note ?? 'Loaded.')));
      openImportedLog(result.log, result.verify);
    });
    root.appendChild(importSection);
  }

  // ---- boot ----

  function boot() {
    const current = Bots.currentNames();
    fillSelect(byId('arena-bot-a'), current, current[0]);
    fillSelect(byId('arena-bot-b'), current, current[1 % current.length]);
    fillSelect(byId('replay-bot-a'), Bots.ALL_BOTS.map((b) => b.name), current[0]);
    fillSelect(byId('replay-bot-b'), Bots.ALL_BOTS.map((b) => b.name), current[1 % current.length]);

    for (const [selId, render] of [['arena-bot-a', arenaNewLog], ['arena-bot-b', arenaNewLog]]) {
      byId(selId).addEventListener('change', render);
    }
    byId('arena-seed').addEventListener('change', arenaNewLog);
    byId('arena-reset').addEventListener('click', () => arenaSetRevealed(0));
    byId('arena-step-back').addEventListener('click', () => arenaSetRevealed(arena.revealed - 1));
    byId('arena-step-fwd').addEventListener('click', () => arenaSetRevealed(arena.revealed + 1));
    byId('arena-play').addEventListener('click', arenaPlayPause);

    byId('replay-load').addEventListener('click', replayLoad);
    byId('replay-seed').addEventListener('change', replayLoad);
    byId('replay-step-back').addEventListener('click', () => replaySetRevealed(replay.revealed - 1));
    byId('replay-step-fwd').addEventListener('click', () => replaySetRevealed(replay.revealed + 1));

    for (const button of document.querySelectorAll('#tabs button')) {
      button.addEventListener('click', () => showTab(button.dataset.tab));
    }

    arenaNewLog();
    replayLoad();
    showTab('arena');
  }

  document.addEventListener('DOMContentLoaded', boot);
  global.BotArenaApp = { arena, replay, showTab, pageErrors };
})(globalThis);
