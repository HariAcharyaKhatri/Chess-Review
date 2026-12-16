import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BarChart3,
  Calendar,
  Cpu,
  Eye,
  Swords,
  Users,
} from 'lucide-react';
import { AnalysisSession } from '../../types/chess';
import { AccuracyService } from '../../chess/accuracy';
import { PlayerSummaryService } from '../../services/playerSummaryService';
import { PlayerCareerService } from '../../services/playerCareerService';
import { RadarMetricsService } from '../../services/radarMetricsService';
import { RadarChart } from '../RadarChart/RadarChart';
import { RADAR_SERIES_PALETTE, RadarSeriesInput } from '../RadarChart/radarGeometry';
import { buildCompareRoute, buildPlayerRoute, buildReportRoute, buildReviewRoute } from '../../utils/routes';

export type BatchAggregationMode =
  | 'both_separately'
  | 'head_to_head'
  | 'named_player'
  | 'white_only'
  | 'black_only';

export type BatchWeightingMode = 'game_weighted' | 'decision_weighted';

interface BatchReportDashboardProps {
  session: AnalysisSession;
}

export const BatchReportDashboard: React.FC<BatchReportDashboardProps> = ({ session }) => {
  const completedEntries = useMemo(() => {
    return session.games
      .map((game, index) => {
        const result = session.completedResults[game.id];
        if (!result) return null;
        const summary = PlayerSummaryService.buildSummary(game, result);
        const wEval = summary.whitePerformance.evaluatedMoveCount;
        const bEval = summary.blackPerformance.evaluatedMoveCount;
        const whitePerfEst = AccuracyService.estimatePerformanceRatingDetails({
          accuracy: result.whiteAccuracy,
          acpl: result.whiteAcpl,
          opponentElo: game.blackElo,
          evaluatedMoveCount: wEval,
        });
        const blackPerfEst = AccuracyService.estimatePerformanceRatingDetails({
          accuracy: result.blackAccuracy,
          acpl: result.blackAcpl,
          opponentElo: game.whiteElo,
          evaluatedMoveCount: bEval,
        });
        return { index, game, result, summary, whitePerfEst, blackPerfEst };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [session.games, session.completedResults, session.completedGameIds.length, session.updatedAt, session.status]);

  const participants = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        games: number;
        finishedGames: number;
        ongoingGames: number;
        wins: number;
        draws: number;
        losses: number;
        points: number;
        whiteGames: number;
        blackGames: number;
        gameAccs: number[];
        whiteAccs: number[];
        blackAccs: number[];
        weightedAccSum: number;
        weightedMoves: number;
        cplSum: number;
        brilliant: number;
        great: number;
        best: number;
        mistakes: number;
        missedWin: number;
        blunders: number;
      }
    >();

    const ensure = (rawName: string) => {
      const name = (rawName || 'Unknown').trim();
      const key = name.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name,
          games: 0,
          finishedGames: 0,
          ongoingGames: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          points: 0,
          whiteGames: 0,
          blackGames: 0,
          gameAccs: [],
          whiteAccs: [],
          blackAccs: [],
          weightedAccSum: 0,
          weightedMoves: 0,
          cplSum: 0,
          brilliant: 0,
          great: 0,
          best: 0,
          mistakes: 0,
          missedWin: 0,
          blunders: 0,
        });
      }
      return map.get(key)!;
    };

    for (const entry of completedEntries) {
      const { summary, result } = entry;
      const wp = summary.whitePerformance;
      const bp = summary.blackPerformance;

      const wRec = ensure(summary.white);
      wRec.games++;
      wRec.whiteGames++;
      if (wp.outcome === 'win') {
        wRec.finishedGames++;
        wRec.wins++;
        wRec.points += 1;
      } else if (wp.outcome === 'draw') {
        wRec.finishedGames++;
        wRec.draws++;
        wRec.points += 0.5;
      } else if (wp.outcome === 'loss') {
        wRec.finishedGames++;
        wRec.losses++;
      } else if (wp.outcome === 'ongoing') {
        wRec.ongoingGames++;
      }
      if (result.whiteAccuracy !== null && Number.isFinite(result.whiteAccuracy)) {
        wRec.gameAccs.push(result.whiteAccuracy);
        wRec.whiteAccs.push(result.whiteAccuracy);
      }
      wRec.weightedAccSum += wp.accuracySum;
      wRec.weightedMoves += wp.evaluatedMoveCount;
      wRec.cplSum += wp.totalCplSum;
      wRec.brilliant += wp.classifications.brilliant;
      wRec.great += wp.classifications.great;
      wRec.best += wp.classifications.best;
      wRec.mistakes += wp.classifications.mistake;
      wRec.missedWin += wp.classifications.missed_win;
      wRec.blunders += wp.classifications.blunder;

      const bRec = ensure(summary.black);
      bRec.games++;
      bRec.blackGames++;
      if (bp.outcome === 'win') {
        bRec.finishedGames++;
        bRec.wins++;
        bRec.points += 1;
      } else if (bp.outcome === 'draw') {
        bRec.finishedGames++;
        bRec.draws++;
        bRec.points += 0.5;
      } else if (bp.outcome === 'loss') {
        bRec.finishedGames++;
        bRec.losses++;
      } else if (bp.outcome === 'ongoing') {
        bRec.ongoingGames++;
      }
      if (result.blackAccuracy !== null && Number.isFinite(result.blackAccuracy)) {
        bRec.gameAccs.push(result.blackAccuracy);
        bRec.blackAccs.push(result.blackAccuracy);
      }
      bRec.weightedAccSum += bp.accuracySum;
      bRec.weightedMoves += bp.evaluatedMoveCount;
      bRec.cplSum += bp.totalCplSum;
      bRec.brilliant += bp.classifications.brilliant;
      bRec.great += bp.classifications.great;
      bRec.best += bp.classifications.best;
      bRec.mistakes += bp.classifications.mistake;
      bRec.missedWin += bp.classifications.missed_win;
      bRec.blunders += bp.classifications.blunder;
    }

    return Array.from(map.values()).sort((a, b) => b.games - a.games || b.points - a.points);
  }, [completedEntries]);

  const isHeadToHeadMatch =
    participants.length === 2 &&
    completedEntries.length >= 2 &&
    participants[0].games === completedEntries.length;

  const [aggMode, setAggMode] = useState<BatchAggregationMode>(() =>
    session.player ? 'named_player' : isHeadToHeadMatch ? 'head_to_head' : 'both_separately'
  );
  const [weightMode, setWeightMode] = useState<BatchWeightingMode>('game_weighted');
  const [selectedNamedPlayer, setSelectedNamedPlayer] = useState<string>(
    () => session.player || participants[0]?.name || ''
  );
  const [radarPlayer, setRadarPlayer] = useState<string>(
    () => session.player || participants[0]?.name || ''
  );

  const activePlayerName = selectedNamedPlayer || participants[0]?.name || '';
  const activeRadarName = radarPlayer || participants[0]?.name || '';

  const batchOverview = useMemo(() => {
    const dates = completedEntries.map((e) => e.game.date).filter(Boolean).sort();
    const tcs = Array.from(
      new Set(completedEntries.map((e) => e.game.timeControlDisplay || e.game.timeClass))
    );
    const totalPlies = completedEntries.reduce((s, e) => s + (e.result.totalPlies || 0), 0);
    const totalEvaluated = completedEntries.reduce(
      (s, e) =>
        s +
        e.summary.whitePerformance.evaluatedMoveCount +
        e.summary.blackPerformance.evaluatedMoveCount,
      0
    );

    const wAccs = completedEntries
      .map((e) => e.result.whiteAccuracy)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const bAccs = completedEntries
      .map((e) => e.result.blackAccuracy)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const wAccSumMoves = completedEntries.reduce((s, e) => s + e.summary.whitePerformance.accuracySum, 0);
    const wMovesCount = completedEntries.reduce((s, e) => s + e.summary.whitePerformance.evaluatedMoveCount, 0);
    const bAccSumMoves = completedEntries.reduce((s, e) => s + e.summary.blackPerformance.accuracySum, 0);
    const bMovesCount = completedEntries.reduce((s, e) => s + e.summary.blackPerformance.evaluatedMoveCount, 0);

    const whiteAvgGame = wAccs.length > 0 ? Math.round((wAccs.reduce((a, b) => a + b, 0) / wAccs.length) * 10) / 10 : null;
    const blackAvgGame = bAccs.length > 0 ? Math.round((bAccs.reduce((a, b) => a + b, 0) / bAccs.length) * 10) / 10 : null;
    const whiteAvgDecision = wMovesCount > 0 ? Math.round((wAccSumMoves / wMovesCount) * 10) / 10 : null;
    const blackAvgDecision = bMovesCount > 0 ? Math.round((bAccSumMoves / bMovesCount) * 10) / 10 : null;

    const classTotals = {
      brilliant: 0,
      great: 0,
      best: 0,
      excellent: 0,
      good: 0,
      book: 0,
      inaccuracy: 0,
      mistake: 0,
      missed_win: 0,
      blunder: 0,
      forced: 0,
    };

    for (const e of completedEntries) {
      for (const side of [e.summary.whitePerformance.classifications, e.summary.blackPerformance.classifications]) {
        classTotals.brilliant += side.brilliant;
        classTotals.great += side.great;
        classTotals.best += side.best;
        classTotals.excellent += side.excellent;
        classTotals.good += side.good;
        classTotals.book += side.book;
        classTotals.inaccuracy += side.inaccuracy;
        classTotals.mistake += side.mistake;
        classTotals.missed_win += side.missed_win;
        classTotals.blunder += side.blunder;
        classTotals.forced += side.forced;
      }
    }

    const firstMeta = completedEntries[0]?.summary.methodology;
    return {
      dateRange: dates.length > 0 ? `${dates[0]} — ${dates[dates.length - 1]}` : 'N/A',
      timeControls: tcs.length > 0 ? tcs.join(', ') : 'Unknown',
      totalPlies,
      totalEvaluated,
      whiteAvgGame,
      blackAvgGame,
      whiteAvgDecision,
      blackAvgDecision,
      classTotals,
      methodology: firstMeta,
    };
  }, [completedEntries]);

  const batchRadarData = useMemo(() => {
    const sums = completedEntries.map((e) => e.summary);
    if (sums.length === 0) return null;

    if (aggMode !== 'named_player' && participants.length >= 2) {
      const topList = participants.slice(0, 5);
      const series: RadarSeriesInput[] = topList.map((p, idx) => {
        const agg = PlayerCareerService.computeCareerAggregate(p.name, sums, []);
        return {
          id: `batch_p_${idx}_${p.name}`,
          name: `${p.name} (${p.games}g)`,
          color: RADAR_SERIES_PALETTE[idx % RADAR_SERIES_PALETTE.length],
          metrics: RadarMetricsService.computeCareerRadar(sums, agg, [p.name], undefined, 'batch_profile'),
        };
      });
      return {
        isOverlay: true,
        isHeadToHead: isHeadToHeadMatch || topList.length === 2,
        primaryName: series[0].name,
        primaryMetrics: series[0].metrics,
        secondaryName: series[1]?.name,
        secondaryMetrics: series[1]?.metrics,
        series,
      };
    }

    const target = aggMode === 'named_player' ? activePlayerName : activeRadarName;
    if (!target) return null;
    const agg = PlayerCareerService.computeCareerAggregate(target, sums, []);
    const metrics = RadarMetricsService.computeCareerRadar(sums, agg, [target], undefined, 'batch_profile');
    return {
      isOverlay: false,
      isHeadToHead: false,
      primaryName: target,
      primaryMetrics: metrics,
      secondaryName: undefined,
      secondaryMetrics: undefined,
      series: [{ id: `batch_single_${target}`, name: target, color: RADAR_SERIES_PALETTE[0], metrics }],
    };
  }, [completedEntries, aggMode, isHeadToHeadMatch, participants, activePlayerName, activeRadarName]);

  if (completedEntries.length === 0) {
    return null;
  }

  const failedCount = session.status === 'error' ? Math.max(0, session.games.length - completedEntries.length) : 0;
  const meanOf = (vals: number[]) =>
    vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;

  return (
    <div className="space-y-6" data-testid="batch-intelligence-dashboard">
      {/* Batch Overview & Methodology Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Award className="h-5 w-5 text-emerald-400 shrink-0" />
              <h2 className="text-lg sm:text-xl font-extrabold text-white">
                {isHeadToHeadMatch
                  ? `Tournament Match Report: ${participants[0].name} vs ${participants[1].name}`
                  : 'Batch Analysis Intelligence Report'}
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                {completedEntries.length}/{session.games.length} Completed
                {failedCount > 0 ? ` • ${failedCount} Unfinished/Failed` : ''}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Engine: <strong className="text-slate-200">{batchOverview.methodology?.engineBuild || 'Stockfish 19'}</strong>
              {batchOverview.methodology?.nnueNetwork ? ` (${batchOverview.methodology.nnueNetwork})` : ''} • Depth{' '}
              <strong className="text-emerald-400 font-mono">{session.settings.depth}</strong> • Formula:{' '}
              <strong className="text-slate-200">{batchOverview.methodology?.formulaLabel || session.settings.accuracyMode}</strong>
              {participants.length >= 2 && (
                <Link
                  to={buildCompareRoute({
                    mode: 'players',
                    players: participants.slice(0, 5).map((p) => p.name),
                    sessionId: session.id,
                    scope: 'batch',
                  })}
                  data-testid="batch-compare-players-link"
                  className="ml-2 text-accent hover:underline font-semibold"
                >
                  Compare Players →
                </Link>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={aggMode}
              onChange={(e) => setAggMode(e.target.value as BatchAggregationMode)}
              aria-label="Batch aggregation mode"
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200"
            >
              <option value="both_separately">Aggregation: White &amp; Black Separately</option>
              {participants.length >= 2 && <option value="head_to_head">Aggregation: Head-to-Head Match</option>}
              <option value="named_player">Aggregation: Individual Named Player</option>
              <option value="white_only">Aggregation: White Players Only</option>
              <option value="black_only">Aggregation: Black Players Only</option>
            </select>

            <select
              value={weightMode}
              onChange={(e) => setWeightMode(e.target.value as BatchWeightingMode)}
              aria-label="Batch weighting mode"
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200"
            >
              <option value="game_weighted">Weighting: Equal Game-Weighted</option>
              <option value="decision_weighted">Weighting: Decision-Weighted (Per Move)</option>
            </select>

            {aggMode === 'named_player' && participants.length > 0 && (
              <select
                value={activePlayerName}
                onChange={(e) => setSelectedNamedPlayer(e.target.value)}
                aria-label="Selected named player"
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-emerald-500/40 text-emerald-300 font-semibold"
              >
                {participants.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({p.games}g)
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800">
            <span className="text-[10px] font-mono uppercase text-slate-500 flex items-center gap-1">
              <Calendar className="h-3 w-3" /> Date Range
            </span>
            <strong className="text-slate-200 font-mono block mt-1">{batchOverview.dateRange}</strong>
          </div>
          <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800">
            <span className="text-[10px] font-mono uppercase text-slate-500 flex items-center gap-1">
              <Cpu className="h-3 w-3" /> Total Moves
            </span>
            <strong className="text-slate-200 font-mono block mt-1">
              {batchOverview.totalPlies} plies ({batchOverview.totalEvaluated} evals)
            </strong>
          </div>
          <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800">
            <span className="text-[10px] font-mono uppercase text-slate-500 flex items-center gap-1">
              <BarChart3 className="h-3 w-3" /> White / Black Batch Avg
            </span>
            <strong className="text-emerald-400 font-mono block mt-1">
              W:{' '}
              {weightMode === 'game_weighted'
                ? `${batchOverview.whiteAvgGame ?? 'N/A'}%`
                : `${batchOverview.whiteAvgDecision ?? 'N/A'}%`}{' '}
              • B:{' '}
              {weightMode === 'game_weighted'
                ? `${batchOverview.blackAvgGame ?? 'N/A'}%`
                : `${batchOverview.blackAvgDecision ?? 'N/A'}%`}
            </strong>
          </div>
          <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800">
            <span className="text-[10px] font-mono uppercase text-slate-500 flex items-center gap-1">
              <Users className="h-3 w-3" /> Time Controls
            </span>
            <strong className="text-slate-200 truncate block mt-1">{batchOverview.timeControls}</strong>
          </div>
        </div>

        {/* Independent Player Breakdown Cards + Ability Profile Deep Links */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {participants.slice(0, 6).map((p, idx) => {
            const gameAcc = meanOf(p.gameAccs);
            const decAcc = p.weightedMoves > 0 ? Math.round((p.weightedAccSum / p.weightedMoves) * 10) / 10 : null;
            const displayedAcc = weightMode === 'game_weighted' ? gameAcc : decAcc;
            const acpl = p.weightedMoves > 0 ? Math.round((p.cplSum / p.weightedMoves) * 10) / 10 : null;
            return (
              <div
                key={p.name}
                className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-bold text-white">{p.name}</span>
                    <span className="ml-2 text-[11px] font-mono text-slate-400" data-testid="batch-participant-score">
                      Score:{' '}
                      {p.finishedGames > 0
                        ? `${p.points}/${p.finishedGames} (${p.wins}W–${p.draws}D–${p.losses}L)`
                        : 'No finished games'}
                      {p.ongoingGames > 0 ? ` • ${p.ongoingGames} ongoing (*)` : ''}
                    </span>
                  </div>
                  <Link
                    to={buildPlayerRoute({ username: p.name, tab: 'overview', sessionId: session.id })}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/35 text-indigo-300 font-bold text-[11px] inline-flex items-center gap-1"
                  >
                    <Swords className="h-3 w-3" />
                    <span>Ability Profile &amp; Radar</span>
                  </Link>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">
                      {p.name} ({weightMode === 'game_weighted' ? 'Game Mean' : 'Move-Weighted'})
                    </span>
                    <strong className={idx === 0 ? 'text-emerald-400 text-sm' : 'text-sky-400 text-sm'}>
                      {displayedAcc !== null ? `${displayedAcc}%` : 'N/A'}
                    </strong>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">W / B Acc &amp; ACPL</span>
                    <strong className="text-slate-200">
                      {meanOf(p.whiteAccs) ?? 'N/A'}% / {meanOf(p.blackAccs) ?? 'N/A'}% ({acpl ?? 'N/A'}cp)
                    </strong>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">!! / ! / ? / ??</span>
                    <strong className="text-slate-200">
                      <span className="text-cyan-300">{p.brilliant}</span> /{' '}
                      <span className="text-indigo-300">{p.great}</span> /{' '}
                      <span className="text-orange-300">{p.mistakes}</span> /{' '}
                      <span className="text-rose-400">{p.blunders}</span>
                    </strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Batch Classification Reconciliation Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800 text-[11px] font-mono">
          <span className="text-slate-400 font-sans font-bold">Batch Move Totals:</span>
          {[
            ['Brilliant', batchOverview.classTotals.brilliant, 'text-cyan-300'],
            ['Great', batchOverview.classTotals.great, 'text-indigo-300'],
            ['Best', batchOverview.classTotals.best, 'text-emerald-400'],
            ['Book', batchOverview.classTotals.book, 'text-amber-300'],
            ['Inaccuracy', batchOverview.classTotals.inaccuracy, 'text-yellow-300'],
            ['Mistake', batchOverview.classTotals.mistake, 'text-orange-400'],
            ['Miss', batchOverview.classTotals.missed_win, 'text-rose-300'],
            ['Blunder', batchOverview.classTotals.blunder, 'text-red-400'],
            ['Forced', batchOverview.classTotals.forced, 'text-slate-400'],
          ].map(([label, val, cls]) => (
            <span key={String(label)} className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
              {label}: <strong className={String(cls)}>{val}</strong>
            </span>
          ))}
        </div>
      </div>

      {/* Batch / Tournament Match Radar */}
      {batchRadarData && (
        <div className="space-y-2">
          {!batchRadarData.isOverlay && participants.length > 1 && (
            <div className="flex items-center justify-end gap-2 text-xs">
              <span className="text-slate-400">Batch Radar Player:</span>
              <select
                value={activeRadarName}
                onChange={(e) => setRadarPlayer(e.target.value)}
                aria-label="Select player for batch radar"
                className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
              >
                {participants.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({p.games}g)
                  </option>
                ))}
              </select>
            </div>
          )}
          <RadarChart
            title={
              batchRadarData.isHeadToHead
                ? `${participants[0].name} vs ${participants[1].name} — Batch Match Skill Radar`
                : batchRadarData.isOverlay
                ? `Tournament Batch Overlay (${batchRadarData.series.length} players)`
                : `${batchRadarData.primaryName} — Batch Ability Radar`
            }
            scopeLabel={`Batch Scope (${completedEntries.length} games)`}
            methodologyLabel={batchOverview.methodology?.formulaLabel}
            versionLabel={`Depth ${session.settings.depth}`}
            primaryName={batchRadarData.primaryName}
            primaryColor={RADAR_SERIES_PALETTE[0]}
            primaryMetrics={batchRadarData.primaryMetrics}
            secondaryName={batchRadarData.secondaryName}
            secondaryColor={RADAR_SERIES_PALETTE[1]}
            secondaryMetrics={batchRadarData.secondaryMetrics}
            series={batchRadarData.series}
          />
        </div>
      )}

      {/* Independent White & Black Columns Breakdown Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white">
              Game-by-Game Independent White &amp; Black Breakdown
            </h3>
            <p className="text-xs text-slate-400">
              Independent player accuracies, ACPL, estimated performance ratings, and key error classifications per game.
            </p>
          </div>
          <span className="text-xs font-mono text-emerald-400 font-bold">
            {completedEntries.length} / {session.games.length} Analysed
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800 text-[11px]">
              <tr>
                <th className="p-2.5">#</th>
                <th className="p-2.5">Players</th>
                <th className="p-2.5">Date / TC</th>
                <th className="p-2.5">Result</th>
                {aggMode === 'named_player' && activePlayerName && (
                  <th className="p-2.5 text-emerald-300">{activePlayerName} Acc</th>
                )}
                <th className="p-2.5 text-emerald-400">White Acc</th>
                <th className="p-2.5 text-sky-400">Black Acc</th>
                <th className="p-2.5">W / B ACPL</th>
                <th className="p-2.5">W / B Est. Perf</th>
                <th className="p-2.5">W / B !!</th>
                <th className="p-2.5">W / B ?</th>
                <th className="p-2.5">W / B ??</th>
                <th className="p-2.5 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
              {completedEntries.map(({ index, game, result, whitePerfEst, blackPerfEst }) => {
                const pNorm = activePlayerName.trim().toLowerCase();
                const namedAcc =
                  game.white.trim().toLowerCase() === pNorm
                    ? result.whiteAccuracy
                    : game.black.trim().toLowerCase() === pNorm
                    ? result.blackAccuracy
                    : null;
                return (
                  <tr key={game.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="p-2.5 font-bold text-slate-400">{index + 1}</td>
                    <td className="p-2.5 font-sans font-semibold text-slate-200">
                      {game.white} vs {game.black}
                    </td>
                    <td className="p-2.5 text-slate-400">
                      {game.date} • {game.timeControlDisplay || game.timeClass}
                    </td>
                    <td className="p-2.5 font-bold text-white">{game.result}</td>
                    {aggMode === 'named_player' && activePlayerName && (
                      <td className="p-2.5 font-bold text-emerald-300">
                        {namedAcc !== null ? `${namedAcc}%` : 'N/A'}
                      </td>
                    )}
                    <td className="p-2.5 font-bold text-emerald-400">
                      {result.whiteAccuracy !== null ? `${result.whiteAccuracy}%` : 'N/A'}
                    </td>
                    <td className="p-2.5 font-bold text-sky-400">
                      {result.blackAccuracy !== null ? `${result.blackAccuracy}%` : 'N/A'}
                    </td>
                    <td className="p-2.5 text-slate-300">
                      {result.whiteAcpl ?? 'N/A'} / {result.blackAcpl ?? 'N/A'}
                    </td>
                    <td className="p-2.5 text-slate-400">
                      {whitePerfEst.sufficientData && whitePerfEst.rating ? `~${whitePerfEst.rating}` : 'N/A'} /{' '}
                      {blackPerfEst.sufficientData && blackPerfEst.rating ? `~${blackPerfEst.rating}` : 'N/A'}
                    </td>
                    <td className="p-2.5 text-cyan-300">
                      {result.whiteClassifications.brilliant} / {result.blackClassifications.brilliant}
                    </td>
                    <td className="p-2.5 text-orange-300">
                      {result.whiteClassifications.mistake} / {result.blackClassifications.mistake}
                    </td>
                    <td className="p-2.5 text-rose-400">
                      {result.whiteClassifications.blunder} / {result.blackClassifications.blunder}
                    </td>
                    <td className="p-2.5 text-right font-sans">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to={buildReviewRoute(game.id, { ply: 0 })}
                          className="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 font-semibold inline-flex items-center gap-1"
                        >
                          <Eye className="h-3 w-3" />
                          <span>Review</span>
                        </Link>
                        <Link
                          to={buildReportRoute(game.id)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                        >
                          Report
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
