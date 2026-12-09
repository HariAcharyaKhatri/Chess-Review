# Chess Coach Methodology (Phase 6)

## Design Principles
`CoachService` (`src/services/coachService.ts`) generates position-aware move explanations strictly grounded in:
1. Legal move state (`chess.js` / `PositionService`)
2. Verified tactical geometry & Static Exchange Evaluation (`TacticalDetectionService`)
3. Immediate opponent threat scanning (`ThreatAnalysisService`)
4. Stockfish 19 evaluations, centipawn loss, and principal variations (`MoveAnalysis`)

No external paid LLM API is required, and no strategic claim is fabricated when board/engine evidence is absent.

## Explanation Levels
- **Beginner:** Simple, practical reminders (e.g., scanning for undefended pieces, immediate opponent checks/captures, or missed tactics).
- **Intermediate:** Balanced tactical + evaluation summary with best-line continuation.
- **Advanced / Expert:** Concrete calculation comparison (played move vs PV continuation, depth, and expected-score delta).
