# Open-Source Third-Party Licenses & Model Notices

Chess Review runs entirely client-side inside the user's browser and redistributes or loads the following open-source engines and neural-network models:

## 1. Stockfish 19 WASM (`stockfish@19.0.1`)
- **Upstream Engine:** Stockfish (https://github.com/official-stockfish/Stockfish)
- **WebAssembly Port:** stockfish.js v19.0.1 by Nathan Rugg (https://github.com/nmrugg/stockfish.js)
- **License:** GNU General Public License v3.0 (GPL-3.0). See [public/engines/STOCKFISH_LICENSE.txt](public/engines/STOCKFISH_LICENSE.txt).
- **Networks:**
  - Lite NNUE (`stockfish-19-lite-single.wasm`): `nn-61e7af4bb97d.nnue` (by Chris Bao / sscg13)
  - Full NNUE (`stockfish-19-single.wasm`): `nn-1a298aa575a0.nnue`

## 2. Maia-3 (`Maia3-5M` Human Move Prediction)
- **Research & Original Weights:** CSSLab, University of Toronto (`UofTCSSLab/Maia3-5M`, https://github.com/CSSLab/maia3, https://huggingface.co/UofTCSSLab/Maia3-5M)
- **Weights License:** GNU Affero General Public License v3.0 (AGPL-3.0)
- **Browser Inference Wrapper & ONNX Export:** `maia3-js@0.2.0` (`cemoss17/maia3-onnx`, MIT wrapper license; ONNX model exported from upstream `UofTCSSLab/Maia3-5M` weights). Source repository for this application: https://github.com/HariAcharyaKhatri/Chess-Review.

## 3. ONNX Runtime Web (`onnxruntime-web`)
- **Project:** Microsoft ONNX Runtime (https://github.com/microsoft/onnxruntime)
- **License:** MIT License

## 4. Application Core & Chess Libraries
- `chess.js`, `react`, `react-router-dom`, `recharts`, `lucide-react`, `idb`, `tailwindcss`: MIT / BSD-compatible open-source licenses.
