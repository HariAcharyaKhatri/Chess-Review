import React from 'react';
import { Link } from 'react-router-dom';
import { Award, BookmarkCheck, Camera, Clock, Flame, Layers, Shield, Trash2 } from 'lucide-react';
import {
  CareerAggregate,
  PlayerIdentity,
  PlayerRatingSnapshot,
  RadarDimensionScore,
} from '../../types/playerIntelligence';
import { RadarChart } from '../RadarChart/RadarChart';

interface CareerAnalyticsPanelProps {
  identity?: PlayerIdentity;
  aggregate: CareerAggregate;
  radarMetrics: RadarDimensionScore[];
  ratingSnapshots: PlayerRatingSnapshot[];
  onSaveSnapshot: () => Promise<void>;
  onFreeRawPgnsKeepSummary: () => Promise<void>;
  snapshotNotice?: string;
}

export const CareerAnalyticsPanel: React.FC<CareerAnalyticsPanelProps> = ({
  identity,
  aggregate,
  radarMetrics,
  ratingSnapshots,
  onSaveSnapshot,
  onFreeRawPgnsKeepSummary,
  snapshotNotice,
}) => {
  const ratings = Object.values(identity?.currentRatings || {});
  const chessComRatings = ratings.filter((r) => r.platform === 'chesscom');
  const lichessRatings = ratings.filter((r) => r.platform === 'lichess');
  const fideRatings = ratings.filter((r) => r.platform === 'fide');

  const renderRatingGroup = (title: string, badgeClass: string, list: typeof ratings) => {
    if (list.length === 0) return null;
    return (
      <div className="space-y-2">
        <h4 className={`text-xs font-bold uppercase tracking-wider ${badgeClass}`}>{title}</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {list.map((r) => (
            <div
              key={`${r.platform}_${r.format}`}
              className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-200">{r.label}</span>
                {r.rd !== null && r.rd !== undefined && (
                  <span className="text-[10px] font-mono text-slate-500">RD {r.rd}</span>
                )}
              </div>
              <div className="text-xl font-extrabold font-mono text-white">
                {r.currentRating ?? 'Unrated'}
              </div>
              <div className="text-[10px] font-mono text-slate-400 flex flex-wrap gap-x-2">
                {r.peakRating ? <span>Peak: {r.peakRating}{r.peakDate ? ` (${r.peakDate})` : ''}</span> : null}
                {r.lowestObservedRating ? <span>Min Obs: {r.lowestObservedRating}</span> : null}
                {r.gamesCount ? <span>{r.gamesCount.toLocaleString()} rated</span> : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Sample Coverage & Snapshot Controls */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Award className="h-4 w-4 text-emerald-400" />
              <span>Permanent Career Analytics &amp; Coverage</span>
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              {aggregate.analysedGames} analysed / {aggregate.totalImportedGames} imported
              {aggregate.platformLifetimeGames ? ` / ${aggregate.platformLifetimeGames.toLocaleString()} platform lifetime` : ''}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Analysis coverage:{' '}
            <strong className="text-slate-200 font-mono">
              {aggregate.analysisCoveragePct !== null ? `${aggregate.analysisCoveragePct}%` : 'N/A'}
            </strong>
            {aggregate.summaryOnlyGames > 0
              ? ` • ${aggregate.summaryOnlyGames} stored in lightweight Summary-Only mode (raw PGN deleted, analytics preserved)`
              : ''}
            . Platform lifetime records are separated from local analysed-sample conclusions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onSaveSnapshot}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Save Profile Snapshot</span>
          </button>
          <button
            type="button"
            onClick={onFreeRawPgnsKeepSummary}
            className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 font-semibold flex items-center gap-1.5 cursor-pointer"
            title="Delete raw PGN files for analysed games while retaining career summary records"
          >
            <Trash2 className="h-3.5 w-3.5 text-amber-400" />
            <span>Free Raw PGNs (Keep Summaries)</span>
          </button>
        </div>
      </div>

      {snapshotNotice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
          {snapshotNotice}
        </div>
      )}

      {/* Separated Platform & FIDE Ratings */}
      {ratings.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <h3 className="text-sm font-bold text-white">All-Format Public Ratings (Platform Separated)</h3>
            <span className="text-[11px] font-mono text-slate-400">
              {ratingSnapshots.length} timestamped rating snapshot(s) saved • Never combined across sources
            </span>
          </div>
          {renderRatingGroup('Chess.com Official Formats', 'text-emerald-400', chessComRatings)}
          {renderRatingGroup('Lichess Official Formats', 'text-sky-400', lichessRatings)}
          {renderRatingGroup('FIDE Over-the-Board Reported Ratings', 'text-amber-400', fideRatings)}
        </div>
      )}

      {/* White vs Black, Decisions & Precision Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-slate-400 block">Weighted ACPL / Median</span>
          <strong className="text-lg font-mono text-white">
            {aggregate.averageAcpl ?? 'N/A'}{' '}
            <span className="text-xs text-slate-400">/ {aggregate.medianCpl ?? 'N/A'}</span>
          </strong>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-slate-400 block">Best-Move Rate</span>
          <strong className="text-lg font-mono text-emerald-400">
            {aggregate.bestMoveRate !== null ? `${aggregate.bestMoveRate}%` : 'N/A'}
          </strong>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-slate-400 block">Brilliant / 100 Moves</span>
          <strong className="text-lg font-mono text-cyan-400">
            {aggregate.brilliantPer100Decisions ?? 'N/A'}
          </strong>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-slate-400 block">Blunders / 100 Moves</span>
          <strong className="text-lg font-mono text-rose-400">
            {aggregate.blundersPer100Decisions ?? 'N/A'}
          </strong>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-slate-400 block">Avg Length (Longest/Short)</span>
          <strong className="text-base font-mono text-slate-200">
            {aggregate.averageGameLengthPlies ?? 'N/A'} plies
          </strong>
          {aggregate.longestGame && aggregate.shortestGame && (
            <span className="text-[10px] text-slate-500 block font-mono">
              {aggregate.shortestGame.plies}–{aggregate.longestGame.plies} plies
            </span>
          )}
        </div>
        <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-slate-400 block flex items-center gap-1">
            <Flame className="h-3.5 w-3.5 text-amber-400" /> Streaks
          </span>
          <strong className="text-base font-mono text-white">
            Max W {aggregate.longestWinStreak} / L {aggregate.longestLossStreak}
          </strong>
          <span className="text-[10px] text-slate-500 block font-mono">
            Current: {aggregate.currentStreak.type} × {aggregate.currentStreak.count}
          </span>
        </div>
      </div>

      {/* Career Radar Chart */}
      <RadarChart
        title={`${aggregate.playerName} — Career Multi-Skill Radar`}
        scopeLabel="Career Profile Scope"
        primaryName={aggregate.playerName}
        primaryColor="#10b981"
        primaryMetrics={radarMetrics}
      />

      {/* White vs Black + Accuracy Distribution + Clock Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h4 className="font-bold text-white flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-400" />
            <span>White vs Black Split</span>
          </h4>
          <div className="space-y-2 font-mono">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex justify-between">
              <div>
                <span className="font-bold text-slate-100 block">White ({aggregate.whiteRecord.games}g)</span>
                <span className="text-[11px] text-slate-400">
                  {aggregate.whiteRecord.wins}W / {aggregate.whiteRecord.draws}D / {aggregate.whiteRecord.losses}L (
                  {aggregate.whiteRecord.winRate ?? 'N/A'}%)
                </span>
              </div>
              <strong className="text-emerald-400">
                {aggregate.whiteRecord.avgAccuracy !== null ? `${aggregate.whiteRecord.avgAccuracy}%` : 'N/A'}
              </strong>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex justify-between">
              <div>
                <span className="font-bold text-slate-100 block">Black ({aggregate.blackRecord.games}g)</span>
                <span className="text-[11px] text-slate-400">
                  {aggregate.blackRecord.wins}W / {aggregate.blackRecord.draws}D / {aggregate.blackRecord.losses}L (
                  {aggregate.blackRecord.winRate ?? 'N/A'}%)
                </span>
              </div>
              <strong className="text-sky-400">
                {aggregate.blackRecord.avgAccuracy !== null ? `${aggregate.blackRecord.avgAccuracy}%` : 'N/A'}
              </strong>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800 space-y-1 text-[11px]">
            <div className="flex items-center justify-between text-slate-400">
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-amber-400" /> Tracked Play Time
              </span>
              <strong className="text-slate-200 font-mono">
                {aggregate.clockSummary.gamesWithClocks > 0
                  ? `${aggregate.clockSummary.totalTrackedMinutes} min (${aggregate.clockSummary.gamesWithClocks} clocked games)`
                  : 'No clock data'}
              </strong>
            </div>
            {aggregate.clockSummary.avgThinkTimeSec !== null && (
              <div className="flex justify-between text-slate-400">
                <span>Avg Think / Move:</span>
                <strong className="font-mono text-slate-200">{aggregate.clockSummary.avgThinkTimeSec}s</strong>
              </div>
            )}
          </div>
        </div>

        {/* Accuracy Distribution */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h4 className="font-bold text-white">Accuracy Distribution</h4>
          <div className="space-y-2">
            {aggregate.accuracyDistribution.map((b) => {
              const pct = aggregate.analysedGames > 0 ? Math.round((b.count / aggregate.analysedGames) * 100) : 0;
              return (
                <div key={b.label} className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-slate-300">{b.label}</span>
                    <span className="text-slate-400">
                      {b.count} game(s) ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-950 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Opponent Rating Distribution */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h4 className="font-bold text-white">Opponent Rating Distribution</h4>
          <div className="space-y-1.5 font-mono text-[11px]">
            {aggregate.opponentRatingDistribution.map((band) => (
              <div
                key={band.band}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800"
              >
                <span className="text-slate-200 font-semibold">{band.band}</span>
                <span className="text-slate-400">
                  {band.games}g ({band.wins}W/{band.draws}D/{band.losses}L)
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 12 Move Classification Career Totals & Rates */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <Layers className="h-4 w-4 text-emerald-400" />
            <span>Career Move Classifications (All {aggregate.analysedGames} Analysed Games)</span>
          </h4>
          <span className="text-[11px] font-mono text-slate-400">
            {aggregate.totalEvaluatedDecisions} evaluated • {aggregate.totalForcedMoves} forced
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs font-mono">
          {(Object.entries(aggregate.classifications) as Array<[keyof typeof aggregate.classifications, number]>).map(
            ([k, count]) => (
              <div key={k} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] uppercase text-slate-400 block">{k.replace('_', ' ')}</span>
                <strong className="text-base text-white">{count}</strong>
                <span className="text-[10px] text-slate-500 ml-1">
                  ({aggregate.classificationRatesPct[k] !== null ? `${aggregate.classificationRatesPct[k]}%` : 'N/A'})
                </span>
              </div>
            )
          )}
        </div>
      </div>

      {/* Strongest vs Weakest Openings + Highlights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
          <h4 className="font-bold text-emerald-400 flex items-center gap-1.5">
            <BookmarkCheck className="h-4 w-4" /> Most Successful Openings
          </h4>
          {aggregate.strongestOpenings.map((o) => (
            <div key={o.name} className="flex items-center justify-between p-2 rounded-lg bg-slate-950 border border-slate-800">
              <div className="truncate pr-2">
                <span className="font-mono text-emerald-400 mr-1.5">{o.eco}</span>
                <span className="font-semibold text-slate-200">{o.name}</span>
              </div>
              <span className="font-mono text-slate-300 shrink-0">
                {o.winRate}% ({o.games}g{o.averageAccuracy !== null ? ` • ${o.averageAccuracy}% acc` : ''})
              </span>
            </div>
          ))}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
          <h4 className="font-bold text-rose-400">Weakest Openings &amp; Notable Extremes</h4>
          {aggregate.weakestOpenings.map((o) => (
            <div key={o.name} className="flex items-center justify-between p-2 rounded-lg bg-slate-950 border border-slate-800">
              <div className="truncate pr-2">
                <span className="font-mono text-amber-400 mr-1.5">{o.eco}</span>
                <span className="font-semibold text-slate-200">{o.name}</span>
              </div>
              <span className="font-mono text-slate-300 shrink-0">
                {o.winRate}% ({o.games}g{o.averageAccuracy !== null ? ` • ${o.averageAccuracy}% acc` : ''})
              </span>
            </div>
          ))}
          {aggregate.bestPerformanceGame && (
            <div className="pt-2 border-t border-slate-800 flex flex-wrap justify-between gap-2 text-[11px]">
              <Link
                to={`/report/${encodeURIComponent(aggregate.bestPerformanceGame.gameId)}`}
                className="text-emerald-400 hover:underline truncate"
              >
                Best Acc: {aggregate.bestPerformanceGame.title} ({aggregate.bestPerformanceGame.accuracy}%)
              </Link>
              {aggregate.worstPerformanceGame && (
                <Link
                  to={`/report/${encodeURIComponent(aggregate.worstPerformanceGame.gameId)}`}
                  className="text-rose-400 hover:underline truncate"
                >
                  Lowest Acc: {aggregate.worstPerformanceGame.title} ({aggregate.worstPerformanceGame.accuracy}%)
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
