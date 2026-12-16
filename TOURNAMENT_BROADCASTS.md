# Tournament Broadcasts & Finalization Protocol

Implemented in `src/services/liveProvidersService.ts`, `src/services/liveSpectatorService.ts`, and `src/pages/LiveChessPage.tsx`.

## Multi-Board Tournament Workflow
- **Directory Tabs:** Separates genuinely `Active`, `Upcoming`, `Completed`, and locally `Saved` broadcasts (`liveBroadcasts` IndexedDB store). Links to official external tournament standings (`standingsUrl`) when published by the organizer.
- **Resource Discipline:** Displays all tournament round boards with pairings, titles, ratings, live clocks, and result badges (`*`, `1-0`, `0-1`, `1/2-1/2`) while executing Stockfish evaluation strictly on the selected active spectator board by default.

## Validation, Corrections, Takebacks & Finalization
- **History Reconciliation (`reconcileMoveHistory`):**
  - Validates every move sequentially via `chess.js`. Illegal or corrupted updates are rejected without mutating the canonical board.
  - Identical move histories (`unchanged`) do not re-trigger analysis.
  - Extensions (`extension`) keep 100% of cached `evalByFen` evaluations intact.
  - Broadcast corrections or takebacks (`correction_or_takeback`) identify exact `divergencePly`, invalidate cached evaluations strictly at `ply >= divergencePly`, and retain the valid prefix.
- **Game Finalization (`finalizeLiveGame`):**
  - Rejects any ongoing (`*`) game so unfinished games are never counted toward lifetime records.
  - Upon verified completion (`1-0`, `0-1`, `1/2-1/2`), saves idempotently to `games`, `analysisResults`, and `gameSummaries` (keyed by `live_<gameId>`) so repeated finalization never inflates career counts.
