# token-launch-radar
[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zabran11121999/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zabran11121999/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks 226 pre-token protocols that record no token in a sealed DefiLlama snapshot of 758 protocols dated 2026-11-14, with a watchlist floor of $50M: 40 watchlist entries and 186 early entries below the watchlist floor. Implied launch value is this entry's own radar-2 model claim, not a promise of a launch, valuation, or reward. Every ranked row includes a seven-step farm plan with concrete costs and times.

## Run it

Requires Node 22; the program uses only the standard library. Place the sealed snapshot at `input/snapshot.json`, then run:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

The grader mounts the snapshot at `/input`; the command above uses the local snapshot location.

Open `out/dashboard/index.html` after running it for the static, no-network dashboard: a sortable and filterable board, per-protocol details with the model equation and farm plan, and a separate Live-token view for protocols whose token already trades.

## How the model works

The radar-2 model derives reference multiples from token-bearing protocols in the same sealed snapshot. It uses per-category median market-cap/TVL multiples, winsorised at 2x and shrunk toward the global median; categories with fewer than three samples use the global median. Growth, operating maturity, and chain diversification adjust the resulting estimate.

`implied = TVL x category multiple x growth x maturity x chains`

- **TVL:** Protocol total value locked in the snapshot.
- **Category multiple:** Snapshot-derived category reference multiple with winsorisation, shrinkage, and the sparse-category fallback.
- **Growth:** Log-damped adjustment for seven-day growth.
- **Maturity:** Adjustment rewarding longer operation while the protocol records no token.
- **Chains:** Adjustment for chain diversification.

## Layout

- `main.ts` — Node 22 entry point for reading the snapshot and producing output.
- `lib/model.ts` — radar-2 valuation and ranking model.
- `vendor/makefun-board.ts` — vendored make.fun board integration; do not modify.
- `dashboard/` — static dashboard (`index.html`, `app.css`, and `app.js`).
- `screenshots/` — dashboard screenshots.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
