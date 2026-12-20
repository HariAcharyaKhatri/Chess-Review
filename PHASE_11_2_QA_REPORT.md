# Chess Review — Phase 11.2 QA Report

**High-Performance Analysis, Move-Only Processing UI, Instant Opening Recognition & Advanced Opening Intelligence**

## 1. Root Causes Identified & Fixed

1. **Quadratic Opening Lookup (`src/analysis/reviewPipeline.ts`)**:
   - Previous code rebuilt `moves.slice(0, i + 1).map((m) => m.san)` and replayed `traceOpeningLine()` on every ply (`O(N²)` = thousands of `chess.js` move transitions per game).
   - Fixed with O(N) `traceOpeningFromParsedMoves(moves, { startFen })` in `src/chess/openings.ts` reusing already parsed `fenBefore`, `fenAfter`, `uci`, `san`, `turn`, and `ply` with zero `new Chess()` instantiations.

2. **Chessboard & Telemetry Overhead During Active Analysis (`SessionAnalysisPage.tsx`, `BatchReportDashboard.tsx`, `ReviewPage.tsx`)**:
   - Replaced active processing boards with a strict **Move-Only Processing UI** for both batch and single-game automatic analysis.
   - Completely unmounts `<ChessBoard>`, `<EvaluationBar>`, `<WdlBar>`, arrows, commentary, PV, and `<RadarChart>` while `session.status === 'running'` or `isRunningFullReview === true` (even when only 1 worker remains).
   - Displays strictly one compact stable row per active worker with only its own played move (`24. Qxd5`, `16... Nf6`), keyed by `workerIndex` with `data-game-id` and `data-attempt`.

3. **Full `completedResults` Cloning on Live Telemetry (`src/analysis/sessionManager.ts`)**:
   - `SessionManager.notify()` previously shallow-cloned `completedResults`, `completedGameIds`, and `gameAccuracies` on every live progress tick.
   - Now clones durable maps only when `persist === true` (completion/pause/status transitions), while throttling live UI progress notifications to **200 ms** in `workerPoolCoordinator.ts` (and **180 ms** in single-game `ReviewPage.tsx`).

4. **Redundant Opening Evaluations Across Batch Games (`src/analysis/sharedEvalCache.ts`)**:
   - Added bounded LRU `SharedEvalCache` (5,000 entries max) keyed by exact position + **halfmove clock** (50-move rule), `engineId`, `engineBuild`, `nnueNetwork`, `depthPriority`, and `timeLimitMs`.
   - Enforces `entry.depth >= requestedDepth && entry.multipv >= requestedMultipv` and strictly refuses to cache or substitute restricted `searchMoves` results.
   - Reports live `cacheHits` / `cacheMisses` inside `BatchDiagnosticsView`.

5. **Dynamic Monotonic Phase Detection (`src/chess/positionService.ts`)**:
   - Added `PHASE_MODEL_VERSION = 'v2-phase11_2'` and `PositionService.classifyGamePhases(moves)`.
   - Evaluates queens, non-pawn piece count, minor-piece development on starting squares, and FEN fullmove number; prevents backward phase oscillation (`opening -> middlegame -> endgame`) and respects early custom-FEN endgames.

6. **Instant Opening Recognition & Practical Opening Knowledge (`src/services/openingKnowledgeService.ts`, `src/pages/ImportPage.tsx`, `src/types/chess.ts`)**:
   - Added `OpeningMetadataCache` structure on `GameMetadata` with `openingDatabaseVersion` and `moveSequenceVersion`.
   - Added live in-memory opening recognition in `ImportPage.tsx` preview rows (zero Stockfish calls, zero premature IndexedDB writes, automatic retry on async opening DB readiness).
   - Built `buildPracticalOpeningKnowledgeReport()` separating **Opening Theory Depth**, **Opening Accuracy**, **Good or Better Opening Moves**, **Independent Opening Play** (moves outside theory within opening phase), and **Opening Recall** (`Not tested` when no unassisted trainer attempts exist).

## 2. Measured Opening Lookup Benchmark (49-ply Game on Actual `openingGraph.json`)

| Method | Measured Time | Speedup vs Repeated Prefix |
|---|---:|---:|
| Repeated prefix replay (`moves.slice(0, i + 1)`) | **84.72 ms** | 1× (baseline) |
| Single `chess.js` replay trace | **3.00 ms** | ~28× |
| Indexed parsed `fenAfter + uci` O(N) lookup (`traceOpeningFromParsedMoves`) | **0.0188 ms** | **4,502×** |

## 3. Automated Test & Build Results

- `git diff --check`: **0 errors**
- `npx tsc --noEmit`: **0 errors**
- `npm test` (Vitest): **45 test files / 250 tests passed, 0 failures** (including 6 new Phase 11.2 tests in `tests/phase11_2HighPerfAndOpeningKnowledge.test.tsx`).
- `npm run build` (Vite production build): **Succeeded in 6.18s** (32 clean chunks; `BatchReportDashboard` no longer pulls in `ChessBoard`).

## 4. Remaining Limitations

- Opening catalogue membership does not prove strength, popularity, or memorized recall.
- Interactive multi-worker live browser screenshots were not re-captured in this pass; live asset verification and deployment workflow checks run immediately post-push.
