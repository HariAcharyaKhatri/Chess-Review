# Personal Opening Repertoire Architecture

`RepertoireService` (`src/services/repertoireService.ts`) stores named White and Black opening repertoires indexed by normalized position FEN (`fenKey`) so transpositions naturally share candidate decisions.

## Data Integrity & Capabilities
- **Multi-Repertoire Management:** Create, rename, duplicate, archive, and delete repertoires cleanly.
- **Branching & Tagging:** Store primary (`main`), `alternative`, `experimental`, `needs_study`, and `avoid` candidate moves along with position notes.
- **PGN Round-Trip:** Import PGN lines directly into any repertoire and export complete repertoires as valid PGN with `{comments}` and `(variations)`.
- **Backup & Restore:** Integrated into `IndexedDB` v3 JSON export/import (`src/storage/indexedDb.ts`) so repertoires and mastery data survive backups and restores without overwriting existing user data.
