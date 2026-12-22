# Worker Performance Report

- **Adaptive Multi-Worker Pool**: Single-threaded Stockfish 19 NNUE Lite (`1.85 MB` WASM) workers scale dynamically up to 4 workers bounded by logical CPU cores, memory hints, hash size, and measured main-thread lag (`src/analysis/workerPoolCoordinator.ts`).
- **Deterministic Node Budgets (measured on 67-position `scripts/game_189028275404.pgn`)**:
  - `Lite d12 nodes 18000 mt350`: **0.67 s/game** (`avgDepth 11.9`)
  - `Lite d15 nodes 45000 mt450`: **4.10 s/game** vs `58.3 s` unbounded (**14.2× faster**, `avgDepth 14.6`)
  - `Lite d18 nodes 75000 mt650`: **6.32 s/game** vs `163.2 s` unbounded (**25.8× faster**, `avgDepth 15.8`)
  - `Full d15 nodes 45000 mt450`: **7.76 s/game** (`avgDepth 14.4`)
- **Opening Lookup**: O(N) `traceOpeningFromParsedMoves()` runs in **0.0188 ms** vs **84.72 ms** repeated prefix replay (**4,502× faster**).
- **UI Overhead**: Move-Only processing UI unmounts `<ChessBoard>` completely during active single-game and batch processing.
- **Shared Eval Cache**: Bounded LRU cache shared across parallel workers, keyed by exact position + halfmove clock, engine build, NNUE network, depth, multipv, and `nodeLimit`, rejecting restricted `searchMoves`.
