# Accuracy Calibration & Methodology Report (Phase 5)

## 1. Investigation of User-Reported Discrepancy (Game `189028275404`)

- **Game:** Tarek-lotfy (752) vs HariAcharyaKhatri (774), Bullet `2+1`, Result `0-1` (66 plies).
- **Reference (Chess.com):** White `79.2%`, Black `88.3%`.
- **Previous Chess Review (Depth 12):** White `78.7%`, Black `97.3%` (+9.0 pp inflation for Black).

### Per-Move Root Causes Identified (`benchmarks/game-189028275404-diagnostics.csv`)
Using native Stockfish 19 (`Threads=1`, `Hash=32`, `Depth=12`) with root `go depth 12 searchmoves <uci>` comparison:
1. **Dominant-Position Saturation (`+15.7 -> +8.5`, `+10.5 -> +9.8`, missed mates):**
   - `25...e3` dropped **723 cp** (`-1571 -> -848`), yet `winProbBefore = 99.7%` and `winProbAfter = 95.8%` (`deltaWP = 3.9%`), yielding `91.2%` move accuracy under pure winning-chance decay.
   - `16...Bd4` (`152 cp` root loss) scored `95.4%`; `22...Nf4` (`81 cp` root loss) scored `97.9%`; `23...Nh3` (`68 cp` root loss) scored `100%`.
   - `30...Re8+`, `31...Qd1+`, and `32...Qe2+` missed forced mate-in-3 (`f2f1q`) three consecutive times (`350 cp`, `264 cp`, `257 cp` root losses) and each scored `100%`.
2. **Automatic 100% Book Override:** `1...d5` (`34 cp` root loss) was forced to `100%` because `isBook` overrode accuracy calculation.
3. **Forced-Move Inclusion & Arithmetic Mean:** Single-legal-move recaptures received `100%` and diluted actual decision errors in the arithmetic mean.
4. **Independent Post-Move Search Horizon Differences:** Comparing `evalBefore` (depth 12) vs `evalAfter` (depth 12 from opponent's root) introduced horizon discrepancies on sharp moves (e.g. `23...Nh3`: `38 cp` independent vs `68 cp` root `searchmoves`).

---

## 2. Implemented Phase 5 Improvements

1. **Targeted Root `searchmoves` Verification (`EngineClient` + `ReviewPipeline`):**
   - Reuses `evalBefore` when `playedMove === bestMove` or Multi-PV `topLines` contains `playedMove`.
   - When preliminary independent loss is `>= 15 cp`, `>= 2%` win-chance, or a mate transition occurs, executes `go depth D searchmoves <playedUci>` on the exact same root position.
2. **Removed Artificial 100% Book Override & Excluded Forced Moves:**
   - Book moves are still tagged `book` from the verified openings database, but scored by engine accuracy rather than forced to `100%`.
   - Single-legal-move positions (`legalMoveCount === 1`) are tagged `forced` and excluded from aggregate player accuracy/ACPL.
3. **Three Selectable Accuracy Modes (`AccuracyService`):**
   - **Standard (`standard`):** Winning-chance exponential decay with lost-position guard (`winProbBefore < 20%`, `cpl > 60`).
   - **Balanced (`balanced`):** Adds a dominant-position conversion guard (`winProbBefore >= 80%`, `cpl >= 80` and missed forced-mate penalty) with volatility + harmonic aggregation.
   - **Lichess-Inspired (`lichess`):** `103.1668 * exp(-0.04354 * deltaWP) - 3.1668` aggregated with sliding-window win-probability volatility weights and harmonic mean.
4. **Move Classification & Binary Label Clarity:**
   - Added explicit `unevaluated` classification for invalid/missing engine scores.
   - Removed blanket `ply <= 6` book classification.
   - Replaced ambiguous `Win Prob: X%` in `ReviewSummary` with explicit three-outcome `WDL: W/D/B` (when available) or `Exp. Score: X%`.
   - Added in-place **Formula Recalculation** (`AccuracyService.recalculateGameAccuracy`) in Review Studio without re-running Stockfish.

---

## 3. Multi-Game Calibration Benchmark (`benchmarks/phase5-multi-game-calibration.json`)

Native Stockfish 19 (`Depth 12`, `Threads=1`, `Hash=32`):

| Game | Plies | White Old | White Balanced | White Lichess | Black Old | Black Balanced | Black Lichess |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `Tarek-lotfy vs HariAcharyaKhatri` (`189028275404`, ~760 Bullet) | 66 | 77.0% | 66.5% | 80.2% | 96.8% | 92.0% | 93.0% |
| `Gukesh vs Sindarov` (GM Classical) | 67 | 94.6% | 89.7% | 89.4% | 90.2% | 80.5% | 80.1% |
| `Byrne vs Fischer 1956` (GM) | 82 | 88.2% | 56.6% | 89.8% | 98.8% | 98.5% | 98.4% |

### Key Takeaway & Limitations
- In `189028275404`, `Balanced` and `Lichess` reduce Black's inflated `96.8%` down to `92.0%–93.0%`, while `Standard` remains the safest default when a single catastrophic blunder (such as Byrne's `0%` move in `Byrne–Fischer`) would otherwise be overly amplified by harmonic mean (`56.6%`).
- Single-game performance Elo (`experimental_move_quality_v3`) remains explicitly labelled experimental and separate from FIDE Tournament Performance Rating (`fide_tpr`).
