# Theme Architecture (Dark, Light & System)

Implemented in `src/utils/themeManager.ts`, `src/index.css`, `tailwind.config.js`, and pre-render initialization in `index.html`.

## Anti-Flash Initialization
An inline script inside `<head>` of `index.html` reads `localStorage.getItem('theme')` (`dark` | `light` | `system`) and resolves `(prefers-color-scheme: dark)` synchronously before React mounts, setting `.dark` or `.light` on `document.documentElement`.

## Supported Modes
1. **Dark (`#262522` Charcoal):** Reduced blue saturation compared to legacy slate; warm charcoal surfaces (`#302E2B` / `#3A3935`) keep chess pieces and evaluation graphs cleanly readable.
2. **Light (`#F1F0EC` Warm Paper):** Independent crisp white (`#FFFFFF`) card surfaces, subtle neutral borders (`#DAD9D3`), accessible green accents (`#527F2C`), and darkened status typography (`#2f6b1e`, `#0369a1`, `#b45309`, `#be123c`).
3. **System:** Tracks `window.matchMedia('(prefers-color-scheme: dark)')` live `'change'` events without overriding persisted choice.

## Board & Chart Independence
- **Chessboard Independence:** Application theme (`Dark` / `Light` / `System`) never alters chessboard square palettes (`Classic Green`, `Walnut Brown`, `Ocean Blue`, `Neutral Gray`, `FIDE Tournament`) or piece artwork (`Chessnut`, `Cburnett`, `Merida`, `Fantasy`).
- **Evaluation Bar Contrast:** `EvaluationBar.tsx` uses explicit monochrome contrast (`#292724` Black vs `#F5F5F4` White) immune to Light Mode card background overrides.
- **Charts & Radar:** `RadarChart.tsx` subscribes to `'chess-theme-change'` and `MutationObserver` to swap grid strokes (`#4A4842` dark vs `#D5D4CE` light), radial labels, and PNG canvas backdrops cleanly; `AnalysisGraph.tsx` and Recharts tooltips use semantic CSS custom properties (`--surface`, `--chart-grid`, `--chart-label`).
