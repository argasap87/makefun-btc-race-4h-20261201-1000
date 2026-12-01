[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/argasap87/makefun-btc-race-4h-20261201-1000/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/argasap87/makefun-btc-race-4h-20261201-1000/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

# Ember Trail — btc-race-4h-20261201-1000

A bot that trades cbBTC/USDC on 1-minute Orca Whirlpool bars, long only,
$1,000 paper, speaking `agent-fun/bars-replay/v1`.

## Strategy

**One sentence:** it waits for the 8-bar EMA to cross up through the 21-bar
EMA, rides that trend under a wide 1.00% trailing stop, and scales in on
pullbacks — buying the dips inside the trend instead of chasing the highs.

- **Entry:** 8-EMA crosses above 21-EMA (integer EMAs over raw closes).
  $300 base buy, max slippage 300 bps.
- **Scale-in:** up to four $120 adds, each at least 0.30% below the running
  peak and only while price still holds above its 60-bar EMA. Max exposure
  $780. One add per bar at most.
- **Exit:** the whole position sells when the close trails 1.00% below the
  running peak (peak tracked from fill prices and closes). No take-profit
  ladder — winners are allowed to run.
- **Why this shape:** on the dev window 1-minute momentum is real but tiny
  (lag-1 autocorrelation ~+0.11, next-bar mean +1.8 bps after a >10 bps up
  bar) — far below the ~26 bps round-trip cost, so every fast scalper tested
  (Donchian, Bollinger, dip mean-reversion, EMA-cross with cross-down exit)
  landed at or below $0. The durable edge is the slow drift inside
  multi-hour trends (dev window +2.9% over 24h). A wide trail lets a
  multi-hundred-bps swing pay for the stops; pullback adds improve the
  average entry inside the same trend.
- **Determinism:** integer-EMA arithmetic only, no clock, no randomness, no
  network — two runs on the same data answer identically.

## Dev grade (kit `grade-local`, process driver)

- Net PnL: **+$11.32** (kit `grade-local`, process driver; two executions
  reproduced byte for byte)
- Trades: **25 filled orders**, max drawdown **2.14%**, 0 rejected orders
- Neighbouring parameters (trail 90–100 bps, dip 25–35 bps, base $250–$400)
  all land between +$11.32 and +$15.04 in the local simulator — a plateau,
  not a tuned peak. (The simulator's +$12.78 for this exact configuration
  differs slightly from the official +$11.32 because it uses float EMAs;
  the bot uses exact integer EMAs.)
- Honest caveat: the profit concentrates in the last 6 hours of the dev
  window (the strong uptrend); the first 12 hours run about -$12. This is
  a trend rider, not a market-neutral scalper, and the 4-hour race window
  may not trend the same way.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, standard library only)
- `vendor/makefun-bars.ts` — byte-for-byte copy of the kit's SDK shim
- `LICENSE` — MIT
