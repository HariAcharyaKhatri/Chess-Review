# Performance Rating Estimation Methodology

Chess Review distinguishes clearly between **experimental single-game empirical estimates** and **official multi-game Tournament Performance Ratings (TPR)**.

## 1. Single-Game Empirical Performance Band (`empirical_move_quality_v4`)
A single chess game has wide variance and depends heavily on time control, opening complexity, and rating pool inflation. Chess Review communicates this transparently:

- **Minimum Sample Guard (`MIN_MOVES_FOR_PERF = 10`):**
  - `AccuracyService.estimatePerformanceRatingDetails` ([src/chess/accuracyCore.mjs](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/accuracyCore.mjs)) counts `evaluatedNonForcedMoves` (moves with a valid `null`-free engine evaluation and >1 legal move).
  - If `< 10` non-forced evaluated moves exist for a player, it returns `sufficientData: false`, `rating: null`, and `"Insufficient data"`.
- **Empirical Calibration (`280` Real Rated Games, `n = 560` Samples):**
  - Fitted by OLS linear regression on `n = 336` training player-game samples evaluated by Native Stockfish 19 NNUE (`Depth 10`, unfabricated Lichess, Chess.com, and FIDE Classical/Rapid/Blitz/Bullet games) using bounded move accuracy and `ln(1 + ACPL)`, plus optional opponent rating conditioning when present:
    - `standard` mode: `1551.39 + 19.18 * accuracy - 347.09 * ln(1 + acpl)`
    - `balanced` / `lichess` mode: `2036.08 + 13.95 * accuracy - 329.38 * ln(1 + acpl)`
  - Held-out Validation (`n = 224` unseen player-game samples, `benchmarks/phase9_4-calibration-280games.json`):
    - **Move-quality only (no opponent rating):** MAE `498.3` Elo, Median AE `430.5` Elo, RMSE `614.3` Elo, signed bias `-2.6` Elo (`r = 0.689`).
    - **Conditioned with opponent rating (`0.65 * intrinsic + 0.35 * adjustedOpp`):** MAE `341.3` Elo, Median AE `335.0` Elo, RMSE `418.5` Elo, signed bias `+18.4` Elo (`r = 0.900`).
  - **Honest Uncertainty Band:** Spread scales inversely with `sqrt(N)` (`clamp(180, 360, round(1150 / sqrt(N)))`) and always carries `isExperimental: true` (it is not an official rating or FIDE norm).

## 2. True FIDE Multi-Game Tournament Performance Rating (TPR)
For multi-game samples where opponent Elo ratings are known, `AccuracyService.calculateTournamentPerformanceRating` computes the genuine logistic inverse formula:

```text
R_p = R_opp_avg - 400 * log10(1 / p - 1)
```

where `p = totalScore / gamesCount`, clipped at `+800` for `100%` scores and `-800` for `0%` scores. Unrated opponents are excluded from `R_opp_avg`, and `< 3` rated games include an explicit small-sample warning. Platform ratings (Chess.com, Lichess, FIDE OTB) are never pooled into a synthetic cross-platform Elo.
