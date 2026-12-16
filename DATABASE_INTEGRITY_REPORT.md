# Database Integrity, Retention & Recovery Report (Phase 9.4)

**Storage Engine:** Browser IndexedDB `chess_player_analytics_db` (`DB_VERSION = 3`, `idb@8.0.0`) + `localStorage` SRS/UI preferences ([src/storage/indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts)).

---

## 1. Object Stores & Schema Continuity

| Store | Primary Key | Indexes | Purpose |
| :--- | :--- | :--- | :--- |
| `games` | `id` | `by-date`, `by-platform`, `by-white`, `by-black` | Raw imported PGN metadata & moves |
| `analysisResults` | `gameId` | `by-date` | Move-by-move Stockfish 19 evaluations, WDL, PV & metadata |
| `gameSummaries` | `gameId` | `by-date`, `by-platform`, `by-white`, `by-black` | Compact permanent player intelligence summaries (`retained` across PGN cleanup) |
| `playerIdentities` | `playerId` | `by-username`, `by-platform` | Stable canonical identities (Chess.com UUID / Lichess username / FIDE ID / PGN) |
| `ratingSnapshots` | `id` | `by-player`, `by-date` | Timestamped official/platform rating snapshots |
| `profileSnapshots` | `id` | `by-player`, `by-date` | Before-vs-after career progression checkpoints |
| `sessions` | `id` | `by-date`, `by-status` | Pause/resume analysis session state |
| `syncCheckpoints` | `playerId` | — | Incremental Chess.com / Lichess sync watermarks |
| `liveBroadcasts` | `id` | — | Cached Lichess broadcast directory metadata |
| `benchmarks`, `settings`, `playerProfiles` | `date` / custom / `username` | — | Device speed tests, persistent settings & legacy v1 cache |

---

## 2. Integrity Guarantees Implemented in Phase 9.4

1. **Non-Destructive Integrity Scanner (`storageService.auditDatabaseIntegrity()`):**
   - Inspects `games`, `analysisResults`, `gameSummaries`, `playerIdentities`, and `ratingSnapshots` without mutating any user record.
   - Flags 6 anomaly classes:
     - `orphanedAnalysisResults` (analysis row whose `games` record is missing without a matching summary),
     - `missingSummaries` (analysed game missing its permanent `GameAnalysisSummary`),
     - `inconsistentRetentionSummaries` (summary flagged `retentionMode: 'full'` or `hasRawPgn: true` when raw PGN or analysis was pruned),
     - `missingIdentityIds` (summary `whitePlayerId` / `blackPlayerId` pointing to a deleted identity),
     - `nonFiniteMetrics` (`NaN` / `Infinity` accuracy values),
     - `staleIdentityCounts` (`summaryCount` mismatch against actual summary rows).
2. **Non-Destructive Repair & Reconciliation (`storageService.repairDatabaseIntegrity({ dryRun })`):**
   - Never deletes user games, analyses, or identities.
   - Sanitizes non-finite metrics (`NaN` -> `null`), backfills missing `GameAnalysisSummary` rows via `PlayerSummaryService.buildSummary()`, reconciles pruned `summary_only` flags, recreates missing `PlayerIdentity` stubs from summary metadata, and updates `summaryCount` / `analysedGameCount` accurately.
   - Supports `{ dryRun: true }` for non-mutating inspection prior to applying repairs.
3. **Identity Cache Optimization:**
   - Replaced per-game full-table `db.getAll('playerIdentities')` scans inside `saveAnalysisResult()` with an in-memory cache (`identityListCache`) synchronized on `savePlayerIdentity`, `deletePlayerIdentity`, `importData`, and `clearAllData`.

---

## 3. Verification Results

- **Unit & Corruption Recovery Tests ([tests/phase9_4RegressionAndIntegrity.test.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/tests/phase9_4RegressionAndIntegrity.test.tsx)):**
  - Verified all 6 injected DB anomalies are caught by `auditDatabaseIntegrity()`.
  - Verified `repairDatabaseIntegrity({ dryRun: true })` leaves stores untouched.
  - Verified `repairDatabaseIntegrity({ dryRun: false })` backfills `1` missing summary, reconciles `1` stale retention flag, recreates `1` missing identity, sanitizes non-finite metrics, and reconciles `2` identity counters with **zero deletions**.
- **Backup Export/Import Roundtrip (`chess_analytics_backup_YYYY-MM-DD.json`):** Verified clean JSON download & schema-validated `merge`/`replace` restore in Playwright E2E Test 4.
- **Scale Verification:** Validated in Chromium up to **10,000 `GameAnalysisSummary` records** (`440 ms` bulk write, `481 ms` bulk read, `18 ms` directory view, `70.4 MB` JS heap).

---

## 4. Phase 9.5 Transactional Backup Safety & Ongoing Game Integrity

1. **Read-Only Backup Preview & Atomic Multi-Store Restore (`CR-952`):**
   - Added `storageService.previewBackupData()` and `sanitizeBackupSettings()` in [indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts) so inspecting backup files never mutates IndexedDB or `localStorage`.
   - Hardened `importData(jsonString, mode)` to accept strictly `'merge' | 'replace'`, preflight-validate backup schema/records in memory, execute one atomic multi-store transaction across all 12 IndexedDB stores (`tx.abort?.()` on error), and snapshot/restore `localStorage` state strictly after `await tx.done`.
   - Replaced `window.confirm` in [SettingsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/SettingsPage.tsx) with a 3-action accessible modal (`Cancel`, `Merge Backup`, and two-step `Replace Existing Data`), plus capture-phase `Escape` and initial IDB hydration dirtiness guards (`userDirtyRef`, `data-settings-loaded`). See [BACKUP_RESTORE_SAFETY.md](file:///d:/HARI%20KHATRI/Chess%20Review/BACKUP_RESTORE_SAFETY.md).
2. **Ongoing Game Compatibility Validation (`CR-964`):**
   - Guarded `storageService.updateOngoingGame()` with `validateOngoingGameUpdate()` ([src/chess/gameCompatibility.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameCompatibility.ts)), throwing `IncompatibleGameUpdateError` when `sourceGameId`, `url`, starting FEN, variant, player names, or move prefix diverge (with explicit `{ allowBroadcastCorrection: true }` opt-in only for verified live broadcast takebacks in `LiveSpectatorService`). See [GAME_IDENTITY_AND_UPDATE_RULES.md](file:///d:/HARI%20KHATRI/Chess%20Review/GAME_IDENTITY_AND_UPDATE_RULES.md).
3. **Read-Only PGN/FEN Import Staging & Safe Metadata Repair (`CR-953`, `CR-959`):**
   - Decoupled PGN/FEN previewing in [ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx) (`pendingPreviewGames`) from IndexedDB persistence until explicit `Import Selected` or review launch.
   - Hardened `applyLibraryMetadataRepair()` against `'?'` PGN placeholders, malformed per-game PGNs, and authoritative Chess.com/Lichess time controls.
