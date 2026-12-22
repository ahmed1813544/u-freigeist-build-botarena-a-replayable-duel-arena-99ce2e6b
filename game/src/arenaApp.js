// arenaApp.js — the BotArena screens, all driven by the real duel engine.
//
// Five screens, one engine:
//   Arena    — pick two bots and a seed, watch the duel order by order
//   Replay   — rebuild any finished duel from its seed and step through it
//   Leaderboard — round-robin of every built-in bot, both seat orders
//   Version comparison — one bot family, two versions, same opponents,
//              same seeds; lists every order where the result changed
//   Developer — the bot interface, a parameter-bot builder, and JSON
//              export / import of a full duel log
//
// Shot mode for screenshots: ?shot=arena|replay|board|compare&seed=N
// opens that screen already played into a mid-duel state, so a capture
// is a real render of the app's own code.

import { playDuel, START_CAPACITY, ORDER_COUNT } from './duelEngine.js';
import { ALL_BOTS, versionedFamilies } from './referenceBots.js';
import {
  BOT_INTERFACE_DOC,
  listBots,
  findBot,
  makeParameterBot,
} from './botInterface.js';
import { exportDuelLog, importDuelLog } from './duelLog.js';

const $ = (id) => document.getElementById(id);
const LEAGUE_SEEDS = [11, 22, 33, 44, 55];
const COMPARE_SEEDS = [11, 22, 33];
const PLAY_MS = 450;

function fmtBid(entry, seat) {
  const bid = seat === 'A' ? entry.bidA : entry.bidB;
  const valid = seat === 'A' ? entry.bidAValid : entry.bidBValid;
  if (bid === null || bid === undefined) return 'pass';
  return valid ? String(bid) : `${bid} ✗`;
}

function winnerLabel(entry) {
  if (entry.winner === 'A') return 'Seat A';
  if (entry.winner === 'B') return 'Seat B';
  return '— nobody';
}

function winnerClass(entry) {
  if (entry.winner === 'A') return 'win-a';
  if (entry.winner === 'B') return 'win-b';
  return 'nobody';
}

// ---- tabs ---------------------------------------------------------------

const tabs = [...document.querySelectorAll('.tab')];
function showScreen(name) {
  tabs.forEach((t) => t.classList.toggle('active', t.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((s) => {
    s.classList.toggle('active', s.id === `screen-${name}`);
  });
}
tabs.forEach((t) => t.addEventListener('click', () => showScreen(t.dataset.screen)));

// ---- bot selects ----------------------------------------------------------

function fillBotSelect(select, selectedId) {
  select.innerHTML = '';
  for (const bot of listBots()) {
    const opt = document.createElement('option');
    opt.value = bot.id;
    opt.textContent = `${bot.name} — ${bot.tagline}`;
    select.appendChild(opt);
  }
  select.value = selectedId;
}

function refreshBotSelects() {
  const keepA = $('arena-bot-a').value || 'sprint';
  const keepB = $('arena-bot-b').value || 'marge-v1';
  fillBotSelect($('arena-bot-a'), findBot(keepA) ? keepA : 'sprint');
  fillBotSelect($('arena-bot-b'), findBot(keepB) ? keepB : 'marge-v1');
  fillBotSelect($('replay-bot-a'), findBot($('replay-bot-a').value) ? $('replay-bot-a').value : 'sprint');
  fillBotSelect($('replay-bot-b'), findBot($('replay-bot-b').value) ? $('replay-bot-b').value : 'marge-v1');
}
refreshBotSelects();

// ---- Arena ---------------------------------------------------------------

let arenaDuel = null;
let arenaCursor = 0; // orders revealed, 0..60 (30 per playing)
let arenaPlaying = 0; // which playing the order table shows
let arenaTimer = null;

function stopArenaTimer() {
  if (arenaTimer !== null) {
    clearInterval(arenaTimer);
    arenaTimer = null;
  }
  $('btn-play').innerHTML = '&#9654; Play';
}

function arenaScoresUpTo(cursor) {
  const totals = {};
  let cap = { A: START_CAPACITY, B: START_CAPACITY };
  let capPlaying = 0;
  if (!arenaDuel) return { totals, cap, capPlaying };
  for (let p = 0; p < 2; p++) {
    const playing = arenaDuel.playings[p];
    const revealed = Math.max(0, Math.min(ORDER_COUNT, cursor - p * ORDER_COUNT));
    let capA = START_CAPACITY;
    let capB = START_CAPACITY;
    for (let i = 0; i < revealed; i++) {
      const e = playing.entries[i];
      totals[e.seatA] = (totals[e.seatA] ?? 0) + e.profitA;
      totals[e.seatB] = (totals[e.seatB] ?? 0) + e.profitB;
      capA = e.capAAfter;
      capB = e.capBAfter;
    }
    if (revealed > 0) {
      cap = { A: capA, B: capB };
      capPlaying = p;
    }
  }
  return { totals, cap, capPlaying };
}

function renderArena() {
  if (!arenaDuel) return;
  const botA = findBot(arenaDuel.botA);
  const botB = findBot(arenaDuel.botB);
  $('arena-seed-value').textContent = String(arenaDuel.seed);
  $('arena-hash-value').textContent = arenaDuel.logHash;
  $('name-a').textContent = `${botA.name} (Seat A)`;
  $('tag-a').textContent = botA.tagline;
  $('name-b').textContent = `${botB.name} (Seat B)`;
  $('tag-b').textContent = botB.tagline;

  const { totals, cap, capPlaying } = arenaScoresUpTo(arenaCursor);
  const scoreA = totals[arenaDuel.botA] ?? 0;
  const scoreB = totals[arenaDuel.botB] ?? 0;
  $('score-a').textContent = String(scoreA);
  $('score-b').textContent = String(scoreB);
  // Capacity bars show the playing the duel has reached.
  const playing = arenaDuel.playings[capPlaying];
  const capA = playing.seatA === arenaDuel.botA ? cap.A : cap.B;
  const capB = playing.seatA === arenaDuel.botA ? cap.B : cap.A;
  $('cap-a').style.width = `${(capA / START_CAPACITY) * 100}%`;
  $('cap-b').style.width = `${(capB / START_CAPACITY) * 100}%`;
  $('cap-a-num').textContent = `${capA} / ${START_CAPACITY}`;
  $('cap-b-num').textContent = `${capB} / ${START_CAPACITY}`;
  $('card-a').classList.toggle('winner', arenaCursor === 60 && arenaDuel.winner === arenaDuel.botA);
  $('card-b').classList.toggle('winner', arenaCursor === 60 && arenaDuel.winner === arenaDuel.botB);

  const state =
    arenaCursor === 0
      ? 'Ready — press Play or Step'
      : arenaCursor < 60
        ? `Playing ${capPlaying + 1} — order ${Math.min(arenaCursor - capPlaying * 30, 30)} of 30`
        : arenaDuel.draw
          ? 'Finished — a draw'
          : `Finished — ${arenaDuel.winner === arenaDuel.botA ? botA.name : botB.name} wins the duel`;
  $('duel-state').textContent = state;
  $('duel-progress').textContent = `Order ${arenaCursor} of 60 · seed ${arenaDuel.seed} · hash ${arenaDuel.logHash}`;

  const shown = arenaDuel.playings[arenaPlaying];
  const revealedInPlaying = Math.max(0, Math.min(ORDER_COUNT, arenaCursor - arenaPlaying * ORDER_COUNT));
  const body = $('orders-body');
  body.innerHTML = '';
  for (let i = 0; i < ORDER_COUNT; i++) {
    const e = shown.entries[i];
    const tr = document.createElement('tr');
    if (i < revealedInPlaying) tr.className = 'done';
    if (i === revealedInPlaying - 1) tr.className = 'current';
    const profit = e.winner === 'A' ? e.profitA : e.winner === 'B' ? e.profitB : 0;
    const cells = [
      i + 1,
      e.size,
      e.ceiling,
      e.cost,
      fmtBid(e, 'A'),
      fmtBid(e, 'B'),
      winnerLabel(e),
      e.winner ? `+${profit}` : '0',
      e.scoreAAfter,
      e.scoreBAfter,
      i < revealedInPlaying ? e.text : '—',
    ];
    cells.forEach((value, col) => {
      const td = document.createElement('td');
      td.textContent = String(value);
      if (col === 6) td.className = winnerClass(e);
      tr.appendChild(td);
    });
    body.appendChild(tr);
  }

  if (revealedInPlaying > 0) {
    const e = shown.entries[revealedInPlaying - 1];
    const seatAName = findBot(e.seatA)?.name ?? e.seatA;
    const seatBName = findBot(e.seatB)?.name ?? e.seatB;
    $('order-now').innerHTML =
      `<b>Order ${e.orderIndex + 1} (playing ${e.playing + 1}):</b> ` +
      `${seatAName} bid ${fmtBid(e, 'A')}, ${seatBName} bid ${fmtBid(e, 'B')} — ${e.text}`;
  } else {
    $('order-now').textContent = 'Press Play or Step to run the orders.';
  }
  $('btn-back').disabled = arenaCursor === 0;
  $('btn-step').disabled = arenaCursor === 60;
  $('btn-play').disabled = arenaCursor === 60;
}

function newArenaDuel() {
  const botA = findBot($('arena-bot-a').value);
  const botB = findBot($('arena-bot-b').value);
  const seed = Math.max(0, Math.floor(Number($('arena-seed').value) || 0));
  if (!botA || !botB) return;
  stopArenaTimer();
  arenaDuel = playDuel(botA, botB, seed);
  arenaCursor = 0;
  renderArena();
}

$('arena-new').addEventListener('click', newArenaDuel);
$('arena-random-seed').addEventListener('click', () => {
  $('arena-seed').value = String(Math.floor(Math.random() * 900000) + 1000);
  newArenaDuel();
});
$('btn-step').addEventListener('click', () => {
  if (arenaDuel && arenaCursor < 60) {
    arenaCursor++;
    renderArena();
  }
});
$('btn-back').addEventListener('click', () => {
  if (arenaCursor > 0) {
    arenaCursor--;
    renderArena();
  }
});
$('btn-restart').addEventListener('click', () => {
  stopArenaTimer();
  arenaCursor = 0;
  renderArena();
});
$('btn-play').addEventListener('click', () => {
  if (!arenaDuel || arenaCursor >= 60) return;
  if (arenaTimer !== null) {
    stopArenaTimer();
    return;
  }
  $('btn-play').innerHTML = '&#10074;&#10074; Pause';
  arenaTimer = setInterval(() => {
    arenaCursor++;
    renderArena();
    if (arenaCursor >= 60) stopArenaTimer();
  }, PLAY_MS);
});
document.querySelectorAll('.playing-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.playing-tab').forEach((t) => t.classList.toggle('active', t === tab));
    arenaPlaying = Number(tab.dataset.playing);
    renderArena();
  });
});

// ---- Replay --------------------------------------------------------------

let replayDuel = null;
let replayCursor = 0; // orders revealed, 0..60
let replayTimer = null;

function stopReplayTimer() {
  if (replayTimer !== null) {
    clearInterval(replayTimer);
    replayTimer = null;
  }
  $('replay-play').innerHTML = '&#9654; Play';
}

function renderReplay() {
  if (!replayDuel) return;
  $('replay-seed-value').textContent = String(replayDuel.seed);
  $('replay-hash-value').textContent = replayDuel.logHash;
  const list = $('replay-list');
  list.innerHTML = '';
  for (let p = 0; p < 2; p++) {
    const playing = replayDuel.playings[p];
    for (let i = 0; i < ORDER_COUNT; i++) {
      const e = playing.entries[i];
      const li = document.createElement('li');
      const idx = p * ORDER_COUNT + i;
      if (idx === replayCursor - 1) li.className = 'current';
      const aName = findBot(e.seatA)?.name ?? e.seatA;
      const bName = findBot(e.seatB)?.name ?? e.seatB;
      li.innerHTML =
        `P${p + 1} · #${i + 1}: ${aName} ${fmtBid(e, 'A')} vs ${bName} ${fmtBid(e, 'B')} — ` +
        `<span class="w">${winnerLabel(e)}</span>`;
      li.addEventListener('click', () => {
        replayCursor = idx + 1;
        renderReplay();
      });
      list.appendChild(li);
    }
  }
  if (replayCursor === 0) {
    $('replay-step').textContent = 'Replay loaded — press Play or Step.';
    $('replay-why').textContent = '';
    $('replay-scores').textContent = '';
  } else {
    const p = replayCursor > 30 ? 1 : 0;
    const i = (replayCursor - 1) % 30;
    const e = replayDuel.playings[p].entries[i];
    const aName = findBot(e.seatA)?.name ?? e.seatA;
    const bName = findBot(e.seatB)?.name ?? e.seatB;
    $('replay-step').textContent =
      `Playing ${p + 1}, order ${i + 1} of 30 — size ${e.size}, ceiling ${e.ceiling}, cost ${e.cost}. ` +
      `${aName} (Seat A) bid ${fmtBid(e, 'A')}; ${bName} (Seat B) bid ${fmtBid(e, 'B')}.`;
    $('replay-why').textContent = `Why: ${e.text}`;
    $('replay-scores').textContent =
      `Score after this order — ${aName}: ${e.scoreAAfter} · ${bName}: ${e.scoreBAfter} · ` +
      `capacity left ${e.capAAfter} / ${e.capBAfter}. Duel total so far: ${replayDuel.botAName} ${replayDuel.totals[replayDuel.botA]} · ${replayDuel.botBName} ${replayDuel.totals[replayDuel.botB]}.`;
  }
  $('replay-back').disabled = replayCursor === 0;
  $('replay-step-fwd').disabled = replayCursor === 60;
  $('replay-play').disabled = replayCursor === 60;
}

function loadReplay() {
  const botA = findBot($('replay-bot-a').value);
  const botB = findBot($('replay-bot-b').value);
  const seed = Math.max(0, Math.floor(Number($('replay-seed').value) || 0));
  if (!botA || !botB) return;
  stopReplayTimer();
  replayDuel = playDuel(botA, botB, seed);
  replayCursor = 0;
  renderReplay();
}

$('replay-load').addEventListener('click', loadReplay);
$('replay-step-fwd').addEventListener('click', () => {
  if (replayDuel && replayCursor < 60) {
    replayCursor++;
    renderReplay();
  }
});
$('replay-back').addEventListener('click', () => {
  if (replayCursor > 0) {
    replayCursor--;
    renderReplay();
  }
});
$('replay-restart').addEventListener('click', () => {
  stopReplayTimer();
  replayCursor = 0;
  renderReplay();
});
$('replay-play').addEventListener('click', () => {
  if (!replayDuel || replayCursor >= 60) return;
  if (replayTimer !== null) {
    stopReplayTimer();
    return;
  }
  $('replay-play').innerHTML = '&#10074;&#10074; Pause';
  replayTimer = setInterval(() => {
    replayCursor++;
    renderReplay();
    if (replayCursor >= 60) stopReplayTimer();
  }, PLAY_MS);
});

// ---- Leaderboard ----------------------------------------------------------

function runRoundRobin() {
  const bots = ALL_BOTS;
  const table = new Map(bots.map((b) => [b.id, { bot: b, w: 0, d: 0, l: 0, scoreSum: 0, duels: 0 }]));
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of LEAGUE_SEEDS) {
        // One duel per pair per seed: a duel already plays both seat
        // orders (the same 30 orders twice, seats swapped), so a
        // swapped repeat would be the identical duel.
        const duel = playDuel(bots[i], bots[j], seed);
        const a = table.get(bots[i].id);
        const b = table.get(bots[j].id);
        a.scoreSum += duel.totals[bots[i].id];
        b.scoreSum += duel.totals[bots[j].id];
        a.duels++;
        b.duels++;
        if (duel.draw) {
          a.d++;
          b.d++;
        } else if (duel.winner === bots[i].id) {
          a.w++;
          b.l++;
        } else {
          a.l++;
          b.w++;
        }
      }
    }
  }
  const rows = [...table.values()].map((r) => ({
    ...r,
    points: r.w * 3 + r.d,
    avg: r.duels ? r.scoreSum / r.duels : 0,
  }));
  rows.sort((x, y) => y.points - x.points || y.avg - x.avg);
  const body = $('board-body');
  body.innerHTML = '';
  rows.forEach((r, idx) => {
    const tr = document.createElement('tr');
    [idx + 1, r.bot.name, r.bot.tagline, r.w, r.d, r.l, r.points, r.avg.toFixed(1), r.scoreSum].forEach((v) => {
      const td = document.createElement('td');
      td.textContent = String(v);
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
}

$('board-run').addEventListener('click', runRoundRobin);

// ---- Version comparison ---------------------------------------------------

function fillCompareFamilies() {
  const fams = versionedFamilies();
  const select = $('compare-family');
  select.innerHTML = '';
  for (const f of fams) {
    const opt = document.createElement('option');
    opt.value = f.family;
    opt.textContent = `${f.family} — ${f.versions.map((v) => `v${v.version}`).join(' vs ')}`;
    select.appendChild(opt);
  }
  fillCompareVersions();
}

function fillCompareVersions() {
  const fam = versionedFamilies().find((f) => f.family === $('compare-family').value);
  if (!fam) return;
  for (const [id, def] of [['compare-x', 0], ['compare-y', 1]]) {
    const select = $(id);
    select.innerHTML = '';
    for (const v of fam.versions) {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = `${v.name} — ${v.tagline}`;
      select.appendChild(opt);
    }
    select.value = fam.versions[def].id;
  }
}

$('compare-family').addEventListener('change', fillCompareVersions);
fillCompareFamilies();

function duelResult(duel, botId) {
  if (duel.draw) return 'Draw';
  return duel.winner === botId ? 'Win' : 'Loss';
}

function runComparison() {
  const botX = findBot($('compare-x').value);
  const botY = findBot($('compare-y').value);
  if (!botX || !botY || botX.id === botY.id) {
    $('compare-summary').textContent = 'Pick two different versions to compare.';
    return;
  }
  const opponents = ALL_BOTS.filter((b) => b.family !== botX.family).slice(0, 3);
  const body = $('compare-body');
  body.innerHTML = '';
  const changedList = $('changed-list');
  changedList.innerHTML = '';
  let xWins = 0;
  let yWins = 0;
  let duels = 0;
  let changedCount = 0;

  for (const opp of opponents) {
    for (const seed of COMPARE_SEEDS) {
      // One duel per opponent per seed for each version: a duel
      // already plays both seat orders, so the only difference
      // between the two duels is the version under test.
      const duelX = playDuel(botX, opp, seed);
      const duelY = playDuel(botY, opp, seed);
      const resX = duelResult(duelX, botX.id);
      const resY = duelResult(duelY, botY.id);
      if (resX === 'Win') xWins++;
      if (resY === 'Win') yWins++;
      duels++;
      const changed = [];
      for (let p = 0; p < 2; p++) {
        for (let i = 0; i < ORDER_COUNT; i++) {
          const ex = duelX.playings[p].entries[i];
          const ey = duelY.playings[p].entries[i];
          if (ex.winner !== ey.winner) {
            changed.push({ playing: p, order: i + 1, from: ex.winner, to: ey.winner, ex, ey });
          }
        }
      }
      changedCount += changed.length;
      const tr = document.createElement('tr');
      [
        opp.name,
        seed,
        resX,
        resY,
        duelX.totals[botX.id],
        duelY.totals[botY.id],
        changed.length ? `${changed.length} order${changed.length > 1 ? 's' : ''}` : '—',
      ].forEach((v) => {
        const td = document.createElement('td');
        td.textContent = String(v);
        tr.appendChild(td);
      });
      body.appendChild(tr);
      for (const c of changed) {
        const li = document.createElement('li');
        const seatName = (w, duel) => (w === null ? 'nobody' : w === 'A' ? findBot(duel.playings[c.playing].entries[c.order - 1].seatA)?.name : findBot(duel.playings[c.playing].entries[c.order - 1].seatB)?.name);
        li.innerHTML =
          `vs ${opp.name}, seed ${seed}, playing ${c.playing + 1}, order ${c.order}: ` +
          `<span class="x">${botX.name}</span> — ${c.from === null ? 'nobody wins' : `${seatName(c.from, duelX)} wins`} ` +
          `→ <span class="y">${botY.name}</span> — ${c.to === null ? 'nobody wins' : `${seatName(c.to, duelY)} wins`}.`;
        changedList.appendChild(li);
      }
    }
  }
  $('compare-summary').innerHTML =
    `<b>${botX.name}</b> won ${xWins} of ${duels} duels · <b>${botY.name}</b> won ${yWins} of ${duels} · ` +
    `${changedCount} order result${changedCount === 1 ? '' : 's'} changed across the comparison.`;
  if (changedCount === 0) {
    const li = document.createElement('li');
    li.textContent = 'No order changed its winner between the two versions on these seeds.';
    changedList.appendChild(li);
  }
}

$('compare-run').addEventListener('click', runComparison);

// ---- Developer ------------------------------------------------------------

$('dev-interface').textContent = BOT_INTERFACE_DOC;

$('dev-bot-add').addEventListener('click', () => {
  const name = $('dev-bot-name').value.trim() || 'MyBot';
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now() % 100000}`;
  const margin = (Number($('dev-bot-margin').value) || 0) / 100;
  const aggression = (Number($('dev-bot-aggression').value) || 0) / 100;
  const endgame = $('dev-bot-endgame').checked;
  try {
    const bot = makeParameterBot({ id, name, margin, aggression, endgame });
    refreshBotSelects();
    $('arena-bot-a').value = bot.id;
    $('dev-bot-status').textContent = `${bot.name} added — it is now in every bot list. Switched Arena Bot A to it; press “New duel” to test it.`;
    showScreen('arena');
  } catch (err) {
    $('dev-bot-status').textContent = `Could not add the bot: ${err.message}`;
  }
});

$('dev-export').addEventListener('click', () => {
  const duel = arenaDuel ?? replayDuel;
  if (!duel) {
    $('dev-log-status').textContent = 'No duel yet — play one in the Arena or load a replay first.';
    return;
  }
  $('dev-log').value = exportDuelLog(duel);
  $('dev-log-status').textContent = `Exported the ${duel.botAName} vs ${duel.botBName} duel (seed ${duel.seed}, hash ${duel.logHash}).`;
});

$('dev-import').addEventListener('click', () => {
  try {
    const { duel, hashMatches, storedHash } = importDuelLog($('dev-log').value);
    replayDuel = duel;
    replayCursor = 0;
    fillBotSelect($('replay-bot-a'), duel.botA);
    fillBotSelect($('replay-bot-b'), duel.botB);
    $('replay-seed').value = String(duel.seed);
    renderReplay();
    $('dev-log-status').textContent = hashMatches
      ? `Imported — the log is intact (hash ${duel.logHash} matches). Open the Replay screen to step through it.`
      : `Imported, but the stored hash ${storedHash} does not match the recomputed hash ${duel.logHash} — this log was edited after it was written.`;
    showScreen('replay');
  } catch (err) {
    $('dev-log-status').textContent = `Import failed: ${err.message}`;
  }
});

$('dev-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('dev-log').value);
    $('dev-log-status').textContent = 'Log copied to the clipboard.';
  } catch {
    $('dev-log-status').textContent = 'Copy failed — select the text and copy it by hand.';
  }
});

// ---- Shot mode (for real screenshots of the running app) ------------------

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const shotSeed = Math.max(0, Math.floor(Number(params.get('seed')) || 424242));

if (shot) {
  if (shot === 'arena') {
    $('arena-bot-a').value = 'sprint';
    $('arena-bot-b').value = 'marge-v1';
    $('arena-seed').value = String(shotSeed);
    newArenaDuel();
    arenaCursor = 17;
    renderArena();
  } else if (shot === 'replay') {
    $('replay-bot-a').value = 'sprint';
    $('replay-bot-b').value = 'marge-v1';
    $('replay-seed').value = String(shotSeed);
    loadReplay();
    replayCursor = 25;
    renderReplay();
    showScreen('replay');
  } else if (shot === 'board') {
    runRoundRobin();
    showScreen('board');
  } else if (shot === 'compare') {
    $('compare-family').value = 'taktik';
    fillCompareVersions();
    $('compare-x').value = 'taktik-v1';
    $('compare-y').value = 'taktik-v2';
    runComparison();
    showScreen('compare');
  }
} else {
  // Default landing: a duel ready to play, so the app never opens empty.
  newArenaDuel();
}
