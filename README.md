# radar2-entry

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/fikrikhaidir/radar2-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/fikrikhaidir/radar2-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty. It ranks the 198 protocols in the sealed DefiLlama snapshot that record no token (all 40 on the watchlist plus 158 below it) by an implied value derived from each one's TVL, 7-day TVL growth and months without a token. Protocols whose token already trades are kept apart and set the per-category mcap/TVL multiples. Every row carries a costed farm plan. The ranking is the model's claim, not a forecast that any token launches.

The value model is one file, `dashboard/app-model.js`. `main.ts` and the page both run it, so `board.json` and what the dashboard shows agree. The page is static, offline and framework-free, styled in the Cult UI manner: texture cards, pill tabs, textured buttons.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
```

Fonts: Geist and Geist Mono (Google Fonts, SIL OFL 1.1), self-hosted in `dashboard/` so the page needs no network (licence in `LICENSES/`).

Then open `out/dashboard/index.html`. Node 22.18 or later, standard library only, no network.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
