# Chess Review — Final QA & Independent Stage-2 Audit Report

**Project:** Chess Review  
**Repository:** https://github.com/HariAcharyaKhatri/Chess-Review  
**Live Deployment:** https://hariacharyakhatri.github.io/Chess-Review/  
**Verified Commits:**  
- `a8b3212` — Stage-1 fixes (`CR-01` – `CR-09`) — Actions Run: https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48087424792 (`success`)  
- `50ef4bb` — Desktop `1280x800` ReviewPage header/board overlap fix — Actions Run: https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48092293306 (`success`)  
- `8c72d97` — Stage-2 accuracy null/unavailable states & regression tests — Actions Run: https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48097780736 (`success`)  
- `7816cb6` — Tablet `768px` navbar overflow fix — Actions Run: https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48101800242 (`success`)  

---

## 1. Stage-1 Issue Resolution Matrix (`CR-01` – `CR-09` + `UI-01`)

| ID | Issue Summary | Fix Implemented | Regression Test(s) | Live Browser Verification | Final Status |
|---|---|---|---|---|---|
| **CR-01** | Sample game mismatch & silent fallback on missing `?gameId=` | `handleLoadSample()` persists via `storageService.saveGamesIdempotent`; `ReviewPage.tsx` renders `"Requested Game Not Found"` | `tests/pgnParser.test.ts` | `#/import` -> `Load Sample Game` -> `Open Board` loads `Gukesh, Dommaraju vs Sindarov, Javokhir`; `#/review?gameId=invalid-missing-id` shows `"Requested Game Not Found"` | **Fixed and Verified** |
| **CR-02** | First-run Stockfish timeout / `uciok`-without-`readyok` hang | `EngineClient.init(15000)` checks both `uciok` & `readyok`; `applySettings()` awaits `init()` + `waitUntilReady(3000)`; `evaluatePosition()` adds 1-retry worker reset | `tests/engineClient.test.ts` | Cold DB (`0` games) -> 82-ply `Deep (d15)` Byrne–Fischer & 67-ply `Balanced (d12)` Gukesh–Sindarov completed without page reload | **Fixed and Verified** |
| **CR-03** | Unanalyzed Stats & Compare displayed `100%` / `0%` | `PlayerAnalytics` & `AccuracyService` return `null` when `analyzedGames === 0`; `PlayerPage` & `ComparePage` render `"Not analyzed"` / `"N/A"` | `tests/accuracy.test.ts`, `tests/queueAndAnalytics.test.ts` | Before analysis, `#/player` and `#/compare` display `"Not analyzed"` and `"N/A"` | **Fixed and Verified** |
| **CR-04** | Phase double-counting, hardcoded `100%`, drill clarity | Strict 1-phase assignment in `calculatePhaseMetrics`; `{activeMove.accuracy}%` in `ReviewSummary`; `opening.plies > 0` guard in `AccuracyCard`; early-ply note in `DrillsPage` | `tests/accuracy.test.ts` | Verified per-move accuracy and non-overlapping phase breakdown on `#/review` & `#/report` | **Fixed and Verified** |
| **CR-05** | Chess.com / Lichess import limit defaulted to 30 | Default `gameLimit` set to `10` (`"Last 10 Games"`) in `ImportPage.tsx` | — | Verified both Chess.com and Lichess tabs default to `"10"` | **Fixed and Verified** |
| **CR-06** | Headerless multi-PGN splitting & duplicate imports | Blank-line + result splitting in `PgnParser.splitMultiPgn`; deterministic 32-bit FNV-1a IDs; `saveGamesIdempotent()` | `tests/pgnParser.test.ts` | Re-importing `1. d4 d5 *` reported `Detected: 1, Imported: 0, Skipped: 1` (0 duplicates) | **Fixed and Verified** |
| **CR-07** | Partial-invalid multi-PGN lacked error reasons | `PgnParser.parseMultiPgnDetailed()` + Import Summary UI (`Detected / Imported / Skipped / Invalid` + reason) | `tests/pgnParser.test.ts` | `1. d4 d5 *\n\n1. e5 *` reported `Detected: 2, Imported: 1, Invalid: 1` with `Game #2` legality reason | **Fixed and Verified** |
| **CR-08** | Batch Analysis auto-selected 10 games | Initial `selectedIds` set to `new Set()`; `Select All`, `Select Unanalysed`, `Clear Selection`, full preset support, Step 3 preview | — | Verified `#/analysis` starts at `0 currently selected`; 2-game Depth 10 batch ran and completed `2 / 2` | **Fixed and Verified** |
| **CR-09** | Settings JSON restore ignored `settings` | `storageService.importData(json, mode)` restores `settings` with Replace vs Merge prompt | — | Verified export + restore of `backup_test.json` (`depth: 15`, `boardTheme: "blue"`, `movetimeMs: 2000`, `soundEnabled: false`) persisted across reload | **Fixed and Verified** |
| **UI-01** | Desktop `1280x800` ReviewPage header/player-bar overlap | Removed `lg:overflow-hidden` clip, switched to `justify-start` & `calc(100vh-360px)` board cap | — | `headerRect.bottom (130.90) <= topPlayerRect.top (140.90)` (10px clearance, 0 horizontal overflow) | **Fixed and Verified** |

---

## 2. Stage-2 Independent Audit & Improvements

1. **Invalid / Non-Finite Evaluations (`src/chess/accuracy.ts`, `src/analysis/reviewPipeline.ts`):**
   - Replaced the old `100` fallback on non-finite `winProbBefore`/`winProbAfter` with explicit `null` (`unavailable`/`unevaluated` state), added `AccuracyService.isValidScore()`, and marked unevaluated moves with `accuracy: null, isEvaluated: false`.
2. **Consistent Missing-Data Handling Across Types, Analytics & UI:**
   - Updated `MoveAnalysis`, `PhaseAccuracy`, `GameAnalysisResult`, `PlayerStats`, and `ComparisonSample` in `src/types/chess.ts` to type unavailable accuracy/ACPL/performance values as `number | null`.
   - `AccuracyService.calculateAggregateMetrics` and `AccuracyService.calculatePerformanceRating` return `null` on empty/unevaluated samples rather than `0%` or `100%`.
   - Fixed `PlayerAnalytics.generateStats` (`src/services/playerAnalytics.ts`) so opening and time-control averages divide by `analyzedGames` (not total `games`) and return `null` when `analyzedGames === 0`.
   - Updated `AccuracyCard.tsx`, `ReviewSummary.tsx`, `GameTable.tsx`, `ReviewPage.tsx`, `GameReportPage.tsx`, `SessionAnalysisPage.tsx`, `PlayerPage.tsx`, `ComparePage.tsx`, and `improvementService.ts` via `AccuracyService.formatAccuracy(...)` (`N/A` / `—` / `Unevaluated`).
3. **Tablet `768x1024` Navbar Overflow Fix (`src/components/Navbar.tsx`):**
   - Fixed `hidden md:flex xl:hidden` -> `hidden lg:flex xl:hidden` so the 7-link medium nav no longer collides with the hamburger toggle at `768px`.
   - Verified at `768x1024` on `#/` and `#/review`: hamburger button `right = 738.4 <= 768`, drawer opens cleanly with all 10 routes inside `746.4 <= 768`, and `0` console errors.
4. **Separate White & Black Accuracy Display Confirmed:**
   - Confirmed across `#/review`, `#/report`, `AccuracyCard`, `GameTable`, and `SessionAnalysisPage` that White and Black accuracies are always displayed separately (never replaced by a combined average as primary game accuracy).

---

## 3. Numerical Accuracy Validation & Engine Architecture Notes

- **Automated Mathematical Validation (`tests/accuracy.test.ts` & `tests/queueAndAnalytics.test.ts`):**
  - **12 test files passed (12/12)**, **83 tests passed (83/83)**, **0 failed, 0 skipped** (`npm test`, Vitest v2.1.9).
  - Validated: score perspective normalization (`EngineClient` flips sign when FEN turn is `'b'`), centipawn loss (`>= 0`), mate-in-N transitions (`mate+2 -> mate+1` = 0 CPL / 100%; `mate+2 -> +100cp` >= 2000 CPL / `< 20%`), custom tolerance band (`deltaWinProb <= 0.65 && CPL <= 12 -> 100%`), lost-position guard (`winProbBefore < 20 && CPL > 60`), strict single-phase allocation, null-safe empty samples, and performance Elo monotonicity (`[400, 2950]`).
- **TypeScript & Production Build:**
  - `npx tsc --noEmit`: `0` errors.
  - `npm run build` (Vite 6.4.5): `dist/` built cleanly.
- **Engine Variance & Chess.com Comparison Causes (Documented, Not Manipulated):**
  - Browser `stockfish.js` / `stockfish.wasm.js` (`node_modules/stockfish.js/Readme.md`) runs as a single-threaded Web Worker (`Threads = 1`), capped at `32 MB` memory, with Syzygy tablebases disabled and iterative-deepening loop breaks for UI responsiveness.
  - Chess Review uses a transparent Lichess-inspired winning-chance model (`50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`), rather than Chess.com's proprietary CAPS curve or server-side multi-threaded NNUE depths.

---

## 4. Stage-2 Live Browser E2E Verification (`https://hariacharyakhatri.github.io/Chess-Review/`)

- **Fresh-Browser 82-Ply Depth 15 Analysis (Byrne vs Fischer, 1956):**
  - Cleared DB (`0` games) -> imported PGN -> ran **Deep (d15)** on `#/review` without reload -> completed all 82 plies:
  - **Donald Byrne (White):** `85.6%` Accuracy, `54.2 cp` ACPL
  - **Robert James Fischer (Black):** `92.3%` Accuracy, `82.1 cp` ACPL
- **Complete Depth 10 Two-Game Batch (`#/analysis` -> `#/session/...`):**
  - Selected 2 games, **Fast (Depth 10)** preset -> completed `2 / 2`:
  - `Donald Byrne vs Robert James Fischer`: `W 81.7% / B 91.2%` (`6` blunders, `3` mistakes)
  - `Gukesh, Dommaraju vs Sindarov, Javokhir`: `W 85.7% / B 81.5%` (`1` blunder, `10` mistakes)
- **Interactive Review Controls:**
  - Verified Depth presets (`Fast d10`, `Balanced d12`, `Deep d15`), Multi-PV Live Engine (`d14 • 60k n/s`, 3 variations), Evaluation Graph click navigation (`1/82 -> 49/82`), clickable `Theory` tab replay (`Nf6`) + `Return to Game`, and manual colored arrows (right-click drag renders SVG arrows).
- **All 10+ Routes Across Desktop (`1280x800`), Tablet (`768x1024`), Mobile (`375x812`):**
  - Visited `#/`, `#/import`, `#/analysis`, `#/analysis/session/...`, `#/review`, `#/report`, `#/drills`, `#/openings`, `#/player`, `#/compare`, `#/settings` with **0 console errors** and no page-level horizontal overflow.

---

## 5. Remaining Limitations & Scope Notes

1. **Independent Stockfish Worker Parity Check via `page.evaluate`:** Blocked in `webview_browser` (`UNSUPPORTED_PAGE_EVALUATE`), and `public/engines/stockfish.js` is compiled strictly as an Emscripten Web Worker (`postMessage`/`importScripts`) rather than a Node CLI binary. Live browser Multi-PV and Depth 15/10 outputs were verified directly in the UI, while an isolated external-binary FEN-by-FEN parity diff was not executed in this environment.
2. **Cross-Browser Matrix:** Automated browser verification ran in the Chromium-based `webview_browser` engine; Mozilla Firefox and Microsoft Edge were not separately launched in this environment.
3. **Manual Arrow UX Note:** In `Draw` mode on desktop, right-click drag draws colored arrows on the board SVG, whereas left-click drag does not draw arrows.
