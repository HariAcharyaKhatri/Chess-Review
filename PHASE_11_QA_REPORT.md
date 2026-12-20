# Chess Review — Phase 11 QA & Benchmark Report

## Overview

Phase 11 transformed Chess Review into a mobile-first, cleanly scoped multi-game analysis application backed by an adaptive multi-worker Stockfish 19 coordinator, dedicated personal batch statistics, single-navigation responsive shells, and typed child subpages while preserving local IndexedDB history, Phase 9.5 data integrity guarantees, and Phase 10 Turning Points review.

---

## 1. Architecture & Separate Reviewable Commits

| Commit Scope | Key Files |
|---|---|
| **(1/3) Player Scope, Identity Inference & Personal Batch Selector** | `src/chess/personalBatchSelector.ts`, `src/utils/selectionStore.ts`, `src/analysis/sessionManager.ts`, `src/types/chess.ts`, `src/utils/routes.ts`, `tests/phase11PlayerAggregation.test.ts` |
| **(2/3) Mobile-First Navigation, Flow Simplification & Scoped Batch Pages** | `src/components/Navbar.tsx`, `src/components/MobileBottomNav.tsx`, `src/pages/ToolsPage.tsx`, `src/pages/LibraryPage.tsx`, `src/pages/HomePage.tsx`, `src/pages/ImportPage.tsx`, `src/pages/AnalysisPage.tsx`, `src/pages/SessionAnalysisPage.tsx`, `src/components/BatchIntelligence/BatchReportDashboard.tsx`, `src/components/BatchIntelligence/BatchDetailViews.tsx`, `src/services/abilityDetailService.ts`, `src/components/PlayerIntelligence/PlayerDirectoryView.tsx`, `src/components/PlayerIntelligence/PlayerProfileView.tsx`, `src/pages/DrillsPage.tsx`, `src/App.tsx`, `tests/phase11NavigationAndUi.test.tsx`, `tests/phase9_1IntelligenceFixes.test.tsx` |
| **(3/3) Adaptive Parallel Stockfish Batch Coordinator, Benchmarks & QA** | `src/analysis/workerPoolCoordinator.ts`, `src/analysis/reviewPipeline.ts`, `src/analysis/sessionManager.ts`, `src/components/RadarChart/RadarChart.tsx`, `e2e/chess-review.spec.ts`, `tests/phase11WorkerScheduler.test.ts`, `PHASE_11_QA_REPORT.md` |

---

## 2. Player Identity & Personal Aggregation Verification

Verified via `tests/phase11PlayerAggregation.test.ts`, `tests/phase11NavigationAndUi.test.tsx`, and real browser Playwright checks:

- **Mandatory `Samay` Fixture:**
  - White games at 90% and 80% (`As White: 85%` over `2`), Black game at 70% (`As Black: 70%` over `1`), personal overall game mean `80%` over `3`, session completion `4/4` (including excluded non-Samay 4th game).
  - Personal classifications count strictly Samay's moves (`10` Brilliant moves, excluding opponents' `12` Brilliant moves).
  - Mutating opponent accuracies or classifications produces zero change to Samay's reported accuracy, ACPL, or move classifications.
- **Identity & Provider Separation:**
  - Explicit Chess.com/Lichess account identity carries cleanly from Import -> Analyse (`selRef` / query metadata) -> `SessionManager` -> Batch Overview.
  - Same-name accounts on different platforms (`chesscom` vs `lichess`) remain separated unless explicitly linked via `linkedPlayerIds`.
  - Equal 2-player matches (`Gukesh D` vs `Sindarov, Javokhir`) and mixed PGNs avoid arbitrary White/first-player selection and display a neutral overview with clickable player focus chips.
  - Unknown/placeholder names (`?`, `Unknown`, `Anonymous`, `Player 1`) are excluded from focus inference and opponent ranking.
  - Ongoing (`*`) games increment processed session progress and analysed accuracy counts while remaining excluded from finished W/D/L denominators.
- **Opponent Eligibility (`>= 2` games vs focus):**
  - Opponents with `>= 2` distinct selected games receive dedicated scoped matchup reports (`/analysis/session/:id/opponents?opponent=...`) ranked descending by games played, then stable username & ID; 1-game opponents remain preserved in `Analysed Games` and personal totals.

---

## 3. Navigation, Flow Simplification & 1,000-Game Bounded UI

- **One Primary Navigation System per Viewport:**
  - Phone (`< 768px`): Fixed bottom bar (`Home | Review | Analyse | Live | Stats`) paired with a compact header showing brand mark (root) or `Back` + clear screen title (detail routes) plus at most one utility link (`Tools`), eliminating repeated `Live`/`Stats`/`More` menus and mobile drawers.
  - Tablet (`768px`) & Desktop (`>= 1024px`): Collapsible left rail (`Analyse`, `Learn`, `Explore`, `Manage`) that automatically adapts compact on tablet widths while keeping `MobileBottomNav` hidden (`md:hidden`).
- **Focused Pages & Reduced Filter Clutter:**
  - Secondary tools and full library maintenance (`Repair Metadata`, `Check Duplicates`, `Clear Library`) moved into `/tools` (`ToolsPage.tsx`) and `/library` (`LibraryPage.tsx`).
  - `AnalysisPage.tsx` starts immediately with Selected Games + Metadata-Only Focus Roster + `Start Analysis`, collapsing Stockfish depth/variant/hash/accuracy/weighting knobs under `Advanced`.
  - Large batch transfers (> 20 games) store compact `selRef` records instead of overflowing hash URLs and fail safely with explicit notice if expired (never substituting all saved games).
  - Compressed multi-chip/dropdown filter clusters behind single `Filters` toggles on Stats (`PlayerDirectoryView`) and Drills.
- **Batch Overview (`360x800` & `390x844` First Viewport):**
  - Displays header/status, focus username/platform/game count, single progress bar + measured ETA (only after `>= 2` observed games or reliable pace), personal accuracy headline (`As White`, `As Black`, `ACPL`), `Pause`/`Resume` + explicit `Finish Active Games` / `Cancel`, and compact navigation rows (`Analysed Games`, `Ability & Radar`, `Move Statistics`, `Opponents`, `Engine Diagnostics`).
  - Tested deterministically up to `1,000` games in `tests/phase11NavigationAndUi.test.tsx`: Overview DOM stays strictly bounded with zero full-queue tables, and `Analysed Games` paginates at `25` rows per page.
  - `AbilityDimensionDetailPanel` serves both Batch Abilities and Player Career Abilities with meaning, sampled games/decisions, White/Black splits, chronological comparison when comparable (`>= 6` games), honest insufficient-sample messages, and pre-move `/review?gameId=...&ply=...` links.

---

## 4. Adaptive Multi-Worker Stockfish Coordinator & Benchmarks

### Concurrency & Lifecycle Architecture (`src/analysis/workerPoolCoordinator.ts`)

- Injects an isolated `EngineClient` Web Worker instance per concurrent batch game inside `ReviewPipeline.analyzeGame` (keeping global `engineClient` strictly isolated for interactive Review/Openings/Drills/Live).
- Starts conservatively with `1` worker, evaluates scaling up step-by-step up to a safe cap (`max 4`, bounded by `hardwareConcurrency`, `deviceMemory` hint when provided, Stockfish variant memory footprint, `hashMb`, internal `threads`, queue remaining, and measured main-thread lag).
- Throttles down cleanly with an `8,000ms` cooldown on worker error or sustained UI event-loop lag (`>= 200ms`).
- Tracks dispatches by `{ sessionId, gameId, attempt }`, supports out-of-order completion, `Finish Active Games` drain, `Pause`, explicit `Cancel`, worker/storage failure recovery without marking unpersisted games completed, single-write idempotence, and zero active/ready counts (`0`) when idle.

### Measured Real Stockfish 19 Lite NNUE Browser Benchmarks (Built Preview, Clean Cache)

Host hardware reported by Chromium: `navigator.hardwareConcurrency = 12`.

1. **Baseline vs Phase 11 Parallel Pool — 4-Game Repeatable Test Set (Depth 10, 20 plies/game):**
   - **Pre-Phase 11 (Single Worker, commit `6cbf715`):** `2,967 ms` (`80.89 games/min`), `depth 10`.
   - **Phase 11 (`after`, Auto Coordinator):** `2,027–2,105 ms` (`114.01–118.40 games/min`), `depth 10`, peak target `2` workers.
2. **Controlled 8-Game Depth-12 Benchmark (30 plies/game, 240 total plies, identical settings & clean IndexedDB):**
   - **Single Worker Constrained (`hardwareConcurrency=2, deviceMemory=1`):** `10,716 ms` (`44.79 games/min`), `peakBusyWorkers = 1`, achieved depth avg `12.0`, max main-thread lag `56 ms`, post-run busy/ready `0/0`.
   - **Automatic Adaptive Parallel Pool (`hardwareConcurrency=12`):** `4,694 ms` (`102.26 games/min`), `peakBusyWorkers = 3` (`peakTargetWorkers = 4`), achieved depth avg `12.0`, max main-thread lag `36 ms`, post-run busy/ready `0/0`.
   - **Measured Speedup:** **`2.28x` faster** (`56.2%` wall-time reduction) at identical `12.0` average search depth.

---

## 5. Automated & Cross-Browser Verification Summary

- **TypeScript (`npx tsc --noEmit`):** Passed with `0` errors.
- **Unit & Integration Tests (`npm test`):** Passed (`43` test files, `234` passing tests).
- **Production Build (`npm run build`):** Passed (`vite build` cleanly emitted assets + synced Stockfish 19 NNUE & Maia-3 ONNX assets).
- **Playwright Cross-Browser E2E (`npm run test:e2e`):** Verified across `chromium`, `msedge`, and `chrome`, covering existing Phases 1–10 regressions plus all Phase 11 desktop, tablet, and phone viewports (`360x800`, `390x844`, `412x915`, `768x1024`, `1366x768`, `1920x1080`) in Dark Charcoal and Light Day themes, Black-to-move custom FEN review, and real multi-worker Stockfish execution.

---

## 6. Remaining Limitations

- Physical smartphone SoC thermal and memory throughput cannot be directly benchmarked on Windows desktop Playwright emulation (mobile viewports verify layout, touch targets, overflow, and navigation geometry only).
- Extremely short (< 1 second per game) low-depth batches complete largely before a second fresh WASM worker finishes initial boot (~400–600 ms); parallel speedup is most pronounced on medium/long batches (`>= 6` full games or Depth `>= 12`).
- Chrome/Edge browsers not supporting multi-threaded `SharedArrayBuffer` on GitHub Pages COOP/COEP-free hosting run reliable single-threaded Stockfish 19 WASM workers per game cleanly without cross-origin isolation errors.
