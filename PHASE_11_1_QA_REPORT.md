# Chess Review — Phase 11.1 QA Report

**Opening Intelligence, Database Expansion, Global Percentage Formatting, and Phase 11 Corrections**

## 1. Installed Opening Database Counts (Verified)

Paired runtime assets deployed under `public/openings/` (`dist/openings/`):
- `openingsData.json`: **12,724** unique legal SAN sequences (retains all 3,865 baseline entries in order + 8,859 new distinct sequences; no duplicates).
- `unique_names`: **10,981** distinct opening name strings.
- `eco_codes`: **500** ECO codes (A00–E99).
- `named_positions`: **12,323** named positions.
- `graph_positions_incl_start`: **15,980** indexed chess positions (including start node 0).
- `legal_continuations`: **16,515** directed legal continuation edges.
- `plies_replayed`: **149,321** validated half-moves (strict `chess.js` replay + SHA-256 manifest match passed).
- `lines_over_20_plies`: **854** (up from 109 baseline; max depth **36** plies).
- Reproducible build tools, `provenance.json`, `rejected.json`, `inputs.json`, `examples.json`, `NOTICES.md`, and `LICENSE-eco.txt` are retained in `tools/openings/` (outside the runtime bundle). Source notices and MIT license are shipped with deployed runtime assets in `public/openings/`.

## 2. Cold-Load & Lookup Performance Benchmark (`dist/openings/`)

Measured in Node against the built production `dist/openings/` artifacts:
- JSON parse (12,724 lines + 15,980-node graph): **23.43 ms**
- O(V + L) index build (zero full-line replay): **6.40 ms**
- Total cold load & index time: **29.84 ms**
- First O(1) lookup (`e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6`): **0.0026 ms** (row ID `2315`)
- Main bundle impact: removed old static `openingsData.json` JS chunk (`openings-db`) so the expanded catalogue never inflates the main JS bundle or duplicates inside Stockfish workers.

## 3. Summary of Changes

1. **Prebuilt Graph Loader & Search (`src/chess/openings.ts`, `src/pages/OpeningsPage.tsx`, `src/pages/AboutPage.tsx`, `src/pages/ReviewPage.tsx`)**
   - Shared memoized, versioned lazy loader (`loadOpeningDatabase` / `retryOpeningDatabaseLoad` / `hydrateOpeningDatabase`) using relative `./openings/` paths for localhost & GitHub Pages compatibility.
   - Removed the old 8-line prefix cap, 15-edge cap, 24-ply lookup cutoff, and `i < 20` recognition cutoff in `reviewPipeline.ts`.
   - Added `traceOpeningLine()` with canonical FEN key normalization (placement, turn, castling, legally capturable en passant), exact sequence -> terminal position -> last reached named position precedence, and separate tracking of transposition re-entry and custom starting FENs.
   - Added full-catalogue paginated search (`searchOpenings` + `Show more`) covering all 12,724 entries past row 80.
   - Replaced hardcoded `3,865` labels and single-source attribution with manifest-driven counts and links to `NOTICES.md` / `LICENSE-eco.txt`.

2. **Global Percentage Formatting (`src/chess/accuracyCore.mjs`, `src/chess/accuracy.ts`, UI components)**
   - Introduced `formatPercent`, `formatPercentPointsDelta`, and `formatRatioPercent` (`84.493743297492` → `84.5%`, `97.83333333333333` → `97.8%`, `92` → `92%`, `0` / `-0` → `0%`, `100` → `100%`, missing/invalid → `—` or context label without `%`).
   - Updated `RadarChart.tsx`, `PlayerProfileView.tsx`, `ComparePage.tsx`, and `GameReportPage.tsx` to eliminate raw `${value}%` leaks and use signed `pp` deltas without false up/down claims when rounded to zero.

3. **Opening Accuracy, Recorded Line Depth & Opening Recall (`src/services/openingMetricsService.ts`, `radarMetricsService.ts`, `skillAssessmentService.ts`, `abilityDetailService.ts`, `classification.ts`)**
   - Renamed displayed axis/skill from `Opening Knowledge` to `Opening Accuracy`, aligned aggregate threshold to `6` eligible moves (single-game radar `2`), and removed the `m.ply <= 20` shortcut from `abilityDetailService.ts`.
   - Separated Recorded Line Depth (`traceOpeningLine`, median personal matched moves, White/Black split, departure attribution) and Opening Recall (unassisted first trainer attempts only, `Not tested` at 0, building without headline `%` until 10 distinct positions).
   - Fixed `ClassificationService.classifyMove` so `isBook` never hides blunders, mistakes, inaccuracies, or forced mates (e.g. Fool's Mate `2.g4??`).

4. **Phase 11 Corrections**
   - **5A (`workerPoolCoordinator.ts`, `types/chess.ts`)**: Per-slot `positionFen`, `moveSan`, `turn`, and `telemetry` isolated per active worker; atomic desktop preview snapshot from `activeWorkers[0]`; stale callback rejection after pause/retry/cancel; fields cleared when idle.
   - **5B (`BatchDetailViews.tsx`)**: Mobile Opponents view shows Top 5 eligible repeated opponents by default with stable sort and `View All` toggle.
   - **5C (`BatchDetailViews.tsx`)**: `BatchGamesView` defaults to completed (`analysed`) games only, preserving pending queue items in persistence.
   - **5D (`ImportPage.tsx`)**: Live `deriveBatchRoster` player summary preview on retrieved selections + paginated retrieved list (replacing hardcoded `.slice(0, 10)`).

## 4. Verification Results

- SHA-256 manifest verification + strict `chess.js` replay of all 12,724 lines / 149,321 plies: **Passed**.
- `examples.json` graph & legal-move fixtures (`8/8`): **Passed**.
- `git diff --check`: **0 errors**.
- `npx tsc --noEmit`: **0 errors**.
- `npm test` (Vitest): **44 test files / 244 tests passed, 0 failures** (including `tests/phase11_1OpeningIntelligence.test.ts` with 10 new regression tests).
- `npm run build` (Vite production build): **Succeeded in 9.86s** (with `dist/openings/` verified and zero `openings-db` JS chunk bloat).

## 5. Remaining Limitations

- Opening catalogue membership is a local research/training record and does not assert popularity, win probability, or strength.
- Full end-to-end live browser checks run post-deployment against the published GitHub Pages build (`https://hariacharyakhatri.github.io/Chess-Review/`).
