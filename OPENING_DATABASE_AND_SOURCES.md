# Opening Database & Statistics Sources

## Local Opening Nomenclature Database (`src/chess/openingsData.json`)
- **Size:** 3,865 opening entries covering **500 unique ECO codes (`A00`–`E99`)** and **3,177 unique variation names**.
- **Source & Provenance:** Derived from the public-domain / CC0 Lichess `chess-openings` ECO TSV nomenclature corpus.
- **Transposition Indexing (`src/chess/openings.ts`):** Builds a lazy normalized FEN index (`normalizeOpeningFenKey` retaining piece placement, side to move, castling rights, and en passant square) so different legal move orders reaching the same position identify the opening and candidate continuations accurately.
- **Separation of Theory vs Statistics:** Book database membership indicates named theoretical lines only; it does **not** fabricate popularity or win rates.

## Statistics Data Sources (`src/services/openingStatisticsService.ts`)
1. **Masters Database (`https://explorer.lichess.ovh/masters`):** Anonymous public CORS-enabled HTTPS endpoint returning master OTB game counts, White/Draw/Black totals (rounded to sum cleanly to 100%), and average ratings. Cached by canonical query URL with HTTP 429 rate-limit handling.
2. **Lichess Online Database (`https://explorer.lichess.ovh/lichess`):** Verified directly that anonymous browser requests return `HTTP 401 Authorization Required`. Without a user-supplied session token, Chess Review displays an explicit unavailable/auth-required message rather than inventing statistics.
3. **My Games (`IndexedDB`):** Computes exact White/Draw/Black statistics and frequencies from the user's locally imported games (with transposition FEN matching and time-control/player/color filters).
