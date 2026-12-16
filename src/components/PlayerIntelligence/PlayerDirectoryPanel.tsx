import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Download,
  GitMerge,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Star,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { GameMetadata, TimeClass } from '../../types/chess';
import {
  PlayerIdentity,
  SynchronizationCheckpoint,
  SyncImportPreset,
} from '../../types/playerIntelligence';
import { IncrementalSyncResult, IncrementalSyncService } from '../../services/incrementalSyncService';
import { PlayerIdentityService } from '../../services/playerIdentityService';
import { storageService } from '../../storage/indexedDb';
import { analysisQueue } from '../../analysis/analysisQueue';

interface PlayerDirectoryPanelProps {
  players: PlayerIdentity[];
  activePlayerId: string;
  selectedUsername: string;
  queueStatus: ReturnType<typeof analysisQueue.getStatus>;
  onSelectPlayer: (identity: PlayerIdentity) => void;
  onDirectoryChanged: (selectPlayerId?: string) => Promise<void>;
  onExportCsv: () => void;
  onExportJson: () => void;
}

export const PlayerDirectoryPanel: React.FC<PlayerDirectoryPanelProps> = ({
  players,
  activePlayerId,
  selectedUsername,
  queueStatus,
  onSelectPlayer,
  onDirectoryChanged,
  onExportCsv,
  onExportJson,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterFollowedOnly, setFilterFollowedOnly] = useState(false);

  // Sync / Add player state
  const [syncPlatform, setSyncPlatform] = useState<'chesscom' | 'lichess' | 'local'>('chesscom');
  const [syncUsername, setSyncUsername] = useState(selectedUsername || 'hariacharyakhatri');
  const [syncPreset, setSyncPreset] = useState<SyncImportPreset>('latest_10');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timeClassFilter, setTimeClassFilter] = useState<TimeClass | 'all'>('all');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<IncrementalSyncResult | null>(null);
  const [pendingQueueGames, setPendingQueueGames] = useState<GameMetadata[]>([]);
  const [checkpoint, setCheckpoint] = useState<SynchronizationCheckpoint | null>(null);

  // Account linking / alias / duplicate merge preview UI
  const [linkTargetId, setLinkTargetId] = useState('');
  const [aliasInput, setAliasInput] = useState('');
  const [dismissedPairs, setDismissedPairs] = useState<Set<string>>(new Set());
  const [mergePreviewPair, setMergePreviewPair] = useState<{
    primary: PlayerIdentity;
    duplicate: PlayerIdentity;
    reason: string;
    combinedImportedCount: number;
    combinedAnalysedCount: number;
    aliasesToAdd: string[];
    overlappingGameIds: string[];
  } | null>(null);
  const [mergeNotice, setMergeNotice] = useState('');

  const duplicateSuggestions = useMemo(() => {
    return PlayerIdentityService.suggestPossibleDuplicates(players).filter((s) => {
      const key = [s.primary.playerId, s.duplicate.playerId].sort().join('|');
      return !dismissedPairs.has(key);
    });
  }, [players, dismissedPairs]);

  const filteredPlayers = players.filter((p) => {
    if (filterFollowedOnly && !p.followed && !p.bookmarked) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.username.toLowerCase().includes(q) ||
      (p.displayName || '').toLowerCase().includes(q) ||
      p.platform.toLowerCase().includes(q) ||
      p.usernameHistory.some((h) => h.toLowerCase().includes(q))
    );
  });

  const activeIdentity = players.find((p) => p.playerId === activePlayerId);

  const handleSync = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = syncUsername.trim();
    if (!trimmed) return;

    setSyncError(null);
    setIsSyncing(true);
    try {
      if (syncPlatform === 'local') {
        const created = await PlayerIdentityService.resolveOrCreateIdentity({
          platform: 'local',
          username: trimmed,
        });
        await onDirectoryChanged(created.playerId);
        setSyncResult(null);
        setPendingQueueGames([]);
        setIsSyncing(false);
        return;
      }

      const res = await IncrementalSyncService.synchronizePlayer(syncPlatform, trimmed, {
        preset: syncPreset,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        timeClasses: timeClassFilter !== 'all' ? [timeClassFilter] : undefined,
      });
      setSyncResult(res);
      setPendingQueueGames(res.unanalysedGamesToQueue);
      setCheckpoint(res.checkpoint);
      await onDirectoryChanged(res.identity.playerId);
    } catch (err: any) {
      setSyncError(err?.message || 'Profile synchronization failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleToggleFollow = async (p: PlayerIdentity) => {
    await storageService.savePlayerIdentity({ ...p, followed: !p.followed });
    await onDirectoryChanged(p.playerId);
  };

  const handleToggleBookmark = async (p: PlayerIdentity) => {
    await storageService.savePlayerIdentity({ ...p, bookmarked: !p.bookmarked });
    await onDirectoryChanged(p.playerId);
  };

  const handleLinkAccount = async () => {
    if (!activeIdentity || !linkTargetId || linkTargetId === activeIdentity.playerId) return;
    await PlayerIdentityService.linkAccounts(activeIdentity.playerId, linkTargetId);
    setLinkTargetId('');
    await onDirectoryChanged(activeIdentity.playerId);
  };

  const handleAddAlias = async () => {
    if (!activeIdentity || !aliasInput.trim()) return;
    await PlayerIdentityService.recordUsernameRename(activeIdentity.playerId, aliasInput.trim());
    setAliasInput('');
    await onDirectoryChanged(activeIdentity.playerId);
  };

  const handleOpenMergePreview = async (primary: PlayerIdentity, duplicate: PlayerIdentity, reason: string) => {
    const [games, summaries] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllGameSummaries(),
    ]);
    const prev = PlayerIdentityService.previewMergeIdentities(primary, duplicate, games, summaries);
    setMergePreviewPair({ primary, duplicate, reason, ...prev });
  };

  const handleConfirmSafeMerge = async () => {
    if (!mergePreviewPair) return;
    const merged = await PlayerIdentityService.mergeIdentitiesSafely(
      mergePreviewPair.primary.playerId,
      mergePreviewPair.duplicate.playerId
    );
    if (merged) {
      setMergeNotice(
        `Safely merged "${mergePreviewPair.duplicate.username}" into "${merged.username}" (${merged.analysedGameCount}/${merged.importedGameCount} analysed).`
      );
      setMergePreviewPair(null);
      await onDirectoryChanged(merged.playerId);
    }
  };

  const handleQueueUnanalysed = async () => {
    if (pendingQueueGames.length === 0) return;
    const settings = await storageService.getSettings();
    analysisQueue.clear();
    analysisQueue.addGames(pendingQueueGames);
    if (checkpoint) {
      const next: SynchronizationCheckpoint = { ...checkpoint, status: 'running' };
      await storageService.saveSyncCheckpoint(next);
      setCheckpoint(next);
    }
    void analysisQueue.start(settings).then(async () => {
      await onDirectoryChanged(activePlayerId);
    });
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-emerald-400" />
            <span>Permanent Player Directory &amp; Incremental Sync</span>
          </h2>
          <p className="text-xs text-slate-400">
            Accounts stay separated by platform IDs until you manually link them. Sync only queues unanalysed games.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 font-semibold cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            <span>Export Profile JSON</span>
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 font-semibold cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" />
            <span>Export Career CSV</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Directory List */}
        <div className="lg:col-span-5 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search player or platform..."
                aria-label="Search player directory"
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
              />
            </div>
            <button
              type="button"
              onClick={() => setFilterFollowedOnly(!filterFollowedOnly)}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                filterFollowedOnly
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              Followed
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {filteredPlayers.length === 0 ? (
              <div className="p-3 text-xs text-slate-500 bg-slate-950 rounded-xl border border-slate-800">
                No matching profiles yet. Sync a Chess.com/Lichess username or import games.
              </div>
            ) : (
              filteredPlayers.map((p) => {
                const isActive = p.playerId === activePlayerId;
                return (
                  <div
                    key={p.playerId}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                      isActive
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPlayer(p)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        {p.title && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold">
                            {p.title}
                          </span>
                        )}
                        <span className="font-bold text-xs text-white truncate">{p.username}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[9px] uppercase">
                          {p.platform}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                        {p.analysedGameCount}/{p.importedGameCount} analysed
                        {p.usernameHistory.length > 0 ? ` • prev: ${p.usernameHistory.join(', ')}` : ''}
                        {p.linkedPlayerIds && p.linkedPlayerIds.length > 0
                          ? ` • ${p.linkedPlayerIds.length} linked`
                          : ''}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleFollow(p)}
                        title={p.followed ? 'Unfollow' : 'Follow player'}
                        className={`p-1 rounded cursor-pointer ${
                          p.followed ? 'text-amber-400' : 'text-slate-600 hover:text-slate-300'
                        }`}
                      >
                        <Star className="h-3.5 w-3.5" fill={p.followed ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleBookmark(p)}
                        title={p.bookmarked ? 'Remove bookmark' : 'Bookmark player'}
                        className={`p-1 rounded cursor-pointer ${
                          p.bookmarked ? 'text-emerald-400' : 'text-slate-600 hover:text-slate-300'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" fill={p.bookmarked ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Incremental Sync & Account Linking Form */}
        <div className="lg:col-span-7 space-y-3 bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 text-xs">
          <form onSubmit={handleSync} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                value={syncPlatform}
                onChange={(e) => setSyncPlatform(e.target.value as any)}
                aria-label="Sync platform"
                className="px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
              >
                <option value="chesscom">Chess.com</option>
                <option value="lichess">Lichess</option>
                <option value="local">Local / Manual Profile</option>
              </select>

              <input
                type="text"
                value={syncUsername}
                onChange={(e) => setSyncUsername(e.target.value)}
                placeholder="Username (e.g. hariacharyakhatri)"
                aria-label="Sync username"
                className="sm:col-span-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
              />

              <select
                value={syncPreset}
                onChange={(e) => setSyncPreset(e.target.value as SyncImportPreset)}
                aria-label="Sync import preset"
                className="px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
              >
                <option value="latest_10">Latest 10</option>
                <option value="latest_50">Latest 50</option>
                <option value="latest_100">Latest 100</option>
                <option value="latest_500">Latest 500</option>
                <option value="since_last_sync">New Since Last Sync</option>
                <option value="full_history">Entire Available History</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Date from"
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label="Date to"
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300"
              />
              <select
                value={timeClassFilter}
                onChange={(e) => setTimeClassFilter(e.target.value as any)}
                aria-label="Format filter"
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300"
              >
                <option value="all">All Formats</option>
                <option value="bullet">Bullet</option>
                <option value="blitz">Blitz</option>
                <option value="rapid">Rapid</option>
                <option value="classical">Classical</option>
              </select>

              <button
                type="submit"
                disabled={isSyncing}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing...' : 'Sync Profile'}</span>
              </button>
            </div>
          </form>

          {syncError && (
            <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs">
              {syncError}
            </div>
          )}

          {syncResult && (
            <div className="p-3 rounded-xl bg-slate-900 border border-emerald-500/30 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  Synced {syncResult.identity.username} ({syncResult.identity.platform})
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  Fetched: {syncResult.fetchedCount} • New: {syncResult.newlySavedCount} • Existing:{' '}
                  {syncResult.skippedDuplicates} • Already Analysed: {syncResult.alreadyAnalysedCount}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {pendingQueueGames.length > 0 && (
                  <button
                    type="button"
                    onClick={handleQueueUnanalysed}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Analyse {pendingQueueGames.length} Unanalysed Game(s)</span>
                  </button>
                )}

                {queueStatus.isRunning && !queueStatus.isPaused && (
                  <>
                    <button
                      type="button"
                      onClick={() => analysisQueue.pause()}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      <span>Pause Queue</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => analysisQueue.cancel()}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Cancel Queue</span>
                    </button>
                  </>
                )}

                {queueStatus.isPaused && (
                  <button
                    type="button"
                    onClick={async () => {
                      const s = await storageService.getSettings();
                      void analysisQueue.start(s);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Resume Queue</span>
                  </button>
                )}
              </div>

              {queueStatus.totalCount > 0 && (() => {
                const items = analysisQueue.getItems();
                const failed = items.filter((i) => i.status === 'failed').length;
                const remaining = items.filter((i) => i.status === 'queued' || i.status === 'running').length;
                return (
                  <div className="text-[11px] font-mono text-slate-300 pt-1">
                    Queue Status: {queueStatus.completedCount} / {queueStatus.totalCount} done • {failed} failed • {remaining} remaining
                    {queueStatus.currentItem ? ` (${queueStatus.currentItem.progress}% on ${queueStatus.currentItem.game.white} vs ${queueStatus.currentItem.game.black})` : ''}
                  </div>
                );
              })()}
            </div>
          )}

          {/* Account Linking & Username Rename History */}
          {activeIdentity && (
            <div className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <select
                  value={linkTargetId}
                  onChange={(e) => setLinkTargetId(e.target.value)}
                  className="flex-1 px-2 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-300"
                >
                  <option value="">Link another verified account...</option>
                  {players
                    .filter((p) => p.playerId !== activeIdentity.playerId)
                    .map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.username} ({p.platform})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={handleLinkAccount}
                  disabled={!linkTargetId}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-semibold cursor-pointer"
                >
                  Link
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={aliasInput}
                  onChange={(e) => setAliasInput(e.target.value)}
                  placeholder="Record username change..."
                  className="flex-1 px-2 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-200"
                />
                <button
                  type="button"
                  onClick={handleAddAlias}
                  disabled={!aliasInput.trim()}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-semibold cursor-pointer"
                >
                  Save Alias
                </button>
              </div>
            </div>
          )}

          {/* Suggested Possible Duplicate Profiles (Explicit Review — Never Auto-Merged) */}
          {duplicateSuggestions.length > 0 && (
            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Suggested Potential Duplicate Identities ({duplicateSuggestions.length})</span>
              </div>
              <div className="space-y-1.5">
                {duplicateSuggestions.slice(0, 3).map((s) => {
                  const pairKey = [s.primary.playerId, s.duplicate.playerId].sort().join('|');
                  return (
                    <div
                      key={pairKey}
                      className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="text-slate-200">
                        <strong>{s.primary.username}</strong> ({s.primary.analysedGameCount}/{s.primary.importedGameCount}) ↔{' '}
                        <strong>{s.duplicate.username}</strong> ({s.duplicate.analysedGameCount}/{s.duplicate.importedGameCount})
                        <span className="text-slate-400 block text-[10px]">{s.reason}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenMergePreview(s.primary, s.duplicate, s.reason)}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <GitMerge className="h-3 w-3" />
                          <span>Merge Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDismissedPairs((prev) => new Set([...prev, pairKey]))
                          }
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                        >
                          Keep Separate
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {mergePreviewPair && (
            <div className="p-3 rounded-xl bg-slate-900 border border-emerald-500/40 space-y-2 text-[11px]">
              <div className="font-bold text-white flex items-center justify-between">
                <span>Safe Merge Preview: Keep "{mergePreviewPair.primary.username}"</span>
                <button
                  type="button"
                  onClick={() => setMergePreviewPair(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-slate-300">
                Reason: {mergePreviewPair.reason}. Combined unique total:{' '}
                <strong className="text-emerald-300">
                  {mergePreviewPair.combinedAnalysedCount}/{mergePreviewPair.combinedImportedCount} analysed games
                </strong>
                {mergePreviewPair.overlappingGameIds.length > 0
                  ? ` (${mergePreviewPair.overlappingGameIds.length} overlapping IDs deduplicated)`
                  : ''}
                .
                {mergePreviewPair.aliasesToAdd.length > 0
                  ? ` Preserves aliases: ${mergePreviewPair.aliasesToAdd.join(', ')}.`
                  : ''}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmSafeMerge}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                >
                  Confirm Safe Merge
                </button>
                <button
                  type="button"
                  onClick={() => setMergePreviewPair(null)}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {mergeNotice && (
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px]">
              {mergeNotice}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
