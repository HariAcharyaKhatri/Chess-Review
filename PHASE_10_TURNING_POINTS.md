# Phase 10 — Turning Points: Professional Chess Review Studio

## 1. Product Objective

Review Studio is redesigned around one core question:

**"Where did the game turn, and what should I have played?"**

Instead of opening an analysed game on starting ply `0` with evaluation stats above a long checklist of generic widgets, Review Studio immediately highlights the most consequential valid turning point, positions the board **before that move**, displays the played mistake versus the engine's recommended move with visual arrows, and guides the player cleanly through **Played Move** vs **Better Move** exploration.

Existing workflows — `Moves`, `Report`, `Human` (Maia-3), `Openings`, and `Drills` — remain preserved in dedicated Review Studio tabs alongside all other pages (`Home`, `Import`, `Analyse`, `Live`, `Stats`, `Compare`, `Settings`).

---

## 2. Turning-Point Detection & Ranking (`src/chess/turningPointSelector.ts`)

### Qualification Filtering
`analyzeTurningPoints(game, result, coachLevel)` deterministically inspects evaluated moves and excludes non-mistakes before ranking:
- Excludes unevaluated positions (`isEvaluated === false`) or invalid/non-finite scores.
- Excludes forced single-move decisions (`isForced === true`).
- Excludes `best`, `brilliant`, `great`, `book`, and `forced` moves, as well as low-CPL noise (`centipawnLoss < 25` with `< 4%` probability drop).
- Excludes duplicates where `playedUci` equals normalized `bestUci` or `playedSan === bestSan`.
- Qualifies genuine `blunder`, `missed_win`, `mistake` moves and meaningful `inaccuracy` turns (`>= 6.5%` expected-score drop or `>= 55` cp loss).

### Practical Impact Ranking & Deduplication
- Ranks candidates by practical competitive swing (probability drop weighed ahead of raw centipawn drops in already dead-lost positions such as `-9.5 -> -14.0`).
- Weights outcome reversals (`winning -> equal/lost` or `equal -> lost`), missed checkmates, and allowed checkmates so the top pivotal break ranks as Card `01`.
- Suppresses adjacent same-side tactical cascade repeats (`<= 2` plies apart unless carrying significant fresh swing) when distinct earlier or later turning points exist, while preserving all qualifying chronological mistakes for sequential navigation.

### Featured Cards vs Complete Navigation
- **Featured Cards (`up to 3`)**: Card `01` highlights `Biggest Turning Point`; Cards `02` and `03` surface secondary turning points without padding clean games with harmless moves.
- **Chronological Mistake Navigation (`allMistakes`)**: Orders every qualifying mistake chronologically (`ply` ascending) for `Previous Mistake` / `Next Mistake` progression and optional `Show all N mistakes` inspection.

---

## 3. Probability & Perspective Integrity

- **Mover-Aligned Polarity**: Evaluations are normalized to White's perspective in storage and converted to the moving side (`White` or `Black`) before computing probability loss, keeping blunder deltas positive from the mistaking player's side regardless of board flip orientation.
- **Honest WDL vs Expected Score Separation**:
  - When both pre-move and post-move genuine Stockfish/terminal WDL probabilities are available, the card displays **`Win probability`** (or **`Score probability`** using `W + 0.5*D` when a draw collapses into a loss) and renders `W/D/B` in `MoveComparison`.
  - When WDL is absent (`undefined` or `unavailable`), cards explicitly label logistic centipawn values as **`Expected score`**, never fabricating or mislabeling WDL probabilities.
  - When neither exists, cards fall back to **`Evaluation`** (`evalBefore → evalAfter`).
- **Evaluation Timeline (`src/components/AnalysisGraph/AnalysisGraph.tsx`)**: Removed legacy hardcoded `20% / 65% / 15%` ply-0 starting WDL defaults; ply `0` derives exclusively from `moves[0].wdlBefore` when present, disabling the `WDL` toggle cleanly when engine WDL data is absent.

---

## 4. Pre-Move Comparison, Continuations & Empty States

- **Pre-Move Landing & Deep-Link Preservation (`src/pages/ReviewPage.tsx`)**:
  - Normal opening of an analysed game lands at `topTurningPoint.preMovePly` (`Before Move`), showing the restrained red/rose error arrow (`playedUci`) and green recommended arrow (`bestUci`).
  - Explicit `?ply=...`, `?source=drill`, `?source=skill`, `?source=theory`, and `?tab=opening` routes never get overridden by automatic turning-point landing.
- **Interactive Modes (`src/components/Review/MoveComparison.tsx`)**:
  - **Before Move**: Pre-move FEN, dual comparison arrows, pre-move evaluation/WDL.
  - **Played Move**: Advances to post-move ply `tp.ply` and lets users step along actual game continuations without mutating the saved game.
  - **Better Move**: Runs an ephemeral variation built cleanly by `buildValidatedContinuation(fenBefore, pv, ...)` using `chess.js` (handling castling `O-O`/`O-O-O`, en passant, promotions/underpromotions, check/checkmate, custom FENs, and Black-to-move move numbering) **without** spawning automatic background Stockfish searches or altering IndexedDB PGNs. Offers an explicit manual `Analyse Deeper` button only if full PV lines were not cached.
  - **Reset Position**: Returns cleanly to `Before Move` while preserving user-drawn manual arrows/highlights.
- **Keyboard Controls**: `N` (next mistake), `P` (previous mistake), `Escape` (reset comparison / exit variation), `ArrowLeft`/`ArrowRight` (move navigation), `F` (flip board) — guarded so typing inside inputs, selects, textareas, or editable elements never triggers shortcuts.
- **Clean Empty States (`src/components/Review/TurningPointsPanel.tsx`)**: Explicitly handles unanalysed games, live analysis progress, clean low-mistake games (`No major turning points detected.`), single-mistake games (`1` card only), ongoing (`*`) provisional games, `1`-move insufficient data, and custom 0-move FEN positions.
