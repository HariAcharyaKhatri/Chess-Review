import React from 'react';
import { Link } from 'react-router-dom';
import { GameMetadata, MoveAnalysis } from '../../types/chess';
import { ClassificationService } from '../../chess/classification';
import { formatWdlDisplay } from '../../chess/wdlUtils';
import { getMoveNumberFromAnalysis, resolveGameInitialFen } from '../../chess/fenUtils';
import { Lightbulb, Swords, AlertTriangle, ArrowRight, Target, Sparkles, Compass } from 'lucide-react';

interface ReviewSummaryProps {
  game: GameMetadata;
  activeMove?: MoveAnalysis;
  isVariation?: boolean;
  className?: string;
}

export const ReviewSummary: React.FC<ReviewSummaryProps> = ({
  game,
  activeMove,
  isVariation = false,
  className = '',
}) => {
  if (!activeMove) {
    return (
      <div className={`bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-md ${className}`}>
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-400">
            <Swords className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">
              {game.white} vs {game.black}
            </h2>
            <p className="text-xs text-slate-400">
              {game.openingName || game.eco || 'Standard Chess Game'} • {game.result} • {game.date}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-400 leading-relaxed">
          Use the arrow controls or move list to navigate through the game and view engine-evaluated move quality, best engine alternatives, and tactical explanations.
        </p>
      </div>
    );
  }

  const badge = ClassificationService.getBadgeDetails(activeMove.classification);
  const moveNumber = getMoveNumberFromAnalysis(activeMove, game.initialFen || resolveGameInitialFen(game).fen);
  const isWhite = activeMove.turn === 'w';
  const isMistakeOrBlunder = ['blunder', 'mistake', 'inaccuracy', 'missed_win'].includes(
    activeMove.classification
  );

  // Score formatting helpers
  const formatScore = (evalObj: typeof activeMove.evalBefore) => {
    if (evalObj.score.type === 'mate') {
      return `M${evalObj.score.value}`;
    }
    const val = (evalObj.score.value / 100).toFixed(2);
    return evalObj.score.value > 0 ? `+${val}` : val;
  };

  const evalBeforeStr = formatScore(activeMove.evalBefore);
  const evalAfterStr = formatScore(activeMove.evalAfter);

  // Lesson synthesis based on classification and centipawn loss
  let lessonText = '';
  if (activeMove.classification === 'blunder') {
    lessonText =
      'Always scan for opponent forcing responses (checks, captures, threats) before committing to a move.';
  } else if (activeMove.classification === 'mistake') {
    lessonText =
      'Consider whether an alternative piece move defends your key squares or preserves material better.';
  } else if (activeMove.classification === 'inaccuracy') {
    lessonText =
      'Look for proactive piece improvements rather than making non-urgent defensive pawn or waiting moves.';
  } else if (activeMove.classification === 'brilliant') {
    lessonText =
      'Superb calculation! Sacrificing material for decisive positional or tactical superiority.';
  } else if (activeMove.classification === 'great') {
    lessonText =
      'Critical finding! You navigated a sharp line where all other candidate options dropped the advantage.';
  } else {
    lessonText = 'High quality move that maintains solid position and maximizes piece activity.';
  }

  return (
    <div className={`bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-md space-y-3.5 ${className}`}>
      {/* Top move header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-bold text-slate-400">
            {moveNumber}{isWhite ? '.' : '...'}
          </span>
          <span className="font-mono text-base font-extrabold text-white">
            {activeMove.san}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${badge.bgClass} ${badge.textClass}`}
          >
            <span>{badge.icon}</span>
            <span>{badge.label}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isVariation && (
            <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
              Your Move
            </span>
          )}
          {activeMove.phase && (
            <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 flex items-center gap-1">
              <Compass className="h-3 w-3" />
              <span>{activeMove.phase}</span>
            </span>
          )}

          {activeMove.centipawnLoss > 0 && (
            <span className="text-xs font-mono font-medium text-rose-400">
              -{activeMove.centipawnLoss} cp
            </span>
          )}
        </div>
      </div>

      {/* Main Tactical Commentary Box */}
      <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 p-3 text-sm text-slate-200 leading-relaxed flex items-start gap-2.5">
        <Lightbulb className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-xs sm:text-sm font-medium">{activeMove.commentary}</p>
          <p className="text-[11px] text-slate-400 leading-normal">
            <strong className="text-slate-300">Key Takeaway:</strong> {lessonText}
          </p>
        </div>
      </div>

      {/* Special Celebration Card for Brilliant or Great moves */}
      {(activeMove.classification === 'brilliant' || activeMove.classification === 'great') && (
        <div className="p-3 rounded-xl bg-gradient-to-r from-emerald-950/40 via-teal-950/40 to-cyan-950/40 border border-emerald-500/40 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400 animate-pulse" />
            <span className="font-bold text-emerald-300">
              {activeMove.classification === 'brilliant' ? 'Masterful Piece Sacrifice!' : 'Only Move Preserving Victory!'}
            </span>
          </div>
          <span className="font-mono text-emerald-400 font-bold">
            {activeMove.accuracy !== null ? `${activeMove.accuracy}% Accuracy` : 'Unevaluated'}
          </span>
        </div>
      )}

      {/* Structured Move Comparison for Mistakes & Blunders */}
      {isMistakeOrBlunder && activeMove.bestMoveSan && activeMove.san !== activeMove.bestMoveSan && (
        <div className="space-y-2 pt-1 border-t border-slate-800/80">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              <span>Mistake Analysis &amp; Engine Alternative</span>
            </div>
            <Link
              to={`/drills?gameId=${encodeURIComponent(game.id)}`}
              className="text-rose-400 hover:text-rose-300 font-bold flex items-center gap-1 normal-case tracking-normal text-[11px]"
            >
              <Target className="h-3 w-3" />
              <span>Practice in Drills</span>
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            {/* Played move */}
            <div className="bg-rose-950/20 border border-rose-500/30 rounded-lg p-2.5">
              <span className="text-rose-400 text-[10px] uppercase font-bold block mb-1">Played Move</span>
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-rose-200 text-sm">{activeMove.san}</span>
                <span className="font-mono text-xs text-rose-400">Eval: {evalAfterStr}</span>
              </div>
            </div>

            {/* Best engine move */}
            <div className="bg-emerald-950/20 border border-emerald-500/30 rounded-lg p-2.5">
              <span className="text-emerald-400 text-[10px] uppercase font-bold block mb-1">Stockfish Preferred</span>
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-emerald-300 text-sm">{activeMove.bestMoveSan}</span>
                <span className="font-mono text-xs text-emerald-400">Eval: {evalBeforeStr}</span>
              </div>
            </div>
          </div>

          {/* Evaluation swing banner */}
          <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-950 text-xs font-mono border border-slate-800">
            <span className="text-slate-400">Evaluation Transition:</span>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-300">{evalBeforeStr}</span>
              <ArrowRight className="h-3 w-3 text-slate-500" />
              <span className="text-rose-400 font-bold">{evalAfterStr}</span>
              <span className="text-slate-500 text-[11px]">(-{activeMove.centipawnLoss} cp)</span>
            </div>
          </div>
        </div>
      )}

      {/* Numerical Metrics Grid */}
      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800/60 text-center text-[11px] text-slate-400">
        <div
          title={
            activeMove.wdlAfter
              ? 'Engine three-outcome White / Draw / Black probability'
              : 'Centipawn-derived two-outcome expected score used in accuracy calculation'
          }
        >
          {activeMove.wdlAfter ? (
            (() => {
              const formattedWdl = formatWdlDisplay(activeMove.wdlAfter, 0);
              return (
                <>
                  WDL:{' '}
                  <strong className="text-slate-200 font-mono" data-testid="review-summary-wdl">
                    {formattedWdl.tripletLabel}
                  </strong>
                </>
              );
            })()
          ) : (
            <>
              Exp. Score: <strong className="text-slate-200 font-mono">{activeMove.winProbabilityAfter}%</strong>
            </>
          )}
        </div>
        <div>
          Move Acc:{' '}
          <strong className="text-emerald-400 font-mono">
            {activeMove.accuracy !== null ? `${activeMove.accuracy}%` : 'N/A'}
          </strong>
        </div>
        <div>
          Depth: <strong className="text-slate-200 font-mono">{activeMove.evalAfter.depth}</strong>
        </div>
      </div>
    </div>
  );
};
