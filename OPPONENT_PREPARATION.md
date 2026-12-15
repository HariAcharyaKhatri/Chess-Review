# Opponent Preparation Module (`OpponentPreparationService`)

`OpponentPreparationService` (`src/services/opponentPreparationService.ts`) provides pre-game study and post-game scouting from real public or locally saved games.

## Verified Attribution & Scope
- Retrieves recent public standard chess games from Chess.com or Lichess using existing importers, strictly filtering to games where the queried username matches `white` or `black`.
- Aggregates observed first-move frequencies, White and Black ECO breakdowns, historical score percentages, and observed early mistakes (`>= 100 cp` when Stockfish analyses exist).
- Displays explicit sample-size notices (e.g., preliminary warning when `< 5` games) and notes that historical frequencies describe past choices rather than predicting future moves with certainty.
- Intended strictly for pre-game preparation and post-game review.
