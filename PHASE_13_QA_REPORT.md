# Chess Review — Phase 13 QA Report

## Summary

Phase 13 adds first-launch personalization and primary profile management, layered game deduplication with concurrency-guarded incremental sync, time-control filter chips and format comparison, an interactive `#/play` studio with Acharya Hari in-app coaching, 112 new bilingual (EN/HI) coaching principles (bringing Acharya Hari from 140 → 252 unique rules), rating-band coaching safeguards with book recommendations, the `Minimal Grey` board theme (6 themes total alongside 4 locally bundled SVG piece sets), and a streamlined mobile bottom navigation (`Home | Play | Review | Coach | More`).

## Verification Results

| Check | Command | Result |
|---|---|---|
| Whitespace / diff hygiene | `git diff --check` | **Passed** (exit 0; CRLF line-ending warnings only) |
| TypeScript type check | `npx tsc --noEmit` | **Passed** (0 errors) |
| Unit & integration tests | `npm test` (Vitest v2.1.9) | **Passed — 47 / 47 test files, 282 / 282 tests** (14.69 s) |
| Production build | `npm run build` (`sync-worker-assets.mjs` + `tsc && vite build`) | **Passed** (2,320 modules, built in 6.55 s) |
| Playwright E2E regression suite | `npm run test:e2e` (Chromium, Edge, Chrome) | **Passed — 33 / 33 tests** (57.5 s) |

### Duplicate Coaching Principle Fix

During verification, 3 colliding principle titles were detected between `src/coach/principles.ts` and `src/coach/extendedPrinciples.ts` (causing `tests/acharyaHari.test.ts` and `tests/phase13Complete.test.tsx` to fail):

| Previous Title | Renamed Title in `src/coach/extendedPrinciples.ts` |
|---|---|
| `Queenside castling` | `Opening queenside castling` |
| `Queen promotion` | `Pawn promotion to queen` |
| `Knight on the rim` | `Edge-bound knight` |

Uniqueness check via `npx tsx`: **252 total**, **252 unique `title`**, **252 unique `en`**, **252 unique `hi`**.

## Files Added

- `src/services/primaryProfileService.ts` — Local primary profile store (`chess_review_profiles_v1`), guest mode, switching, updating, disconnecting, onboarding flag, subscription helper.
- `src/services/gameDeduplicationService.ts` — Layered deduplication (`platform + sourceGameId`, normalized canonical URL, composite metadata + start FEN + move fingerprint).
- `src/components/Onboarding/OnboardingModal.tsx` — First-launch personalization dialog (Chess.com / Lichess / Guest, public API username check, English / Hindi).
- `src/components/TimeControlFilterChips.tsx` — Reusable multi/single-select time-control filter chips with counts.
- `src/pages/CompareFormatsPage.tsx` — `#/compare-formats` side-by-side personal per-format stats and evidence-based insights.
- `src/pages/PlayPage.tsx` — `#/play` interactive playing studio (Acharya Hari Learn/Guided/Challenge, Stockfish 19 presets incl. Adaptive, Two Players Pass & Play, Practice from Position, monotonic `performance.now()` clocks, active-game persistence, save to IndexedDB, PGN export, Open in Review).
- `src/coach/extendedPrinciples.ts` — 112 distinct bilingual (EN/HI) fact-verified coaching principles (`140 + 112 = 252`).
- `src/services/ratingCoachingService.ts` — Sample-size confidence bands (`1–9`, `10–19`, `20–49`, `50+`) and rating-band study/book recommendations.
- `tests/phase13Complete.test.tsx` — 8 tests covering primary profiles, deduplication, time-control chips, piece sets & themes, 250+ bilingual concepts, rating safeguards, bottom navigation, and `PlayPage` setup/active board.
- Documentation: `PHASE_13_IMPLEMENTATION.md`, `PIECE_ASSET_CREDITS.md`, `PLAY_CHESS.md`, `ACHARYA_HARI_COACH.md`, `TIME_CONTROL_INTELLIGENCE.md`, `WORKER_PERFORMANCE_REPORT.md`.

## Files Modified

- `src/App.tsx` — Lazy routes `/play` and `/compare-formats`.
- `src/coach/principles.ts` — Merged `extendedPrinciples` (`140 → 252` rules).
- `src/components/MobileBottomNav.tsx` — `Home | Play | Review | Coach | More` with expandable `More` sheet.
- `src/components/Navbar.tsx` — Added `Play` and `Formats` desktop sidebar links.
- `src/pages/HomePage.tsx` — Integrated `OnboardingModal`, personalized greeting, and primary `Play Chess` / `Acharya Hari` / `Analyse` / `Import` actions.
- `src/services/chessComImporter.ts` — Added `options?: { timeClasses?: TimeClass[] }` filtering before `maxGames` cutoff.
- `src/services/incrementalSyncService.ts` — Concurrency lock (`activeSyncLocks`), time-control-before-limit filtering, and `deduplicateGamesBatch` before `saveGamesIdempotent`.
- `src/services/soundService.ts` — Added Web Audio `playCheck()` and `playCheckmate()`.
- `src/types/chess.ts` — Added `'minimal'` to `EngineSettings['boardTheme']`.
- `src/utils/appearancePreferences.ts` — Added `Minimal Grey` (`minimal`) board theme (6 themes total).
- `tests/phase11NavigationAndUi.test.tsx` — Updated bottom nav assertion to `['Home', 'Play', 'Review', 'Coach']` + `More`.

## Bundled Local Piece Assets & Licenses

All piece SVGs live under `public/pieces/` with zero external CDN runtime dependency:

- `chessnut` (default) — Alexis Luengas — Apache 2.0
- `cburnett` — Colin M.L. Burnett — GPLv2+
- `merida` — Armando Hernandez Marroquin — GPLv2+
- `fantasy` — Maurizio Monge — MIT

## Measured Performance Benchmarks (Preserved Baseline)

Measured on the 67-position game (`scripts/game_189028275404.pgn`) with Stockfish 19 NNUE WASM:

- `Lite d12 nodes 18000 mt350`: **0.67 s/game** (`avgDepth 11.9`)
- `Lite d15 nodes 45000 mt450`: **4.10 s/game** vs `58.3 s` unbounded (**14.2× faster**, `avgDepth 14.6`)
- `Lite d18 nodes 75000 mt650`: **6.32 s/game** vs `163.2 s` unbounded (**25.8× faster**, `avgDepth 15.8`)
- `Full d15 nodes 45000 mt450`: **7.76 s/game** (`avgDepth 14.4`)
- Opening lookup (`traceOpeningFromParsedMoves` O(N)): **0.0188 ms** vs **84.72 ms** repeated prefix replay (**4,502× faster**)

*(These timings were measured during Phases 11.2.1–11.2.2 and preserved unchanged in Phase 13; they were not re-benchmarked in this session.)*

## Honest Scope & Remaining Limitations

- Automated verification in this run covered `git diff --check`, `npx tsc --noEmit`, all 47 Vitest files (282 tests), `npm run build`, and the full 33-test Playwright E2E regression suite across Chromium, Edge, and Chrome (including verifying and dismissing the Phase 13 `OnboardingModal` in Test #7). Dedicated deep E2E flows specifically exercising full clock-play games on `#/play` and multi-format analytics on `#/compare-formats` remain follow-up test additions.
- `primaryProfileService` supports switching, updating, and disconnecting multiple local profiles via its service API; exposing the full multi-profile switcher UI inside `SettingsPage` and wiring `TimeControlFilterChips` directly into `ImportPage` / `LibraryPage` filters remain straightforward follow-up enhancements.
- Live deployment verification (HTTP 200 on site shell + bundled piece & opening assets) is recorded in the commit/deployment summary after push.
