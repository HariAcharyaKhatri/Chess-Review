# Chessboard Piece Sets, Themes & License Attribution

All 48 chess piece SVG assets (4 sets × 12 pieces: `wK..wP`, `bK..bP`) are stored locally in `public/pieces/` and committed to the repository for offline-ready, GitHub Pages subpath-safe (`/Chess-Review/`) rendering without external hotlinking.

## Bundled Piece Sets (Default: Chessnut)

| Set ID | Display Name | Author(s) | License | Upstream / Source Revision |
| :--- | :--- | :--- | :--- | :--- |
| `chessnut` | Chessnut | Alexis Luengas | Apache 2.0 (`public/pieces/chessnut/LICENSE.txt`) | `LexLuengas/chessnut-pieces` via Lichess `53953fcd` |
| `cburnett` | Cburnett Classic | Colin M.L. Burnett | GPLv2+ (`public/pieces/cburnett/LICENSE.txt`) | Wikimedia / Lichess `53953fcd` |
| `merida` | Merida Tournament | Armando Hernandez Marroquin | GPLv2+ (`public/pieces/merida/LICENSE.txt`) | Lichess `53953fcd` |
| `fantasy` | Fantasy | Maurizio Monge | MIT (`public/pieces/fantasy/LICENSE`) | `maurimo/chess-art` via Lichess `53953fcd` |

## Board Themes & Customization (`src/utils/appearancePreferences.ts`)
- **Classic Green (Default):** `#EEEED2` / `#769656`
- **Walnut Brown:** `#F0D9B5` / `#B58863`
- **Ocean Blue:** `#EAE9D2` / `#4B7399`
- **Neutral Gray:** `#DEE3E6` / `#6E7B8B`
- **FIDE Tournament:** `#E8E8E2` / `#4F7A42`
- Configurable across Settings (`#/settings`): live 12-piece preview cards, Coordinates (`on`/`off`), Legal Move Markers (`on`/`off`), Last-Move Highlight (`on`/`off`), Animation Speed (`Normal` 200ms / `Fast` 120ms / `Instant`), and automatic inline `<svg>` fallback inside `ChessPiece` if an asset fails to load.
