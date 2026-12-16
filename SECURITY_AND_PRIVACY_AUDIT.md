# Security & Privacy Audit (Phase 9.4)

**Scope:** 100% client-side SPA hosted statically via GitHub Pages (`https://hariacharyakhatri.github.io/Chess-Review/`). Static analysis, sink auditing, PGN/FEN/URL/JSON/SVG input hardening, Fair Play guards, and dependency vulnerability triage (`npm audit`).

---

## 1. Privacy & Data Boundaries

- **Zero Server Telemetry / Zero API Key Exposure:** All Stockfish 19 WASM evaluations, Maia-3 5M ONNX human inference, PGN parsing, and analytics run purely in browser Web Workers / main thread memory. External requests occur strictly upon explicit user action to public read-only chess endpoints (`api.chess.com`, `lichess.org`, `tablebase.lichess.ovh`, or user-specified `https://`/`http://` PGN feeds).
- **Local Persistence Boundary:** Games, analyses, settings, and player profiles stay local inside the user's browser (`IndexedDB` & `localStorage`) with full user-controlled JSON backup export and instant wipe (`Settings -> Data & Storage -> Clear Data`).

---

## 2. Code Security & Injection Surface Audit

| Attack Surface | Verification Result | Safeguards in Place |
| :--- | :---: | :--- |
| **DOM / XSS Sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`)** | **0 occurrences** | Verified across `src/` via codebase scan; React JSX auto-escaping handles all rendered strings (`white`, `black`, `event`, PGN comments). |
| **PGN Header & Sanitized Metadata Injection** | **Verified Safe** | `PgnParser.sanitizeHeader()` strips control chars and angle-bracket tags (`<`, `>`). `chess.js` strictly validates move legality; BOM (`\uFEFF`) handled safely without parser crashes. |
| **FEN Validation (`ChessBoard` & `PositionService`)** | **Hardened in 9.4** | Wrapped `PositionService.getBoard()` in `try/catch` falling back cleanly instead of throwing uncaught React render errors on malformed URL/state FENs. |
| **External Feed URL Handling (`LiveProvidersService.fetchExternalPgnFeed`)** | **Fixed in 9.4** | Enforces strict `URL` parsing and allows only `https:` or `http:` schemes (blocks `javascript:`, `data:`, `file:` schemes; verified by Vitest). |
| **JSON Backup Import Validation (`StorageService.importData`)** | **Verified Safe** | Validates JSON structure (`Array.isArray(data.games \|\| data.gameSummaries)`), ranges-checks imported numeric/theme/piece settings (`isValidBoardTheme`, `isValidPieceStyle`, bounded depth/multipv), and rejects malformed payloads before touching DB state. |
| **External Links (`target="_blank"`)** | **Verified Safe** | All external reference links include `rel="noreferrer"` / `rel="noopener noreferrer"`. |
| **SVG Piece Rendering (`public/pieces/*.svg` & Radar SVG)** | **Verified Safe** | Bundled static SVGs rendered via `<img>` (no inline script execution) plus pure React declarative SVG for `RadarChart`. |
| **Live Chess Competitive Fair Play Safeguard** | **Verified Active** | `LiveSpectatorService.isFairPlayRestricted()` disables live Stockfish analysis on ongoing (`*`) games matching `fairPlayUsername`. |

---

## 3. Dependency Vulnerability Audit (`npm audit`)

Inspected using both `npm audit --omit=dev --json` (runtime production bundle) and full `npm audit --json` (including build/test devDependencies):

1. **Runtime Production Dependencies (`npm audit --omit=dev`):**
   - `2` transitive/direct advisories reported solely in **`react-router` / `react-router-dom` (`6.30.6`)** (`1` moderate, `1` high: open redirect in `<Link>`/`useNavigate` path normalization & React Router SSR hydration `deserializeErrors`).
   - **Risk Assessment for Chess Review:** Low exploitability — Chess Review is a client-side `HashRouter` SPA with zero SSR hydration (`deserializeErrors`) and zero server `redirect()` responders, and user routes use centralized typed encoding (`src/utils/routes.ts`). Keeping `6.30.6` preserves stability on React 18 until a backwards-compatible React Router v6 patch or planned v7 upgrade is tested.
2. **Development/Test Dependencies (`devDependencies` only — never shipped to production `./dist`):**
   - `8` advisories in `vitest` (`<= 4.1.10`), `vite` (`<= 6.4.3`), `esbuild` (`<= 0.24.2`), `tinypool`, `ws`, `semver`, `vite-node`, `@vitest/mocker`.
   - **Mitigation:** These tools execute only during local/CI build and test commands (`npm test`, `npm run build`), never in users' browsers; Vite dev server is bound locally only during development.
