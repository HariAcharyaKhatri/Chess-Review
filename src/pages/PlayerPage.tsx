import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { GameMetadata, GameAnalysisResult, AnalysisSession, TimeClass } from '../types/chess';
import {
  GameAnalysisSummary,
  PlayerIdentity,
  PlayerRatingSnapshot,
} from '../types/playerIntelligence';
import { storageService } from '../storage/indexedDb';
import { analysisQueue } from '../analysis/analysisQueue';
import { SkillAssessmentService } from '../services/skillAssessmentService';
import { PlayerCareerService } from '../services/playerCareerService';
import { PlayerIdentityService } from '../services/playerIdentityService';
import { RadarMetricsService } from '../services/radarMetricsService';
import { PlayerDirectoryPanel } from '../components/PlayerIntelligence/PlayerDirectoryPanel';
import { CareerAnalyticsPanel } from '../components/PlayerIntelligence/CareerAnalyticsPanel';
import { RadarChart } from '../components/RadarChart/RadarChart';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  User,
  Trophy,
  Target,
  AlertTriangle,
  Clock,
  Printer,
  BarChart3,
  TrendingUp,
  BookOpen,
  ArrowRight,
  ShieldCheck,
  ChevronRight,
  Layers,
} from 'lucide-react';

export const PlayerPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [games, setGames] = useState<GameMetadata[]>([]);
  const [summaries, setSummaries] = useState<GameAnalysisSummary[]>([]);
  const [sessions, setSessions] = useState<AnalysisSession[]>([]);
  const [players, setPlayers] = useState<PlayerIdentity[]>([]);
  const [activePlayerId, setActivePlayerId] = useState<string>('');
  const [ratingSnapshots, setRatingSnapshots] = useState<PlayerRatingSnapshot[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [selectedUser, setSelectedUser] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'overview' | 'career' | 'progression' | 'openings' | 'skills'>('overview');
  const [scopeMode, setScopeMode] = useState<'career' | 'event' | 'batch'>('career');
  const [selectedEventFilter, setSelectedEventFilter] = useState<string>('all');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [scopeTimeClass, setScopeTimeClass] = useState<TimeClass | 'all'>('all');
  const [scopeDateFrom, setScopeDateFrom] = useState<string>('');
  const [scopeDateTo, setScopeDateTo] = useState<string>('');
  const [skillTimeClass, setSkillTimeClass] = useState<TimeClass | 'all'>('all');
  const [trainingMinutes, setTrainingMinutes] = useState<5 | 10 | 15 | 30 | 60>(15);
  const [queueStatus, setQueueStatus] = useState(() => analysisQueue.getStatus());
  const [snapshotNotice, setSnapshotNotice] = useState<string>('');
  const activePlayerIdRef = useRef<string>('');

  useEffect(() => {
    activePlayerIdRef.current = activePlayerId;
  }, [activePlayerId]);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab && ['overview', 'career', 'progression', 'openings', 'skills'].includes(paramTab)) {
      setActiveTab(paramTab as any);
    }
    const paramSessionId = searchParams.get('sessionId');
    if (paramSessionId) {
      setScopeMode('batch');
      setSelectedSessionId(paramSessionId);
    }
    const paramPlayerId = searchParams.get('playerId') || undefined;
    const paramUser = searchParams.get('username') || undefined;
    loadData(paramPlayerId, paramUser);
  }, [searchParams]);

  useEffect(() => {
    const unsubQueue = analysisQueue.subscribe(() => {
      setQueueStatus(analysisQueue.getStatus());
    });
    let debounceTimer: number | null = null;
    const unsubStorage = storageService.subscribe(() => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void loadData(activePlayerIdRef.current || undefined);
      }, 250);
    });
    return () => {
      unsubQueue();
      unsubStorage();
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    };
  }, []);

  const loadData = async (preferredPlayerId?: string, preferredUsername?: string) => {
    await storageService.migrateExistingResultsToSummaries();
    const [loadedGames, loadedResults, loadedSummaries, loadedSessions] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
      storageService.getAllGameSummaries(),
      storageService.getAllSessions(),
    ]);

    const discovered = await PlayerIdentityService.discoverLocalProfiles(loadedGames, loadedSummaries);
    setGames(loadedGames);
    setSummaries(loadedSummaries);
    setSessions([...loadedSessions].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    setPlayers(discovered);

    const map = new Map<string, GameAnalysisResult>();
    loadedResults.forEach((r) => map.set(r.gameId, r));
    setResultsMap(map);

    let chosenIdentity: PlayerIdentity | undefined;
    if (preferredPlayerId) {
      chosenIdentity = discovered.find((p) => p.playerId === preferredPlayerId);
    }
    if (!chosenIdentity && preferredUsername) {
      const q = preferredUsername.trim().toLowerCase();
      chosenIdentity = discovered.find(
        (p) => p.username.toLowerCase() === q || p.usernameHistory.some((h) => h.toLowerCase() === q)
      );
    }

    const counts: Record<string, number> = {};
    for (const g of loadedGames) {
      if (g.white) counts[g.white] = (counts[g.white] || 0) + 1;
      if (g.black) counts[g.black] = (counts[g.black] || 0) + 1;
    }
    for (const s of loadedSummaries) {
      if (!loadedGames.some((g) => g.id === s.gameId)) {
        if (s.white) counts[s.white] = (counts[s.white] || 0) + 1;
        if (s.black) counts[s.black] = (counts[s.black] || 0) + 1;
      }
    }

    const topName = Object.keys(counts).length
      ? Object.keys(counts).reduce((a, b) => (counts[a] > counts[b] ? a : b))
      : '';

    const activeId =
      chosenIdentity ||
      discovered.find((p) => p.username.toLowerCase() === topName.toLowerCase()) ||
      discovered[0];
    const targetUsername = chosenIdentity?.username || preferredUsername || topName || activeId?.username || '';

    if (activeId) {
      setActivePlayerId(activeId.playerId);
      const rSnaps = await storageService.getRatingSnapshotsByPlayer(activeId.playerId);
      setRatingSnapshots(rSnaps);
    }

    if (targetUsername) {
      setSelectedUser(targetUsername);
    }
  };

  const detectedPlayers = useMemo(() => {
    const counts: Record<string, number> = {};
    games.forEach((g) => {
      if (g.white) counts[g.white] = (counts[g.white] || 0) + 1;
      if (g.black) counts[g.black] = (counts[g.black] || 0) + 1;
    });
    summaries.forEach((s) => {
      if (!games.some((g) => g.id === s.gameId)) {
        if (s.white) counts[s.white] = (counts[s.white] || 0) + 1;
        if (s.black) counts[s.black] = (counts[s.black] || 0) + 1;
      }
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [games, summaries]);

  const activeIdentity = useMemo(
    () => players.find((p) => p.playerId === activePlayerId),
    [players, activePlayerId]
  );

  const activeLinkedUsernames = useMemo(() => {
    if (!activeIdentity) return selectedUser ? [selectedUser] : [];
    const linked = (activeIdentity.linkedPlayerIds || [])
      .map((id) => players.find((p) => p.playerId === id))
      .filter((p): p is PlayerIdentity => Boolean(p))
      .flatMap((p) => [p.username, ...p.usernameHistory]);
    return Array.from(new Set([activeIdentity.username, ...activeIdentity.usernameHistory, ...linked]));
  }, [activeIdentity, players, selectedUser]);

  const lifetimeGamesFromPlatform = useMemo(() => {
    if (!activeIdentity?.platformLifetimeStats) return null;
    const vals = Object.values(activeIdentity.platformLifetimeStats);
    if (vals.length === 0) return null;
    const sum = vals.reduce((acc, v) => acc + v.games, 0);
    return sum > 0 ? sum : null;
  }, [activeIdentity]);

  const availableEvents = useMemo(() => {
    const evts = new Set<string>();
    for (const g of games) {
      if (g.event && g.event.trim() && g.event !== '?') evts.add(g.event.trim());
    }
    return Array.from(evts).sort();
  }, [games]);

  const activeSessionFilterIds = useMemo(() => {
    if (scopeMode !== 'batch' || !selectedSessionId) return undefined;
    const sess = sessions.find((s) => s.id === selectedSessionId);
    return sess?.gameIds;
  }, [scopeMode, selectedSessionId, sessions]);

  const activeScopeSummaries = useMemo(() => {
    const rawById = new Map(games.map((g) => [g.id, g]));
    const batchSet = activeSessionFilterIds ? new Set(activeSessionFilterIds) : null;
    const evtLower = scopeMode === 'event' && selectedEventFilter !== 'all' ? selectedEventFilter.trim().toLowerCase() : null;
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

  const careerAggregate = useMemo(
    () =>
      PlayerCareerService.computeCareerAggregate(
        selectedUser || activeIdentity?.username || 'Player',
        activeScopeSummaries,
        games,
        {
          usernames: activeLinkedUsernames,
          playerId: activePlayerId || undefined,
          platformLifetimeGames: scopeMode === 'career' && scopeTimeClass === 'all' && !scopeDateFrom && !scopeDateTo ? lifetimeGamesFromPlatform : null,
          timeClass: scopeTimeClass,
          dateFrom: scopeDateFrom || undefined,
          dateTo: scopeDateTo || undefined,
          event: scopeMode === 'event' ? selectedEventFilter : undefined,
          gameIds: activeSessionFilterIds,
        }
      ),
    [
      selectedUser,
      activeIdentity,
      activeScopeSummaries,
      games,
      activeLinkedUsernames,
      activePlayerId,
      lifetimeGamesFromPlatform,
      scopeMode,
      selectedEventFilter,
      activeSessionFilterIds,
      scopeTimeClass,
      scopeDateFrom,
      scopeDateTo,
    ]
  );

  const careerRadar = useMemo(
    () =>
      RadarMetricsService.computeCareerRadar(
        activeScopeSummaries,
        careerAggregate,
        activeLinkedUsernames.length > 0 ? activeLinkedUsernames : [selectedUser],
        activePlayerId || undefined,
        scopeMode === 'batch' ? 'batch_profile' : 'career_profile'
      ),
    [activeScopeSummaries, careerAggregate, activeLinkedUsernames, selectedUser, activePlayerId, scopeMode]
  );

  const handleSelectDirectoryPlayer = async (identity: PlayerIdentity) => {
    setActivePlayerId(identity.playerId);
    setSelectedUser(identity.username);
    const rSnaps = await storageService.getRatingSnapshotsByPlayer(identity.playerId);
    setRatingSnapshots(rSnaps);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('playerId', identity.playerId);
    nextParams.delete('username');
    setSearchParams(nextParams, { replace: true });
  };

  const handleUserChange = (username: string) => {
    setSelectedUser(username);
    const match = players.find(
      (p) =>
        p.username.toLowerCase() === username.toLowerCase() ||
        p.usernameHistory.some((h) => h.toLowerCase() === username.toLowerCase())
    );
    if (match) {
      setActivePlayerId(match.playerId);
      void storageService.getRatingSnapshotsByPlayer(match.playerId).then(setRatingSnapshots);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleExportProfileJson = async () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      identity: activeIdentity || { username: selectedUser },
      careerAggregate,
      radarMetrics: careerRadar,
      ratingSnapshots,
      summaries: summaries.filter((s) =>
        activeLinkedUsernames.some(
          (u) => u.toLowerCase() === s.white.toLowerCase() || u.toLowerCase() === s.black.toLowerCase()
        )
      ),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selectedUser || 'player').replace(/[^a-z0-9_-]/gi, '_')}_intelligence_profile.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCareerCsv = () => {
    const csv = PlayerIdentityService.exportCareerCsv(selectedUser || 'Player', summaries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selectedUser || 'player').replace(/[^a-z0-9_-]/gi, '_')}_career_summaries.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveSnapshot = async () => {
    if (!activePlayerId) return;
    const snap = await PlayerIdentityService.createProfileSnapshot(
      activePlayerId,
      `Checkpoint ${new Date().toLocaleDateString()}`,
      'manual',
      activeLinkedUsernames
    );
    if (snap) {
      setSnapshotNotice(`Saved immutable profile snapshot "${snap.label}" (${snap.analysedCount} analysed games).`);
    }
  };

  const handleFreeRawPgns = async () => {
    const matchingIds = games
      .filter((g) =>
        activeLinkedUsernames.some(
          (u) => u.toLowerCase() === g.white.toLowerCase() || u.toLowerCase() === g.black.toLowerCase()
        )
      )
      .map((g) => g.id);
    let freed = 0;
    for (const gid of matchingIds) {
      const kept = await storageService.deleteRawGamePreserveSummary(gid);
      if (kept) freed++;
    }
    setSnapshotNotice(
      `Freed raw PGN storage for ${freed} analysed game(s) while preserving permanent career summary records.`
    );
    await loadData(activePlayerId);
  };

  if (games.length === 0 && summaries.length === 0 && players.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        <PlayerDirectoryPanel
          players={players}
          activePlayerId={activePlayerId}
          selectedUsername={selectedUser}
          queueStatus={queueStatus}
          onSelectPlayer={handleSelectDirectoryPlayer}
          onDirectoryChanged={loadData}
          onExportCsv={handleExportCareerCsv}
          onExportJson={handleExportProfileJson}
        />
        <div className="max-w-2xl mx-auto px-4 py-12 text-center space-y-4">
          <div className="h-14 w-14 rounded-2xl bg-slate-900 border border-slate-800 text-slate-500 flex items-center justify-center mx-auto">
            <User className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-white">No Player Data Available</h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Sync a Chess.com or Lichess username above, or import games to inspect career analytics and radar profiles.
          </p>
          <div className="pt-2">
            <Link
              to="/import"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/30 transition-all"
            >
              <span>Import Games</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const completedGames = careerAggregate.wins + careerAggregate.losses + careerAggregate.draws;
  const ongoingGames = careerAggregate.ongoingGames ?? Math.max(0, careerAggregate.totalImportedGames - completedGames);
  const winPercent = completedGames > 0 ? (careerAggregate.wins / completedGames) * 100 : 0;
  const lossPercent = completedGames > 0 ? (careerAggregate.losses / completedGames) * 100 : 0;
  const drawPercent = completedGames > 0 ? (careerAggregate.draws / completedGames) * 100 : 0;
  const overviewOpenings = careerAggregate.allOpenings || [];
  const scopeLabelText =
    scopeMode === 'batch' && selectedSessionId
      ? `Batch Scope (${sessions.find((s) => s.id === selectedSessionId)?.title || 'Session'})`
      : scopeMode === 'event' && selectedEventFilter !== 'all'
      ? `Event Scope (${selectedEventFilter})`
      : 'Complete Career Profile';

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/20 shrink-0">
            <User className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                {careerAggregate.playerName}
              </h1>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                {careerAggregate.analysedGames} Analysed / {careerAggregate.totalImportedGames} Imported
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Unified player intelligence • {scopeLabelText}
            </p>
          </div>
        </div>

        {/* Player Selector & Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {detectedPlayers.length > 1 && (
            <select
              value={selectedUser}
              onChange={(e) => handleUserChange(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
            >
              {detectedPlayers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} ({p.count} games)
                </option>
              ))}
            </select>
          )}

          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <Printer className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Print Report</span>
          </button>
        </div>
      </div>

      <PlayerDirectoryPanel
        players={players}
        activePlayerId={activePlayerId}
        selectedUsername={selectedUser}
        queueStatus={queueStatus}
        onSelectPlayer={handleSelectDirectoryPlayer}
        onDirectoryChanged={loadData}
        onExportCsv={handleExportCareerCsv}
        onExportJson={handleExportProfileJson}
      />

      {/* Unified Scope Filters: Complete Career vs Event vs Batch vs Date & Time Control */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[11px] font-bold text-slate-400 uppercase mr-1">Profile Scope:</span>
        <select
          value={scopeMode}
          onChange={(e) => setScopeMode(e.target.value as any)}
          aria-label="Profile scope mode"
          className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200"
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
            className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 max-w-[220px]"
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
            onChange={(e) => setSelectedSessionId(e.target.value)}
            aria-label="Filter by batch analysis session"
            className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 max-w-[240px]"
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
          className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200"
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
          className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-300"
        />
        <input
          type="date"
          value={scopeDateTo}
          onChange={(e) => setScopeDateTo(e.target.value)}
          aria-label="Scope date to"
          className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-300"
        />

        {(scopeMode !== 'career' || scopeTimeClass !== 'all' || scopeDateFrom || scopeDateTo) && (
          <button
            type="button"
            onClick={() => {
              setScopeMode('career');
              setSelectedEventFilter('all');
              setSelectedSessionId('');
              setScopeTimeClass('all');
              setScopeDateFrom('');
              setScopeDateTo('');
            }}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          >
            Reset Scope
          </button>
        )}
      </div>

      {/* Modern Tab Navigation (Page-Based Navigation) */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-900/80 p-1.5 rounded-2xl border border-slate-800">
        <button
          onClick={() => setActiveTab('overview')}
          className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          <span>Overview &amp; Ability Radar</span>
        </button>

        <button
          onClick={() => setActiveTab('career')}
          className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'career'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
          }`}
        >
          <Trophy className="h-4 w-4" />
          <span>Career, Ratings &amp; Radar</span>
        </button>

        <button
          onClick={() => setActiveTab('progression')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'progression'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          <span>Progression &amp; Time Controls</span>
        </button>

        <button
          onClick={() => setActiveTab('openings')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'openings'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
          }`}
        >
          <BookOpen className="h-4 w-4" />
          <span>Openings Repertoire</span>
        </button>

        <button
          onClick={() => setActiveTab('skills')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'skills'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
          }`}
        >
          <Target className="h-4 w-4" />
          <span>Skills &amp; Training</span>
        </button>
      </div>

      {/* Tab 1: Overview & KPIs (Unified Career Aggregate Source + Prominent Radar) */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* KPI Cards Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            {/* Win Rate */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <span>Win Rate</span>
                <Trophy className="h-4 w-4 text-amber-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white font-mono">
                {careerAggregate.winRate !== null ? `${careerAggregate.winRate}%` : 'Unavailable'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {completedGames > 0
                  ? `${careerAggregate.wins}W • ${careerAggregate.losses}L • ${careerAggregate.draws}D (${completedGames} completed)`
                  : ongoingGames > 0
                  ? `${ongoingGames} ongoing / uncompleted game(s)`
                  : 'No completed games'}
              </div>
            </div>

            {/* Overall Accuracy */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <span>Accuracy</span>
                <Target className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-emerald-400 font-mono">
                {careerAggregate.analysedGames > 0 && careerAggregate.averageAccuracy !== null
                  ? `${careerAggregate.averageAccuracy}%`
                  : 'Not analysed'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {careerAggregate.analysedGames > 0
                  ? `W: ${careerAggregate.whiteRecord.avgAccuracy ?? 'N/A'}% • B: ${careerAggregate.blackRecord.avgAccuracy ?? 'N/A'}%`
                  : 'Run Stockfish analysis for accuracy'}
              </div>
            </div>

            {/* Avg Centipawn Loss */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <span>Avg Centipawn Loss</span>
                <TrendingUp className="h-4 w-4 text-blue-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white font-mono">
                {careerAggregate.analysedGames > 0 && careerAggregate.averageAcpl !== null ? (
                  <>
                    {careerAggregate.averageAcpl} <span className="text-xs text-slate-400 font-normal">cp</span>
                  </>
                ) : (
                  <span className="text-lg text-slate-400">Unavailable</span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {careerAggregate.analysedGames} analysed games ({careerAggregate.totalEvaluatedDecisions} moves)
              </div>
            </div>

            {/* Blunders & Mistakes per game */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <span>Blunders / Game</span>
                <AlertTriangle className="h-4 w-4 text-rose-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-rose-400 font-mono">
                {careerAggregate.analysedGames > 0 && careerAggregate.blundersPerGame !== null
                  ? careerAggregate.blundersPerGame
                  : <span className="text-lg text-slate-400">Unavailable</span>}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {careerAggregate.analysedGames > 0 && careerAggregate.mistakesPerGame !== null && careerAggregate.mistakesPerGame !== undefined
                  ? `Mistakes: ${careerAggregate.mistakesPerGame} / game`
                  : 'Analysis unavailable'}
              </div>
            </div>
          </div>

          {/* Visual Outcome Ratio Bar & Color Breakdown */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-md space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>Match Outcome Distribution</span>
              </h2>
              <span className="text-xs text-slate-400 font-mono">
                {completedGames} completed ({careerAggregate.wins}W + {careerAggregate.draws}D + {careerAggregate.losses}L)
                {ongoingGames > 0 ? ` • ${ongoingGames} ongoing` : ''}
              </span>
            </div>

            {/* Segmented outcome bar */}
            <div className="w-full h-4 rounded-full overflow-hidden flex bg-slate-950">
              <div
                style={{ width: `${winPercent}%` }}
                className="bg-emerald-500 transition-all"
                title={`Wins: ${careerAggregate.wins} (${winPercent.toFixed(1)}%)`}
              />
              <div
                style={{ width: `${drawPercent}%` }}
                className="bg-slate-500 transition-all"
                title={`Draws: ${careerAggregate.draws} (${drawPercent.toFixed(1)}%)`}
              />
              <div
                style={{ width: `${lossPercent}%` }}
                className="bg-rose-500 transition-all"
                title={`Losses: ${careerAggregate.losses} (${lossPercent.toFixed(1)}%)`}
              />
            </div>

            {/* Legend */}
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
                <div className="text-emerald-400 font-bold font-mono text-base">{careerAggregate.wins}</div>
                <div className="text-slate-400 text-[11px]">Wins ({winPercent.toFixed(0)}%)</div>
              </div>
              <div className="bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
                <div className="text-slate-300 font-bold font-mono text-base">{careerAggregate.draws}</div>
                <div className="text-slate-400 text-[11px]">Draws ({drawPercent.toFixed(0)}%)</div>
              </div>
              <div className="bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
                <div className="text-rose-400 font-bold font-mono text-base">{careerAggregate.losses}</div>
                <div className="text-slate-400 text-[11px]">Losses ({lossPercent.toFixed(0)}%)</div>
              </div>
            </div>
          </div>

          {/* Prominent Overview 12-Axis Ability Radar */}
          <RadarChart
            title={`${careerAggregate.playerName} — Skill & Ability Radar`}
            scopeLabel={scopeLabelText}
            methodologyLabel={Object.keys(careerAggregate.methodologyBreakdown)[0] || 'Stockfish 19 NNUE'}
            primaryName={careerAggregate.playerName}
            primaryMetrics={careerRadar}
          />

          {/* Quick Hub Navigation Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Link
              to="/compare"
              className="bg-slate-900 border border-slate-800 hover:border-emerald-500/40 p-4 rounded-2xl flex items-center justify-between group transition-all"
            >
              <div>
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider block mb-1">
                  Growth Tracking
                </span>
                <h3 className="text-sm font-bold text-white group-hover:text-emerald-300 transition-colors">
                  Compare Oldest vs. Recent Games
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Measure accuracy gains and blunder reduction over time.
                </p>
              </div>
              <ChevronRight className="h-5 w-5 text-slate-500 group-hover:text-emerald-400 group-hover:translate-x-1 transition-all shrink-0" />
            </Link>

            <Link
              to="/drills"
              className="bg-slate-900 border border-slate-800 hover:border-teal-500/40 p-4 rounded-2xl flex items-center justify-between group transition-all"
            >
              <div>
                <span className="text-xs font-bold text-teal-400 uppercase tracking-wider block mb-1">
                  Tactical Training
                </span>
                <h3 className="text-sm font-bold text-white group-hover:text-teal-300 transition-colors">
                  Practice Mistakes in Tactical Drills
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Replay mistakes from your analyzed games with Stockfish guidance.
                </p>
              </div>
              <ChevronRight className="h-5 w-5 text-slate-500 group-hover:text-teal-400 group-hover:translate-x-1 transition-all shrink-0" />
            </Link>
          </div>
        </div>
      )}

      {/* Tab 2: Permanent Career Analytics, All-Format Ratings & Radar */}
      {activeTab === 'career' && (
        <CareerAnalyticsPanel
          identity={activeIdentity}
          aggregate={careerAggregate}
          radarMetrics={careerRadar}
          ratingSnapshots={ratingSnapshots}
          onSaveSnapshot={handleSaveSnapshot}
          onFreeRawPgnsKeepSummary={handleFreeRawPgns}
          snapshotNotice={snapshotNotice}
        />
      )}

      {/* Tab 3: Progression Charts & Time Controls */}
      {activeTab === 'progression' && (
        <div className="space-y-6">
          {/* Rating History Timeline */}
          {careerAggregate.ratingPoints.length > 1 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-md">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-emerald-400" />
                  <span>Rating Progression Timeline</span>
                </h2>
                <span className="text-xs text-slate-500">
                  {careerAggregate.ratingPoints.length} data points
                </span>
              </div>
              <div className="h-64 sm:h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={careerAggregate.ratingPoints}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" stroke="#64748b" textAnchor="end" tick={{ fontSize: 11 }} />
                    <YAxis domain={['auto', 'auto']} stroke="#64748b" tick={{ fontSize: 11 }} />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const p = payload[0].payload;
                          return (
                            <div className="bg-slate-950 border border-slate-800 p-2.5 rounded-xl text-xs shadow-xl">
                              <span className="font-bold text-slate-200 block mb-0.5">{p.date}</span>
                              <span className="text-emerald-400 font-mono font-bold">
                                Rating: {p.rating} ({p.format})
                              </span>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="rating"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: '#10b981' }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400 text-xs">
              Multiple timestamped games are needed to render a rating progression timeline.
            </div>
          )}

          {/* Time Controls Performance */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-md">
            <h2 className="text-sm sm:text-base font-bold text-white mb-4 flex items-center gap-2">
              <Clock className="h-4 w-4 text-emerald-400" />
              <span>Performance by Time Control</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {careerAggregate.timeControls.map((tc) => (
                <div
                  key={tc.timeClass}
                  className="bg-slate-950/70 p-4 rounded-xl border border-slate-800/90 flex flex-col justify-between gap-3 text-xs capitalize"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-400"></span>
                      <span className="font-bold text-slate-200 text-sm">{tc.timeClass}</span>
                    </div>
                    <span className="text-slate-500 font-mono">{tc.games} games</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                    <div>
                      <span className="text-[11px] text-slate-500 block">Win Rate</span>
                      <span className="text-base font-bold text-emerald-400 font-mono">
                        {tc.winRate}%
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Record</span>
                      <span className="text-xs font-mono text-slate-300">
                        {tc.wins}W / {tc.losses}L / {tc.draws}D
                      </span>
                    </div>
                  </div>

                  {tc.averageAccuracy !== null && (
                    <div className="text-[11px] text-slate-400 font-mono flex items-center justify-between bg-slate-900 px-2 py-1 rounded">
                      <span>Avg Accuracy:</span>
                      <strong className="text-slate-200">{tc.averageAccuracy}%</strong>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Openings Repertoire */}
      {activeTab === 'openings' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-md space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-emerald-400" />
                <span>Top Openings &amp; Repertoire Performance</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Evaluated from your games (including summary-only records) with win rate and engine accuracy metrics.
              </p>
            </div>
            <Link
              to="/openings"
              className="text-xs font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
            >
              <span>Explore All Theory</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="space-y-2.5">
            {overviewOpenings.slice(0, 10).map((op) => (
              <div
                key={op.name}
                className="bg-slate-950/70 p-3.5 rounded-xl border border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-[200px]">
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20">
                    {op.eco}
                  </span>
                  <div>
                    <span className="font-bold text-slate-200 block">{op.name}</span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      {op.games} game(s) • {op.analysedGames} analysed
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-5 font-mono">
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 block">Record</span>
                    <span className="text-slate-300 font-semibold">{op.wins}W / {op.losses}L / {op.draws}D</span>
                  </div>

                  <div className="text-right w-16">
                    <span className="text-[10px] text-slate-500 block">Win Rate</span>
                    <span className={`font-bold ${op.winRate >= 50 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {op.winRate}%
                    </span>
                  </div>

                  {op.averageAccuracy !== null && (
                    <div className="text-right w-16 hidden sm:block">
                      <span className="text-[10px] text-slate-500 block">Accuracy</span>
                      <span className="text-slate-200 font-semibold">{op.averageAccuracy}%</span>
                    </div>
                  )}

                  <Link
                    to={`/openings?eco=${encodeURIComponent(op.eco)}`}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                    title="View in Opening Explorer"
                  >
                    <Layers className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'skills' && (() => {
        const profile = SkillAssessmentService.assessPlayer(
          games,
          Array.from(resultsMap.values()),
          { playerName: selectedUser || undefined, timeClass: skillTimeClass }
        );
        const plan = SkillAssessmentService.generateTrainingPlan(profile, trainingMinutes);
        return (
          <div className="space-y-6" data-testid="skills-training-tab">
            <RadarChart
              title={`${careerAggregate.playerName} — Ability & Training Radar`}
              scopeLabel={scopeLabelText}
              methodologyLabel={Object.keys(careerAggregate.methodologyBreakdown)[0] || 'Stockfish 19 NNUE'}
              primaryName={careerAggregate.playerName}
              primaryMetrics={careerRadar}
            />
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-bold text-white">Evidence-Based Skill Profile</h3>
                  <p className="text-xs text-slate-400">
                    {profile.gamesAnalysed} analysed game(s) • {profile.evaluatedMoves} evaluated non-forced moves
                  </p>
                </div>
                <select
                  value={skillTimeClass}
                  onChange={(e) => setSkillTimeClass(e.target.value as TimeClass | 'all')}
                  aria-label="Filter skill profile by time control"
                  className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
                >
                  <option value="all">All Time Controls</option>
                  <option value="bullet">Bullet</option>
                  <option value="blitz">Blitz</option>
                  <option value="rapid">Rapid</option>
                  <option value="classical">Classical</option>
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {profile.skills.map((s) => (
                  <div key={s.key} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-200">{s.label}</span>
                      <span className="font-mono text-sm font-extrabold text-emerald-400">
                        {s.score !== null ? `${s.score}%` : 'Insufficient data'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">{s.evidence}</p>
                    <p className="text-[10px] text-slate-500">{s.methodology} ({s.limitations})</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-base font-bold text-white">Recurring Mistake Patterns</h3>
                {profile.recurringMistakes.length === 0 ? (
                  <p className="text-xs text-slate-400">No recurring mistake patterns flagged in this sample yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {profile.recurringMistakes.map((rm) => (
                      <div key={rm.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <strong className="text-rose-300">{rm.label}</strong>
                          <span className="font-mono text-slate-300">{rm.count}x (avg {rm.avgSeverityCp} cp)</span>
                        </div>
                        {rm.examples.slice(0, 2).map((ex, i) => (
                          <Link
                            key={i}
                            to={`/review?gameId=${encodeURIComponent(ex.gameId)}`}
                            className="block text-[11px] text-slate-400 hover:text-emerald-400 truncate"
                          >
                            • {ex.title} — move {ex.moveNumber} ({ex.san}, -{ex.cpl} cp)
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-white">Personalized Training Plan</h3>
                  <select
                    value={trainingMinutes}
                    onChange={(e) => setTrainingMinutes(Number(e.target.value) as 5 | 10 | 15 | 30 | 60)}
                    aria-label="Training duration"
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
                  >
                    <option value={5}>5 minutes</option>
                    <option value={10}>10 minutes</option>
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={60}>60 minutes</option>
                  </select>
                </div>
                <div className="space-y-2">
                  {plan.items.map((item, idx) => (
                    <Link
                      key={idx}
                      to={item.targetRoute}
                      className="block p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <strong className="text-emerald-300">{item.title}</strong>
                        <span className="font-mono text-slate-400">{item.minutes} min</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{item.description}</p>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
