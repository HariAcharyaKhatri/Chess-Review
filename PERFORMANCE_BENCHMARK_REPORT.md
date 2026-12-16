# Performance & Scale Benchmark Report (Phase 9.4)

All bundle, runtime, engine throughput, and IndexedDB storage measurements below were directly collected against production Vite builds (`vite v6.4.5`) and Playwright Chromium (`chrome.exe v1255`).

---

## 1. Bundle & Asset Size Optimization (`vite.config.ts` & `src/App.tsx`)

| Artifact / Chunk | Before (`f384d37` Build) | After Phase 9.4 (`React.lazy` + Plugin) | Delta | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Initial Entry JS (`index-*.js`)** | `866.92 kB` (`222.10 kB` gz) | **`164.05 kB` (`50.38 kB` gz)** | **-81.1% raw / -77.3% gz** | Code-split 12 secondary pages behind `React.lazy()` + `<Suspense>` |
| **Duplicate ORT WASM (`dist/assets/ort-wasm-*.wasm`)** | `29,520.97 kB` (`6,983.99 kB` gz) | **`0 kB` (removed)** | **-28.8 MB artifact** | Eliminated redundant Vite hash copy; runtime loads un-hashed files from `dist/ort/` |
| **Rollup `> 500 kB` Warnings** | 2 warnings | **0 warnings** | **Eliminated** | All JS chunks `< 450 kB` raw / `<= 121.8 kB` gzip |
| **`openings-db-*.js` (deferred to `/openings`/`/review`)** | `447.30 kB` (`67.51 kB` gz) | `447.30 kB` (`67.51 kB` gz) | Lazy-loaded | Not downloaded on initial `/` load |
| **`maia-*.js` (deferred to Human tab)** | `418.35 kB` (`114.96 kB` gz) | `436.46 kB` (`121.79 kB` gz) | Lazy-loaded | `maiaLoadedAtStartup: false` confirmed by network trace |
| **Vendor Core (`vendor-*.js`)** | `193.14 kB` (`61.73 kB` gz) | `193.14 kB` (`61.73 kB` gz) | Unchanged | React 18 + React Router DOM 6 |
| **Global Stylesheet (`index-*.css`)** | `63.17 kB` (`11.56 kB` gz) | `63.49 kB` (`11.63 kB` gz) | `+0.32 kB` | Includes Phase 9.4 WCAG 2.2 AA contrast fixes |

---

## 2. Browser IndexedDB Stress Benchmark (`100` to `10,000` Summaries)

Executed via Chromium against an isolated temporary browser database profile (`chess_player_analytics_db`, `version 3`) measuring write throughput, `getAll()`, Level 1 `Players` Directory render latency, Level 2 Dedicated Profile (9 tabs + Career Aggregate + 12-axis Radar SVG) render latency, and JS Heap usage (`benchmarks/indexeddb-stress-results.json`).

| Record Scale (`GameAnalysisSummary`) | Bulk Put Latency | `getAll()` Read Latency | Directory (`/player`) Render | Profile + 12-Axis Radar Render | JS Heap Used |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **100 summaries** | `6 ms` | `5 ms` | `132 ms` *(cold nav)* | `107 ms` | `13.3 MB` |
| **1,000 summaries** | `40 ms` | `56 ms` | **`20 ms`** | `312 ms` | `18.2 MB` |
| **5,000 summaries** | `209 ms` | `248 ms` | **`23 ms`** | `1,390 ms` | `42.7 MB` |
| **10,000 summaries** | `440 ms` | `481 ms` | **`18 ms`** | **`2,016 ms`** | **`70.4 MB`** |

### Key Architectural Takeaways
1. **O(1) Perceived Directory Speed (`18–23 ms` at 10k games):** Separating Level 1 Directory from Level 2 Career Analytics keeps opening `#/player` near-instant even at 10,000 stored game summaries.
2. **Sub-Linear / Bounded Memory Growth:** Storing compact `GameAnalysisSummary` rows (`summary_only` retention) instead of raw full move-by-move evaluations holds 10,000 games comfortably at `70.4 MB` JS heap (`~481 ms` bulk IDB read, `~2.0s` total career aggregation + chart SVG render).

---

## 3. Native Stockfish 19 Engine Benchmark Throughput (`scripts/benchmark-phase9_4-calibration.mjs`)

Executed across **280 real distinct games** (`560` player-game sides, `17,472` analysed plies up to 80 plies/game, **121,761,528 total nodes**, avg **`6,969 nodes/ply`**) at `Depth 10` (`Hash 32 MB`, `Threads 1` across `4` parallel processes) + **21 full-ply mandatory regression games** at `Depth 12`:
- **Elapsed Wall Time:** `82 seconds` total (`0` failed/timed-out evaluations across all 17,472+ plies).
- **Live Browser WASM Throughput (Chromium headless E2E):** Completed 32-ply tactical game review in Stockfish 19 Lite WASM (`Depth 10`, WDL enabled) cleanly inside Test 2 (`total test runtime 2.2s` on Chromium).
