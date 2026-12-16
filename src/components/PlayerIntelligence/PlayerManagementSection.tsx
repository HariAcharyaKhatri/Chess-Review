import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Download,
  GitMerge,
  HardDrive,
  Link2,
  Play,
  RefreshCw,
  Star,
} from 'lucide-react';
import { GameMetadata, TimeClass } from '../../types/chess';
import { PlayerIdentity, SyncImportPreset } from '../../types/playerIntelligence';
import { IncrementalSyncResult, IncrementalSyncService } from '../../services/incrementalSyncService';
import { PlayerIdentityService } from '../../services/playerIdentityService';
import { storageService } from '../../storage/indexedDb';
import { buildAnalysisRoute } from '../../utils/routes';

interface PlayerManagementSectionProps {
  identity?: PlayerIdentity;
  playerName: string;
  allPlayers: PlayerIdentity[];
  games: GameMetadata[];
  activeLinkedUsernames: string[];
  onRefresh: () => Promise<void>;
  onSaveSnapshot: () => Promise<void>;
  onFreeRawPgns: () => Promise<void>;
  onExportJson: () => Promise<void>;
  onExportCsv: () => void;
  snapshotNotice?: string;
}

export const PlayerManagementSection: React.FC<PlayerManagementSectionProps> = ({
  identity,
  playerName,
  allPlayers,
  activeLinkedUsernames,
  onRefresh,
  onSaveSnapshot,
  onFreeRawPgns,
  onExportJson,
  onExportCsv,
  snapshotNotice,
}) => {
  const defaultPlatform =
    identity?.platform === 'chesscom' || identity?.platform === 'lichess' ? identity.platform : 'chesscom';
  const [syncPlatform, setSyncPlatform] = useState<'chesscom' | 'lichess'>(defaultPlatform);
  const [syncUsername, setSyncUsername] = useState(identity?.username || playerName);
  const [syncPreset, setSyncPreset] = useState<SyncImportPreset>('latest_10');
  const [dateFrom, setDateFrom] = useState('');
  const [timeClassFilter, setTimeClassFilter] = useState<TimeClass | 'all'>('all');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<IncrementalSyncResult | null>(null);
  const [pendingQueueGames, setPendingQueueGames] = useState<GameMetadata[]>([]);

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
    const all = PlayerIdentityService.suggestPossibleDuplicates(allPlayers);
    return all.filter((s) => {
      const key = [s.primary.playerId, s.duplicate.playerId].sort().join('|');
      if (dismissedPairs.has(key)) return false;
      if (!identity) return true;
      return (
        s.primary.playerId === identity.playerId ||
        s.duplicate.playerId === identity.playerId
      );
    });
  }, [allPlayers, dismissedPairs, identity]);

  const handleSync = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = syncUsername.trim();
    if (!trimmed) return;

    setSyncError(null);
    setIsSyncing(true);
    try {
      const res = await IncrementalSyncService.synchronizePlayer(syncPlatform, trimmed, {
        preset: syncPreset,
        dateFrom: dateFrom || undefined,
        timeClasses: timeClassFilter !== 'all' ? [timeClassFilter] : undefined,
      });
      setSyncResult(res);
      setPendingQueueGames(res.unanalysedGamesToQueue);
      await onRefresh();
    } catch (err: any) {
      setSyncError(err?.message || 'Profile synchronization failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleLinkAccount = async () => {
    if (!identity || !linkTargetId || identity.playerId === linkTargetId) return;
    await PlayerIdentityService.linkAccounts(identity.playerId, linkTargetId);
    setLinkTargetId('');
    await onRefresh();
  };

  const handleAddAlias = async () => {
    if (!identity || !aliasInput.trim()) return;
    await PlayerIdentityService.recordUsernameRename(identity.playerId, aliasInput.trim());
    setAliasInput('');
    await onRefresh();
  };

  const handleOpenMergePreview = async (
    primary: PlayerIdentity,
    duplicate: PlayerIdentity,
    reason: string
  ) => {
    const [allGames, allSummaries] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllGameSummaries(),
    ]);
    const preview = PlayerIdentityService.previewMergeIdentities(primary, duplicate, allGames, allSummaries);
    setMergePreviewPair({ primary, duplicate, reason, ...preview });
  };

  const handleConfirmMerge = async () => {
    if (!mergePreviewPair) return;
    const merged = await PlayerIdentityService.mergeIdentitiesSafely(
      mergePreviewPair.primary.playerId,
      mergePreviewPair.duplicate.playerId
    );
    if (merged) {
      setMergeNotice(
        `Merged ${mergePreviewPair.duplicate.username} into ${merged.username} (${merged.analysedGameCount} analysed games preserved).`
      );
    }
    setMergePreviewPair(null);
    await onRefresh();
  };

  return (
    <div className="space-y-5" data-testid="player-management-section">
      {/* 1. Incremental Sync */}
      <div className="bg-surface border border-edge rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-ink">Incremental Account Sync</h2>
          <p className="text-xs text-ink-secondary">
            Fetch recent or date-filtered games without duplicating existing entries or overwriting analyses.
          </p>
        </div>

        <form onSubmit={handleSync} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <select
            value={syncPlatform}
            onChange={(e) => setSyncPlatform(e.target.value as 'chesscom' | 'lichess')}
            aria-label="Management sync platform"
            className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
          >
            <option value="chesscom">Chess.com</option>
            <option value="lichess">Lichess</option>
          </select>

          <input
            type="text"
            value={syncUsername}
            onChange={(e) => setSyncUsername(e.target.value)}
            placeholder="Username"
            aria-label="Management sync username"
            className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
          />

          <select
            value={syncPreset}
            onChange={(e) => setSyncPreset(e.target.value as SyncImportPreset)}
            aria-label="Management sync limit"
            className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
          >
            <option value="latest_10">Latest 10 Games</option>
            <option value="latest_50">Latest 50 Games</option>
            <option value="latest_100">Latest 100 Games</option>
            <option value="latest_500">Latest 500 Games</option>
            <option value="since_last_sync">Since Last Sync</option>
            <option value="full_history">All Available</option>
          </select>

          <select
            value={timeClassFilter}
            onChange={(e) => setTimeClassFilter(e.target.value as TimeClass | 'all')}
            aria-label="Management format filter"
            className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
          >
            <option value="all">All Formats</option>
            <option value="bullet">Bullet</option>
            <option value="blitz">Blitz</option>
            <option value="rapid">Rapid</option>
            <option value="classical">Classical</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Sync date from"
            className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
          />

          <button
            type="submit"
            disabled={isSyncing}
            className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Games'}</span>
          </button>
        </form>

        {syncError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
            {syncError}
          </div>
        )}

        {syncResult && (
          <div className="p-3 rounded-xl bg-surface-selected border border-accent/40 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-ink">
              <CheckCircle2 className="h-4 w-4 text-accent" />
              <span>
                Fetched {syncResult.fetchedCount} • Newly Saved {syncResult.newlySavedCount} • Duplicates{' '}
                {syncResult.skippedDuplicates}
              </span>
            </div>
            {pendingQueueGames.length > 0 && (
              <Link
                to={buildAnalysisRoute({ gameIds: pendingQueueGames.map((g) => g.id), source: 'retrieved' })}
                className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-fg font-bold inline-flex items-center gap-1"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Analyse {pendingQueueGames.length} Unanalysed</span>
              </Link>
            )}
          </div>
        )}
      </div>

      {/* 2. Identity Linking, Aliases & Duplicate Suggestions */}
      {identity && (
        <div className="bg-surface border border-edge rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">Identity Linking &amp; Aliases</h2>
              <p className="text-xs text-ink-secondary">
                Accounts stay isolated across platforms until manually linked or merged.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await storageService.savePlayerIdentity({ ...identity, followed: !identity.followed });
                  await onRefresh();
                }}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  identity.followed
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                    : 'bg-surface-raised border-edge text-ink-secondary'
                }`}
              >
                <Star className="h-3.5 w-3.5" fill={identity.followed ? 'currentColor' : 'none'} />
                <span>{identity.followed ? 'Following' : 'Follow'}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await storageService.savePlayerIdentity({ ...identity, bookmarked: !identity.bookmarked });
                  await onRefresh();
                }}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  identity.bookmarked
                    ? 'bg-surface-selected border-accent text-accent'
                    : 'bg-surface-raised border-edge text-ink-secondary'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" fill={identity.bookmarked ? 'currentColor' : 'none'} />
                <span>{identity.bookmarked ? 'Bookmarked' : 'Bookmark'}</span>
              </button>
            </div>
          </div>

          <div className="text-xs text-ink-secondary">
            Combined identity names in scope:{' '}
            <span className="font-mono text-ink">{activeLinkedUsernames.join(', ')}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="flex gap-2">
              <select
                value={linkTargetId}
                onChange={(e) => setLinkTargetId(e.target.value)}
                aria-label="Select account to link"
                className="flex-1 px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
              >
                <option value="">Link another verified account...</option>
                {allPlayers
                  .filter((p) => p.playerId !== identity.playerId)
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
                className="px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Link</span>
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={aliasInput}
                onChange={(e) => setAliasInput(e.target.value)}
                placeholder="Record prior or alternate name..."
                aria-label="Username alias input"
                className="flex-1 px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
              />
              <button
                type="button"
                onClick={handleAddAlias}
                disabled={!aliasInput.trim()}
                className="px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold cursor-pointer disabled:opacity-40"
              >
                Save Alias
              </button>
            </div>
          </div>

          {duplicateSuggestions.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                <span>Possible Duplicate Profiles Detected ({duplicateSuggestions.length})</span>
              </div>
              {duplicateSuggestions.map((s) => {
                const pairKey = [s.primary.playerId, s.duplicate.playerId].sort().join('|');
                return (
                  <div
                    key={pairKey}
                    className="flex flex-wrap items-center justify-between gap-2 bg-surface p-2.5 rounded-xl border border-edge"
                  >
                    <div>
                      <strong className="text-ink">{s.primary.username}</strong>
                      <span className="text-ink-muted mx-1.5">↔</span>
                      <strong className="text-ink">{s.duplicate.username}</strong>
                      <span className="text-ink-secondary ml-2">({s.reason})</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenMergePreview(s.primary, s.duplicate, s.reason)}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <GitMerge className="h-3 w-3" />
                        <span>Merge Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDismissedPairs((prev) => new Set(prev).add(pairKey))}
                        className="px-2.5 py-1 rounded-lg bg-surface-raised border border-edge text-ink-secondary cursor-pointer"
                      >
                        Keep Separate
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {mergeNotice && (
            <div className="p-2.5 rounded-xl bg-surface-selected border border-accent/40 text-xs text-ink">
              {mergeNotice}
            </div>
          )}
        </div>
      )}

      {/* 3. Storage Retention, Snapshots & Export */}
      <div className="bg-surface border border-edge rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-accent" />
          <h2 className="text-base font-bold text-ink">Data Retention, Snapshots &amp; Exports</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <button
            type="button"
            onClick={onSaveSnapshot}
            className="px-3.5 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg font-bold cursor-pointer"
          >
            Save Snapshot Checkpoint
          </button>
          <button
            type="button"
            onClick={onFreeRawPgns}
            className="px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold cursor-pointer"
          >
            Free Raw PGNs (Keep Summaries)
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-accent" />
            <span>Export Profile JSON</span>
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-accent" />
            <span>Export Career CSV</span>
          </button>
        </div>

        {snapshotNotice && (
          <div className="p-3 rounded-xl bg-surface-selected border border-accent/40 text-xs text-ink">
            {snapshotNotice}
          </div>
        )}
      </div>

      {/* Merge Preview Modal */}
      {mergePreviewPair && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--overlay-background)' }}
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-md w-full bg-surface border border-edge-strong rounded-2xl p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-extrabold text-ink">Confirm Safe Profile Merge</h3>
            <p className="text-xs text-ink-secondary">
              Combining <strong>{mergePreviewPair.duplicate.username}</strong> into{' '}
              <strong>{mergePreviewPair.primary.username}</strong> preserves all games and aliases cleanly without
              losing rating or summary history.
            </p>
            <div className="p-3 rounded-xl bg-surface-subtle border border-edge text-xs font-mono space-y-1 text-ink-secondary">
              <div>
                Combined unique games: <strong className="text-ink">{mergePreviewPair.combinedImportedCount}</strong>
              </div>
              <div>
                Combined analysed games: <strong className="text-accent">{mergePreviewPair.combinedAnalysedCount}</strong>
              </div>
              <div>Aliases preserved: {mergePreviewPair.aliasesToAdd.join(', ') || 'None'}</div>
            </div>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setMergePreviewPair(null)}
                className="px-3.5 py-2 rounded-xl bg-surface-raised border border-edge text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmMerge}
                className="px-3.5 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg font-bold cursor-pointer"
              >
                Confirm Merge
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
