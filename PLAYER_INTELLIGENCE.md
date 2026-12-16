# Chess Review — Player Intelligence & Permanent Profile System (Phase 9)

## Overview
Phase 9 upgrades Chess Review into a permanent, multi-platform player intelligence platform backed by local IndexedDB (v3), transparent statistical attribution, multi-format rating snapshots, and 10-dimension radar profiling.

## Core Modules
- **Types & Data Model:** `src/types/playerIntelligence.ts`
- **Identity Directory & Account Linking:** `src/services/playerIdentityService.ts` (`PlayerIdentityService`)
- **Permanent Analytical Summaries:** `src/services/playerSummaryService.ts` (`PlayerSummaryService`)
- **Career Aggregator:** `src/services/playerCareerService.ts` (`PlayerCareerService`)
- **Incremental Sync & Queue Workflow:** `src/services/incrementalSyncService.ts` (`IncrementalSyncService`)
- **Radar Metric Engine & UI:** `src/services/radarMetricsService.ts` (`RadarMetricsService`), `src/components/RadarChart/RadarChart.tsx`
- **User Interfaces:**
  - Single-Game Intelligence Dashboard + Single-Game Radar: `src/pages/GameReportPage.tsx`
  - Player Directory, All-Format Ratings & Career Analytics: `src/pages/PlayerPage.tsx` (`PlayerDirectoryPanel`, `CareerAnalyticsPanel`)
  - Period/Snapshot & Player-vs-Player Comparisons: `src/pages/ComparePage.tsx`

## Identity & Provenance Integrity Rules
- Platform identities (`chesscom`, `lichess`, `fide`, `pgn_upload`, `local`) use canonical keys separated by platform/account ID (`chesscom:id_<player_id>`, `lichess:id_<id>`, `fide:<fideId>`).
- Accounts with identical names across Chess.com, Lichess, or FIDE are **never** automatically merged; users explicitly link or unlink verified accounts via `PlayerIdentityService.linkAccounts()`.
- Username renames append prior handles to `usernameHistory` without splitting analytical career history.
- Ratings from Chess.com (`bullet`, `blitz`, `rapid`, `daily`, `chess960_daily`, `tactics`), Lichess (`ultraBullet`, `bullet`, `blitz`, `rapid`, `classical`, `correspondence`, `chess960`, `puzzle`), and reported FIDE ratings remain strictly separated and are never averaged into a fabricated unified Elo.
