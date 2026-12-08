# Engine Architecture — Stockfish 19 NNUE WebAssembly

Chess Review replaces legacy Stockfish 10 (`stockfish.js@10.0.2`, classical HCE evaluation from 2019) with modern **Stockfish 19 NNUE WebAssembly** (`stockfish@19.0.1`).

## Supported Engine Variants

| Variant ID | Setting | Binary Size (`.wasm` / `.js`) | Embedded NNUE Net | Best For |
| :--- | :--- | :--- | :--- | :--- |
| `stockfish-19-lite-single` | `lite` (Auto default) | ~1.85 MB WASM + 28 KB JS | `nn-61e7af4bb97d.nnue` | Fast initialization, batch queues, mobile/low-memory browsers |
| `stockfish-19-single` | `full` | ~94.6 MB WASM + 28 KB JS | `nn-1a298aa575a0.nnue` | Desktop deep review, 100% parity with native Stockfish 19 |
| `stockfish-19-asm` | Automatic fallback | ~3.16 MB JS (no external `.wasm`) | Embedded (`nn-61e7af4bb97d.nnue`) | Environments without `WebAssembly` support or WASM failure |

### Auto Selection (`engineVariant: 'auto'`)
`DeviceMonitor.resolveAutoEngineVariant` selects:
- `stockfish-19-lite-single` by default for low cold-start latency and multi-game batch analysis.
- Automatically upgrades to `stockfish-19-single` when interactive deep searches (`depth >= 16`) run on high-memory desktop hosts (`cores >= 6`, `RAM >= 8 GB`, `WebAssembly` supported).
- Fallback chain: `stockfish-19-single` -> `stockfish-19-lite-single` -> `stockfish-19-asm`.

## Static Host & GitHub Pages Delivery
GitHub Pages serves static files without custom `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` headers, so `SharedArrayBuffer` multi-threaded WASM is unavailable on standard GitHub Pages origins.
- Single-threaded Web Worker variants (`stockfish-19-lite-single`, `stockfish-19-single`, `stockfish-19-asm`) run reliably without COOP/COEP.
- `scripts/sync-worker-assets.mjs` syncs binaries cleanly into `public/engines/` during `predev` and `prebuild` so large binaries stay out of Git history while publishing to `./dist`.
- Before instantiating a Blob Worker, `EngineClient` executes a `fetch(wasmUrl, { method: 'HEAD', cache: 'no-store' })` probe verifying HTTP OK and non-HTML `content-type` (preventing SPA fallback or cache-poisoned `206` responses without downloading multi-megabyte binaries twice).
- The resolved `.wasm` URL is passed via the Blob Worker URL hash (`blobUrl + '#' + encodeURIComponent(wasmUrl)`), and a `MessageChannel` `progressPort` receives live download speed and byte counts.

## UCI Options & Search Discipline
During UCI handshake (`uci` -> `uciok`):
- Parses `id name`, `option name UCI_ShowWDL`, and `option name EvalFile`.
- Enables `setoption name UCI_ShowWDL value true` whenever supported.
- Full-game reviews use `depthPriority: true` (`go depth <N>`) with a generous watchdog instead of truncating slow positions via premature `movetime` limits, recording `achievedDepthAvg` per game.

## Benchmark Parity vs Native Stockfish 19 (`Depth 12`, 22 Positions)
Verified in `benchmarks/stockfish19-parity-results.json`:
- **Stockfish 19 Full WASM (`nn-1a298aa575a0.nnue`) vs Native Stockfish 19:**
  - Best-move agreement: **100.0%**
  - Mean non-terminal absolute evaluation difference: **0.0 cp**
- **Stockfish 19 Lite WASM (`nn-61e7af4bb97d.nnue`) vs Native Stockfish 19:**
  - Best-move agreement: **45.5%** (due to compact ~1.85 MB NNUE vs ~94.6 MB net)
  - Mean non-terminal absolute evaluation difference: **52.7 cp** (compared to 118.6 cp under legacy Stockfish 10).
