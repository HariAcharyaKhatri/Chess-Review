import React, { useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  Loader2,
  ListFilter,
  ChevronDown,
  ChevronUp,
  Info,
} from 'lucide-react';
import { GameAnalysisResult, GameMetadata, WdlProbability } from '../../types/chess';
import { formatWdlDisplay } from '../../chess/wdlUtils';
import { TurningPointItem, TurningPointsAnalysis } from '../../chess/turningPointSelector';
import { AccuracyService } from '../../chess/accuracy';
import { CoachLevel } from '../../services/coachService';
import { TurningPointCard } from './TurningPointCard';
import { MoveComparison, ComparisonViewMode } from './MoveComparison';
import { TurningPointNavigation } from './TurningPointNavigation';

interface TurningPointsPanelProps {
  game: GameMetadata;
  analysisResult: GameAnalysisResult | null;
  turningPoints: TurningPointsAnalysis;
  selectedTurningPoint: TurningPointItem | null;
  comparisonMode: ComparisonViewMode;
  activeMainlinePly: number;
  totalMainlinePlies: number;
  activeVariationIndex: number;
  coachLevel: CoachLevel;
  onChangeCoachLevel: (level: CoachLevel) => void;
  isRunningFullReview: boolean;
  fullReviewProgress: { ply: number; total: number; san: string; score?: string } | null;
  isLiveSearching?: boolean;
  onRunAnalysis: () => void;
  onSelectTurningPoint: (item: TurningPointItem) => void;
  onSelectBeforeMove: (item: TurningPointItem) => void;
  onSelectPlayedMove: (item: TurningPointItem) => void;
  onStepPlayedMove: (delta: -1 | 1) => void;
  onSelectBetterMove: (item: TurningPointItem) => void;
  onStepBetterMove: (index: number) => void;
  onResetPosition: (item: TurningPointItem) => void;
  onAnalyseDeeper?: () => void;
  onOpenMovesTab: () => void;
  mobileTimelineSlot?: React.ReactNode;
  activeWdl?: WdlProbability;
}

export const TurningPointsPanel: React.FC<TurningPointsPanelProps> = ({
  game,
  analysisResult,
  turningPoints,
  selectedTurningPoint,
  comparisonMode,
  activeMainlinePly,
  totalMainlinePlies,
  activeVariationIndex,
  coachLevel,
  onChangeCoachLevel,
  isRunningFullReview,
  fullReviewProgress,
  isLiveSearching = false,
  onRunAnalysis,
  onSelectTurningPoint,
  onSelectBeforeMove,
  onSelectPlayedMove,
  onStepPlayedMove,
  onSelectBetterMove,
  onStepBetterMove,
  onResetPosition,
  onAnalyseDeeper,
  onOpenMovesTab,
  mobileTimelineSlot,
  activeWdl,
}) => {
  const [showAllMistakes, setShowAllMistakes] = useState(false);
  const cleanWdlDisplay = formatWdlDisplay(activeWdl, 1);

  const isCustomZeroMove = Boolean(game.initialFen && totalMainlinePlies === 0);
  const { featured, allMistakes, summary } = turningPoints;

  const whiteAccText = analysisResult
    ? AccuracyService.formatAccuracy(analysisResult.whiteAccuracy)
    : null;
  const blackAccText = analysisResult
    ? AccuracyService.formatAccuracy(analysisResult.blackAccuracy)
    : null;

  return (
    <div className="space-y-3" data-testid="turning-points-panel">
      {/* Section Header + Independent Player Accuracy Badges (Never Combined Average!) */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-edge">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-ink tracking-tight">
            Turning Points
          </h2>
          <p className="text-xs text-ink-secondary truncate">
            {game.white} {game.whiteElo ? `(${game.whiteElo})` : ''} vs {game.black}{' '}
            {game.blackElo ? `(${game.blackElo})` : ''} • {game.result}
          </p>
        </div>

        {analysisResult && (
          <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-mono">
            <span
              className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-900 border border-stone-300 font-bold"
              title="White Accuracy"
            >
              W: {whiteAccText}
            </span>
            <span
              className="px-2 py-0.5 rounded-md bg-stone-800 text-stone-100 border border-stone-600 font-bold"
              title="Black Accuracy"
            >
              B: {blackAccText}
            </span>
          </div>
        )}
      </div>

      {/* Ongoing Game Provisional Notice */}
      {game.result === '*' && (
        <div className="rounded-xl bg-indigo-500/10 border border-indigo-500/30 px-3 py-2 text-xs text-ink-secondary flex items-center gap-2">
          <Info className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
          <span>
            Ongoing game (<strong className="text-ink">*</strong>): turning points cover moves played so far.
          </span>
        </div>
      )}

      {/* Empty State A & B: Analysis Pending or Running */}
      {!analysisResult ? (
        <div
          className="rounded-2xl bg-surface-subtle border border-edge p-4 text-center space-y-2.5"
          data-testid="turning-points-empty-unanalysed"
        >
          {isRunningFullReview ? (
            <>
              <Loader2 className="h-6 w-6 animate-spin text-success mx-auto" />
              <p className="text-sm font-bold text-ink">Analysing game positions...</p>
              <p className="text-xs text-ink-secondary">
                {fullReviewProgress
                  ? `Move ${fullReviewProgress.ply} of ${fullReviewProgress.total} (${fullReviewProgress.san})`
                  : 'Preparing Stockfish 19 NNUE'}
                . Turning points will appear automatically when analysis completes.
              </p>
            </>
          ) : isCustomZeroMove ? (
            <>
              <p className="text-sm font-bold text-ink">Custom Starting Position (0 Moves)</p>
              <p className="text-xs text-ink-secondary">
                No moves have been recorded from this custom FEN yet. Move pieces directly on the board or toggle the live engine to explore variations.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold text-ink">
                Analyse this game to discover its turning points.
              </p>
              <p className="text-xs text-ink-secondary">
                See the key mistakes, win-probability swings, and stronger alternatives immediately.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={onRunAnalysis}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-bold cursor-pointer transition-colors shadow-sm"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Analyse Game</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenMovesTab}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface hover:bg-surface-hover border border-edge text-xs font-semibold text-ink cursor-pointer transition-colors"
                >
                  <ListFilter className="h-3.5 w-3.5" />
                  <span>View all moves</span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : !summary.hasMajorTurningPoints ? (
        /* Empty State C & D: Clean / Very Accurate / Insufficient Moves Game */
        <div
          className="rounded-2xl bg-surface-subtle border border-success/35 p-4 space-y-2"
          data-testid="turning-points-empty-clean"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-success font-bold text-sm">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{summary.headline}</span>
            </div>
            {cleanWdlDisplay.valid && (
              <span className="px-2 py-0.5 rounded-md bg-surface border border-edge text-[10px] font-mono text-ink-secondary">
                W/D/B{' '}
                <strong data-testid="review-summary-wdl" className="text-ink">
                  {cleanWdlDisplay.tripletLabel}
                </strong>
              </span>
            )}
          </div>
          <p className="text-xs text-ink-secondary">{summary.subheadline}</p>
          <button
            type="button"
            onClick={onOpenMovesTab}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-hover border border-edge text-xs font-semibold text-ink cursor-pointer transition-colors"
          >
            <ListFilter className="h-3.5 w-3.5" />
            <span>View all moves</span>
          </button>
        </div>
      ) : (
        <>
          {/* Top Turning Point Cards (Selected highlighted + remaining compact selectable rows) */}
          <div className="space-y-1.5" data-testid="turning-points-cards">
            {featured.map((item) => {
              const isSelected = selectedTurningPoint?.ply === item.ply;
              const useCompact = !isSelected && featured.length > 1;
              return (
                <TurningPointCard
                  key={`featured-tp-${item.ply}`}
                  item={item}
                  isSelected={isSelected}
                  compactRow={useCompact}
                  onSelect={onSelectTurningPoint}
                  onSelectPlayedMove={onSelectPlayedMove}
                  onSelectBetterMove={onSelectBetterMove}
                />
              );
            })}
          </div>

          {/* Active Turning Point Comparison Controls & Human Explanation */}
          {selectedTurningPoint && (
            <MoveComparison
              item={selectedTurningPoint}
              mode={comparisonMode}
              activeMainlinePly={activeMainlinePly}
              totalMainlinePlies={totalMainlinePlies}
              activeVariationIndex={activeVariationIndex}
              coachLevel={coachLevel}
              onChangeCoachLevel={onChangeCoachLevel}
              onSelectBeforeMove={() => onSelectBeforeMove(selectedTurningPoint)}
              onSelectPlayedMove={() => onSelectPlayedMove(selectedTurningPoint)}
              onStepPlayedMove={onStepPlayedMove}
              onSelectBetterMove={() => onSelectBetterMove(selectedTurningPoint)}
              onStepBetterMove={onStepBetterMove}
              onResetPosition={() => onResetPosition(selectedTurningPoint)}
              onAnalyseDeeper={onAnalyseDeeper}
              isLiveSearching={isLiveSearching}
              activeWdl={activeWdl}
            />
          )}

          {/* Mobile Timeline Slot (Order #8 on mobile; desktop shows graph under board) */}
          {mobileTimelineSlot && <div className="lg:hidden">{mobileTimelineSlot}</div>}

          <TurningPointNavigation
            allMistakes={allMistakes}
            activeTurningPointPly={selectedTurningPoint?.ply ?? null}
            onSelectMistake={onSelectTurningPoint}
          />

          {/* Optional Show All Mistakes Toggle when > 3 chronological mistakes exist */}
          {allMistakes.length > featured.length && (
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => setShowAllMistakes((v) => !v)}
                className="w-full min-h-[36px] flex items-center justify-between px-3 py-1.5 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-edge text-xs font-semibold text-ink-secondary hover:text-ink cursor-pointer transition-colors"
              >
                <span>
                  {showAllMistakes ? 'Hide chronological mistake list' : `Show all ${allMistakes.length} mistakes in game order`}
                </span>
                {showAllMistakes ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showAllMistakes && (
                <div className="mt-2 space-y-1.5">
                  {allMistakes.map((m) => (
                    <TurningPointCard
                      key={`all-tp-${m.ply}`}
                      item={m}
                      isSelected={selectedTurningPoint?.ply === m.ply}
                      compactRow={true}
                      onSelect={onSelectTurningPoint}
                      onSelectPlayedMove={onSelectPlayedMove}
                      onSelectBetterMove={onSelectBetterMove}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
