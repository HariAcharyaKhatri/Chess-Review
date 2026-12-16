# Two-Level Player Directory & Dedicated Profile Architecture

Implemented across `src/pages/PlayerPage.tsx`, `src/components/PlayerIntelligence/PlayerDirectoryView.tsx`, `src/components/PlayerIntelligence/PlayerProfileView.tsx`, `src/components/PlayerIntelligence/PlayerGameHistory.tsx`, `src/components/PlayerIntelligence/PlayerManagementSection.tsx`, and `src/utils/routes.ts`.

## Level 1: Player Directory (`#/player` & `#/players`)
- **Zero Auto-Selection:** Opening **Stats** navigates strictly to `#/player` showing the searchable directory (`Players`), compact filter tabs (`All`, `Online Accounts`, `Followed`, `Bookmarked`, `Recently Viewed`, `Chess.com`, `Lichess`, `PGN / FIDE`), sort selector, pagination (`48` items/page), and `+ Add Player` modal.
- **Performance:** Renders purely lightweight identity records without running `PlayerCareerService.computeCareerAggregate()` or `RadarMetricsService.computeCareerRadar()`.
- **State Preservation:** Search text, active filter, sort selection, and vertical scroll offset persist in `sessionStorage` (`chess_review_directory_state_v1`) when opening a profile and returning via `Back to Players`.

## Level 2: Dedicated Player Profile (`#/player/:playerId` & `#/players/:playerId`)
- Replaces the directory completely (`Back to Players` navigates back cleanly; Browser Back/Forward and full-page refresh preserve the active route).
- **Backward Compatibility:** Legacy deep links such as `#/player?playerId=...&tab=career` and `#/player?username=...` resolve straight into `PlayerProfileView`.
- **Invalid ID Safety:** Non-matching `:playerId` / `?username` renders an explicit **Player Profile Not Found** screen without silently substituting another player.
- **Default Analytical Scope:** Always opens to **`Complete Career`** (`All Time Controls`, no date cap, no latest-N cutoff, all analysed games + retained `summary_only` summaries merged without double-counting).
- **Profile Sections:** `Overview`, `Games`, `Ratings`, `Abilities`, `Progress`, `Openings`, `Endgames`, `Training`, and `Manage` (Housing incremental sync, duplicate merges, aliases, account links, storage retention cleanup, snapshot checkpoints, JSON/CSV exports).
- **Real-Time Sync:** `storageService.subscribe()` refreshes an open dedicated profile automatically when new Stockfish analyses finish, without navigating away or mutating the viewed player.
