# Game Identity, Compatibility & Outcome Rules (Phase 9.5)

**Canonical Modules:** [src/chess/gameCompatibility.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameCompatibility.ts), [src/chess/gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts), [src/storage/indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts)

---

## 1. Ongoing Game Compatibility Guard (`CR-964`)

Updating an ongoing (`*`) game with an unrelated PGN must never overwrite saved games or discard compatible evaluations. All updates routed through `storageService.updateOngoingGame()` are guarded by `validateOngoingGameUpdate()` (`pgnParser.checkOngoingExtension` delegates to the same rule engine):

| Check | Behavior & Failure Condition |
| :--- | :--- |
| **Syntax & Legality** | Parses candidate PGN safely (`utf8` BOM stripped, adjacent comments normalized); invalid PGNs reject immediately with zero mutation. |
| **Source ID & URL** | Rejects mismatch when both records contain distinct `sourceGameId` or `url` values. |
| **Starting Position & Variant** | Rejects mismatched starting `initialFen` placement/turn/castling/EP/fullmove or Chess variant (e.g., Standard vs Chess960). |
| **Player Identities** | Rejects non-placeholder player name mismatches on White or Black (`White player mismatch`, `Black player mismatch`). |
| **Move Sequence Prefix** | Compares existing UCI move sequence against incoming moves: reports exact divergence ply and moves (`Move sequence diverges at ply K...`), rejecting shorter sequences unless explicit `{ allowBroadcastCorrection: true }` is passed by `LiveSpectatorService` on verified broadcast takebacks. |
| **Result Transition** | Prevents finalized games from reverting backwards to `*`. |

When incompatible:
- `storageService.updateOngoingGame()` throws `IncompatibleGameUpdateError` before any IndexedDB write.
- `ReviewPage` keeps the existing game intact inside the `"Update Ongoing PGN"` modal, renders all bulleted incompatibility reasons in `role="alert"`, and offers `"Import as Separate Game"` to import the unrelated PGN under a new `GameMetadata` ID instead of corrupting the current game.

---

## 2. Batch Compare Routing & Player Preservation (`CR-962`)

- `buildCompareRoute()` serializes player names via repeated query keys (`params.append('player', name)`) instead of comma-joined strings, preventing names such as `"Sindarov, Javokhir"` from splitting on commas during URL decoding.
- `BatchReportDashboard` passes `sessionId`, `scope: 'batch'`, `mode: 'players'`, and participant names directly to `ComparePage`, which scopes analytics strictly to that batch when active (`compareScope === 'batch'`).

---

## 3. Side Outcomes, Match Score & Minimum Decision Thresholds (`CR-958`, `CR-960`, `CR-963`, `CR-970`)

Centralized in [src/chess/gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts):

- `getPlayerOutcome(result, side)`: Maps `1-0`, `0-1`, `1/2-1/2`, `*`, and unknown results unambiguously to per-side outcomes (`Winner (1-0)` / `Loss (1-0)`, `Loss (0-1)` / `Winner (0-1)`, `Draw (1/2-1/2)`, `Ongoing (*)`). Eliminates missing loser badges (`CR-960`) and mutually contradictory Finished+Ongoing UI banners (`CR-963`).
- `computeMatchScore(outcomes)`: Includes strictly finished games (`1-0`, `0-1`, `1/2-1/2`) in points and denominator so ongoing (`*`) games never deflate or dilute finished match scores (`CR-958`). `playerAnalytics.ts` similarly avoids counting `*` as a draw.
- `formatEstimatedDuration(seconds)`: Clean single-unit / minute+second formatting eliminating `"~1 min (5s)"` contradictions (`CR-958`).
- `evaluatePerformanceTier(accuracy, evaluatedMoveCount)`: Requires `evaluatedMoveCount >= 10` (`MIN_MOVES_FOR_PERFORMANCE_BADGE`) before displaying tier labels (`Grandmaster Standard`, `Master Standard`, etc.), surfacing `"Insufficient data (N move/moves)"` on short excerpts (`CR-970`).
