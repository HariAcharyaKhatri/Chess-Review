# Opening Academy Overview (Phase 7)

The Opening Academy (`src/pages/OpeningsPage.tsx`) integrates seven workflows onto a single persistent chessboard:
1. **Explorer:** Position- and transposition-based ECO identification (`analyzeOpening`), historical statistics (`Masters`, `Lichess`, `My Games`), live Stockfish 19 + WDL, Maia-3 Human Prediction, FEN/PGN import & export, manual arrows/highlights, and one-click repertoire saving.
2. **Learn:** Structured lessons (`OPENING_LESSONS` in `src/services/openingAcademyContent.ts`) categorized into Open Games, Semi-Open Games, Closed Games, Indian Defenses, and Flank Systems with Beginner/Intermediate/Advanced study notes and clickable variations.
3. **Repertoire:** Multi-repertoire builder (`src/services/repertoireService.ts`) supporting White/Black trees, tags (`main`, `alternative`, `experimental`, `needs_study`, `avoid`), comments, branch removal, and PGN import/export.
4. **Trainer:** Interactive repertoire memorization and SM-2 spaced repetition with smooth piece-glide animations, wrong-move snap-back, playable-alternative messages, automatic opponent replies, and progressive hints.
5. **My Openings:** Player-color-attributed opening analytics (`src/services/openingPerformanceService.ts`) with time-control separation, direct links to source opening errors, repertoire coverage gap detection, and style-aligned recommendations.
6. **Traps:** Verified opening trap & counter-trap library (`OPENING_TRAPS`) distinguishing unsound trick gambits from sound defensive refutations.
7. **Opponent Prep:** Public Chess.com / Lichess opponent opening frequency analysis (`src/services/opponentPreparationService.ts`).
