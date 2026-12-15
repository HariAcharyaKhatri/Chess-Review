# Interactive Opening Trainer & Spaced Repetition

## Decision-Level Practice (`src/pages/OpeningsPage.tsx`, `src/services/repertoireService.ts`)
- Drills saved positions for the active repertoire's side (`w` or `b`) using modes: **Practice All Variations**, **Practice Mainline**, **Due for Review**, **Weak Lines Only**, and **Random Variation**.
- **Smooth Piece Animation & Feedback:** Reuses the shared `ChessBoard` glide overlay (`200ms cubic-bezier` transitions, respecting `prefers-reduced-motion`). Incorrect moves animate forward, show `"Your selected repertoire recommends <move>"` (explicitly distinguishing playable alternatives from repertoire misses), and smoothly restore the canonical position after `550ms`.
- **Automatic Opponent Replies:** When a user's correct move leads to a stored opponent continuation, the trainer automatically plays the opponent's response before advancing.
- **Honest Mastery Tracking:** SM-2 interval scheduling (`intervalDays`, `easeFactor`, `nextReviewAt`) tracks attempts, hints, and reveals separately; using **Reveal Answer** never increments independent `correctAttempts` or `mastered` status.
