export type PlayerGameOutcomeKind = 'win' | 'loss' | 'draw' | 'ongoing' | 'unknown';

export interface PlayerOutcomeDisplay {
  outcome: PlayerGameOutcomeKind;
  label: string;
  shortLabel: string;
  badgeText: string;
}

export interface MatchScoreSummary {
  totalGames: number;
  finishedGames: number;
  ongoingGames: number;
  unknownGames: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  scorePercentage: number | null;
  displayText: string;
}

export interface PerformanceTierResult {
  sufficientData: boolean;
  label: string;
  evaluatedMoveCount: number;
  requiredMoves: number;
  tooltip: string;
}

export const MIN_MOVES_FOR_PERFORMANCE_BADGE = 10;

export function parseCanonicalResult(
  result?: string
): '1-0' | '0-1' | '1/2-1/2' | '*' | 'unknown' {
  const trimmed = (result || '').trim();
  if (trimmed === '1-0' || trimmed === '0-1' || trimmed === '1/2-1/2' || trimmed === '*') {
    return trimmed;
  }
  return 'unknown';
}

export function isFinishedGameResult(result?: string): boolean {
  const parsed = parseCanonicalResult(result);
  return parsed === '1-0' || parsed === '0-1' || parsed === '1/2-1/2';
}

/**
 * Authoritative side-specific game outcome mapper (fixes missing Loss labels CR-960
 * and contradictory '*' final outcomes CR-963).
 */
export function getPlayerOutcome(
  result: string | undefined,
  side: 'w' | 'b'
): PlayerOutcomeDisplay {
  const canonical = parseCanonicalResult(result);
  if (canonical === '1-0') {
    return side === 'w'
      ? { outcome: 'win', label: 'Winner (1-0)', shortLabel: 'Win', badgeText: 'Win (1-0)' }
      : { outcome: 'loss', label: 'Loss (1-0)', shortLabel: 'Loss', badgeText: 'Loss (1-0)' };
  }
  if (canonical === '0-1') {
    return side === 'b'
      ? { outcome: 'win', label: 'Winner (0-1)', shortLabel: 'Win', badgeText: 'Win (0-1)' }
      : { outcome: 'loss', label: 'Loss (0-1)', shortLabel: 'Loss', badgeText: 'Loss (0-1)' };
  }
  if (canonical === '1/2-1/2') {
    return {
      outcome: 'draw',
      label: 'Draw (1/2-1/2)',
      shortLabel: 'Draw',
      badgeText: 'Draw (1/2-1/2)',
    };
  }
  if (canonical === '*') {
    return {
      outcome: 'ongoing',
      label: 'Ongoing (*)',
      shortLabel: 'In Progress',
      badgeText: 'In Progress (*)',
    };
  }
  return {
    outcome: 'unknown',
    label: 'Unknown Result',
    shortLabel: 'Unknown',
    badgeText: 'Unknown',
  };
}

/**
 * Computes match score using ONLY finished games (`1-0`, `0-1`, `1/2-1/2`) in denominator (`CR-958`).
 * Ongoing (`*`) and unknown games never dilute finished match points or denominator.
 */
export function computeMatchScore(outcomes: PlayerGameOutcomeKind[]): MatchScoreSummary {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let ongoingGames = 0;
  let unknownGames = 0;

  for (const o of outcomes) {
    if (o === 'win') wins++;
    else if (o === 'draw') draws++;
    else if (o === 'loss') losses++;
    else if (o === 'ongoing') ongoingGames++;
    else unknownGames++;
  }

  const finishedGames = wins + draws + losses;
  const points = wins + draws * 0.5;
  const scorePercentage =
    finishedGames > 0 ? Math.round((points / finishedGames) * 1000) / 10 : null;
  const displayText =
    finishedGames > 0
      ? `${points}/${finishedGames} (${wins}W–${draws}D–${losses}L)`
      : 'No finished games';

  return {
    totalGames: outcomes.length,
    finishedGames,
    ongoingGames,
    unknownGames,
    wins,
    draws,
    losses,
    points,
    scorePercentage,
    displayText,
  };
}

/**
 * Formats estimated duration cleanly without contradictory strings like "~1 min (5s)" (`CR-958`).
 */
export function formatEstimatedDuration(estimatedSeconds: number): string {
  if (!Number.isFinite(estimatedSeconds) || estimatedSeconds <= 0) return '—';
  const rounded = Math.max(1, Math.round(estimatedSeconds));
  if (rounded < 60) {
    return `~${rounded}s`;
  }
  if (rounded < 120) {
    const mins = Math.floor(rounded / 60);
    const secs = rounded % 60;
    return secs === 0 ? `~${mins} min` : `~${mins} min ${secs}s`;
  }
  const mins = Math.round(rounded / 60);
  return `~${mins} min`;
}

/**
 * Gates grandmaster/master-tier badges strictly behind minimum meaningful evaluated decisions (`CR-970`).
 */
export function evaluatePerformanceTier(
  accuracy: number | null | undefined,
  evaluatedMoveCount: number,
  explicitSufficientData?: boolean
): PerformanceTierResult {
  if (accuracy === null || accuracy === undefined || !Number.isFinite(accuracy)) {
    return {
      sufficientData: false,
      label: 'Unavailable',
      evaluatedMoveCount,
      requiredMoves: MIN_MOVES_FOR_PERFORMANCE_BADGE,
      tooltip: 'Accuracy metric unavailable for this player.',
    };
  }

  const hasEnoughMoves =
    typeof explicitSufficientData === 'boolean'
      ? explicitSufficientData && evaluatedMoveCount >= MIN_MOVES_FOR_PERFORMANCE_BADGE
      : evaluatedMoveCount >= MIN_MOVES_FOR_PERFORMANCE_BADGE;

  if (!hasEnoughMoves) {
    return {
      sufficientData: false,
      label: `Insufficient data (${evaluatedMoveCount} ${evaluatedMoveCount === 1 ? 'move' : 'moves'})`,
      evaluatedMoveCount,
      requiredMoves: MIN_MOVES_FOR_PERFORMANCE_BADGE,
      tooltip: `At least ${MIN_MOVES_FOR_PERFORMANCE_BADGE} meaningful evaluated decisions are required before assigning a performance tier badge.`,
    };
  }

  let label: string;
  if (accuracy >= 90) label = 'Grandmaster Standard';
  else if (accuracy >= 80) label = 'Master Standard';
  else if (accuracy >= 70) label = 'Club Competitor';
  else label = 'Room for Growth';

  return {
    sufficientData: true,
    label,
    evaluatedMoveCount,
    requiredMoves: MIN_MOVES_FOR_PERFORMANCE_BADGE,
    tooltip: `Experimental single-game move precision tier based on ${evaluatedMoveCount} evaluated decisions (not an official rating or FIDE title).`,
  };
}
