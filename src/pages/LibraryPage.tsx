import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  CheckSquare,
  Square,
  SlidersHorizontal,
  Play,
  RotateCcw,
  Wrench,
  CopyCheck,
  Trash2,
  Eye,
  Upload,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  FileBarChart2,
} from 'lucide-react';
import { storageService } from '../storage/indexedDb';
import { GameAnalysisResult, GameMetadata, TimeClass } from '../types/chess';
import { TimeControlChipOption, TimeControlFilterChips } from '../components/TimeControlFilterChips';
import { AccuracyService } from '../chess/accuracy';
import { buildBatchAnalysisRoute, buildReportRoute, buildReviewRoute } from '../utils/routes';
import { PgnParser } from '../chess/pgnParser';

const PAGE_SIZE = 25;

export const LibraryPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [games, setGames] = useState<GameMetadata[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'analysed' | 'unanalysed'>('all');
  const [timeClassFilter, setTimeClassFilter] = useState<TimeControlChipOption[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [showManage, setShowManage] = useState(false);
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [repairPreview, setRepairPreview] = useState<
    Array<{
      gameId: string;
      white: string;
      black: string;
      changes: Array<{ field: string; before: string; after: string }>;
    }> | null
  >(null);
  const [duplicateGroups, setDuplicateGroups] = useState<
    Array<{ key: string; reason: string; games: GameMetadata[] }> | null
  >(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadLibrary = async () => {
    setLoading(true);
    try {
      const [allGames, allResults] = await Promise.all([
        storageService.getAllGames(),
        storageService.getAllAnalysisResults(),
      ]);
      const sorted = [...allGames].sort(
        (a, b) => (b.endTime || 0) - (a.endTime || 0) || b.date.localeCompare(a.date)
      );
      setGames(sorted);
      setResultsMap(new Map(allResults.map((r) => [r.gameId, r])));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load library.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLibrary();
  }, []);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (search.trim()) next.set('q', search.trim());
    else next.delete('q');
    setSearchParams(next, { replace: true });
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, platformFilter, statusFilter, timeClassFilter]);

  const timeClassCounts = useMemo(() => {
    const counts: Partial<Record<TimeClass | 'all', number>> = { all: games.length };
    for (const g of games) {
      counts[g.timeClass] = (counts[g.timeClass] || 0) + 1;
    }
    return counts;
  }, [games]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (platformFilter !== 'all' && g.platform !== platformFilter) return false;
      const activeClasses = timeClassFilter.filter((c): c is TimeClass => c !== 'all');
      if (activeClasses.length > 0 && !activeClasses.includes(g.timeClass)) return false;
      const isAnalysed = resultsMap.has(g.id);
      if (statusFilter === 'analysed' && !isAnalysed) return false;
      if (statusFilter === 'unanalysed' && isAnalysed) return false;
      if (!q) return true;
      return (
        g.white.toLowerCase().includes(q) ||
        g.black.toLowerCase().includes(q) ||
        (g.openingName || '').toLowerCase().includes(q) ||
        (g.event || '').toLowerCase().includes(q) ||
        (g.eco || '').toLowerCase().includes(q)
      );
    });
  }, [games, resultsMap, search, platformFilter, statusFilter, timeClassFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredGames.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageGames = useMemo(
    () => filteredGames.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredGames, safePage]
  );

  const activeFilterCount =
    (platformFilter !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredGames.map((g) => g.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleAnalyseSelected = () => {
    if (selectedIds.size === 0) return;
    navigate(
      buildBatchAnalysisRoute(Array.from(selectedIds), {
        sourceLabel: 'library_selected',
      })
    );
  };

  const handleRepairPreview = async () => {
    setErrorMessage(null);
    const preview = await storageService.previewLibraryMetadataRepair();
    setRepairPreview(preview);
    if (preview.length === 0) {
      setStatusMessage('All library game metadata is already up to date.');
    }
  };

  const handleApplyRepair = async () => {
    const res = await storageService.applyLibraryMetadataRepair();
    setRepairPreview(null);
    setStatusMessage(`Repaired metadata on ${res.repairedCount} game(s) cleanly.`);
    await loadLibrary();
  };

  const handleCheckDuplicates = () => {
    const groups = storageService.findPossibleDuplicates(games);
    setDuplicateGroups(groups);
    if (groups.length === 0) {
      setStatusMessage('No duplicate games detected.');
    }
  };

  const handleClearLibrary = async () => {
    if (
      window.confirm(
        `Remove all ${games.length} saved games from local IndexedDB? Analysed summaries & player profiles remain intact unless deleted in Settings.`
      )
    ) {
      await storageService.clearAllGames();
      setSelectedIds(new Set());
      setStatusMessage('Library games cleared.');
      await loadLibrary();
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">
            Saved Games Library
          </h1>
          <p className="text-sm text-ink-secondary">
            {games.length} stored game{games.length === 1 ? '' : 's'} locally indexed. Select games to batch-analyse or open individually.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/import"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-semibold transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>Import Games</span>
          </Link>
          <button
            type="button"
            onClick={() => setShowManage((v) => !v)}
            aria-expanded={showManage}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-ink text-sm font-medium transition-colors"
          >
            <Wrench className="w-4 h-4 text-ink-muted" />
            <span>Manage</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 rounded-xl bg-surface-selected border border-accent/40 text-sm text-ink flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-xs text-ink-muted hover:text-ink px-2 py-1"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-sm text-danger flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Maintenance Tools Disclosure (kept out of primary Import flow) */}
      {showManage && (
        <div className="bg-surface border border-edge rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRepairPreview}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-sm text-ink font-medium"
            >
              <Wrench className="w-4 h-4 text-ink-muted" />
              <span>Repair Metadata</span>
            </button>
            <button
              type="button"
              onClick={handleCheckDuplicates}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-sm text-ink font-medium"
            >
              <CopyCheck className="w-4 h-4 text-ink-muted" />
              <span>Check Duplicates</span>
            </button>
            {games.length > 0 && (
              <button
                type="button"
                onClick={handleClearLibrary}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-danger/10 border border-danger/30 hover:bg-danger/20 text-sm text-danger font-medium sm:ml-auto"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear Library</span>
              </button>
            )}
          </div>

          {repairPreview && repairPreview.length > 0 && (
            <div className="p-3 rounded-lg bg-surface-subtle border border-edge space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink">
                  {repairPreview.length} game(s) have repairable time-control/header metadata
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyRepair}
                    className="px-3 py-1.5 min-h-[36px] rounded-lg bg-accent text-accent-fg text-xs font-semibold"
                  >
                    Apply Repair
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepairPreview(null)}
                    className="px-2 py-1.5 text-xs text-ink-muted hover:text-ink"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}

          {duplicateGroups && duplicateGroups.length > 0 && (
            <div className="p-3 rounded-lg bg-surface-subtle border border-edge space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-ink">
                  {duplicateGroups.length} possible duplicate group(s)
                </span>
                <button
                  type="button"
                  onClick={() => setDuplicateGroups(null)}
                  className="text-xs text-ink-muted hover:text-ink"
                >
                  Close
                </button>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {duplicateGroups.map((grp) => (
                  <div
                    key={grp.key}
                    className="flex items-center justify-between text-xs bg-surface px-3 py-2 rounded border border-edge"
                  >
                    <span className="text-ink truncate">
                      {grp.reason} ({grp.games.length} copies)
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const [primary, ...dups] = grp.games;
                        for (const d of dups) {
                          await storageService.mergeDuplicateGames(primary.id, d.id);
                        }
                        setDuplicateGroups((prev) =>
                          prev ? prev.filter((g) => g.key !== grp.key) : null
                        );
                        await loadLibrary();
                      }}
                      className="px-2.5 py-1 rounded bg-accent/15 text-accent font-medium shrink-0 ml-2"
                    >
                      Merge
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search & Compressed Filters */}
      <div className="bg-surface border border-edge rounded-xl p-3 space-y-3">
        <TimeControlFilterChips
          selected={timeClassFilter}
          onChange={setTimeClassFilter}
          counts={timeClassCounts}
        />
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search player, opening, ECO, or event..."
              aria-label="Search saved library games"
              className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border text-sm font-medium transition-colors shrink-0 ${
              showFilters || activeFilterCount > 0
                ? 'bg-surface-selected border-accent/40 text-accent'
                : 'bg-surface-subtle border-edge text-ink hover:bg-surface-hover'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>
        </div>

        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-edge">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">
                Source Platform
              </label>
              <select
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value)}
                className="w-full px-3 py-2 min-h-[44px] rounded-lg bg-app border border-edge text-sm text-ink"
              >
                <option value="all">All Platforms</option>
                <option value="chesscom">Chess.com</option>
                <option value="lichess">Lichess</option>
                <option value="pgn_upload">PGN Upload</option>
                <option value="manual">Manual / FEN</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">
                Analysis Status
              </label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'analysed' | 'unanalysed')}
                className="w-full px-3 py-2 min-h-[44px] rounded-lg bg-app border border-edge text-sm text-ink"
              >
                <option value="all">All Games</option>
                <option value="analysed">Analysed Only</option>
                <option value="unanalysed">Awaiting Analysis</option>
              </select>
            </div>
          </div>
        )}

        {/* Selection Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-edge text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={selectAllFiltered}
              disabled={filteredGames.length === 0}
              className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-surface-subtle border border-edge text-ink hover:bg-surface-hover disabled:opacity-40"
            >
              Select Filtered ({filteredGames.length})
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                className="px-2.5 py-1.5 min-h-[36px] rounded-lg text-ink-muted hover:text-ink"
              >
                Clear ({selectedIds.size})
              </button>
            )}
          </div>
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={handleAnalyseSelected}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-semibold transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>Analyse Selected ({selectedIds.size})</span>
            </button>
          )}
        </div>
      </div>

      {/* Games List */}
      {loading ? (
        <div className="p-8 text-center text-sm text-ink-muted bg-surface border border-edge rounded-xl">
          Loading saved library...
        </div>
      ) : filteredGames.length === 0 ? (
        <div className="p-8 text-center space-y-3 bg-surface border border-edge rounded-xl">
          <p className="text-sm text-ink-secondary">
            {games.length === 0
              ? 'Your saved library is empty. Import a PGN, Chess.com, or Lichess batch to begin.'
              : 'No saved games match the current search and filter criteria.'}
          </p>
          {games.length === 0 && (
            <Link
              to="/import"
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl bg-accent text-accent-fg text-sm font-semibold"
            >
              <Upload className="w-4 h-4" />
              <span>Go to Import</span>
            </Link>
          )}
        </div>
      ) : (
        <div className="bg-surface border border-edge rounded-xl divide-y divide-edge overflow-hidden">
          {pageGames.map((g) => {
            const res = resultsMap.get(g.id);
            const checked = selectedIds.has(g.id);
            const tcLabel =
              g.timeControlDisplay ||
              (g.timeControl ? PgnParser.parseTimeControlDetails(g.timeControl).display : '') ||
              g.timeClass;
            return (
              <div
                key={g.id}
                className={`p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                  checked ? 'bg-surface-selected/40' : 'hover:bg-surface-hover'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleSelect(g.id)}
                    aria-label={checked ? `Deselect ${g.white} vs ${g.black}` : `Select ${g.white} vs ${g.black}`}
                    className="mt-0.5 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink shrink-0"
                  >
                    {checked ? (
                      <CheckSquare className="w-5 h-5 text-accent" />
                    ) : (
                      <Square className="w-5 h-5" />
                    )}
                  </button>
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-semibold text-ink truncate">
                      {g.white} vs {g.black}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                      <span className="tabular-nums">{g.date}</span>
                      <span>·</span>
                      <span className="font-medium text-ink-secondary">{g.result}</span>
                      <span>·</span>
                      <span>{tcLabel}</span>
                      {g.openingName && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[200px]">{g.openingName}</span>
                        </>
                      )}
                    </div>
                    {res && (
                      <div className="flex items-center gap-3 text-xs tabular-nums">
                        <span className="text-accent font-medium">
                          W: {AccuracyService.formatAccuracy(res.whiteAccuracy, '—')}
                        </span>
                        <span className="text-ink-secondary font-medium">
                          B: {AccuracyService.formatAccuracy(res.blackAccuracy, '—')}
                        </span>
                        <span className="text-ink-muted">d{res.targetDepth}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 pl-11 sm:pl-0">
                  <Link
                    to={buildReviewRoute(g.id)}
                    className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-xs font-medium text-ink"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{res ? 'Review' : 'Open'}</span>
                  </Link>
                  {res ? (
                    <>
                      <Link
                        to={buildReportRoute(g.id)}
                        className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-xs font-medium text-ink"
                      >
                        <FileBarChart2 className="w-3.5 h-3.5" />
                        <span>Report</span>
                      </Link>
                      <Link
                        to={buildReviewRoute(g.id, { autoReview: true, forceReanalyse: true })}
                        className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover text-xs font-medium text-ink-secondary"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reanalyse</span>
                      </Link>
                    </>
                  ) : (
                    <Link
                      to={buildReviewRoute(g.id, { autoReview: true })}
                      className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] rounded-lg bg-accent hover:bg-accent-hover text-accent-fg text-xs font-semibold"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Analyse</span>
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-sm text-ink-secondary">
          <span className="tabular-nums">
            Page {safePage} of {totalPages} ({filteredGames.length} games)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous library page"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl bg-surface border border-edge disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next library page"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl bg-surface border border-edge disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
