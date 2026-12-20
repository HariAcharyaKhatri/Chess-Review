import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Play,
  SlidersHorizontal,
  Search,
  ChevronRight,
  ChevronLeft,
  AlertCircle,
  Users,
  Cpu,
  History,
  CheckSquare,
  Square,
  Upload,
  Library,
  Sparkles,
} from 'lucide-react';
import {
  storageService,
  DEFAULT_SETTINGS,
  isLegacyOrOutdatedAnalysis,
} from '../storage/indexedDb';
import { sessionManager } from '../analysis/sessionManager';
import {
  AccuracyMode,
  AnalysisSession,
  ChessPlatform,
  EngineSettings,
  EngineVariant,
  GameAnalysisResult,
  GameMetadata,
} from '../types/chess';
import { PlayerIdentity } from '../types/playerIntelligence';
import { DeviceMonitor } from '../services/deviceMonitor';
import { deriveBatchRoster } from '../chess/personalBatchSelector';
import { resolveAnalysisSelection, buildBatchSubRoute } from '../utils/routes';
import { AccuracyService } from '../chess/accuracy';

const PICKER_PAGE_SIZE = 20;

export const AnalysisPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [games, setGames] = useState<GameMetadata[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [identities, setIdentities] = useState<PlayerIdentity[]>([]);
  const [sessions, setSessions] = useState<AnalysisSession[]>([]);
  const [loading, setLoading] = useState(true);

  const [settings, setSettings] = useState<EngineSettings>(DEFAULT_SETTINGS);
  const [accuracyMode, setAccuracyMode] = useState<AccuracyMode>('standard');
  const [engineVariant, setEngineVariant] = useState<EngineVariant>('auto');
  const [weightMode, setWeightMode] = useState<'game' | 'decision'>('game');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selRefExpiredError, setSelRefExpiredError] = useState(false);
  const [missingIdsCount, setMissingIdsCount] = useState(0);
  const [selectionRef, setSelectionRef] = useState<string | undefined>(undefined);

  // Focus selection override (explicit from URL or chosen by user in ambiguous batches)
  const [focusOverride, setFocusOverride] = useState<{
    username?: string;
    playerId?: string;
    platform?: ChessPlatform | 'local' | 'mixed';
  }>({});
  const [neutralModeChosen, setNeutralModeChosen] = useState(false);
  const [participantSearch, setParticipantSearch] = useState('');

  // UI disclosures
  const [showPicker, setShowPicker] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerFilter, setPickerFilter] = useState<'all' | 'unreviewed' | 'outdated'>('all');
  const [pickerPage, setPickerPage] = useState(1);

  const [isStartingSession, setIsStartingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  // 1. Load IndexedDB state & apply incoming URL selection safely without overwriting later
  useEffect(() => {
    let active = true;
    const incoming = resolveAnalysisSelection(searchParams);

    Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
      storageService.getAllPlayerIdentities(),
      storageService.getAllSessions(),
      storageService.getSettings(),
      DeviceMonitor.getDeviceCapabilities().catch(() => null),
    ])
      .then(([allGames, allResults, allIdentities, allSessions, savedSettings]) => {
        if (!active) return;

        const sortedGames = [...allGames].sort(
          (a, b) => (b.endTime || 0) - (a.endTime || 0) || b.date.localeCompare(a.date)
        );
        setGames(sortedGames);
        setResultsMap(new Map(allResults.map((r) => [r.gameId, r])));
        setIdentities(allIdentities);
        setSessions([...allSessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));

        if (savedSettings) {
          setSettings(savedSettings);
          if (savedSettings.accuracyMode) setAccuracyMode(savedSettings.accuracyMode);
          if (savedSettings.engineVariant) setEngineVariant(savedSettings.engineVariant);
        }

        if (incoming.selRefExpired) {
          setSelRefExpiredError(true);
          setSelectedIds(new Set());
          setSelectionRef(undefined);
        } else if (incoming.gameIds.length > 0) {
          const validIdSet = new Set(sortedGames.map((g) => g.id));
          const resolved = incoming.gameIds.filter((id) => validIdSet.has(id));
          setMissingIdsCount(incoming.gameIds.length - resolved.length);
          setSelectedIds(new Set(resolved));
          setSelectionRef(incoming.selRef || undefined);
          setSelRefExpiredError(false);
        } else {
          // Direct /analysis navigation starts with empty selection (never implicitly selects whole library)
          setSelectedIds(new Set());
          setShowPicker(true);
        }

        if (incoming.requestedPlayer || incoming.requestedPlayerId) {
          setFocusOverride({
            username: incoming.requestedPlayer,
            playerId: incoming.requestedPlayerId,
            platform: incoming.requestedPlatform,
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [searchParams]);

  const selectedGames = useMemo(
    () => games.filter((g) => selectedIds.has(g.id)),
    [games, selectedIds]
  );

  // Instant metadata-only roster derivation (zero DB writes, zero Stockfish calls)
  const roster = useMemo(() => {
    return deriveBatchRoster(selectedGames, {
      explicitPlayer: neutralModeChosen ? undefined : focusOverride.username,
      explicitPlayerId: neutralModeChosen ? undefined : focusOverride.playerId,
      explicitPlatform: neutralModeChosen ? undefined : focusOverride.platform,
      identities,
    });
  }, [selectedGames, neutralModeChosen, focusOverride, identities]);

  const effectiveFocus = neutralModeChosen ? null : roster.focus;

  const filteredPickerGames = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return games.filter((g) => {
      if (pickerFilter === 'unreviewed' && resultsMap.has(g.id)) return false;
      if (pickerFilter === 'outdated' && !isLegacyOrOutdatedAnalysis(resultsMap.get(g.id))) {
        return false;
      }
      if (!q) return true;
      return (
        g.white.toLowerCase().includes(q) ||
        g.black.toLowerCase().includes(q) ||
        (g.openingName || '').toLowerCase().includes(q) ||
        (g.event || '').toLowerCase().includes(q)
      );
    });
  }, [games, resultsMap, pickerSearch, pickerFilter]);

  const pickerTotalPages = Math.max(1, Math.ceil(filteredPickerGames.length / PICKER_PAGE_SIZE));
  const safePickerPage = Math.min(pickerPage, pickerTotalPages);
  const visiblePickerGames = useMemo(
    () =>
      filteredPickerGames.slice(
        (safePickerPage - 1) * PICKER_PAGE_SIZE,
        safePickerPage * PICKER_PAGE_SIZE
      ),
    [filteredPickerGames, safePickerPage]
  );

  const outdatedGames = useMemo(
    () => games.filter((g) => isLegacyOrOutdatedAnalysis(resultsMap.get(g.id))),
    [games, resultsMap]
  );

  const applyPreset = (preset: EngineSettings['preset']) => {
    const depth = preset === 'fast' ? 10 : preset === 'balanced' ? 12 : preset === 'deep' ? 16 : settings.depth;
    setSettings((prev) => ({ ...prev, preset, depth }));
  };

  const handleQuickPick = (mode: 'recent_10' | 'recent_25' | 'unreviewed' | 'clear') => {
    if (mode === 'clear') {
      setSelectedIds(new Set());
      return;
    }
    if (mode === 'unreviewed') {
      setSelectedIds(new Set(games.filter((g) => !resultsMap.has(g.id)).map((g) => g.id)));
      return;
    }
    const count = mode === 'recent_25' ? 25 : 10;
    setSelectedIds(new Set(games.slice(0, count).map((g) => g.id)));
  };

  const handleStartAnalysis = async () => {
    if (selectedGames.length === 0 || isStartingSession) return;
    setSessionError(null);
    setIsStartingSession(true);
    try {
      const mergedSettings: EngineSettings = {
        ...settings,
        accuracyMode,
        engineVariant,
      };
      await storageService.saveSettings(mergedSettings);

      const title =
        selectedGames.length === 1
          ? `Review: ${selectedGames[0].white} vs ${selectedGames[0].black}`
          : effectiveFocus
            ? `${effectiveFocus.username} (${selectedGames.length} games)`
            : `Batch Analysis (${selectedGames.length} games)`;

      const session = await sessionManager.createSession(
        selectedGames,
        mergedSettings,
        title,
        effectiveFocus?.username,
        {
          focusPlayerId: effectiveFocus?.playerId,
          focusPlatform: effectiveFocus?.platform || focusOverride.platform,
          selectionRef,
          weightMode,
          identities,
        }
      );

      sessionManager.startSession(session.id);
      navigate(buildBatchSubRoute(session.id, 'overview'));
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Failed to start batch analysis.');
      setIsStartingSession(false);
    }
  };

  const handleUpgradeLegacy = async () => {
    if (outdatedGames.length === 0 || isStartingSession) return;
    setSessionError(null);
    setIsStartingSession(true);
    try {
      const mergedSettings: EngineSettings = {
        ...settings,
        accuracyMode,
        engineVariant,
      };
      const session = await sessionManager.createSession(
        outdatedGames,
        mergedSettings,
        `Stockfish 19 Upgrade (${outdatedGames.length} games)`,
        undefined,
        { weightMode, identities }
      );
      sessionManager.startSession(session.id);
      navigate(buildBatchSubRoute(session.id, 'overview'));
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Failed to launch upgrade session.');
      setIsStartingSession(false);
    }
  };

  const filteredParticipants = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    if (!q) return roster.participants.slice(0, 12);
    return roster.participants.filter((p) => p.username.toLowerCase().includes(q)).slice(0, 12);
  }, [roster.participants, participantSearch]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 text-center text-sm text-ink-muted">
        Loading saved games and analysis configuration...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">
            Batch Analysis
          </h1>
          <p className="text-sm text-ink-secondary">
            Review selected games, verify player focus, and start Stockfish directly.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/import"
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs sm:text-sm font-medium text-ink"
          >
            <Upload className="w-4 h-4 text-accent" />
            <span>Import</span>
          </Link>
          <Link
            to="/library"
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs sm:text-sm font-medium text-ink"
          >
            <Library className="w-4 h-4 text-ink-muted" />
            <span>Library ({games.length})</span>
          </Link>
        </div>
      </div>

      {selRefExpiredError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-sm text-danger flex items-start gap-2.5"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Batch selection reference expired or unavailable</div>
            <p className="text-xs opacity-90 mt-0.5">
              For safety, Chess Review did not substitute your full library. Select games manually below or re-import them.
            </p>
          </div>
        </div>
      )}

      {missingIdsCount > 0 && (
        <div className="p-3 rounded-xl bg-surface-subtle border border-edge text-xs text-ink-secondary">
          {missingIdsCount} requested game ID(s) were not found in IndexedDB and were excluded.
        </div>
      )}

      {sessionError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-sm text-danger flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{sessionError}</span>
        </div>
      )}

      {/* Primary Action Card: Selected Games, Identified Focus & Start Analysis */}
      <section className="bg-surface border border-edge rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Selected Batch
            </div>
            <div className="text-lg font-bold text-ink tabular-nums">
              {selectedGames.length} game{selectedGames.length === 1 ? '' : 's'} ready
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPicker((v) => !v)}
            aria-expanded={showPicker}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-xs sm:text-sm font-medium text-ink"
          >
            <span>{showPicker ? 'Hide Selection' : 'Change Selection'}</span>
          </button>
        </div>

        {/* Immediate Metadata-Only Focus Player Summary (0/N without Stockfish) */}
        {selectedGames.length > 0 && (
          <div className="p-3.5 rounded-xl bg-surface-subtle border border-edge space-y-3">
            {roster.unmatchedExplicitPlayer && (
              <div className="p-2.5 rounded-lg bg-danger/10 border border-danger/30 text-xs text-danger">
                Requested account "{roster.requestedFocusName}" did not match any side in these {roster.totalGames} games. Choose a participant below or run in neutral mode.
              </div>
            )}

            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-ink-muted font-medium">
                  <Users className="w-3.5 h-3.5 text-accent" />
                  <span>
                    {effectiveFocus
                      ? `Focus Player (${effectiveFocus.platform})`
                      : roster.focusMode === 'ambiguous_match'
                        ? 'Head-to-Head Match (Neutral Overview)'
                        : 'Mixed Batch (Neutral Overview)'}
                  </span>
                </div>
                <div className="text-base font-bold text-ink">
                  {effectiveFocus ? effectiveFocus.username : 'Neutral Match / Mixed Scope'}
                </div>
              </div>
              {effectiveFocus && (
                <button
                  type="button"
                  onClick={() => {
                    setNeutralModeChosen(true);
                    setFocusOverride({});
                  }}
                  className="text-xs text-ink-muted hover:text-ink underline py-1 px-2"
                >
                  Use neutral overview
                </button>
              )}
            </div>

            {effectiveFocus ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-surface border border-edge">
                  <div className="text-ink-muted">Colours</div>
                  <div className="font-semibold text-ink tabular-nums mt-0.5">
                    {roster.whiteGames}W · {roster.blackGames}B
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-surface border border-edge">
                  <div className="text-ink-muted">Opponents</div>
                  <div className="font-semibold text-ink tabular-nums mt-0.5">
                    {roster.uniqueOpponentsCount} ({roster.eligibleOpponents.length} repeat)
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-surface border border-edge">
                  <div className="text-ink-muted">Score</div>
                  <div className="font-semibold text-ink tabular-nums mt-0.5">
                    {roster.focusOutcomeSummary && roster.focusOutcomeSummary.finishedGames > 0
                      ? `${roster.focusOutcomeSummary.wins}W-${roster.focusOutcomeSummary.draws}D-${roster.focusOutcomeSummary.losses}L`
                      : '—'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-surface border border-edge">
                  <div className="text-ink-muted">Engine Metrics</div>
                  <div className="font-semibold text-ink-secondary mt-0.5">
                    Awaiting analysis
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-ink-secondary">{roster.inferenceReason}</p>
                {roster.participants.length > 0 && (
                  <div className="space-y-2">
                    {roster.participants.length > 6 && (
                      <input
                        type="search"
                        value={participantSearch}
                        onChange={(e) => setParticipantSearch(e.target.value)}
                        placeholder="Search participant name..."
                        className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-xs text-ink"
                      />
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {filteredParticipants.map((p) => (
                        <button
                          key={p.playerId}
                          type="button"
                          onClick={() => {
                            setNeutralModeChosen(false);
                            setFocusOverride({
                              username: p.username,
                              playerId: p.playerId,
                              platform: p.platform,
                            });
                          }}
                          className="px-3 py-1.5 min-h-[36px] rounded-lg bg-surface border border-edge hover:border-accent/50 text-xs font-medium text-ink"
                        >
                          Focus: {p.username} ({p.totalGames})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Primary Launch Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            disabled={selectedGames.length === 0 || isStartingSession}
            onClick={handleStartAnalysis}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-sm sm:text-base font-bold transition-colors"
          >
            <Play className="w-5 h-5" />
            <span>
              {isStartingSession
                ? 'Starting Stockfish Batch...'
                : selectedGames.length > 0
                  ? `Start Analysis (${selectedGames.length})`
                  : 'Select Games Below'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className={`inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-xl border text-sm font-medium transition-colors ${
              showAdvanced
                ? 'bg-surface-selected border-accent/40 text-accent'
                : 'bg-surface-subtle border-edge hover:bg-surface-hover text-ink'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Advanced</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <span>
            Profile: <strong className="text-ink-secondary">{settings.preset}</strong> (Depth{' '}
            <span className="tabular-nums text-ink-secondary">{settings.depth}</span>) ·{' '}
            <span className="capitalize">{accuracyMode}</span> accuracy
          </span>
          <span>Stockfish 19 NNUE automatic local workers</span>
        </div>

        {/* Advanced Settings Disclosure (keeps secondary knobs off the default fold) */}
        {showAdvanced && (
          <div className="pt-3 border-t border-edge space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'fast', label: 'Fast (d10)' },
                  { id: 'balanced', label: 'Balanced (d12)' },
                  { id: 'deep', label: 'Deep (d16)' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`py-2 px-3 min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                    settings.preset === p.id
                      ? 'bg-surface-selected border-accent/50 text-accent'
                      : 'bg-app border-edge text-ink-secondary hover:text-ink'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-ink-muted font-medium mb-1">
                  Target Depth ({settings.depth})
                </label>
                <input
                  type="range"
                  min={8}
                  max={22}
                  value={settings.depth}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      depth: Number(e.target.value),
                      preset: 'custom',
                    }))
                  }
                  className="w-full accent-emerald-600"
                />
              </div>

              <div>
                <label className="block text-ink-muted font-medium mb-1">Engine Variant</label>
                <select
                  value={engineVariant}
                  onChange={(e) => setEngineVariant(e.target.value as EngineVariant)}
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink"
                >
                  <option value="auto">Auto (Device Adaptive)</option>
                  <option value="lite">Stockfish 19 Lite NNUE</option>
                  <option value="full">Stockfish 19 Full NNUE</option>
                </select>
              </div>

              <div>
                <label className="block text-ink-muted font-medium mb-1">
                  Accuracy Methodology
                </label>
                <select
                  value={accuracyMode}
                  onChange={(e) => setAccuracyMode(e.target.value as AccuracyMode)}
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink"
                >
                  <option value="standard">Standard (Win% + Guard)</option>
                  <option value="lichess">Lichess-Inspired</option>
                  <option value="balanced">Balanced (Experimental)</option>
                </select>
              </div>

              <div>
                <label className="block text-ink-muted font-medium mb-1">
                  Batch Aggregation Weighting
                </label>
                <select
                  value={weightMode}
                  onChange={(e) => setWeightMode(e.target.value as 'game' | 'decision')}
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink"
                >
                  <option value="game">Equal Game-Weighted (Default)</option>
                  <option value="decision">Move Decision-Weighted</option>
                </select>
              </div>

              <div>
                <label className="block text-ink-muted font-medium mb-1">Hash Memory (MB)</label>
                <select
                  value={settings.hashMb}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, hashMb: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink"
                >
                  <option value={16}>16 MB</option>
                  <option value={32}>32 MB</option>
                  <option value={64}>64 MB</option>
                  <option value={128}>128 MB</option>
                </select>
              </div>

              <div>
                <label className="block text-ink-muted font-medium mb-1">
                  Session Time Limit (minutes, 0 = none)
                </label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={settings.sessionTimeLimitMinutes}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      sessionTimeLimitMinutes: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink"
                />
              </div>
            </div>

            {outdatedGames.length > 0 && (
              <div className="pt-2 border-t border-edge flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink-secondary">
                  {outdatedGames.length} legacy Stockfish-10 analysis record(s) eligible for SF19 NNUE upgrade.
                </span>
                <button
                  type="button"
                  onClick={handleUpgradeLegacy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink"
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  <span>Upgrade Legacy ({outdatedGames.length})</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Expandable Paginated Game Picker */}
      {showPicker && (
        <section className="bg-surface border border-edge rounded-2xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={pickerSearch}
                onChange={(e) => {
                  setPickerSearch(e.target.value);
                  setPickerPage(1);
                }}
                placeholder="Search saved games by player or opening..."
                className="w-full pl-9 pr-3 py-2 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink placeholder:text-ink-muted"
              />
            </div>
            <select
              value={pickerFilter}
              onChange={(e) => {
                setPickerFilter(e.target.value as 'all' | 'unreviewed' | 'outdated');
                setPickerPage(1);
              }}
              aria-label="Filter selectable games"
              className="px-3 py-2 min-h-[44px] rounded-xl bg-app border border-edge text-xs sm:text-sm text-ink"
            >
              <option value="all">All ({games.length})</option>
              <option value="unreviewed">Unanalysed</option>
              <option value="outdated">Legacy Engine ({outdatedGames.length})</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => handleQuickPick('recent_10')}
              className="px-3 py-1.5 min-h-[36px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-ink"
            >
              Latest 10
            </button>
            <button
              type="button"
              onClick={() => handleQuickPick('recent_25')}
              className="px-3 py-1.5 min-h-[36px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-ink"
            >
              Latest 25
            </button>
            <button
              type="button"
              onClick={() => handleQuickPick('unreviewed')}
              className="px-3 py-1.5 min-h-[36px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-ink"
            >
              Unanalysed
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => handleQuickPick('clear')}
                className="px-3 py-1.5 min-h-[36px] rounded-lg text-ink-muted hover:text-ink"
              >
                Clear ({selectedIds.size})
              </button>
            )}
          </div>

          {filteredPickerGames.length === 0 ? (
            <div className="p-6 text-center text-sm text-ink-muted bg-app border border-edge rounded-xl">
              {games.length === 0
                ? 'No saved games found. Import games from Chess.com, Lichess, or PGN first.'
                : 'No games match your search.'}
            </div>
          ) : (
            <div className="divide-y divide-edge border border-edge rounded-xl bg-app overflow-hidden">
              {visiblePickerGames.map((g) => {
                const checked = selectedIds.has(g.id);
                const res = resultsMap.get(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() =>
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(g.id)) next.delete(g.id);
                        else next.add(g.id);
                        return next;
                      })
                    }
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 min-h-[48px] text-left transition-colors ${
                      checked ? 'bg-surface-selected/40' : 'hover:bg-surface-hover'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-accent shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-ink-muted shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-ink truncate">
                        {g.white} vs {g.black}
                      </div>
                      <div className="text-xs text-ink-muted truncate tabular-nums">
                        {g.date} · {g.result} · {g.timeControlDisplay || g.timeClass}
                      </div>
                    </div>
                    {res && (
                      <span className="text-xs text-accent font-medium tabular-nums shrink-0">
                        {AccuracyService.formatAccuracy(res.whiteAccuracy, '—')} /{' '}
                        {AccuracyService.formatAccuracy(res.blackAccuracy, '—')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {pickerTotalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-ink-muted pt-1">
              <span className="tabular-nums">
                Page {safePickerPage}/{pickerTotalPages} ({filteredPickerGames.length} games)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePickerPage <= 1}
                  onClick={() => setPickerPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous games page"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-edge bg-app disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={safePickerPage >= pickerTotalPages}
                  onClick={() => setPickerPage((p) => Math.min(pickerTotalPages, p + 1))}
                  aria-label="Next games page"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-edge bg-app disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Past / Active Analysis Sessions History */}
      {sessions.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-2 px-1">
            <History className="w-4 h-4 text-ink-muted" />
            <span>Saved Batch Sessions</span>
          </h2>
          <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
            {sessions.slice(0, 8).map((s) => {
              const pct =
                s.gameIds.length > 0
                  ? Math.round((s.completedGameIds.length / s.gameIds.length) * 100)
                  : 0;
              return (
                <Link
                  key={s.id}
                  to={buildBatchSubRoute(s.id, 'overview')}
                  className="flex items-center justify-between gap-3 px-4 py-3 min-h-[56px] hover:bg-surface-hover transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <Cpu className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span className="text-sm font-semibold text-ink truncate">{s.title}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-surface-subtle border border-edge text-ink-secondary uppercase shrink-0">
                        {s.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-ink-muted tabular-nums">
                      <span>
                        {s.completedGameIds.length}/{s.gameIds.length} ({pct}%)
                      </span>
                      {s.player && <span>· {s.player}</span>}
                      {typeof s.runningAverageAccuracy === 'number' && (
                        <span className="text-ink-secondary font-medium">
                          · {AccuracyService.formatAccuracy(s.runningAverageAccuracy, '—')}
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
