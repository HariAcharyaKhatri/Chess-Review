# Backup, Preview & Restore Safety Architecture (Phase 9.5)

**Primary Modules:** [src/storage/indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts), [src/pages/SettingsPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/SettingsPage.tsx), [src/pages/ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx)

---

## 1. Explicit Non-Mutating Backup Restore Flow (`CR-952`)

Boolean confirmation dialogs (`window.confirm`) cannot safely distinguish three distinct intents (**Merge**, **Replace**, **Cancel**). Phase 9.5 replaces implicit confirmation with a read-only inspection pipeline and atomic execution engine:

1. **Read-Only Preflight (`storageService.previewBackupData(jsonString)`):**
   - Validates JSON structure without writing to IndexedDB or `localStorage`.
   - Computes `BackupPreviewSummary`: schema version, `exportedAt`, record counts (`games`, `analysisResults`, `playerIdentities`, `gameSummaries`, SRS training progress counts), conflict summary (`duplicateGamesCount`, `conflictingResultsCount`, `conflictingIdentitiesCount`), `sanitizedSettings`, `settingsConflicts`, and non-fatal `warnings`.
   - `sanitizeBackupSettings()` restricts imported settings strictly to validated allowlisted keys and bounds (`depth` `6..22`, `threads` `1..8`, `hashMb` `16..512`, `movetimeMs`, `multipv`, valid themes, valid accuracy modes).
2. **Three-Action Accessible Dialog (`SettingsPage.tsx`):**
   - Displays summary metrics and conflicts (`role="dialog"`, `aria-modal="true"`, `aria-labelledby="backup-restore-modal-title"`).
   - **Cancel / Close / Backdrop Click / Capture-Phase `Escape`:** Clears `pendingBackupRestore` and invokes `handleCancelBackupRestore()`, guaranteeing **zero database or storage writes**. `autoFocus` targets `Close`, and capture-phase `keydown` with `pendingBackupRestoreRef` prevents post-paint listener races.
   - **Merge Backup:** Invokes `importData(rawJson, 'merge')`.
   - **Replace Existing Data:** Opens a dedicated secondary destructive confirmation step displaying a `"Download Current Backup First"` safety shortcut before allowing `"Confirm Replace All Data"` (`importData(rawJson, 'replace')`).
3. **Atomic Multi-Store IndexedDB Transaction & `localStorage` Rollback (`importData`):**
   - Validates all arrays and records in memory **before** starting any write transaction (`requires mode === 'merge' || mode === 'replace'`).
   - Executes a single `readwrite` IndexedDB transaction across all 12 stores (`games`, `analysisResults`, `playerIdentities`, `ratingSnapshots`, `gameSummaries`, `profileSnapshots`, `syncCheckpoints`, `sessions`, `liveBroadcasts`, `settings`, `benchmarks`, `playerProfiles`). On error, aborts the IndexedDB transaction (`tx.abort?.()`).
   - Snapshots all localStorage SRS/appearance keys prior to mutation and updates them strictly after `await tx.done`, rolling back localStorage snapshots if any step throws.
4. **Initial Settings Hydration Race Protection (`SettingsPage.tsx`):**
   - Tracks `userDirtyRef` and `settingsLoaded` (`data-settings-loaded`) so async IndexedDB loading cannot overwrite edits typed right after page mount unless explicitly forced after a completed Restore/Clear operation.

---

## 2. Read-Only PGN & FEN Import Preview (`CR-953`)

- In [ImportPage.tsx](file:///d:/HARI%20KHATRI/Chess%20Review/src/pages/ImportPage.tsx), pasting PGNs, uploading `.pgn` files, entering a FEN position, or clicking `Sample Game` populates local preview state (`pendingPreviewGames`, `selectedPendingIds`) without calling `saveGamesIdempotent()`.
- Users explicitly inspect `Preview (Not Yet Saved)`, toggle game selection (`Select All` / `Clear Selection`), and either:
  - Click `Cancel Preview` (0 database writes),
  - Click `Import Selected (N)` (persists only checked games),
  - Click `Import & Analyse Selected (N)` or direct `Quick (d10)` / `Analyse Game (d12)` / `Deep (d15)`.
