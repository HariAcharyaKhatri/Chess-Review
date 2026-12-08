# Chess Review — Final QA, Engine Parity & Release-Quality Audit Report

**Project:** Chess Review  
**Repository:** https://github.com/HariAcharyaKhatri/Chess-Review  
**Live Deployment:** https://hariacharyakhatri.github.io/Chess-Review/  
**Verified Release Commits & GitHub Actions Runs:**  
- `a8b3212` — Stage-1 fixes (`CR-01` – `CR-09`) — https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48087424792 (`success`)  
- `50ef4bb` — Desktop `1280x800` ReviewPage header/board overlap fix — https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48092293306 (`success`)  
- `8c72d97` — Stage-2 accuracy null/unavailable states & regression tests — https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48097780736 (`success`)  
- `7816cb6` — Tablet `768px` navbar overflow fix — https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48101800242 (`success`)  
- `93f8b78` — Terminal `mate 0` handling, legacy compatibility & Stockfish 10 vs 19 parity benchmark — https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48112132305 (`success`)  
- `5b0066b` — Mobile `Stockfish Live` variation overflow fix (`min-w-0`, `overflow-x-hidden`) — https://github.com/HariAcharyaKhatri/Chess-Review/actions/runs/48115636794 (`success`)  

---

## 1. Stage-1 & Stage-2 Issue Resolution Summary (`CR-01` – `CR-09` + `UI-01`, `UI-02`, `UI-03`)

| ID | Issue Summary | Fix Implemented | Live Verification | Status |
|---|---|---|---|---|
| **CR-01** | Sample game mismatch & silent fallback on missing `?gameId=` | `handleLoadSample()` persists via `saveGamesIdempotent`; `ReviewPage` renders `"Requested Game Not Found"` | `#/import` -> `Load Sample Game` -> `Open Board` opens `Gukesh vs Sindarov`; invalid ID shows error | **Fixed and Verified** |
| **CR-02** | First-run Stockfish timeout / `uciok`-without-`readyok` hang | `EngineClient.init(15000)` enforces `uciok` & `readyok`; `applySettings()` awaits `init()`; 1-retry worker reset | Cold DB 82-ply `Deep (d15)` Byrne–Fischer & 67-ply `Balanced (d12)` Gukesh–Sindarov completed without reload | **Fixed and Verified** |
| **CR-03** | Unanalyzed Stats & Compare displayed `100%` / `0%` | `AccuracyService` & `PlayerAnalytics` return `null` when unevaluated; UI shows `"Not analyzed"` / `"N/A"` | `#/player` and `#/compare` show `"Not analyzed"` / `"N/A"` before analysis | **Fixed and Verified** |
| **CR-04** | Phase double-counting, hardcoded `100%`, drill clarity | Strict 1-phase allocation; `{activeMove.accuracy}%`; `opening.plies > 0` guard; early-ply drill note | Verified per-move accuracy and phase breakdown on `#/review` & `#/report` | **Fixed and Verified** |
| **CR-05** | Chess.com / Lichess import limit defaulted to 30 | Default `gameLimit` set to `10` (`"Last 10 Games"`) | Both tabs default to `"10"` | **Fixed and Verified** |
| **CR-06** | Headerless multi-PGN splitting & duplicate imports | Blank-line + result splitting; deterministic 32-bit FNV-1a IDs; `saveGamesIdempotent()` | Re-importing `1. d4 d5 *` skipped duplicate (`Imported: 0, Skipped: 1`) | **Fixed and Verified** |
| **CR-07** | Partial-invalid multi-PGN lacked error reasons | `parseMultiPgnDetailed()` + Import Summary UI (`Detected / Imported / Skipped / Invalid` + reason) | `1. d4 d5 *\n\n1. e5 *` reported `Detected: 2, Imported: 1, Invalid: 1` with reason | **Fixed and Verified** |
| **CR-08** | Batch Analysis auto-selected 10 games | Initial `selectedIds = new Set()`; quick selection buttons & Step 3 preview | `#/analysis` starts at `0`; 2-game Depth 10 batch completed `2 / 2` | **Fixed and Verified** |
| **CR-09** | Settings JSON restore ignored `settings` | `importData(json, mode)` restores `settings` with Replace vs Merge prompt | Restored `depth: 15`, `boardTheme: "blue"`, `movetimeMs: 2000` across reload | **Fixed and Verified** |
| **UI-01** | Desktop `1280x800` ReviewPage header/player-bar overlap | `justify-start`, `calc(100vh-360px)` board cap, removed `lg:overflow-hidden` clip | `headerRect.bottom (130.90) <= topPlayerRect.top (140.90)` (10px gap, 0 overlap) | **Fixed and Verified** |
| **UI-02** | Tablet `768x1024` navbar overflow | Changed medium nav from `hidden md:flex` to `hidden lg:flex` (`Navbar.tsx`) | Hamburger `right = 738.4 <= 768`; drawer fits `<= 746.4`; `0` console errors | **Fixed and Verified** |
| **UI-03** | Mobile `375x812` `Stockfish Live` variation horizontal overflow | Added `min-w-0` on grid columns & Multi-PV buttons, `overflow-x-hidden` on `ReviewPage` | `#root/body/header/main/nav` all `369.6px <= 375px` with Multi-PV active | **Fixed and Verified** |

---

## 2. Independent Engine Validation & Parity Benchmark (Stage-3)

- **Reproducible Benchmark Script:** [scripts/benchmark-engine-parity.mjs](file:///d:/HARI%20KHATRI/Chess%20Review/scripts/benchmark-engine-parity.mjs)  
- **Retained Benchmark Data:** [benchmarks/stockfish-parity-results.json](file:///d:/HARI%20KHATRI/Chess%20Review/benchmarks/stockfish-parity-results.json)  

### Engine Configurations Compared (`Depth = 12`, `Hash = 32 MB`, `Threads = 1`, `movetime = 2500 ms`)
1. **Browser Engine:** `Stockfish 2019-08-15 Multi-Variant` (`stockfish.js@10.0.2`, classical HCE evaluation, single-threaded Web Worker, no NNUE, 32 MB memory cap, Syzygy disabled). Note: `AnalysisPage.tsx` was updated from `"Stockfish 16+ WASM"` to `"Stockfish 10 WASM"` to accurately reflect the shipped engine.
2. **Independent Native Reference Engine:** Official `Stockfish 19` (`stockfish-windows-x86-64-universal.exe`, NNUE evaluation, constrained to `Hash = 32`, `Threads = 1` for parity).

### 22-Position Benchmark Results (Opening, Middlegame, Endgame, Tactical, Forced Mate, Terminal Checkmate)
- **Positions Evaluated:** `22` (White-to-move and Black-to-move across all phases).
- **Best-Move Agreement:** `12 / 22` (`54.5%`).
- **Mean Absolute Centipawn Difference (`|delta_cp|`, non-terminal):** `118.6 cp`.
- **Mate & Perspective Verification:**
  - Exact mate-distance match on `EG-05` (`mate: 2`), `FM-02` (`mate: 1`), and `TM-01` (`mate: 1` normalized to White's perspective).
  - 100% consistent White-normalized score sign on all White-to-move and Black-to-move positions (`OP-04`: `-444` vs `-631`; `OP-05`: `-427` vs `-699`; `MG-02`: `-849` vs `-814`; `FM-03`: `-1323` vs `-785`).

### Complete-Game Benchmark & Accuracy Algorithm Isolation
Evaluating all unique positions in both complete games with **both** engines and applying the **exact same** `AccuracyService` winning-chance model (`Depth = 12`, `Hash = 32`, `Threads = 1`):

| Game | Plies | Best-Move Agreement | Browser Stockfish 10 (W / B Acc, ACPL) | Native Stockfish 19 NNUE (W / B Acc, ACPL) |
|---|---|---|---|---|
| **Donald Byrne vs Robert James Fischer (1956)** | 82 | `58.5%` | `85.4% / 92.6%` (`63.4 / 27.3 cp`) | `93.2% / 98.9%` (`55.6 / 9.2 cp`) |
| **Gukesh, Dommaraju vs Sindarov, Javokhir (2024)** | 67 | `50.7%` | `87.2% / 81.4%` (`40.9 / 60.5 cp`) | `95.2% / 91.4%` (`17.0 / 37.7 cp`) |

**Key Engineering Finding:**  
The `AccuracyService` winning-chance model is **not** under-scoring GM play: when supplied with modern NNUE Stockfish 19 evaluations, the exact same accuracy formula scores **Gukesh–Sindarov at `95.2% / 91.4%`** and **Fischer's Game of the Century at `98.9%` (`9.2 cp` ACPL)**. The ~8–10% difference from Stockfish 19 / Chess.com is caused by the **browser Stockfish 10 classical HCE engine** (`stockfish.js@10.0.2`), which diverges from NNUE on ~42–49% of quiet GM positional moves.

---

## 3. Mate-in-Zero, Invalid Scores, Missing Data & Legacy Compatibility Audit

- **Terminal Checkmate (`mate 0`) Bug Fixed:** `stockfish.js` (`Stockfish 2019-08-15`) emits `info depth 0 score mate 0` **without** emitting `bestmove (none)` on terminal checkmate positions, which previously caused an 8-second safety-timeout stall and mapped `mate 0` to `0 cp` (50% draw).
  - `EngineClient.evaluatePosition` (`src/engine/engineClient.ts`) now short-circuits terminal `isCheckmate()` (`{ type: 'mate', value: turn === 'b' ? 1 : -1 }`) and `isStalemate() / isInsufficientMaterial()` (`{ type: 'cp', value: 0 }`) immediately via `chess.js`.
  - `EngineClient.handleEngineLine`, `UciParser.formatScore` (`src/engine/uciParser.ts`), and `AccuracyService.scoreToCentipawns` (`src/chess/accuracy.ts`) preserve `-0` / `+0` mate perspective (`±2500 cp`, `'M0'` / `'-M0'`).
- **Invalid/Non-Finite Evals & Empty Samples:** `calculateMoveAccuracy`, `calculateAggregateMetrics`, and `calculatePerformanceRating` return `null` instead of `100%` or `0%`; `AccuracyCard`, `GameReportPage`, `ReviewSummary`, `GameTable`, `SessionAnalysisPage`, `PlayerPage`, and `ComparePage` display `N/A` / `—` / `Unevaluated`.
- **Legacy Saved Analysis Compatibility:** `AccuracyCard` and `GameReportPage` use nullish coalescing (`??`) for optional `whitePerformanceRating` / `blackPerformanceRating`; `calculatePhaseMetrics` handles legacy `MoveAnalysis` objects missing optional `phase` or `isEvaluated` fields.

---

## 4. Automated Test, Build & Cross-Browser / Mobile Verification

- **Vitest (`npm test`):** **12 test files passed (12/12)**, **86 tests passed (86/86)**, **0 failed, 0 skipped**.
- **TypeScript (`npx tsc --noEmit`):** **0 errors**.
- **Production Build (`npm run build`):** `dist/` built cleanly (`5.19s`).
- **Chromium (`webview_browser`) Live E2E (`https://hariacharyakhatri.github.io/Chess-Review/`):**
  - Fresh-browser 82-ply `Deep (d15)` Byrne–Fischer (`White: 85.6% / 54.2 cp`, `Black: 92.3% / 82.1 cp`, separate W/B display).
  - Complete 2-game `Fast (d10)` batch (`Byrne–Fischer: W 81.7% / B 91.2%`; `Gukesh–Sindarov: W 85.7% / B 81.5%`, `2 / 2` completed).
  - Interactive presets (`d10/d12/d15`), Multi-PV Live Engine, Eval Graph click navigation, `Theory` tab replay + `Return to Game`, and manual colored arrows.
  - All 10+ routes checked across Desktop (`1280x800`), Tablet (`768x1024`), and Mobile (`375x812` & `390x844`) with **0 console errors**.
- **Mobile Touch & Viewport E2E (`375x812` & `390x844`):**
  - Verified tap-to-move (`e2 -> e4`), `Back to Game`, `Draw` mode tap-to-draw (`g1 -> f3` SVG arrow), `Theory` tab tap (`3. Bc4`) + `Return to Game`, `MobileBottomNav` taps, and post-fix `Stockfish Live` Multi-PV widths (`#root/body/header/main/nav = 369.6px <= 375px`, `0` horizontal scroll, `0` console errors).
- **Microsoft Edge (`msedge.exe` headless CDP, `1280x800`):**
  - Verified `#/`, `#/import`, `#/analysis`, `#/review`, `#/openings`, `#/player`, `#/compare`, `#/settings` on live GitHub Pages: `noOverflow: true` on all 8 routes, `errors: []` (`0` exceptions, `0` console errors).

---

## 5. Remaining Limitations

1. **Mozilla Firefox:** Not installed in the local Windows environment (`C:\Program Files\Mozilla Firefox\firefox.exe` absent), so live Firefox execution was not performed; Chromium (via Playwright/webview) and Microsoft Edge were both tested directly against the live deployment.
2. **Mobile Rank-1 Tap Scroll:** On `375x812` mobile `#/review`, rank 1 (`g1`) can sit near/behind the fixed `MobileBottomNav` bar at initial scroll, requiring scrolling the board into view before tapping rank 1 squares.
3. **Desktop Manual Arrow Gesture:** On desktop in `Draw` mode, right-click drag draws colored SVG arrows, whereas left-click drag moves pieces rather than drawing arrows.
