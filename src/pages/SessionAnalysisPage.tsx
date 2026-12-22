import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Pause,
  Play,
  Square,
  XCircle,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import { AnalysisSession, DeviceCapabilities } from '../types/chess';
import { PlayerIdentity, RadarDimensionKey } from '../types/playerIntelligence';
import { sessionManager } from '../analysis/sessionManager';
import { storageService } from '../storage/indexedDb';
import { DeviceMonitor } from '../services/deviceMonitor';
import {
  deriveBatchRoster,
  computePersonalBatchMetrics,
  attachCompletionCountsToOpponents,
  PersonalPlayerScope,
} from '../chess/personalBatchSelector';
import { formatPlayedMoveNotation } from '../chess/openings';
import { buildBatchSubRoute } from '../utils/routes';
import { BatchReportDashboard } from '../components/BatchIntelligence/BatchReportDashboard';
import {
  BatchAbilitiesView,
  BatchAbilityDetailView,
  BatchDiagnosticsView,
  BatchGamesView,
  BatchMovesView,
  BatchOpponentsView,
} from '../components/BatchIntelligence/BatchDetailViews';

export type SessionViewMode =
  | 'overview'
  | 'games'
  | 'opponents'
  | 'abilities'
  | 'ability_detail'
  | 'moves'
  | 'diagnostics';

function formatReliableEta(session: AnalysisSession): string | null {
  if (session.status !== 'running') return null;
  const remaining = Math.max(0, session.gameIds.length - session.completedGameIds.length);
  if (remaining === 0) return null;

  const stats = session.workerStats;
  const measured = stats?.estimatedSecondsRemaining;
  const gpm = stats?.gamesPerMinute;
  const samples = stats?.observedSamples ?? session.completedGameIds.length;
  const seconds = measured ?? (gpm && gpm > 0 && samples >= 2 ? (remaining * 60) / gpm : null);
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return null;
  const totalSec = Math.max(1, Math.ceil(seconds));
  if (totalSec >= 3600) {
    const minutes = Math.round(totalSec / 60);
    return `~${Math.floor(minutes / 60)}h ${minutes % 60}m left`;
  }
  if (totalSec < 60) return `~${totalSec}s left`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `~${mins}m ${secs}s left` : `~${mins}m left`;
}

export const SessionAnalysisPage: React.FC<{ activeView?: SessionViewMode }> = ({
  activeView = 'overview',
}) => {
  const { sessionId, dimensionKey } = useParams<{
    sessionId: string;
    dimensionKey?: string;
  }>();
  const navigate = useNavigate();

  const [session, setSession] = useState<AnalysisSession | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [identities, setIdentities] = useState<PlayerIdentity[]>([]);
  const [capabilities, setCapabilities] = useState<DeviceCapabilities | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  // User-selected temporary focus override inside this session (persisted via session state cleanly)
  const [localScopeOverride, setLocalScopeOverride] = useState<
    PersonalPlayerScope | null | undefined
  >(undefined);

  useEffect(() => {
    storageService
      .getAllPlayerIdentities()
      .then(setIdentities)
      .catch(() => {});
    DeviceMonitor.getDeviceCapabilities()
      .then(setCapabilities)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!sessionId) {
      setNotFound(true);
      return;
    }

    let gotInitial = false;
    const unsub = sessionManager.subscribe(sessionId, (s) => {
      gotInitial = true;
      setSession(s);
      setNotFound(false);
    });

    const timeout = setTimeout(() => {
      if (!gotInitial) {
        sessionManager.getSession(sessionId).then((found) => {
          if (gotInitial) return;
          if (!found) setNotFound(true);
          else setSession(found);
        });
      }
    }, 350);

    return () => {
      unsub();
      clearTimeout(timeout);
    };
  }, [sessionId]);

  const roster = useMemo(() => {
    if (!session) return null;
    const explicitPlayer =
      localScopeOverride === null
        ? undefined
        : localScopeOverride?.username ?? session.player;
    const explicitPlayerId =
      localScopeOverride === null
        ? undefined
        : localScopeOverride?.playerId ?? session.focusPlayerId;
    const explicitPlatform =
      localScopeOverride === null
        ? undefined
        : localScopeOverride?.platform ?? session.focusPlatform ?? session.platform;

    return deriveBatchRoster(session.games, {
      explicitPlayer,
      explicitPlayerId,
      explicitPlatform,
      identities,
    });
  }, [
    session?.games,
    session?.player,
    session?.focusPlayerId,
    session?.focusPlatform,
    session?.platform,
    localScopeOverride,
    identities,
  ]);

  const focusScope: PersonalPlayerScope | null = useMemo(() => {
    if (!session || !roster) return null;
    if (localScopeOverride === null) return null;
    if (localScopeOverride) return localScopeOverride;
    if (roster.focus) {
      return {
        playerId: roster.focus.playerId,
        username: roster.focus.username,
        platform: roster.focus.platform,
        aliases: roster.focus.aliases,
        linkedPlayerIds: roster.focus.linkedPlayerIds,
        strictPlatform: Boolean(session.focusPlatform && session.focusPlatform !== 'mixed'),
      };
    }
    if (session.player) {
      return {
        playerId: session.focusPlayerId,
        username: session.player,
        platform: session.focusPlatform || session.platform,
        strictPlatform: Boolean(session.focusPlatform && session.focusPlatform !== 'mixed'),
      };
    }
    return null;
  }, [session, roster, localScopeOverride]);

  const completedKey = session ? session.completedGameIds.join(',') : '';
  const personalStats = useMemo(() => {
    if (!session || !roster) return null;
    return computePersonalBatchMetrics({
      games: roster.dedupedGames,
      resultsMap: session.completedResults,
      scope: focusScope,
      weightMode: session.weightMode || 'game',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedKey, session?.games.length, session?.weightMode, focusScope?.playerId, focusScope?.username]);

  const eligibleOpponents = useMemo(() => {
    if (!session || !roster) return [];
    return attachCompletionCountsToOpponents(roster.eligibleOpponents, session.completedResults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, completedKey]);

  if (notFound) {
    return (
      <div className="max-w-lg mx-auto px-4 py-12 text-center space-y-4">
        <AlertCircle className="w-10 h-10 text-danger mx-auto" />
        <h1 className="text-xl font-bold text-ink">Batch Session Not Found</h1>
        <p className="text-sm text-ink-secondary">
          This session may have been deleted or cleared from IndexedDB.
        </p>
        <Link
          to="/analysis"
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-accent text-accent-fg text-sm font-semibold"
        >
          Back to Batch Analysis
        </Link>
      </div>
    );
  }

  if (!session || !roster || !personalStats) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10 text-center text-sm text-ink-muted">
        Loading batch session...
      </div>
    );
  }

  const handlePause = () => sessionManager.pauseSession(session.id);
  const handleResume = () => sessionManager.startSession(session.id);
  const handleStopAfterCurrent = () => sessionManager.stopAfterCurrentGame(session.id);
  const handleCancel = async () => {
    await sessionManager.cancelSession(session.id);
    setConfirmCancel(false);
  };
  const handleRetryFailed = () => sessionManager.startSession(session.id);
  const handleSkipCurrent = () => sessionManager.cancelCurrentSearch(session.id);
  const handleRestart = async () => {
    await sessionManager.restartSession(session.id);
  };

  // Dispatch Typed Detail Views cleanly
  if (activeView === 'games') {
    return <BatchGamesView session={session} personalStats={personalStats} roster={roster} />;
  }
  if (activeView === 'opponents') {
    return (
      <BatchOpponentsView
        session={session}
        roster={roster}
        eligibleOpponents={eligibleOpponents}
        focusScope={focusScope}
      />
    );
  }
  if (activeView === 'abilities') {
    return <BatchAbilitiesView session={session} focusScope={focusScope} roster={roster} />;
  }
  if (activeView === 'ability_detail' && dimensionKey) {
    return (
      <BatchAbilityDetailView
        session={session}
        dimensionKey={dimensionKey as RadarDimensionKey}
        focusScope={focusScope}
        roster={roster}
      />
    );
  }
  if (activeView === 'moves') {
    return <BatchMovesView session={session} personalStats={personalStats} roster={roster} />;
  }
  if (activeView === 'diagnostics') {
    return (
      <BatchDiagnosticsView
        session={session}
        capabilities={capabilities}
        onRetryFailed={handleRetryFailed}
        onSkipCurrent={handleSkipCurrent}
      />
    );
  }

  // Overview screen (`/analysis/session/:sessionId`)
  // Exact 1..6 mobile first-viewport order + bounded desktop layout
  const totalCount = session.gameIds.length;
  const completedCount = session.completedGameIds.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const failedCount = session.failedGameIds?.length || 0;
  const etaText = formatReliableEta(session);
  const isRunning = session.status === 'running';
  const isPausedLike =
    session.status === 'paused' ||
    session.status === 'stopped' ||
    session.status === 'pending' ||
    session.status === 'error';
  const hasRemaining = completedCount < totalCount;

  const platformDisplay =
    (focusScope?.platform || session.platform) === 'chesscom'
      ? 'Chess.com'
      : (focusScope?.platform || session.platform) === 'lichess'
        ? 'Lichess'
        : 'PGN';

  const statusBadgeText =
    session.status === 'running' && session.stopAfterCurrent
      ? 'Finishing Active'
      : session.status === 'running'
        ? 'Running'
        : session.status === 'paused'
          ? 'Paused'
          : session.status === 'stopped'
            ? 'Finishing Active'
            : session.status === 'completed'
              ? 'Completed'
              : session.status === 'cancelled'
                ? 'Cancelled'
                : session.status === 'error'
                  ? 'Interrupted'
                  : 'Ready';

  // Phase 11.2: Strict Move-Only Processing UI while running (even when only 1 worker remains).
  // Completely unmounts BatchReportDashboard, RadarChart, ChessBoard, and all technical telemetry.
  if (isRunning && activeView === 'overview') {
    const activeSlots = session.workerStats?.activeWorkers || [];
    return (
      <div className="max-w-xl mx-auto px-4 py-8 sm:py-12 space-y-5" data-testid="move-only-processing-screen">
        <section className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-ink">Analysing Games</h1>
              <p className="text-sm text-ink-secondary tabular-nums mt-0.5" data-testid="processing-completed-count">
                {completedCount} / {totalCount} completed
              </p>
            </div>
            <span
              data-testid="session-status-badge"
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wide border bg-surface-selected border-accent/40 text-accent shrink-0"
            >
              {statusBadgeText}
            </span>
          </div>

          <div
            className="divide-y divide-edge border border-edge rounded-xl bg-app overflow-hidden"
            data-testid="active-worker-move-rows"
          >
            {activeSlots.length === 0 ? (
              <div className="px-4 py-3.5 text-sm text-ink-muted">Preparing analysis workers…</div>
            ) : (
              activeSlots.map((slot) => {
                const moveLabel = slot.moveSan
                  ? formatPlayedMoveNotation(
                      slot.moveNumber ?? Math.floor(Math.max(0, slot.currentPly - 1) / 2) + 1,
                      slot.turn || (slot.currentPly % 2 === 1 ? 'w' : 'b'),
                      slot.moveSan
                    )
                  : 'Starting…';
                return (
                  <div
                    key={slot.workerIndex}
                    data-testid={`worker-row-${slot.workerIndex}`}
                    data-game-id={slot.gameId}
                    data-attempt={slot.attempt}
                    className="flex items-center justify-between gap-4 px-4 py-3 min-h-[48px]"
                  >
                    <span className="text-sm font-medium text-ink truncate">{slot.gameTitle}</span>
                    <span className="font-mono text-sm font-bold text-accent tabular-nums shrink-0">
                      {moveLabel}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div className="space-y-2">
            <div className="w-full h-2.5 bg-app rounded-full overflow-hidden border border-edge">
              <div
                className="h-full bg-accent transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-ink-secondary tabular-nums">
              <span>{progressPct}%</span>
              <span>{etaText || 'Calculating remaining time…'}</span>
            </div>
          </div>

          {session.error && (
            <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-xs text-danger">
              {session.error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handlePause}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-sm font-semibold text-ink cursor-pointer"
            >
              <Pause className="w-4 h-4" />
              <span>Pause</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-danger/10 border border-danger/30 hover:bg-danger/20 text-sm font-semibold text-danger cursor-pointer"
            >
              <Square className="w-4 h-4" />
              <span>Stop</span>
            </button>
          </div>

          {confirmCancel && (
            <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-ink font-medium">
                Stop batch? Your {completedCount} completed analysis results will be preserved.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg bg-surface border border-edge text-ink cursor-pointer"
                >
                  Keep Running
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg bg-danger text-white font-semibold cursor-pointer"
                >
                  Confirm Stop
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-1 border-t border-edge text-xs">
            <Link to={buildBatchSubRoute(session.id, 'games')} className="text-ink-muted hover:text-ink">
              Completed games ({completedCount})
            </Link>
            <Link to={buildBatchSubRoute(session.id, 'diagnostics')} className="text-ink-muted hover:text-ink">
              Diagnostics
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-4 space-y-4">
      {/* 1 & 2 & 3 & 5 Compact First-Screen Header Card (fits cleanly in 360x800 & 390x844 alongside Personal Accuracy) */}
      <section className="bg-surface border border-edge rounded-2xl p-4 space-y-3">
        {/* 1. Back, Batch Analysis & Small Status Label */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/analysis')}
              aria-label="Back to Batch Setup"
              className="hidden md:inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-ink shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-base sm:text-lg font-bold text-ink truncate">
              Batch Analysis
            </h1>
          </div>
          <span
            data-testid="session-status-badge"
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wide border shrink-0 ${
              isRunning
                ? 'bg-surface-selected border-accent/40 text-accent'
                : session.status === 'completed'
                  ? 'bg-surface-selected border-accent/30 text-accent'
                  : session.status === 'error' || session.status === 'cancelled'
                    ? 'bg-danger/10 border-danger/30 text-danger'
                    : 'bg-surface-subtle border-edge text-ink-secondary'
            }`}
          >
            {statusBadgeText}
          </span>
        </div>

        {/* 2. Focus Username, Platform & Selected Game Count */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
          <div className="font-semibold text-ink text-sm sm:text-base truncate">
            {focusScope ? focusScope.username : 'Neutral Match / Mixed Batch'}
          </div>
          <div className="flex items-center gap-2 tabular-nums">
            <span className="px-2 py-0.5 rounded bg-surface-subtle border border-edge">
              {platformDisplay}
            </span>
            <span className="font-medium text-ink">
              {totalCount} game{totalCount === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {focusScope && completedCount>0 && (
          <Link className="text-xs font-semibold text-accent hover:underline"
            to={'/coach?' + new URLSearchParams({
              player: focusScope.username,
              platform: (focusScope.platform === 'local' || focusScope.platform === 'mixed'
                ? undefined : focusScope.platform) || session.games.find(g =>
                  [g.white, g.black].some(n => n.trim().toLowerCase() === focusScope.username.trim().toLowerCase())
                )?.platform || session.platform || 'pgn_upload',
            })}>
            Acharya Hari · Personal training →
          </Link>
        )}

        {/* 3. Single Progress Bar, Completed / Total, Percentage & Reliable Measured ETA */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
            <span className="font-semibold text-ink">
              {completedCount}/{totalCount} Completed
            </span>
            <div className="flex items-center gap-2 text-ink-secondary">
              {etaText && <span>{etaText}</span>}
              <span className="font-bold text-ink">{progressPct}%</span>
            </div>
          </div>
          <div className="w-full h-2.5 bg-app rounded-full overflow-hidden border border-edge">
            <div
              className="h-full bg-accent transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {failedCount > 0 && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-danger/10 border border-danger/30 text-xs">
            <span className="text-danger font-medium">
              {failedCount} game{failedCount === 1 ? '' : 's'} failed during search
            </span>
            <button
              type="button"
              onClick={handleRetryFailed}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-danger text-white font-semibold"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Retry Failed</span>
            </button>
          </div>
        )}

        {session.error && (
          <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-xs text-danger">
            {session.error}
          </div>
        )}

        {/* 5. Primary Controls: Pause/Resume & Explicit Stop/Cancel */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {isRunning && (
            <>
              <button
                type="button"
                onClick={handlePause}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-sm font-semibold text-ink cursor-pointer"
              >
                <Pause className="w-4 h-4" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={handleStopAfterCurrent}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-xs sm:text-sm font-medium text-ink-secondary cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Finish Active Games</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-danger/10 border border-danger/30 hover:bg-danger/20 text-xs sm:text-sm font-semibold text-danger cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>Cancel</span>
              </button>
            </>
          )}

          {isPausedLike && hasRemaining && (
            <>
              <button
                type="button"
                onClick={handleResume}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-bold cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-danger/10 border border-danger/30 hover:bg-danger/20 text-sm font-semibold text-danger cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>Cancel</span>
              </button>
            </>
          )}

          {(session.status === 'completed' || session.status === 'cancelled') && (
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-xs sm:text-sm font-medium text-ink-secondary cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Re-run Batch</span>
            </button>
          )}
        </div>

        {confirmCancel && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-ink font-medium">
              Cancel remaining queue? Your {completedCount} completed analysis results will be preserved.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                className="px-3 py-1.5 min-h-[36px] rounded-lg bg-surface border border-edge text-ink"
              >
                Keep Running
              </button>
              <button
                type="button"
                onClick={handleCancel}
                className="px-3 py-1.5 min-h-[36px] rounded-lg bg-danger text-white font-semibold"
              >
                Confirm Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4 & 6 Immediate Personal Statistics + Navigation Rows + Desktop 2-Column Workspace */}
      <BatchReportDashboard
        session={session}
        roster={roster}
        personalStats={personalStats}
        focusScope={focusScope}
        identities={identities}
        onSelectFocusPlayer={(nextScope) => setLocalScopeOverride(nextScope)}
      />
    </div>
  );
};
