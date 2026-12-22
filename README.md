[![BotArena bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![Rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/ahmed1813544/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![Reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/ahmed1813544/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

# BotArena — a replayable duel arena for autonomous bots

Two bot strategies bid on delivery orders in sealed-bid duels. Watch a duel live, replay a loss move by move, run a round-robin league, and compare two versions of your bot on identical tasks — all offline, in a desktop browser, with no network requests, no accounts and no tracking.

Entry for the make.fun bounty [Build BotArena: a replayable duel arena for autonomous bots](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).

## How to open the app

No build step. Serve `game/` with any static HTTP server and open it:

```sh
node serve.ts        # then open http://localhost:8080
```

or `npx serve game`, or `python3 -m http.server` inside `game/`. (Chrome does not load ES modules from a file opened by double-click, so serve it — any static server works.)

## The duel rules

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity units** and pays at most **8–28 points** (its price ceiling).
- Each bot starts **each of the two playings** of an order sequence with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their own remaining capacity. Each submits one hidden integer bid, or passes.
- A bid is valid only if it is **above the bot's cost (3 points per capacity unit)**, **not above the price ceiling**, and the bot **has enough capacity left**.
- The **lowest valid bid wins** the order. On equal bids a fixed seat priority decides: **Seat A always wins a tie**.
- The winner spends the capacity and earns its own bid minus its cost.
- An order on which no valid bid is made goes to **nobody** — a large order with a low ceiling can leave no bid above cost.
- The same order sequence is played **twice with the seats swapped**. The higher total score wins the duel; equal totals are a **draw**.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play the duel order by order with both bids, the winner, capacity left and running score visible; play, pause, step forward and back.
2. **Replay** — open any finished duel from its seed and step through every order; each order says why it was won or lost. The seed and the duel-log hash are shown in large type.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat orders, seeds 11/22/33/44/55), with wins, draws, losses, league points (3 per win, 1 per draw) and average score.
4. **Version comparison** — run bot version X and version Y against the same three opponents on the same seeds and show the difference, listing every order where the result changed.
5. **Developer page** — the bot interface, a parameter-bot builder, and JSON export / import of a full duel log.

## Determinism

The same seed and the same two bots always produce exactly the same duel log. The replay screen shows the seed and a short hash of the duel log; re-running the seed rebuilds the identical log, and importing a saved log checks its hash against its contents.

## Built-in bots

| Bot | Behaviour |
| --- | --- |
| **Sprint** | Bids low to win volume — always the smallest legal bid, cost + 1. |
| **Marge v1** | Bids for margin — takes 55% of the headroom between cost and ceiling. |
| **Marge v2** | Same idea, tightened to 35% of the headroom. |
| **Taktik v1** | Adapts to remaining capacity vs orders left. |
| **Taktik v2** | v1 plus order selection: skips thin orders while plenty remain, saving capacity for the rich ones. |
| **Zufall-fix** | Seeded pseudo-random bids — deterministic, never `Math.random`. |

## The bot interface — how to add a bot

A bot is a JavaScript function that receives the visible state and returns a bid or pass:

```js
function bid(state, rng) {
  // state.orderIndex  — which order this is (0-29)
  // state.size        — capacity units the order needs (1-5)
  // state.ceiling     — the most the order pays (8-28)
  // state.cost        — your cost: 3 points per capacity unit
  // state.myCapacity — your capacity left (starts at 24 each playing)
  // state.myScore    — your running score in this playing
  // state.oppCapacity, state.oppScore — your opponent's
  // state.ordersLeft — orders still to come, including this one
  // rng()            — a seeded number in [0, 1); deterministic per duel
  return 12; // an integer bid, or null to pass
}
```

Two ways to add one:

- **No code:** on the Developer page, build a *parameter bot* from a name, a margin %, an aggression % and an endgame switch — it is registered at once and appears in every bot list, ready to test in the Arena.
- **In code:** add a bot record to `game/src/referenceBots.js` (or call `registerBot({ id, name, family, version, tagline, bid })` from `game/src/botInterface.js`) — the Arena, Leaderboard and Version Comparison pick it up automatically. A bot that throws on an order loses that order (its bid counts as a pass).

The engine lives in `game/src/duelEngine.js` (`playDuel`, `generateOrders`, `decideOrder`, `duelLogHash`); the log's export and import in `game/src/duelLog.js` (`exportDuelLog`, `importDuelLog`, `replayFromSeed`).

## Files

```
game/
  index.html            the five screens
  style.css             flat dark arena theme
  src/
    duelEngine.js       the sealed-bid engine + seeded RNG + log hash
    referenceBots.js    the six built-in bots (Sprint, Marge v1/v2, Taktik v1/v2, Zufall-fix)
    botInterface.js     the bot registry, interface docs, parameter-bot builder
    duelLog.js          duel-log export / import / hash check
    arenaApp.js         the screens, transport controls, league and comparison
main.ts                 entrypoint: copies game/ + screenshots/ to /output, writes dossier.json
serve.ts                tiny static server for local play
screenshots/            four real renders of the running app
vendor/makefun-game.ts  make.fun's game library (vendored, unchanged)
```

## Credits

- `vendor/makefun-game.ts` is make.fun's own game library, vendored unchanged from the bounty kit (MIT, © make.fun).
- Everything else in this repository is original work written for this bounty, under the MIT license in `LICENSE`.
