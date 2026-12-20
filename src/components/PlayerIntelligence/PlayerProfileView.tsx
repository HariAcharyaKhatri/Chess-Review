import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatPercent } from '../../chess/accuracyCore.mjs';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Clock,
  ExternalLink,
  Filter,
  Gamepad2,
  Play,
  Printer,
  Settings2,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  User,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnalysisSession, GameAnalysisResult, GameMetadata, TimeClass } from '../../types/chess';
import {
  FormatRatingEntry,
  GameAnalysisSummary,
  PlayerIdentity,
  PlayerRatingSnapshot,
} from '../../types/playerIntelligence';
import { storageService } from '../../storage/indexedDb';
import { AccuracyService } from '../../chess/accuracy';
import { SkillAssessmentService } from '../../services/skillAssessmentService';
import { PlayerCareerService } from '../../services/playerCareerService';
import { PlayerIdentityService } from '../../services/playerIdentityService';
import { RadarMetricsService } from '../../services/radarMetricsService';
import { PuzzleGenerationService } from '../../services/puzzleGenerationService';
import { CareerAnalyticsPanel } from './CareerAnalyticsPanel';
import { PlayerGameHistory } from './PlayerGameHistory';
import { PlayerManagementSection } from './PlayerManagementSection';
import { RadarChart } from '../RadarChart/RadarChart';
import { RadarDimensionKey } from '../../types/playerIntelligence';
import { buildBatchAbilityOverview } from '../../services/abilityDetailService';
import { AbilityDimensionDetailPanel } from '../BatchIntelligence/BatchDetailViews';
import { ChevronRight } from 'lucide-react';
import {
  buildAnalysisRoute,
  buildDrillsRoute,
  buildReportRoute,
  buildReviewRoute,
} from '../../utils/routes';
import { recordPlayerViewed } from './PlayerDirectoryView';

export type DedicatedProfileTab =
  | 'overview'
  | 'games'
  | 'ratings'
  | 'abilities'
  | 'progress'
  | 'openings'
  | 'endgames'
  | 'training'
  | 'management';

function normalizeProfileTab(raw?: string | null): DedicatedProfileTab {
  switch (raw) {
    case 'games':
      return 'games';
    case 'ratings':
    case 'career':
      return 'ratings';
    case 'abilities':
      return 'abilities';
    case 'progress':
    case 'progression':
      return 'progress';
    case 'openings':
      return 'openings';
    case 'endgames':
      return 'endgames';
    case 'training':
    case 'skills':
      return 'training';
    case 'management':
      return 'management';
    case 'overview':
    default:
      return 'overview';
  }
}

interface PlayerProfileViewProps {
  requestedPlayerId?: string;
  requestedUsername?: string;
  players: PlayerIdentity[];
  games: GameMetadata[];
  summaries: GameAnalysisSummary[];
  sessions: AnalysisSession[];
  resultsMap: Map<string, GameAnalysisResult>;
  isLoading: boolean;
  onRefresh: () => Promise<void>;
}

export const PlayerProfileView: React.FC<PlayerProfileViewProps> = ({
  requestedPlayerId,
  requestedUsername,
  players,
  games,
  summaries,
  sessions,
  resultsMap,
  isLoading,
  onRefresh,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<DedicatedProfileTab>(() =>
    normalizeProfileTab(searchParams.get('tab'))
  );
  const [ratingSnapshots, setRatingSnapshots] = useState<PlayerRatingSnapshot[]>([]);
  const [snapshotNotice, setSnapshotNotice] = useState('');

  // Optional filters — ALWAYS default to Complete Career & All Time Controls
  const [showFilters, setShowFilters] = useState(false);
  const [scopeMode, setScopeMode] = useState<'career' | 'event' | 'batch'>(() =>
    searchParams.get('sessionId') ? 'batch' : 'career'
  );
  const [selectedEventFilter, setSelectedEventFilter] = useState('all');
  const [selectedSessionId, setSelectedSessionId] = useState(searchParams.get('sessionId') || '');
  const [scopeTimeClass, setScopeTimeClass] = useState<TimeClass | 'all'>('all');
  const [scopeDateFrom, setScopeDateFrom] = useState('');
  const [scopeDateTo, setScopeDateTo] = useState('');
  const [trainingMinutes, setTrainingMinutes] = useState<5 | 10 | 15 | 30 | 60>(15);
  const [selectedAbilityKey, setSelectedAbilityKey] = useState<RadarDimensionKey | null>(null);

  const prevParamSessionRef = useRef(searchParams.get('sessionId') || '');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab) setActiveTab(normalizeProfileTab(paramTab));
    const paramSession = searchParams.get('sessionId') || '';
    if (paramSession) {
      setScopeMode('batch');
      setSelectedSessionId(paramSession);
    } else if (prevParamSessionRef.current) {
      setSelectedSessionId('');
      setScopeMode((prev) => (prev === 'batch' ? 'career' : prev));
    }
    prevParamSessionRef.current = paramSession;
  }, [searchParams]);

  // Strict resolution: NEVER substitute an unrelated player if requested ID/username is invalid
  const resolvedIdentity = useMemo<PlayerIdentity | undefined>(() => {
    if (requestedPlayerId) {
      const decoded = decodeURIComponent(requestedPlayerId).trim();
      const exact = players.find((p) => p.playerId === decoded || p.playerId === requestedPlayerId);
      if (exact) return exact;
      const lower = decoded.toLowerCase();
      return players.find((p) => p.playerId.toLowerCase() === lower);
    }
    if (requestedUsername) {
      const q = decodeURIComponent(requestedUsername).trim().toLowerCase();
      return players.find(
        (p) =>
          p.username.toLowerCase() === q ||
          (p.displayName || '').toLowerCase() === q ||
          p.usernameHistory.some((h) => h.toLowerCase() === q)
      );
    }
    return undefined;
  }, [players, requestedPlayerId, requestedUsername]);

  useEffect(() => {
    if (!resolvedIdentity) {
      setRatingSnapshots([]);
      return;
    }
    recordPlayerViewed(resolvedIdentity.playerId);
    void storageService.getRatingSnapshotsByPlayer(resolvedIdentity.playerId).then(setRatingSnapshots);
  }, [resolvedIdentity?.playerId]);

  const changeBatchSession = (sessionId: string) => {
    setSelectedSessionId(sessionId);
    if ((searchParams.get('sessionId') || '') === sessionId) return;
    const next = new URLSearchParams(searchParams);
    if (sessionId) next.set('sessionId', sessionId);
    else next.delete('sessionId');
    setSearchParams(next, { replace: true });
  };

  const selectTab = (tab: DedicatedProfileTab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const activeLinkedUsernames = useMemo(() => {
    if (!resolvedIdentity) {
      return requestedUsername ? [requestedUsername] : [];
    }
    const linked = (resolvedIdentity.linkedPlayerIds || [])
      .map((id) => players.find((p) => p.playerId === id))
      .filter((p): p is PlayerIdentity => Boolean(p))
      .flatMap((p) => [p.username, ...p.usernameHistory]);
    return Array.from(
      new Set([resolvedIdentity.username, ...resolvedIdentity.usernameHistory, ...linked].filter(Boolean))
    );
  }, [resolvedIdentity, players, requestedUsername]);

  const availableEvents = useMemo(() => {
    const evts = new Set<string>();
    for (const g of games) {
      if (g.event && g.event.trim() && g.event !== '?') evts.add(g.event.trim());
    }
    return Array.from(evts).sort();
  }, [games]);

  const activeSessionFilterIds = useMemo(() => {
    if (scopeMode !== 'batch' || !selectedSessionId) return undefined;
    return sessions.find((s) => s.id === selectedSessionId)?.gameIds;
  }, [scopeMode, selectedSessionId, sessions]);

  const activeScopeSummaries = useMemo(() => {
    const rawById = new Map(games.map((g) => [g.id, g]));
    const batchSet = activeSessionFilterIds ? new Set(activeSessionFilterIds) : null;
    const evtLower =
      scopeMode === 'event' && selectedEventFilter !== 'all'
        ? selectedEventFilter.trim().toLowerCase()
        : null;
    return summaries.filter((s) => {
      if (batchSet && !batchSet.has(s.gameId)) return false;
      if (evtLower) {
        const evt = rawById.get(s.gameId)?.event?.trim().toLowerCase();
        if (!evt || evt !== evtLower) return false;
      }
      if (scopeTimeClass !== 'all' && s.timeClass !== scopeTimeClass) return false;
      if (scopeDateFrom && s.date.replace(/\./g, '-') < scopeDateFrom) return false;
      if (scopeDateTo && s.date.replace(/\./g, '-') > scopeDateTo) return false;
      return true;
    });
  }, [summaries, games, scopeMode, selectedEventFilter, activeSessionFilterIds, scopeTimeClass, scopeDateFrom, scopeDateTo]);

  const activeScopeRawGames = useMemo(() => {
    const batchSet = activeSessionFilterIds ? new Set(activeSessionFilterIds) : null;
    const evtLower =
      scopeMode === 'event' && selectedEventFilter !== 'all'
        ? selectedEventFilter.trim().toLowerCase()
        : null;
    return games.filter((g) => {
      if (batchSet && !batchSet.has(g.id)) return false;
      if (evtLower && (g.event || '').trim().toLowerCase() !== evtLower) return false;
      if (scopeTimeClass !== 'all' && g.timeClass !== scopeTimeClass) return false;
      if (scopeDateFrom && g.date.replace(/\./g, '-') < scopeDateFrom) return false;
      if (scopeDateTo && g.date.replace(/\./g, '-') > scopeDateTo) return false;
      return true;
    });
  }, [games, scopeMode, selectedEventFilter, activeSessionFilterIds, scopeTimeClass, scopeDateFrom, scopeDateTo]);

  const lifetimeGamesFromPlatform = useMemo(() => {
    if (!resolvedIdentity?.platformLifetimeStats) return null;
    const vals = Object.values(resolvedIdentity.platformLifetimeStats);
    if (vals.length === 0) return null;
    const sum = vals.reduce((acc, v) => acc + v.games, 0);
    return sum > 0 ? sum : null;
  }, [resolvedIdentity]);

  const careerAggregate = useMemo(() => {
    if (!resolvedIdentity) return null;
    return PlayerCareerService.computeCareerAggregate(
      resolvedIdentity.username,
      activeScopeSummaries,
      activeScopeRawGames,
      {
        usernames: activeLinkedUsernames,
        playerId: resolvedIdentity.playerId,
        platformLifetimeGames:
          scopeMode === 'career' && scopeTimeClass === 'all' && !scopeDateFrom && !scopeDateTo
            ? lifetimeGamesFromPlatform
            : null,
        timeClass: scopeTimeClass,
        dateFrom: scopeDateFrom || undefined,
        dateTo: scopeDateTo || undefined,
        event: scopeMode === 'event' ? selectedEventFilter : undefined,
        gameIds: activeSessionFilterIds,
      }
    );
  }, [
    resolvedIdentity,
    activeScopeSummaries,
    activeScopeRawGames,
    activeLinkedUsernames,
    lifetimeGamesFromPlatform,
    scopeMode,
    scopeTimeClass,
    scopeDateFrom,
    scopeDateTo,
    selectedEventFilter,
    activeSessionFilterIds,
  ]);

  const careerRadar = useMemo(() => {
    if (!resolvedIdentity || !careerAggregate) return [];
    return RadarMetricsService.computeCareerRadar(
      activeScopeSummaries,
      careerAggregate,
      activeLinkedUsernames,
      resolvedIdentity.playerId,
      scopeMode === 'batch' ? 'batch_profile' : 'career_profile'
    );
  }, [resolvedIdentity, careerAggregate, activeScopeSummaries, activeLinkedUsernames, scopeMode]);

  const unanalysedRawGameIds = useMemo(() => {
    if (!resolvedIdentity) return [];
    const nameSet = new Set(activeLinkedUsernames.map((n) => n.trim().toLowerCase()));
    const analysedIds = new Set<string>(resultsMap.keys());
    summaries.forEach((s) => analysedIds.add(s.gameId));
    return activeScopeRawGames
      .filter((g) => {
        if (analysedIds.has(g.id)) return false;
        return nameSet.has(g.white.toLowerCase()) || nameSet.has(g.black.toLowerCase());
      })
      .map((g) => g.id);
  }, [resolvedIdentity, activeLinkedUsernames, activeScopeRawGames, resultsMap, summaries]);

  const playerPuzzles = useMemo(() => {
    if (!resolvedIdentity) return [];
    const nameSet = new Set(activeLinkedUsernames.map((n) => n.trim().toLowerCase()));
    const playerGames = activeScopeRawGames.filter(
      (g) => nameSet.has(g.white.toLowerCase()) || nameSet.has(g.black.toLowerCase())
    );
    return PuzzleGenerationService.generateFromGames(
      playerGames,
      Array.from(resultsMap.values()),
      resolvedIdentity.username
    );
  }, [resolvedIdentity, activeLinkedUsernames, activeScopeRawGames, resultsMap]);

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center text-sm text-ink-secondary">
        Loading player profile...
      </div>
    );
  }

  // Explicit Not-Found State (never silently loads another player!)
  if (!resolvedIdentity || !careerAggregate) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 text-center space-y-4" data-testid="player-not-found">
        <div className="h-14 w-14 rounded-2xl bg-surface border border-edge text-ink-muted flex items-center justify-center mx-auto">
          <User className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-extrabold text-ink">Player Profile Not Found</h1>
        <p className="text-sm text-ink-secondary">
          No saved player profile matches{' '}
          <span className="font-mono text-ink">
            {requestedPlayerId || requestedUsername || 'the requested identifier'}
          </span>
          . Import games or add the username from the Players directory.
        </p>
        <div className="pt-2 flex justify-center gap-3">
          <Link
            to="/player"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-bold"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Players</span>
          </Link>
          <Link
            to="/import"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-surface border border-edge text-ink text-sm font-semibold hover:bg-surface-hover"
          >
            <span>Import Games</span>
          </Link>
        </div>
      </div>
    );
  }

  const completedGames = careerAggregate.wins + careerAggregate.losses + careerAggregate.draws;
  const ongoingGames = careerAggregate.ongoingGames ?? Math.max(0, careerAggregate.totalImportedGames - completedGames);
  const winPercent = completedGames > 0 ? (careerAggregate.wins / completedGames) * 100 : 0;
  const lossPercent = completedGames > 0 ? (careerAggregate.losses / completedGames) * 100 : 0;
  const drawPercent = completedGames > 0 ? (careerAggregate.draws / completedGames) * 100 : 0;

  const estPerf = AccuracyService.estimatePerformanceRatingDetails({
    accuracy: careerAggregate.averageAccuracy,
    acpl: careerAggregate.averageAcpl,
    evaluatedMoveCount: careerAggregate.totalEvaluatedDecisions,
  });

  const validRadarAxes = careerRadar.filter((d) => d.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const strongestSkills = validRadarAxes.slice(0, 3);
  const weakestSkills = validRadarAxes.length > 3 ? validRadarAxes.slice(-3).reverse() : [];

  const scopeLabelText =
    scopeMode === 'batch' && selectedSessionId
      ? `Batch Scope (${sessions.find((s) => s.id === selectedSessionId)?.title || 'Session'})`
      : scopeMode === 'event' && selectedEventFilter !== 'all'
      ? `Event Scope (${selectedEventFilter})`
      : 'Complete Career Profile';

  const ratingsList: FormatRatingEntry[] = Object.values(resolvedIdentity.currentRatings || {});
  const recentRawGames = [...activeScopeRawGames]
    .filter((g) => {
      const nameSet = new Set(activeLinkedUsernames.map((n) => n.toLowerCase()));
      return nameSet.has(g.white.toLowerCase()) || nameSet.has(g.black.toLowerCase());
    })
    .slice(0, 5);

  const handleSaveSnapshot = async () => {
    const snap = await PlayerIdentityService.createProfileSnapshot(
      resolvedIdentity.playerId,
      `Checkpoint ${new Date().toLocaleDateString()}`,
      'manual',
      activeLinkedUsernames
    );
    if (snap) {
      setSnapshotNotice(`Saved immutable profile snapshot "${snap.label}" (${snap.analysedCount} analysed games).`);
    }
  };

  const handleFreeRawPgns = async () => {
    const nameSet = new Set(activeLinkedUsernames.map((n) => n.toLowerCase()));
    const matchingIds = games
      .filter((g) => nameSet.has(g.white.toLowerCase()) || nameSet.has(g.black.toLowerCase()))
      .map((g) => g.id);
    let freed = 0;
    for (const gid of matchingIds) {
      if (await storageService.deleteRawGamePreserveSummary(gid)) freed++;
    }
    setSnapshotNotice(
      `Freed raw PGN storage for ${freed} analysed game(s) while preserving permanent career summary records.`
    );
    await onRefresh();
  };

  const handleExportProfileJson = async () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      identity: resolvedIdentity,
      careerAggregate,
      radarMetrics: careerRadar,
      ratingSnapshots,
      summaries: activeScopeSummaries.filter((s) => {
        const nameSet = new Set(activeLinkedUsernames.map((u) => u.toLowerCase()));
        return nameSet.has(s.white.toLowerCase()) || nameSet.has(s.black.toLowerCase());
      }),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${resolvedIdentity.username.replace(/[^a-z0-9_-]/gi, '_')}_intelligence_profile.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCareerCsv = () => {
    const csv = PlayerIdentityService.exportCareerCsv(resolvedIdentity.username, activeScopeSummaries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${resolvedIdentity.username.replace(/[^a-z0-9_-]/gi, '_')}_career_summaries.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Endgame dedicated metrics across summaries
  const endgameStats = (() => {
    let whiteEndSum = 0, whiteEndN = 0, blackEndSum = 0, blackEndN = 0;
    let convSum = 0, convN = 0, defSum = 0, defN = 0;
    const nameSet = new Set(activeLinkedUsernames.map((u) => u.toLowerCase()));
    for (const s of activeScopeSummaries) {
      const side: 'w' | 'b' | null =
        s.whitePlayerId === resolvedIdentity.playerId || nameSet.has(s.white.toLowerCase())
          ? 'w'
          : s.blackPlayerId === resolvedIdentity.playerId || nameSet.has(s.black.toLowerCase())
          ? 'b'
          : null;
      if (!side) continue;
      const p = side === 'w' ? s.whitePerformance : s.blackPerformance;
      if (side === 'w') {
        whiteEndSum += p.endgameAccuracySum;
        whiteEndN += p.endgameEvaluatedCount;
      } else {
        blackEndSum += p.endgameAccuracySum;
        blackEndN += p.endgameEvaluatedCount;
      }
      convSum += p.winningPositionAccuracySum;
      convN += p.winningPositionMovesCount;
      defSum += p.defensivePositionAccuracySum;
      defN += p.defensivePositionMovesCount;
    }
    const totalN = whiteEndN + blackEndN;
    return {
      totalMoves: totalN,
      overallAcc: totalN > 0 ? Math.round(((whiteEndSum + blackEndSum) / totalN) * 10) / 10 : null,
      whiteAcc: whiteEndN > 0 ? Math.round((whiteEndSum / whiteEndN) * 10) / 10 : null,
      blackAcc: blackEndN > 0 ? Math.round((blackEndSum / blackEndN) * 10) / 10 : null,
      conversionAcc: convN > 0 ? Math.round((convSum / convN) * 10) / 10 : null,
      conversionMoves: convN,
      defenseAcc: defN > 0 ? Math.round((defSum / defN) * 10) / 10 : null,
      defenseMoves: defN,
    };
  })();

  const PROFILE_TABS: Array<{ id: DedicatedProfileTab; label: string; icon: any }> = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'games', label: 'Games', icon: Gamepad2 },
    { id: 'ratings', label: 'Ratings', icon: Trophy },
    { id: 'abilities', label: 'Abilities', icon: Sparkles },
    { id: 'progress', label: 'Progress', icon: TrendingUp },
    { id: 'openings', label: 'Openings', icon: BookOpen },
    { id: 'endgames', label: 'Endgames', icon: ShieldCheck },
    { id: 'training', label: 'Training', icon: Target },
    { id: 'management', label: 'Manage', icon: Settings2 },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5" data-testid="player-profile-page">
      {/* Top Navigation & Identity Header */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/player"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface border border-edge hover:bg-surface-hover text-sm font-semibold text-ink transition-colors"
          >
            <ArrowLeft className="h-4 w-4 text-accent" />
            <span>Back to Players</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {unanalysedRawGameIds.length > 0 && (
              <Link
                to={buildAnalysisRoute({ gameIds: unanalysedRawGameIds, source: 'selected' })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-bold transition-colors"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Analyse All Unanalysed ({unanalysedRawGameIds.length})</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                showFilters || scopeMode !== 'career' || scopeTimeClass !== 'all' || scopeDateFrom || scopeDateTo
                  ? 'bg-surface-selected border-accent text-ink'
                  : 'bg-surface border-edge text-ink-secondary hover:text-ink'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Scope Filter</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs font-semibold text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Print</span>
            </button>
          </div>
        </div>

        <div className="bg-surface border border-edge rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {resolvedIdentity.avatarUrl ? (
              <img
                src={resolvedIdentity.avatarUrl}
                alt={resolvedIdentity.username}
                className="h-14 w-14 rounded-2xl object-cover border border-edge shrink-0"
              />
            ) : (
              <div className="h-14 w-14 rounded-2xl bg-surface-raised border border-edge text-accent flex items-center justify-center text-lg font-extrabold shrink-0">
                {resolvedIdentity.username.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                {resolvedIdentity.title && (
                  <span className="px-2 py-0.5 rounded-md text-xs font-extrabold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    {resolvedIdentity.title}
                  </span>
                )}
                <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight truncate">
                  {careerAggregate.playerName}
                </h1>
                <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-surface-raised text-ink-secondary border border-edge uppercase">
                  {resolvedIdentity.platform}
                </span>
                {resolvedIdentity.federation && (
                  <span className="px-2 py-0.5 rounded-md text-xs font-mono bg-surface-subtle text-ink-muted border border-edge">
                    {resolvedIdentity.federation}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-ink-secondary">
                <span>
                  <strong className="font-mono text-ink">{careerAggregate.analysedGames}</strong> Analysed /{' '}
                  <strong className="font-mono text-ink">{careerAggregate.totalImportedGames}</strong> Imported
                </span>
                <span>•</span>
                <span>{scopeLabelText}</span>
                {resolvedIdentity.profileUrl && (
                  <a
                    href={resolvedIdentity.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
                  >
                    <span>Platform Profile</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {careerAggregate.platformLifetimeGames && careerAggregate.platformLifetimeGames > 0 && (
            <div className="text-right text-xs text-ink-secondary bg-surface-subtle px-3.5 py-2.5 rounded-xl border border-edge">
              <span className="block text-[11px] text-ink-muted">Source Account Lifetime</span>
              <strong className="font-mono text-sm text-ink">
                {careerAggregate.platformLifetimeGames.toLocaleString()} total games
              </strong>
              <span className="block text-[11px] text-accent">
                {Math.min(100, Math.round((careerAggregate.analysedGames / careerAggregate.platformLifetimeGames) * 1000) / 10)}%
                analysed locally
              </span>
            </div>
          )}
        </div>

        {/* Collapsible Optional Scope Filter */}
        {showFilters && (
          <div className="bg-surface border border-edge rounded-2xl p-4 flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-bold text-ink-secondary uppercase tracking-wider">Scope:</span>
            <select
              value={scopeMode}
              onChange={(e) => {
                const mode = e.target.value as typeof scopeMode;
                setScopeMode(mode);
                if (mode !== 'batch') changeBatchSession('');
              }}
              aria-label="Profile scope mode"
              className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink"
            >
              <option value="career">Complete Career</option>
              {availableEvents.length > 0 && <option value="event">Tournament / Event</option>}
              {sessions.length > 0 && <option value="batch">Batch Analysis Session</option>}
            </select>

            {scopeMode === 'event' && (
              <select
                value={selectedEventFilter}
                onChange={(e) => setSelectedEventFilter(e.target.value)}
                aria-label="Filter by tournament event"
                className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink max-w-[220px]"
              >
                <option value="all">All Events</option>
                {availableEvents.map((ev) => (
                  <option key={ev} value={ev}>
                    {ev}
                  </option>
                ))}
              </select>
            )}

            {scopeMode === 'batch' && (
              <select
                value={selectedSessionId}
                onChange={(e) => changeBatchSession(e.target.value)}
                aria-label="Filter by batch analysis session"
                className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink max-w-[240px]"
              >
                <option value="">All Analysed Batches</option>
                {sessions.map((sess) => (
                  <option key={sess.id} value={sess.id}>
                    {sess.title} ({sess.completedGameIds.length}/{sess.games.length})
                  </option>
                ))}
              </select>
            )}

            <select
              value={scopeTimeClass}
              onChange={(e) => setScopeTimeClass(e.target.value as TimeClass | 'all')}
              aria-label="Filter by time control"
              className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink"
            >
              <option value="all">All Time Controls</option>
              <option value="bullet">Bullet</option>
              <option value="blitz">Blitz</option>
              <option value="rapid">Rapid</option>
              <option value="classical">Classical</option>
            </select>

            <input
              type="date"
              value={scopeDateFrom}
              onChange={(e) => setScopeDateFrom(e.target.value)}
              aria-label="Scope date from"
              className="px-2.5 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink"
            />
            <input
              type="date"
              value={scopeDateTo}
              onChange={(e) => setScopeDateTo(e.target.value)}
              aria-label="Scope date to"
              className="px-2.5 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink"
            />

            {(scopeMode !== 'career' || scopeTimeClass !== 'all' || scopeDateFrom || scopeDateTo) && (
              <button
                type="button"
                onClick={() => {
                  setScopeMode('career');
                  setSelectedEventFilter('all');
                  changeBatchSession('');
                  setScopeTimeClass('all');
                  setScopeDateFrom('');
                  setScopeDateTo('');
                }}
                className="px-3 py-1.5 rounded-lg bg-surface-raised border border-edge text-ink font-semibold cursor-pointer"
              >
                Reset to Complete Career
              </button>
            )}
          </div>
        )}

        {/* Profile Sub-Navigation */}
        <nav
          aria-label="Player profile sections"
          className="flex flex-wrap items-center gap-1 bg-surface border border-edge p-1.5 rounded-2xl"
        >
          {PROFILE_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTab(t.id)}
                className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-accent text-accent-fg'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface-hover'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* OVERVIEW TAB */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Format Ratings Strip (only actual ratings) */}
          {ratingsList.length > 0 && (
            <div className="bg-surface border border-edge rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-ink">Format Ratings</h2>
                <button
                  type="button"
                  onClick={() => selectTab('ratings')}
                  className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                >
                  Full Rating History →
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                {ratingsList.slice(0, 6).map((r) => (
                  <div
                    key={`${r.platform}:${r.format}`}
                    className="p-3 rounded-xl bg-surface-subtle border border-edge"
                  >
                    <span className="text-xs font-bold uppercase text-ink-secondary block truncate">
                      {r.label.replace(/^Chess\.com\s+/i, '').replace(/^Lichess\s+/i, '').replace(/^FIDE\s+/i, '')}
                    </span>
                    <strong className="text-xl font-extrabold font-mono text-ink block mt-0.5">
                      {r.currentRating ?? 'N/A'}
                    </strong>
                    <span className="text-[11px] font-mono text-ink-muted block">
                      {r.platform === 'chesscom' ? 'Chess.com' : r.platform === 'lichess' ? 'Lichess' : 'FIDE'}
                      {r.peakRating ? ` • Peak ${r.peakRating}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Core Career KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3.5">
            {[
              {
                label: 'Win Rate',
                isNumeric: careerAggregate.winRate !== null,
                value: careerAggregate.winRate !== null ? formatPercent(careerAggregate.winRate) : 'Unavailable',
                valueTone: 'text-ink',
                sub:
                  completedGames > 0
                    ? `${careerAggregate.wins}W • ${careerAggregate.losses}L • ${careerAggregate.draws}D`
                    : ongoingGames > 0
                    ? `${ongoingGames} ongoing`
                    : 'No completed games',
                subMono: false,
              },
              {
                label: 'Accuracy',
                isNumeric: careerAggregate.analysedGames > 0 && careerAggregate.averageAccuracy !== null,
                value:
                  careerAggregate.analysedGames > 0 && careerAggregate.averageAccuracy !== null
                    ? formatPercent(careerAggregate.averageAccuracy)
                    : 'Not analysed',
                valueTone: 'text-accent',
                sub:
                  careerAggregate.analysedGames > 0
                    ? `W: ${formatPercent(careerAggregate.whiteRecord.avgAccuracy, 'N/A')} • B: ${formatPercent(
                        careerAggregate.blackRecord.avgAccuracy,
                        'N/A'
                      )}`
                    : 'Pending analysis',
                subMono: true,
              },
              {
                label: 'Avg ACPL',
                isNumeric: careerAggregate.analysedGames > 0 && careerAggregate.averageAcpl !== null,
                value:
                  careerAggregate.analysedGames > 0 && careerAggregate.averageAcpl !== null
                    ? `${careerAggregate.averageAcpl}`
                    : 'Unavailable',
                valueTone: 'text-ink',
                sub: `${careerAggregate.totalEvaluatedDecisions} moves (${careerAggregate.analysedGames} games)`,
                subMono: false,
              },
              {
                label: 'Blunders / Game',
                isNumeric: careerAggregate.analysedGames > 0 && careerAggregate.blundersPerGame !== null,
                value:
                  careerAggregate.analysedGames > 0 && careerAggregate.blundersPerGame !== null
                    ? careerAggregate.blundersPerGame
                    : 'Unavailable',
                valueTone: 'text-rose-400',
                sub:
                  careerAggregate.analysedGames > 0 &&
                  careerAggregate.mistakesPerGame !== undefined &&
                  careerAggregate.mistakesPerGame !== null
                    ? `Mistakes: ${careerAggregate.mistakesPerGame} / game`
                    : 'Analysis unavailable',
                subMono: false,
              },
              {
                label: 'Brilliant Moves',
                isNumeric: careerAggregate.analysedGames > 0,
                value:
                  careerAggregate.analysedGames > 0
                    ? careerAggregate.classifications.brilliant
                    : 'Unavailable',
                valueTone: 'text-cyan-400',
                sub:
                  careerAggregate.brilliantPer100Decisions !== null &&
                  careerAggregate.brilliantPer100Decisions !== undefined
                    ? `${careerAggregate.brilliantPer100Decisions} per 100 moves`
                    : 'Requires analysis',
                subMono: false,
              },
              {
                label: 'Est. Perf (Experimental)',
                isNumeric: Boolean(estPerf.sufficientData && estPerf.rating),
                value: estPerf.sufficientData && estPerf.rating ? `~${estPerf.rating}` : 'Unavailable',
                valueTone: 'text-ink',
                sub: estPerf.sufficientData ? `${estPerf.confidence} confidence` : 'Insufficient sample',
                subMono: false,
              },
            ].map((card) => (
              <div key={card.label} className="bg-surface border border-edge rounded-2xl p-4 min-w-0">
                <span className="text-xs text-ink-secondary block mb-1 truncate" title={card.label}>
                  {card.label}
                </span>
                <div
                  className={
                    card.isNumeric
                      ? `text-xl 2xl:text-2xl font-extrabold font-mono leading-tight ${card.valueTone}`
                      : 'text-sm sm:text-base font-bold font-sans text-ink-secondary leading-snug break-words'
                  }
                >
                  {card.value}
                </div>
                <div className={`text-xs text-ink-muted mt-1 ${card.subMono ? 'font-mono' : ''}`}>
                  {card.sub}
                </div>
              </div>
            ))}
          </div>

          {/* Outcome Ratio Strip */}
          <div className="bg-surface border border-edge rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Match Outcome Distribution</h2>
              <span className="text-xs font-mono text-ink-secondary">
                {completedGames} completed ({careerAggregate.wins}W + {careerAggregate.draws}D + {careerAggregate.losses}L)
                {ongoingGames > 0 ? ` • ${ongoingGames} ongoing` : ''}
              </span>
            </div>
            <div className="w-full h-3.5 rounded-full overflow-hidden flex bg-surface-subtle">
              <div style={{ width: `${winPercent}%` }} className="bg-emerald-500" />
              <div style={{ width: `${drawPercent}%` }} className="bg-stone-500" />
              <div style={{ width: `${lossPercent}%` }} className="bg-rose-500" />
            </div>
          </div>

          {/* Prominent Ability Radar */}
          <RadarChart
            title={`${careerAggregate.playerName} — Ability Profile`}
            scopeLabel={scopeLabelText}
            methodologyLabel={Object.keys(careerAggregate.methodologyBreakdown)[0] || 'Stockfish 19 NNUE'}
            primaryName={careerAggregate.playerName}
            primaryMetrics={careerRadar}
          />

          {/* Key Observed Strengths & Weaknesses */}
          {validRadarAxes.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-surface border border-edge rounded-2xl p-5 space-y-3">
                <h2 className="text-base font-bold text-ink">Strongest Observed Skills</h2>
                <div className="space-y-2">
                  {strongestSkills.map((s) => (
                    <div
                      key={s.key}
                      className="flex items-center justify-between p-3 rounded-xl bg-surface-subtle border border-edge text-sm"
                    >
                      <span className="font-semibold text-ink">{s.label}</span>
                      <strong className="font-mono text-accent">{formatPercent(s.score)}</strong>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-surface border border-edge rounded-2xl p-5 space-y-3">
                <h2 className="text-base font-bold text-ink">Areas for Improvement</h2>
                {weakestSkills.length === 0 ? (
                  <p className="text-sm text-ink-secondary">
                    Analyse more varied positions to contrast strongest and weakest dimensions.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {weakestSkills.map((s) => (
                      <div
                        key={s.key}
                        className="flex items-center justify-between p-3 rounded-xl bg-surface-subtle border border-edge text-sm"
                      >
                        <span className="font-semibold text-ink">{s.label}</span>
                        <strong className="font-mono text-amber-400">{formatPercent(s.score)}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Recent Analysed / Imported Games Preview */}
          <div className="bg-surface border border-edge rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink">Recent Games</h2>
              <button
                type="button"
                onClick={() => selectTab('games')}
                className="text-xs font-bold text-accent hover:underline cursor-pointer"
              >
                View All Games →
              </button>
            </div>
            {recentRawGames.length === 0 ? (
              <p className="text-sm text-ink-secondary">
                No raw PGN games stored locally ({careerAggregate.analysedGames} summary record(s) retained).
              </p>
            ) : (
              <div className="divide-y divide-edge">
                {recentRawGames.map((g) => {
                  const res = resultsMap.get(g.id);
                  const isWhite = activeLinkedUsernames.some((u) => u.toLowerCase() === g.white.toLowerCase());
                  const myAcc = res ? (isWhite ? res.whiteAccuracy : res.blackAccuracy) : null;
                  return (
                    <div key={g.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <span className="font-semibold text-ink">
                          {g.white} vs {g.black}
                        </span>
                        <span className="text-xs text-ink-secondary block">
                          {g.date} • {g.timeClass} • {g.openingName || g.eco || 'Opening'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {myAcc !== null && (
                          <span className="font-mono text-xs font-bold text-accent">{myAcc}%</span>
                        )}
                        <Link
                          to={buildReviewRoute(g.id)}
                          className="px-3 py-1.5 rounded-lg bg-surface-raised border border-edge text-xs font-semibold text-ink hover:bg-surface-hover"
                        >
                          Review
                        </Link>
                        {res && (
                          <Link
                            to={buildReportRoute(g.id)}
                            className="px-3 py-1.5 rounded-lg bg-surface-raised border border-edge text-xs font-semibold text-ink hover:bg-surface-hover"
                          >
                            Report
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* GAMES TAB */}
      {activeTab === 'games' && (
        <PlayerGameHistory
          playerName={resolvedIdentity.username}
          playerId={resolvedIdentity.playerId}
          linkedUsernames={activeLinkedUsernames}
          games={activeScopeRawGames}
          summaries={activeScopeSummaries}
          resultsMap={resultsMap}
        />
      )}

      {/* RATINGS & CAREER DEEP DIVE TAB */}
      {activeTab === 'ratings' && (
        <CareerAnalyticsPanel
          identity={resolvedIdentity}
          aggregate={careerAggregate}
          radarMetrics={careerRadar}
          ratingSnapshots={ratingSnapshots}
          onSaveSnapshot={handleSaveSnapshot}
          onFreeRawPgnsKeepSummary={handleFreeRawPgns}
          snapshotNotice={snapshotNotice}
        />
      )}

      {/* ABILITIES TAB */}
      {activeTab === 'abilities' && (() => {
        const abilityOverview = buildBatchAbilityOverview({
          games: activeScopeRawGames,
          resultsMap,
          summariesMap: new Map(activeScopeSummaries.map((s) => [s.gameId, s])),
          scope: {
            playerId: resolvedIdentity.playerId,
            username: resolvedIdentity.username,
            platform: resolvedIdentity.platform === 'fide' ? 'local' : resolvedIdentity.platform,
            aliases: activeLinkedUsernames,
            linkedPlayerIds: resolvedIdentity.linkedPlayerIds,
            strictPlatform: false,
          },
        });
        const activeDetail = selectedAbilityKey ? abilityOverview.detailsByKey[selectedAbilityKey] : null;
        if (activeDetail) {
          return (
            <AbilityDimensionDetailPanel
              detail={activeDetail}
              backTo={`/player/${encodeURIComponent(resolvedIdentity.playerId)}?tab=abilities`}
              backLabel={`Back to ${resolvedIdentity.username} Abilities`}
              onBack={() => setSelectedAbilityKey(null)}
            />
          );
        }
        const profile = SkillAssessmentService.assessPlayer(
          activeScopeRawGames,
          Array.from(resultsMap.values()),
          {
            playerName: resolvedIdentity.username,
            playerNames: activeLinkedUsernames,
            playerId: resolvedIdentity.playerId,
            timeClass: scopeTimeClass,
            summaries: activeScopeSummaries,
          }
        );
        return (
          <div className="space-y-6">
            <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
              <div className="px-4 py-3 border-b border-edge bg-surface-subtle">
                <h3 className="text-sm font-bold text-ink">12-Dimension Ability Breakdown</h3>
                <p className="text-xs text-ink-muted">
                  Tap any ability to inspect White/Black splits, chronological trend, and concrete pre-move examples.
                </p>
              </div>
              {abilityOverview.radarDimensions.map((dim) => {
                const detail = abilityOverview.detailsByKey[dim.key];
                return (
                  <button
                    key={dim.key}
                    type="button"
                    onClick={() => setSelectedAbilityKey(dim.key)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 min-h-[56px] text-left hover:bg-surface-hover transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-semibold text-ink flex items-center gap-2">
                        <span>{dim.label}</span>
                        <span className="text-[11px] font-normal text-ink-muted tabular-nums">
                          ({dim.sampleSize} samples)
                        </span>
                      </div>
                      <div className="text-xs text-ink-secondary line-clamp-1">
                        {detail.shortObservation}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-bold text-ink tabular-nums">
                        {dim.score !== null ? dim.score.toFixed(1) : '—'}
                      </span>
                      <ChevronRight className="w-4 h-4 text-ink-muted" />
                    </div>
                  </button>
                );
              })}
            </div>
            <RadarChart
              title={`${careerAggregate.playerName} — 12-Axis Ability Profile`}
              scopeLabel={scopeLabelText}
              methodologyLabel={Object.keys(careerAggregate.methodologyBreakdown)[0] || 'Stockfish 19 NNUE'}
              primaryName={careerAggregate.playerName}
              primaryMetrics={careerRadar}
            />
            <div className="bg-surface border border-edge rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-ink">Evidence-Based Skill Breakdown</h2>
                <p className="text-xs text-ink-secondary">
                  {profile.gamesAnalysed} analysed game(s) • {profile.evaluatedMoves} evaluated non-forced moves
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {profile.skills.map((s) => (
                  <div key={s.key} className="p-3.5 rounded-xl bg-surface-subtle border border-edge space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-ink">{s.label}</span>
                      <span className="font-mono text-sm font-extrabold text-accent">
                        {s.score !== null ? formatPercent(s.score) : 'Unavailable'}
                      </span>
                    </div>
                    <p className="text-xs text-ink-secondary">{s.evidence}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* PROGRESS TAB */}
      {activeTab === 'progress' && (
        <div className="space-y-6">
          <div className="bg-surface border border-edge rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink">Before vs After Growth &amp; Checkpoints</h2>
              <p className="text-xs text-ink-secondary">
                Compare oldest vs recent cohorts, custom date windows, or saved immutable checkpoints.
              </p>
            </div>
            <Link
              to="/compare"
              className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-bold inline-flex items-center gap-1.5"
            >
              <span>Open Compare Workspace</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {careerAggregate.ratingPoints.length > 1 ? (
            <div className="bg-surface border border-edge rounded-2xl p-5">
              <h3 className="text-base font-bold text-ink mb-3">Observed Rating Timeline</h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={careerAggregate.ratingPoints}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis dataKey="date" stroke="var(--chart-label)" tick={{ fontSize: 11 }} />
                    <YAxis domain={['auto', 'auto']} stroke="var(--chart-label)" tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                      }}
                    />
                    <Line type="monotone" dataKey="rating" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="bg-surface border border-edge rounded-2xl p-8 text-center text-sm text-ink-secondary">
              Multiple timestamped games are required to plot a rating progression curve.
            </div>
          )}

          <div className="bg-surface border border-edge rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-bold text-ink flex items-center gap-2">
              <Clock className="h-4 w-4 text-accent" />
              <span>Performance by Time Control</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {careerAggregate.timeControls.map((tc) => (
                <div key={tc.timeClass} className="p-4 rounded-xl bg-surface-subtle border border-edge space-y-1.5 capitalize">
                  <div className="flex items-center justify-between">
                    <strong className="text-sm text-ink">{tc.timeClass}</strong>
                    <span className="font-mono text-xs text-ink-muted">{tc.games} games</span>
                  </div>
                  <div className="text-lg font-extrabold font-mono text-accent">{formatPercent(tc.winRate)} win</div>
                  <div className="text-xs font-mono text-ink-secondary">
                    {tc.wins}W / {tc.draws}D / {tc.losses}L •{' '}
                    {tc.averageAccuracy !== null ? `${formatPercent(tc.averageAccuracy)} acc` : 'Unanalysed'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* OPENINGS TAB */}
      {activeTab === 'openings' && (
        <div className="bg-surface border border-edge rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
            <div>
              <h2 className="text-base font-bold text-ink">Opening Repertoire Performance</h2>
              <p className="text-xs text-ink-secondary">
                Aggregated across full PGNs and retained summary-only games.
              </p>
            </div>
            <Link to="/openings" className="text-xs font-bold text-accent hover:underline">
              Explore in Opening Academy →
            </Link>
          </div>
          {(careerAggregate.allOpenings || []).length === 0 ? (
            <p className="text-sm text-ink-secondary">No opening records found in this scope.</p>
          ) : (
            <div className="space-y-2">
              {(careerAggregate.allOpenings || []).slice(0, 20).map((op) => (
                <div
                  key={`${op.eco}:${op.name}`}
                  className="p-3.5 rounded-xl bg-surface-subtle border border-edge flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="px-2 py-0.5 rounded bg-surface-selected text-accent font-mono text-xs font-bold border border-accent/30">
                      {op.eco}
                    </span>
                    <div className="min-w-0">
                      <span className="font-bold text-ink block truncate">{op.name}</span>
                      <span className="text-xs text-ink-muted font-mono">
                        {op.games} game(s) • {op.analysedGames} analysed
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-xs">
                    <span className="text-ink-secondary">
                      {op.wins}W / {op.draws}D / {op.losses}L
                    </span>
                    <strong className={op.winRate >= 50 ? 'text-accent' : 'text-rose-400'}>{formatPercent(op.winRate)}</strong>
                    {op.averageAccuracy !== null && <span className="text-ink">{formatPercent(op.averageAccuracy)} acc</span>}
                    <Link
                      to={`/openings?eco=${encodeURIComponent(op.eco)}`}
                      className="px-2.5 py-1 rounded-lg bg-surface-raised border border-edge text-ink font-sans font-semibold hover:bg-surface-hover"
                    >
                      Theory
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ENDGAMES TAB */}
      {activeTab === 'endgames' && (
        <div className="space-y-5">
          <div className="bg-surface border border-edge rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink">Endgame Conversion &amp; Technique</h2>
              <p className="text-xs text-ink-secondary">
                Measured strictly across evaluated non-forced endgame plies.
              </p>
            </div>
            <Link
              to="/drills"
              className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-bold"
            >
              Practice Endgames →
            </Link>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface border border-edge rounded-2xl p-4">
              <span className="text-xs text-ink-secondary block">Overall Endgame Accuracy</span>
              <strong className="text-2xl font-extrabold font-mono text-accent block mt-1">
                {endgameStats.overallAcc !== null ? `${endgameStats.overallAcc}%` : 'Unavailable'}
              </strong>
              <span className="text-xs text-ink-muted">{endgameStats.totalMoves} endgame moves</span>
            </div>
            <div className="bg-surface border border-edge rounded-2xl p-4">
              <span className="text-xs text-ink-secondary block">White / Black Split</span>
              <strong className="text-xl font-extrabold font-mono text-ink block mt-1">
                {endgameStats.whiteAcc ?? 'N/A'}% / {endgameStats.blackAcc ?? 'N/A'}%
              </strong>
              <span className="text-xs text-ink-muted">Endgame move accuracy by side</span>
            </div>
            <div className="bg-surface border border-edge rounded-2xl p-4">
              <span className="text-xs text-ink-secondary block">Advantage Conversion</span>
              <strong className="text-2xl font-extrabold font-mono text-ink block mt-1">
                {endgameStats.conversionAcc !== null ? `${endgameStats.conversionAcc}%` : 'Unavailable'}
              </strong>
              <span className="text-xs text-ink-muted">{endgameStats.conversionMoves} moves at &ge;80% expected score</span>
            </div>
            <div className="bg-surface border border-edge rounded-2xl p-4">
              <span className="text-xs text-ink-secondary block">Defensive Resilience</span>
              <strong className="text-2xl font-extrabold font-mono text-ink block mt-1">
                {endgameStats.defenseAcc !== null ? `${endgameStats.defenseAcc}%` : 'Unavailable'}
              </strong>
              <span className="text-xs text-ink-muted">{endgameStats.defenseMoves} moves at &le;35% expected score</span>
            </div>
          </div>
        </div>
      )}

      {/* TRAINING TAB */}
      {activeTab === 'training' && (() => {
        const profile = SkillAssessmentService.assessPlayer(
          activeScopeRawGames,
          Array.from(resultsMap.values()),
          {
            playerName: resolvedIdentity.username,
            playerNames: activeLinkedUsernames,
            playerId: resolvedIdentity.playerId,
            timeClass: scopeTimeClass,
            summaries: activeScopeSummaries,
          }
        );
        const plan = SkillAssessmentService.generateTrainingPlan(profile, trainingMinutes);
        return (
          <div className="space-y-6" data-testid="skills-training-tab">
            <div className="bg-surface border border-edge rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ink">Personal Mistakes &amp; Training</h2>
                <p className="text-xs text-ink-secondary">
                  {playerPuzzles.length} tactical puzzle(s) extracted from this player&apos;s analysed games.
                </p>
              </div>
              <Link
                to={buildDrillsRoute({ gameId: activeScopeRawGames[0]?.id })}
                className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Target className="h-4 w-4" />
                <span>Solve Drills Now</span>
              </Link>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-surface border border-edge rounded-2xl p-5 space-y-3">
                <h3 className="text-base font-bold text-ink">Recurring Mistake Patterns</h3>
                {profile.recurringMistakes.length === 0 ? (
                  <p className="text-sm text-ink-secondary">No recurring mistake patterns flagged in this sample.</p>
                ) : (
                  <div className="space-y-2.5">
                    {profile.recurringMistakes.map((rm) => (
                      <div key={rm.id} className="p-3 rounded-xl bg-surface-subtle border border-edge space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <strong className="text-rose-400">{rm.label}</strong>
                          <span className="font-mono text-xs text-ink-secondary">
                            {rm.count}x (avg {rm.avgSeverityCp} cp)
                          </span>
                        </div>
                        {rm.examples.slice(0, 2).map((ex, i) => (
                          <Link
                            key={i}
                            to={buildReviewRoute(ex.gameId)}
                            className="block text-xs text-ink-secondary hover:text-accent truncate"
                          >
                            • {ex.title} — move {ex.moveNumber} ({ex.san}, -{ex.cpl} cp)
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-surface border border-edge rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-ink">Training Plan</h3>
                  <select
                    value={trainingMinutes}
                    onChange={(e) => setTrainingMinutes(Number(e.target.value) as 5 | 10 | 15 | 30 | 60)}
                    aria-label="Training duration"
                    className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-edge text-xs text-ink"
                  >
                    <option value={5}>5 min</option>
                    <option value={10}>10 min</option>
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>
                <div className="space-y-2">
                  {plan.items.map((item, idx) => (
                    <Link
                      key={idx}
                      to={item.targetRoute}
                      className="block p-3 rounded-xl bg-surface-subtle border border-edge hover:border-accent transition-colors"
                    >
                      <div className="flex items-center justify-between text-sm">
                        <strong className="text-accent">{item.title}</strong>
                        <span className="font-mono text-xs text-ink-muted">{item.minutes} min</span>
                      </div>
                      <p className="text-xs text-ink-secondary mt-0.5">{item.description}</p>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MANAGEMENT TAB */}
      {activeTab === 'management' && (
        <PlayerManagementSection
          identity={resolvedIdentity}
          playerName={resolvedIdentity.username}
          allPlayers={players}
          games={games}
          activeLinkedUsernames={activeLinkedUsernames}
          onRefresh={onRefresh}
          onSaveSnapshot={handleSaveSnapshot}
          onFreeRawPgns={handleFreeRawPgns}
          onExportJson={handleExportProfileJson}
          onExportCsv={handleExportCareerCsv}
          snapshotNotice={snapshotNotice}
        />
      )}
    </div>
  );
};
