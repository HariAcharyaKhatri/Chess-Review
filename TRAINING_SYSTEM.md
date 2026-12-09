# Personalized Training & Spaced Repetition System (Phase 6)

## Personal Puzzle Generation (`src/services/puzzleGenerationService.ts`)
- Extracts positions where the player lost `>= 100 cp` or `missed_win` (excluding forced 1-legal-move positions).
- Deduplicates puzzles by normalized FEN (`fen.split(' ').slice(0, 4).join(' ')`).
- Accepts equivalent alternative moves from `evalBefore.topLines` within `25 cp` of the engine's first choice.

## Spaced Repetition & Backup
- Uses an SM-2 inspired scheduler (`recordAttempt`) persisting `attempts`, `solvedCount`, `intervalDays`, `easeFactor`, and `nextReviewAt` in `localStorage` (`chess_review_puzzle_srs_v1`).
- Included in version 3 JSON backups (`exportAllData` / `importData` in `src/storage/indexedDb.ts`).
- `SkillAssessmentService.generateTrainingPlan()` creates 5, 10, 15, 30, or 60 minute study plans anchored to the player's actual recurring mistakes.
