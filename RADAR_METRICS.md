# 10-Dimension Radar Metrics Specification (`RadarMetricsService`)

Implemented in `src/services/radarMetricsService.ts` and rendered via `src/components/RadarChart/RadarChart.tsx`.

## Core Principles
- **Explicit Scopes:** Charts render either **`Single-Game Scope`** (`computeSingleGameRadar`) or **`Career Profile Scope`** (`computeCareerRadar`), clearly labelled so single-game variance is never mistaken for career skill.
- **Zero-Substitution Prohibition:** Every metric returns `score: number | null`. When minimum sample thresholds or PGN clocks are absent, the dimension returns `score: null`, skips zero-filling on the SVG polygon, and displays `Unavailable` with an explicit reason in the accessible numerical companion table.

## Dimension Definitions & Minimum Samples

| Key | Label | Formula | Single-Game Min | Career Min |
| :--- | :--- | :--- | :---: | :---: |
| `opening` | Opening Knowledge | Mean non-forced move accuracy during opening plies | 2 moves | 6 moves |
| `tactical` | Tactical Ability | Mean accuracy in captures, checks, and sharp swings (`>=100 cp`, blunders, missed wins, great/brilliant) | 2 ops | 6 ops |
| `attacking` | Attacking Ability | Mean accuracy when pressing initiative (`winProb` 55%–85% or checks) | 2 moves | 6 moves |
| `defensive` | Defensive Ability | Mean accuracy in inferior positions (`winProb <= 35%`) | 2 moves | 6 moves |
| `positional` | Positional Decisions | Mean accuracy on quiet non-capture, non-check middlegame moves (`ply > 8`) | 3 moves | 10 moves |
| `endgame` | Endgame Technique | Mean non-forced move accuracy in endgame plies | 3 moves | 8 moves |
| `conversion` | Advantage Conversion | Mean accuracy in winning positions (`winProb >= 80%`) | 2 moves | 6 moves |
| `consistency` | Consistency | Game/career accuracy penalized by mistake/blunder density per decision | 6 moves | 2 games & 15 moves |
| `calculation` | Calculation Quality | Mean accuracy in critical balanced post-opening positions (`winProb` 25%–75%) | 2 moves | 8 moves |
| `time_management` | Time Management | `100` minus low-clock (`<=30s` remaining) error penalty (requires `[%clk ...]`) | 5 clocked moves | 2 clocked games & 10 moves |
