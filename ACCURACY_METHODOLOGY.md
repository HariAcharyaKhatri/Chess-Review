# Accuracy & Win-Probability Methodology

Chess Review computes single-move accuracy and aggregate game accuracy transparently from Stockfish NNUE centipawn/mate evaluations normalized strictly to White's perspective.

## 1. Centipawn -> Win Probability Conversion
Following Lichess's open winning-chance calibration (`WinPercent.scala`):

```text
winProbWhite(cp) = 50 + 50 * (2 / (1 + exp(-0.00368208 * clamp(cp, -3000, 3000))) - 1)
```

For Black's perspective: `winProbBlack = 100 - winProbWhite`.
Forced mates (`score mate N`) map smoothly to bounded mate centipawn equivalents:
- `mate +N` -> `max(1000, 2500 - 50 * N)`
- `mate -N` -> `min(-1000, -2500 - 50 * N)`
- Terminal checkmate (`mate 0` when Black is mated -> `+2500`; `mate -0` when White is mated -> `-2500`).

## 2. Two Aggregation Modes (`accuracyMode`)
Users can switch between two mathematically documented aggregation modes in Settings and Batch Analysis:

### A. `standard` Mode (Default)
- Absorbs tiny WASM horizon jitter (`deltaWinProb <= 0.65` and `CPL <= 12` -> `100%`).
- Uses winning-chance exponential decay (`103.1668 * exp(-0.04354 * effectiveDeltaWP) - 3.1668`) with a lost-position guard (`winProbBefore < 20%` and `CPL > 60`).
- Aggregates valid non-null moves for White and Black **independently** as the arithmetic mean.

### B. `lichess` Mode (`accuracyVersion: 'v3-sf19-lichess'`)
Implements Lichess's official two-part game aggregation (`AccuracyPercent.scala`):
1. **Volatility-Weighted Mean:** Sliding windows across evaluated player moves compute the local Win% standard deviation clamped to `[0.5, 12]`, giving decisive tactical/turning-point positions higher weight than quiet draws.
2. **Harmonic Mean:** Strongly penalizes severe blunders across the game (`clamped >= 1%` denominator).
3. Combined score: `(weightedMean + harmonicMean) / 2`.

## 3. Root-Cause Findings from Phase 2.1 (Gukesh–Sindarov)
In earlier Stockfish 10 builds, evaluating games with tight `movetime` caps cut off searches before target depth was reached, depressing accuracy on accurate GM games (`~84-87%` instead of `~95-99%`).

Upgrading to Stockfish 19 NNUE and enforcing full target depth (`go depth N`) eliminates both issues cleanly (`benchmarks/stockfish19-parity-results.json`, `benchmarks/gukesh-sindarov-diagnostics.csv`):
- **Gukesh–Sindarov WCC 2026 Game 12 (Moves 1–30 ongoing `*` prefix before final mistake):**
  - Stockfish 19 Lite WASM (Depth 15): White **97.5%**, Black **99.6%** (`ACPL 8.5 / 2.0`)
  - Native Stockfish 19 (Depth 17): White **97.1%**, Black **99.5%** (`ACPL 10.3 / 2.5`)
- **Gukesh–Sindarov WCC 2026 Game 12 (Full 66 plies `0-1`, including `33. Bf2`):**
  - Native Depth 17: Standard **93.9% / 98.9%** (`Lichess 88.0% / 98.2%`, `ACPL 27.8 / 4.5`)
- **Byrne–Fischer (1956, 82 plies):**
  - Stockfish 19 Full WASM (Depth 12): **92.3% / 98.0%** vs Native Depth 12: **93.2% / 98.9%** (previously 85.4% / 92.6% on Stockfish 10).

## 4. Missing & Unavailable Data Rules
- Non-finite/missing evaluations return `null` (`N/A`), never `100%` or `0%`.
- White and Black metrics are never averaged into one misleading combined primary accuracy.
