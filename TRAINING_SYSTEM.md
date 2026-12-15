# Personalized Training & Spaced Repetition System (Phase 6)

## Personal Puzzle Generation (`src/services/puzzleGenerationService.ts`)
- Extracts positions where the player lost `>= 100 cp` or `missed_win` (excluding forced 1-legal-move positions).
- Deduplicates puzzles by normalized FEN (`fen.split(' ').slice(0, 4).join(' ')`).
- Accepts equivalent alternative moves from `evalBefore.topLines` within `25 cp` of the engine's first choice.

## Spaced Repetition & Backup
- Uses an SM-2 inspired scheduler (`recordAttempt`) persisting `attempts`, `solvedCount`, `intervalDays`, `easeFactor`, and `nextReviewAt` in `localStorage` (`chess_review_puzzle_srs_v1`).
- Included in version 3 JSON backups (`exportAllData` / `importData` in `src/storage/indexedDb.ts`).
- `SkillAssessmentService.generateTrainingPlan()` creates 5, 10, 15, 30, or 60 minute study plans anchored to the player's actual recurring mistakes.

## Interactive Trainer & Source Position Navigation (Phase 6.1 & Phase 7)
- **Smooth Piece Animations (`ChessBoard.tsx`):** Reuses a GPU-accelerated piece-glide overlay (`200ms cubic-bezier`) across moves/captures/castling and snap-back restores (`prefers-reduced-motion` compliant), plus mobile touch drag-and-drop and tap-to-move.
- **Wrong-Move Snap-Back & Multi-Move Lines:** Legal incorrect moves render temporarily with red square highlights, record a failed attempt, and restore the exact canonical puzzle FEN after `550ms` (`120ms` reduced motion). Multi-move tactical puzzles (`solutionLineUci` / `solutionLineSan`) automatically execute the verified opponent reply before advancing to the player's follow-up move.
- **Alternative Move Verification:** Unlisted legal attempts can run on-demand targeted Stockfish verification (`"Checking move..."`) when the engine is available rather than falsely rejecting equivalent alternatives.
- **Source Position Sync & Context Preservation:** `Open Puzzle Position` navigates to `/review?gameId=...&ply=<ply-1>&source=drill&puzzleId=...` (and `Show Original Mistake` to `ply`); **Return to Puzzle** restores the exact puzzle index, active puzzle ID, and all active filters (`selectedGameId`, `statusFilter`, `difficultyFilter`, `sideFilter`, `themeFilter`) from `sessionStorage`.
- **Opening Academy Trainer (`OpeningsPage.tsx`):** Drills personal White and Black repertoire lines using normalized FEN matching, explicit distinction between playable alternatives and repertoire recommendations, automated opponent replies, and separate SM-2 interval scheduling (`openingSrsMastery`) where revealing an answer never marks a position mastered.
