# Win / Draw / Loss (WDL) Probability Methodology

Chess Review presents authentic three-outcome **White Win / Draw / Black Win** probabilities rather than synthesizing draws mathematically from a two-outcome sigmoid.

## 1. Stockfish 19 Native `UCI_ShowWDL`
- On startup, `EngineClient` enables `setoption name UCI_ShowWDL value true`.
- Stockfish 19 NNUE emits per-mille triplets `wdl W D L` summing to `1000` from the **side-to-move's perspective** along PV lines.
- `UciParser.normalizeWdlToWhite(rawPerMille, turn, 'stockfish_wdl')` flips `W` and `L` when `turn === 'b'` so stored values are **always** fixed `{ white, draw, black }` regardless of whose turn it is or whether the user flips the board.
- Largest-remainder rounding to 0.1% guarantees `white + draw + black === 100.0%`.

## 2. Maia-3 Human Outcome Forecast
- Separately from engine perfect-play WDL, **Maia-3 5M ONNX** predicts three-outcome `logits_value` (`[win, draw, loss]` from side-to-move POV conditioned on both players' Elo ratings).
- `WdlBar` provides an explicit source toggle between **Engine WDL (Stockfish 19 NNUE)** and **Human Forecast (Maia-3)** so users can see practical human draw/mistake dynamics alongside objective engine outcomes.

## 3. Terminal & Legacy Handling
- **Terminal Positions:** Checkmate returns exact `100 / 0 / 0` or `0 / 0 / 100` (`source: 'terminal'`). Stalemate and insufficient material return `0 / 100 / 0`.
- **Legacy Stockfish 10 Records:** Stockfish 10 did not emit NNUE `UCI_ShowWDL` values. Legacy analyses clearly state that real engine WDL is unavailable until re-analysed with Stockfish 19.
