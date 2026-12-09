# Player Skill Assessment Methodology (Phase 6)

## Evidence-Based Metrics (`src/services/skillAssessmentService.ts`)
- **Opening Knowledge:** Mean non-forced move accuracy during opening plies (`>= 2` games, `>= 8` opening moves required).
- **Mistake Avoidance:** Blunder frequency per evaluated non-forced move (`>= 15` moves required).
- **Advantage Conversion:** Mean move accuracy when expected score `>= 80%` (`>= 6` moves required).
- **Defensive Resilience:** Mean move accuracy when expected score `<= 35%` (`>= 6` moves required).
- **Endgame Technique:** Mean non-forced move accuracy in endgame plies (`>= 8` endgame moves required).

## Safeguards
- Any metric below minimum sample thresholds returns `null` (`"Insufficient data"`) rather than fabricated scores.
- Assessments can be filtered independently by time control (`bullet`, `blitz`, `rapid`, `classical`) so Bullet results are never conflated with Classical skill.
