# Tactical Detection & Threat Analysis (Phase 6)

## Implemented Patterns (`src/services/tacticalDetectionService.ts`)
- **Fork & Double Attack:** Checks attacked valuable targets and verifies via Static Exchange Evaluation (`estimateSeeCp`) that the attacker is not trivially captured at a loss unless a higher-value target or King is attacked.
- **Absolute & Relative Pins:** Ray-based alignment detection along orthogonal and diagonal files/ranks/diagonals.
- **Skewers:** Ray-based alignment where a higher-value piece shields a lower-value piece behind it.
- **Discovered Attack & Discovered Check:** Detects rays uncovered by the moving piece from a friendly slider (`B`, `R`, `Q`).
- **Hanging Pieces:** Identifies enemy pieces with positive `estimateSeeCp >= 100`.
- **Back-Rank Mate, Forced Mate, & Pawn Promotion.**

## Known Limitations
- Multi-move combinations such as deflection, decoy, overloading, and interference require deeper search-tree attribution and are not claimed as standalone geometric detections unless backed by engine PV/evaluation.
- `ThreatAnalysisService` evaluates immediate 1-ply opponent responses via legal null-turn FEN when the side to move is not currently in check.
