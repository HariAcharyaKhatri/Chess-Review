import React from 'react';
import {
  RotateCcw,
  Play,
  GitBranch,
  ChevronLeft,
  ChevronRight,
  Cpu,
  AlertCircle,
  Eye,
  Lightbulb,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { TurningPointItem } from '../../chess/turningPointSelector';
import { CoachLevel } from '../../services/coachService';
import { WdlProbability } from '../../types/chess';
import { formatWdlDisplay } from '../../chess/wdlUtils';

export type ComparisonViewMode = 'before' | 'played' | 'better';

interface MoveComparisonProps {
  item: TurningPointItem;
  mode: ComparisonViewMode;
  activeMainlinePly: number;
  totalMainlinePlies: number;
  activeVariationIndex: number;
  coachLevel: CoachLevel;
  onChangeCoachLevel: (level: CoachLevel) => void;
  onSelectBeforeMove: () => void;
  onSelectPlayedMove: () => void;
  onStepPlayedMove: (delta: -1 | 1) => void;
  onSelectBetterMove: () => void;
  onStepBetterMove: (index: number) => void;
  onResetPosition: () => void;
  onAnalyseDeeper?: () => void;
  isLiveSearching?: boolean;
  activeWdl?: WdlProbability;
}

export const MoveComparison: React.FC<MoveComparisonProps> = ({
  item,
  mode,
  activeMainlinePly,
  totalMainlinePlies,
  activeVariationIndex,
  coachLevel,
  onChangeCoachLevel,
  onSelectBeforeMove,
  onSelectPlayedMove,
  onStepPlayedMove,
  onSelectBetterMove,
  onStepBetterMove,
  onResetPosition,
  onAnalyseDeeper,
  isLiveSearching = false,
  activeWdl,
}) => {
  const activeWdlDisplay = formatWdlDisplay(activeWdl, 1);
  const modeLabel =
    mode === 'before'
      ? `Before ${item.playedLabel}`
      : mode === 'played'
      ? activeMainlinePly === item.ply
        ? `Played ${item.playedLabel}`
        : `Game continuation (ply ${activeMainlinePly})`
      : activeVariationIndex >= 0 && item.betterContinuation[activeVariationIndex]
      ? `Better line (${activeVariationIndex + 1}/${item.betterContinuation.length}): ${item.betterContinuation[activeVariationIndex].moveLabel}`
      : `Better move: ${item.bestLabel}`;

  return (
    <div
      className="rounded-2xl bg-surface-subtle border border-edge p-3 sm:p-3.5 space-y-3"
      data-testid="move-comparison-panel"
    >
      {/* Comparison Mode Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
          <Eye className="h-3.5 w-3.5 text-success shrink-0" />
          <span data-testid="comparison-mode-label">{modeLabel}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {activeWdlDisplay.valid && (
            <span
              className="px-2 py-0.5 rounded-md bg-surface border border-edge text-[10px] font-mono text-ink-secondary"
              title="White / Draw / Black winning probability"
            >
              W/D/B{' '}
              <strong data-testid="review-summary-wdl" className="text-ink">
                {activeWdlDisplay.tripletLabel}
              </strong>
            </span>
          )}
          <button
            type="button"
            onClick={onResetPosition}
            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-hover border border-edge text-[11px] font-semibold text-ink-secondary hover:text-ink cursor-pointer transition-colors"
            title="Return to position before this turning point (Esc)"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset Position</span>
          </button>
        </div>
      </div>

      {/* Primary Interactive Mode Tabs */}
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Move comparison view">
        <button
          type="button"
          data-testid="btn-compare-before"
          onClick={onSelectBeforeMove}
          className={`min-h-[44px] sm:min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
            mode === 'before'
              ? 'bg-surface-selected border-success text-ink shadow-sm'
              : 'bg-surface hover:bg-surface-hover border-edge text-ink-secondary hover:text-ink'
          }`}
        >
          Before Move
        </button>
        <button
          type="button"
          data-testid="btn-compare-played"
          onClick={onSelectPlayedMove}
          className={`min-h-[44px] sm:min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
            mode === 'played'
              ? 'bg-rose-500/15 border-rose-500 text-rose-600 dark:text-rose-300 shadow-sm'
              : 'bg-surface hover:bg-surface-hover border-edge text-ink-secondary hover:text-ink'
          }`}
        >
          <Play className="h-3 w-3 shrink-0" />
          <span>Played Move</span>
        </button>
        <button
          type="button"
          data-testid="btn-compare-better"
          onClick={onSelectBetterMove}
          className={`min-h-[44px] sm:min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
            mode === 'better'
              ? 'bg-accent border-accent text-accent-foreground shadow-sm'
              : 'bg-surface hover:bg-surface-hover border-edge text-ink-secondary hover:text-ink'
          }`}
        >
          <GitBranch className="h-3 w-3 shrink-0" />
          <span>Better Move</span>
        </button>
      </div>

      {/* Played vs Better Side-by-Side Quantitative Strip */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-surface border border-rose-500/30 p-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-rose-500 dark:text-rose-400">
            Played ({item.classificationLabel})
          </div>
          <div className="font-mono font-extrabold text-sm text-ink mt-0.5">
            {item.playedLabel}
          </div>
          <div className="text-[11px] font-mono text-ink-secondary mt-0.5">
            Eval: <strong className="text-ink">{item.evalAfterDisplay}</strong>
            {item.probAfterPct !== null ? ` · ${item.probAfterPct}%` : ''}
          </div>
        </div>

        <div className="rounded-xl bg-surface border border-success/40 p-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-success">
            Better Move
          </div>
          <div className="font-mono font-extrabold text-sm text-ink mt-0.5">
            {item.bestLabel}
          </div>
          <div className="text-[11px] font-mono text-ink-secondary mt-0.5">
            Eval: <strong className="text-ink">{item.evalBeforeDisplay}</strong>
            {item.probBeforePct !== null ? ` · ${item.probBeforePct}%` : ''}
          </div>
        </div>
      </div>

      {/* Continuation Explorer Controls */}
      {mode === 'played' && (
        <div className="rounded-xl bg-surface border border-edge p-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-ink-secondary">
            Step through actual game from <strong className="font-mono text-ink">{item.playedLabel}</strong>:
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onStepPlayedMove(-1)}
              disabled={activeMainlinePly <= item.preMovePly}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-surface-subtle hover:bg-surface-hover border border-edge text-ink cursor-pointer disabled:opacity-40"
              title="Previous move"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onStepPlayedMove(1)}
              disabled={activeMainlinePly >= totalMainlinePlies}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-surface-subtle hover:bg-surface-hover border border-edge text-ink cursor-pointer disabled:opacity-40"
              title="Next game move"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {mode === 'better' && (
        <div className="rounded-xl bg-surface border border-success/35 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-success">
              Stronger Continuation (Ephemeral)
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onStepBetterMove(Math.max(0, activeVariationIndex - 1))}
                disabled={activeVariationIndex <= 0}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-surface-subtle hover:bg-surface-hover border border-edge text-ink cursor-pointer disabled:opacity-40"
                title="Previous PV move"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onStepBetterMove(
                    Math.min(item.betterContinuation.length - 1, activeVariationIndex + 1)
                  )
                }
                disabled={activeVariationIndex >= item.betterContinuation.length - 1}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-surface-subtle hover:bg-surface-hover border border-edge text-ink cursor-pointer disabled:opacity-40"
                title="Next PV move"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {item.betterContinuation.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {item.betterContinuation.map((step, idx) => (
                <button
                  key={`${step.uci}-${idx}`}
                  type="button"
                  data-testid={`better-pv-step-${idx}`}
                  onClick={() => onStepBetterMove(idx)}
                  className={`min-h-[32px] px-2 py-1 rounded-lg font-mono text-xs border cursor-pointer transition-colors ${
                    activeVariationIndex === idx
                      ? 'bg-accent text-accent-foreground border-accent font-bold'
                      : 'bg-surface-subtle hover:bg-surface-hover border-edge text-ink'
                  }`}
                >
                  {step.moveLabel}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-ink-secondary">
              <AlertCircle className="h-3.5 w-3.5 text-warning shrink-0" />
              <span>Engine continuation unavailable for this position.</span>
            </div>
          )}

          {!item.hasFullPv && onAnalyseDeeper && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-edge">
              <span className="text-[11px] text-ink-muted">
                Extended PV was not cached in this game record.
              </span>
              <button
                type="button"
                onClick={onAnalyseDeeper}
                disabled={isLiveSearching}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-edge text-[11px] font-semibold text-success cursor-pointer disabled:opacity-50"
              >
                <Cpu className="h-3 w-3" />
                <span>{isLiveSearching ? 'Analysing...' : 'Analyse Deeper'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Clear 4-Part Human Explanation */}
      <div className="rounded-xl bg-surface border border-edge p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2 pb-1 border-b border-edge">
          <span className="font-bold text-ink flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-success" />
            Coach Explanation
          </span>
          <select
            value={coachLevel}
            onChange={(e) => onChangeCoachLevel(e.target.value as CoachLevel)}
            aria-label="Explanation Detail Level"
            className="bg-surface-subtle border border-edge rounded-md px-2 py-0.5 text-[11px] text-ink cursor-pointer"
          >
            <option value="beginner">Simple</option>
            <option value="intermediate">Balanced</option>
            <option value="advanced">Detailed</option>
          </select>
        </div>

        <div className="space-y-1.5 leading-relaxed">
          <p className="text-ink">
            <strong className="text-rose-500 dark:text-rose-400">What went wrong: </strong>
            {item.explanation.whatWentWrong}
          </p>
          <p className="text-ink-secondary flex items-start gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-warning shrink-0 mt-0.5" />
            <span>
              <strong className="text-ink">Threat: </strong>
              {item.explanation.opponentThreat}
            </span>
          </p>
          <p className="text-ink-secondary">
            <strong className="text-success">Why {item.bestLabel} was better: </strong>
            {item.explanation.whyBetter}
          </p>
          <p className="text-ink-secondary flex items-start gap-1.5 pt-1 border-t border-edge/60">
            <Lightbulb className="h-3.5 w-3.5 text-success shrink-0 mt-0.5" />
            <span>{item.explanation.lesson}</span>
          </p>
        </div>
      </div>
    </div>
  );
};
