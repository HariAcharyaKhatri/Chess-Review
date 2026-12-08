# Human Move Prediction (Maia-3 ONNX)

Chess Review integrates **Maia-3 (`maia3_5m.onnx`, ~22.6 MB)** via `maia3-js@0.2.0` and `onnxruntime-web@1.31.1` for real client-side neural human move prediction.

## Architecture & Browser Delivery
- **Zero Cloud Inference:** All forward passes execute locally inside the user's browser via ONNX Runtime Web WASM SIMD (`numThreads: 1` when `crossOriginIsolated` is absent, such as GitHub Pages).
- **Strict Lazy Loading:** Maia-3 weights and ONNX Runtime artifacts (`public/models/maia3_5m.onnx`, `public/ort/*`) are never downloaded on Home, Import, or standard engine review pages. They load only when the user opens the **Human** tab or toggles Human Prediction on.
- **Temporal History Conditioning:** Up to 7 prior FENs along the current mainline/variation are supplied via `priorFens` alongside the active board position.
- **Legality Guarantee:** Only legal UCI moves decoded from Maia-3's masked policy vector are returned, converted cleanly to SAN, plus the remaining tail mass shown as `Other legal moves`.

## Skill Conditioning & Scale Disclosure
- Supports presets (`Beginner 800`, `Intermediate 1200`, `Advanced 1600`, `Expert 1900`, `Master 2200`, `Grandmaster 2500`), numeric `Self Elo` / `Opponent Elo` inputs clamped to `[600, 2600]`, and PGN metadata autofill.
- **Important Scale Note:** Maia-3 was trained on Lichess human games, so Elo inputs follow the Lichess rating scale, which runs higher than FIDE/USCF OTB ratings.
- **Personalization Scope:** Predictions reflect general Elo-conditioned human behavior across millions of Lichess games, not custom fine-tuning on a specific individual user profile.

## Browser Validation Results (`benchmarks/maia3-validation-results.json`)
Measured directly in headless Chromium (`onnxruntime-web` WASM backend):
- Cold ONNX session load: **1,377 ms** | Forward pass latency: **36–53 ms/position**
- **Beginner (~800 held-out, 47 plies):** 57.4% Top-1, 80.9% Top-3, 0 illegal moves
- **Club (~1200 held-out, 67 plies):** 59.7% Top-1, 79.1% Top-3, 0 illegal moves
- **GM (~2500 WCC 2026 Gukesh–Sindarov G12, 58 plies):** 43.1% Top-1, 63.8% Top-3, 0 illegal moves
- **Rating Sensitivity (Italian Game):** At 800 Elo `O-O` leads (`36.2%`, Draw `3.0%`); by 2500 Elo `d6` prophylaxis leads (`57.2%`, Draw `9.4%`).
