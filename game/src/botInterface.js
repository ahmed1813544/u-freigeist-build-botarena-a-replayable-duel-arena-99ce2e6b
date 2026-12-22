// botInterface.js — the developer-facing bot interface for BotArena.
//
// A bot is a JavaScript function or module that receives the visible
// state and returns a bid or pass:
//
//   function bid(state, rng) {
//     // state: { orderIndex, size, ceiling, cost,
//     //          myCapacity, myScore, oppCapacity, oppScore, ordersLeft }
//     // rng:   () => a number in [0, 1), seeded per duel — deterministic
//     return 12;    // an integer bid, or null to pass
//   }
//
// A bid is valid only when it is an integer above cost (3 points per
// capacity unit) and not above the price ceiling, and the bot still has
// enough capacity left for the order. The lowest valid bid wins; on a
// tie, Seat A has fixed priority. A bot that throws on an order loses
// that order (its bid counts as a pass).
//
// This module is the registry every screen uses: register a bot once,
// and the Arena, the Leaderboard and the Version Comparison can all
// play it. The parameter bot below lets a developer build a bot from
// numbers alone — no code needed — and test it in the Arena at once.

import { ALL_BOTS, getBot } from './referenceBots.js';

export const BOT_INTERFACE_DOC = `A bot is a function bid(state, rng):
  state.orderIndex  — which order this is (0-29)
  state.size        — capacity units the order needs (1-5)
  state.ceiling     — the most the order pays (8-28)
  state.cost        — your cost: 3 points per capacity unit
  state.myCapacity — your capacity left (starts at 24 each playing)
  state.myScore    — your running score in this playing
  state.oppCapacity, state.oppScore — your opponent's
  state.ordersLeft — orders still to come, including this one
  rng()            — a seeded number in [0, 1); deterministic per duel
Return an integer bid, or null to pass.
A bid is valid only if it is above cost, at most the ceiling, and you
have the capacity. Lowest valid bid wins; ties go to Seat A.`;

// The registry: the shipped bots plus any the developer adds in-session.
const registry = new Map(ALL_BOTS.map((b) => [b.id, b]));

export function registerBot(bot) {
  if (!bot || typeof bot.id !== 'string' || typeof bot.bid !== 'function') {
    throw new Error('a bot needs an id string and a bid(state, rng) function');
  }
  registry.set(bot.id, bot);
  return bot;
}

export function listBots() {
  return [...registry.values()];
}

export function findBot(id) {
  return registry.get(id) ?? getBot(id) ?? null;
}

// makeParameterBot — build a bot from numbers, no code required.
// margin: the share of the headroom (ceiling - cost) the bot adds to
// cost. aggression: 0..1, how much it drops its bid when capacity is
// plentiful. endgame: when true, it bids cost + 1 on the last five
// orders while it is behind.
export function makeParameterBot({ id, name, margin = 0.4, aggression = 0.5, endgame = false }) {
  const safeMargin = Math.max(0, Math.min(0.95, margin));
  const safeAggression = Math.max(0, Math.min(1, aggression));
  const bot = {
    id,
    name,
    family: 'custom',
    version: 1,
    tagline: `Parameter bot — margin ${Math.round(safeMargin * 100)}%, aggression ${Math.round(safeAggression * 100)}%${endgame ? ', endgame chase' : ''}`,
    bid(state) {
      if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
      const headroom = state.ceiling - state.cost;
      if (endgame && state.ordersLeft <= 5 && state.myScore < state.oppScore) {
        return state.cost + 1;
      }
      const demand = Math.max(1, state.ordersLeft * 3);
      const plenty = Math.max(0, Math.min(1, state.myCapacity / demand - 0.5));
      const share = safeMargin * (1 - safeAggression * plenty);
      return state.cost + Math.max(1, Math.round(headroom * share));
    },
  };
  return registerBot(bot);
}
