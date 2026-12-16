# Phase 9.5 Defect Register (`CR-951` — `CR-970`)

**Project:** Chess Review ([https://github.com/HariAcharyaKhatri/Chess-Review](https://github.com/HariAcharyaKhatri/Chess-Review))  
**Audit Baseline:** `6170983` (Phase 9.4)  
**Scope:** Root-cause elimination, shared domain utility consolidation, UI/UX state integrity, PGN/FEN round-trip accuracy, and multi-browser E2E regression protection for all 20 defects reported in the Phase 9.5 QA engagement.

---

## Summary Defect Matrix

| ID | Severity | Defect Summary | Root Cause Fixed | Primary Implementation | Regression Tests | Local Verification |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| **CR-951** | **P1** | Solved puzzle disappears under `Unsolved` filter | `filteredPuzzles` excluded `solvedCount > 0` immediately on solve, jumping/emptying the card | [DrillsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/DrillsPage.tsx) (`pinnedSolvedId`) | `phase9_5TrainingState.test.tsx`, Playwright Test 3 | **Verified Pass** |
| **CR-952** | **P0** | Cancelled backup restore modified persisted settings/data | Boolean `window.confirm` interpreted Cancel (`false`) as Merge; lacked preflight validation & atomic rollback | [indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts) (`previewBackupData`, atomic `importData`), [SettingsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/SettingsPage.tsx) | `phase9_5DataIntegrity.test.tsx`, Playwright Test 5 | **Verified Pass** |
| **CR-953** | **P1** | `Parse & Preview PGN` saved games immediately | `handleFetch` / `handleLoadSample` / `handleFileUpload` called `saveGamesIdempotent()` during preview | [ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx) (`pendingPreviewGames`) | `phase9_5TrainingState.test.tsx`, Playwright Tests 2 & 5 | **Verified Pass** |
| **CR-954** | **P1** | Displayed WDL percentages totalled `101%` | White, Draw, and Black percentages rounded independently (`Math.round`) | [wdlUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/wdlUtils.ts) (`allocateWdlPercentages`), [uciParser.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/engine/uciParser.ts), [WdlBar.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/WdlBar/WdlBar.tsx), [ReviewSummary.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/ReviewSummary/ReviewSummary.tsx) | `phase9_5WdlPresentation.test.tsx` | **Verified Pass** |
| **CR-955** | **P1** | Compare claimed improvement (`Up by 0%`) without analysed data | Unanalysed cohorts treated `null` deltas as `0` and printed gain text unconditionally | [playerAnalytics.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/services/playerAnalytics.ts), [ComparePage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ComparePage.tsx) | `phase9_5ComparisonIntegrity.test.tsx`, Playwright Test 6 | **Verified Pass** |
| **CR-956** | **P1** | Compare showed global library count instead of player count | Header summary printed `games.length`; default sample size was `25` | [ComparePage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ComparePage.tsx) (`compare-player-game-count`, default `10`) | `phase9_5ComparisonIntegrity.test.tsx`, Playwright Test 6 | **Verified Pass** |
| **CR-957** | **P1** | Tactical threat used wrong side and false back-rank mate | Threat analyzer checked post-move opponent replies first (`Nxh5` over immediate `Qxf7#`); back-rank regex matched f7/f2 | [threatAnalysisService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/services/threatAnalysisService.ts), [tacticalDetectionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/services/tacticalDetectionService.ts) | `phase9_5TacticalPerspective.test.ts` | **Verified Pass** |
| **CR-958** | **P1** | Ongoing (`*`) games counted in match denominator & contradictory `~1 min (5s)` | Ongoing `*` mapped to draw or total denominator; duration formatter mixed rounded minutes with seconds | [gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts), [BatchReportDashboard.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/BatchIntelligence/BatchReportDashboard.tsx), [AnalysisPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/AnalysisPage.tsx) | `phase9_5GameOutcomes.test.tsx` | **Verified Pass** |
| **CR-959** | **P1** | Incorrect PGN TimeControl (`7200/40:1800+30`) & `Round`/`Site "?"` | Legacy `seconds/moves` multi-stage format misparsed (`tcIncSec = 40`); `?` metadata overwritten or leaked | [pgnParser.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/pgnParser.ts), [indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts) | `phase9_5PgnRoundTrip.test.tsx` | **Verified Pass** |
| **CR-960** | **P2** | Missing explicit loser result labels in Game Report | Only `Winner` badge was highlighted on losing side | [gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts) (`getPlayerOutcome`), [GameReportPage.tsx](file:///d:/HARI KHATRI/Chess Review/src/pages/GameReportPage.tsx) | `phase9_5GameOutcomes.test.tsx` | **Verified Pass** |
| **CR-961** | **P2** | Opening search failed when SAN included move numbers (`1. e4 e5`) | Substring match did not strip move numbers (`1.`, `1...`), NAGs, or check symbols | [openings.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/openings.ts) (`normalizeOpeningSearchMoves`), [OpeningsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/OpeningsPage.tsx) | `phase9_5OpeningSearch.test.tsx`, Playwright Test 6 | **Verified Pass** |
| **CR-962** | **P1** | Batch `Compare Players` opened unrelated defaults / split comma names | `buildCompareRoute` joined array names with commas before encoding; `ComparePage` didn't scope to batch | [routes.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/utils/routes.ts), [BatchReportDashboard.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/BatchIntelligence/BatchReportDashboard.tsx), [ComparePage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ComparePage.tsx) | `phase9_5ComparisonIntegrity.test.tsx` | **Verified Pass** |
| **CR-963** | **P1** | Ongoing report showed contradictory final outcomes | Ongoing `*` rendered both Winner/Loss and Ongoing banners simultaneously | [gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts), [GameReportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/GameReportPage.tsx) | `phase9_5GameOutcomes.test.tsx` | **Verified Pass** |
| **CR-964** | **P0** | Unrelated PGN overwrote existing ongoing game | `updateOngoingGame` blindly overwrote `games` + cleared/merged `analysisResults` without validating identity or prefix | [gameCompatibility.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameCompatibility.ts) (`validateOngoingGameUpdate`), [indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts), [ReviewPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ReviewPage.tsx) | `phase9_5DataIntegrity.test.tsx`, Playwright Test 5 | **Verified Pass** |
| **CR-965** | **P1** | Annotated PGN lost original headers (`Event`, `Round`, `TimeControl`, comments) | `generateAnnotatedPgn` rebuilt minimal headers and discarded original PGN tags & prose comments | [positionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/positionService.ts) (`generateAnnotatedPgn`), [fenUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/fenUtils.ts) | `phase9_5PgnRoundTrip.test.tsx` | **Verified Pass** |
| **CR-966** | **P1** | Custom-position annotated PGN could not be reimported | Export omitted `[SetUp "1"]` / normalized `[FEN]`, synced `Result`, or proper move numbering on custom start positions | [positionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/positionService.ts), [fenUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/fenUtils.ts) | `phase9_5PgnRoundTrip.test.tsx` | **Verified Pass** |
| **CR-967** | **P0** | Custom FEN opened as standard 32-piece starting position; illegal adjacent kings accepted | `ReviewPage` defaulted initial board FEN to startpos on 0-move games; `chess.js` permitted adjacent kings & check-on-turn | [fenUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/fenUtils.ts) (`validateLegalFen`, `resolveGameInitialFen`), [pgnParser.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/pgnParser.ts), [ReviewPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ReviewPage.tsx) | `phase9_5CustomFen.test.tsx`, Playwright Test 5 | **Verified Pass** |
| **CR-968** | **P1** | Custom-position move numbering restarted at Move 1 (`1.`) instead of FEN fullmove (`42.`) | `Math.ceil(ply / 2)` hardcoded across UI & 8 analysis services without offset from starting FEN fullmove/turn | [fenUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/fenUtils.ts) (`getMoveDisplayMeta`), [MoveList.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/MoveList/MoveList.tsx), [AnalysisGraph.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/components/AnalysisGraph/AnalysisGraph.tsx), +8 services | `phase9_5PgnRoundTrip.test.tsx`, Playwright Test 5 | **Verified Pass** |
| **CR-969** | **P2** | Completed opening training still asked for another move | No explicit `trainerSessionCompleted` banner hiding move prompt and locking board | [OpeningsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/OpeningsPage.tsx) (`trainerSessionCompleted`) | `phase9_5TrainingState.test.tsx` | **Verified Pass** |
| **CR-970** | **P1** | Single evaluated move received `"Grandmaster Standard"` badge | Tier thresholds evaluated raw percentage without minimum evaluated-decision threshold | [gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts) (`MIN_MOVES_FOR_PERFORMANCE_BADGE = 10`), [GameReportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/GameReportPage.tsx) | `phase9_5GameOutcomes.test.tsx` | **Verified Pass** |

---

## Detailed Defect Audit Records

### CR-951 (P1) — Solved Puzzle Disappears Under `Unsolved` Filter
- **Reproduction:** Open `/drills` with >= 2 puzzles, set Status filter to `Unsolved`, solve puzzle #1 on the board.
- **Expected:** Card displays `Solved` badge, explanation, and `Open Puzzle Position`; solving persists to SM-2 progress; clicking `Next` advances cleanly to puzzle #2 without skipping.
- **Actual (Before):** Filtering immediately evicted puzzle #1, causing index shift onto puzzle #2 or `"No puzzles match"`.
- **Implementation:** Track `pinnedSolvedId` when solved under `'unsolved'`; retain it in `filteredPuzzles` until explicit `handleSelectIndex` navigation clears `pinnedSolvedId`.

### CR-952 (P0) — Backup Restore Cancel Must Never Mutate Persisted Data
- **Reproduction:** Set Target Depth to `10` in `/settings`, open JSON backup containing `depth: 19`, press `Escape`, `Close`, or `Cancel`.
- **Expected:** Modal closes cleanly, zero IndexedDB/localStorage writes occur, Target Depth remains `10` across page reload.
- **Actual (Before):** `window.confirm` Cancel ran Merge mode and mutated settings to `19`.
- **Implementation:** Added read-only `previewBackupData(json)`, `sanitizeBackupSettings()`, atomic single multi-store IDB transaction in `importData()`, synchronous `pendingBackupRestoreRef` capture-phase Escape listener, and 3-action accessible confirmation dialog with separate secondary Replace confirmation.

### CR-953 (P1) — Non-Destructive PGN & FEN Preview
- **Reproduction:** Paste 2 PGNs or custom FEN in `/import` and click `Parse & Preview PGN` / `Load FEN Position`.
- **Expected:** Display read-only `pendingPreviewGames` (`Preview (Not Yet Saved)`) with zero DB writes until `Import Selected` or direct analysis launch.
- **Actual (Before):** Preview buttons immediately persisted parsed games to IndexedDB.
- **Implementation:** Separated parsing/validation state (`pendingPreviewGames`, `selectedPendingIds`) from `commitGamesToLibrary()`. Online API/batch fetches retain explicit fetch-import counters.

### CR-954 (P1) — Exact 100% WDL Allocation
- **Reproduction:** Inspect WDL values with remainders `[6.8%, 92.6%, 0.6%]`.
- **Expected:** Rounded values sum strictly to `100%` (`7% / 92% / 1%` at precision `0`).
- **Actual (Before):** Independent `Math.round()` yielded `7% / 93% / 1% = 101%`.
- **Implementation:** Hamilton largest-remainder allocator `allocateWdlPercentages()` and `formatWdlDisplay()` across `UciParser`, `WdlBar`, and `ReviewSummary`.

### CR-955 & CR-956 (P1) — Compare Cohort Guards & Scoped Player Counts
- **Reproduction:** Import 1 unanalysed game alongside 73 other library games; visit `/compare` and select that player.
- **Expected:** Default cohort button `10`, subtitle shows strictly `"<player> currently has 1 total game"`, takeaways report `"Analysis Required"` instead of `"Up by 0%"`.
- **Implementation:** Scoped counts to `selectedPlayerGames.length`, defaulted `sampleSize = 10`, made unanalysed deltas `number | null`, and gated takeaway strings on finite analysed deltas.

### CR-957 (P1) — Tactical & Threat Side-to-Move Perspective
- **Reproduction:** Position `r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4` (White to play `Qxf7#`).
- **Expected:** Threat analysis prioritizes White's immediate `Qxf7#` and does not label `Qxf7#` `"Back-Rank Checkmate"`.
- **Implementation:** Checked side-to-move immediate mate FIRST (`hasSideToMoveImmediateMate`), named `"White"` / `"Black"` explicitly, added `'smothered_mate'` pattern type, and constrained `isBackRank()` strictly to ranks 1/8 with pawn/piece shield trapping.

### CR-958, CR-960 & CR-963 (P1/P2) — Ongoing vs Finished Result Presentation & Duration Formatting
- **Reproduction:** View ongoing `*` game in `GameReportPage`, mixed completed+ongoing match in `BatchReportDashboard`, or `5s` estimate in `AnalysisPage`.
- **Expected:** Explicit `"Loss"` badges (`Loss (0-1)` / `Loss (1-0)`), `*` displays `"Ongoing (*)"` without contradictory Win/Loss cards, `*` is excluded from match denominator (`computeMatchScore`), duration `< 60s` displays `~5s`.
- **Implementation:** Centralized `getPlayerOutcome()`, `computeMatchScore()`, `formatEstimatedDuration()` in `src/chess/gameResultUtils.ts`.

### CR-959, CR-965, CR-966, CR-967 & CR-968 (P0/P1) — TimeControl, FEN Validation, Move Numbering & Annotated PGN Round-Trip
- See [PGN_FEN_ROUND_TRIP_SPEC.md](file:///d:/HARI%20KHATRI/Chess%20Review/PGN_FEN_ROUND_TRIP_SPEC.md) for complete structural details across `fenUtils.ts`, `pgnParser.ts`, `positionService.ts`, `indexedDb.ts`, `ReviewPage.tsx`, and UI/service callers.

### CR-961 (P2) — Opening Search Number Normalization
- **Implementation:** Added `normalizeOpeningSearchMoves()` in `src/chess/openings.ts` stripping move numbers (`1.`, `1...`), NAGs, comments, and check/mate symbols so `1. e4 e5 2. Nf3 Nc6 3. Bb5` matches `Ruy Lopez` cleanly.

### CR-962 (P1) — Batch Compare Players Parameter Preservation
- **Implementation:** Built repeat-key URL params (`params.append('player', name)`) in `buildCompareRoute()` so comma names (`"Sindarov, Javokhir"`) and `sessionId` / `scope=batch` survive URL serialization and preselect cleanly in `ComparePage`.

### CR-964 (P0) — Ongoing Game Identity & Prefix Compatibility
- See [GAME_IDENTITY_AND_UPDATE_RULES.md](file:///d:/HARI%20KHATRI/Chess%20Review/GAME_IDENTITY_AND_UPDATE_RULES.md) for full `validateOngoingGameUpdate()` rules and modal recovery workflow.

### CR-969 (P2) — Completed Opening Trainer Screen
- **Implementation:** Tracks `trainerSessionCompleted` and `trainerSessionStats`, rendering `data-testid="trainer-complete-banner"` with `"Training Complete!"`, `N / N Solved`, and `Restart Session` / `Return to Repertoire` controls while disabling further moves on the board.

### CR-970 (P1) — Minimum Sample Threshold for Performance Tier Badges
- **Implementation:** Enforces `MIN_MOVES_FOR_PERFORMANCE_BADGE = 10` in `evaluatePerformanceTier()`, showing `"Insufficient data (N moves)"` rather than `"Grandmaster Standard"` on single-move fragments.
