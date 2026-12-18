# Phase 9.5 Post-Release QA & Combined Patch Integration Report

**Repository:** [https://github.com/HariAcharyaKhatri/Chess-Review](https://github.com/HariAcharyaKhatri/Chess-Review)
**Base Branch / HEAD:** `main` @ `405ee38e28f2dc584b23ef3e51986aedb606ebf8`
**Live Site Baseline (Unmodified Pre-Deployment):** [https://hariacharyakhatri.github.io/Chess-Review/](https://hariacharyakhatri.github.io/Chess-Review/)
**Integration Status:** Verified and committed cleanly on `main` prior to Phase 10 implementation.

---

## 1. Applied Patches vs Already Implemented Baseline

1. **Combined Patch Applied:** `Chess-Review-9.5-Combined.patch` applied cleanly (`git apply --check` and `git apply` exited `0`) against `main` @ `405ee38e28f2dc584b23ef3e51986aedb606ebf8`. None of the 13 historical files inside `reference-only/` were applied or copied into the repository, in accordance with `ANTIGRAVITY_PROMPT.txt`, `README.md`, and `PATCH_MANIFEST.csv`.
   - **Custom FEN Phase Detection ([src/chess/positionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/positionService.ts), [tests/accuracy.test.ts](file:///d:/HARI%20KHATRI/Chess%20Review/tests/accuracy.test.ts)):** Removed premature `if (ply <= 16) return 'opening'` short-circuit in `PositionService.getGamePhase()`, evaluating endgame material thresholds first (`(queens === 0 && nonPawnPieces <= 6) || nonPawnPieces <= 3`) and deriving effective board ply from FEN `fullmoveNumber` and `turn` (`Math.max(ply, boardPly) <= 16 ? 'opening' : 'middlegame'`).
   - **Stockfish Search State Reset ([src/engine/engineClient.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/engine/engineClient.ts), [src/pages/ReviewPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ReviewPage.tsx), [tests/engineClient.test.ts](file:///d:/HARI%20KHATRI/Chess%20Review/tests/engineClient.test.ts)):** Added `resetGameSearchState()` posting `ucinewgame` + waiting strictly for `readyok` (`waitUntilReady(3000, true)`) for fresh/forced Review runs while preserving existing worker instances and valid incremental prefix reuse without changing scoring formulas.
   - **PGN Duplicate Deduplication & Out-of-Order File Read Protection ([src/pages/ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx), [tests/pgnDuplicatePreview.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/pgnDuplicatePreview.test.tsx), [tests/pgnUploadOrdering.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/pgnUploadOrdering.test.tsx), [tests/phase9_5TrainingState.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_5TrainingState.test.tsx)):** Added `getUniquePgnPreview()` preserving first occurrences, reporting omitted repeats, retaining per-game parse errors (`Game #2`), clearing stale previews on file selection, and ignoring late/errored `FileReader` callbacks via monotonic `latestPgnUpload` sequence IDs.
   - **Metadata Repair Resilience ([src/storage/indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts), [tests/metadataRepairPreview.test.ts](file:///d:/HARI%20KHATRI/Chess%20Review/tests/metadataRepairPreview.test.ts)):** Guarded `previewLibraryMetadataRepair()` against throwing on legacy invalid-FEN PGNs so repair previews continue cleanly for subsequent valid games while preserving saved analysis and IDs.
   - **Player Stats Scope Persistence ([src/components/PlayerIntelligence/PlayerProfileView.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/PlayerIntelligence/PlayerProfileView.tsx), [tests/playerProfileScope.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/playerProfileScope.test.tsx)):** Synchronized URL `sessionId` via `changeBatchSession()`, ensuring resetting or switching to `Complete Career` removes `sessionId` while preserving active tabs, `username`, and other query params.
   - **Compare Date Range Presets & Snapshot Player Identification ([src/pages/ComparePage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ComparePage.tsx), [tests/compareDatePresets.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/compareDatePresets.test.tsx), [tests/compareSnapshots.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/compareSnapshots.test.tsx)):** Replaced overlapping date windows with consecutive non-overlapping inclusive UTC day intervals (including today), preserved manual custom date inputs, and added `snapshotDisplayName()` with accessible `Before`/`After` selector labels and player-identifying legend labels.
2. **Already Present Fixes (`405ee38` Baseline):** All 20 baseline Phase 9.5 bug fixes (`CR-951` through `CR-970`) were already integrated in `405ee38` and remained intact.

---

## 2. Additional Bugs Discovered & Fixed During Verification Audit

1. **Cancellation & Timeout Handling in `resetGameSearchState` ([src/engine/engineClient.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/engine/engineClient.ts), [src/pages/ReviewPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ReviewPage.tsx)):**
   - *Root Cause:* `waitUntilReady()` and `resetGameSearchState()` did not accept an `AbortSignal`, and `ReviewPage.runFullReview()` did not forward `abortController.signal`. Aborting while waiting on `readyok` could stall until timeout and raise an error banner instead of cancelling cleanly.
   - *Fix:* Added `signal?: AbortSignal` parameter to both methods rejecting immediately with `AbortError`, passed `abortController.signal` in `ReviewPage.tsx`, and added missing-acknowledgement timeout + `AbortSignal` tests in [tests/engineClient.test.ts](file:///d:/HARI%20KHATRI/Chess%20Review/tests/engineClient.test.ts).
2. **Review WDL Card vs WDL Bar Disagreement (`REGRESSION_CHECKLIST.md` #04 — [src/components/ReviewSummary/ReviewSummary.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/ReviewSummary/ReviewSummary.tsx)):**
   - *Root Cause:* `WdlBar.tsx` formatted WDL at 1 decimal (`7% / 92.5% / 0.5%`), whereas `ReviewSummary.tsx` called `formatWdlDisplay(activeMove.wdlAfter, 0)` (integer rounding `7/93/0`), causing the card and bar to disagree.
   - *Fix:* Updated `ReviewSummary.tsx` to precision `1`, verified exact match `[7, 92.5, 0.5]` = `100%` in [tests/phase9_5WdlPresentation.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_5WdlPresentation.test.tsx) and before/after board Flip (`f`) in [e2e/chess-review.spec.ts](file:///d:/HARI%20KHATRI/Chess%20Review/e2e/chess-review.spec.ts).
3. **Stale `ImportPage` Previews Across Input Modes ([src/pages/ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx)):**
   - *Root Cause:* `handleFetch()` and `handleLoadSample()` did not clear `pendingPreviewGames`/`selectedPendingIds` or advance `latestPgnUpload`, allowing an older file preview or delayed `FileReader` result to linger or overwrite a subsequent paste/FEN action.
   - *Fix:* Incremented `latestPgnUpload.current` and cleared prior `pendingPreviewGames` and `selectedPendingIds` on every manual preview/sample submission.
4. **`PlayerProfileView` External URL Scope Sync ([src/components/PlayerIntelligence/PlayerProfileView.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/PlayerIntelligence/PlayerProfileView.tsx)):**
   - *Root Cause:* `useEffect([searchParams])` only updated `scopeMode` when `sessionId` became truthy; navigating Back to a URL without `sessionId` left `scopeMode` stuck on `'batch'`.
   - *Fix:* Tracked `prevParamSessionRef` to reset `'batch' -> 'career'` when `sessionId` clears via navigation without altering manual `'event'` selection.
5. **Batch Compare Player Selector Scope (`REGRESSION_CHECKLIST.md` #12 — [src/pages/ComparePage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ComparePage.tsx)):**
   - *Root Cause:* Even when `compareScope === 'batch'`, `Player A`/`Player B` dropdowns rendered global library players instead of strictly prioritizing batch participants.
   - *Fix:* Computed `scopedComparisonData` before `detectedPlayers` and scoped `detectedPlayers` to `scopedGames` / `scopedSummaries` whenever `compareMode === 'players' && compareScope === 'batch'`.
6. **`DrillsPage` Reload Streak Loss, Final `Done` Control & Filter Reset (`REGRESSION_CHECKLIST.md` #01 — [src/pages/DrillsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/DrillsPage.tsx)):**
   - *Root Cause:* `streak` and `maxStreak` lived purely in React state (`useState(0)`), resetting to `0` on reload; switching `difficulty`/`side`/`theme` filters did not clear `pinnedSolvedId`; and solving the final `Unsolved` drill had only disabled `Next`.
   - *Fix:* Persisted `{ streak, maxStreak }` in `localStorage` (`chess_review_drill_streak_v1`), cleared `pinnedSolvedId` across all filter selectors, and added an explicit `Done` button after solving the final puzzle in a filtered queue.

---

## 3. Files Modified & Created Locally

- **Modified (17 tracked files):**
  [e2e/chess-review.spec.ts](file:///d:/HARI%20KHATRI/Chess%20Review/e2e/chess-review.spec.ts),
  [src/chess/positionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/positionService.ts),
  [src/components/PlayerIntelligence/PlayerProfileView.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/PlayerIntelligence/PlayerProfileView.tsx),
  [src/components/ReviewSummary/ReviewSummary.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/ReviewSummary/ReviewSummary.tsx),
  [src/engine/engineClient.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/engine/engineClient.ts),
  [src/pages/ComparePage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ComparePage.tsx),
  [src/pages/DrillsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/DrillsPage.tsx),
  [src/pages/ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx),
  [src/pages/ReviewPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ReviewPage.tsx),
  [src/storage/indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts),
  [tests/accuracy.test.ts](file:///d:/HARI%20KHATRI/Chess%20Review/tests/accuracy.test.ts),
  [tests/engineClient.test.ts](file:///d:/HARI%20KHATRI/Chess%20Review/tests/engineClient.test.ts),
  [tests/phase9_5ComparisonIntegrity.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_5ComparisonIntegrity.test.tsx),
  [tests/phase9_5CustomFen.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_5CustomFen.test.tsx),
  [tests/phase9_5OpeningSearch.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_5OpeningSearch.test.tsx),
  [tests/phase9_5TrainingState.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_5TrainingState.test.tsx),
  [tests/phase9_5WdlPresentation.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_5WdlPresentation.test.tsx).
- **Created (6 new Vitest files + this QA report):**
  [tests/compareDatePresets.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/compareDatePresets.test.tsx),
  [tests/compareSnapshots.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/compareSnapshots.test.tsx),
  [tests/metadataRepairPreview.test.ts](file:///d:/HARI%20KHATRI/Chess%20Review/tests/metadataRepairPreview.test.ts),
  [tests/pgnDuplicatePreview.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/pgnDuplicatePreview.test.tsx),
  [tests/pgnUploadOrdering.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/pgnUploadOrdering.test.tsx),
  [tests/playerProfileScope.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/playerProfileScope.test.tsx),
  [PHASE_9_5_POST_RELEASE_QA_REPORT.md](file:///d:/HARI%20KHATRI/Chess%20Review/PHASE_9_5_POST_RELEASE_QA_REPORT.md).

---

## 4. Verification of All 20 `REGRESSION_CHECKLIST.md` Items

| ID | Verification Summary | Evidence / Suite | Status |
| :---: | :--- | :--- | :---: |
| **01** | Solve 1st & last Unsolved drill; keep board/Correct/solution/Open Puzzle Position until Next/Done/filter change; reload persists solves & streak | `DrillsPage.tsx`, `phase9_5TrainingState.test.tsx`, Playwright Test 3 | **PASS** |
| **02** | Restore depth-19 backup over depth 10; Cancel, Escape & Close preserve depth 10 across reload; explicit Merge vs secondary Replace | `SettingsPage.tsx`, `phase9_5DataIntegrity.test.tsx`, Playwright Test 5 | **PASS** |
| **03** | Parse & Preview PGN + Clear Selection leave library clean across reload; Import Selected stores chosen games once; Home direct analysis works | `ImportPage.tsx`, `HomePage.tsx`, `pgnDuplicatePreview.test.tsx`, Playwright Tests 2 & 7 | **PASS** |
| **04** | Review WDL card & bar agree including after flip (`f`); `[70, 925, 5]` displays `7/92.5/0.5` & `W 7% D 92.5% B 0.5%` = `100%` | `ReviewSummary.tsx`, `WdlBar.tsx`, `phase9_5WdlPresentation.test.tsx`, Playwright Test 2 | **PASS** |
| **05** | Compare progression requires analysed metrics on both cohorts; missing analysis never claims zero improvement | `ComparePage.tsx`, `phase9_5ComparisonIntegrity.test.tsx`, Playwright Test 6 | **PASS** |
| **06** | 1 eligible player game in 74-game library shows `1 total game` (not 74) and visible selected cohort size `10` | `ComparePage.tsx`, `phase9_5ComparisonIntegrity.test.tsx`, Playwright Test 6 | **PASS** |
| **07** | In `1.e4 e5 2.Bc4 Nc6 3.Qh5 Nf6`, prioritizes White's immediate `Qxf7#` over invalid `Nxh5`; distinguishes Scholar's Mate from Back-Rank Checkmate | `threatAnalysisService.ts`, `tacticalDetectionService.ts`, `phase9_5TacticalPerspective.test.ts` | **PASS** |
| **08** | One win + one ongoing gives `1/1` & `2/2`; only ongoing gives `No finished games`; duration shows `~5s` without contradiction | `BatchReportDashboard.tsx`, `gameResultUtils.ts`, `phase9_5GameOutcomes.test.tsx` | **PASS** |
| **09** | Classifies `300+0` Blitz, `600+5` Rapid, `40/7200:1800+30` & `7200/40:1800+30` Classical; preserves tags & skips broken PGN during repair | `pgnParser.ts`, `phase4ImportAndMetadata.test.ts`, `metadataRepairPreview.test.ts`, `phase9_5PgnRoundTrip.test.tsx` | **PASS** |
| **10** | Per-player Win/Loss/Draw/Ongoing labels across `1-0`, `0-1`, `1/2-1/2`, `*` with global result preserved | `GameReportPage.tsx`, `gameResultUtils.ts`, `phase9_5GameOutcomes.test.tsx` | **PASS** |
| **11** | Numbered searches (`1. e4 e5 2. Nf3 Nc6 3. Bb5`, `1. d4 d5 2. c4`) match unnumbered entries; name/ECO lookup & empty notice work | `openings.ts`, `OpeningsPage.tsx`, `phase9_5OpeningSearch.test.tsx`, Playwright Test 6 | **PASS** |
| **12** | Batch Compare carries batch players & scopes dropdown choices to batch participants (`> 2` players supported cleanly) | `BatchReportDashboard.tsx`, `ComparePage.tsx`, `phase9_5ComparisonIntegrity.test.tsx` | **PASS** |
| **13** | Ongoing `1. e4 *` / `1. d4 d5 *` reports show `Ongoing (*)`; zero-move player (`blackAccuracy: null`) displays unavailable rather than fake accuracy | `GameReportPage.tsx`, `phase9_5GameOutcomes.test.tsx` | **PASS** |
| **14** | Update Ongoing PGN permits valid extensions/result updates; blocks different players, positions, divergent or shorter PGNs | `gameCompatibility.ts`, `indexedDb.ts`, `ReviewPage.tsx`, `phase9_5DataIntegrity.test.tsx`, Playwright Test 5 | **PASS** |
| **15** | Annotated PGN round-trip retains headers including `Round` and original `TimeControl`, mainline, result, and comments | `positionService.ts`, `phase9_5PgnRoundTrip.test.tsx` | **PASS** |
| **16** | White custom FEN `4k3/8/8/8/8/8/4P3/4K3 w - - 0 42` with `42.Kf2 Kf7 43.e4 *` preserves `SetUp`, `FEN`, and move numbering on reimport | `fenUtils.ts`, `pgnParser.ts`, `phase9_5CustomFen.test.tsx`, Playwright Test 5 | **PASS** |
| **17** | Review & Stockfish start on exact 3-piece custom FEN at ply 0; adjacent kings (`8/8/8/8/8/8/4k3/4K3 w - - 0 1`) rejected cleanly | `fenUtils.ts`, `ReviewPage.tsx`, `phase9_5CustomFen.test.tsx`, Playwright Test 5 | **PASS** |
| **18** | Black custom FEN `4k3/8/8/8/8/8/4P3/4K3 b - - 0 42` shows `42... Kf7` and `43. Kf2` across report and PGN export | `fenUtils.ts`, `GameReportPage.tsx`, `positionService.ts`, `phase9_5CustomFen.test.tsx` | **PASS** |
| **19** | Completed Opening Trainer displays `Training Complete!` and `Restart Session` with move prompt hidden | `OpeningsPage.tsx`, `phase9_5TrainingState.test.tsx` | **PASS** |
| **20** | Single-move game reports accuracy while gating strength badges behind `>= 10` evaluated decisions (`Insufficient data (1 move)`) | `gameResultUtils.ts`, `GameReportPage.tsx`, `phase9_5GameOutcomes.test.tsx` | **PASS** |

---

## 5. Executed Test, Build & Browser Evidence

1. **`npx tsc --noEmit`:** Exit code `0` (`0` errors).
2. **`npm test` (`vitest run`):** **39 passed test files / 210 passed tests** (`0` failed, `0` skipped, duration `14.42s`).
3. **`npm run build` (`tsc && vite build`):** Exit code `0`, `vite v6.4.5` built `dist/` cleanly in `7.77s` (Stockfish 19 NNUE, Maia-3 ONNX, and ORT assets synced).
4. **`npm run test:e2e` (`playwright test` against local `vite preview` with disposable contexts):** **21 / 21 passed in `57.7s`** (`0` failed, `0` skipped, `0` console/page errors):
   - **Chromium (`chromium`):** `7 / 7 PASS` (`1920x1080`, `1366x768`, `768x1024`, `390x844`; Dark & Light themes)
   - **Microsoft Edge (`msedge`):** `7 / 7 PASS` (`1920x1080`, `1366x768`, `768x1024`, `390x844`; Dark & Light themes)
   - **Google Chrome (`chrome`):** `7 / 7 PASS` (`1920x1080`, `1366x768`, `768x1024`, `390x844`; Dark & Light themes)
5. **`git diff --check`:** Exit code `0` (clean whitespace, zero reject/temporary bundle files inside the repo).

---

## 6. Remaining Limitations

- Committed cleanly on `main` prior to Phase 10 implementation (pushed alongside Phase 10 authorization).
- Mobile and tablet (`390x844` and `768x1024`) verification ran via Chromium/Edge/Chrome browser emulation rather than physical iOS/Android hardware.
- Repository scripts use strict TypeScript (`tsc --noEmit` and `tsc && vite build`); no standalone ESLint script is configured in `package.json`.
