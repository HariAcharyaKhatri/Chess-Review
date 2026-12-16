# PGN & FEN Round-Trip Specification (Phase 9.5)

**Canonical Modules:** [src/chess/fenUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/fenUtils.ts), [src/chess/pgnParser.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/pgnParser.ts), [src/chess/positionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/positionService.ts), [src/storage/indexedDb.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/storage/indexedDb.ts)

---

## 1. Authoritative FEN Validation (`CR-967`)

Because `chess.js` `validateFen()` accepts illegal chess positions such as adjacent kings or an already-checked opponent king, all FEN validation funnels through `validateLegalFen()` in [src/chess/fenUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/fenUtils.ts):

1. Structural FEN field normalization and placement validation (`validateFen`).
2. Strict piece count verification: **exactly 1 White king (`K`) and 1 Black king (`k`)**.
3. Chebyshev distance check rejecting adjacent kings (`max(|Δfile|, |Δrank|) <= 1`).
4. Turn-legality verification ensuring the non-moving opponent king is not already left in check.
5. Numeric non-negative halfmove clock (`>= 0`) and positive fullmove counter (`>= 1`).

Invalid FENs in `PgnParser.parseGame()`, `PgnParser.fromFen()`, `ImportPage`, and `ReviewPage` reject cleanly with explicit alerts and disable interactive moves/analysis rather than silently falling back to the standard 32-piece starting position (`STANDARD_START_FEN`).

---

## 2. Starting FEN Resolution & Move Numbering (`CR-967`, `CR-968`)

- `GameMetadata` stores `initialFen?: string` when imported from a custom `[FEN]` header or `fromFen()`.
- `resolveGameInitialFen(game, moves)` checks:
  1. Explicit `game.initialFen`,
  2. PGN `[FEN "..."]` header,
  3. First analysed move's `moves[0].fenBefore`.
- **Move Number Offset Rule (`getMoveDisplayMeta()`):**
  - Instead of hardcoding `Math.ceil(ply / 2)`, fullmove number and turn are anchored to `parseFullmoveAndTurnFromFen(initialFen)`:
  - If starting FEN has `turn = 'w'` and `fullmoveNumber = 42`, `ply 1` = `42. <san>` (White), `ply 2` = `42... <san>` (Black).
  - If starting FEN has `turn = 'b'` and `fullmoveNumber = 27`, `ply 1` = `27... <san>` (Black), `ply 2` = `28. <san>` (White).
  - Used consistently across `MoveList.tsx`, `AnalysisGraph.tsx`, `ReviewSummary.tsx`, `ReviewPage.tsx`, `GameReportPage.tsx`, `positionService.ts`, and 8 analytical services.

---

## 3. TimeControl Parsing & Metadata Sanitization (`CR-959`)

- Supports single-stage (`60`, `180+2`, `600+5`, `5400+30`, `40/7200`), multi-stage (`40/7200:1800+30` and legacy seconds-first `7200/40:1800+30`), daily/correspondence (`1/86400`), and missing/unknown (`?`, `-`, `""`) without ever fabricating `blitz`.
- `chess.loadPgn()` auto-populated placeholder headers (`Site: "?"`, `Round: "?"`, `Date: "????.??.??"`) are normalized out so real missing values remain absent (`undefined`) and `applyLibraryMetadataRepair()` protects existing valid Chess.com/Lichess/PGN metadata and logs per-game errors instead of clobbering `timeClass`, `timeControl`, or `round`.

---

## 4. Lossless Annotated PGN Round-Trip (`CR-965`, `CR-966`)

`PositionService.generateAnnotatedPgn()` preserves round-trip fidelity:
1. Retains all original non-empty PGN header tags (`Event`, `Site`, `Date`, `Round`, `White`, `Black`, `Result`, `TimeControl`, `Termination`, etc.) in canonical STR order first, followed by supplementary headers.
2. Automatically adds `[SetUp "1"]` and `[FEN "..."]` whenever `initialFen` differs from `STANDARD_START_FEN` and omits them when standard.
3. Formats movetext with offset move numbers (`42. e4 e5`, `27... Ke7`).
4. Preserves pre-existing non-eval prose comments alongside `[%eval ...]` / `{[quality] ...}` engine annotations while stripping embedded `{`/`}` braces from prose to avoid nested PGN syntax corruption.
5. Synchronizes movetext termination token cleanly with `[Result]` so exported annotated PGNs re-import losslessly through `PgnParser.parseGame()`.
