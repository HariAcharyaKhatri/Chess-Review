# Acharya Hari Coach

- **Concepts**: **252 distinct bilingual (English & Hindi) position-detectable principles** (`140` core in `src/coach/principles.ts` + `112` extended in `src/coach/extendedPrinciples.ts`) spanning Opening, Tactics, Rook & Queen Strategy, Pawn Structures, Positional Chess, Endgame, and Practical Chess.
- **Voice & Sound**: Natural spoken English & Hindi move conversion in `src/coach/speech.ts` with automatic cancellation of stale utterances on move change.
- **Rating-Aware Guidance**: `src/services/ratingCoachingService.ts` maps sample-gated rating bands (`<800`, `800–1200`, `1200–1600`, `1600–2000`, `2000+`) to actionable study priorities and real chess book references, with explicit `1–9` (Insufficient), `10–19` (Preliminary), `20–49` (Developing), and `50+` (Supported) confidence labels.
