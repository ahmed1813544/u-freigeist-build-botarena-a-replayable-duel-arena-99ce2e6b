// duelLog.js — export and import of a full duel log, and its hash.
//
// A duel log is plain JSON: the seed, the two bots, the 30 orders, both
// playings with every bid, winner and reason, the totals and the log
// hash. Export it from the Developer page (or the Replay screen) and
// import it back anywhere: the Replay screen rebuilds the duel from the
// file alone, and re-running the same seed with the same bots must
// produce the same hash — that is the determinism check.

import { duelLogHash, playDuel } from './duelEngine.js';

// exportDuelLog — the whole duel as one JSON document, ready to save
// or paste. The hash travels inside it, so an edited log no longer
// matches its own hash.
export function exportDuelLog(duel) {
  const doc = {
    format: 'botarena-duel-log/1',
    seed: duel.seed,
    botA: duel.botA,
    botB: duel.botB,
    botAName: duel.botAName,
    botBName: duel.botBName,
    orders: duel.orders,
    playings: duel.playings,
    totals: duel.totals,
    winner: duel.winner,
    draw: duel.draw,
    logHash: duel.logHash,
  };
  return JSON.stringify(doc, null, 2);
}

// importDuelLog — parse and validate a duel-log document. Returns the
// duel plus a `hashMatches` flag: true when the stored hash equals the
// hash recomputed from the log's own contents.
export function importDuelLog(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error('not valid JSON');
  }
  if (!doc || doc.format !== 'botarena-duel-log/1') {
    throw new Error('not a BotArena duel log (format botarena-duel-log/1 expected)');
  }
  if (!Number.isInteger(doc.seed) || !Array.isArray(doc.orders) || doc.orders.length !== 30) {
    throw new Error('duel log is incomplete: it needs a seed and 30 orders');
  }
  if (!Array.isArray(doc.playings) || doc.playings.length !== 2) {
    throw new Error('duel log is incomplete: it needs both playings');
  }
  for (const playing of doc.playings) {
    if (!Array.isArray(playing.entries) || playing.entries.length !== 30) {
      throw new Error('duel log is incomplete: each playing needs 30 order entries');
    }
  }
  const duel = {
    version: 1,
    seed: doc.seed,
    botA: doc.botA,
    botB: doc.botB,
    botAName: doc.botAName,
    botBName: doc.botBName,
    orders: doc.orders,
    playings: doc.playings,
    totals: doc.totals,
    winner: doc.winner,
    draw: doc.draw,
  };
  duel.logHash = duelLogHash(duel);
  return { duel, hashMatches: duel.logHash === doc.logHash, storedHash: doc.logHash };
}

// replayFromSeed — rebuild a duel purely from its seed and bots. The
// replay screen uses this: the same seed and the same two bots must
// always rebuild exactly the same log and hash.
export function replayFromSeed(botA, botB, seed) {
  return playDuel(botA, botB, seed);
}

// A one-line summary of why an order ended the way it did, for the
// replay screen's "why" column.
export function describeOrder(entry) {
  return entry.text;
}
