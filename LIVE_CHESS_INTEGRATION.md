# Live Chess Center & Supported Providers (`LiveChessPage`, `LiveProvidersService`, `LiveSpectatorService`)

## Supported Public Feeds (`src/services/liveProvidersService.ts`)
1. **Lichess Broadcasts (`/api/broadcast/top`, `/api/broadcast/-/-/{roundId}`, `/api/broadcast/round/{roundId}.pgn`):** Public CORS-enabled endpoints returning active, upcoming, and completed tournament events, pairings, clocks, player titles/FIDE IDs, and full PGNs.
2. **Lichess Public Featured Channels (`/api/tv/channels`):** Active live games across Blitz, Rapid, Classical, Bullet, Best, etc.
3. **Lichess Public Game Stream (`/game/export/{id}` + `/api/stream/game/{id}` NDJSON):** Initial move history, clocks, and real-time streamed moves (`lm`, `wc`, `bc`, game termination). Automatic reconnect with backoff up to retry bounds on disconnect.
4. **External PGN URLs & Manual Live PGN:** Polls publisher-permitted CORS-accessible `.pgn` feeds or ingests manual PGN updates, plus a **Simulated / Recorded Stream Fixture** for offline verification of takebacks and finalization.
5. **Syzygy 7-Man Tablebase (`https://tablebase.lichess.ovh/standard`):** Automatic lookup strictly when board piece count `<= 7`.
6. **Chess.com Published-Data API (`https://api.chess.com/pub`):** Provides player profiles, format stats, and completed monthly archives. Chess Review explicitly informs users that Chess.com does not offer an unrestricted real-time move stream for arbitrary ongoing games and never circumvents restrictions.

## Spectator Analysis & Fair Play (`src/services/liveSpectatorService.ts`)
- **Live vs Viewed Position Separation:** Spectators stepping back to inspect earlier moves (`viewedPly < livePly`) or variations (`Return to Live`) are not interrupted by incoming moves; a `+N new move(s)` badge notifies them until they click **Jump to Live**.
- **Prioritized Engine Queue:** Stockfish evaluates the active/latest board first and fills historical uncached plies in the background, reporting `Behind live (N plies queued)` honestly. Provisional accuracies carry an explicit `Provisional Live Review` disclaimer.
- **Fair Play Guard:** When Settings `fairPlayUsername` matches White or Black in an ongoing (`*`) game, actionable Stockfish best-move arrows, PV lines, and Maia suggestions lock automatically until completion.
