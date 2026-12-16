# 12-Dimension Radar Metrics & Visualization Specification (`RadarMetricsService` + `RadarChart`)

Implemented in `src/services/radarMetricsService.ts`, `src/components/RadarChart/radarGeometry.ts`, and `src/components/RadarChart/RadarChart.tsx`.

## Core Principles
- **Explicit Scopes:** Charts distinguish **`Single-Game Scope`** (`computeSingleGameRadar`), **`Batch Scope`** (`computeCareerRadar` with `scope: 'batch_profile'`), and **`Career Profile Scope`** (`computeCareerRadar`), so single-game or single-batch variance is never mistaken for long-term career ability.
- **Zero-Substitution Prohibition:** Every metric returns `score: number | null`. When minimum sample thresholds or `[%clk ...]` PGN clocks are absent, the dimension returns `score: null`, is never plotted as `0`, and remains explicitly documented as `Unavailable` in the accessible numerical evidence table.
- **Immutability:** Changing chart axes, scale presets, or style modes operates strictly on visualization state (`chess_review_radar_prefs_v1` in `localStorage`) without ever altering stored accuracy, ACPL, or rating records.

## Visualization Architecture (Phase 9.2)
- **Evaluated Dimensions Only (Default):** Automatically excludes unavailable axes (`score === null`) so valid dimensions form a complete, closed translucent filled spider-web polygon (`fillOpacity: 0.24`, highlighted `0.34`, solid `2.3–3px` border) with recalculated equal angular spacing. In multi-player overlays, the chart intersects commonly evaluated dimensions across visible series and displays a transparent notice naming any excluded dimensions.
- **All Selected Dimensions & Custom Presets:** Supports `6-Axis`, `8-Axis`, `10-Axis`, and `12-Axis` presets plus `All Axes` mode (keeping unavailable axes visible as `N/A` without false zero-fills) and `Custom` per-axis selection.
- **Numerical Scale Modes:** Supports fixed **`0–100` Standard** radial grid ticks (`0, 20, 40, 60, 80, 100`) and optional **`Zoomed` Comparison** scales (`Auto`, `50–100`, `70–100`, `80–100`, `90–100`) with an explicit warning badge reminding users that the center radial ring represents the zoomed minimum rather than `0%`.
- **Multi-Series & Interactive Exploration:** Supports up to **5 simultaneous players/series** (`#10b981`, `#3b82f6`, `#8b5cf6`, `#f59e0b`, `#f43f5e`) with show/hide legend toggles, hover/tap axis tooltips (scores, percentage-point spread, sample counts, and formulas), an axis-by-axis **`Difference View`** comparison table, Light/Dark theme adaptation, Fullscreen view, and **SVG / PNG export**.

## 12 Dimension Definitions & Minimum Samples

| Key | Label | Formula | Single-Game Min | Batch Min | Career Min |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `opening` | Opening Knowledge | Mean non-forced move accuracy during opening plies | 2 moves | 6 moves | 6 moves |
| `middlegame` | Middlegame | Mean non-forced move accuracy during middlegame plies | 3 moves | 8 moves | 8 moves |
| `endgame` | Endgame Technique | Mean non-forced move accuracy in endgame plies | 3 moves | 8 moves | 8 moves |
| `tactical` | Tactical Ability | Mean accuracy in sharp swings (`>=100 cp`, captures, checks, blunders, misses, great/brilliant) | 2 ops | 6 ops | 6 ops |
| `attacking` | Attacking Ability | Mean move accuracy while pressing an initiative (`winProb` 55%–85% or checks) | 2 moves | 6 moves | 6 moves |
| `defensive` | Defensive Ability | Mean move accuracy under pressure (`winProb <= 35%`) | 2 moves | 6 moves | 6 moves |
| `positional` | Positional Decisions | Mean move accuracy on quiet non-capture, non-check middlegame moves | 3 moves | 10 moves | 10 moves |
| `conversion` | Advantage Conversion | Mean move accuracy in winning positions (`winProb >= 80%`) | 2 moves | 6 moves | 6 moves |
| `consistency` | Consistency | `100 - 2.2 * stdev(move accuracy)` across evaluated decisions (blended `60/40` with inter-game accuracy stability on career scope) | 6 moves | 1 game & 8 moves | 2 games & 15 moves |
| `calculation` | Calculation Quality | Mean accuracy on non-book forcing sequences (`>= 65 cp` Multi-PV top-2 gap, checks, promotions, or critical tactical decisions) | 2 moves | 6 moves | 6 moves |
| `time_management` | Time Management | `100` minus error-rate penalty in low-clock trouble (`<= 30s` remaining; requires `[%clk ...]`) | 5 clocked moves | 1 clocked game & 10 moves | 2 clocked games & 10 moves |
| `mistake_avoidance` | Mistake Avoidance | `100` minus weighted density of blunders (`3.5`), mistakes (`1.8`), misses (`1.8`), inaccuracies (`0.6`) | 6 moves | 1 game & 8 moves | 2 games & 15 moves |
