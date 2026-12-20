import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { GameMetadata, TimeClass } from '../../types/chess';
import { PlayerIdentity, SyncImportPreset } from '../../types/playerIntelligence';
import { IncrementalSyncResult, IncrementalSyncService } from '../../services/incrementalSyncService';
import { PlayerIdentityService } from '../../services/playerIdentityService';
import { storageService } from '../../storage/indexedDb';
import { buildAnalysisRoute, buildPlayerRoute } from '../../utils/routes';

type DirectoryFilter =
  | 'all'
  | 'my_accounts'
  | 'followed'
  | 'bookmarked'
  | 'recent'
  | 'chesscom'
  | 'lichess'
  | 'pgn';

type DirectorySort = 'recent' | 'analysed' | 'updated' | 'username';

const DIRECTORY_STATE_KEY = 'chess_review_directory_state_v1';
const RECENT_PLAYERS_KEY = 'chess_review_recent_players_v1';
const PAGE_SIZE = 48;

export function getRecentlyViewedPlayerMap(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(RECENT_PLAYERS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function recordPlayerViewed(playerId: string): void {
  try {
    if (typeof localStorage === 'undefined' || !playerId) return;
    const map = getRecentlyViewedPlayerMap();
    map[playerId] = Date.now();
    // Keep last 200 entries bounded
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 200);
    localStorage.setItem(RECENT_PLAYERS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage errors
  }
}

function loadSavedDirectoryState(): {
  searchQuery?: string;
  filter?: DirectoryFilter;
  sort?: DirectorySort;
  scrollY?: number;
} {
  try {
    if (typeof sessionStorage === 'undefined') return {};
    const raw = sessionStorage.getItem(DIRECTORY_STATE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function platformBadgeLabel(platform: PlayerIdentity['platform']): string {
  switch (platform) {
    case 'chesscom':
      return 'Chess.com';
    case 'lichess':
      return 'Lichess';
    case 'fide':
      return 'FIDE';
    case 'pgn_upload':
      return 'PGN / Tournament';
    default:
      return 'Local';
  }
}

interface PlayerDirectoryViewProps {
  players: PlayerIdentity[];
  isLoading: boolean;
  onDirectoryChanged: () => Promise<void>;
}

export const PlayerDirectoryView: React.FC<PlayerDirectoryViewProps> = ({
  players,
  isLoading,
  onDirectoryChanged,
}) => {
  const navigate = useNavigate();
  const initialSaved = useMemo(() => loadSavedDirectoryState(), []);
  const [searchQuery, setSearchQuery] = useState(initialSaved.searchQuery || '');
  const [filter, setFilter] = useState<DirectoryFilter>(initialSaved.filter || 'all');
  const [sort, setSort] = useState<DirectorySort>(initialSaved.sort || 'analysed');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [recentMap, setRecentMap] = useState<Record<string, number>>(() => getRecentlyViewedPlayerMap());

  // Add Player modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [syncPlatform, setSyncPlatform] = useState<'chesscom' | 'lichess' | 'local'>('chesscom');
  const [syncUsername, setSyncUsername] = useState('');
  const [syncPreset, setSyncPreset] = useState<SyncImportPreset>('latest_10');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timeClassFilter, setTimeClassFilter] = useState<TimeClass | 'all'>('all');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<IncrementalSyncResult | null>(null);
  const [pendingQueueGames, setPendingQueueGames] = useState<GameMetadata[]>([]);
  const restoredScrollRef = useRef(false);

  useEffect(() => {
    setRecentMap(getRecentlyViewedPlayerMap());
    if (!restoredScrollRef.current && initialSaved.scrollY && initialSaved.scrollY > 0) {
      restoredScrollRef.current = true;
      window.requestAnimationFrame(() => window.scrollTo(0, initialSaved.scrollY || 0));
    }
  }, [initialSaved.scrollY]);

  const persistState = (nextScrollY?: number) => {
    try {
      if (typeof sessionStorage === 'undefined') return;
      sessionStorage.setItem(
        DIRECTORY_STATE_KEY,
        JSON.stringify({
          searchQuery,
          filter,
          sort,
          scrollY: nextScrollY ?? (typeof window !== 'undefined' ? window.scrollY : 0),
        })
      );
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    persistState();
    setPage(1);
  }, [searchQuery, filter, sort]);

  const filteredAndSortedPlayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matchesFilter = (p: PlayerIdentity) => {
      if (filter === 'my_accounts') return p.platform === 'chesscom' || p.platform === 'lichess';
      if (filter === 'followed') return Boolean(p.followed);
      if (filter === 'bookmarked') return Boolean(p.bookmarked);
      if (filter === 'recent') return Boolean(recentMap[p.playerId]);
      if (filter === 'chesscom') return p.platform === 'chesscom';
      if (filter === 'lichess') return p.platform === 'lichess';
      if (filter === 'pgn') return p.platform === 'pgn_upload' || p.platform === 'fide' || p.platform === 'manual' || p.platform === 'local';
      return true;
    };

    const filtered = players.filter((p) => {
      if (!matchesFilter(p)) return false;
      if (!q) return true;
      return (
        p.username.toLowerCase().includes(q) ||
        (p.displayName || '').toLowerCase().includes(q) ||
        p.platform.toLowerCase().includes(q) ||
        p.usernameHistory.some((h) => h.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (sort === 'username') {
        return a.username.localeCompare(b.username);
      }
      if (sort === 'recent') {
        const ra = recentMap[a.playerId] || 0;
        const rb = recentMap[b.playerId] || 0;
        if (rb !== ra) return rb - ra;
        return b.analysedGameCount - a.analysedGameCount;
      }
      if (sort === 'updated') {
        const ua = Date.parse(a.lastSyncedAt || a.firstRecordedAt || '') || 0;
        const ub = Date.parse(b.lastSyncedAt || b.firstRecordedAt || '') || 0;
        if (ub !== ua) return ub - ua;
      }
      if (b.analysedGameCount !== a.analysedGameCount) {
        return b.analysedGameCount - a.analysedGameCount;
      }
      if (b.importedGameCount !== a.importedGameCount) {
        return b.importedGameCount - a.importedGameCount;
      }
      return a.username.localeCompare(b.username);
    });
  }, [players, searchQuery, filter, sort, recentMap]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedPlayers.length / PAGE_SIZE));
  const pagedPlayers = filteredAndSortedPlayers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleOpenPlayer = (player: PlayerIdentity) => {
    persistState(typeof window !== 'undefined' ? window.scrollY : 0);
    recordPlayerViewed(player.playerId);
  };

  const handleToggleFollow = async (e: React.MouseEvent, p: PlayerIdentity) => {
    e.preventDefault();
    e.stopPropagation();
    await storageService.savePlayerIdentity({ ...p, followed: !p.followed });
    await onDirectoryChanged();
  };

  const handleToggleBookmark = async (e: React.MouseEvent, p: PlayerIdentity) => {
    e.preventDefault();
    e.stopPropagation();
    await storageService.savePlayerIdentity({ ...p, bookmarked: !p.bookmarked });
    await onDirectoryChanged();
  };

  const handleSyncAddPlayer = async (e: React.FormEvent) => {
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
        await onDirectoryChanged();
        setAddModalOpen(false);
        recordPlayerViewed(created.playerId);
        navigate(buildPlayerRoute({ playerId: created.playerId }));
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
      await onDirectoryChanged();
    } catch (err: any) {
      setSyncError(err?.message || 'Could not synchronize player profile.');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5" data-testid="player-directory-page">
      {/* Level 1 Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-edge pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">Players</h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-surface-raised text-ink-secondary border border-edge">
              {players.length}
            </span>
          </div>
          <p className="text-sm text-ink-secondary">
            Select a player to open their dedicated complete career dashboard.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setSyncError(null);
            setSyncResult(null);
            setPendingQueueGames([]);
            setAddModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg font-bold text-sm transition-colors cursor-pointer"
        >
          <UserPlus className="h-4 w-4" />
          <span>Add Player</span>
        </button>
      </div>

      {/* Compact Search, Filter & Sort Strip */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search username, alias, or platform..."
              aria-label="Search player username"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-surface border border-edge text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border text-sm font-medium transition-colors cursor-pointer shrink-0 ${
              showFilters || filter !== 'all' || sort !== 'analysed'
                ? 'bg-surface-selected border-accent text-accent'
                : 'bg-surface border-edge text-ink hover:bg-surface-hover'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>
              Filters{filter !== 'all' || sort !== 'analysed' ? ' •' : ''}
            </span>
          </button>
        </div>

        {showFilters && (
          <div className="p-3 rounded-xl bg-surface border border-edge space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">
                  Player Filter
                </label>
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value as DirectoryFilter)}
                  aria-label="Filter players"
                  className="w-full px-3 py-2 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink focus:outline-none focus:border-accent cursor-pointer"
                >
                  <option value="all">All Players</option>
                  <option value="my_accounts">Online Accounts</option>
                  <option value="followed">Followed</option>
                  <option value="bookmarked">Bookmarked</option>
                  <option value="recent">Recently Viewed</option>
                  <option value="chesscom">Chess.com</option>
                  <option value="lichess">Lichess</option>
                  <option value="pgn">PGN / FIDE</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">
                  Sort Directory
                </label>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as DirectorySort)}
                  aria-label="Sort players"
                  className="w-full px-3 py-2 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink focus:outline-none focus:border-accent cursor-pointer"
                >
                  <option value="analysed">Sort: Most Analysed</option>
                  <option value="recent">Sort: Recently Viewed</option>
                  <option value="updated">Sort: Recently Updated</option>
                  <option value="username">Sort: Username (A–Z)</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Minimal Username List */}
      {isLoading ? (
        <div className="bg-surface border border-edge rounded-2xl p-10 text-center text-sm text-ink-muted">
          Loading player directory...
        </div>
      ) : pagedPlayers.length === 0 ? (
        <div className="bg-surface border border-edge rounded-2xl p-10 text-center space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-surface-raised border border-edge text-ink-muted flex items-center justify-center mx-auto">
            <Users className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-ink">
            {players.length === 0 ? 'No Players Recorded Yet' : 'No Matching Players'}
          </h2>
          <p className="text-sm text-ink-secondary max-w-md mx-auto">
            {players.length === 0
              ? 'Add a Chess.com or Lichess username, or import games to populate your directory.'
              : 'Try adjusting your search or filter selection.'}
          </p>
          <div className="flex justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-bold cursor-pointer"
            >
              Add Player
            </button>
            <Link
              to="/import"
              className="px-4 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink text-sm font-semibold"
            >
              Import Games
            </Link>
          </div>
        </div>
      ) : (
        <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
          {pagedPlayers.map((player) => {
            const label = player.displayName || player.username;
            const initials = label.slice(0, 2).toUpperCase();
            return (
              <Link
                key={player.playerId}
                to={buildPlayerRoute({ playerId: player.playerId })}
                onClick={() => handleOpenPlayer(player)}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-hover transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {player.avatarUrl ? (
                    <img
                      src={player.avatarUrl}
                      alt=""
                      className="h-9 w-9 rounded-xl object-cover border border-edge shrink-0"
                    />
                  ) : (
                    <div className="h-9 w-9 rounded-xl bg-surface-raised border border-edge text-ink-secondary flex items-center justify-center text-xs font-bold shrink-0">
                      {initials}
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm sm:text-base font-bold text-ink group-hover:text-accent truncate transition-colors">
                        {player.username}
                      </span>
                      {player.title && (
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                          {player.title}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-surface-raised text-ink-secondary border border-edge shrink-0">
                        {platformBadgeLabel(player.platform)}
                      </span>
                    </div>
                    {player.displayName && player.displayName !== player.username && (
                      <span className="text-xs text-ink-muted block truncate">{player.displayName}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-mono text-ink-secondary hidden sm:inline">
                    {player.analysedGameCount} analysed
                  </span>

                  <button
                    type="button"
                    onClick={(e) => handleToggleFollow(e, player)}
                    className={`p-1.5 rounded-lg hover:bg-surface-raised cursor-pointer ${
                      player.followed ? 'text-amber-400' : 'text-ink-muted hover:text-ink'
                    }`}
                    aria-label={player.followed ? `Unfollow ${player.username}` : `Follow ${player.username}`}
                    title={player.followed ? 'Unfollow' : 'Follow'}
                  >
                    <Star className="h-4 w-4" fill={player.followed ? 'currentColor' : 'none'} />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleToggleBookmark(e, player)}
                    className={`p-1.5 rounded-lg hover:bg-surface-raised cursor-pointer ${
                      player.bookmarked ? 'text-accent' : 'text-ink-muted hover:text-ink'
                    }`}
                    aria-label={player.bookmarked ? `Remove bookmark ${player.username}` : `Bookmark ${player.username}`}
                    title={player.bookmarked ? 'Bookmarked' : 'Bookmark'}
                  >
                    <Bookmark className="h-4 w-4" fill={player.bookmarked ? 'currentColor' : 'none'} />
                  </button>

                  <ChevronRight className="h-4 w-4 text-ink-muted group-hover:text-accent group-hover:translate-x-0.5 transition-all" />
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Pagination for large collections */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-ink-secondary pt-1">
          <span>
            Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredAndSortedPlayers.length)} of{' '}
            {filteredAndSortedPlayers.length} players
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1.5 rounded-lg bg-surface border border-edge disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-2 font-mono">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1.5 rounded-lg bg-surface border border-edge disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Explicit Add Player / Sync Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--overlay-background)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-player-modal-title"
          onClick={() => setAddModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-surface border border-edge-strong rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-edge pb-3">
              <div>
                <h2 id="add-player-modal-title" className="text-lg font-extrabold text-ink">
                  Add or Synchronize Player
                </h2>
                <p className="text-xs text-ink-secondary">
                  Fetch games from Chess.com or Lichess, or register a local/FIDE profile.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1.5 rounded-lg bg-surface-raised hover:bg-surface-hover text-ink-secondary cursor-pointer"
                aria-label="Close Add Player dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSyncAddPlayer} className="space-y-3 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={syncPlatform}
                  onChange={(e) => setSyncPlatform(e.target.value as 'chesscom' | 'lichess' | 'local')}
                  aria-label="Sync platform"
                  className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
                >
                  <option value="chesscom">Chess.com</option>
                  <option value="lichess">Lichess</option>
                  <option value="local">Local / FIDE</option>
                </select>

                <input
                  type="text"
                  value={syncUsername}
                  onChange={(e) => setSyncUsername(e.target.value)}
                  placeholder="Enter username..."
                  aria-label="Username to sync"
                  className="sm:col-span-2 px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink placeholder:text-ink-muted"
                  autoFocus
                />
              </div>

              {syncPlatform !== 'local' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <select
                    value={syncPreset}
                    onChange={(e) => setSyncPreset(e.target.value as SyncImportPreset)}
                    aria-label="Sync preset"
                    className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
                  >
                    <option value="latest_10">Latest 10 Games</option>
                    <option value="latest_50">Latest 50 Games</option>
                    <option value="latest_100">Latest 100 Games</option>
                    <option value="latest_500">Latest 500 Games</option>
                    <option value="since_last_sync">Since Last Sync</option>
                    <option value="full_history">All Available (up to 2500)</option>
                  </select>

                  <select
                    value={timeClassFilter}
                    onChange={(e) => setTimeClassFilter(e.target.value as TimeClass | 'all')}
                    aria-label="Time control filter"
                    className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
                  >
                    <option value="all">All Time Controls</option>
                    <option value="bullet">Bullet</option>
                    <option value="blitz">Blitz</option>
                    <option value="rapid">Rapid</option>
                    <option value="classical">Classical</option>
                  </select>

                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    aria-label="Date from"
                    className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
                  />
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    aria-label="Date to"
                    className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
                  />
                </div>
              )}

              {syncError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                  {syncError}
                </div>
              )}

              {syncResult && (
                <div className="p-3.5 rounded-xl bg-surface-selected border border-accent/40 text-xs space-y-2.5">
                  <div className="flex items-center gap-2 font-bold text-ink">
                    <CheckCircle2 className="h-4 w-4 text-accent" />
                    <span>
                      Synced {syncResult.identity.username}: {syncResult.fetchedCount} fetched •{' '}
                      {syncResult.newlySavedCount} newly saved • {syncResult.alreadyAnalysedCount} already analysed
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={buildPlayerRoute({ playerId: syncResult.identity.playerId })}
                      onClick={() => {
                        recordPlayerViewed(syncResult.identity.playerId);
                        setAddModalOpen(false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-fg font-bold"
                    >
                      Open Profile
                    </Link>
                    {pendingQueueGames.length > 0 && (
                      <Link
                        to={buildAnalysisRoute({
                          gameIds: pendingQueueGames.map((g) => g.id),
                          source: 'retrieved',
                        })}
                        onClick={() => setAddModalOpen(false)}
                        className="px-3 py-1.5 rounded-lg bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1"
                      >
                        <Play className="h-3.5 w-3.5 text-accent" />
                        <span>Analyse {pendingQueueGames.length} Unanalysed Game(s)</span>
                      </Link>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSyncing || !syncUsername.trim()}
                  className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Syncing...' : syncPlatform === 'local' ? 'Create Player' : 'Sync Profile'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
