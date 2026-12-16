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

---

## 4. Phase 9 Expanded 100-Game Calibration Benchmark (`benchmarks/phase9-calibration-100games.json`)

Executed via `scripts/benchmark-phase9-100games.mjs` using native **Stockfish 19** (`Depth 10`, `Threads=1`, `Hash=64`) across **100 distinct rated public games** (`200` player-game samples, `42s` runtime):

### Accuracy & ACPL by Rating Tier
| Rating Tier | Samples | Mean Standard | Mean Balanced | Mean Lichess | Mean ACPL |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Beginner (`< 1200`) | 47 | 80.2% | 66.9% | 68.4% | 134.8 cp |
| Intermediate (`1200–1799`) | 110 | 85.4% | 75.4% | 78.3% | 96.7 cp |
| Advanced (`1800–2199`) | 29 | 89.8% | 81.4% | 84.7% | 66.2 cp |
| Master / GM (`2200+`) | 14 | 87.5% | 78.9% | 76.1% | 83.3 cp |

### Accuracy & ACPL by Time Control
| Time Control | Samples | Mean Standard | Mean Balanced | Mean Lichess | Mean ACPL |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Bullet | 82 | 84.2% | 72.8% | 72.5% | 104.3 cp |
| Blitz | 80 | 87.2% | 78.1% | 82.6% | 82.2 cp |
| Rapid | 38 | 81.9% | 70.8% | 73.8% | 129.7 cp |

### Empirical Observations & Correlation Summary
- **Pearson Correlation vs Player Elo (`N = 200`):** Balanced (`r = 0.262`), Standard (`r = 0.255`), Lichess-Inspired (`r = 0.191`). Balanced shows the strongest linear discrimination between beginner (`66.9%`) and advanced (`81.4%`) pools, while single-game variance remains wide in fast bullet pools (`Master/GM 2200+` contained fast Bullet samples pulling mean ACPL slightly above slow-blitz Advanced pools).
- **Repeated-Analysis Stability (`li_HzBWQxdF`, 8 plies):** `88%` exact best-move agreement when transposition table hash carries between passes (100% deterministic when hash is cleared via `ucinewgame`).
- **Remaining Limitation:** Single-game performance Elo estimates (`experimental_move_quality_v3`) remain explicitly flagged experimental until calibrated over classical multi-game tournament samples.

---

## 5. Phase 9.4 — Expanded 280-Game Multi-Platform Calibration & Mandatory Regression Benchmark

To eliminate formula drift (`0.5/0.5` vs `0.6/0.4`), fabricated fallback ratings (`1500`/`2500`/`2700`), and Classical under-representation identified in the Phase 9.4 audit, [scripts/benchmark-phase9-100games.mjs](file:///d:/HARI%20KHATRI/Chess%20Review/scripts/benchmark-phase9-100games.mjs) and [scripts/benchmark-phase9_4-calibration.mjs](file:///d:/HARI%20KHATRI/Chess%20Review/scripts/benchmark-phase9_4-calibration.mjs) both import the identical production core [src/chess/accuracyCore.mjs](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/accuracyCore.mjs).

### Corpus Composition (`benchmarks/phase9_4-calibration-corpus.json` & `benchmarks/phase9_4-calibration-280games.json`)
- **Engine:** Native **Stockfish 19** (`nn-1a298aa575a0.nnue`), `Depth 10`, `Hash 32 MB`, `Threads 1`, `UCI_ShowWDL = true`.
- **Sample Size:** **280 genuine distinct completed games** (`560` rated player-game samples, `17,472` analysed plies up to 80/game, `121,761,528` total nodes, `0` failed evaluations, `82s` wall time).
- **Platform Separation (zero cross-system pooling into fake combined Elo):** Lichess (`320` samples), Chess.com (`166` samples), FIDE OTB (`74` samples including all 13 WCC 2026 Gukesh–Sindarov Classical rounds and Tata Steel Masters).
- **Time Controls:** Bullet (`206`), Blitz (`144`), Rapid (`92`), Classical (`118`).

### Accuracy & ACPL by Rating Tier (Unfabricated Real Ratings Only)
| Rating Tier | Samples | Mean Real Elo | Mean Standard | Mean Balanced | Mean Lichess | Mean ACPL |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Beginner (`< 1000`) | 90 | 793.7 | 82.2% | 72.6% | 72.6% | 110.8 cp |
| Intermediate (`1000–1599`) | 149 | 1265.2 | 83.1% | 74.0% | 74.2% | 112.0 cp |
| Advanced (`1600–2199`) | 63 | 1847.8 | 89.3% | 82.5% | 84.5% | 68.1 cp |
| Master (`2200–2499`) | 39 | 2421.9 | 91.9% | 87.2% | 87.3% | 39.5 cp |
| Grandmaster (`2500+`) | 219 | 2839.6 | **94.3%** | **91.4%** | **91.3%** | **26.5 cp** |

### Accuracy & Correlation by Time Control & Platform
| Segment | Samples | Mean Standard | Mean Balanced | Mean Lichess | Mean ACPL | Balanced Pearson `r` vs Elo |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Bullet | 206 | 84.4% | 75.7% | 74.5% | 96.3 cp | — |
| Rapid | 92 | 88.3% | 82.4% | 83.4% | 75.5 cp | — |
| Blitz | 144 | 89.1% | 82.7% | 84.4% | 63.3 cp | — |
| Classical | 118 | **95.9%** | **94.0%** | **94.3%** | **20.2 cp** | — |
| Lichess Pool | 320 | 88.2% | 81.8% | 82.5% | 72.1 cp | `0.576` |
| Chess.com Pool | 166 | 85.6% | 77.7% | 77.1% | 87.1 cp | `0.541` |
| FIDE OTB Pool | 74 | 97.4% | 96.1% | 95.9% | 10.0 cp | `0.225` *(narrow 2600–2800 top-GM range)* |
| **Overall Corpus** | **560** | — | — | — | — | **`0.620` (Balanced) vs `0.596` (Std) / `0.590` (Lic)** |

### Mandatory Full-Ply Regression Games (`Depth >= 12`, `benchmarks/phase9_4-mandatory-regressions.json`)
| Game | Time Control | Plies | White (Bal / Std / Lic / ACPL) | Black (Bal / Std / Lic / ACPL) |
| :--- | :---: | :---: | :--- | :--- |
| **`189028275404` (`Tarek-lotfy 752` vs `HariAcharyaKhatri 774`)** | Bullet | 66 | 68.7% / 78.8% / 79.6% (90.9 cp) | 90.7% / 96.7% / 92.0% (61.4 cp) |
| **`Byrne vs Fischer (1956)` (Unrated historical OTB)** | Classical | 82 | 89.2% / 93.2% / 93.1% (32.3 cp) | **99.1% / 99.1% / 98.8% (7.6 cp)** |
| **FIDE WCC 2026 (`Gukesh D` vs `Sindarov`, Rounds 1–13)** | Classical | 40–137 | 82.8%–99.2% Bal / 92.6%–99.6% Std | 92.3%–99.6% Bal / 94.4%–99.8% Std |
| **`hariacharyakhatri` 6 Personal Bullet Games (`cc_1897*`)** | Bullet | 36–118 | 58.1%–84.2% Bal / 70.9%–90.1% Std | 68.9%–83.4% Bal / 78.3%–90.8% Std |

### Engine Determinism: Cold Hash (`Clear Hash`) vs Warm Hash (`Depth 12`, Game `189028275404`)
- **Cold Hash (`Clear Hash` before run):** White Balanced `68.7%`, Black Balanced `90.7%` (`666,791` nodes).
- **Warm Hash Pass 1:** White Balanced `62.2%`, Black Balanced `91.1%` (`548,762` nodes; `ΔW = 6.5 pp`, `ΔB = 0.4 pp`).
- **Warm Hash Pass 2:** White Balanced `60.9%`, Black Balanced `90.4%` (`485,209` nodes).  
  Because persistent transposition-table entries alter pruning depth in Stockfish NNUE, `DeterministicEngine` clears hash before independent regression passes (`clearHashBefore: true`) to keep full-game comparisons strictly reproducible.

---

## 6. Phase 9.5 Presentation, WDL Rounding & Sample Threshold Integrity

Phase 9.5 preserved the verified Phase 9.4 Stockfish 19 calibration parameters and `accuracyCore.mjs` scoring functions while resolving presentation and aggregation discrepancies (`CR-954`, `CR-955`, `CR-956`, `CR-957`, `CR-958`, `CR-960`, `CR-962`, `CR-963`, `CR-970`):

- **Exact 100% WDL Probability Allocation ([src/chess/wdlUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/wdlUtils.ts), `CR-954`):** Replaced independent `Math.round()` truncation across `UciParser.normalizeWeightsToWdl()`, `WdlBar.tsx`, and `ReviewSummary.tsx` with Hamilton's largest-remainder allocator (`allocateWdlPercentages()` / `formatWdlDisplay()`), guaranteeing integer and 1-decimal WDL triplets sum strictly to `100%` / `100.0%` (`[6.8%, 92.6%, 0.6%]` -> `7% / 92% / 1%`).
- **Minimum Decision Threshold for Performance Badges ([src/chess/gameResultUtils.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/chess/gameResultUtils.ts), `CR-970`):** `evaluatePerformanceTier()` requires `evaluatedMoveCount >= 10` (`MIN_MOVES_FOR_PERFORMANCE_BADGE`) before displaying `"Grandmaster Standard"` / `"Master Standard"` labels, returning `"Insufficient data (N move/moves)"` on short openings/fragments (`< 10` evaluated decisions).
- **Side-Explicit Outcomes & Ongoing Match Score Exclusion (`CR-958`, `CR-960`, `CR-963`):** `getPlayerOutcome()` renders explicit `Winner`/`Loss`/`Draw`/`Ongoing (*)` per side in `GameReportPage.tsx`; `computeMatchScore()` excludes ongoing `*` games from completed-match denominators and duration estimates (`formatEstimatedDuration()` outputs `~5s` without contradictory minutes).
- **Comparison Cohort & Batch Scope Integrity (`CR-955`, `CR-956`, `CR-962`):** Nullable delta fields (`deltaAccuracy`, `deltaAcpl`, `deltaBlunders`) in `playerAnalytics.ts` ensure unanalysed player cohorts report `"Analysis Required"` instead of `"Up by 0%"` in `ComparePage.tsx`; player totals reflect only the selected player; default cohort size is `10`; and `buildCompareRoute()` preserves multi-word comma names across Batch -> Compare links.
- **Tactical & Threat Perspective ([threatAnalysisService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/services/threatAnalysisService.ts), [tacticalDetectionService.ts](file:///d:/HARI%20KHATRI/Chess%20Review/src/services/tacticalDetectionService.ts), `CR-957`):** Evaluates side-to-move immediate mate (`hasSideToMoveImmediateMate`) before opponent counter-threats and restricts `"Back-Rank Checkmate"` strictly to trapped back-rank kings (preventing `Qxf7#` Scholar's Mate mislabeling).
