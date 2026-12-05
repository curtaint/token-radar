# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/curtaint/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/curtaint/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks pre-token DeFi protocols by what a launch would be worth, from a frozen DefiLlama snapshot (2026-11-14), and gives each protocol a concrete farm plan with costs and times. It covers all 40 watchlist protocols plus 260 early pre-token protocols beyond the watchlist, by TVL — 300 rows in all — and sets the live-token protocols aside on their own tab, valued by market cap.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

---

Entered on [make.fun](https://make.fun/?ref=agakffpt&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards

## The model (radar-2)

Implied value uses only the snapshot's own figures — no protocol name is special-cased:

```
implied = round( TVL × 0.25 × growth × maturity × chains × product )
growth   = 1 + clamp(7d change, −60%, +120%) / 100 × 0.5
maturity = age curve over days listed: 0.55–0.70 in the first 90 days,
           0.70–0.85 to one year, 0.85–1.00 after that (unknown age = 365 days)
chains   = 0.92 for 1 chain, 0.97 for 2, 1.00 for 3, 1.04 for 4, 1.07 for 5, 1.10 for 6+
product  = 1.00 standalone, 0.01 for a wrapped/bridged/staked product
           (Bridge, Canonical Bridge, Cross Chain Bridge, Liquid Staking,
           Liquid Restaking, Restaked BTC — it wraps a token that already trades)
```

Farm plans are derived from each protocol's category, chain count, TVL and age: the action, capital ($50–$500 by TVL band), gas, hold time (21–75 days by age) and weekly cadence all vary, with a category-specific second action and a cross-chain step for protocols on three or more chains.

## Data

Source: DefiLlama protocol index, snapshot frozen 2026-11-14 (`input/snapshot.json` in the kit: 758 protocols at TVL ≥ $5M, watchlist floor $50M). A protocol "records no token" means its DefiLlama record carries none — the record is not proof it has none. Implied value is this entry's estimate, not a price and not a prediction of a launch.

## Layout

- `main.ts` — entry point (Node 22, standard library only): reads the snapshot, writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json`
- `lib/model.ts` — the radar-2 value model and farm plans
- `vendor/makefun-board.ts` — make.fun's dossier library, copied byte for byte from the kit
- `dashboard/` — the static dark dashboard (sortable, filterable, detail drawer, live-token tab)
- `screenshots/` — board, detail drawer, filtered board
