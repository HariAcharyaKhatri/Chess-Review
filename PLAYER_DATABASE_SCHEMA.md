# Permanent Player Database Schema (`DB_VERSION = 3`)

Managed by `StorageService` in `src/storage/indexedDb.ts` using browser-local IndexedDB (`chess_player_analytics_db`, `DB_VERSION = 3`). Migrating from v1/v2 preserves all existing games, analyses, sessions, benchmarks, and settings without data loss.

## Object Stores

| Store Name | Key Path | Indexes | Purpose |
| :--- | :--- | :--- | :--- |
| `games` | `id` | `by-date`, `by-platform`, `by-white`, `by-black` | Raw imported PGNs & parsed `GameMetadata` (optional retention). |
| `analysisResults` | `gameId` | `by-date` | Full per-ply `MoveAnalysis` evaluations and PVs (optional retention). |
| `gameSummaries` | `gameId` | `by-date`, `by-platform`, `by-white`, `by-black` | Permanent lightweight `GameAnalysisSummary` records surviving raw PGN deletion (`summary_only`). |
| `playerIdentities` | `playerId` | `by-username`, `by-platform` | Stable per-platform identity records, username aliases, linked account IDs, follow/bookmark flags, current ratings. |
| `ratingSnapshots` | `id` | `by-player`, `by-date` | Timestamped official API rating captures (`chesscom`, `lichess`, `fide`). |
| `profileSnapshots` | `id` | `by-player`, `by-date` | Immutable historical `ProfileSnapshot` checkpoints (aggregated career stats + 10-dimension radar) for longitudinal comparisons. |
| `syncCheckpoints` | `playerId` | — | Incremental profile sync progress, newest synced epoch, and pending analysis IDs for pause/resume. |
| `liveBroadcasts` | `id` | — | Saved tournament broadcasts (`LiveEvent`) for spectator monitoring. |
| `sessions` | `id` | `by-date`, `by-status` | Batch analysis session state. |
| `benchmarks` | `date` | — | Local NPS / device capability benchmarks. |
| `settings` | (out-of-line) | — | Engine configuration, retention defaults, fair-play participant username. |

## Backup Format Compatibility
- `exportAllData()` produces version `4` JSON backups containing all raw stores, permanent v3 intelligence stores, puzzle SM-2 SRS progress, and opening repertoires/mastery.
- `importData()` supports versions 1–4 cleanly in both `merge` and `replace` modes and backfills missing `gameSummaries` via `migrateExistingResultsToSummaries()`.
