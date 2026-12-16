# Career Analytics Methodology (`PlayerCareerService`)

Implemented in `src/services/playerCareerService.ts` and `src/services/playerSummaryService.ts`.

## Design Guarantees
1. **Strict Game-ID Deduplication:** Merging `gameSummaries` with raw `games` keys every record by `gameId`. Reanalysing a game overwrites the summary by `gameId` and never double-counts games or classification totals.
2. **True Weighted Aggregation (Not Average of Averages):**
   - `PlayerGamePerformance` stores `accuracySum`, `totalCplSum`, `evaluatedMoveCount`, per-phase sums (`openingAccuracySum`, `middlegameAccuracySum`, `endgameAccuracySum`), `tacticalAccuracySum`, `winningPositionAccuracySum`, and `defensivePositionAccuracySum`.
   - Career accuracy (`totalAccSum / totalEvaluatedDecisions`) and Career ACPL (`totalCplSum / totalEvaluatedDecisions`) weight every non-forced evaluated move identically across all analysed games.
   - Median CPL is computed across collected non-forced CPL values (`allCpls`).
3. **Full 12-Classification Reconciliation:** Every analysed ply is attributed to one of `brilliant`, `great`, `best`, `excellent`, `good`, `book`, `inaccuracy`, `mistake`, `missed_win`, `blunder`, `forced`, or `unevaluated`. Side classification totals reconcile strictly to analysed ply counts.
4. **Source Coverage Separation:** `platformLifetimeGames` (when fetched from Chess.com or Lichess) is tracked separately from `totalImportedGames` and `analysedGames`, displaying explicit `analysisCoveragePct`.
5. **Clock Analytics Integrity:** `clockSummary` (`totalTrackedMinutes`, `avgThinkTimeSec`, `timeTroubleErrorRatePct`) populates exclusively when PGN `[%clk H:MM:SS]` annotations exist.
6. **White vs Black Attribution:** Each game records independent `whitePerformance` and `blackPerformance` summaries so White accuracy and blunders never contaminate Black totals and vice versa.
