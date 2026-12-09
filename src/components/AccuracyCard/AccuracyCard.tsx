import React from 'react';
import { GameAnalysisResult, MoveClassification } from '../../types/chess';
import { ClassificationService } from '../../chess/classification';
import { AccuracyService } from '../../chess/accuracy';
import { isLegacyOrOutdatedAnalysis } from '../../storage/indexedDb';
import { Trophy, Award, Layers } from 'lucide-react';

interface AccuracyCardProps {
  result: GameAnalysisResult;
  whitePlayer: string;
  blackPlayer: string;
  whiteElo?: number;
  blackElo?: number;
  className?: string;
}

export const AccuracyCard: React.FC<AccuracyCardProps> = ({
  result,
  whitePlayer,
  blackPlayer,
  whiteElo,
  blackElo,
  className = '',
}) => {
  const classifications: MoveClassification[] = [
    'brilliant',
    'great',
    'best',
    'excellent',
    'good',
    'book',
    'inaccuracy',
    'mistake',
    'missed_win',
    'blunder',
  ];

  const whiteEvalCount = result.moves.filter(
    (m) => m.turn === 'w' && m.accuracy !== null && m.classification !== 'forced'
  ).length;
  const blackEvalCount = result.moves.filter(
    (m) => m.turn === 'b' && m.accuracy !== null && m.classification !== 'forced'
  ).length;

  const whitePerfDetails =
    result.whitePerformanceDetails ??
    AccuracyService.estimatePerformanceRatingDetails({
      accuracy: result.whiteAccuracy,
      acpl: result.whiteAcpl,
      opponentElo: blackElo,
      evaluatedMoveCount: whiteEvalCount,
    });

  const blackPerfDetails =
    result.blackPerformanceDetails ??
    AccuracyService.estimatePerformanceRatingDetails({
      accuracy: result.blackAccuracy,
      acpl: result.blackAcpl,
      opponentElo: whiteElo,
      evaluatedMoveCount: blackEvalCount,
    });

  const isLegacy = isLegacyOrOutdatedAnalysis(result);

  return (
    <div className={`bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-md space-y-4 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
          <Award className="h-4 w-4 text-emerald-400" />
          <span>Performance &amp; Accuracy</span>
        </h3>
        <div
          className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400"
          title={`Engine: ${result.engineVersion} | Target Depth: ${result.targetDepth} | Achieved Avg: ${result.achievedDepthAvg ?? result.targetDepth} | Mode: ${result.accuracyMode || 'standard'} | Version: ${result.accuracyVersion || 'legacy'}`}
        >
          {isLegacy && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-sans font-bold">
              Legacy SF10
            </span>
          )}
          <span>Depth {result.achievedDepthAvg ?? result.targetDepth}</span>
          {result.accuracyMode === 'lichess' && <span>• Lichess Mode</span>}
          {result.accuracyMode === 'balanced' && <span>• Balanced Mode</span>}
          {(!result.accuracyMode || result.accuracyMode === 'standard') && <span>• Standard Mode</span>}
        </div>
      </div>

      {/* Accuracy Header Grid */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 pb-2 border-b border-slate-800">
        {/* White */}
        <div className="flex flex-col items-center bg-slate-950/70 rounded-xl p-3 border border-slate-800/80">
          <span className="text-xs text-slate-300 font-bold truncate max-w-[130px]">
            {whitePlayer} (White)
          </span>
          <span className="text-3xl sm:text-4xl font-extrabold text-emerald-400 font-mono my-1">
            {AccuracyService.formatAccuracy(result.whiteAccuracy)}
          </span>
          <span className="text-[11px] text-slate-400">
            Avg Loss: <strong className="text-slate-200">{result.whiteAcpl ?? 'N/A'}</strong>{result.whiteAcpl !== null ? ' cp' : ''}
          </span>

          <div className="mt-2 pt-2 border-t border-slate-800/80 w-full text-center">
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              Est. Game Perf (Exp.)
            </span>
            <span
              className="text-xs font-mono font-bold text-emerald-300 flex items-center justify-center gap-1"
              title={whitePerfDetails.reason || 'Experimental single-game ACPL/accuracy band (not official FIDE rating)'}
            >
              <Trophy className="h-3 w-3 text-amber-400 shrink-0" />
              <span>
                {whitePerfDetails.sufficientData && whitePerfDetails.rating !== null
                  ? whitePerfDetails.label
                  : 'Insufficient data'}
              </span>
            </span>
          </div>
        </div>

        {/* Black */}
        <div className="flex flex-col items-center bg-slate-950/70 rounded-xl p-3 border border-slate-800/80">
          <span className="text-xs text-slate-300 font-bold truncate max-w-[130px]">
            {blackPlayer} (Black)
          </span>
          <span className="text-3xl sm:text-4xl font-extrabold text-teal-400 font-mono my-1">
            {AccuracyService.formatAccuracy(result.blackAccuracy)}
          </span>
          <span className="text-[11px] text-slate-400">
            Avg Loss: <strong className="text-slate-200">{result.blackAcpl ?? 'N/A'}</strong>{result.blackAcpl !== null ? ' cp' : ''}
          </span>

          <div className="mt-2 pt-2 border-t border-slate-800/80 w-full text-center">
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              Est. Game Perf (Exp.)
            </span>
            <span
              className="text-xs font-mono font-bold text-teal-300 flex items-center justify-center gap-1"
              title={blackPerfDetails.reason || 'Experimental single-game ACPL/accuracy band (not official FIDE rating)'}
            >
              <Trophy className="h-3 w-3 text-amber-400 shrink-0" />
              <span>
                {blackPerfDetails.sufficientData && blackPerfDetails.rating !== null
                  ? blackPerfDetails.label
                  : 'Insufficient data'}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Game Phase Accuracy Breakdown */}
      {result.phaseMetrics && (
        <div className="space-y-2 pt-1 border-b border-slate-800 pb-3">
          <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-emerald-400" />
            <span>Accuracy by Game Phase</span>
          </span>

          <div className="space-y-2 text-xs">
            {/* Opening */}
            {result.phaseMetrics.opening.plies > 0 && (
              <div className="bg-slate-950/50 p-2 rounded-lg border border-slate-800/60 flex items-center justify-between">
                <span className="font-semibold text-slate-300 w-24">Opening</span>
                <div className="flex items-center gap-3 font-mono text-xs">
                  <span className="text-emerald-400 font-bold">{AccuracyService.formatAccuracy(result.phaseMetrics.opening.whiteAccuracy, '—')}</span>
                  <span className="text-slate-600">vs</span>
                  <span className="text-teal-400 font-bold">{AccuracyService.formatAccuracy(result.phaseMetrics.opening.blackAccuracy, '—')}</span>
                </div>
              </div>
            )}

            {/* Middlegame */}
            {result.phaseMetrics.middlegame.plies > 0 && (
              <div className="bg-slate-950/50 p-2 rounded-lg border border-slate-800/60 flex items-center justify-between">
                <span className="font-semibold text-slate-300 w-24">Middlegame</span>
                <div className="flex items-center gap-3 font-mono text-xs">
                  <span className="text-emerald-400 font-bold">{AccuracyService.formatAccuracy(result.phaseMetrics.middlegame.whiteAccuracy, '—')}</span>
                  <span className="text-slate-600">vs</span>
                  <span className="text-teal-400 font-bold">{AccuracyService.formatAccuracy(result.phaseMetrics.middlegame.blackAccuracy, '—')}</span>
                </div>
              </div>
            )}

            {/* Endgame */}
            {result.phaseMetrics.endgame.plies > 0 && (
              <div className="bg-slate-950/50 p-2 rounded-lg border border-slate-800/60 flex items-center justify-between">
                <span className="font-semibold text-slate-300 w-24">Endgame</span>
                <div className="flex items-center gap-3 font-mono text-xs">
                  <span className="text-emerald-400 font-bold">{AccuracyService.formatAccuracy(result.phaseMetrics.endgame.whiteAccuracy, '—')}</span>
                  <span className="text-slate-600">vs</span>
                  <span className="text-teal-400 font-bold">{AccuracyService.formatAccuracy(result.phaseMetrics.endgame.blackAccuracy, '—')}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Classification Breakdown Table */}
      <div className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between font-bold text-slate-400 px-2 py-1">
          <span className="w-12 text-center">White</span>
          <span className="flex-1 text-center">Move Decision Quality</span>
          <span className="w-12 text-center">Black</span>
        </div>

        {classifications.map((cls) => {
          const whiteCount = result.whiteClassifications[cls] || 0;
          const blackCount = result.blackClassifications[cls] || 0;
          if (whiteCount === 0 && blackCount === 0) return null;

          const badge = ClassificationService.getBadgeDetails(cls);

          return (
            <div
              key={cls}
              className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-slate-950/50 hover:bg-slate-950 border border-slate-800/40 transition-colors"
            >
              <span className="w-12 text-center font-mono font-bold text-slate-200">
                {whiteCount}
              </span>

              <div className="flex items-center justify-center gap-1.5 flex-1">
                <span
                  className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold border ${badge.bgClass} ${badge.textClass}`}
                >
                  {badge.icon}
                </span>
                <span className={`font-semibold ${badge.textClass}`}>{badge.label}</span>
              </div>

              <span className="w-12 text-center font-mono font-bold text-slate-200">
                {blackCount}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
