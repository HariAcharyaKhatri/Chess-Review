import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  Users,
  Cpu,
  Target,
  Swords,
  Scale,
  ListChecks,
  FileBarChart2,
} from 'lucide-react';
import { AnalysisSession } from '../../types/chess';
import { PlayerIdentity } from '../../types/playerIntelligence';
import {
  BatchRosterSummary,
  PersonalBatchStats,
  PersonalPlayerScope,
  attachCompletionCountsToOpponents,
  computePersonalBatchMetrics,
  deriveBatchRoster,
} from '../../chess/personalBatchSelector';
import { buildBatchAbilityOverview } from '../../services/abilityDetailService';
import { AccuracyService } from '../../chess/accuracy';
import {
  buildBatchSubRoute,
  buildCompareRoute,
  buildReportRoute,
  buildReviewRoute,
} from '../../utils/routes';
import { RadarChart } from '../RadarChart/RadarChart';
import { ChessBoard } from '../ChessBoard/ChessBoard';

interface BatchReportDashboardProps {
  session: AnalysisSession;
  roster?: BatchRosterSummary;
  personalStats?: PersonalBatchStats;
  focusScope?: PersonalPlayerScope | null;
  identities?: PlayerIdentity[];
  onSelectFocusPlayer?: (scope: PersonalPlayerScope | null) => void;
  showLaptopPreview?: boolean;
}

export const BatchReportDashboard: React.FC<BatchReportDashboardProps> = ({
  session,
  roster: propRoster,
  personalStats: propStats,
  focusScope: propScope,
  identities,
  onSelectFocusPlayer,
  showLaptopPreview = true,
}) => {
  const roster = useMemo(
    () =>
      propRoster ||
      deriveBatchRoster(session.games, {
        explicitPlayer: session.player,
        explicitPlayerId: session.focusPlayerId,
        explicitPlatform: session.focusPlatform || session.platform,
        identities,
      }),
    [propRoster, session.games, session.player, session.focusPlayerId, session.focusPlatform, session.platform, identities]
  );

  const effectiveScope: PersonalPlayerScope | null = useMemo(() => {
    if (propScope !== undefined) return propScope;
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
  }, [propScope, roster.focus, session.player, session.focusPlayerId, session.focusPlatform, session.platform]);

  const personalStats = useMemo(() => {
    if (propStats) return propStats;
    return computePersonalBatchMetrics({
      games: roster.dedupedGames,
      resultsMap: session.completedResults,
      scope: effectiveScope,
      weightMode: session.weightMode || 'game',
    });
  }, [propStats, roster.dedupedGames, session.completedResults, effectiveScope, session.weightMode]);

  const eligibleOpponents = useMemo(
    () => attachCompletionCountsToOpponents(roster.eligibleOpponents, session.completedResults),
    [roster.eligibleOpponents, session.completedResults]
  );

  // Neutral participant summaries ONLY used when no focus player is active (e.g. WCC head-to-head match)
  const neutralParticipantStats = useMemo(() => {
    if (effectiveScope) return [];
    return roster.participants.slice(0, 4).map((p) => ({
      participant: p,
      stats: computePersonalBatchMetrics({
        games: roster.dedupedGames,
        resultsMap: session.completedResults,
        scope: {
          playerId: p.playerId,
          username: p.username,
          platform: p.platform,
          aliases: p.aliases,
          linkedPlayerIds: p.linkedPlayerIds,
        },
        weightMode: session.weightMode || 'game',
      }),
    }));
  }, [effectiveScope, roster.participants, roster.dedupedGames, session.completedResults, session.weightMode]);

  // Compact radar memoized strictly on completed game IDs (never redrawn on telemetry ply/nps ticks!)
  const completedIdsSignature = session.completedGameIds.join(',');
  const abilityPreview = useMemo(() => {
    const scopeForRadar =
      effectiveScope ||
      (roster.participants[0]
        ? {
            playerId: roster.participants[0].playerId,
            username: roster.participants[0].username,
            platform: roster.participants[0].platform,
          }
        : null);
    if (!scopeForRadar || session.completedGameIds.length === 0) return null;
    return buildBatchAbilityOverview({
      games: roster.dedupedGames,
      resultsMap: session.completedResults,
      scope: scopeForRadar,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedIdsSignature, effectiveScope?.playerId, effectiveScope?.username]);

  const compareLinkUrl = useMemo(() => {
    if (roster.participants.length < 2) return null;
    return buildCompareRoute({
      sessionId: session.id,
      scope: 'batch',
      mode: 'players',
      players: roster.participants.slice(0, 2).map((p) => p.username),
    });
  }, [roster.participants, session.id]);

  const isHeadToHeadMatch =
    !effectiveScope &&
    roster.focusMode === 'ambiguous_match' &&
    roster.participants.length === 2;

  const secondaryAbilityPreview = useMemo(() => {
    if (!isHeadToHeadMatch || session.completedGameIds.length === 0) return null;
    const p2 = roster.participants[1];
    return buildBatchAbilityOverview({
      games: roster.dedupedGames,
      resultsMap: session.completedResults,
      scope: {
        playerId: p2.playerId,
        username: p2.username,
        platform: p2.platform,
        aliases: p2.aliases,
        linkedPlayerIds: p2.linkedPlayerIds,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedIdsSignature, isHeadToHeadMatch, roster.participants]);
  const recentCompleted = useMemo(() => {
    return personalStats.perGame.filter((r) => r.isCompleted).slice(-5).reverse();
  }, [personalStats.perGame]);

  const primaryMovesSummary = effectiveScope
    ? `${personalStats.classifications.brilliant} Brilliant · ${personalStats.classifications.blunder} Blunder`
    : `${personalStats.sessionCompletedGames} games processed`;

  return (
    <div className="space-y-4" data-testid="batch-intelligence-dashboard">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Main Column: Personal Headline Stats + Navigation Rows */}
        <div className="lg:col-span-7 space-y-4">
          {effectiveScope ? (
            <section
              aria-label="Personal batch accuracy summary"
              className="bg-surface border border-edge rounded-2xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted truncate">
                    {effectiveScope.username} Accuracy
                  </div>
                  <div
                    data-testid="personal-accuracy-headline"
                    className="text-3xl sm:text-4xl font-bold text-ink tabular-nums tracking-tight mt-0.5"
                  >
                    {AccuracyService.formatAccuracy(personalStats.overallAccuracy, '—')}
                  </div>
                  <div className="text-xs text-ink-secondary tabular-nums mt-0.5">
                    {personalStats.analysedPersonalGamesCount > 0
                      ? `${personalStats.analysedPersonalGamesCount} personal game${
                          personalStats.analysedPersonalGamesCount === 1 ? '' : 's'
                        } (${personalStats.weightMode === 'decision' ? 'decision-weighted' : 'game-weighted'})`
                      : 'Awaiting analysis'}
                    {personalStats.excludedGamesCount > 0 &&
                      ` · ${personalStats.excludedGamesCount} batch game${
                        personalStats.excludedGamesCount === 1 ? '' : 's'
                      } excluded`}
                  </div>
                </div>

                {roster.participants.length > 1 && onSelectFocusPlayer && (
                  <button
                    type="button"
                    onClick={() => onSelectFocusPlayer(null)}
                    className="text-xs text-ink-muted hover:text-ink underline py-1 px-2 shrink-0"
                  >
                    Switch scope
                  </button>
                )}
              </div>

              {/* Supporting metrics strictly scoped to Focus Player */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-edge text-xs">
                <div className="p-2.5 rounded-xl bg-surface-subtle border border-edge">
                  <div className="text-ink-muted">As White</div>
                  <div
                    data-testid="personal-white-accuracy"
                    className="text-base sm:text-lg font-bold text-ink tabular-nums mt-0.5"
                  >
                    {AccuracyService.formatAccuracy(personalStats.whiteAccuracy, '—')}
                  </div>
                  <div className="text-[11px] text-ink-muted tabular-nums">
                    {personalStats.analysedWhiteGamesCount} game
                    {personalStats.analysedWhiteGamesCount === 1 ? '' : 's'}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-surface-subtle border border-edge">
                  <div className="text-ink-muted">As Black</div>
                  <div
                    data-testid="personal-black-accuracy"
                    className="text-base sm:text-lg font-bold text-ink tabular-nums mt-0.5"
                  >
                    {AccuracyService.formatAccuracy(personalStats.blackAccuracy, '—')}
                  </div>
                  <div className="text-[11px] text-ink-muted tabular-nums">
                    {personalStats.analysedBlackGamesCount} game
                    {personalStats.analysedBlackGamesCount === 1 ? '' : 's'}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-surface-subtle border border-edge">
                  <div className="text-ink-muted">Personal ACPL</div>
                  <div
                    data-testid="personal-acpl"
                    className="text-base sm:text-lg font-bold text-ink tabular-nums mt-0.5"
                  >
                    {personalStats.acpl !== null ? `${Math.round(personalStats.acpl)} cp` : '—'}
                  </div>
                  <div className="text-[11px] text-ink-muted tabular-nums">
                    {personalStats.outcomes.finishedGames > 0
                      ? `${personalStats.outcomes.wins}W-${personalStats.outcomes.draws}D-${personalStats.outcomes.losses}L`
                      : personalStats.ongoingPersonalGamesCount > 0
                        ? `${personalStats.ongoingPersonalGamesCount} ongoing`
                        : '—'}
                  </div>
                </div>
              </div>
            </section>
          ) : (
            /* Neutral Match / Mixed Batch Overview */
            <section
              aria-label="Neutral match participant overview"
              className="bg-surface border border-edge rounded-2xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    {isHeadToHeadMatch
                      ? `Tournament Match Report: ${roster.participants[0].username} vs ${roster.participants[1].username}`
                      : 'Neutral Match Overview'}
                  </div>
                  <div className="text-xs text-ink-secondary mt-0.5 flex flex-wrap items-center gap-2 tabular-nums">
                    <span className="font-semibold text-ink">
                      {personalStats.sessionCompletedGames}/{personalStats.sessionTotalGames} Completed
                    </span>
                    <span>·</span>
                    <span>
                      {personalStats.sessionCompletedGames} / {personalStats.sessionTotalGames} Analysed
                    </span>
                    <span>· Tap any player to isolate personal statistics.</span>
                  </div>
                </div>
                {compareLinkUrl && (
                  <Link
                    to={compareLinkUrl}
                    data-testid="batch-compare-players-link"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl bg-surface-selected border border-accent/40 text-accent text-xs font-semibold"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    <span>Compare Players</span>
                  </Link>
                )}
              </div>

              {isHeadToHeadMatch && (
                <div className="grid grid-cols-3 gap-2 text-[11px] text-ink-muted border-b border-edge pb-2 tabular-nums">
                  <div>
                    <span className="block">White Acc</span>
                    <strong className="text-ink">
                      {AccuracyService.formatAccuracy(neutralParticipantStats[0]?.stats.whiteAccuracy, '—')} /{' '}
                      {AccuracyService.formatAccuracy(neutralParticipantStats[1]?.stats.whiteAccuracy, '—')}
                    </strong>
                  </div>
                  <div>
                    <span className="block">Black Acc</span>
                    <strong className="text-ink">
                      {AccuracyService.formatAccuracy(neutralParticipantStats[0]?.stats.blackAccuracy, '—')} /{' '}
                      {AccuracyService.formatAccuracy(neutralParticipantStats[1]?.stats.blackAccuracy, '—')}
                    </strong>
                  </div>
                  <div>
                    <span className="block">W / B ACPL</span>
                    <strong className="text-ink">
                      {neutralParticipantStats[0]?.stats.acpl !== null && neutralParticipantStats[0]?.stats.acpl !== undefined
                        ? Math.round(neutralParticipantStats[0].stats.acpl)
                        : '—'}{' '}
                      /{' '}
                      {neutralParticipantStats[1]?.stats.acpl !== null && neutralParticipantStats[1]?.stats.acpl !== undefined
                        ? Math.round(neutralParticipantStats[1].stats.acpl)
                        : '—'}
                    </strong>
                  </div>
                </div>
              )}

              {neutralParticipantStats.length === 0 ? (
                <div className="text-xs text-ink-muted py-2">
                  No identifiable player names found in this batch.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {neutralParticipantStats.map(({ participant, stats }) => (
                    <button
                      key={participant.playerId}
                      type="button"
                      onClick={() =>
                        onSelectFocusPlayer?.({
                          playerId: participant.playerId,
                          username: participant.username,
                          platform: participant.platform,
                          aliases: participant.aliases,
                          linkedPlayerIds: participant.linkedPlayerIds,
                        })
                      }
                      className="text-left p-3 rounded-xl bg-surface-subtle border border-edge hover:border-accent/50 hover:bg-surface-hover transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-ink truncate">
                          {participant.username}
                        </span>
                        <span className="text-base font-bold text-accent tabular-nums">
                          {AccuracyService.formatAccuracy(stats.overallAccuracy, '—')}
                        </span>
                      </div>
                      <div
                        data-testid="batch-participant-score"
                        className="text-xs font-medium text-ink-secondary tabular-nums"
                      >
                        {stats.outcomes.displayText}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[11px] text-ink-muted tabular-nums pt-1 border-t border-edge">
                        <div>
                          <span>W Acc</span>
                          <div className="font-semibold text-ink">
                            {AccuracyService.formatAccuracy(stats.whiteAccuracy, '—')}
                          </div>
                        </div>
                        <div>
                          <span>B Acc</span>
                          <div className="font-semibold text-ink">
                            {AccuracyService.formatAccuracy(stats.blackAccuracy, '—')}
                          </div>
                        </div>
                        <div>
                          <span>ACPL</span>
                          <div className="font-semibold text-ink">
                            {stats.acpl !== null ? `${Math.round(stats.acpl)} cp` : '—'}
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Primary Navigation Rows -> Typed Batch Detail Subpages */}
          <nav aria-label="Batch sections" className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
            <Link
              to={buildBatchSubRoute(session.id, 'games')}
              className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[52px] hover:bg-surface-hover transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Swords className="w-4 h-4 text-accent shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">Analysed Games</div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    {personalStats.sessionCompletedGames} / {personalStats.sessionTotalGames} processed
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
            </Link>

            <Link
              to={buildBatchSubRoute(session.id, 'abilities')}
              className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[52px] hover:bg-surface-hover transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Target className="w-4 h-4 text-accent shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">Ability &amp; Radar</div>
                  <div className="text-xs text-ink-muted">
                    12 skill dimensions &amp; concrete pre-move examples
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
            </Link>

            <Link
              to={buildBatchSubRoute(session.id, 'moves')}
              className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[52px] hover:bg-surface-hover transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <ListChecks className="w-4 h-4 text-accent shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">Move Statistics</div>
                  <div className="text-xs text-ink-muted truncate">{primaryMovesSummary}</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
            </Link>

            <Link
              to={buildBatchSubRoute(session.id, 'opponents')}
              className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[52px] hover:bg-surface-hover transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Users className="w-4 h-4 text-accent shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">Opponents</div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    {eligibleOpponents.length > 0
                      ? `${eligibleOpponents.length} repeat opponent${eligibleOpponents.length === 1 ? '' : 's'} (2+ games)`
                      : `${roster.uniqueOpponentsCount} unique opponent${roster.uniqueOpponentsCount === 1 ? '' : 's'}`}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
            </Link>

            <Link
              to={buildBatchSubRoute(session.id, 'diagnostics')}
              className="flex items-center justify-between gap-3 px-4 py-3 min-h-[48px] hover:bg-surface-hover transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Cpu className="w-4 h-4 text-ink-muted shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink-secondary">Engine Diagnostics</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
            </Link>
          </nav>

          {/* Compact Compare shortcut when neutral/multi-player match */}
          {effectiveScope && compareLinkUrl && (
            <div className="flex justify-end px-1">
              <Link
                to={compareLinkUrl}
                data-testid="batch-compare-players-link"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
              >
                <Scale className="w-3.5 h-3.5" />
                <span>Compare batch participants →</span>
              </Link>
            </div>
          )}
        </div>

        {/* Laptop Secondary Column: Compact Radar Preview + Active Board + Top 5 Opponents + Recent 5 Completed */}
        {showLaptopPreview && (
          <div className="hidden lg:flex lg:col-span-5 flex-col gap-4">
            {abilityPreview && abilityPreview.analysedGamesCount > 0 && (
              <div className="bg-surface border border-edge rounded-2xl p-3 space-y-2">
                <RadarChart
                  compact
                  selectableDimensions={false}
                  title={
                    isHeadToHeadMatch && secondaryAbilityPreview
                      ? `${abilityPreview.scopeName} vs ${secondaryAbilityPreview.scopeName} — Batch Match Skill Radar`
                      : `${abilityPreview.scopeName} Radar`
                  }
                  scopeLabel={abilityPreview.scopeSideLabel}
                  primaryName={abilityPreview.scopeName}
                  primaryMetrics={abilityPreview.radarDimensions}
                  secondaryName={secondaryAbilityPreview?.scopeName}
                  secondaryMetrics={secondaryAbilityPreview?.radarDimensions}
                />
              </div>
            )}

            {session.currentPositionFen && session.status === 'running' && (
              <div className="bg-surface border border-edge rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink truncate">
                    {session.games[session.currentGameIndex]
                      ? `${session.games[session.currentGameIndex].white} vs ${session.games[session.currentGameIndex].black}`
                      : 'Active Position'}
                  </span>
                  <span className="text-accent font-semibold tabular-nums shrink-0">
                    Ply {session.currentPly}/{session.totalPliesInCurrentGame}
                  </span>
                </div>
                <div className="max-w-[230px] mx-auto pointer-events-none">
                  <ChessBoard
                    fen={session.currentPositionFen}
                    interactive={false}
                    theme={session.settings.boardTheme || 'green'}
                  />
                </div>
              </div>
            )}

            {/* At most 5 eligible opponents on Overview */}
            {eligibleOpponents.length > 0 && (
              <div className="bg-surface border border-edge rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">Top Repeated Opponents</span>
                  <Link
                    to={buildBatchSubRoute(session.id, 'opponents')}
                    className="text-accent hover:underline font-medium"
                  >
                    View All ({eligibleOpponents.length})
                  </Link>
                </div>
                <div className="divide-y divide-edge">
                  {eligibleOpponents.slice(0, 5).map((opp) => (
                    <Link
                      key={opp.playerId}
                      to={buildBatchSubRoute(session.id, 'opponents', { opponentKey: opp.playerId })}
                      className="flex items-center justify-between py-2 text-xs hover:text-accent transition-colors"
                    >
                      <span className="font-medium text-ink truncate">{opp.username}</span>
                      <span className="text-ink-muted tabular-nums shrink-0">
                        {opp.gamesAgainstFocus}g · {opp.focusScoreSummary.wins}W-
                        {opp.focusScoreSummary.draws}D-{opp.focusScoreSummary.losses}L
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Recent completed snapshot (<= 5 rows) */}
            {recentCompleted.length > 0 && (
              <div className="bg-surface border border-edge rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">Recent Completed</span>
                  <Link
                    to={buildBatchSubRoute(session.id, 'games')}
                    className="text-accent hover:underline font-medium"
                  >
                    All ({personalStats.sessionCompletedGames})
                  </Link>
                </div>
                <div className="divide-y divide-edge">
                  {recentCompleted.map((row) => (
                    <div
                      key={row.gameId}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <Link
                        to={buildReviewRoute(row.gameId)}
                        className="min-w-0 flex-1 hover:text-accent transition-colors truncate"
                      >
                        <span className="font-medium text-ink">
                          {row.side !== 'none'
                            ? `${row.side === 'w' ? 'W' : 'B'} vs ${row.opponentName}`
                            : `${row.game.white} vs ${row.game.black}`}
                        </span>
                      </Link>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="font-semibold text-ink">
                          {row.side !== 'none'
                            ? AccuracyService.formatAccuracy(row.personalAccuracy, '—')
                            : `${AccuracyService.formatAccuracy(row.whiteAccuracy, '—')}`}
                        </span>
                        <Link
                          to={buildReportRoute(row.gameId)}
                          title="Full report"
                          className="text-ink-muted hover:text-accent"
                        >
                          <FileBarChart2 className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
