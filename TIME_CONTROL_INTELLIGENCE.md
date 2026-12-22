# Time Control Intelligence

- **Filter Before Limit**: `ChessComImporter.fetchGamesDetailed()` and `IncrementalSyncService.synchronizePlayer()` filter by selected `TimeClass` values *before* applying the requested game count limit, continuing across reverse-chronological archives until the limit is met or history ends.
- **Layered Duplicate Prevention**: `src/services/gameDeduplicationService.ts` checks (1) `platform + sourceGameId`, (2) normalized canonical URL, and (3) composite metadata + start FEN + normalized moves fingerprint — never falsely merging distinct games with identical moves.
- **Compare Formats (`#/compare-formats`)**: Side-by-side table of Games, Analysed, Win Rate, Accuracy, ACPL, Blunders/Game, Opening/Middlegame/Endgame Accuracy across Bullet, Blitz, Rapid, Classical, Daily, and Correspondence using strictly personal moves.
