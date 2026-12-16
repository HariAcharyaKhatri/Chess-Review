# Data Retention, Incremental Sync & Repository Architecture

Implemented in `src/storage/indexedDb.ts`, `src/services/incrementalSyncService.ts`, and `src/pages/SettingsPage.tsx`.

## Three Retention Modes
1. **Full Game (`full`):** Persists raw PGN (`games`), detailed move evaluations (`analysisResults`), and permanent `GameAnalysisSummary` (`gameSummaries`).
2. **Summary Only (`summary_only`):** Deletes raw PGN and per-move analysis arrays while retaining `GameAnalysisSummary` (ratings, accuracy sums, total CPL, median CPL, all 12 move classification counts, openings, clocks, and methodology metadata). Deleting raw PGNs via **"Free Raw PGNs (Keep Summaries)"** or per-report **"Free Raw PGN (Keep Summary)"** switches existing games to `summary_only` cleanly; permanently deleting a game (`deleteGame`) removes both raw records and its summary contribution.
3. **Temporary (`temporary`):** Skips persistent writes cleanly during exploratory sessions.

## Incremental Sync Checkpoints (`IncrementalSyncService`)
- Resolves stable player identity -> refreshes public ratings snapshot -> fetches requested window (`Latest 10/50/100/500`, `Since Last Sync`, `Full History`, or custom date/format filters) -> saves new games idempotently -> diffs against both `analysisResults` and `gameSummaries` so only unanalysed games enter `analysisQueue` -> supports pause, resume, and cancel via `SynchronizationCheckpoint`.

## Local Storage Boundary & Cloud Readiness
- `localStorageRepository` (`kind: 'indexeddb_local'`, `supportsCrossDeviceSync: false`) explicitly states that IndexedDB lives strictly in the active browser profile and does not automatically sync across devices. Use v4 JSON/CSV exports in Settings or Player Directory to transfer or back up full profiles safely without exposing any cloud credentials in client bundles.
