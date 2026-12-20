import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Search,
  Eye,
  FileBarChart2,
  Target,
  Cpu,
  RotateCcw,
  SkipForward,
  AlertCircle,
  Users,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { AnalysisSession, DeviceCapabilities } from '../../types/chess';
import { RadarDimensionKey } from '../../types/playerIntelligence';
import {
  BatchRosterSummary,
  EligibleOpponentSummary,
  PersonalBatchStats,
  PersonalPlayerScope,
  computeHeadToHeadBatchMetrics,
  normalizePlayerName,
} from '../../chess/personalBatchSelector';
import {
  AbilityDimensionDetail,
  buildBatchAbilityOverview,
} from '../../services/abilityDetailService';
import { AccuracyService } from '../../chess/accuracy';
import { PgnParser } from '../../chess/pgnParser';
import {
  buildBatchSubRoute,
  buildReportRoute,
  buildReviewRoute,
} from '../../utils/routes';
import { RadarChart } from '../RadarChart/RadarChart';
import { ChessBoard } from '../ChessBoard/ChessBoard';

const GAMES_PAGE_SIZE = 25;

interface SubHeaderProps {
  backTo: string;
  backLabel: string;
  title: string;
  subtitle?: string;
  onBack?: () => void;
}

const SubHeader: React.FC<SubHeaderProps> = ({
  backTo,
  backLabel,
  title,
  subtitle,
  onBack,
}) => (
  <div className="flex flex-col gap-1 pb-2 border-b border-edge">
    {onBack ? (
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline min-h-[36px] self-start cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>{backLabel}</span>
      </button>
    ) : (
      <Link
        to={backTo}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline min-h-[36px] self-start"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>{backLabel}</span>
      </Link>
    )}
    <h1 className="text-lg sm:text-xl font-bold text-ink tracking-tight">{title}</h1>
    {subtitle && <p className="text-xs text-ink-secondary">{subtitle}</p>}
  </div>
);

/* -------------------------------------------------------------------------- */
/* 1. Analysed Games View (`/analysis/session/:id/games`)                     */
/* -------------------------------------------------------------------------- */

export const BatchGamesView: React.FC<{
  session: AnalysisSession;
  personalStats: PersonalBatchStats;
  roster: BatchRosterSummary;
}> = ({ session, personalStats, roster }) => {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'order' | 'acc_desc' | 'acc_asc' | 'date_desc'>('order');
  const [filterScope, setFilterScope] = useState<'all' | 'analysed' | 'focus_only'>('analysed');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = personalStats.perGame.filter((row) => {
      if (filterScope === 'analysed' && !row.isCompleted) return false;
      if (filterScope === 'focus_only' && roster.focus && row.side === 'none') return false;
      if (!q) return true;
      return (
        row.game.white.toLowerCase().includes(q) ||
        row.game.black.toLowerCase().includes(q) ||
        row.opponentName.toLowerCase().includes(q) ||
        (row.game.openingName || '').toLowerCase().includes(q)
      );
    });

    if (sortBy === 'order') return rows;
    return [...rows].sort((a, b) => {
      if (sortBy === 'acc_desc') {
        return (b.personalAccuracy ?? -1) - (a.personalAccuracy ?? -1);
      }
      if (sortBy === 'acc_asc') {
        return (a.personalAccuracy ?? 999) - (b.personalAccuracy ?? 999);
      }
      return (b.game.endTime || 0) - (a.game.endTime || 0) || b.game.date.localeCompare(a.game.date);
    });
  }, [personalStats.perGame, roster.focus, search, sortBy, filterScope]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / GAMES_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => filtered.slice((safePage - 1) * GAMES_PAGE_SIZE, safePage * GAMES_PAGE_SIZE),
    [filtered, safePage]
  );

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-4">
      <SubHeader
        backTo={buildBatchSubRoute(session.id, 'overview')}
        backLabel="Back to Batch Overview"
        title="Analysed Games"
        subtitle={
          roster.focus
            ? `${roster.focus.username} · ${personalStats.sessionCompletedGames}/${personalStats.sessionTotalGames} analysed`
            : `${personalStats.sessionCompletedGames}/${personalStats.sessionTotalGames} analysed`
        }
      />

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search opponent, opening, or player..."
            aria-label="Search batch games"
            className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl bg-surface border border-edge text-sm text-ink placeholder:text-ink-muted"
          />
        </div>
        <div className="grid grid-cols-2 sm:flex gap-2">
          <select
            value={filterScope}
            onChange={(e) => {
              setFilterScope(e.target.value as 'all' | 'analysed' | 'focus_only');
              setPage(1);
            }}
            aria-label="Filter batch games"
            className="px-3 py-2 min-h-[44px] rounded-xl bg-surface border border-edge text-xs sm:text-sm text-ink"
          >
            <option value="all">All ({personalStats.perGame.length})</option>
            <option value="analysed">Analysed ({personalStats.sessionCompletedGames})</option>
            {roster.focus && <option value="focus_only">{roster.focus.username} Only</option>}
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort batch games"
            className="px-3 py-2 min-h-[44px] rounded-xl bg-surface border border-edge text-xs sm:text-sm text-ink"
          >
            <option value="order">Session Order</option>
            <option value="acc_desc">Highest Accuracy</option>
            <option value="acc_asc">Lowest Accuracy</option>
            <option value="date_desc">Newest First</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 text-center rounded-2xl bg-surface border border-edge text-sm text-ink-muted">
          No games match the current filter.
        </div>
      ) : (
        <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
          {pageRows.map((row) => {
            const tcLabel =
              row.game.timeControlDisplay ||
              (row.game.timeControl ? PgnParser.parseTimeControlDetails(row.game.timeControl).display : '') ||
              row.game.timeClass;
            const outcomeLabel =
              row.personalOutcome === 'win'
                ? 'Win'
                : row.personalOutcome === 'loss'
                  ? 'Loss'
                  : row.personalOutcome === 'draw'
                    ? 'Draw'
                    : row.personalOutcome === 'ongoing'
                      ? 'In Progress'
                      : row.game.result;

            return (
              <div
                key={row.gameId}
                className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-surface-hover transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    {row.side !== 'none' && (
                      <span
                        className={`w-5 h-5 rounded text-[11px] font-bold flex items-center justify-center shrink-0 border ${
                          row.side === 'w'
                            ? 'bg-zinc-100 text-zinc-900 border-zinc-300'
                            : 'bg-zinc-800 text-zinc-100 border-zinc-600'
                        }`}
                        title={row.side === 'w' ? 'Played White' : 'Played Black'}
                      >
                        {row.side === 'w' ? 'W' : 'B'}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-ink truncate">
                      {row.side !== 'none'
                        ? `vs ${row.opponentName}`
                        : `${row.game.white} vs ${row.game.black}`}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-surface-subtle border border-edge text-ink-secondary shrink-0">
                      {outcomeLabel}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-ink-muted tabular-nums">
                    <span>{row.game.date}</span>
                    <span>·</span>
                    <span>{tcLabel}</span>
                    {row.game.openingName && (
                      <>
                        <span>·</span>
                        <span className="truncate max-w-[180px]">{row.game.openingName}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <div className="text-left sm:text-right tabular-nums">
                    {row.isCompleted ? (
                      row.side !== 'none' ? (
                        <div>
                          <div className="text-sm font-bold text-ink">
                            {AccuracyService.formatAccuracy(row.personalAccuracy, '—')}
                          </div>
                          {row.personalAcpl !== null && (
                            <div className="text-[11px] text-ink-muted">
                              {Math.round(row.personalAcpl)} cp ACPL
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs font-medium text-ink-secondary">
                          W {AccuracyService.formatAccuracy(row.whiteAccuracy, '—')} / B{' '}
                          {AccuracyService.formatAccuracy(row.blackAccuracy, '—')}
                        </div>
                      )
                    ) : (
                      <span className="text-xs text-ink-muted">Awaiting analysis</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Link
                      to={buildReviewRoute(row.gameId)}
                      className="inline-flex items-center gap-1 px-3 py-2 min-h-[40px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-semibold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Review</span>
                    </Link>
                    {row.isCompleted && (
                      <Link
                        to={buildReportRoute(row.gameId)}
                        aria-label={`Full report for ${row.game.white} vs ${row.game.black}`}
                        className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-ink"
                      >
                        <FileBarChart2 className="w-4 h-4 text-ink-secondary" />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-ink-muted pt-1">
          <span className="tabular-nums">
            Page {safePage} of {totalPages} ({filtered.length} games)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-surface border border-edge disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-surface border border-edge disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Opponents View (`/analysis/session/:id/opponents`)                      */
/* -------------------------------------------------------------------------- */

export const BatchOpponentsView: React.FC<{
  session: AnalysisSession;
  roster: BatchRosterSummary;
  eligibleOpponents: EligibleOpponentSummary[];
  focusScope: PersonalPlayerScope | null;
}> = ({ session, roster, eligibleOpponents, focusScope }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const selectedOppKey = searchParams.get('opponent');

  const selectedOpp = useMemo(() => {
    if (!selectedOppKey) return null;
    return (
      eligibleOpponents.find(
        (o) =>
          o.playerId === selectedOppKey ||
          normalizePlayerName(o.username) === normalizePlayerName(selectedOppKey)
      ) || null
    );
  }, [eligibleOpponents, selectedOppKey]);

  const [showAllOpponents, setShowAllOpponents] = useState(false);

  const filteredOpponents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = [...eligibleOpponents].sort(
      (a, b) =>
        b.gamesAgainstFocus - a.gamesAgainstFocus ||
        a.username.localeCompare(b.username) ||
        a.playerId.localeCompare(b.playerId)
    );
    if (!q) return base;
    return base.filter((o) => o.username.toLowerCase().includes(q));
  }, [eligibleOpponents, search]);

  const displayedOpponents = useMemo(
    () => (showAllOpponents || search.trim() ? filteredOpponents : filteredOpponents.slice(0, 5)),
    [filteredOpponents, showAllOpponents, search]
  );

  // Scoped Opponent Drill-Down View
  if (selectedOpp && focusScope) {
    const h2h = computeHeadToHeadBatchMetrics({
      games: roster.dedupedGames,
      resultsMap: session.completedResults,
      focusScope,
      opponentScope: {
        playerId: selectedOpp.playerId,
        username: selectedOpp.username,
        platform: selectedOpp.platform,
      },
      weightMode: session.weightMode || 'game',
    });

    return (
      <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
        <div className="flex flex-col gap-1 pb-2 border-b border-edge">
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('opponent');
              setSearchParams(next);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline min-h-[36px] self-start cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Eligible Opponents ({focusScope.username})</span>
          </button>
          <h1 className="text-lg sm:text-xl font-bold text-ink">
            {focusScope.username} vs {selectedOpp.username}
          </h1>
          <p className="text-xs text-ink-secondary">
            {h2h.sharedGamesCount} shared batch games · {h2h.analysedSharedGamesCount} analysed ·
            Score {h2h.focusScore.displayText}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="bg-surface border border-edge rounded-2xl p-4 space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-accent">
              {focusScope.username} (Focus)
            </div>
            <div className="text-2xl font-bold text-ink tabular-nums">
              {AccuracyService.formatAccuracy(h2h.focusStats.overallAccuracy, '—')}
            </div>
            <div className="text-xs text-ink-muted tabular-nums">
              White: {AccuracyService.formatAccuracy(h2h.focusStats.whiteAccuracy, '—')} ({h2h.focusStats.analysedWhiteGamesCount}g) · Black:{' '}
              {AccuracyService.formatAccuracy(h2h.focusStats.blackAccuracy, '—')} ({h2h.focusStats.analysedBlackGamesCount}g)
            </div>
          </div>

          <div className="bg-surface border border-edge rounded-2xl p-4 space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {selectedOpp.username} (Opponent)
            </div>
            <div className="text-2xl font-bold text-ink tabular-nums">
              {AccuracyService.formatAccuracy(h2h.opponentStats.overallAccuracy, '—')}
            </div>
            <div className="text-xs text-ink-muted tabular-nums">
              White: {AccuracyService.formatAccuracy(h2h.opponentStats.whiteAccuracy, '—')} ({h2h.opponentStats.analysedWhiteGamesCount}g) · Black:{' '}
              {AccuracyService.formatAccuracy(h2h.opponentStats.blackAccuracy, '—')} ({h2h.opponentStats.analysedBlackGamesCount}g)
            </div>
          </div>
        </div>

        <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
          {h2h.focusStats.perGame.map((row) => (
            <Link
              key={row.gameId}
              to={buildReviewRoute(row.gameId)}
              className="flex items-center justify-between gap-3 px-4 py-3 min-h-[52px] hover:bg-surface-hover"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink truncate">
                  {row.game.white} vs {row.game.black}
                </div>
                <div className="text-xs text-ink-muted tabular-nums">
                  {row.game.date} · {row.game.result}
                </div>
              </div>
              <div className="text-xs font-semibold text-accent tabular-nums shrink-0">
                {row.isCompleted
                  ? AccuracyService.formatAccuracy(row.personalAccuracy, '—')
                  : 'Pending'}
              </div>
            </Link>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 space-y-4">
      <SubHeader
        backTo={buildBatchSubRoute(session.id, 'overview')}
        backLabel="Back to Batch Overview"
        title="Repeated Opponents"
        subtitle={
          roster.focus
            ? `Opponents with at least 2 batch games against ${roster.focus.username}`
            : 'Participants identified across this batch'
        }
      />

      {eligibleOpponents.length > 5 && (
        <div className="relative">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter opponents..."
            className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl bg-surface border border-edge text-sm text-ink placeholder:text-ink-muted"
          />
        </div>
      )}

      {filteredOpponents.length === 0 ? (
        <div className="p-6 rounded-2xl bg-surface border border-edge text-center space-y-2">
          <Users className="w-6 h-6 text-ink-muted mx-auto" />
          <div className="text-sm font-semibold text-ink">No repeated opponents yet</div>
          <p className="text-xs text-ink-secondary max-w-md mx-auto">
            Separate opponent breakdowns appear for opponents with 2 or more distinct selected games against{' '}
            {roster.focus?.username || 'the focus player'}.
            {roster.oneOffOpponentsCount > 0 &&
              ` ${roster.oneOffOpponentsCount} single-game opponents remain preserved in Analysed Games and personal totals.`}
          </p>
        </div>
      ) : (
        <>
          <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
            {displayedOpponents.map((opp) => (
              <button
                key={opp.playerId}
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.set('opponent', opp.playerId);
                  setSearchParams(next);
                }}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 min-h-[56px] hover:bg-surface-hover text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink truncate">{opp.username}</div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    {opp.gamesAgainstFocus} games · {opp.analysedAgainstFocus} analysed · Score{' '}
                    {opp.focusScoreSummary.wins}W-{opp.focusScoreSummary.draws}D-
                    {opp.focusScoreSummary.losses}L
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
              </button>
            ))}
          </div>
          {!search.trim() && filteredOpponents.length > 5 && (
            <button
              type="button"
              onClick={() => setShowAllOpponents((prev) => !prev)}
              className="w-full py-2.5 min-h-[44px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs font-semibold text-accent cursor-pointer"
            >
              {showAllOpponents
                ? 'Show Top 5'
                : `View All (${filteredOpponents.length} eligible opponents)`}
            </button>
          )}
        </>
      )}

      {roster.oneOffOpponentsCount > 0 && filteredOpponents.length > 0 && (
        <p className="text-xs text-ink-muted px-1">
          {roster.oneOffOpponentsCount} opponent(s) with 1 game are included in Analysed Games and personal statistics without separate opponent sub-reports.
        </p>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Ability & Radar View + Dimension Detail View                            */
/* -------------------------------------------------------------------------- */

export const BatchAbilitiesView: React.FC<{
  session: AnalysisSession;
  focusScope: PersonalPlayerScope | null;
  roster: BatchRosterSummary;
}> = ({ session, focusScope, roster }) => {
  const effectiveScope: PersonalPlayerScope | null = useMemo(() => {
    if (focusScope) return focusScope;
    const topParticipant = roster.participants[0];
    if (!topParticipant) return null;
    return {
      playerId: topParticipant.playerId,
      username: topParticipant.username,
      platform: topParticipant.platform,
    };
  }, [focusScope, roster.participants]);

  const overview = useMemo(() => {
    if (!effectiveScope) return null;
    return buildBatchAbilityOverview({
      games: roster.dedupedGames,
      resultsMap: session.completedResults,
      scope: effectiveScope,
    });
  }, [effectiveScope, roster.dedupedGames, session.completedResults]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-5">
      <SubHeader
        backTo={buildBatchSubRoute(session.id, 'overview')}
        backLabel="Back to Batch Overview"
        title="Ability & Radar"
        subtitle={
          effectiveScope
            ? `Evidence-based ability breakdown for ${effectiveScope.username}`
            : 'Complete at least one analysed game with an identifiable participant.'
        }
      />

      {!overview || overview.analysedGamesCount === 0 ? (
        <div className="p-8 rounded-2xl bg-surface border border-edge text-center text-sm text-ink-muted">
          Awaiting completed Stockfish analysis to compute ability dimensions.
        </div>
      ) : (
        <>
          <RadarChart
            title={`${overview.scopeName} Ability Profile`}
            scopeLabel={`Batch Scope · ${overview.scopeSideLabel}`}
            methodologyLabel={session.settings.preset}
            primaryName={overview.scopeName}
            primaryMetrics={overview.radarDimensions}
          />

          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted px-1">
              All 12 Dimensions (Tap for Evidence, Splits &amp; Positions)
            </h2>
            <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
              {overview.radarDimensions.map((dim) => {
                const detail = overview.detailsByKey[dim.key];
                return (
                  <Link
                    key={dim.key}
                    to={buildBatchSubRoute(session.id, 'abilities', { dimensionKey: dim.key })}
                    className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[60px] hover:bg-surface-hover transition-colors"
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
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
};

export const AbilityDimensionDetailPanel: React.FC<{
  detail: AbilityDimensionDetail;
  backTo: string;
  backLabel: string;
  onBack?: () => void;
}> = ({ detail, backTo, backLabel, onBack }) => (
  <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
    <SubHeader
      backTo={backTo}
      backLabel={backLabel}
      title={detail.label}
      subtitle={detail.meaning}
      onBack={onBack}
    />

    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <div className="bg-surface border border-edge rounded-xl p-3.5">
        <div className="text-xs text-ink-muted">Score</div>
        <div className="text-2xl font-bold text-ink tabular-nums mt-0.5">
          {detail.score !== null ? detail.score.toFixed(1) : '—'}
        </div>
        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
          {detail.evaluatedGames} games · {detail.evaluatedDecisions} decisions
        </div>
      </div>

      <div className="bg-surface border border-edge rounded-xl p-3.5">
        <div className="text-xs text-ink-muted">As White</div>
        <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
          {detail.whiteScore !== null ? detail.whiteScore.toFixed(1) : '—'}
        </div>
        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
          {detail.whiteGames} game{detail.whiteGames === 1 ? '' : 's'}
        </div>
      </div>

      <div className="bg-surface border border-edge rounded-xl p-3.5">
        <div className="text-xs text-ink-muted">As Black</div>
        <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
          {detail.blackScore !== null ? detail.blackScore.toFixed(1) : '—'}
        </div>
        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
          {detail.blackGames} game{detail.blackGames === 1 ? '' : 's'}
        </div>
      </div>

      <div className="bg-surface border border-edge rounded-xl p-3.5">
        <div className="text-xs text-ink-muted">Form Trend</div>
        <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
          {detail.trend.comparable && detail.trend.delta !== null
            ? `${detail.trend.delta > 0 ? '+' : ''}${detail.trend.delta.toFixed(1)}`
            : '—'}
        </div>
        <div className="text-[11px] text-ink-muted mt-0.5 line-clamp-1">
          {detail.trend.comparable ? 'Recent vs Earlier' : 'Need more games'}
        </div>
      </div>
    </div>

    {detail.insufficiencyReason && (
      <div className="p-3.5 rounded-xl bg-surface-subtle border border-edge text-sm text-ink-secondary flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 text-ink-muted shrink-0 mt-0.5" />
        <span>{detail.insufficiencyReason}</span>
      </div>
    )}

    <div className="p-3.5 rounded-xl bg-surface border border-edge text-xs text-ink-secondary space-y-1">
      <div className="font-semibold text-ink">Calculation &amp; Trend Observation</div>
      <p>{detail.formula}</p>
      <p className="text-ink-muted pt-1">{detail.trend.note}</p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <section className="bg-surface border border-edge rounded-2xl p-4 space-y-3">
        <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-accent" />
          <span>Strongest Examples</span>
        </h2>
        {detail.strongestExamples.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No move-level strongest examples recorded in this sample yet.
          </p>
        ) : (
          <div className="space-y-2">
            {detail.strongestExamples.map((ex, i) => (
              <Link
                key={`${ex.gameId}_${ex.preMovePly}_${i}`}
                to={ex.reviewUrl}
                className="block p-3 rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover transition-colors"
              >
                <div className="text-xs font-semibold text-ink truncate">{ex.title}</div>
                <div className="text-xs text-accent font-medium mt-0.5">{ex.summaryText}</div>
                <div className="text-[11px] text-ink-muted mt-0.5">Open pre-move position →</div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="bg-surface border border-edge rounded-2xl p-4 space-y-3">
        <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
          <Target className="w-4 h-4 text-danger" />
          <span>Costly Positions &amp; Practice</span>
        </h2>
        {detail.weakestExamples.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No costly mistakes matching this ability dimension were found.
          </p>
        ) : (
          <div className="space-y-2">
            {detail.weakestExamples.map((ex, i) => (
              <div
                key={`${ex.gameId}_${ex.preMovePly}_${i}`}
                className="p-3 rounded-xl bg-surface-subtle border border-edge space-y-2"
              >
                <div>
                  <div className="text-xs font-semibold text-ink truncate">{ex.title}</div>
                  <div className="text-xs text-danger font-medium mt-0.5">{ex.summaryText}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={ex.reviewUrl}
                    className="px-2.5 py-1.5 min-h-[32px] rounded-lg bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink"
                  >
                    Open Position
                  </Link>
                  {ex.drillUrl && (
                    <Link
                      to={ex.drillUrl}
                      className="px-2.5 py-1.5 min-h-[32px] rounded-lg bg-accent/15 text-accent text-xs font-semibold"
                    >
                      Practice Drill
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  </div>
);

export const BatchAbilityDetailView: React.FC<{
  session: AnalysisSession;
  dimensionKey: RadarDimensionKey;
  focusScope: PersonalPlayerScope | null;
  roster: BatchRosterSummary;
}> = ({ session, dimensionKey, focusScope, roster }) => {
  const effectiveScope: PersonalPlayerScope | null = useMemo(() => {
    if (focusScope) return focusScope;
    const p = roster.participants[0];
    return p ? { playerId: p.playerId, username: p.username, platform: p.platform } : null;
  }, [focusScope, roster.participants]);

  const overview = useMemo(() => {
    if (!effectiveScope) return null;
    return buildBatchAbilityOverview({
      games: roster.dedupedGames,
      resultsMap: session.completedResults,
      scope: effectiveScope,
    });
  }, [effectiveScope, roster.dedupedGames, session.completedResults]);

  const detail = overview?.detailsByKey[dimensionKey];
  if (!detail) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-5 space-y-4">
        <SubHeader
          backTo={buildBatchSubRoute(session.id, 'abilities')}
          backLabel="Back to Ability & Radar"
          title="Ability Detail Unavailable"
        />
        <p className="text-sm text-ink-secondary">
          This skill dimension could not be resolved for the current session.
        </p>
      </div>
    );
  }

  return (
    <AbilityDimensionDetailPanel
      detail={detail}
      backTo={buildBatchSubRoute(session.id, 'abilities')}
      backLabel={`Back to ${overview.scopeName} Ability & Radar`}
    />
  );
};

/* -------------------------------------------------------------------------- */
/* 4. Move Statistics View (`/analysis/session/:id/moves`)                    */
/* -------------------------------------------------------------------------- */

export const BatchMovesView: React.FC<{
  session: AnalysisSession;
  personalStats: PersonalBatchStats;
  roster: BatchRosterSummary;
}> = ({ session, personalStats, roster }) => {
  const rows: Array<{ label: string; count: number; tone: string }> = [
    { label: 'Brilliant (!!)', count: personalStats.classifications.brilliant, tone: 'text-teal-400' },
    { label: 'Great (!)', count: personalStats.classifications.great, tone: 'text-sky-400' },
    { label: 'Best', count: personalStats.classifications.best, tone: 'text-accent' },
    { label: 'Excellent', count: personalStats.classifications.excellent, tone: 'text-accent' },
    { label: 'Good', count: personalStats.classifications.good, tone: 'text-ink-secondary' },
    { label: 'Book', count: personalStats.classifications.book, tone: 'text-ink-muted' },
    { label: 'Inaccuracy (?!) ', count: personalStats.classifications.inaccuracy, tone: 'text-amber-400' },
    { label: 'Mistake (?)', count: personalStats.classifications.mistake, tone: 'text-orange-400' },
    { label: 'Missed Win', count: personalStats.classifications.missed_win, tone: 'text-orange-400' },
    { label: 'Blunder (??)', count: personalStats.classifications.blunder, tone: 'text-danger' },
    { label: 'Forced', count: personalStats.classifications.forced, tone: 'text-ink-muted' },
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
      <SubHeader
        backTo={buildBatchSubRoute(session.id, 'overview')}
        backLabel="Back to Batch Overview"
        title="Move Statistics"
        subtitle={
          roster.focus
            ? `Personal moves made strictly by ${roster.focus.username} (${personalStats.analysedPersonalGamesCount} analysed games)`
            : 'Select a specific focus player on the Overview to isolate single-side move statistics.'
        }
      />

      {!roster.focus ? (
        <div className="p-6 rounded-2xl bg-surface border border-edge text-sm text-ink-secondary">
          This batch is currently in neutral multi-player mode. Select a player from the Batch Overview to inspect individual move classifications without mixing opponents.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-surface border border-edge rounded-xl p-3.5">
              <div className="text-xs text-ink-muted">Evaluated Moves</div>
              <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
                {personalStats.moveCounts.evaluatedMoves}
              </div>
            </div>
            <div className="bg-surface border border-edge rounded-xl p-3.5">
              <div className="text-xs text-ink-muted">Decisions</div>
              <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
                {personalStats.moveCounts.meaningfulDecisions}
              </div>
            </div>
            <div className="bg-surface border border-edge rounded-xl p-3.5">
              <div className="text-xs text-ink-muted">Unevaluated</div>
              <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
                {personalStats.moveCounts.unevaluatedMoves}
              </div>
            </div>
            <div className="bg-surface border border-edge rounded-xl p-3.5">
              <div className="text-xs text-ink-muted">Total Moves</div>
              <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
                {personalStats.moveCounts.totalMoves}
              </div>
            </div>
          </div>

          <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
            {rows.map((r) => (
              <div key={r.label} className="flex items-center justify-between px-4 py-3 text-sm">
                <span className={`font-semibold ${r.tone}`}>{r.label}</span>
                <span className="font-bold text-ink tabular-nums">{r.count}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Diagnostics View (`/analysis/session/:id/diagnostics`)                  */
/* -------------------------------------------------------------------------- */

export const BatchDiagnosticsView: React.FC<{
  session: AnalysisSession;
  capabilities: DeviceCapabilities | null;
  onRetryFailed: () => void;
  onSkipCurrent: () => void;
}> = ({ session, capabilities, onRetryFailed, onSkipCurrent }) => {
  const isIdle = session.status !== 'running' && session.status !== 'stopped';
  const busyWorkers = isIdle ? 0 : session.workerStats?.busyWorkers ?? 1;
  const readyWorkers = isIdle ? 0 : session.workerStats?.readyWorkers ?? busyWorkers;
  const maxWorkers = session.workerStats?.maxWorkers ?? 1;
  const activeWorkers = session.workerStats?.activeWorkers || [];
  const failedCount = session.failedGameIds?.length || 0;

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-5">
      <SubHeader
        backTo={buildBatchSubRoute(session.id, 'overview')}
        backLabel="Back to Batch Overview"
        title="Engine & Worker Diagnostics"
        subtitle="Stockfish 19 Web Worker execution, measured throughput, and active position boards."
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-surface border border-edge rounded-xl p-3.5">
          <div className="text-xs text-ink-muted">Busy Workers</div>
          <div className="text-2xl font-bold text-ink tabular-nums mt-0.5">{busyWorkers}</div>
          <div className="text-[11px] text-ink-muted mt-0.5">
            Ready: {readyWorkers} · Pool cap: {maxWorkers}
          </div>
        </div>

        <div className="bg-surface border border-edge rounded-xl p-3.5">
          <div className="text-xs text-ink-muted">Throughput</div>
          <div className="text-2xl font-bold text-ink tabular-nums mt-0.5">
            {session.workerStats?.gamesPerMinute !== null &&
            session.workerStats?.gamesPerMinute !== undefined
              ? `${session.workerStats.gamesPerMinute.toFixed(1)} g/m`
              : '—'}
          </div>
          <div className="text-[11px] text-ink-muted mt-0.5">
            {session.workerStats?.avgPliesPerSec
              ? `${session.workerStats.avgPliesPerSec.toFixed(1)} plies/s`
              : 'Measured after completions'}
          </div>
        </div>

        <div className="bg-surface border border-edge rounded-xl p-3.5">
          <div className="text-xs text-ink-muted">Engine Setting</div>
          <div className="text-base font-bold text-ink mt-1 truncate">
            d{session.settings.depth} · {session.settings.hashMb}MB
          </div>
          <div className="text-[11px] text-ink-muted mt-0.5 capitalize">
            Variant: {session.engineVariant || session.settings.engineVariant || 'auto'}
          </div>
        </div>

        <div className="bg-surface border border-edge rounded-xl p-3.5">
          <div className="text-xs text-ink-muted">Device Hint</div>
          <div className="text-base font-bold text-ink tabular-nums mt-1">
            {capabilities ? `${capabilities.hardwareConcurrency} cores` : '—'}
          </div>
          <div className="text-[11px] text-ink-muted mt-0.5">
            {capabilities?.deviceMemoryGb
              ? `Browser cap hint: ${capabilities.deviceMemoryGb} GB`
              : 'Memory cap hint unavailable'}
          </div>
        </div>
      </div>

      {session.workerStats?.workerReason && (
        <div className="p-3 rounded-xl bg-surface-subtle border border-edge text-xs text-ink-secondary flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-accent shrink-0" />
            <span>{session.workerStats.workerReason}</span>
          </div>
          {((session.workerStats.cacheHits ?? 0) > 0 || (session.workerStats.cacheMisses ?? 0) > 0) && (
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              Eval cache: {session.workerStats.cacheHits ?? 0} hits / {session.workerStats.cacheMisses ?? 0} misses
            </span>
          )}
        </div>
      )}

      {failedCount > 0 && (
        <div className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-danger font-semibold">
            {failedCount} failed game(s) recorded in queue.
          </div>
          <button
            type="button"
            onClick={onRetryFailed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-danger text-white text-xs font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Retry Failed</span>
          </button>
        </div>
      )}

      {!isIdle && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSkipCurrent}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink"
          >
            <SkipForward className="w-4 h-4 text-ink-muted" />
            <span>Skip Stuck Game</span>
          </button>
        </div>
      )}

      {/* Active Worker Telemetry Boards */}
      {activeWorkers.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeWorkers.map((w) => (
            <div
              key={`${w.workerIndex}_${w.gameId}`}
              className="bg-surface border border-edge rounded-2xl p-4 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink truncate">
                  Worker #{w.workerIndex + 1}: {w.gameTitle}
                </span>
                <span className="text-accent font-semibold tabular-nums shrink-0">
                  Ply {w.currentPly}/{w.totalPlies}
                </span>
              </div>
              <div className="text-ink-muted tabular-nums">
                {w.runtimeId && <div className="break-all">{w.runtimeId}</div>}
                {w.depth ? `Depth ${w.depth}` : 'Searching...'}
                {w.nps ? ` · ${Math.round(w.nps / 1000)} kN/s` : ''}
              </div>
              {w.pv && w.pv.length > 0 && (
                <div className="font-mono text-[11px] text-ink-secondary bg-app border border-edge rounded-lg p-2 truncate">
                  PV: {w.pv.slice(0, 6).join(' ')}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : session.currentPositionFen ? (
        <div className="bg-surface border border-edge rounded-2xl p-4 space-y-3 max-w-md">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-ink">Last Active Board</span>
            <span className="text-ink-muted tabular-nums">
              Ply {session.currentPly}/{session.totalPliesInCurrentGame}
            </span>
          </div>
          <div className="pointer-events-none max-w-[260px]">
            <ChessBoard
              fen={session.currentPositionFen}
              interactive={false}
              theme={session.settings.boardTheme || 'green'}
            />
          </div>
          {session.telemetry && (
            <div className="text-xs text-ink-muted tabular-nums">
              Depth {session.telemetry.depth} · {Math.round(session.telemetry.nps / 1000)} kN/s
            </div>
          )}
        </div>
      ) : (
        <div className="p-6 rounded-2xl bg-surface border border-edge text-center text-xs text-ink-muted flex items-center justify-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-accent" />
          <span>All workers are idle (0 busy / 0 active searches).</span>
        </div>
      )}
    </div>
  );
};
