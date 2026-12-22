// referenceBots.js — the built-in bots shipped with BotArena.
//
// Every bot is a plain function: bid(state, rng) -> an integer bid, or
// null to pass. `state` is the visible state from duelEngine.botView:
// orderIndex, size, ceiling, cost, myCapacity, myScore, oppCapacity,
// oppScore, ordersLeft. `rng` is a seeded stream, so a bot that rolls
// dice is still deterministic for a given duel seed. A bot that throws
// loses the order (its bid counts as a pass), so bots must never throw.
//
// Five bots ship, in three families. Taktik and Marge each come in two
// versions, which is what the Version Comparison screen compares.

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Can this bot even take the order? No capacity, no bid.
function canTake(state) {
  return state.myCapacity >= state.size && state.ceiling > state.cost;
}

// Sprint — bids low to win volume. Always the smallest legal bid,
// cost + 1, whenever it can take the order. Wins orders, earns thin
// margins, and runs out of capacity early on big orders.
export const Sprint = {
  id: 'sprint',
  name: 'Sprint',
  family: 'sprint',
  version: 1,
  tagline: 'Bids low to win volume',
  bid(state) {
    if (!canTake(state)) return null;
    return state.cost + 1;
  },
};

// Marge v1 — bids for margin. Takes about 55% of the headroom between
// cost and ceiling, so it wins fewer orders but earns more on each one.
export const MargeV1 = {
  id: 'marge-v1',
  name: 'Marge v1',
  family: 'marge',
  version: 1,
  tagline: 'Bids for margin — takes 55% of the headroom',
  bid(state) {
    if (!canTake(state)) return null;
    const headroom = state.ceiling - state.cost;
    return state.cost + Math.max(2, Math.ceil(headroom * 0.55));
  },
};

// Marge v2 — the same idea, tightened: only 35% of the headroom, so it
// wins more orders than v1 at a thinner margin.
export const MargeV2 = {
  id: 'marge-v2',
  name: 'Marge v2',
  family: 'marge',
  version: 2,
  tagline: 'Bids for margin — takes 35% of the headroom',
  bid(state) {
    if (!canTake(state)) return null;
    const headroom = state.ceiling - state.cost;
    return state.cost + Math.max(2, Math.ceil(headroom * 0.35));
  },
};

// Taktik v1 — adapts to remaining capacity and orders left. When
// capacity is scarce against the orders still to come it protects its
// margin; when capacity is plentiful it bids low to win volume.
export const TaktikV1 = {
  id: 'taktik-v1',
  name: 'Taktik v1',
  family: 'taktik',
  version: 1,
  tagline: 'Adapts to capacity left vs orders left',
  bid(state) {
    if (!canTake(state)) return null;
    const headroom = state.ceiling - state.cost;
    // Orders still to come need ~3 units each on average; scarcity is
    // how far short the remaining capacity falls of that demand.
    const demand = Math.max(1, state.ordersLeft * 3);
    const scarcity = clamp(1 - state.myCapacity / demand, 0, 1);
    const share = 0.08 + scarcity * 0.55;
    return state.cost + Math.max(1, Math.round(headroom * share));
  },
};

// Taktik v2 — v1's adaptation plus order selection: it skips thin
// orders (little headroom between cost and ceiling) while plenty of
// orders are still to come, saving its capacity for the rich ones —
// a structurally different policy from v1, so the same seeds give
// different order winners, which is what the Version Comparison shows.
export const TaktikV2 = {
  id: 'taktik-v2',
  name: 'Taktik v2',
  family: 'taktik',
  version: 2,
  tagline: 'v1 plus order selection — skips thin orders, saves capacity for rich ones',
  bid(state) {
    if (!canTake(state)) return null;
    const headroom = state.ceiling - state.cost;
    if (headroom < 7 && state.ordersLeft > 8) return null;
    const demand = Math.max(1, state.ordersLeft * 3);
    const scarcity = clamp(1 - state.myCapacity / demand, 0, 1);
    const share = 0.1 + scarcity * 0.3;
    return state.cost + Math.max(1, Math.round(headroom * share));
  },
};

// Zufall-fix — seeded pseudo-random. Rolls a legal bid anywhere in the
// headroom, and passes one order in ten. Deterministic: its rolls come
// from the duel's seeded stream, never from Math.random.
export const ZufallFix = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  family: 'zufall',
  version: 1,
  tagline: 'Seeded pseudo-random bids',
  bid(state, rng) {
    if (!canTake(state)) return null;
    if (rng() < 0.1) return null;
    const headroom = state.ceiling - state.cost;
    return state.cost + 1 + Math.floor(rng() * headroom);
  },
};

export const ALL_BOTS = [Sprint, MargeV1, MargeV2, TaktikV1, TaktikV2, ZufallFix];

export function getBot(id) {
  return ALL_BOTS.find((b) => b.id === id) ?? null;
}

// The families that have more than one version: the Version Comparison
// screen offers exactly these.
export function versionedFamilies() {
  const byFamily = new Map();
  for (const bot of ALL_BOTS) {
    if (!byFamily.has(bot.family)) byFamily.set(bot.family, []);
    byFamily.get(bot.family).push(bot);
  }
  return [...byFamily.entries()]
    .filter(([, bots]) => bots.length > 1)
    .map(([family, bots]) => ({ family, versions: bots }));
}
