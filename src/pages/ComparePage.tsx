import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnalysisSession, GameMetadata, GameAnalysisResult } from '../types/chess';
import { GameAnalysisSummary, PlayerIdentity, ProfileSnapshot } from '../types/playerIntelligence';
import { storageService } from '../storage/indexedDb';
import { PlayerAnalytics } from '../services/playerAnalytics';
import { PlayerCareerService } from '../services/playerCareerService';
import { PlayerIdentityService } from '../services/playerIdentityService';
import { PlayerSummaryService } from '../services/playerSummaryService';
import { RadarMetricsService } from '../services/radarMetricsService';
import { RadarChart } from '../components/RadarChart/RadarChart';
import { RADAR_SERIES_PALETTE, RadarSeriesInput } from '../components/RadarChart/radarGeometry';
import { buildPlayerRoute } from '../utils/routes';
import { formatPercent, formatPercentPointsDelta } from '../chess/accuracyCore.mjs';
import {
  Scale,
  AlertCircle,
  TrendingUp,
  BarChart3,
  ArrowRight,
  Award,
  CheckCircle2,
  Calendar,
  Users,
  History,
  Swords,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';

function snapshotDisplayName(snapshot: ProfileSnapshot): string {
  const player = snapshot.aggregate?.playerName?.trim() || snapshot.playerId;
  const created = new Date(snapshot.createdAt);
  const timestamp = Number.isFinite(created.getTime())
    ? created.toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
    : '';
  return [player, snapshot.label, timestamp].filter(Boolean).join(' · ');
}

export const ComparePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [games, setGames] = useState<GameMetadata[]>([]);
  const [summaries, setSummaries] = useState<GameAnalysisSummary[]>([]);
  const [players, setPlayers] = useState<PlayerIdentity[]>([]);
  const [snapshots, setSnapshots] = useState<ProfileSnapshot[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [batchSession, setBatchSession] = useState<AnalysisSession | null>(null);
  const [compareScope, setCompareScope] = useState<'batch' | 'career'>('career');
  const [routeWarning, setRouteWarning] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<'cohort' | 'period' | 'players'>(() => {
    const m = searchParams.get('mode');
    return m === 'players' || m === 'period' ? m : 'cohort';
  });

  // Mode 1: Oldest vs Recent Cohort (default 10 matches first visible preset button [10, 25, 50, 100])
  const [username, setUsername] = useState('');
  const [sampleSize, setSampleSize] = useState(10);
  const [activeTab, setActiveTab] = useState<'cards' | 'charts' | 'radar'>('cards');

  // Mode 2: Date Range / Snapshot Period Comparison
  const [periodAType, setPeriodAType] = useState<'prev_month' | 'prev_week' | 'custom'>('prev_month');
  const [periodAFrom, setPeriodAFrom] = useState('');
  const [periodATo, setPeriodATo] = useState('');
  const [periodBFrom, setPeriodBFrom] = useState('');
  const [periodBTo, setPeriodBTo] = useState('');
  const [snapAId, setSnapAId] = useState('');
  const [snapBId, setSnapBId] = useState('');

  // Mode 3: Player vs Player (supports up to 5 overlay series)
  const [playerA, setPlayerA] = useState('');
  const [playerB, setPlayerB] = useState('');
  const [extraPlayers, setExtraPlayers] = useState<string[]>([]);
  const [pendingExtraPlayer, setPendingExtraPlayer] = useState('');

  useEffect(() => {
    loadData();
    let timer: number | null = null;
    const unsub = storageService.subscribe(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void loadData();
      }, 250);
    });
    return () => {
      unsub();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [searchParams]);

  const loadData = async () => {
    const paramSessionId = searchParams.get('sessionId');
    const paramScope = searchParams.get('scope');
    const paramMode = searchParams.get('mode');
    const paramPlayers = searchParams.getAll('player').map((s) => s.trim()).filter(Boolean);
    const paramPlayerIds = searchParams.getAll('playerId').map((s) => s.trim()).filter(Boolean);

    await storageService.migrateExistingResultsToSummaries();
    const [loadedGames, loadedResults, loadedSummaries, loadedSnaps, loadedSession] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
      storageService.getAllGameSummaries(),
      storageService.getAllProfileSnapshots(),
      paramSessionId ? storageService.getSession(paramSessionId) : Promise.resolve(undefined),
    ]);
    let discovered: Awaited<ReturnType<typeof PlayerIdentityService.discoverLocalProfiles>> = [];
    try {
      discovered = await PlayerIdentityService.discoverLocalProfiles(loadedGames, loadedSummaries);
    } catch {
      discovered = [];
    }

    setGames(loadedGames);
    setSummaries(loadedSummaries);
    setPlayers(discovered);
    setSnapshots(loadedSnaps);
    setBatchSession(loadedSession || null);
    setCompareScope(loadedSession && paramScope !== 'career' ? 'batch' : 'career');

    const map = new Map<string, GameAnalysisResult>();
    loadedResults.forEach((r) => map.set(r.gameId, r));
    if (loadedSession?.completedResults) {
      Object.values(loadedSession.completedResults).forEach((r) => {
        if (r?.gameId && !map.has(r.gameId)) map.set(r.gameId, r);
      });
    }
    setResultsMap(map);

    if (paramMode === 'players' || paramPlayers.length > 0 || paramPlayerIds.length > 0 || loadedSession) {
      setCompareMode('players');
    } else if (paramMode === 'period') {
      setCompareMode('period');
    }

    const counts: Record<string, number> = {};
    const canonicalByLower = new Map<string, string>();
    const addName = (n?: string) => {
      const clean = (n || '').trim();
      if (!clean) return;
      counts[clean] = (counts[clean] || 0) + 1;
      if (!canonicalByLower.has(clean.toLowerCase())) {
        canonicalByLower.set(clean.toLowerCase(), clean);
      }
    };
    loadedGames.forEach((g) => {
      addName(g.white);
      addName(g.black);
    });
    loadedSummaries.forEach((s) => {
      if (!loadedGames.some((g) => g.id === s.gameId)) {
        addName(s.white);
        addName(s.black);
      }
    });
    loadedSession?.games.forEach((g) => {
      addName(g.white);
      addName(g.black);
    });

    const sortedNames = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([n]) => n);

    const hasExplicitPlayerRequest = paramPlayers.length > 0 || paramPlayerIds.length > 0;
    if (paramSessionId && !loadedSession) {
      setRouteWarning(`Requested batch session "${paramSessionId}" was not found in local storage.`);
    } else if (hasExplicitPlayerRequest) {
      const requestedResolved: string[] = [];
      const missing: string[] = [];

      for (const pid of paramPlayerIds) {
        const idMatch = discovered.find((p) => p.playerId === pid);
        if (idMatch) {
          requestedResolved.push(idMatch.username);
        } else {
          missing.push(pid);
        }
      }
      for (const rawName of paramPlayers) {
        const matched = canonicalByLower.get(rawName.toLowerCase());
        if (matched) {
          if (!requestedResolved.includes(matched)) requestedResolved.push(matched);
        } else {
          missing.push(rawName);
        }
      }

      if (missing.length > 0) {
        setRouteWarning(
          `Requested player(s) not found in local library: ${missing.join(', ')}. Showing only matching records.`
        );
      } else {
        setRouteWarning(null);
      }

      if (requestedResolved.length > 0) {
        setPlayerA(requestedResolved[0]);
        setPlayerB(requestedResolved[1] || requestedResolved[0]);
        setExtraPlayers(requestedResolved.slice(2, 5));
        setUsername((prev) => prev || requestedResolved[0]);
      } else {
        setPlayerA('');
        setPlayerB('');
        setExtraPlayers([]);
      }
    } else if (loadedSession && loadedSession.games.length > 0) {
      setRouteWarning(null);
      const batchCounts: Record<string, number> = {};
      for (const g of loadedSession.games) {
        if (g.white) batchCounts[g.white] = (batchCounts[g.white] || 0) + 1;
        if (g.black) batchCounts[g.black] = (batchCounts[g.black] || 0) + 1;
      }
      const batchParticipants = Object.entries(batchCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([n]) => n);
      if (batchParticipants[0]) {
        setPlayerA(batchParticipants[0]);
        setUsername((prev) => prev || batchParticipants[0]);
      }
      if (batchParticipants[1]) {
        setPlayerB(batchParticipants[1]);
      } else if (batchParticipants[0]) {
        setPlayerB(batchParticipants[0]);
      }
    } else {
      setRouteWarning(null);
      if (sortedNames[0]) {
        setUsername((prev) => prev || sortedNames[0]);
        setPlayerA((prev) => prev || sortedNames[0]);
      }
      if (sortedNames[1]) {
        setPlayerB((prev) => prev || sortedNames[1]);
      } else if (sortedNames[0]) {
        setPlayerB((prev) => prev || sortedNames[0]);
      }
    }
  };

  const scopedComparisonData = useMemo(() => {
    if (compareScope === 'batch' && batchSession) {
      const batchIdSet = new Set(batchSession.gameIds);
      const batchGamesMap = new Map<string, GameMetadata>();
      games.filter((g) => batchIdSet.has(g.id)).forEach((g) => batchGamesMap.set(g.id, g));
      batchSession.games.forEach((g) => {
        if (!batchGamesMap.has(g.id)) batchGamesMap.set(g.id, g);
      });
      const batchGamesList = Array.from(batchGamesMap.values());
      const batchSummaries = summaries.filter((s) => batchIdSet.has(s.gameId));
      const existingSumIds = new Set(batchSummaries.map((s) => s.gameId));
      const mergedSummaries = [...batchSummaries];
      for (const g of batchGamesList) {
        if (!existingSumIds.has(g.id) && resultsMap.has(g.id)) {
          mergedSummaries.push(PlayerSummaryService.buildSummary(g, resultsMap.get(g.id)!));
        }
      }
      return { scopedGames: batchGamesList, scopedSummaries: mergedSummaries };
    }
    return { scopedGames: games, scopedSummaries: summaries };
  }, [compareScope, batchSession, games, summaries, resultsMap]);

  const detectedPlayers = useMemo(() => {
    const useBatchList = compareMode === 'players' && compareScope === 'batch' && batchSession;
    const sourceGames = useBatchList ? scopedComparisonData.scopedGames : games;
    const sourceSummaries = useBatchList ? scopedComparisonData.scopedSummaries : summaries;
    const counts: Record<string, number> = {};
    sourceGames.forEach((g) => {
      if (g.white) counts[g.white] = (counts[g.white] || 0) + 1;
      if (g.black) counts[g.black] = (counts[g.black] || 0) + 1;
    });
    sourceSummaries.forEach((s) => {
      if (!sourceGames.some((g) => g.id === s.gameId)) {
        if (s.white) counts[s.white] = (counts[s.white] || 0) + 1;
        if (s.black) counts[s.black] = (counts[s.black] || 0) + 1;
      }
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [compareMode, compareScope, batchSession, scopedComparisonData, games, summaries]);

  const oldestRecentRadars = useMemo(() => {
    if (!username || summaries.length === 0) return null;
    const clean = username.trim().toLowerCase();
    const matching = summaries
      .filter((s) => s.white.toLowerCase() === clean || s.black.toLowerCase() === clean)
      .sort((a, b) => (a.endTime ?? Date.parse(a.date.replace(/\./g, '-'))) - (b.endTime ?? Date.parse(b.date.replace(/\./g, '-'))));
    if (matching.length < 2) return null;
    const actualSize = Math.min(sampleSize, Math.floor(matching.length / 2) || 1);
    const oldest = matching.slice(0, actualSize);
    const recent = matching.slice(-actualSize);
    const oldAgg = PlayerCareerService.computeCareerAggregate(username, oldest, []);
    const recAgg = PlayerCareerService.computeCareerAggregate(username, recent, []);
    const oldMeth = Object.keys(oldAgg.methodologyBreakdown);
    const recMeth = Object.keys(recAgg.methodologyBreakdown);
    const methodologyMismatch =
      oldMeth.length > 0 && recMeth.length > 0 && JSON.stringify(oldMeth.sort()) !== JSON.stringify(recMeth.sort());
    return {
      oldRadar: RadarMetricsService.computeCareerRadar(oldest, oldAgg, [username]),
      recRadar: RadarMetricsService.computeCareerRadar(recent, recAgg, [username]),
      methodologyMismatch,
      oldMeth: oldMeth.join(', '),
      recMeth: recMeth.join(', '),
    };
  }, [username, summaries, sampleSize]);

  const periodComparison = useMemo(() => {
    if (!username) return null;
    const now = new Date();
    const iso = (d: Date) => d.toISOString().split('T')[0];
    let fA = periodAFrom;
    let tA = periodATo;
    let fB = periodBFrom;
    let tB = periodBTo;

    if (periodAType !== 'custom') {
      const days = periodAType === 'prev_week' ? 7 : 30;
      const dateDaysAgo = (offset: number) => iso(new Date(now.getTime() - offset * 86400000));
      // Date filters include both endpoints; use consecutive whole UTC days.
      fA = dateDaysAgo(2 * days - 1);
      tA = dateDaysAgo(days);
      fB = dateDaysAgo(days - 1);
      tB = iso(now);
    }

    const aggA = PlayerCareerService.computeCareerAggregate(username, summaries, games, {
      dateFrom: fA || undefined,
      dateTo: tA || undefined,
    });
    const aggB = PlayerCareerService.computeCareerAggregate(username, summaries, games, {
      dateFrom: fB || undefined,
      dateTo: tB || undefined,
    });
    const clean = username.trim().toLowerCase();
    const filterSums = (df?: string, dt?: string) =>
      summaries.filter((s) => {
        if (s.white.toLowerCase() !== clean && s.black.toLowerCase() !== clean) return false;
        const d = s.date.replace(/\./g, '-');
        if (df && d < df) return false;
        if (dt && d > dt) return false;
        return true;
      });
    const sumsA = filterSums(fA || undefined, tA || undefined);
    const sumsB = filterSums(fB || undefined, tB || undefined);
    return {
      fA: fA || 'Start',
      tA: tA || 'Now',
      fB: fB || 'Start',
      tB: tB || 'Now',
      aggA,
      aggB,
      radarA: RadarMetricsService.computeCareerRadar(sumsA, aggA, [username]),
      radarB: RadarMetricsService.computeCareerRadar(sumsB, aggB, [username]),
    };
  }, [username, summaries, games, periodAType, periodAFrom, periodATo, periodBFrom, periodBTo]);

  const playerVsPlayer = useMemo(() => {
    if (!playerA || !playerB) return null;
    const { scopedGames, scopedSummaries } = scopedComparisonData;
    const aggA = PlayerCareerService.computeCareerAggregate(playerA, scopedSummaries, scopedGames);
    const aggB = PlayerCareerService.computeCareerAggregate(playerB, scopedSummaries, scopedGames);
    const radarA = RadarMetricsService.computeCareerRadar(scopedSummaries, aggA, [playerA]);
    const radarB = RadarMetricsService.computeCareerRadar(scopedSummaries, aggB, [playerB]);
    const idA = players.find((p) => p.username.toLowerCase() === playerA.toLowerCase());
    const idB = players.find((p) => p.username.toLowerCase() === playerB.toLowerCase());

    const lowA = playerA.trim().toLowerCase();
    const lowB = playerB.trim().toLowerCase();
    const h2hGames = scopedGames.filter(
      (g) =>
        (g.white.toLowerCase() === lowA && g.black.toLowerCase() === lowB) ||
        (g.white.toLowerCase() === lowB && g.black.toLowerCase() === lowA)
    );
    let winsA = 0, winsB = 0, draws = 0;
    for (const g of h2hGames) {
      const aWhite = g.white.toLowerCase() === lowA;
      if (g.result === '1-0') { if (aWhite) winsA++; else winsB++; }
      else if (g.result === '0-1') { if (!aWhite) winsA++; else winsB++; }
      else if (g.result === '1/2-1/2') draws++;
    }

    const methA = Object.keys(aggA.methodologyBreakdown).sort().join('|');
    const methB = Object.keys(aggB.methodologyBreakdown).sort().join('|');
    return {
      aggA,
      aggB,
      radarA,
      radarB,
      idA,
      idB,
      h2h: { total: h2hGames.length, winsA, winsB, draws },
      methodologyMismatch: Boolean(methA && methB && methA !== methB),
    };
  }, [playerA, playerB, scopedComparisonData, players]);

  const { cohortGames, cohortResultsMap } = useMemo(() => {
    const rawIds = new Set(games.map((g) => g.id));
    const mergedGames: GameMetadata[] = [...games];
    const mergedResults = new Map<string, GameAnalysisResult>(resultsMap);

    for (const s of summaries) {
      if (!rawIds.has(s.gameId)) {
        mergedGames.push({
          id: s.gameId,
          platform: s.platform,
          url: s.url,
          white: s.white,
          black: s.black,
          whiteElo: s.whiteElo,
          blackElo: s.blackElo,
          result: s.result,
          date: s.date,
          timeControl: s.timeControl,
          timeClass: s.timeClass,
          timeControlDisplay: s.timeControlDisplay,
          eco: s.eco,
          openingName: s.openingName,
          pgn: '',
          plyCount: s.plyCount,
          endTime: s.endTime,
        });
      }
      if (!mergedResults.has(s.gameId)) {
        mergedResults.set(s.gameId, {
          gameId: s.gameId,
          analyzedAt: s.analyzedAt,
          engineVersion: s.methodology.engineBuild,
          engineBuild: s.methodology.engineBuild,
          nnueNetwork: s.methodology.nnueNetwork,
          accuracyMode:
            s.methodology.accuracyMode === 'unknown' ? undefined : s.methodology.accuracyMode,
          targetDepth: s.methodology.targetDepth,
          analyzedPlies: s.analyzedPlies,
          whiteAccuracy: s.whitePerformance.accuracy,
          blackAccuracy: s.blackPerformance.accuracy,
          whiteAcpl: s.whitePerformance.acpl,
          blackAcpl: s.blackPerformance.acpl,
          moves: [],
          whiteClassifications: s.whitePerformance.classifications,
          blackClassifications: s.blackPerformance.classifications,
          totalPlies: s.plyCount,
        });
      }
    }

    return { cohortGames: mergedGames, cohortResultsMap: mergedResults };
  }, [games, resultsMap, summaries]);

  const comparison =
    username && cohortGames.length > 0
      ? PlayerAnalytics.compareOldestVsRecent(username, cohortGames, cohortResultsMap, sampleSize)
      : null;

  const hasAnalyzedCohorts = Boolean(
    comparison &&
      comparison.oldestSample.analyzedGames > 0 &&
      comparison.recentSample.analyzedGames > 0 &&
      comparison.deltaAccuracy !== null
  );
  const isIdenticalSingleGameCohort = Boolean(
    comparison &&
      (comparison.totalPlayerGames < 2 ||
        (comparison.oldestSample.gameCount === 1 && comparison.overlapCount === 1))
  );

  const chartData = comparison
    ? [
        ...(hasAnalyzedCohorts
          ? [
              {
                metric: 'Accuracy (%)',
                Oldest: comparison.oldestSample.avgAccuracy,
                Recent: comparison.recentSample.avgAccuracy,
              },
              {
                metric: 'Avg CPL (cp)',
                Oldest: comparison.oldestSample.avgAcpl,
                Recent: comparison.recentSample.avgAcpl,
              },
              {
                metric: 'Blunders/Game (x10)',
                Oldest:
                  comparison.oldestSample.blundersPerGame !== null
                    ? comparison.oldestSample.blundersPerGame * 10
                    : null,
                Recent:
                  comparison.recentSample.blundersPerGame !== null
                    ? comparison.recentSample.blundersPerGame * 10
                    : null,
              },
            ]
          : []),
        {
          metric: 'Win Rate (%)',
          Oldest: comparison.oldestSample.winRate,
          Recent: comparison.recentSample.winRate,
        },
      ]
    : [];

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
            <Scale className="h-6 w-6 text-emerald-400 shrink-0" />
            <span>Oldest vs. Recent Cohort Comparison</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Track your chess improvement trajectory by contrasting your earliest recorded games with your most recent games.
          </p>
        </div>

        {/* Player Selector & Sample size buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {detectedPlayers.length > 1 && (
            <select
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
            >
              {detectedPlayers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {[10, 25, 50, 100].map((size) => (
              <button
                key={size}
                onClick={() => setSampleSize(size)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  sampleSize === size
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {size}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Overlap alert if applicable (strictly reports selected player game count, never global library size) */}
      {compareMode === 'cohort' && comparison?.hasOverlap && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-start gap-3 text-amber-300 text-xs">
          <AlertCircle className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
          <div>
            <span className="font-bold">Cohort Overlap Notice:</span>{' '}
            <span data-testid="compare-player-game-count">
              {username} currently has {comparison.totalPlayerGames} total{' '}
              {comparison.totalPlayerGames === 1 ? 'game' : 'games'}
            </span>
            {comparison.totalPlayerGames < 2 ? (
              <>
                {' '}
                (library total: {cohortGames.length}). At least 2 games are required for disjoint oldest vs
                recent comparison; both panels currently reflect the same single game.
              </>
            ) : (
              <>
                . The oldest {comparison.oldestSample.gameCount} and recent {comparison.recentSample.gameCount}{' '}
                samples share {comparison.overlapCount} overlapping game(s). Import more historical games to
                generate disjoint cohorts.
              </>
            )}
          </div>
        </div>
      )}

      {routeWarning && (
        <div
          role="alert"
          className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-start gap-3 text-amber-200 text-xs"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
          <div>{routeWarning}</div>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 bg-slate-900/90 p-1.5 rounded-2xl border border-slate-800 text-xs font-bold">
        {([
          ['cohort', 'Oldest vs Recent Cohorts', Scale],
          ['period', 'Date Range & Snapshots', History],
          ['players', 'Player vs Player', Users],
        ] as const).map(([mode, label, Icon]) => (
          <button
            key={mode}
            type="button"
            onClick={() => setCompareMode(mode)}
            className={`flex-1 min-w-[140px] py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              compareMode === mode
                ? 'bg-emerald-600 text-white shadow-md'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Mode 1: Oldest vs Recent */}
      {compareMode === 'cohort' && (comparison ? (
        <div className="space-y-6">
          {/* Subnavigation Tabs */}
          <div className="flex items-center gap-1 bg-slate-900/80 p-1.5 rounded-2xl border border-slate-800">
            <button
              onClick={() => setActiveTab('cards')}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'cards'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              <span>Side-by-Side Scorecards &amp; Deltas</span>
            </button>

            <button
              onClick={() => setActiveTab('radar')}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'radar'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <Swords className="h-4 w-4" />
              <span>Radar Overlay</span>
            </button>

            <button
              onClick={() => setActiveTab('charts')}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'charts'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <TrendingUp className="h-4 w-4" />
              <span>Comparative Progression Chart</span>
            </button>
          </div>

          {activeTab === 'cards' && (
            <div className="space-y-6">
              {/* Side by side comparison cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                {/* Oldest Sample Card */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-md relative overflow-hidden">
                  <div className="flex items-center justify-between mb-4">
                    <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-slate-800 text-slate-300">
                      {comparison.oldestSample.label}
                    </span>
                    <span className="text-xs text-slate-400 font-mono flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      <span>{comparison.oldestSample.dateRange.from} — {comparison.oldestSample.dateRange.to}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:gap-4 mt-4">
                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <span className="text-xs text-slate-400 block mb-1">Average Accuracy</span>
                      <span className="text-2xl font-extrabold text-white font-mono">
                        {comparison.oldestSample.analyzedGames > 0
                          ? formatPercent(comparison.oldestSample.avgAccuracy, 'Not analyzed')
                          : <span className="text-base text-slate-400">Not analyzed</span>}
                      </span>
                    </div>

                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <span className="text-xs text-slate-400 block mb-1">Win Rate</span>
                      <span className="text-2xl font-extrabold text-white font-mono">
                        {formatPercent(comparison.oldestSample.winRate)}
                      </span>
                    </div>

                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <span className="text-xs text-slate-400 block mb-1">Centipawn Loss</span>
                      <span className="text-2xl font-extrabold text-slate-300 font-mono">
                        {comparison.oldestSample.analyzedGames > 0 ? (
                          <>
                            {comparison.oldestSample.avgAcpl} <span className="text-xs text-slate-500 font-normal">cp</span>
                          </>
                        ) : (
                          <span className="text-base text-slate-400">N/A</span>
                        )}
                      </span>
                    </div>

                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <span className="text-xs text-slate-400 block mb-1">Blunders / Game</span>
                      <span className="text-2xl font-extrabold text-rose-400 font-mono">
                        {comparison.oldestSample.analyzedGames > 0
                          ? comparison.oldestSample.blundersPerGame
                          : <span className="text-base text-slate-400">N/A</span>}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Recent Sample Card */}
                <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-5 sm:p-6 shadow-md relative overflow-hidden">
                  <div className="flex items-center justify-between mb-4">
                    <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                      {comparison.recentSample.label}
                    </span>
                    <span className="text-xs text-slate-400 font-mono flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      <span>{comparison.recentSample.dateRange.from} — {comparison.recentSample.dateRange.to}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:gap-4 mt-4">
                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-400 block mb-1">Average Accuracy</span>
                        {hasAnalyzedCohorts && comparison.deltaAccuracy !== null && Math.round(comparison.deltaAccuracy * 10) / 10 !== 0 && (
                          <span
                            className={`text-xs font-bold font-mono px-1.5 py-0.5 rounded ${
                              comparison.deltaAccuracy > 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                            }`}
                          >
                            {formatPercentPointsDelta(comparison.deltaAccuracy)}
                          </span>
                        )}
                      </div>
                      <span className="text-2xl font-extrabold text-emerald-400 font-mono">
                        {comparison.recentSample.analyzedGames > 0
                          ? formatPercent(comparison.recentSample.avgAccuracy, 'Not analyzed')
                          : <span className="text-base text-slate-400">Not analyzed</span>}
                      </span>
                    </div>

                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-400 block mb-1">Win Rate</span>
                        {Math.round(comparison.deltaWinRate * 10) / 10 !== 0 && (
                          <span
                            className={`text-xs font-bold font-mono px-1.5 py-0.5 rounded ${
                              comparison.deltaWinRate > 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                            }`}
                          >
                            {formatPercentPointsDelta(comparison.deltaWinRate)}
                          </span>
                        )}
                      </div>
                      <span className="text-2xl font-extrabold text-white font-mono">
                        {formatPercent(comparison.recentSample.winRate)}
                      </span>
                    </div>

                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-400 block mb-1">Centipawn Loss</span>
                        {hasAnalyzedCohorts && comparison.deltaAcpl !== null && comparison.deltaAcpl !== 0 && (
                          <span
                            className={`text-xs font-bold font-mono px-1.5 py-0.5 rounded ${
                              comparison.deltaAcpl < 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                            }`}
                          >
                            {comparison.deltaAcpl > 0 ? '+' : ''}
                            {comparison.deltaAcpl} cp
                          </span>
                        )}
                      </div>
                      <span className="text-2xl font-extrabold text-slate-300 font-mono">
                        {comparison.recentSample.analyzedGames > 0
                          ? <>{comparison.recentSample.avgAcpl} <span className="text-xs text-slate-500 font-normal">cp</span></>
                          : <span className="text-base text-slate-400">N/A</span>}
                      </span>
                    </div>

                    <div className="bg-slate-950/60 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-400 block mb-1">Blunders / Game</span>
                        {hasAnalyzedCohorts && comparison.deltaBlunders !== null && comparison.deltaBlunders !== 0 && (
                          <span
                            className={`text-xs font-bold font-mono px-1.5 py-0.5 rounded ${
                              comparison.deltaBlunders < 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                            }`}
                          >
                            {comparison.deltaBlunders > 0 ? '+' : ''}
                            {comparison.deltaBlunders}
                          </span>
                        )}
                      </div>
                      <span className="text-2xl font-extrabold text-rose-400 font-mono">
                        {comparison.recentSample.analyzedGames > 0 ? comparison.recentSample.blundersPerGame : <span className="text-base text-slate-400">N/A</span>}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Growth Summary Highlights (never fabricate 0% / ACPL gains without analysed cohorts) */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-3" data-testid="compare-takeaways">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Award className="h-4 w-4 text-emerald-400" />
                  <span>Key Progression Takeaways</span>
                </h3>

                {!hasAnalyzedCohorts ? (
                  <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/80 text-xs text-slate-300">
                    <strong>Analysis Required:</strong> Analyse games in both cohorts to compare accuracy,
                    centipawn loss, and blunder rates.
                  </div>
                ) : isIdenticalSingleGameCohort ? (
                  <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/80 text-xs text-slate-300">
                    <strong>Single-Game Cohort:</strong> {username} currently has{' '}
                    {comparison.totalPlayerGames} game in local storage, so both cohorts reflect the same
                    game. Import and analyse additional games for comparison.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 flex items-center gap-3">
                      <CheckCircle2
                        className={`h-5 w-5 ${
                          (comparison.deltaAccuracy ?? 0) > 0 ? 'text-emerald-400' : 'text-slate-400'
                        } shrink-0`}
                      />
                      <div>
                        <div className="font-bold text-slate-200">
                          {Math.round((comparison.deltaAccuracy ?? 0) * 10) / 10 > 0
                            ? 'Accuracy Gained'
                            : Math.round((comparison.deltaAccuracy ?? 0) * 10) / 10 < 0
                            ? 'Accuracy Change'
                            : 'Accuracy Unchanged'}
                        </div>
                        <div className="text-slate-400 text-[11px]">
                          {Math.round((comparison.deltaAccuracy ?? 0) * 10) / 10 > 0
                            ? `Up by ${formatPercentPointsDelta(comparison.deltaAccuracy)} compared to early games.`
                            : Math.round((comparison.deltaAccuracy ?? 0) * 10) / 10 < 0
                            ? `Down by ${formatPercentPointsDelta(comparison.deltaAccuracy).replace('-', '')} across cohorts.`
                            : 'No measurable difference (0 pp) between cohorts.'}
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 flex items-center gap-3">
                      <CheckCircle2
                        className={`h-5 w-5 ${
                          (comparison.deltaAcpl ?? 0) < 0 ? 'text-emerald-400' : 'text-slate-400'
                        } shrink-0`}
                      />
                      <div>
                        <div className="font-bold text-slate-200">
                          {(comparison.deltaAcpl ?? 0) < 0
                            ? 'Tighter Moves'
                            : (comparison.deltaAcpl ?? 0) > 0
                            ? 'Centipawn Loss'
                            : 'ACPL Unchanged'}
                        </div>
                        <div className="text-slate-400 text-[11px]">
                          {(comparison.deltaAcpl ?? 0) < 0
                            ? `ACPL improved by ${Math.abs(comparison.deltaAcpl!)} cp per move.`
                            : (comparison.deltaAcpl ?? 0) > 0
                            ? `ACPL drifted by +${comparison.deltaAcpl} cp per move.`
                            : 'No measurable ACPL difference (0.0 cp) between cohorts.'}
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 flex items-center gap-3">
                      <CheckCircle2
                        className={`h-5 w-5 ${
                          (comparison.deltaBlunders ?? 0) < 0 ? 'text-emerald-400' : 'text-slate-400'
                        } shrink-0`}
                      />
                      <div>
                        <div className="font-bold text-slate-200">
                          {(comparison.deltaBlunders ?? 0) < 0
                            ? 'Fewer Blunders'
                            : (comparison.deltaBlunders ?? 0) > 0
                            ? 'Blunder Rate'
                            : 'Blunders Unchanged'}
                        </div>
                        <div className="text-slate-400 text-[11px]">
                          {(comparison.deltaBlunders ?? 0) < 0
                            ? `Blunders reduced by ${Math.abs(comparison.deltaBlunders!)} per game.`
                            : (comparison.deltaBlunders ?? 0) > 0
                            ? `Blunder rate increased by +${comparison.deltaBlunders} per game.`
                            : 'No change in blunders per game between cohorts.'}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'radar' && (
            <div className="space-y-4">
              {oldestRecentRadars?.methodologyMismatch && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  <strong>Methodology Compatibility Warning:</strong> The Oldest cohort ({oldestRecentRadars.oldMeth}) and Recent cohort ({oldestRecentRadars.recMeth}) contain mixed engine depths or accuracy formulas. Compare changes cautiously.
                </div>
              )}
              {oldestRecentRadars ? (
                <RadarChart
                  title="Cohort Before vs After Skill Overlay"
                  scopeLabel="Career Profile Scope"
                  primaryName={comparison.oldestSample.label}
                  primaryColor="#8b5cf6"
                  primaryMetrics={oldestRecentRadars.oldRadar}
                  secondaryName={comparison.recentSample.label}
                  secondaryColor="#10b981"
                  secondaryMetrics={oldestRecentRadars.recRadar}
                />
              ) : (
                <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center text-xs text-slate-400">
                  Analyse at least 2 games for {username} to generate cohort radar overlays.
                </div>
              )}
            </div>
          )}

          {activeTab === 'charts' && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-md space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-emerald-400" />
                  <span>Metric Progression Bar Chart</span>
                </h2>
                <span className="text-xs text-slate-500 font-mono">
                  Sample: {comparison.oldestSample.gameCount} vs {comparison.recentSample.gameCount}
                </span>
              </div>

              <div className="h-72 sm:h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <XAxis dataKey="metric" stroke="#64748b" tick={{ fontSize: 12 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 12 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#020617', borderColor: '#1e293b', borderRadius: '0.75rem' }}
                    />
                    <Legend />
                    <Bar dataKey="Oldest" fill="#64748b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Recent" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="p-16 text-center space-y-3 bg-slate-900 border border-slate-800 rounded-2xl">
          <Scale className="h-10 w-10 text-slate-600 mx-auto" />
          <h2 className="text-base font-bold text-white">No Games Available for Comparison</h2>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Import your match archives to track your long-term growth and calculate metric differentials.
          </p>
          <div className="pt-2">
            <Link
              to="/import"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors"
            >
              <span>Import Games</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      ))}

      {/* Mode 2: Date Range & Saved Profile Snapshots */}
      {compareMode === 'period' && (
        <div className="space-y-5">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">Historical Period &amp; Snapshot Comparison</h2>
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['prev_week', 'Prev 7 Days vs Last 7 Days'],
                  ['prev_month', 'Prev 30 Days vs Last 30 Days'],
                  ['custom', 'Custom Date Ranges'],
                ] as const).map(([t, lbl]) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPeriodAType(t)}
                    className={`px-3 py-1 rounded-lg font-semibold border cursor-pointer ${
                      periodAType === t
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-950 text-slate-300 border-slate-800'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {periodAType === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-950 p-3 rounded-xl border border-slate-800">
                <div className="space-y-1">
                  <span className="font-semibold text-slate-300 block">Period A (Before)</span>
                  <div className="flex gap-2">
                    <input type="date" value={periodAFrom} onChange={(e) => setPeriodAFrom(e.target.value)} className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200" />
                    <input type="date" value={periodATo} onChange={(e) => setPeriodATo(e.target.value)} className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200" />
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="font-semibold text-emerald-300 block">Period B (After)</span>
                  <div className="flex gap-2">
                    <input type="date" value={periodBFrom} onChange={(e) => setPeriodBFrom(e.target.value)} className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200" />
                    <input type="date" value={periodBTo} onChange={(e) => setPeriodBTo(e.target.value)} className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200" />
                  </div>
                </div>
              </div>
            )}

            {snapshots.length >= 2 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-950 p-3 rounded-xl border border-slate-800">
                <div>
                  <label htmlFor="compare-snapshot-a" className="text-slate-400 block mb-1">Saved Snapshot A (Before)</label>
                  <select id="compare-snapshot-a" value={snapAId} onChange={(e) => setSnapAId(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200">
                    <option value="">Select snapshot...</option>
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>{snapshotDisplayName(s)} ({s.analysedCount} analysed)</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="compare-snapshot-b" className="text-slate-400 block mb-1">Saved Snapshot B (After)</label>
                  <select id="compare-snapshot-b" value={snapBId} onChange={(e) => setSnapBId(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200">
                    <option value="">Select snapshot...</option>
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>{snapshotDisplayName(s)} ({s.analysedCount} analysed)</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-500">
              Statistical Note: Metrics track observed performance correlations across periods; improved outcomes do not establish causation by a single training change alone.
            </p>
          </div>

          {(() => {
            const snapA = snapshots.find((s) => s.id === snapAId);
            const snapB = snapshots.find((s) => s.id === snapBId);
            if (snapA && snapB) {
              return (
                <RadarChart
                  title="Snapshot Comparison"
                  scopeLabel="Saved Profile Snapshots"
                  primaryName={snapshotDisplayName(snapA)}
                  primaryColor="#8b5cf6"
                  primaryMetrics={snapA.radarMetrics}
                  secondaryName={snapshotDisplayName(snapB)}
                  secondaryColor="#10b981"
                  secondaryMetrics={snapB.radarMetrics}
                />
              );
            }
            if (!periodComparison) return null;
            return (
              <RadarChart
                title={`${username} — ${periodComparison.fA}..${periodComparison.tA} vs ${periodComparison.fB}..${periodComparison.tB}`}
                scopeLabel="Time Period Comparison"
                primaryName={`Before (${periodComparison.aggA.analysedGames} analysed)`}
                primaryColor="#8b5cf6"
                primaryMetrics={periodComparison.radarA}
                secondaryName={`After (${periodComparison.aggB.analysedGames} analysed)`}
                secondaryColor="#10b981"
                secondaryMetrics={periodComparison.radarB}
              />
            );
          })()}
        </div>
      )}

      {/* Mode 3: Player vs Player */}
      {compareMode === 'players' && (
        <div className="space-y-5">
          {batchSession && (
            <div className="bg-surface border border-accent/35 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-bold text-ink">Comparison Scope: </span>
                <span className="text-ink-secondary">
                  {compareScope === 'batch'
                    ? `Batch Session "${batchSession.title}" (${batchSession.games.length} games)`
                    : 'Full Career Library'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCompareScope('batch')}
                  className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                    compareScope === 'batch'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-surface-subtle text-ink-secondary border-edge'
                  }`}
                >
                  Batch Scope ({batchSession.games.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCompareScope('career')}
                  className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                    compareScope === 'career'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-surface-subtle text-ink-secondary border-edge'
                  }`}
                >
                  Full Career Library
                </button>
              </div>
            </div>
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-slate-400 font-semibold block mb-1">Player A</label>
              <select
                value={playerA}
                onChange={(e) => setPlayerA(e.target.value)}
                aria-label="Select Player A"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100"
              >
                {detectedPlayers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({p.count} games)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400 font-semibold block mb-1">Player B</label>
              <select
                value={playerB}
                onChange={(e) => setPlayerB(e.target.value)}
                aria-label="Select Player B"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100"
              >
                {detectedPlayers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({p.count} games)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {playerVsPlayer && (
            <>
              {playerVsPlayer.methodologyMismatch && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  <strong>Methodology Compatibility Notice:</strong> {playerA} and {playerB} were analysed under different engine depths or accuracy formulas. Direct accuracy differences may partly reflect analysis settings.
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                {[
                  { name: playerA, agg: playerVsPlayer.aggA, id: playerVsPlayer.idA, accent: 'text-emerald-400' },
                  { name: playerB, agg: playerVsPlayer.aggB, id: playerVsPlayer.idB, accent: 'text-sky-400' },
                ].map((side) => (
                  <div key={side.name} className="p-4 rounded-2xl bg-surface border border-edge space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className={`text-base font-bold ${side.accent}`}>{side.name}</h3>
                      <Link
                        to={buildPlayerRoute(
                          side.id ? { playerId: side.id.playerId } : { username: side.name }
                        )}
                        className="text-xs font-semibold text-accent hover:underline shrink-0"
                      >
                        Open Profile →
                      </Link>
                    </div>
                    <div className="font-mono text-slate-300 space-y-1">
                      <div>Coverage: {side.agg.analysedGames} analysed / {side.agg.totalImportedGames} games</div>
                      <div>Record: {side.agg.wins}W / {side.agg.draws}D / {side.agg.losses}L ({formatPercent(side.agg.winRate, 'N/A')})</div>
                      <div>Accuracy: {formatPercent(side.agg.averageAccuracy, 'N/A')} • ACPL: {side.agg.averageAcpl ?? 'N/A'} cp</div>
                      <div>Best Move Rate: {formatPercent(side.agg.bestMoveRate, 'N/A')} • Blunders/g: {side.agg.blundersPerGame ?? 'N/A'}</div>
                      {side.id && Object.values(side.id.currentRatings).slice(0, 3).map((r) => (
                        <div key={r.format} className="text-[11px] text-slate-400">
                          {r.label}: <strong className="text-slate-200">{r.currentRating ?? 'N/A'}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
                  <h3 className="text-base font-bold text-amber-400">Head-to-Head in Library</h3>
                  <div className="font-mono text-slate-300 space-y-1">
                    <div>Total Shared Games: {playerVsPlayer.h2h.total}</div>
                    <div>{playerA} Wins: {playerVsPlayer.h2h.winsA}</div>
                    <div>Draws: {playerVsPlayer.h2h.draws}</div>
                    <div>{playerB} Wins: {playerVsPlayer.h2h.winsB}</div>
                  </div>
                </div>
              </div>

              <RadarChart
                title={`${[playerA, playerB, ...extraPlayers].filter(Boolean).join(' vs ')} — Multi-Player Skill Comparison Radar`}
                scopeLabel="Player-vs-Player Career Profile"
                primaryName={`${playerA} (${playerVsPlayer.aggA.analysedGames}g)`}
                primaryColor={RADAR_SERIES_PALETTE[0]}
                primaryMetrics={playerVsPlayer.radarA}
                secondaryName={`${playerB} (${playerVsPlayer.aggB.analysedGames}g)`}
                secondaryColor={RADAR_SERIES_PALETTE[1]}
                secondaryMetrics={playerVsPlayer.radarB}
                series={(() => {
                  const base: RadarSeriesInput[] = [
                    {
                      id: `p_${playerA}`,
                      name: `${playerA} (${playerVsPlayer.aggA.analysedGames}g)`,
                      color: RADAR_SERIES_PALETTE[0],
                      metrics: playerVsPlayer.radarA,
                    },
                    {
                      id: `p_${playerB}`,
                      name: `${playerB} (${playerVsPlayer.aggB.analysedGames}g)`,
                      color: RADAR_SERIES_PALETTE[1],
                      metrics: playerVsPlayer.radarB,
                    },
                  ];
                  extraPlayers.slice(0, 3).forEach((name, idx) => {
                    const { scopedGames, scopedSummaries } = scopedComparisonData;
                    const aggE = PlayerCareerService.computeCareerAggregate(name, scopedSummaries, scopedGames);
                    const radE = RadarMetricsService.computeCareerRadar(scopedSummaries, aggE, [name]);
                    base.push({
                      id: `p_extra_${idx}_${name}`,
                      name: `${name} (${aggE.analysedGames}g)`,
                      color: RADAR_SERIES_PALETTE[(idx + 2) % RADAR_SERIES_PALETTE.length],
                      metrics: radE,
                    });
                  });
                  return base;
                })()}
              />

              {/* Multi-player overlay additions (up to 5 total series) */}
              {detectedPlayers.length > 2 && (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-400 font-semibold">Overlay Players (max 5):</span>
                    {extraPlayers.map((ep) => (
                      <button
                        key={ep}
                        type="button"
                        onClick={() => setExtraPlayers((prev) => prev.filter((x) => x !== ep))}
                        className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-200 hover:text-rose-300 cursor-pointer"
                        title="Remove from comparison"
                      >
                        {ep} ×
                      </button>
                    ))}
                  </div>
                  {extraPlayers.length < 3 && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={pendingExtraPlayer}
                        onChange={(e) => setPendingExtraPlayer(e.target.value)}
                        aria-label="Add player to radar comparison"
                        className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-200"
                      >
                        <option value="">Add player overlay...</option>
                        {detectedPlayers
                          .filter(
                            (p) =>
                              p.name !== playerA &&
                              p.name !== playerB &&
                              !extraPlayers.includes(p.name)
                          )
                          .map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.name} ({p.count} games)
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (!pendingExtraPlayer) return;
                          setExtraPlayers((prev) =>
                            prev.length >= 3 || prev.includes(pendingExtraPlayer)
                              ? prev
                              : [...prev, pendingExtraPlayer]
                          );
                          setPendingExtraPlayer('');
                        }}
                        disabled={!pendingExtraPlayer}
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold cursor-pointer"
                      >
                        + Add Series
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
