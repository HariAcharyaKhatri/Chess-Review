# Chess Review — Player Intelligence & Permanent Profile System (Phases 9 – 9.2)

## Overview
Chess Review provides a permanent, multi-platform player intelligence platform backed by local IndexedDB (v3), unified summary-level statistical aggregation, multi-format rating snapshots, immutable before/after career comparisons, and responsive 12-dimension filled spider-web radar profiling.

## Core Modules
- **Types & Data Model:** `src/types/playerIntelligence.ts`
- **Identity Directory & Account Linking:** `src/services/playerIdentityService.ts` (`PlayerIdentityService`, including manual `suggestPossibleDuplicates()` + `mergeIdentitiesSafely()`)
- **Permanent Analytical Summaries:** `src/services/playerSummaryService.ts` (`PlayerSummaryService`)
- **Career Aggregator:** `src/services/playerCareerService.ts` (`PlayerCareerService.computeCareerAggregate()`)
- **Incremental Sync & Queue Workflow:** `src/services/incrementalSyncService.ts` (`IncrementalSyncService`), plus `storageService` live pub/sub synchronization (`onGameAnalysisUpdated`)
- **Radar Metric Engine & Geometry:** `src/services/radarMetricsService.ts` (`RadarMetricsService`), `src/components/RadarChart/radarGeometry.ts`, `src/components/RadarChart/RadarChart.tsx`
- **User Interfaces:**
  - Review Studio Compact Skill Radar: `src/pages/ReviewPage.tsx`
  - Single-Game Intelligence Dashboard + Single-Game Radar: `src/pages/GameReportPage.tsx`
  - Batch Analysis Intelligence & Multi-Participant Radar: `src/components/BatchIntelligence/BatchReportDashboard.tsx`
  - Player Directory, All-Format Ratings, Event Filters & Career Analytics: `src/pages/PlayerPage.tsx` (`PlayerDirectoryPanel`, `CareerAnalyticsPanel`)
  - Multi-Player (up to 5) & Snapshot / Before-vs-After Comparisons: `src/pages/ComparePage.tsx`

## Identity & Provenance Integrity Rules
- Platform identities (`chesscom`, `lichess`, `fide`, `pgn_upload`, `local`) use canonical keys separated by platform/account ID (`chesscom:id_<player_id>`, `lichess:id_<id>`, `fide:<fideId>`).
- Accounts with identical names across Chess.com, Lichess, or FIDE are **never** automatically merged; users explicitly review duplicate suggestions or link/unlink verified accounts via `PlayerIdentityService.linkAccounts()` / `mergeIdentitiesSafely()`.
- Username renames append prior handles to `usernameHistory` without splitting analytical career history.
- Ratings from Chess.com (`bullet`, `blitz`, `rapid`, `daily`, `chess960_daily`, `tactics`), Lichess (`ultraBullet`, `bullet`, `blitz`, `rapid`, `classical`, `correspondence`, `chess960`, `puzzle`), and reported FIDE ratings remain strictly separated and are never averaged into a fabricated unified Elo.
- Profile statistics on `PlayerPage.tsx` (`Wins + Draws + Losses = Completed Games`, accuracy, ACPL, mistakes/blunders per game) derive from a single `PlayerCareerService.computeCareerAggregate()` scope using immutable `GameAnalysisSummary` records so totals reconcile even when raw PGNs are pruned, and users can scope profiles by All Career Games, Tournament/Event (`WCC 2026 Championship`, etc.), Color, or Time Class.
