# Chess Review — Final QA, Engine Validation & Phase 3 Upgrade Report

**Project:** Chess Review (`d:\HARI KHATRI\Chess Review`)
**Repository:** https://github.com/HariAcharyaKhatri/Chess-Review
**Live Production URL:** https://hariacharyakhatri.github.io/Chess-Review/
**Baseline Commit (Stage 1–3):** `b8b5eab` (86 passing tests)
**Phase 3 Code & Asset Deployment Commits:** `13a85de`, `6065e18`, `0fb0562`
**Automated Test Suite:** 14 test files / **101 passing tests** (`vitest run`) • TypeScript (`tsc --noEmit`): 0 errors • Vite Production Build: passing

---

## 1. Executive Summary

Phase 3 upgrades Chess Review from legacy classical Stockfish 10 (`stockfish.js@10.0.2`) to **Stockfish 19 NNUE WebAssembly** (`stockfish@19.0.1`), introduces authentic `UCI_ShowWDL` three-outcome probabilities, adds depth-complete evaluation (`depthPriority`), adds Lichess-compatible accuracy aggregation alongside Standard mode, enforces sample-size gating & genuine FIDE Tournament Performance Ratings (TPR), integrates genuine client-side neural human move prediction via **Maia-3 5M ONNX** (`maia3-js@0.2.0` + `onnxruntime-web@1.31.1`), adds live ongoing (`*`) PGN extension without duplicate games, and preserves backwards compatibility with **Stockfish 10 Legacy** analyses.

All automated tests (`101/101`), TypeScript checks, production Vite builds, native-vs-WASM engine benchmarks, Maia-3 browser validation benchmarks, GitHub Actions Pages deployments, Microsoft Edge E2E verification, and Chrome E2E verification passed cleanly.

---

## 2. Stockfish 19 Upgrade & Static Hosting Architecture

- **Removed:** Legacy `stockfish.js@10.0.2` (`Stockfish 2019-08-15 Multi-Variant` classical evaluation).
- **Installed:** `stockfish@19.0.1` (`GPL-3.0`, documented in [LICENSES.md](file:///d:/HARI%20KHATRI/Chess%20Review/LICENSES.md) and [ENGINE_ARCHITECTURE.md](file:///d:/HARI%20KHATRI/Chess%20Review/ENGINE_ARCHITECTURE.md)).
- **Variants & Fallback Chain:**
  1. `stockfish-19-lite-single` (~1.85 MB WASM, net `nn-61e7af4bb97d.nnue`) — default for Auto mode, batch queues, and low-memory hosts.
  2. `stockfish-19-single` (~94.6 MB WASM, net `nn-1a298aa575a0.nnue`) — selectable in Settings/Analysis or auto-selected on high-core desktop deep reviews (`depth >= 16`).
  3. `stockfish-19-asm` (~3.16 MB JS, zero external `.wasm`) — automatic fallback when WebAssembly fails or is unsupported.
- **Asset Delivery & Probe Hardening:**
  - `scripts/sync-worker-assets.mjs` syncs all engine, Maia-3 5M ONNX, and ORT `.wasm`/`.mjs` binaries during `predev` and `prebuild` so Git stays free of multi-megabyte binary blobs while GitHub Actions deploys `./dist` to GitHub Pages.
  - Blob Workers pass the `.wasm` path via URL fragment (`blobUrl + '#' + encodeURIComponent(wasmUrl)`) and receive live download metrics over a `MessageChannel` `progressPort`.
  - Asset pre-flight probes use `fetch(url, { method: 'HEAD', cache: 'no-store' })` so CDNs omitting `Vary: Range` (such as GitHub Pages) never cache-poison subsequent full `WebAssembly.instantiateStreaming()` / ONNX downloads with partial 206 byte ranges.

---

## 3. Native Stockfish 19 Benchmark Parity Results (`benchmarks/stockfish19-parity-results.json`)

Measured across 22 representative positions (Openings, Middlegames, Endgames, Tactical, Forced Mates, Terminal Mate) at `Depth 12`, `Hash 32 MB`, `Threads 1`:

| Engine Pair | Best-Move Match (%) | Mean Non-Terminal Abs Δcp |
| :--- | :---: | :---: |
| Old Stockfish 10 WASM vs Native SF 19 *(Baseline `b8b5eab`)* | 54.5% | 118.6 cp |
| **Stockfish 19 Lite WASM** (`nn-61e7af4bb97d.nnue`) vs Native SF 19 | 45.5% | **52.7 cp** |
| **Stockfish 19 Full WASM** (`nn-1a298aa575a0.nnue`) vs Native SF 19 | **100.0%** | **0.0 cp** |

---

## 4. Phase 2.1 Root-Cause Findings & Complete-Game Calibration (`benchmarks/gukesh-sindarov-diagnostics.csv`)

### Root Causes Found
1. Legacy Stockfish 10 classical evaluations diverged from NNUE Stockfish 19 by an average of `118.6 cp`.
2. Previous `EngineClient` searches issued `go depth <N> movetime <ms>` (default `1500 ms`), silently cutting off deeper depth settings (`Depth 15` / `Depth 17`) before completion.
3. Unweighted arithmetic aggregation understated or missed sharp tactical volatility compared to Lichess's volatility-weighted + harmonic model.

### Verified Complete-Game Benchmark Comparisons

| Game | Engine & Depth | Standard Mode (W / B) | Lichess Mode (W / B) | ACPL (W / B) |
| :--- | :--- | :---: | :---: | :---: |
| **Gukesh–Sindarov WCC 2026 G12 (Moves 1–30 `*` ongoing prefix)** | SF 19 Lite WASM d15 | **97.5% / 99.6%** | 94.8% / 98.7% | 8.5 / 2.0 |
| **Gukesh–Sindarov WCC 2026 G12 (Moves 1–30 `*` ongoing prefix)** | Native SF 19 d17 | **97.1% / 99.5%** | 93.6% / 98.8% | 10.3 / 2.5 |
| **Gukesh–Sindarov WCC 2026 G12 (Full 66 plies `0-1`)** | SF 19 Full WASM d12 | 97.3% / 99.7% | 94.6% / 99.3% | 9.2 / 1.5 |
| **Gukesh–Sindarov WCC 2026 G12 (Full 66 plies `0-1`)** | Native SF 19 d17 | 93.9% / 98.9% | 88.0% / 98.2% | 27.8 / 4.5 |
| **Byrne–Fischer (1956, 82 plies)** | *Old SF10 WASM d12* | *85.4% / 92.6%* | — | *63.4 / 27.3* |
| **Byrne–Fischer (1956, 82 plies)** | SF 19 Full WASM d12 | **92.3% / 98.0%** | 93.6% / 97.2% | 30.5 / 12.0 |
| **Gukesh–Sindarov (2024 Tata Steel, 67 plies)** | SF 19 Lite WASM d12 | **94.2% / 91.2%** | 90.2% / 84.0% | 21.3 / 33.3 |
| **Amateur (~1200 Club Rapid, 75 plies)** | SF 19 Lite WASM d12 | 88.5% / 90.5% | **80.3% / 55.8%** | 52.5 / 69.4 |

See [ACCURACY_METHODOLOGY.md](file:///d:/HARI%20KHATRI/Chess%20Review/ACCURACY_METHODOLOGY.md).

---

## 5. Performance Estimation & FIDE TPR

- Single-game Elo estimation now gates sample sizes `< 10` non-forced evaluated moves, returning `sufficientData: false`, `rating: null`, and `"Insufficient data for performance estimation."` (documented in [PERFORMANCE_ESTIMATION.md](file:///d:/HARI%20KHATRI/Chess%20Review/PERFORMANCE_ESTIMATION.md)).
- Sufficient single-game samples display an experimental confidence range (e.g., `~2740 (2610–2870)`) inversely scaled with `sqrt(N)`.
- Genuine FIDE multi-game Tournament Performance Rating (`calculateTournamentPerformanceRating`) implements `R_opp + dp(p)` via logistic inverse lookup excluding unrated games.

---

## 6. Real Three-Outcome WDL Probabilities (`UCI_ShowWDL` & Maia-3)

- `EngineClient` enables `setoption name UCI_ShowWDL value true` when advertised during UCI handshake.
- Side-to-move per-mille triplets `[w, d, l]` are normalized in `UciParser.normalizeWdlToWhite` to fixed **White Win / Draw / Black Win** percentages summing cleanly to `100.0%` via largest-remainder rounding, invariant under Black-to-move turns and board orientation flips (verified in both Edge and Chrome E2E).
- `WdlBar` allows toggling between **Engine WDL** (`stockfish_wdl`) and **Human Outcome Forecast** (`maia3_value`), while `AnalysisGraph` supports toggling between **Eval** and stacked **WDL %** history. Legacy Stockfish 10 records explicitly indicate unavailable engine WDL without fabricating draws. See [WDL_METHODOLOGY.md](file:///d:/HARI%20KHATRI/Chess%20Review/WDL_METHODOLOGY.md).

---

## 7. Maia-3 5M ONNX Human Move Prediction & Validation (`benchmarks/maia3-validation-results.json`)

- Integrated lazy-loaded `maia3_5m.onnx` (22,550,022 B) via `maia3-js/web` + `onnxruntime-web` single-threaded SIMD WASM (`numThreads: 1` when COOP/COEP is absent).
- **Browser Validation Results (Headless Chromium over Vite HTTP, 172 held-out plies):**
  - Cold session load: **1,377 ms** | Forward pass: **36–53 ms/position**
  - Beginner (~800, 47 plies): **57.4% Top-1**, **80.9% Top-3**, **0 illegal moves**, **0 WDL sum errors**
  - Club (~1200, 67 plies): **59.7% Top-1**, **79.1% Top-3**, **0 illegal moves**, **0 WDL sum errors**
  - GM (~2500 Gukesh–Sindarov G12, 58 plies): **43.1% Top-1**, **63.8% Top-3**, **0 illegal moves**, **0 WDL sum errors**
  - Elo conditioning sensitivity (`Italian Game`): Top move shifts cleanly from `O-O (36.2%)` at 800 Elo (`Draw 3.0%`) to `d6 (57.2%)` at 2500 Elo (`Draw 9.4%`).
- Review Studio (`HumanPredictionPanel` + `ChessBoard` violet arrow): rating presets (`800–2500`), PGN Elo autofill, clickable candidates playing directly onto the single main board, Human-vs-Engine divergence badges (agreement, cp gap when searched, Shannon entropy diversity, complexity), and explicit Lichess rating scale + non-personalized scope disclosures. See [HUMAN_MOVE_PREDICTION.md](file:///d:/HARI%20KHATRI/Chess%20Review/HUMAN_MOVE_PREDICTION.md).

---

## 8. Ongoing PGN (`*`) & Legacy Stockfish 10 Migration

- Ongoing games ending in `*` display a clear `Ongoing / Partial Game (*)` provisional badge with analyzed vs total plies and an **"Update Ongoing PGN"** modal checking prefix compatibility (`PgnParser.checkOngoingExtension`), updating the existing IndexedDB record without duplicating games (`gamesBefore === gamesAfter === 1` verified in Edge E2E), and reusing compatible Stockfish 19 prefix evaluations.
- Legacy Stockfish 10 analyses display `"Legacy analysis — Stockfish 10"`, skip outdated cache during batch sessions (`analysisQueue.ts`, `sessionManager.ts`), offer **"Upgrade Legacy SF10"** in Batch Analysis and **"Reanalyse with Stockfish 19"** in Review Studio, and preserve originals inside `previousAnalysis` with **"View Original"** and **"Compare"** controls.

---

## 9. Cross-Browser, Viewport & Deployment Verification Matrix

| Check / Environment | Result | Key Observed Evidence |
| :--- | :---: | :--- |
| **Vitest Suite (`npm test`)** | **14 files / 101 tests PASS** | Zero failures, zero skipped assertions |
| **TypeScript (`tsc --noEmit`) & Vite Build** | **PASS (0 errors)** | Clean build (`~6.6s`); all binary assets synced by `scripts/sync-worker-assets.mjs` |
| **GitHub Actions CI/CD** (`0fb0562`) | **PASS** (`48137774459`) | Deployed `./dist` to `https://hariacharyakhatri.github.io/Chess-Review/` |
| **Microsoft Edge Live E2E (`msedge.exe`)** | **PASS** | `Lite` (`nn-61e7af4bb97d.nnue`, `1535ms`), `Full` (`nn-1a298aa575a0.nnue`, `18069ms`), `UCI_ShowWDL: true`, WDL flip invariance (`W 5.4% D 94% B 0.6%`), Ongoing PGN `1->1` non-duplicate, Maia-3 interactive candidates, 0 console/page/request errors, **0 horizontal overflow** across `1280x800`, `768x1024`, and `375x812` all 10 routes |
| **Chrome Live E2E (`browser` subagent)** | **PASS** | Verified `Stockfish 19 Lite WASM` + `Stockfish 19 WASM` (`nn-1a298aa575a0.nnue`, `UCI_ShowWDL: Active`), `W 7.7% / D 92.1% / B 0.2%` flip invariance, `Eval | WDL` chart, `Maia-3` 800/1500/2500 Elo shifts & Human/Engine divergence arrows on single board (`aSquareCount: 1`), Desktop `1280x800`, Tablet `768x1024`, Mobile `375x812` clean, **0 console errors** |
| **Firefox** | Not Installed Locally | Local environment includes Chrome and Edge; Chromium verification confirmed across both |

---

## 10. Phase 4: Game Import, Library Integrity & Metadata Accuracy (`8d3df7c`)

### Root Causes Identified & Fixed
1. **Misleading `'blitz'` Time-Control Fallback (`src/chess/pgnParser.ts`):** `PgnParser.parseTimeClass()` previously returned `'blitz'` when `TimeControl` was missing, `?`, `-`, or multi-stage (`40/7200:1800+30`), causing classical Gukesh–Sindarov World Championship games to display as Blitz. Replaced with `parseTimeControlDetails()` supporting simple, multi-stage classical, FIDE broadcast strings, correspondence/daily (`1/86400`), untimed (`-`), and unknown (`?`/missing -> `'unknown'`), preserving `timeControlDisplay`, `timeControlDescription`, `round`, and `endTime`.
2. **Chess.com 3-Month Cap & Same-Day Date Sorting (`src/services/chessComImporter.ts`, `src/pages/ImportPage.tsx`):** `ImportPage` capped Chess.com fetching to 3 monthly archives and sorted only by `YYYY.MM.DD`. Updated to `fetchGamesDetailed()` traversing archives in reverse chronological order without an artificial 3-month cap, sorting by `end_time` timestamp, validating `rules === 'chess'`, and reporting archive/game errors and unsupported variants.
3. **Lichess NDJSON Validation (`src/services/lichessImporter.ts`):** Added `fetchGamesDetailed()` with NDJSON validation, `variant !== 'standard'` unsupported reporting, `lastMoveAt`/`createdAt` timestamps, and `timeControlDisplay`.
4. **Import Counters & Retrieved Games Panel (`src/pages/ImportPage.tsx`):** Displays `Requested`, `Retrieved`, `Newly Imported`, `Already Saved`, `Unsupported`, and `Failed`, plus a dedicated `Retrieved Games` list with direct `Analyse All Retrieved`, `Analyse Newly Imported`, and `Open` actions.
5. **Duplicate Detection, Merging & Library Metadata Repair (`src/storage/indexedDb.ts`):** Added `findPossibleDuplicates()`, safe `mergeDuplicateGames()` (preserving analyses), `previewLibraryMetadataRepair()`, and `applyLibraryMetadataRepair()`.
6. **GameTable Filtering & Sorting (`src/components/GameTable/GameTable.tsx`):** Added platform, time-class (`bullet`/`blitz`/`rapid`/`classical`/`daily`/`unknown`), and status (`completed`/`ongoing`/`analysed`/`unanalysed`/`modern`/`legacy`) filters, sorting (`newest`/`oldest`/`white_acc`/`black_acc`/`imported`), clear `Select All (Library)` labeling, and `timeControlDisplay` tooltips.

### Verification Results (Phase 4)
- **Vitest Suite (`npm test`):** **15 files / 108 tests PASS** (added `tests/phase4ImportAndMetadata.test.ts` with 7 regression tests; 0 failures).
- **Production Build (`npm run build`):** **PASS** (0 TypeScript errors).
- **GitHub Actions CI/CD (`8d3df7c`):** **PASS** (`48214326077`) — deployed to `https://hariacharyakhatri.github.io/Chess-Review/`.
- **Live Website Verification (`https://hariacharyakhatri.github.io/Chess-Review/#/import`):**
  - **Chess.com (`hariacharyakhatri`, Last 10 Games):** `Requested: 10`, `Retrieved: 10`, `Newly Imported: 0`, `Already Saved: 10`, `Unsupported: 0`, `Failed: 0`. Top 3 retrieved games (`Tarek-lotfy vs HariAcharyaKhatri`, `Migalart vs HariAcharyaKhatri`, `33pavol vs HariAcharyaKhatri`) sorted newest-first with `Bullet — 2+1` and `2026.12.08`.
  - **Classical PGN (`TimeControl "40/5400+30:1800+30"`):** Classified under **Classical** in Stats (`1 Games`, not `Blitz`).
  - **Console Errors:** 0 console errors observed.

---

## 11. Phase 4.1: Critical Import-to-Analysis Workflow Fix (`eff6186`)

### Confirmed Root Causes & Fixes
1. **Incorrect Navigation Routes (`src/utils/routes.ts`, `src/pages/ImportPage.tsx`):**
   - `ImportPage` previously navigated to `/analyse?gameIds=...` instead of `/analysis` and `/review/${g.id}` instead of `/review?gameId=...`.
   - Added centralized typed route builders (`buildAnalysisRoute`, `buildReviewRoute`, `buildReportRoute`, `parseGameIdsParam`) with proper URL encoding and updated all `ImportPage` navigation targets.
2. **Import-to-Batch Queue Selection Transfer (`src/pages/AnalysisPage.tsx`):**
   - `AnalysisPage` previously ignored `?gameIds=` and unconditionally reset `selectedIds` to an empty `Set`.
   - Updated `loadInitialData()` to resolve incoming `gameIds` against IndexedDB records, preselect exact matching games, report any missing IDs, preserve selection across `DeviceMonitor` async initialization, and persist `chess_review_last_retrieved_ids` in `sessionStorage` for the **Latest Import (N)** group. Normal navigation without `?gameIds=` still starts with an empty selection.
3. **Individual Analyse / Reanalyse / Review / Open Lifecycle (`src/pages/ImportPage.tsx`, `src/pages/ReviewPage.tsx`):**
   - Separated **Open** (opens board without auto-analysis), **Review** (opens cached analysis), **Analyse** (starts Stockfish analysis for unanalysed games via `autoReview=1`), and **Reanalyse** (triggers fresh analysis via `autoReview=1&forceReanalyse=1` while preserving `previousAnalysis`).
   - Removed the `setSearchParams` + `setTimeout(..., 50)` race condition in `ReviewPage.tsx` so auto-analysis starts reliably once game metadata, settings, and PGN parsing complete.
4. **Chronological Sorting & `40/7200` Tournament Time Control (`src/utils/gameSorting.ts`, `src/chess/pgnParser.ts`, `src/storage/indexedDb.ts`):**
   - Added `sortGamesChronologically()` (`endTime` -> PGN `date` -> `importedAt` fallback) used by `ImportPage` and `AnalysisPage`.
   - Fixed `PgnParser.parseTimeControlDetails()` so single-stage tournament controls like `40/7200` classify as `classical` instead of `correspondence` (which now requires per-move multi-hour ratios like `1/86400` or `1/259200`).
   - Wired **Repair Metadata** (preview + apply, preserving authoritative Chess.com/Lichess metadata and existing analyses) and **Check Duplicates** (safe preview + merge) into `ImportPage`.

### Verification Results (Phase 4.1)
- **Vitest Suite (`npm test`):** **15 files / 111 tests PASS** (added 3 Phase 4.1 regression tests in `tests/phase4ImportAndMetadata.test.ts`; 0 failures).
- **Production Build (`npm run build`):** **PASS** (0 TypeScript errors).
- **GitHub Actions CI/CD (`eff6186`):** **PASS** (`48225724814`) — deployed to `https://hariacharyakhatri.github.io/Chess-Review/`.
- **Live Website Verification (`https://hariacharyakhatri.github.io/Chess-Review/`):**
  - **Import-to-Batch Queue (`hariacharyakhatri`, Last 10 Games):** Retrieved 10 games (`Tarek-lotfy vs HariAcharyaKhatri`, `Migalart vs HariAcharyaKhatri`, etc.); clicking **Analyse All Retrieved (10)** navigated to `#/analysis?gameIds=chesscom_189028275404%2C...%2Cchesscom_189017102780&source=retrieved`, displayed `"Transferred 10 game(s) from your latest import."`, and selected `10 / 32`.
  - **Open / Review:** Clicking **Review** on `Tarek-lotfy vs HariAcharyaKhatri` and **Open** on `Migalart vs HariAcharyaKhatri` opened `#/review?gameId=...` with the exact game without auto-starting analysis.
  - **Individual Analyse & Reanalyse:** Clicking **Analyse** on `Migalart vs HariAcharyaKhatri` (`chesscom_189028030378`) opened `#/review?gameId=chesscom_189028030378&autoReview=1&depth=12`, ran Stockfish 19 WASM across 69 plies, and saved White `95%` / Black `85.2%`. Returning to `#/import` showed **Reanalyse**, which opened `#/review?gameId=chesscom_189028030378&autoReview=1&forceReanalyse=1&depth=12` and ran a fresh analysis (`95.5%` / `88.2%`).
  - **Console Errors:** 0 console errors observed across all steps.

---

## 12. Phase 5: Accuracy Calibration, Root `searchmoves`, Classification & 10-Game Batch Verification (`e50c6a0`)

### Root Causes & Implemented Fixes
- **Game `189028275404` (`Tarek-lotfy vs HariAcharyaKhatri`) Diagnostic (`benchmarks/game-189028275404-diagnostics.{json,csv}`):** Identified dominant-position saturation (`25...e3` dropping 723 cp yet scoring 91.2%, and 3 missed mate-in-3s scoring 100%), automatic 100% book override (`1...d5`), forced-move dilution, and independent post-move horizon jitter.
- **Targeted Root `searchmoves` (`src/engine/engineClient.ts`, `src/analysis/reviewPipeline.ts`):** Added UCI `searchmoves` support and triggered root-to-root verification when preliminary CPL >= 15, deltaWP >= 2%, or a mate transition occurs.
- **Accuracy & Classification Calibration (`src/chess/accuracy.ts`, `src/chess/classification.ts`, `src/types/chess.ts`):**
  - Removed automatic 100% scoring for `book` moves and excluded `forced` (1-legal-move) moves from player aggregates.
  - Added `'balanced'` mode (`calculateBalancedMoveAccuracy`) with dominant-position conversion & missed-mate penalties, plus in-place `recalculateGameAccuracy()` (`Standard`, `Balanced`, `Lichess-Inspired`) in `ReviewPage`.
  - Added explicit `'unevaluated'` classification and removed blanket `ply <= 6` book classification.
  - Replaced ambiguous `Win Prob: X%` in `ReviewSummary.tsx` with explicit `WDL: W/D/B` or `Exp. Score: X%`.
- See [ACCURACY_CALIBRATION_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/ACCURACY_CALIBRATION_REPORT.md) for full multi-game benchmark tables (`Tarek-lotfy vs HariAcharyaKhatri`, `Gukesh vs Sindarov`, `Byrne vs Fischer 1956`).

### Verification Results (Phase 5)
- **Vitest Suite (`npm test`):** **16 files / 117 tests PASS** (added `tests/phase5AccuracyCalibration.test.ts` with 6 tests; 0 failures).
- **Production Build (`npm run build`):** **PASS** (0 TypeScript errors).
- **GitHub Actions CI/CD (`e50c6a0`):** **PASS** (`48233230677`) — deployed to `https://hariacharyakhatri.github.io/Chess-Review/`.
- **Live Website Verification (`https://hariacharyakhatri.github.io/Chess-Review/`):**
  - **Complete 10-Game Batch (`hariacharyakhatri`, Last 10 Games):** All **10 / 10 games completed** (`Batch Analysis Completed!`, running average accuracy `85%`, all 10 games with stored results and `Open Review` links).
  - **WDL Label Audit (`chesscom_189028275404`):** Move review card displays `WDL: 0 / 52 / 48` and `WDL: 14/86/0` (zero `Win Prob:` labels remaining).
  - **In-Place Formula Recalculation (`chesscom_189028275404`):** Switching `Formula:` from `Standard Mode` (`75.6% / 96.3%`) to `Lichess-Inspired` recalculated immediately to `79.1% / 91.9%`.
  - **Console Errors:** 0 console errors observed across all steps.

---

## 13. Phase 6: Intelligent Coach, Tactical Intelligence, Critical Moments, Skill Profile & Training (`8c1844f`)

### Implemented Services & Integrations
- **Synchronized Accuracy & Recalculation (`src/chess/accuracy.ts`, `src/analysis/reviewPipeline.ts`):** Added `calculateBalancedAggregateMetrics` (floored harmonic mean at `10%` blended `0.6 / 0.4` with volatility-weighted mean), synchronized `recalculateGameAccuracy()` across `phaseMetrics`, `whitePerformanceDetails`, `blackPerformanceDetails`, `whiteBestMoveRate`, and `blackBestMoveRate`, and aligned `calculatePhaseMetrics(moves, mode)` with the active `AccuracyMode`.
- **Tactical Intelligence & Threat Analysis (`src/services/tacticalDetectionService.ts`, `src/services/threatAnalysisService.ts`):** Implemented SEE (`estimateSeeCp`), fork/double attack, absolute/relative pin, skewer, discovered attack/check, hanging piece, back-rank/forced mate, and pawn promotion detection, plus immediate opponent threat scanning. See [TACTICAL_DETECTION.md](file:///d:/HARI%20KHATRI/Chess%20Review/TACTICAL_DETECTION.md).
- **Critical Moments & Intelligent Coach (`src/services/criticalMomentsService.ts`, `src/services/coachService.ts`, `src/pages/ReviewPage.tsx`):** Added clickable Critical Moments & Game Story, 4-level grounded coaching (`Beginner`, `Intermediate`, `Advanced`, `Expert`), **Show Threats** toggle, and contextual prompt buttons (`Why this rating?`, `Why best?`, `Opponent threat?`, `What missed?`). See [CHESS_COACH_METHODOLOGY.md](file:///d:/HARI%20KHATRI/Chess%20Review/CHESS_COACH_METHODOLOGY.md).
- **Personal Puzzles, Spaced Repetition & Backup (`src/services/puzzleGenerationService.ts`, `src/pages/DrillsPage.tsx`, `src/storage/indexedDb.ts`):** Added FEN deduplication, `topLines` alternative-move validation (within `25 cp`), SM-2 spaced-repetition tracking (`chess_review_puzzle_srs_v1`), and v3 JSON backup/restore integration. See [TRAINING_SYSTEM.md](file:///d:/HARI%20KHATRI/Chess%20Review/TRAINING_SYSTEM.md).
- **Skill Profile & Training Plan (`src/services/skillAssessmentService.ts`, `src/pages/PlayerPage.tsx`):** Added evidence-based skill metrics (with `Insufficient data` gating), time-control filtering, recurring mistake pattern detection with real game links, and 5/10/15/30/60-minute personalized training plans. See [PLAYER_SKILL_ASSESSMENT.md](file:///d:/HARI%20KHATRI/Chess%20Review/PLAYER_SKILL_ASSESSMENT.md).

### Verification Results (Phase 6)
- **Vitest Suite (`npm test`):** **17 files / 124 tests PASS** (added `tests/phase6CoachAndTactics.test.ts` with 7 tests; 0 failures).
- **Production Build (`npm run build`):** **PASS** (0 TypeScript errors).
- **GitHub Actions CI/CD (`8c1844f`):** **PASS** (`48236599140`) — deployed to `https://hariacharyakhatri.github.io/Chess-Review/`.
- **Live Website Verification (`https://hariacharyakhatri.github.io/Chess-Review/`):**
  - **Review Studio (`chesscom_189028275404`):** Intelligent Coach level switching (`Beginner` / `Intermediate` / `Advanced`), **Show Threats** (`Opponent threatens Bxg5 winning material (+9.0 pawns).` on `10. d4`), prompt buttons, and clickable **Critical Moments** (`10. d4 — Discovered Attack` jumping to `19 / 66`) all verified.
  - **Stats (`#/player` -> Skills & Training):** Rendered 30 analysed games / 1,331 moves (Opening `92.3%`, Mistake Avoidance `72.1%`, Advantage Conversion `83.2%`, Defensive Resilience `84.1%`, Endgame `82.9%`), recurring mistake patterns, and 15→30 min training plan updates.
  - **Drills (`#/drills`):** Loaded 676 deduplicated personal puzzles cleanly.
  - **Console Errors:** 0 console errors observed across all pages.

---

## 14. Phase 6.1: Interactive Puzzle Trainer & Exact Source Position Navigation (`32d7fa0`)

### Root Causes & Fixes
1. **Unresponsive / Non-Restoring Puzzle Board (`src/pages/DrillsPage.tsx`, `src/components/ChessBoard/ChessBoard.tsx`):**
   - Replaced the parallel `DrillItem` state with `PuzzleGenerationService.generateFromGames()` and `validateMoveAttempt()` (supporting `verifiedSolutionUci` and `acceptableAlternativesUci`).
   - Added `data-square`, `wrongMove`, `correctMove`, and `touch-manipulation` to `ChessBoard.tsx`.
   - Implemented animated wrong-move feedback: legal incorrect moves temporarily display the played position with red square highlights, play mistake sound, record the attempt, and restore `currentPuzzle.fen` after `550ms` (`120ms` under `prefers-reduced-motion`) while locking overlapping animations and cancelling timers on puzzle switch/unmount.
2. **Exact Source Position Navigation (`src/utils/routes.ts`, `src/pages/ReviewPage.tsx`, `src/pages/DrillsPage.tsx`):**
   - Extended `buildReviewRoute()` with `ply`, `source: 'drill'`, and `puzzleId`, plus `buildDrillsRoute({ puzzleId })`.
   - Added **Open Puzzle Position** (`ply: puzzle.ply - 1`, position before the mistake) and **Show Original Mistake** (`ply: puzzle.ply`, position after the mistake).
   - Updated `ReviewPage.loadGamesAndSettings()` to resolve and clamp `ply` from query params, orient the board to the puzzle side to move, and render **Return to Puzzle** in the header when `source === 'drill'`.

### Verification Results (Phase 6.1)
- **Vitest Suite (`npm test`):** **18 files / 126 tests PASS** (added `tests/phase6_1PuzzleTrainer.test.ts`; 0 failures).
- **Production Build (`npm run build`):** **PASS** (0 TypeScript errors).
- **GitHub Actions CI/CD (`32d7fa0`):** **PASS** (`48239136563`) — deployed to `https://hariacharyakhatri.github.io/Chess-Review/`.
- **Live Website Verification (`https://hariacharyakhatri.github.io/Chess-Review/#/drills`):**
  - **Piece Selection & Wrong-Move Snap-Back:** Clicking `[data-square="a3"]` highlighted legal destination `a4`; playing `a4` displayed `"Incorrect move (a4). Restoring position — try again!"`, restored `a3` after ~900ms, and remained interactive.
  - **Solving & Persistence:** Played `[data-square="f3"]` → `[data-square="f4"]`, verified `"Correct!"`, `"Solved (1x)"`, and `1 mastered`; reloaded page and confirmed `1 mastered`, `"Solved (1x)"`, and `Attempts: 2` persisted.
  - **Source Position & Return to Puzzle:** On Puzzle 2 (`Hello vs noone`), **Open Puzzle Position** opened `#/review?gameId=lichess_if9pd74b&ply=46&source=drill&puzzleId=puz_lichess_if9pd74b_47` at ply `46/60` (`23... Nc7??`), forward/backward navigation worked (`47/60` ↔ `46/60`), and **Return to Puzzle** restored `#/drills?puzzleId=puz_lichess_if9pd74b_47` on Puzzle 2.
  - **Console Errors:** 0 console errors observed across all steps.

---

## 15. Phase 7: Opening Academy, Explorer, Repertoire, Trainer, Prep & Phase 6.1 Completion (`cc3be47`, `6f87adb`, `d88ec45`)

### Implemented Improvements
1. **Phase 6.1 Puzzle Trainer Completion & Hotfixes (`src/components/ChessBoard/ChessBoard.tsx`, `src/services/puzzleGenerationService.ts`, `src/pages/DrillsPage.tsx`, `src/index.css`):**
   - Added GPU-accelerated piece-glide animation overlay (`200ms cubic-bezier`, respecting `prefers-reduced-motion`), capture restoration, castling/promotion glide safety, and native mobile touch drag (`onTouchStart` / `onTouchEnd` via `elementFromPoint`).
   - Added multi-move verified tactical sequences (`solutionLineUci` / `solutionLineSan`) with automatic verified opponent responses, optional on-demand Stockfish alternative verification (`"Checking move..."`), Tactical Theme filtering (`themeFilter`), and full filter/index context persistence across `sessionStorage`.
   - Fixed a React hook-order bug (`Minified React error #310`) in `DrillsPage.tsx` (`6f87adb`) caused by calling `availableThemes = useMemo(...)` after an early `allPuzzles.length === 0` return, and added an async-load mount regression test in `tests/components.test.tsx`.
   - Fixed mobile `390x844` horizontal overflow on `DrillsPage.tsx` and added `overflow-x: clip` on `html, body` in `src/index.css` (`d88ec45`).
2. **Transposition-Aware Opening Database (`src/chess/openings.ts`, `OPENING_DATABASE_AND_SOURCES.md`):**
   - Verified `src/chess/openingsData.json` covers **3,865** ECO entries, **500** unique ECO codes (`A00`–`E99`), and **3,177** unique variation names.
   - Built a lazy normalized-FEN transposition index (`normalizeOpeningFenKey`, `lookupOpeningByFen`, `getTranspositionContinuations`) and prioritized exact FEN transposition matches over shorter SAN prefix fallbacks in `lookupOpening()`.
3. **Genuine Opening Statistics (`src/services/openingStatisticsService.ts`):**
   - **Masters Database:** Live HTTPS integration with `https://explorer.lichess.ovh/masters` (anonymous CORS-enabled `200 OK`), query caching, AbortSignal cancellation, HTTP 429 handling, and largest-remainder rounding so `White% + Draw% + Black% = 100%`.
   - **Lichess Online Database (`https://explorer.lichess.ovh/lichess`):** Verified anonymous requests return HTTP `401 Authorization Required`; displays an explicit unavailable/auth-required message unless a user-provided token is entered, never fabricating statistics or embedding tokens.
   - **My Games (`IndexedDB`):** Aggregates local imported games with transposition FEN matching and speed/player filters, visually separated from Stockfish WDL and Maia-3 forecasts.
4. **Opening Academy (`src/pages/OpeningsPage.tsx`, `src/services/repertoireService.ts`, `src/services/openingAcademyContent.ts`, `src/services/openingPerformanceService.ts`, `src/services/opponentPreparationService.ts`):**
   - Unified seven workflows on one persistent interactive chessboard: **Explorer** (Stockfish 19 + WDL, Maia-3, FEN/PGN import & export, manual arrows), **Learn** (10 structured lessons across 5 categories with Beginner/Intermediate/Advanced study levels), **Repertoire** (multi-repertoire White/Black tree builder persisted in `localStorage` and integrated into `IndexedDB` v3 JSON backup/restore with PGN round-trip), **Trainer** (interactive SM-2 spaced repetition where reveals never inflate mastery), **My Openings** (strictly player-color-attributed accuracy with direct source-ply links), **Traps** (6 verified traps & safe refutations), and **Opponent Prep** (verified Chess.com/Lichess scoping & sample-size gating).
   - Documentation added: [OPENING_ACADEMY.md](file:///d:/HARI%20KHATRI/Chess%20Review/OPENING_ACADEMY.md), [OPENING_DATABASE_AND_SOURCES.md](file:///d:/HARI%20KHATRI/Chess%20Review/OPENING_DATABASE_AND_SOURCES.md), [OPENING_REPERTOIRE.md](file:///d:/HARI%20KHATRI/Chess%20Review/OPENING_REPERTOIRE.md), [OPENING_TRAINER.md](file:///d:/HARI%20KHATRI/Chess%20Review/OPENING_TRAINER.md), [OPPONENT_PREPARATION.md](file:///d:/HARI%20KHATRI/Chess%20Review/OPPONENT_PREPARATION.md), and updated [TRAINING_SYSTEM.md](file:///d:/HARI%20KHATRI/Chess%20Review/TRAINING_SYSTEM.md).

### Verification Results (Phase 7 + Hotfixes)
- **TypeScript (`npx tsc --noEmit`) & Production Build (`npm run build`):** **PASS** (0 errors; synced Stockfish 19 NNUE, Maia-3 5M ONNX, and ONNX Runtime Web assets).
- **Vitest Suite (`npm test`):** **19 test files / 134 tests PASS** (added `tests/phase7OpeningAcademy.test.ts` with 7 tests and `DrillsPage` async mount test in `tests/components.test.tsx`; 0 skipped or failed).
- **GitHub Actions CI/CD & Pages Deployment:**
  - `cc3be47`: **PASS** (run `49588473194`) — Phase 7 & Phase 6.1 Polish
  - `6f87adb`: **PASS** (run `49594806300`) — `DrillsPage` React #310 hotfix + regression test
  - `d88ec45`: **PASS** (run `49597773403`) — Mobile `390px` responsive overflow fix
- **Live Website Verification (`https://hariacharyakhatri.github.io/Chess-Review/`):**
  - **Import & Analysis:** Retrieved 10 Chess.com games for `hariacharyakhatri` (`10` newly imported, library `59 → 69`); ran Quick Review on `HariAcharyaKhatri vs Heerlerheide` (`White 64.8%`, `Black 70.1%`, `Drills (8)`).
  - **Opening Academy (`#/openings`):**
    - Verified Explorer `1. e4 e5 2. Nf3 Nc6` (`C44`), live Masters DB (`264,440` games, `W 28% / D 52% / B 20% = 100%`), explicit HTTP `401` gating on Lichess Online DB, My Games (`11` local games), FEN transposition `1. d4 e6 2. e4 d5` → `C00 French Defense`, and Stockfish 19 / Maia-3 toggles.
    - Created repertoire `White 1.e4 QA`, added `1. e4 e5 2. Nf3 Nc6 3. Bc4` and `(3. Bb5 {Spanish alternative})`, reloaded page and confirmed persistence & PGN export, practiced in Trainer (wrong move `1. a3` showed repertoire recommendation and restored position; `1. e4` auto-played `e5` and updated `Due Today: 3 → 2`, `Mastered: 0 → 1`).
    - Verified Learn (Ruy Lopez across Beginner/Intermediate/Advanced), Traps (`Play Safe Refutation`), My Openings (`Open Source Position` jumping to `#/review?gameId=chesscom_188687298420&ply=9&source=skill`), Opponent Prep (`hariacharyakhatri`, 25 games), and `390x844` mobile layout (`384.8px <= 390px`, tap move working).
  - **Puzzle Trainer (`#/drills` post-`6f87adb` & `d88ec45`):**
    - Mounted cleanly (`990 deduplicated puzzles`, 0 console errors), wrong legal move `b3` restored position cleanly, multi-move solving (`Nd5` → `Nxd5` → `Rxd5`) and castling puzzle (`e1 → c1`) worked end-to-end, `Open Puzzle Position` jumped to exact non-zero ply (`ply=31`), and `Return to Puzzle` restored `#/drills` with active puzzle ID, index, and filters intact.
    - Re-verified at `390x844` post-`d88ec45`: `html` / `body` / `header` / `main` measured `384.8px <= 390px`, filters wrapped cleanly across 3 rows (max right edge `354.65px`), board scaled to `360.8px × 360.8px`, tap-move solve worked, and 0 console errors occurred.

### Known Remaining Limitations
- `explorer.lichess.ovh/lichess` requires OAuth authentication anonymously (HTTP 401), so Online DB crowd statistics remain intentionally gated unless a user supplies their own session token in the UI.
- Mobile touch interactions and layout metrics were verified via Chromium responsive/touch emulation at `390x844`, not on physical iOS/Android hardware.
- Repository scripts use strict TypeScript (`tsc --noEmit` and `tsc && vite build`); no standalone `eslint` npm script is configured.

---

## 16. Phase 9 Verification Summary (Player Intelligence, Permanent Career Database, Radar Analytics & Live Chess Center)

### Implemented Scope
1. **Permanent Career Intelligence Database & Schema v3 (`src/types/playerIntelligence.ts`, `src/storage/indexedDb.ts`, `src/services/playerSummaryService.ts`):**
   - Upgraded IndexedDB to `DB_VERSION = 3` (clean non-destructive migration from v1/v2) with persistent stores: `playerIdentities`, `ratingSnapshots`, `gameSummaries`, `profileSnapshots`, `syncCheckpoints`, and `liveBroadcasts`.
   - Added three retention policies (`full`, `summary_only`, `temporary`), `deleteRawGamePreserveSummary()` / bulk raw PGN freeing (`Free Raw PGN (Keep Summary)`), full deletion cascading `deleteGame()`, automatic v4 JSON export/import preserving summaries and settings (`retentionMode`, `fairPlayUsername`), and `[%clk ...]` PGN timestamp extraction + increment-aware `thinkTimeSeconds`.
   - Extended `GameReportPage` (`#/report`) with White vs Black Single-Game Intelligence Metrics, 12-classification reconciliation matrix (`Brilliant..Forced + Unevaluated = analyzedPlies`), and `Single-Game Skill Profile Radar`.
2. **Permanent Player Identities, Platform-Separated Ratings, Career Analytics & Incremental Sync (`src/services/playerIdentityService.ts`, `src/services/playerCareerService.ts`, `src/services/incrementalSyncService.ts`, `src/pages/PlayerPage.tsx`):**
   - Maintained strictly platform-separated identities (`chesscom:id_...`, `lichess:id_...`, `fide:...`, `local:...`), alias tracking (`usernameHistory`), manual account linking (`linkAccounts` / `unlinkAccounts`), and separated official Chess.com / Lichess / FIDE ratings with timestamped `PlayerRatingSnapshot` persistence.
   - Computed deduplicated career metrics (`analysedGames`, weighted ACPL, 12-category distributions, streaks, openings, opponent bands, clock trouble stats, explicit `analysisCoveragePct`) and immutable `ProfileSnapshot` checkpoints (`Save Profile Snapshot`, RFC-4180 CSV export).
   - Added incremental sync (`Latest 10/50/100/500`, `Since Last Sync`, `Full History`) queueing unanalysed games into pausable/resumable `analysisQueue`.
3. **10-Dimension Radar Metrics & Comparisons (`src/services/radarMetricsService.ts`, `src/components/RadarChart/RadarChart.tsx`, `src/pages/ComparePage.tsx`):**
   - Implemented transparent 10-dimension scoring (`Opening Knowledge`, `Tactical Ability`, `Attacking Ability`, `Defensive Ability`, `Positional Decisions`, `Endgame Technique`, `Advantage Conversion`, `Consistency`, `Calculation Quality`, `Time Management`) returning explicit `null` (`Unavailable`, never `0%`) below sample/clock thresholds, rendered with interactive dimension toggles and an accessible numerical evidence table.
   - Extended `#/compare` with `Oldest vs Recent Cohorts` (including summary-only records & methodology compatibility warnings), `Date Range & Snapshots`, and `Player vs Player` overlays.
4. **Live Chess Center (`src/services/liveProvidersService.ts`, `src/services/liveSpectatorService.ts`, `src/pages/LiveChessPage.tsx`, `/live`):**
   - Integrated CORS-verified Lichess Top Broadcasts (`/api/broadcast/top`, `/api/broadcast/-/-/{roundId}`, `/api/broadcast/round/{roundId}.pgn`), Multi-Board Tournament Dashboard, Lichess TV Channels (`/api/tv/channels`), live NDJSON game streams (`/game/export/{id}` + `/api/stream/game/{id}`), external PGN polling, Syzygy 7-man tablebase (`tablebase.lichess.ovh/standard`), separated Live vs Viewed ply state (`Follow Live` / `Pause` / `Jump to Live (+N new moves)`), move-history reconciliation & downstream eval invalidation on takebacks, Fair Play participant lock (`fairPlayUsername`), and idempotent game finalization blocking `*` ongoing games.
5. **100-Game Empirical Accuracy Benchmark (`scripts/benchmark-phase9-100games.mjs`, `benchmarks/phase9-calibration-corpus.json`, `benchmarks/phase9-calibration-100games.json`):**
   - Native Stockfish 19 (`Depth 10, Threads=1, Hash=64`) across `100` public rated games (`200` White/Black player-game samples, `42s` elapsed): rating-vs-accuracy Pearson correlations `Balanced r = 0.262`, `Standard r = 0.255`, `Lichess-Inspired r = 0.191`; repeated identical replay match rate `88%` without `ucinewgame` (due to Hash table carry). Recorded in [ACCURACY_CALIBRATION_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/ACCURACY_CALIBRATION_REPORT.md) Section 4.
6. **Documentation Added:** [PLAYER_INTELLIGENCE.md](file:///d:/HARI%20KHATRI/Chess%20Review/PLAYER_INTELLIGENCE.md), [PLAYER_DATABASE_SCHEMA.md](file:///d:/HARI%20KHATRI/Chess%20Review/PLAYER_DATABASE_SCHEMA.md), [CAREER_ANALYTICS.md](file:///d:/HARI%20KHATRI/Chess%20Review/CAREER_ANALYTICS.md), [RADAR_METRICS.md](file:///d:/HARI%20KHATRI/Chess%20Review/RADAR_METRICS.md), [LIVE_CHESS_INTEGRATION.md](file:///d:/HARI%20KHATRI/Chess%20Review/LIVE_CHESS_INTEGRATION.md), [TOURNAMENT_BROADCASTS.md](file:///d:/HARI%20KHATRI/Chess%20Review/TOURNAMENT_BROADCASTS.md), [DATA_RETENTION_AND_SYNC.md](file:///d:/HARI%20KHATRI/Chess%20Review/DATA_RETENTION_AND_SYNC.md).

### Verification Results (Phase 9 + Hotfix `8a33d7c`)
- **TypeScript (`npx tsc --noEmit`) & Production Build (`npm run build`):** **PASS** (0 errors; `vite v6.4.5` built production bundle cleanly).
- **Vitest Suite (`npm test`):** **20 test files / 144 tests PASS** (`tests/phase9PlayerIntelligenceAndLive.test.tsx` covers clock parsing, platform separation, ratings, reanalysis non-double-counting, summary-only & cascade delete, incremental sync queuing, `RadarChart` `null` gating & table rendering, live move reconciliation/takeback/fair play/NDJSON/tablebase, round PGN parsing & idempotent finalization, v4 JSON export, `GameReportPage` async mount without hook `#310`, `PlayerIdentityService.discoverLocalProfiles` live counts, and `ComparePage` summary-only cohorts; 0 skipped or failed).
- **GitHub Actions CI/CD & Pages Deployment:**
  - `45765bf`: **PASS** (run `49726213336`) — Phase 9 core implementation, 100-game calibration, tests & docs.
  - `8a33d7c`: **PASS** (run `49729271813`) — Fix `GameReportPage` React `#310` hook order (`useMemo` before early return), `ComparePage` summary-only cohort scorecards, and live `PlayerIdentity` directory counts.
- **Live Website Acceptance Verification (`https://hariacharyakhatri.github.io/Chess-Review/`):**
  - **Player Profile Sync & Non-Double-Counting (`#/player`):** Synced Chess.com `hariacharyakhatri` (`Latest 10` -> `Fetched: 10 • New: 1 • Existing: 9 • Already Analysed: 1`, `41` imported / `780` lifetime / `4%` coverage) with separated Chess.com Bullet (`802`), Blitz (`808`), Rapid (`1325`), Daily (`1604`), Tactics (`1884`) & snapshots. Analysed and reanalysed `chesscom_189788735748` (`i_am_sacul vs HariAcharyaKhatri`) — `analysedGames` stayed at `32` (`1385 evaluated • 34 forced`, zero double-counting). Post-`8a33d7c`, directory card count (`32/32 analysed`) matched Career coverage identically.
  - **Summary Persistence Across Page Reload (`#/player`, `#/settings`, `#/compare`):** Freed raw PGN storage for `32` analysed games (`29` raw games remaining / `61` permanent summaries with `32 summary-only`), performed hard page reload, and confirmed `32` analysed career stats, classification totals, and all 10 Career Radar dimensions persisted intact. Post-`8a33d7c`, `#/compare` `Oldest vs Recent` correctly computed summary-only cohorts (`Oldest 16 Games` `85.6%` / `Recent 16 Games` `83.3%`) alongside `Date Range & Snapshots` (`Checkpoint 12/16/2026`) and `Player vs Player` (`Unavailable` where missing).
  - **Dedicated Game Report (`#/report` post-`8a33d7c`):** Mounted cleanly with **0** `console.error` / `pageerror`, rendering `Gukesh D (99.3%) vs Sindarov, Javokhir (97.6%)`, `Classification Reconciliation: W 10 + B 10 = 20 plies`, `Single-Game Intelligence Metrics`, and `Single-Game Skill Profile Radar` SVG + table.
  - **Live Chess Center (`#/live`):** Loaded `43` Lichess Broadcasts and multi-board `Australasian Masters 2026` (`Round 5 • 5 boards`); connected Lichess TV `chess960` (`xBtojOKf`, 37 plies + clocks); verified **Fair Play Guard** locking Stockfish lines/arrows while `PlayerAlpha` played in ongoing (`*`) simulated stream; verified `Pause Follow Live` -> `Jump to Live (+4 new moves)`, takeback divergence notice at ply 6, and idempotent `Finalize & Save Game` (`1-0`).
  - **Mobile Responsive Check (`390x844`):** `overflowPx = 0` (`htmlWidth = 385 <= 390`, `0px` horizontal scroll shift) across `#/player`, `#/report`, `#/compare`, and `#/live`.

### Known Remaining Limitations (Phase 9)
- External live Chess.com streaming games cannot be anonymously streamed in real time via Chess.com's public Published-Data REST API (which exposes completed archive games and user stats), so live real-time public streams target Lichess Broadcasts, Lichess TV/Game NDJSON streams, or user-supplied/simulated PGN feeds.
- Browser engine probe logs an aborted `HEAD` check (`net::ERR_ABORTED`) on probe cancellation / stream disconnect without affecting Stockfish 19 WASM execution or live stream accuracy.
- 100-game native Stockfish 19 correlation (`r = 0.262` at Depth 10) measures single-game depth-10 move-quality correlation with player rating and confirms rating separation across groups without claiming exact Chess.com CAPS2 equivalence or causal training impact.

---

## 17. Phase 9.1 Verification Summary (Responsive Nav, 12-Axis Radar Visibility, Unified Player Stats, Auto-Sync & Batch Match Dashboard)

### Implemented Scope
1. **Responsive Navigation (`src/components/Navbar.tsx`, `src/utils/routes.ts`):**
   - Removed `navLinks.slice(0, 7)` truncation that previously hid `Live`, `Stats`, `Compare`, and `Settings` at laptop/tablet breakpoints.
   - Kept **`Live`** and **`Stats`** permanently visible in `md` (`768px–1023px`) and `lg` (`1024px–1279px`) navigation bars alongside an accessible **`More ▾`** overflow menu highlighting active secondary routes, while preserving full 11-link horizontal navigation at `xl` (`1280px+`) and mobile bottom/drawer navigation at `<768px`.
   - Added typed `buildPlayerRoute()` and aligned `buildSessionRoute()` (`/analysis/session/:sessionId`) and `GameReportPage` param resolution (`useParams` + `searchParams`).
2. **12-Axis Configurable Radar Charts & Universal Visibility (`src/services/radarMetricsService.ts`, `src/components/RadarChart/RadarChart.tsx`, `src/pages/ReviewPage.tsx`, `src/pages/PlayerPage.tsx`, `src/pages/GameReportPage.tsx`):**
   - Expanded `RadarMetricsService` to **12 axes** (`opening`, `middlegame`, `endgame`, `tactical`, `attacking`, `defensive`, `positional`, `conversion`, `consistency`, `calculation`, `time_management`, `mistake_avoidance`) across single-game, batch-scoped (`batch_profile`), and career-profile (`career_profile`) scopes.
   - Added `6-Axis`, `8-Axis`, `10-Axis`, and `12-Axis` preset selectors, methodology/depth labels, single-game scope disclosures, and explicit insufficient-dimension banners (`< 3` valid axes) inside `RadarChart`.
   - Embedded `Skill Radar` quick actions in `ReviewPage` (top bar & post-analysis insight banner) + compact `Single-Game Ability Profile` in `ReviewPage` Report tab, `Overview & Ability Radar` right on `PlayerPage`, and `BatchReportDashboard` in `SessionAnalysisPage`.
3. **Unified Player Statistics & Real-Time App-Wide Synchronization (`src/storage/indexedDb.ts`, `src/services/playerCareerService.ts`, `src/pages/PlayerPage.tsx`, `src/pages/ComparePage.tsx`):**
   - Eliminated dual `PlayerAnalytics.generateStats()` / `CareerAggregate` divergence on `PlayerPage`, fixing `Mistakes: null / game`, `Win rate: 0%`, and `0 total games` on summary-only profiles (`hariacharyakhatri`: `50%` win rate, `16W • 13L • 3D (32 completed)`, `Mistakes: 3.19 / game`, `0` literal nulls).
   - Added `ongoingGames` tracking so `*` / uncompleted games are excluded from draws (`completed = wins + draws + losses`), plus URL parameter support (`?playerId=...&username=...&tab=...&sessionId=...`) and Profile Scope filtering (`Complete Career`, `Tournament / Event`, `Batch Analysis Session`, `Date Range`, `Time Control`).
   - Added typed pub/sub notifications (`storageService.subscribe` / `emitChange`) plus atomic White/Black `PlayerIdentity` upsert inside `saveAnalysisResult()` with debounced auto-refresh on `PlayerPage` and `ComparePage`.
4. **Duplicate Profile Suggestions & Safe Merge Preview (`src/services/playerIdentityService.ts`, `src/components/PlayerIntelligence/PlayerDirectoryPanel.tsx`):**
   - Added `suggestPossibleDuplicates()`, `previewMergeIdentities()`, and `mergeIdentitiesSafely()` to surface candidate alias pairs (`Gukesh, Dommaraju` ↔ `Gukesh D`) for explicit user merge preview or `Keep Separate` without ever auto-merging distinct players.
5. **Independent Batch Accuracy Columns & Complete Batch Intelligence Dashboard (`src/analysis/sessionManager.ts`, `src/components/BatchIntelligence/BatchReportDashboard.tsx`, `src/pages/SessionAnalysisPage.tsx`):**
   - Stopped blindly inferring `session.player` from `games[0].white` on mixed or multi-player batches (only inferring when one single player appears in 100% of games).
   - Fixed real-time snapshot updates in `SessionManager.recordGameCompletion()` / `notify()` so multi-game batches update `BatchReportDashboard` cleanly as each game finishes, and added `ProfileSnapshot` persistence on batch completion.
   - Added complete `BatchReportDashboard` featuring batch metadata cards, White vs Black independent accuracy/ACPL/Est. Perf/brilliant/mistake/blunder columns, `Equal Game-Weighted` vs `Decision-Weighted` aggregation selector, head-to-head Tournament Match scorecard + 12-axis Batch Radar, classification totals, and player Ability Profile deep links.

### Verification Results (Phase 9.1 — Commit `07c2487` + Batch Sync Fix `4079b0f`)
- **TypeScript (`npx tsc --noEmit`) & Production Build (`npm run build`):** **PASS** (0 errors; `vite v6.4.5` built cleanly).
- **Vitest Suite (`npm test`):** **21 test files / 150 tests PASS** (`tests/phase9_1IntelligenceFixes.test.tsx` adds 6 tests verifying Navbar `Live`/`Stats`/`More`, 12-axis Radar & preset/unavailable states, summary-only unified `PlayerPage` KPIs & auto-refresh subscription, `Gukesh D` ↔ `Gukesh, Dommaraju` duplicate detection/preview, 13-game WCC batch non-inference, and sequential 1→2 game `BatchReportDashboard` updates; 0 skipped or failed).
- **GitHub Actions CI/CD & Pages Deployment:**
  - `07c2487`: **PASS** (run `49734099763`) — Phase 9.1 core implementation.
  - `4079b0f`: **PASS** (run `49736015781`) — Immutable `SessionManager` snapshots & real-time `BatchReportDashboard` update fix.
- **Live Website Verification (`https://hariacharyakhatri.github.io/Chess-Review/?cb=4079b0f`):**
  - **7-Viewport Navigation & Overflow Check:** Verified `overflowPx = 0` and `0` console/page errors across `1024x768` (`scrollWidth 1018.4px`), `768x1024` (`762.4px`), `1280x720` (`1274.4px`), `1366x768` (`1360.8px`), `1440x900` (`1434.4px`), `1920x1080` (`1914.4px`), and `390x844` (`384.8px`). Confirmed `Live`, `Stats`, and `More` (`Home`, `Report`, `Drills`, `Openings`, `Compare`, `Settings`) accessible without resizing on `768x1024` and `1024x768`.
  - **2-Game WCC Batch Workflow (`#/analysis/session/session_1797403087318_oj72e`, post-`4079b0f`):** Verified `Batch Analysis Completed!` (`2/2`, `99.7%`), `Batch Analysis Intelligence Report` (`2/2 Completed`, `2026.12.15 — 2026.12.16`, `28 plies (28 evals)`, `W: 99.7% • B: 99.8%`, `Classical — 90+30`), all 3 participants (`Sindarov, Javokhir`, `Gukesh, Dommaraju`, `Gukesh D`), `Sindarov, Javokhir — Batch Ability Radar` (`12 axes • 3 evaluated`), and `Game-by-Game Independent White & Black Breakdown` (`2 / 2 Analysed`, both rows present).
  - **Auto-Updated Player Directory, Unified Stats, Scope Filter & Duplicate Merge Preview (`#/player`):** Navigated via SPA link without reloading and confirmed updated profiles (`Gukesh, Dommaraju 15/15`, `Gukesh D 2/2`, `Sindarov, Javokhir 17/17`, `hariacharyakhatri 32/32`). Verified `Merge Preview` modal (`17/17 analysed games`, preserving `Gukesh D` alias), `WCC Batch Test` event scope (`2` match games for `Sindarov, Javokhir`), and `hariacharyakhatri` Overview (`50%` win rate `16W • 13L • 3D`, `Mistakes: 3.19 / game`, 0 `null` values, all 12 Career Radar axes populated).
  - **Review Studio & Game Report (`#/review`, `#/report`):** Verified top and Insight `Skill Radar` buttons opening `Single-Game Ability Profile` (`White` / `Black` / `Both Overlay` toggles) and `#/report` rendering White/Black Ability Profile deep links and `6-Axis` / `8-Axis` / `10-Axis` / `12-Axis` layout switches cleanly.

---

## 18. Phase 9.2 — Professional Filled Radar Charts, Multi-Player Overlays & Zoomed Scales

### Root Cause & Architectural Improvements
1. **Unfilled Polygon Root Cause Fixed (`src/components/RadarChart/RadarChart.tsx`, `src/components/RadarChart/radarGeometry.ts`):**
   - Previously `allPresent = pts.length === metrics.length && pts.length >= 3` disabled polygon fills (`fill="none"`) whenever any single dimension (such as `Time Management` on clockless PGNs) returned `null` (`N/A`).
   - Extracted pure geometry and preference utilities into `src/components/RadarChart/radarGeometry.ts` (`resolveDisplayedAxes()`, `resolveRadarScaleBounds()`, `buildSeriesPolygonGeometry()`, `serializeRadarSvg()`, and `RADAR_SERIES_PALETTE` up to 5 series: Emerald `#10b981`, Blue `#3b82f6`, Violet `#8b5cf6`, Amber `#f59e0b`, Rose `#f43f5e`).
   - Default **`Evaluated Only`** mode excludes missing axes (`score === null`), intersects commonly evaluated axes across compared series, recalculates equal angular spacing, and draws closed translucent filled polygons (`fillOpacity: 0.24`, hover `0.34`, solid `2.3–3px` stroke) with an explicit exclusion banner (`"11 of 12 dimensions evaluated..."`). **`All Axes`** mode preserves every requested axis cleanly as `N/A` without plotting unavailable axes at `0`.
2. **Scale Modes, Controls, Exports & Multi-Player Integration (`RadarChart.tsx`, `BatchReportDashboard.tsx`, `ComparePage.tsx`, `GameReportPage.tsx`, `ReviewPage.tsx`):**
   - Added **Standard (`0–100`)** radial ticks (`0, 20, 40, 60, 80, 100`) and **Zoomed** presets (`Auto`, `50–100`, `70–100`, `80–100`, `90–100`) with explicit warning banner (`"Center = X%, NOT 0%"`).
   - Added responsive `viewBox="0 0 640 520"` geometry (`max-w-[580px]` desktop / `max-w-[500px]` compact / `max-w-[720px]` fullscreen), Light/Dark theme SVG stroke adaptation (`MutationObserver`), solid opaque fullscreen backdrop (`bg-slate-950`), mobile flex-wrap toolbar (`min-w-0 max-w-full`), interactive hover/tap `radar-axis-tooltip`, `Difference View` (`radar-difference-table`), `6/8/10/12-Axis` + custom toggles, `Reset View`, `Export PNG`, and `Export SVG`.
   - Propagated up to 5-series overlay support to `BatchReportDashboard.tsx` and `ComparePage.tsx` (`+ Add Series`), aligned comparison colors (`#10b981`, `#3b82f6`, `#8b5cf6`), and documented the 12-axis system in `RADAR_METRICS.md` and `PLAYER_INTELLIGENCE.md`.

### Verification Results (Phase 9.2)
- **TypeScript (`npx tsc --noEmit`), Production Build (`npm run build`), & Vitest (`npm test`):** **PASS** (0 errors; `vite v6.4.5` built cleanly; **22 test files / 158 tests PASS** including 8 comprehensive cases in `tests/phase9_2RadarCharts.test.tsx` verifying 11/12 closed fill, zero-substitution avoidance, common-axis intersection, zoomed ticks, 5-series overlay, `Difference View`, tooltips, source-score immutability, all-hidden state, and `serializeRadarSvg` SVG export; 0 failed or skipped).
- **Live Website Verification — 13-Game WCC 2026 Batch (`4c28975`, run `49740237076` `success`):**
  - Imported all 13 valid classical (`5400+30`, clockless) WCC 2026 games (`45 -> 58` games in session IndexedDB), transferred all 13 to `#/analysis`, and ran batch analysis to completion (`Batch Analysis Completed!`, session `session_1797404884044_7yikv`).
  - Confirmed filled `0–100` overlapping polygons (`#10b981` vs `#3b82f6`, `fillOpacity: 0.24`), Zoomed `80–100` and `90–100` ticks (`90, 92.5, 95, 97.5, 100`), `Opening Knowledge` tooltip (`98.6%` vs `98.8%`, `0.2 pp`, `103` vs `104` moves), `radar-difference-table`, and `Export PNG` (`208,526` bytes downloaded).
- **Live Website Verification — Fullscreen Backdrop, Player/Compare/Report & 5 Viewports (`3ef9988`, run `49742987955` build/deploy `success`):**
  - **Fullscreen Radar (`#/analysis/session/session_1796745549007_hkayf`):** Confirmed solid opaque backdrop with zero table text bleeding through and clean `Escape` exit (`0` console/page errors).
  - **Player Profile (`#/player`, `Gukesh, Dommaraju`):** Confirmed closed filled polygon (`6 of 12` evaluated dimensions, 6 unavailable excluded cleanly with zero substitution) and reconciled stats (`1 completed = 0W + 1D + 0L`).
  - **Multi-Player & Light Mode (`#/compare`):** Confirmed **3 overlapping filled polygons** (`#10b981`, `#3b82f6`, `#8b5cf6`, `fillOpacity: 0.24`) across shared evaluated axes, and verified crisp **Light Mode** SVG grid (`#cbd5e1`) and label (`#0f172a`) contrast.
  - **Review Studio & Game Report (`#/review`, `#/report`):** Verified compact Review Studio `Skill Radar` and single-game White vs Black filled radar (`8/12` dimensions evaluated, `#10b981` vs `#3b82f6`).
  - **5-Viewport Responsive Check (`#/player`):** Verified `x=0` and container width `<= viewport.width` (zero horizontal document overflow) across `1366x768`, `1920x1080`, `1280x720`, `768x1024`, and `390x844` mobile; fixed minor right-edge flex wrapping tightness on the `Controls` button bar at `390px` afterward (`min-w-0 max-w-full`).
- **Known Environment / Scope Notes:** Automated sandbox browser blocks `blob:` `image/svg+xml` file downloads by security policy (`DOWNLOAD_BLOCKED`), though `serializeRadarSvg()` + Blob URL export passes Vitest; `hariacharyakhatri` 32g career profile & WCC 13-game library were populated in separate isolated subagent sessions (`801ed2c4` vs `655c5917`).


---

## 19. Phase 9.3 — Complete UI/UX Overhaul, Dedicated Player Profiles, Bundled Piece SVGs & Semantic Themes

### Architecture & Implementation Summary
1. **Two-Level Player Directory vs Dedicated Profile Architecture (`src/components/PlayerIntelligence/PlayerDirectoryView.tsx`, `PlayerProfileView.tsx`, `PlayerGameHistory.tsx`, `PlayerManagementSection.tsx`, `src/pages/PlayerPage.tsx`, `src/utils/routes.ts`, `src/App.tsx`):**
   - Separated `#/player` (`Players` Level 1 Directory with search, sort/filter pills, `+ Add Player` modal, 48-row pagination, `sessionStorage` scroll/filter restoration, and **zero auto-selected player or background career/radar calculation**) from dedicated Level 2 profile routes (`#/player/:playerId`, `#/players/:playerId`, and legacy `?playerId=` / `?username=` deep-link compatibility).
   - Dedicated profiles replace the directory view completely, default strictly to **Complete Career & All Time Controls** (moving optional scope filters behind a collapsible `Scope Filter` drawer), enforce an explicit `Player Profile Not Found` guard for unknown IDs, organize profile tools across 9 wrapped tabs (`Overview`, `Games`, `Ratings`, `Abilities`, `Progress`, `Openings`, `Endgames`, `Training`, `Manage`), clearly distinguish `PUZZLES (TACTICS)` from game formats, and include direct Profile entry links from `LiveChessPage.tsx` and `ComparePage.tsx`.
2. **Semantic Theme Architecture (`src/utils/themeManager.ts`, `index.html`, `tailwind.config.js`, `src/index.css`):**
   - Implemented independent `Dark` (`#262522` charcoal), `Light` (`#F1F0EC` warm paper), and `System` OS theme tracking backed by semantic CSS custom properties (`--app-background`, `--nav-background`, `--surface`, `--surface-elevated`, `--surface-subtle`, `--ink`, `--ink-secondary`, `--ink-muted`, `--edge`, `--accent`) and a synchronous pre-paint inline `<script>` in `index.html`.
   - Resolved Light Mode contrast defects in `ReviewPage.tsx`, `EvaluationBar.tsx`, `WdlBar.tsx`, `AnalysisGraph.tsx`, `HomePage.tsx`, `BatchReportDashboard.tsx`, `MistakeTrainerModal.tsx`, `DrillsPage.tsx`, and `OpeningsPage.tsx`.
3. **Locally Bundled Open-Source SVG Chess Pieces & Board Themes (`public/pieces/`, `src/utils/appearancePreferences.ts`, `src/components/ChessBoard/ChessPieces.tsx`, `ChessBoard.tsx`):**
   - Bundled 48 verified open-source SVGs across 4 piece sets (`chessnut` Apache 2.0 default, `cburnett` GPLv2+, `merida` GPLv2+, `fantasy` MIT) under `public/pieces/` with zero runtime CDN dependency, inline `<svg>` `onError` resilience (`data-piece-fallback`), 5 board palettes (`green`, `brown`, `blue`, `slate`, `tournament`), unified `<ChessPiece>` captured-piece & promotion-modal rendering, configurable coordinates/highlights/animation speed (`Off`/`Fast`/`Normal`), and `appearancePreferences` backup/restore preservation (`src/storage/indexedDb.ts`).
4. **Navigation, Settings, Review & Accessibility Polish (`Navbar.tsx`, `MobileBottomNav.tsx`, `SettingsPage.tsx`, `ReviewPage.tsx`):**
   - Replaced crowded top links with a collapsible grouped desktop sidebar (`Analyse`, `Learn`, `Explore`, `Manage`, `localStorage` key `'chess_review_sidebar_collapsed'`) plus a compact mobile top bar and 5-item bottom bar keeping `Stats` and `Live` always reachable.
   - Reorganized `SettingsPage.tsx` into 6 categories with 12-piece live set previews, added a `Tools` drawer in `ReviewPage.tsx`, fixed keyboard shortcut interception on `<select>` / `contentEditable`, fixed `"Unavailable"` / `"Not analysed"` KPI card typography wrapping in `PlayerProfileView.tsx`, and added `DESIGN_SYSTEM.md`, `THEME_ARCHITECTURE.md`, `PLAYER_PROFILE_NAVIGATION.md`, `CHESSBOARD_ASSETS_AND_LICENSES.md`, `UI_UX_AUDIT.md`, `RESPONSIVE_ACCESSIBILITY_REPORT.md`, and `THIRD_PARTY_NOTICES.md` Sections 8–11.

### Verification Results (Phase 9.3 — Commits `8572945`, `65702a3`, and `910d76e`)
- **TypeScript (`npx tsc --noEmit`), Production Build (`npm run build`), & Vitest Suite (`npm test`):** **PASS** (0 TS errors; `vite v6.4.5` built cleanly; **23 test files / 163 tests PASS** including 5 new tests in `tests/phase9_3UiUxOverhaul.test.tsx`, 0 failed or skipped).
- **GitHub Actions CI/CD & Pages Deployment:**
  - `8572945`: **PASS** (run `49751149405`) — Core Phase 9.3 navigation, semantic themes, 48 bundled SVGs, Review/Settings overhaul, and Player Directory/Profile split.
  - `65702a3`: **PASS** (run `49755119793`) — Mobile `< 360px` header, Profile tab strip wrapping, and `PUZZLES (TACTICS)` clarity polish.
  - `910d76e`: **PASS** (run `49757146274`, `HTTP=200`) — Responsive KPI card typography fix (`sm:grid-cols-3 xl:grid-cols-6`), `UI_UX_AUDIT.md`, and `RESPONSIVE_ACCESSIBILITY_REPORT.md`.
- **Live Website Browser E2E Verification (`https://hariacharyakhatri.github.io/Chess-Review/`):**
  - **9-Viewport Responsive & Header Matrix (`046f6e90`, `509a5ddb`, `2bce8bc9`):** Verified `0px` horizontal document overflow across `1920x1080`, `1440x900`, `1366x768`, `1280x720`, `1024x768`, `768x1024`, `430x932`, `390x844` (`right=374.8px`), and `360x800` (`right=344.4px`), with all Profile KPIs (`Win Rate`, `Accuracy`, `Avg ACPL`, `Blunders / Game`, `Brilliant Moves`, `Est. Perf (Experimental)`) fitting cleanly inside card bounds (`16.80px` uniform right padding) at `1366x768`, `1024x768`, and `360x800`.
  - **End-to-End Interactive & Asset Checks (`f40f09d0`, `046f6e90`, `509a5ddb`, `2bce8bc9`):** Verified `48/48` SVGs loaded cleanly from host (`0` host failed requests, `0` console/page errors), Light & Dark themes across Review (`Critical Moments` readable contrast), Import, Analysis, Drills (wrong-move snapback), Openings, Live, Settings (Merida piece switching & persistence), Promotion modal, En Passant, Castling, and Level 1 Directory -> Level 2 Profile flows.
- **Remaining Technical Debt & Honest Boundaries:**
  - The 100-game cross-rating empirical accuracy calibration benchmark and empirical calibration of `Est. Perf (Experimental)` remain incomplete (the estimator stays explicitly labelled experimental in UI/docs).
  - Non-Chromium desktop browsers (Firefox/Safari) and physical screen-reader (NVDA/VoiceOver) auditory walkthroughs were not automated in the Chromium sandbox for Phase 9.3 specifically.

---

## 20. Phase 9.4 — Complete Application Audit, Analytical Calibration, Performance Optimization & Cross-Browser E2E Hardening

Phase 9.4 performed a comprehensive source-to-production QA audit starting from `f384d37` (`163` tests across `23` files).

### Summary of Resolved Engineering Work
1. **Shared Accuracy Core & 280-Game Calibration ([ACCURACY_CALIBRATION_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/ACCURACY_CALIBRATION_REPORT.md), [PERFORMANCE_ESTIMATION.md](file:///d:/HARI%20KHATRI/Chess%20Review/PERFORMANCE_ESTIMATION.md)):**
   - Unified browser and benchmark scoring in [src/chess/accuracyCore.mjs](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/accuracyCore.mjs), fixing the `0.5/0.5` -> `0.6/0.4` Balanced mismatch and removing all fabricated fallback Elo ratings (`1500`/`2500`/`2700`).
   - Executed Native Stockfish 19 NNUE (`nn-1a298aa575a0.nnue`) calibration over **280 genuine distinct games (`560` rated sides across Bullet, Blitz, Rapid, Classical; Lichess, Chess.com, FIDE OTB)** plus **21 full-ply mandatory regressions** (Game `189028275404`, `Byrne–Fischer 1956`, all 13 `Gukesh–Sindarov WCC 2026` games, and 6 personal `hariacharyakhatri` bullet games), achieving `0` failed evaluations and `Balanced r = 0.620` vs real Elo.
   - Calibrated `empirical_move_quality_v4` on `n = 336` training sides and validated on `n = 224` held-out samples (`No-Opp MAE 498.3 / RMSE 614.3 / bias -2.6`; `With-Opp MAE 341.3 / RMSE 418.5 / bias +18.4 / r = 0.900`).
2. **Classification, Perspective, PGN, Identity & Routing Bug Fixes ([BUG_REGISTER.md](file:///d:/HARI%20KHATRI/Chess%20Review/BUG_REGISTER.md)):**
   - Fixed Black-turn sign bugs in `ClassificationService` (`brilliant`, `missed_win`, `blunder` mate-threat commentary), added explicit `unevaluated` neutral badge styling, and blocked trivial sacrifices in crushing (`>= 92%`) positions.
   - Fixed `GameReportPage.tsx` silent fallback onto unrelated games, `PgnParser` UTF-8 BOM + adjacent `{eval} {note}` broadcast comments + `WhiteElo "?"`, `AnalysisPage` mixed-batch player inference, `HomePage` idempotency + sort + default limit `10`, `SkillAssessmentService` / `OpponentPreparationService` substring matching, `PositionService.getBoard()` / `generateAnnotatedPgn()` null guards, `SettingsPage` non-blocking feedback banners, and `LiveProvidersService` HTTPS/HTTP URL allowlist.
3. **Bundle Code-Splitting, IndexedDB Scale & Integrity Recovery ([PERFORMANCE_BENCHMARK_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/PERFORMANCE_BENCHMARK_REPORT.md), [DATABASE_INTEGRITY_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/DATABASE_INTEGRITY_REPORT.md)):**
   - Reduced entry bundle `index-*.js` from `866.92 kB` (`222.10 kB` gz) to **`164.05 kB` (`50.38 kB` gz)** (`-81.1%`), eliminated the duplicate `28.8 MB` ORT WASM copy from `dist/assets/`, benchmarked IndexedDB up to **10,000 `GameAnalysisSummary` records** in Chromium (`18 ms` Directory, `2,016 ms` Career+Radar Profile, `70.4 MB` heap), and implemented non-destructive `auditDatabaseIntegrity()` & `repairDatabaseIntegrity()`.
4. **WCAG 2.2 AA Contrast, Accessibility & Cross-Browser E2E ([CROSS_BROWSER_TEST_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/CROSS_BROWSER_TEST_REPORT.md), [SECURITY_AND_PRIVACY_AUDIT.md](file:///d:/HARI%20KHATRI/Chess%20Review/SECURITY_AND_PRIVACY_AUDIT.md)):**
   - Resolved all Dark and Light contrast findings (`0 / 12` routes failing AA contrast) and labeled all inputs (`0 / 12` unlabeled controls), with `0` horizontal overflow across `1920x1080`, `1366x768`, `1280x720`, `768x1024`, and `390x844`.
   - Added Playwright E2E regression suite (`playwright.config.ts`, `e2e/chess-review.spec.ts`) integrated into GitHub Actions CI ([.github/workflows/deploy.yml](file:///d:/HARI%20KHATRI/Chess%20Review/.github/workflows/deploy.yml)), passing across **Chromium (`4/4`)**, **Microsoft Edge (`4/4`)**, and **Google Chrome (`4/4`)**, alongside **24/24 Vitest files (`170/170` tests)** and `0` TypeScript errors.
   - Complete deliverables written in [FULL_APPLICATION_AUDIT.md](file:///d:/HARI%20KHATRI/Chess%20Review/FULL_APPLICATION_AUDIT.md) and [FUNCTIONALITY_TEST_MATRIX.md](file:///d:/HARI%20KHATRI/Chess%20Review/FUNCTIONALITY_TEST_MATRIX.md).

---

## 21. Phase 9.5 — Critical Bug Elimination, Data Integrity, Chess Rules Correctness & Production Regression Verification

Starting from baseline `6170983` (`24` Vitest files / `170` tests), Phase 9.5 systematically resolved all **20 defects (`CR-951` — `CR-970`)** reported across live browser QA:

### Architectural Consolidation & Fixes Applied
1. **FEN Validation, Initial Position & Offset Move Numbering ([src/chess/fenUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/fenUtils.ts), [pgnParser.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/pgnParser.ts), [ReviewPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ReviewPage.tsx)):**
   - Implemented `validateLegalFen()` catching adjacent kings, missing/extra kings, and opposing kings already left in check (which `chess.js` misses); rejected invalid FENs explicitly without falling back to startpos (`CR-967`).
   - Added `initialFen?: string` to `GameMetadata` and anchored ply-to-move numbering (`getMoveDisplayMeta()`) across `MoveList.tsx`, `AnalysisGraph.tsx`, `ReviewSummary.tsx`, `ReviewPage.tsx`, `GameReportPage.tsx`, `positionService.ts`, and 8 services so custom positions start cleanly at e.g. `42. e4 e5` or `27... Ke7` (`CR-968`).
   - Fixed `parseTimeControlDetails()` for legacy `seconds/moves` headers (`7200/40:1800+30` -> Classical) and `'?'` header sanitization (`CR-959`).
   - Upgraded `PositionService.generateAnnotatedPgn()` to retain all original headers/comments, emit `[SetUp "1"]` + `[FEN]` on custom starts, sync `[Result]`, and re-import cleanly (`CR-965`, `CR-966`).
2. **Atomic Backup Restore Safety & Ongoing PGN Identity Guard ([src/storage/indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts), [src/chess/gameCompatibility.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameCompatibility.ts), [SettingsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/SettingsPage.tsx), [ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx)):**
   - Replaced `window.confirm` with read-only `previewBackupData()`, `sanitizeBackupSettings()`, atomic multi-store IDB transaction + `localStorage` rollback, `Cancel` / `Escape` / `Close` zero-write guarantee, and `userDirtyRef` initial IDB hydration race protection (`CR-952`).
   - Added `validateOngoingGameUpdate()` & `IncompatibleGameUpdateError` in `updateOngoingGame()`, blocking unrelated PGNs inside `ReviewPage`'s Update modal while offering `"Import as Separate Game"` (`CR-964`).
   - Made `ImportPage` `Parse & Preview PGN` / `Load FEN Position` strictly non-mutating until explicit user confirmation or review launch (`CR-953`).
3. **Analytical Precision, Tactical Side Perspective & Outcome Integrity ([src/chess/wdlUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/wdlUtils.ts), [src/chess/gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts), [threatAnalysisService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/services/threatAnalysisService.ts), [tacticalDetectionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/services/tacticalDetectionService.ts)):**
   - Applied Hamilton largest-remainder WDL rounding (`allocateWdlPercentages()`) summing strictly to `100%` / `100.0%` (`CR-954`).
   - Fixed side-to-move immediate mate priority (`hasSideToMoveImmediateMate`) and back-rank mate check geometry (`CR-957`).
   - Added explicit Win/Loss/Ongoing outcomes (`getPlayerOutcome()`), finished-game match denominators (`computeMatchScore()`), `~5s` duration formatting (`CR-958`, `CR-960`, `CR-963`), and `>= 10`-move threshold gating (`CR-970`).
4. **Training Continuity, Opening Search Normalization & Compare Scoping ([DrillsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/DrillsPage.tsx), [OpeningsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/OpeningsPage.tsx), [ComparePage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ComparePage.tsx), [routes.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/utils/routes.ts)):**
   - Added `pinnedSolvedId` in `DrillsPage` (`CR-951`), `trainerSessionCompleted` screen + `?tab=` routing in `OpeningsPage` (`CR-969`), `normalizeOpeningSearchMoves()` in `openings.ts` (`CR-961`), and `ComparePage` scoped counts + null unanalysed deltas + batch repeat-key route params preserving comma names (`CR-955`, `CR-956`, `CR-962`).

### Local Verification Results (Phase 9.5)
- **TypeScript (`npx tsc --noEmit`) & Production Build (`npm run build`):** **PASS** (0 errors; `vite v6.4.5`, 2,297 modules transformed).
- **Vitest Suite (`npm test`):** **33 passed test files / 196 passed tests** (0 failed, 0 skipped), adding **9 new regression suites** (`phase9_5DataIntegrity`, `phase9_5CustomFen`, `phase9_5PgnRoundTrip`, `phase9_5WdlPresentation`, `phase9_5TacticalPerspective`, `phase9_5GameOutcomes`, `phase9_5TrainingState`, `phase9_5ComparisonIntegrity`, `phase9_5OpeningSearch`).
- **Playwright Cross-Browser E2E (`npx playwright test`):** **18 / 18 PASS** in isolated fresh contexts across **Chromium (`6/6`)**, **Microsoft Edge (`6/6`)**, and **Google Chrome (`6/6`)** spanning `1920x1080`, `1366x768`, and `390x844` viewports in **Dark Charcoal** and **Light Day** themes (`0` console/page errors).
- **Documentation Suite:** Added [PHASE_9_5_BUG_REGISTER.md](file:///d:/HARI%20KHATRI/Chess%20Review/PHASE_9_5_BUG_REGISTER.md), [PHASE_9_5_REGRESSION_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/PHASE_9_5_REGRESSION_REPORT.md), [PGN_FEN_ROUND_TRIP_SPEC.md](file:///d:/HARI%20KHATRI/Chess%20Review/PGN_FEN_ROUND_TRIP_SPEC.md), [BACKUP_RESTORE_SAFETY.md](file:///d:/HARI%20KHATRI/Chess%20Review/BACKUP_RESTORE_SAFETY.md), and [GAME_IDENTITY_AND_UPDATE_RULES.md](file:///d:/HARI%20KHATRI/Chess%20Review/GAME_IDENTITY_AND_UPDATE_RULES.md).
