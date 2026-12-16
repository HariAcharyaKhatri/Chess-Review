import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Award,
  CheckSquare,
  ExternalLink,
  FileText,
  Play,
  RefreshCw,
  Search,
  Square,
  Swords,
  X,
} from 'lucide-react';
import { GameAnalysisResult, GameMetadata } from '../../types/chess';
import { GameAnalysisSummary, PlayerGamePerformance } from '../../types/playerIntelligence';
import { buildAnalysisRoute, buildReportRoute, buildReviewRoute } from '../../utils/routes';
import { AccuracyService } from '../../chess/accuracy';

interface PlayerGameRow {
  gameId: string;
  date: string;
  endTime?: number;
  side: 'w' | 'b';
  opponent: string;
  playerRating?: number;
  opponentRating?: number;
  ratingDelta?: number;
  result: GameMetadata['result'];
  outcome: 'win' | 'draw' | 'loss' | 'ongoing';
  timeControlLabel: string;
  eco: string;
  openingName: string;
  playerAccuracy: number | null;
  opponentAccuracy: number | null;
  playerAcpl: number | null;
  estPerf: number | null;
  brilliant: number;
  great: number;
  mistakes: number;
  blunders: number;
  status: 'analysed' | 'summary_only' | 'unanalysed';
  hasRawPgn: boolean;
  sourceUrl?: string;
  summary?: GameAnalysisSummary;
  playerPerf?: PlayerGamePerformance;
}

interface PlayerGameHistoryProps {
  playerName: string;
  playerId?: string;
  linkedUsernames: string[];
  games: GameMetadata[];
  summaries: GameAnalysisSummary[];
  resultsMap: Map<string, GameAnalysisResult>;
}

function gameTimestamp(date: string, endTime?: number): number {
  if (typeof endTime === 'number' && Number.isFinite(endTime)) return endTime;
  const parsed = Date.parse((date || '').replace(/\./g, '-'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatOutcome(side: 'w' | 'b', result: GameMetadata['result']): PlayerGameRow['outcome'] {
  if (result === '*') return 'ongoing';
  if (result === '1/2-1/2') return 'draw';
  if ((side === 'w' && result === '1-0') || (side === 'b' && result === '0-1')) return 'win';
  return 'loss';
}

export const PlayerGameHistory: React.FC<PlayerGameHistoryProps> = ({
  playerName,
  playerId,
  linkedUsernames,
  games,
  summaries,
  resultsMap,
}) => {
  const [search, setSearch] = useState('');
  const [colorFilter, setColorFilter] = useState<'all' | 'w' | 'b'>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'win' | 'draw' | 'loss'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'analysed' | 'summary_only' | 'unanalysed'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'acc_high' | 'acc_low' | 'acpl_high'>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inspectedSummary, setInspectedSummary] = useState<PlayerGameRow | null>(null);

  const nameSet = useMemo(
    () => new Set([playerName, ...linkedUsernames].map((n) => n.trim().toLowerCase()).filter(Boolean)),
    [playerName, linkedUsernames]
  );

  const rows = useMemo<PlayerGameRow[]>(() => {
    const rawById = new Map(games.map((g) => [g.id, g]));
    const byId = new Map<string, PlayerGameRow>();

    const detectSide = (white: string, black: string, wId?: string, bId?: string): 'w' | 'b' | null => {
      if (playerId) {
        if (wId === playerId) return 'w';
        if (bId === playerId) return 'b';
      }
      if (nameSet.has(white.trim().toLowerCase())) return 'w';
      if (nameSet.has(black.trim().toLowerCase())) return 'b';
      return null;
    };

    for (const s of summaries) {
      const side = detectSide(s.white, s.black, s.whitePlayerId, s.blackPlayerId);
      if (!side) continue;
      const raw = rawById.get(s.gameId);
      const pPerf = side === 'w' ? s.whitePerformance : s.blackPerformance;
      const oPerf = side === 'w' ? s.blackPerformance : s.whitePerformance;
      const estPerfObj = AccuracyService.estimatePerformanceRatingDetails({
        accuracy: pPerf.accuracy,
        acpl: pPerf.acpl,
        opponentElo: side === 'w' ? s.blackElo : s.whiteElo,
        evaluatedMoveCount: pPerf.evaluatedMoveCount,
      });
      const tcBase = s.timeControlDisplay || s.timeControl || raw?.timeControlDisplay || raw?.timeControl || '';
      const tcLabel = tcBase ? `${s.timeClass} — ${tcBase}` : s.timeClass;
      const status: PlayerGameRow['status'] = raw ? 'analysed' : s.retentionMode === 'summary_only' ? 'summary_only' : 'analysed';

      byId.set(s.gameId, {
        gameId: s.gameId,
        date: s.date || raw?.date || 'Unknown',
        endTime: s.endTime ?? raw?.endTime,
        side,
        opponent: side === 'w' ? s.black : s.white,
        playerRating: pPerf.ratingAtGame ?? (side === 'w' ? s.whiteElo : s.blackElo),
        opponentRating: pPerf.opponentRating ?? (side === 'w' ? s.blackElo : s.whiteElo),
        ratingDelta: pPerf.ratingDelta ?? (side === 'w' ? raw?.whiteRatingDiff : raw?.blackRatingDiff),
        result: s.result,
        outcome: pPerf.outcome,
        timeControlLabel: tcLabel,
        eco: s.eco || raw?.eco || '—',
        openingName: s.openingName || raw?.openingName || 'Unknown Opening',
        playerAccuracy: pPerf.accuracy,
        opponentAccuracy: oPerf.accuracy,
        playerAcpl: pPerf.acpl,
        estPerf: estPerfObj.sufficientData ? estPerfObj.rating : null,
        brilliant: pPerf.classifications.brilliant,
        great: pPerf.classifications.great,
        mistakes: pPerf.classifications.mistake,
        blunders: pPerf.classifications.blunder,
        status,
        hasRawPgn: Boolean(raw),
        sourceUrl: s.url || raw?.url,
        summary: s,
        playerPerf: pPerf,
      });
    }

    for (const g of games) {
      if (byId.has(g.id)) continue;
      const side = detectSide(g.white, g.black);
      if (!side) continue;
      const res = resultsMap.get(g.id);
      const tcBase = g.timeControlDisplay || g.timeControl || '';
      const tcLabel = tcBase ? `${g.timeClass} — ${tcBase}` : g.timeClass;
      const pAcc = res ? (side === 'w' ? res.whiteAccuracy : res.blackAccuracy) : null;
      const oAcc = res ? (side === 'w' ? res.blackAccuracy : res.whiteAccuracy) : null;
      const pAcpl = res ? (side === 'w' ? res.whiteAcpl : res.blackAcpl) : null;
      const pClass = res ? (side === 'w' ? res.whiteClassifications : res.blackClassifications) : null;

      byId.set(g.id, {
        gameId: g.id,
        date: g.date || 'Unknown',
        endTime: g.endTime,
        side,
        opponent: side === 'w' ? g.black : g.white,
        playerRating: side === 'w' ? g.whiteElo : g.blackElo,
        opponentRating: side === 'w' ? g.blackElo : g.whiteElo,
        ratingDelta: side === 'w' ? g.whiteRatingDiff : g.blackRatingDiff,
        result: g.result,
        outcome: formatOutcome(side, g.result),
        timeControlLabel: tcLabel,
        eco: g.eco || '—',
        openingName: g.openingName || 'Unknown Opening',
        playerAccuracy: pAcc ?? null,
        opponentAccuracy: oAcc ?? null,
        playerAcpl: pAcpl ?? null,
        estPerf: res
          ? (side === 'w' ? res.whitePerformanceRating : res.blackPerformanceRating) ?? null
          : null,
        brilliant: pClass?.brilliant ?? 0,
        great: pClass?.great ?? 0,
        mistakes: pClass?.mistake ?? 0,
        blunders: pClass?.blunder ?? 0,
        status: res ? 'analysed' : 'unanalysed',
        hasRawPgn: true,
        sourceUrl: g.url,
      });
    }

    return Array.from(byId.values());
  }, [games, summaries, resultsMap, playerId, nameSet]);

  const unanalysedRawIds = useMemo(
    () => rows.filter((r) => r.status === 'unanalysed' && r.hasRawPgn).map((r) => r.gameId),
    [rows]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (colorFilter !== 'all' && r.side !== colorFilter) return false;
      if (outcomeFilter !== 'all' && r.outcome !== outcomeFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.opponent.toLowerCase().includes(q) ||
        r.openingName.toLowerCase().includes(q) ||
        r.eco.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return gameTimestamp(a.date, a.endTime) - gameTimestamp(b.date, b.endTime);
      if (sortBy === 'acc_high') return (b.playerAccuracy ?? -1) - (a.playerAccuracy ?? -1);
      if (sortBy === 'acc_low') return (a.playerAccuracy ?? 999) - (b.playerAccuracy ?? 999);
      if (sortBy === 'acpl_high') return (b.playerAcpl ?? -1) - (a.playerAcpl ?? -1);
      return gameTimestamp(b.date, b.endTime) - gameTimestamp(a.date, a.endTime);
    });
  }, [rows, search, colorFilter, outcomeFilter, statusFilter, sortBy]);

  const selectableIds = filteredRows.filter((r) => r.hasRawPgn).map((r) => r.gameId);

  const toggleSelect = (gameId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(gameId)) next.delete(gameId);
      else next.add(gameId);
      return next;
    });
  };

  return (
    <div className="space-y-4" data-testid="player-game-history">
      {/* Toolbar */}
      <div className="bg-surface border border-edge rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-ink">Game History ({rows.length})</h2>
            <p className="text-xs text-ink-secondary">
              Includes full PGN games and preserved summary-only records without double-counting.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.size > 0 && (
              <Link
                to={buildAnalysisRoute({ gameIds: Array.from(selectedIds), source: 'selected' })}
                className="px-3.5 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Analyse Selected ({selectedIds.size})</span>
              </Link>
            )}
            {unanalysedRawIds.length > 0 && (
              <Link
                to={buildAnalysisRoute({ gameIds: unanalysedRawIds, source: 'selected' })}
                className="px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-accent/50 text-ink text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Play className="h-3.5 w-3.5 text-accent" />
                <span>Analyse All Unanalysed ({unanalysedRawIds.length})</span>
              </Link>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search opponent, opening, ECO, or date..."
              aria-label="Filter player games"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink placeholder:text-ink-muted"
            />
          </div>

          <select
            value={colorFilter}
            onChange={(e) => setColorFilter(e.target.value as any)}
            aria-label="Filter by piece color"
            className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
          >
            <option value="all">Both Colors</option>
            <option value="w">White Only</option>
            <option value="b">Black Only</option>
          </select>

          <select
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value as any)}
            aria-label="Filter by outcome"
            className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
          >
            <option value="all">All Results</option>
            <option value="win">Wins</option>
            <option value="draw">Draws</option>
            <option value="loss">Losses</option>
          </select>

          <div className="flex gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              aria-label="Filter by analysis status"
              className="flex-1 px-2.5 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
            >
              <option value="all">All Statuses</option>
              <option value="analysed">Analysed</option>
              <option value="summary_only">Summary Only</option>
              <option value="unanalysed">Unanalysed</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              aria-label="Sort games"
              className="flex-1 px-2.5 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="acc_high">Accuracy ↓</option>
              <option value="acc_low">Accuracy ↑</option>
              <option value="acpl_high">ACPL ↓</option>
            </select>
          </div>
        </div>
      </div>

      {/* Game Rows Table */}
      {filteredRows.length === 0 ? (
        <div className="bg-surface border border-edge rounded-2xl p-8 text-center text-sm text-ink-secondary">
          No games match the current filters in this profile scope.
        </div>
      ) : (
        <div className="bg-surface border border-edge rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-edge bg-surface-subtle text-ink-muted uppercase tracking-wider text-[11px]">
                  <th className="py-3 pl-3 pr-2 w-8">
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedIds.size >= selectableIds.length && selectableIds.length > 0) {
                          setSelectedIds(new Set());
                        } else {
                          setSelectedIds(new Set(selectableIds));
                        }
                      }}
                      className="text-ink-muted hover:text-ink cursor-pointer"
                      aria-label="Select all raw games"
                    >
                      {selectedIds.size > 0 && selectedIds.size === selectableIds.length ? (
                        <CheckSquare className="h-4 w-4 text-accent" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-2.5">Opponent &amp; Opening</th>
                  <th className="py-3 px-2.5">Date / TC</th>
                  <th className="py-3 px-2.5">Result</th>
                  <th className="py-3 px-2.5">Accuracy (You / Opp)</th>
                  <th className="py-3 px-2.5">ACPL / Est. Perf</th>
                  <th className="py-3 px-2.5">!! / ! / ? / ??</th>
                  <th className="py-3 px-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {filteredRows.map((row) => {
                  const outcomeBadge =
                    row.outcome === 'win'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : row.outcome === 'loss'
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      : row.outcome === 'draw'
                      ? 'bg-surface-raised text-ink-secondary border-edge'
                      : 'bg-amber-500/15 text-amber-400 border-amber-500/30';

                  return (
                    <tr key={row.gameId} className="hover:bg-surface-hover transition-colors">
                      <td className="py-3 pl-3 pr-2 align-top">
                        {row.hasRawPgn && (
                          <button
                            type="button"
                            onClick={() => toggleSelect(row.gameId)}
                            className="text-ink-muted hover:text-ink cursor-pointer mt-0.5"
                            aria-label={`Select game vs ${row.opponent}`}
                          >
                            {selectedIds.has(row.gameId) ? (
                              <CheckSquare className="h-4 w-4 text-accent" />
                            ) : (
                              <Square className="h-4 w-4" />
                            )}
                          </button>
                        )}
                      </td>

                      <td className="py-3 px-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-3 w-3 rounded-sm border shrink-0 ${
                              row.side === 'w'
                                ? 'bg-stone-100 border-stone-400'
                                : 'bg-stone-800 border-stone-500'
                            }`}
                            title={row.side === 'w' ? 'Played as White' : 'Played as Black'}
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-ink truncate max-w-[240px]">
                              vs {row.opponent}
                              {row.opponentRating ? (
                                <span className="font-mono font-normal text-ink-muted ml-1">({row.opponentRating})</span>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-ink-secondary truncate max-w-[260px]">
                              <span className="font-mono text-ink-muted mr-1">{row.eco}</span>
                              {row.openingName}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <div className="font-mono text-ink">{row.date}</div>
                        <div className="text-[11px] text-ink-muted capitalize">{row.timeControlLabel}</div>
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-md border font-mono font-bold uppercase ${outcomeBadge}`}>
                          {row.outcome} ({row.result})
                        </span>
                        {(row.playerRating || row.ratingDelta !== undefined) && (
                          <div className="text-[11px] font-mono text-ink-muted mt-0.5">
                            {row.playerRating || ''}
                            {row.ratingDelta !== undefined && row.ratingDelta !== 0
                              ? ` (${row.ratingDelta > 0 ? `+${row.ratingDelta}` : row.ratingDelta})`
                              : ''}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-2.5 font-mono whitespace-nowrap">
                        {row.status === 'unanalysed' ? (
                          <span className="text-ink-muted font-sans">Not analysed</span>
                        ) : (
                          <div>
                            <strong className="text-accent">
                              {row.playerAccuracy !== null ? `${row.playerAccuracy}%` : 'Pending'}
                            </strong>
                            <span className="text-ink-muted mx-1">/</span>
                            <span className="text-ink-secondary">
                              {row.opponentAccuracy !== null ? `${row.opponentAccuracy}%` : '—'}
                            </span>
                            {row.status === 'summary_only' && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-surface-raised border border-edge text-[10px] font-sans text-ink-muted">
                                Summary Only
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-2.5 font-mono whitespace-nowrap text-ink-secondary">
                        {row.status === 'unanalysed' ? (
                          <span className="text-ink-muted font-sans">—</span>
                        ) : (
                          <>
                            <span>{row.playerAcpl !== null ? `${row.playerAcpl} cp` : 'N/A'}</span>
                            <span className="text-ink-muted mx-1">•</span>
                            <span>{row.estPerf !== null ? `~${row.estPerf}` : 'N/A'}</span>
                          </>
                        )}
                      </td>

                      <td className="py-3 px-2.5 font-mono whitespace-nowrap">
                        {row.status === 'unanalysed' ? (
                          <span className="text-ink-muted font-sans">—</span>
                        ) : (
                          <span>
                            <span className="text-cyan-400">{row.brilliant}</span> /{' '}
                            <span className="text-indigo-400">{row.great}</span> /{' '}
                            <span className="text-amber-400">{row.mistakes}</span> /{' '}
                            <span className="text-rose-400">{row.blunders}</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {row.hasRawPgn ? (
                            <>
                              <Link
                                to={buildReviewRoute(row.gameId)}
                                className="px-2.5 py-1 rounded-lg bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1"
                              >
                                <Swords className="h-3 w-3 text-accent" />
                                <span>Review</span>
                              </Link>
                              {row.status !== 'unanalysed' && (
                                <Link
                                  to={buildReportRoute(row.gameId)}
                                  className="px-2.5 py-1 rounded-lg bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1"
                                  title="Open full Game Report & Single-Game Radar"
                                >
                                  <Award className="h-3 w-3 text-accent" />
                                  <span>Report</span>
                                </Link>
                              )}
                              <Link
                                to={buildReviewRoute(row.gameId, {
                                  autoReview: row.status === 'unanalysed',
                                  forceReanalyse: row.status !== 'unanalysed',
                                })}
                                className="p-1.5 rounded-lg bg-surface-raised hover:bg-surface-hover border border-edge text-ink-secondary hover:text-ink"
                                title={row.status === 'unanalysed' ? 'Analyse Game' : 'Reanalyse Game'}
                              >
                                {row.status === 'unanalysed' ? (
                                  <Play className="h-3.5 w-3.5 text-accent" />
                                ) : (
                                  <RefreshCw className="h-3.5 w-3.5" />
                                )}
                              </Link>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setInspectedSummary(row)}
                              className="px-2.5 py-1 rounded-lg bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FileText className="h-3 w-3 text-accent" />
                              <span>Summary</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Summary-only Inspection Modal */}
      {inspectedSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--overlay-background)' }}
          role="dialog"
          aria-modal="true"
          onClick={() => setInspectedSummary(null)}
        >
          <div
            className="w-full max-w-md bg-surface border border-edge-strong rounded-2xl p-5 space-y-3.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-edge pb-3">
              <div>
                <h3 className="text-base font-extrabold text-ink flex items-center gap-2">
                  <Activity className="h-4 w-4 text-accent" />
                  <span>Preserved Analytical Summary</span>
                </h3>
                <p className="text-xs text-ink-secondary">
                  vs {inspectedSummary.opponent} • {inspectedSummary.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedSummary(null)}
                className="p-1 rounded-lg bg-surface-raised text-ink-secondary hover:text-ink cursor-pointer"
                aria-label="Close summary inspection"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="text-xs space-y-2 text-ink-secondary">
              <p>
                Raw PGN &amp; full move list were pruned under summary-only storage retention, while complete career
                accuracy, ACPL, phase breakdowns, and radar metrics remain preserved.
              </p>
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="p-2.5 rounded-xl bg-surface-subtle border border-edge">
                  <span className="block text-[11px] text-ink-muted font-sans">Player Accuracy</span>
                  <strong className="text-sm text-accent">
                    {inspectedSummary.playerAccuracy !== null ? `${inspectedSummary.playerAccuracy}%` : 'Unavailable'}
                  </strong>
                </div>
                <div className="p-2.5 rounded-xl bg-surface-subtle border border-edge">
                  <span className="block text-[11px] text-ink-muted font-sans">Avg ACPL</span>
                  <strong className="text-sm text-ink">
                    {inspectedSummary.playerAcpl !== null ? `${inspectedSummary.playerAcpl} cp` : 'Unavailable'}
                  </strong>
                </div>
              </div>
              {inspectedSummary.sourceUrl && (
                <a
                  href={inspectedSummary.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-accent font-semibold hover:underline pt-1"
                >
                  <span>Open Original Source Game</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
