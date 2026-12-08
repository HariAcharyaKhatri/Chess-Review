# Performance Rating Estimation Methodology

Chess Review distinguishes clearly between **experimental single-game heuristics** and **official multi-game Tournament Performance Ratings (TPR)**.

## 1. Single-Game Experimental Performance Band
A single chess game has far too few independent observations to measure an official FIDE or online Elo rating accurately. Chess Review communicates that honestly:

- **Minimum Sample Guard (`MIN_MOVES_FOR_PERF = 10`):**
  - `AccuracyService.estimatePerformanceRatingDetails` counts `evaluatedNonForcedMoves` (moves with a valid `null`-free engine evaluation that had >1 legal move).
  - If `< 10` non-forced evaluated moves exist for a player (e.g., short miniatures, opening traps, or incomplete games), the system sets `sufficientData: false`, `rating: null`, and displays `"Insufficient data"` / `"Insufficient data for performance estimation."`.
- **Confidence Range:**
  - When `>= 10` qualifying moves exist, an empirical curve maps `(accuracy, acpl, opponentElo)` to a point estimate plus an inverse-sqrt-N uncertainty spread (`~240` Elo at N=10 shrinking to `~120` Elo at N>=40), rendered explicitly as `~2740 (2610–2870)` with an experimental disclosure tooltip (`isExperimental: true`).

## 2. True FIDE Multi-Game Tournament Performance Rating (TPR)
For multi-game samples where opponent Elo ratings are known, `AccuracyService.calculateTournamentPerformanceRating` computes the genuine logistic inverse formula:

```text
R_p = R_opp_avg - 400 * log10(1 / p - 1)
```

where `p = totalScore / gamesCount`, clipped at `+800` for `100%` scores and `-800` for `0%` scores. Unrated opponents are excluded from `R_opp_avg`, and `< 3` rated games include an explicit small-sample warning.
