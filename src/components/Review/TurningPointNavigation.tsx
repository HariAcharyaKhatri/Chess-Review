import React from 'react';
import { ChevronLeft, ChevronRight, CheckCircle2, RotateCcw } from 'lucide-react';
import { TurningPointItem } from '../../chess/turningPointSelector';

interface TurningPointNavigationProps {
  allMistakes: TurningPointItem[];
  activeTurningPointPly: number | null;
  onSelectMistake: (item: TurningPointItem) => void;
}

export const TurningPointNavigation: React.FC<TurningPointNavigationProps> = ({
  allMistakes,
  activeTurningPointPly,
  onSelectMistake,
}) => {
  if (allMistakes.length === 0) return null;

  const activeIdx =
    activeTurningPointPly !== null
      ? allMistakes.findIndex((m) => m.ply === activeTurningPointPly)
      : -1;

  const isAtStart = activeIdx <= 0;
  const isAtEnd = activeIdx >= allMistakes.length - 1;

  const handlePrevious = () => {
    if (activeIdx > 0) {
      onSelectMistake(allMistakes[activeIdx - 1]);
    } else if (activeIdx === -1) {
      onSelectMistake(allMistakes[0]);
    }
  };

  const handleNext = () => {
    if (activeIdx === -1) {
      onSelectMistake(allMistakes[0]);
    } else if (activeIdx < allMistakes.length - 1) {
      onSelectMistake(allMistakes[activeIdx + 1]);
    }
  };

  return (
    <div
      className="rounded-xl bg-surface-subtle border border-edge p-2.5 flex flex-wrap items-center justify-between gap-2"
      data-testid="turning-point-navigation"
    >
      <button
        type="button"
        data-testid="btn-prev-mistake"
        onClick={handlePrevious}
        disabled={activeIdx !== -1 && isAtStart}
        title="Previous Mistake (P)"
        className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-hover border border-edge text-xs font-bold text-ink cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <ChevronLeft className="h-4 w-4" />
        <span>Previous Mistake</span>
      </button>

      <div className="text-center px-2">
        {activeIdx >= 0 ? (
          <div className="text-xs font-mono font-bold text-ink" data-testid="mistake-counter">
            Mistake {activeIdx + 1} of {allMistakes.length}
          </div>
        ) : (
          <div className="text-xs font-mono text-ink-secondary" data-testid="mistake-counter">
            {allMistakes.length} {allMistakes.length === 1 ? 'Mistake' : 'Mistakes'}
          </div>
        )}
      </div>

      {isAtEnd ? (
        <div className="flex items-center gap-1.5">
          <span
            data-testid="review-complete-badge"
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface-selected border border-success/40 text-xs font-bold text-success"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Review Complete</span>
          </span>
          {allMistakes.length > 1 && (
            <button
              type="button"
              data-testid="btn-restart-mistakes"
              onClick={() => onSelectMistake(allMistakes[0])}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface hover:bg-surface-hover border border-edge text-xs font-semibold text-ink cursor-pointer transition-colors"
              title="Jump back to first chronological mistake"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Start Again</span>
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          data-testid="btn-next-mistake"
          onClick={handleNext}
          title="Next Mistake (N)"
          className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-bold cursor-pointer transition-colors shadow-sm"
        >
          <span>{activeIdx === -1 ? 'First Mistake' : 'Next Mistake'}</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};
