import React from 'react';
import { Crown, ArrowRight } from 'lucide-react';
import { TurningPointItem } from '../../chess/turningPointSelector';

interface TurningPointCardProps {
  item: TurningPointItem;
  isSelected: boolean;
  compactRow?: boolean;
  onSelect: (item: TurningPointItem) => void;
  onSelectPlayedMove?: (item: TurningPointItem) => void;
  onSelectBetterMove?: (item: TurningPointItem) => void;
}

const CLASSIFICATION_STYLES: Record<string, string> = {
  blunder: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/40',
  missed_win: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
  mistake: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/40',
  inaccuracy: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
};

export const TurningPointCard: React.FC<TurningPointCardProps> = ({
  item,
  isSelected,
  compactRow = false,
  onSelect,
}) => {
  const rankBadge = String(item.rank).padStart(2, '0');
  const clsBadgeStyle =
    CLASSIFICATION_STYLES[item.classification] ||
    'bg-surface-subtle text-ink-secondary border-edge';

  if (compactRow && !isSelected) {
    return (
      <button
        type="button"
        data-testid={`turning-point-card-${item.rank}`}
        onClick={() => onSelect(item)}
        className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-edge transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-surface border border-edge text-ink-muted shrink-0">
            #{rankBadge}
          </span>
          <span
            className={`w-2.5 h-2.5 rounded-sm shrink-0 border ${
              item.turn === 'w'
                ? 'bg-stone-100 border-stone-400'
                : 'bg-stone-800 border-stone-600'
            }`}
            title={`${item.sideLabel} move`}
          />
          <span className="font-mono font-bold text-xs text-ink shrink-0">
            {item.playedLabel}
          </span>
          {item.rank === 1 && (
            <span className="hidden sm:inline-flex items-center gap-0.5 text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30 shrink-0">
              Biggest
            </span>
          )}
          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${clsBadgeStyle}`}>
            {item.classificationLabel}
          </span>
          <span className="text-[11px] text-ink-muted truncate hidden md:inline">
            {item.playerName}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs">
          {item.probLossPct !== null && (
            <span className="font-mono font-bold text-rose-500 dark:text-rose-400">
              -{item.probLossPct}%
            </span>
          )}
          <span className="font-mono text-[11px] text-success font-semibold hidden sm:inline">
            Best: {item.bestLabel}
          </span>
          <ArrowRight className="h-3.5 w-3.5 text-ink-muted" />
        </div>
      </button>
    );
  }

  return (
    <div
      data-testid={`turning-point-card-${item.rank}`}
      className={`rounded-2xl border transition-all ${
        isSelected
          ? 'bg-surface-raised border-success ring-1 ring-success shadow-md'
          : 'bg-surface-subtle/80 hover:bg-surface-raised border-edge hover:border-edge-strong'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(item)}
        className="w-full text-left p-2.5 sm:p-3 cursor-pointer"
        aria-pressed={isSelected}
      >
        {/* Top Row: Rank + Highlight Tag + Classification */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-md border ${
                isSelected
                  ? 'bg-accent text-accent-foreground border-accent'
                  : 'bg-surface text-ink-secondary border-edge'
              }`}
            >
              {rankBadge}
            </span>
            {item.rank === 1 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/35">
                <Crown className="h-3 w-3" />
                Biggest Turning Point
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                item.turn === 'w'
                  ? 'bg-stone-100 text-stone-900 border-stone-300'
                  : 'bg-stone-800 text-stone-100 border-stone-600'
              }`}
            >
              {item.sideLabel}
            </span>
            <span className="text-xs text-ink-secondary font-medium truncate max-w-[130px] sm:max-w-[180px]">
              {item.playerName}
            </span>
          </div>

          <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md border shrink-0 ${clsBadgeStyle}`}>
            {item.classificationLabel}
          </span>
        </div>

        {/* Headline: Played Move + Stronger Move */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 mb-1">
          <div className="flex items-baseline gap-2">
            <span className="text-sm sm:text-base font-extrabold font-mono text-ink">
              {item.playedLabel}
            </span>
            <span className="text-xs font-mono text-ink-muted">
              Eval: <strong className="text-ink">{item.evalTransitionDisplay}</strong>
            </span>
          </div>
          <div className="text-xs font-mono font-bold text-success">
            Better: <span>{item.bestLabel}</span>
          </div>
        </div>

        {/* Probability Change Badge + Reason */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-surface border border-edge text-ink-secondary shrink-0">
            <span className="text-ink-muted">{item.probabilityLabel}:</span>
            <span className="font-mono font-bold text-ink">{item.probabilityTransitionDisplay}</span>
          </span>
          <span className="text-xs text-ink-secondary line-clamp-1">
            {item.explanation.simpleSummary}
          </span>
        </div>
      </button>
    </div>
  );
};
