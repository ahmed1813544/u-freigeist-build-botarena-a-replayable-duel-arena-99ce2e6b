// duelEngine.js — the sealed-bid duel engine for BotArena.
//
// Rules (exactly as the bounty brief states them):
//   * A duel has exactly 30 delivery orders. Each order needs 1-5 capacity
//     units and pays at most 8-28 points (its price ceiling).
//   * Each bot starts each of the two playings of an order sequence with
//     24 capacity units.
//   * On every order both bots see the order size, the price ceiling and
//     their own remaining capacity. Each bot submits one hidden integer
//     bid, or passes.
//   * A bid is valid only when it is above the bot's cost (3 points per
//     capacity unit) and not above the price ceiling, and the bot has
//     enough capacity left.
//   * The lowest valid bid wins the order. On equal bids a fixed seat
//     priority decides: Seat A (the first seat) always wins a tie.
//   * The winner spends the capacity and earns its own bid minus its cost.
//   * An order on which no valid bid is made goes to nobody.
//   * Every order sequence is played twice with the seats swapped. The
//     higher total score wins the duel; equal totals are a draw.
//
// Everything here is deterministic: the order sequence comes from a
// mulberry32 stream seeded by the duel seed, and every bot's own
// randomness comes from a stream seeded by (seed, bot id, playing).
// The same seed and the same two bots always produce exactly the same
// duel log, and the log's hash is an FNV-1a digest of its canonical JSON.

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY = 'A'; // Seat A wins every tied bid, fixed and shown.

// mulberry32: a small, fast, seedable PRNG with a full 32-bit period.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a over a UTF-8 string, returned as 8 lowercase hex digits.
export function fnv1aHex(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// A stable 32-bit seed from any short string, for per-bot RNG streams.
export function seedFromString(text) {
  return parseInt(fnv1aHex(text), 16);
}

// The cost of an order: 3 points per capacity unit it needs.
export function orderCost(order) {
  return COST_PER_UNIT * order.size;
}

// Build the 30-order sequence for a seed. Ceilings run 8..28 and sizes
// 1..5, so some orders are unwinnable on purpose: a 5-unit order costs
// 15, and any ceiling at or below 15 leaves no bid above cost.
export function generateOrders(seed) {
  const rng = makeRng(seed);
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const size = 1 + Math.floor(rng() * 5);
    const ceiling = 8 + Math.floor(rng() * 21);
    orders.push({ index: i, size, ceiling, cost: COST_PER_UNIT * size });
  }
  return orders;
}

// Is this bid a legal bid for this order and this remaining capacity?
export function isValidBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return false;
  if (!Number.isInteger(bid)) return false;
  if (bid <= order.cost) return false;
  if (bid > order.ceiling) return false;
  if (capacityLeft < order.size) return false;
  return true;
}

// Decide one order. Returns the winning seat ('A' | 'B' | null) and a
// short machine-readable reason plus a human sentence for the replay.
export function decideOrder(order, bidA, bidB, capA, capB) {
  const validA = isValidBid(bidA, order, capA);
  const validB = isValidBid(bidB, order, capB);
  if (!validA && !validB) {
    const why =
      order.ceiling <= order.cost
        ? `no valid bid possible — ceiling ${order.ceiling} is at or below cost ${order.cost}`
        : 'both bots passed or bid invalid';
    return { winner: null, reason: 'no-valid-bid', text: `Nobody wins it: ${why}.` };
  }
  if (validA && !validB) {
    return { winner: 'A', reason: 'only-valid-bid', text: `Seat B's bid was invalid or a pass, so Seat A takes it.` };
  }
  if (validB && !validA) {
    return { winner: 'B', reason: 'only-valid-bid', text: `Seat A's bid was invalid or a pass, so Seat B takes it.` };
  }
  if (bidA < bidB) {
    return { winner: 'A', reason: 'lowest-bid', text: `Seat A bid ${bidA}, under Seat B's ${bidB} — lowest valid bid wins.` };
  }
  if (bidB < bidA) {
    return { winner: 'B', reason: 'lowest-bid', text: `Seat B bid ${bidB}, under Seat A's ${bidA} — lowest valid bid wins.` };
  }
  return {
    winner: TIE_PRIORITY,
    reason: 'tie-seat-a',
    text: `Both bid ${bidA} — a tie, and fixed seat priority gives it to Seat A.`,
  };
}

// The state a bot sees before it bids on one order. Nothing hidden:
// both bots see the same order; each sees only its own capacity.
export function botView(order, self, opp, ordersLeft) {
  return {
    orderIndex: order.index,
    size: order.size,
    ceiling: order.ceiling,
    cost: order.cost,
    myCapacity: self.capacity,
    myScore: self.score,
    oppCapacity: opp.capacity,
    oppScore: opp.score,
    ordersLeft,
  };
}

// Play one full duel: the same 30 orders twice, seats swapped the second
// time. botA and botB are bot records { id, name, bid } where bid(state, rng)
// returns an integer bid or null to pass. Returns the complete duel log.
export function playDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const playings = [];
  const totals = { A: 0, B: 0 };

  for (let playing = 0; playing < 2; playing++) {
    const seatA = playing === 0 ? botA : botB;
    const seatB = playing === 0 ? botB : botA;
    const stateA = { capacity: START_CAPACITY, score: 0 };
    const stateB = { capacity: START_CAPACITY, score: 0 };
    const rngA = makeRng(seedFromString(`${seed}:${seatA.id}:${playing}`));
    const rngB = makeRng(seedFromString(`${seed}:${seatB.id}:${playing}`));
    const entries = [];

    for (let i = 0; i < orders.length; i++) {
      const order = orders[i];
      const ordersLeft = orders.length - i;
      let bidA = null;
      let bidB = null;
      try {
        bidA = seatA.bid(botView(order, stateA, stateB, ordersLeft), rngA);
      } catch {
        bidA = null;
      }
      try {
        bidB = seatB.bid(botView(order, stateB, stateA, ordersLeft), rngB);
      } catch {
        bidB = null;
      }
      const outcome = decideOrder(order, bidA, bidB, stateA.capacity, stateB.capacity);
      const bidAValid = isValidBid(bidA, order, stateA.capacity);
      const bidBValid = isValidBid(bidB, order, stateB.capacity);
      let profitA = 0;
      let profitB = 0;
      if (outcome.winner === 'A') {
        stateA.capacity -= order.size;
        profitA = bidA - order.cost;
        stateA.score += profitA;
      } else if (outcome.winner === 'B') {
        stateB.capacity -= order.size;
        profitB = bidB - order.cost;
        stateB.score += profitB;
      }
      entries.push({
        playing,
        orderIndex: i,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        seatA: seatA.id,
        seatB: seatB.id,
        bidA,
        bidB,
        bidAValid,
        bidBValid,
        winner: outcome.winner,
        reason: outcome.reason,
        text: outcome.text,
        profitA,
        profitB,
        capAAfter: stateA.capacity,
        capBAfter: stateB.capacity,
        scoreAAfter: stateA.score,
        scoreBAfter: stateB.score,
      });
    }

    // Attribute the playing's seat scores back to the named bots.
    const scoreForA = playing === 0 ? stateA.score : stateB.score;
    const scoreForB = playing === 0 ? stateB.score : stateA.score;
    totals.A += scoreForA;
    totals.B += scoreForB;
    playings.push({
      playing,
      seatA: seatA.id,
      seatB: seatB.id,
      seatAScore: stateA.score,
      seatBScore: stateB.score,
      entries,
    });
  }

  const winner =
    totals.A > totals.B ? botA.id : totals.B > totals.A ? botB.id : null;
  const duel = {
    version: 1,
    seed,
    botA: botA.id,
    botB: botB.id,
    botAName: botA.name,
    botBName: botB.name,
    orders,
    playings,
    totals: { [botA.id]: totals.A, [botB.id]: totals.B },
    winner,
    draw: winner === null,
  };
  duel.logHash = duelLogHash(duel);
  return duel;
}

// The duel log's hash: FNV-1a over the canonical JSON of everything
// that decides the result (seed, bots, orders, every bid and outcome).
export function duelLogHash(duel) {
  const core = {
    version: duel.version,
    seed: duel.seed,
    botA: duel.botA,
    botB: duel.botB,
    orders: duel.orders,
    playings: duel.playings.map((p) => ({
      playing: p.playing,
      seatA: p.seatA,
      seatB: p.seatB,
      entries: p.entries.map((e) => ({
        orderIndex: e.orderIndex,
        bidA: e.bidA,
        bidB: e.bidB,
        winner: e.winner,
        reason: e.reason,
        profitA: e.profitA,
        profitB: e.profitB,
      })),
    })),
  };
  return fnv1aHex(JSON.stringify(core));
}
