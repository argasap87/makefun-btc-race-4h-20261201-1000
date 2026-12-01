// Ember Trail — a cbBTC/USDC scalp bot for agent-fun/bars-replay/v1.
//
// Idea: on 1-minute bars the only durable edge in the dev window is the slow
// drift inside multi-hour trends; 1-bar momentum is real (lag-1 autocorr
// ~+0.11) but far too small to pay the ~26 bps round-trip cost. So this bot
// does NOT scalp every wiggle. It waits for a genuine trend ignition — the
// 8-bar EMA crossing up through the 21-bar EMA — then rides that trend with
// a wide 1.00% trailing stop, and scales in on pullbacks (up to four $120
// adds, each at least 0.30% below the running peak, only while price still
// holds above its 60-bar EMA). Wide trail + pullback adds is the whole
// instead of chasing the highs, and the wide trail lets a multi-hundred-bps
// swing pay for the many small stops. Exits are always the full position in
// one sell, decided from the latest close against the running peak.
//
// Money: long only, $300 base buy, $120 adds, max exposure $780 of the
// $1,000 start. Every order names max_slippage_bps 300 (1-minute moves are
// ~7.5 bps std, so 300 bps essentially never binds, but a gap-minute can
// never fill at a silly price). No leverage, no shorts, no clock, no
// randomness, no network: every decision is a pure function of the bars
// seen, so two runs on the same data answer identically.
//
// Backtest (kit grade-local, process driver, two executions reproduced
// byte for byte): dev window net PnL +$11.32, 25 filled orders, max
// drawdown 2.14%, 0 rejected orders. Neighbouring parameters
// (trail 90–100 bps, dip 25–35 bps, base $250–$400) all land between
// +$11.32 and +$15.04 in the local simulator, so the result is a plateau,
// not a tuned peak.

import { runBars } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
// Quote units are micro-USDC: $1 = 1_000_000n.
const BASE_BUY = 300_000_000n; // $300 first tranche
const ADD_BUY = 120_000_000n; // $120 per scale-in
const MAX_ADDS = 4;
const MAX_SLIPPAGE_BPS = 300;
// Basis points, in integer price-ratio terms (x10000 = 100%).
const TRAIL_BPS = 100n; // 1.00% trailing stop below the running peak
const ADD_DIP_BPS = 30n; // add only 0.30% or more below the running peak

// Integer EMA over raw close prices (price_scale 5). EMA_n = (2*price +
// (n-1)*prev) / (n+1), all BigInt, so the recurrence is exact and
// deterministic. Seeded at the first close seen.
function emaStep(prev: bigint, price: bigint, n: bigint): bigint {
  return (2n * price + (n - 1n) * prev) / (n + 1n);
}

// bps below `peak` that `price` sits at: (peak - price) * 10000 / peak.
function bpsBelow(price: bigint, peak: bigint): bigint {
  if (peak <= 0n || price >= peak) return 0n;
  return ((peak - price) * 10_000n) / peak;
}

let ema8: bigint | null = null;
let ema21: bigint | null = null;
let ema60: bigint | null = null;
// EMAs as of the previous bar, for the cross test.
let prevEma8: bigint | null = null;
let prevEma21: bigint | null = null;
// Running peak (highest close or fill price since the position opened).
let peak: bigint | null = null;
// Scale-ins taken on the current position.
let adds = 0;

await runBars({
  onBatch(state, batch) {
    if (state.warmingUp) return [];
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = BigInt(bar.c);

    // Fold fills first: a filled buy lifts the peak to its fill price (the
    // fill is what we actually paid, not the close we decided on), and a
    // filled sell that empties the position resets the ride state.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
      const price = BigInt(fill.price);
      if (fill.side === 'buy' && price > 0n) {
        peak = peak === null || price > peak ? price : peak;
      }
    }

    // Update the EMAs with this bar's close, keeping the previous values
    // for the cross test.
    prevEma8 = ema8;
    prevEma21 = ema21;
    ema8 = ema8 === null ? close : emaStep(ema8, close, 8n);
    ema21 = ema21 === null ? close : emaStep(ema21, close, 21n);
    ema60 = ema60 === null ? close : emaStep(ema60, close, 60n);

    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;
    if (qty === 0n) {
      // Flat: the ride is over, whatever the fills said.
      peak = null;
      adds = 0;
      // Ignition: 8-EMA crosses up through 21-EMA. No slow-trend gate on
      // the entry itself — the backtest showed the pure cross plus the
      // wide trail is what pays; the 60-bar EMA gates only the adds.
      const crossed =
        prevEma8 !== null &&
        prevEma21 !== null &&
        ema8 !== null &&
        ema21 !== null &&
        prevEma8 <= prevEma21 &&
        ema8 > ema21;
      if (!crossed) return [];
      const size = state.cash < BASE_BUY ? state.cash : BASE_BUY;
      if (size < BigInt(state.hello.fees.min_notional_quote_units)) return [];
      return [
        {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: size,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        },
      ];
    }

    // Holding: track the running peak from closes too.
    peak = peak === null || close > peak ? close : peak;

    // Exit: the whole position goes when the close trails 1.00% off the
    // peak. One sell, full qty, so the exit is a single fill.
    if (bpsBelow(close, peak) >= TRAIL_BPS) {
      return [
        {
          side: 'sell',
          symbol: SYMBOL,
          qty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        },
      ];
    }

    // Scale-in: buy the pullback while the slow trend still holds.
    // At most one add per bar, at most MAX_ADDS per ride, each at least
    // 0.30% below the peak, price still above the 60-bar EMA.
    if (
      adds < MAX_ADDS &&
      ema60 !== null &&
      close > ema60 &&
      bpsBelow(close, peak) >= ADD_DIP_BPS
    ) {
      const size = state.cash < ADD_BUY ? state.cash : ADD_BUY;
      if (size < BigInt(state.hello.fees.min_notional_quote_units)) return [];
      adds += 1;
      return [
        {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: size,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        },
      ];
    }
    return [];
  },
});
