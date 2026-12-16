# Chess Review Design System (Phase 9.3)

## Palette & Surface Hierarchy
Chess Review uses a warm charcoal dark palette (`#262522` application background, `#302E2B` primary surfaces, `#211F1C` navigation sidebar) paired with a neutral stone-paper light palette (`#F1F0EC` background, `#FFFFFF` cards), using CSS custom properties mapped inside `tailwind.config.js` and `src/index.css`:

- **`bg-app`** (`--app-background`): Main viewport canvas.
- **`bg-nav`** (`--nav-background`): Primary desktop sidebar & mobile header/bottom bar.
- **`bg-surface`** / **`bg-surface-raised`** / **`bg-surface-subtle`**: Cards, elevated panels, and inset controls.
- **`bg-surface-hover`** / **`bg-surface-selected`**: Interactive hover and active selection states.
- **`text-ink`** / **`text-ink-secondary`** / **`text-ink-muted`**: Primary headings/values, body prose, and metadata.
- **`border-edge`** / **`border-edge-strong`**: Subtle section dividers and crisp input/board frames.
- **`accent`** (`#81B64C` dark / `#527F2C` light): Restrained chess-platform green action accent, replacing legacy teal/navy gradients.

## Typography Scale
- **Page Heading (`h1`):** `text-2xl sm:text-3xl font-extrabold tracking-tight` (24–30px).
- **Section Heading (`h2`):** `text-base sm:text-lg font-bold` (16–18px).
- **Body & Navigation:** `text-sm` (14px) with comfortable contrast (`--text-primary` / `--text-secondary`).
- **Metadata & Badges:** `text-xs` (12px) minimum for standard descriptive labels; `font-mono` reserved strictly for engine evaluations, FENs, SAN notation, ratings, and accuracy percentages.

## Navigation Architecture (`src/components/Navbar.tsx`, `src/components/MobileBottomNav.tsx`)
- **Desktop (`md+`):** Collapsible left sidebar (`224px` expanded / `68px` collapsed, persisted in `localStorage`) grouped into **Analyse**, **Learn**, **Explore**, and **Manage**, keeping **Stats** (`/player`) and **Live** (`/live`) permanently accessible.
- **Mobile (`< md`):** Single top header (brand, quick `Live`/`Stats` links, `More` dropdown, theme switcher, drawer toggle) plus fixed 5-item bottom bar (`Home`, `Review`, `Analyse`, `Live`, `Stats`) with zero simultaneous desktop/mobile duplication.
