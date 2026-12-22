import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Play,
  Cpu,
  Upload,
  Library,
  Search,
  ChevronRight,
  Clock,
  Swords,
  AlertCircle,
  Gamepad2,
  GraduationCap,
} from 'lucide-react';
import { OnboardingModal } from '../components/Onboarding/OnboardingModal';
import {
  getPrimaryProfile,
  hasCompletedOnboarding,
  subscribePrimaryProfile,
  PrimaryProfile,
} from '../services/primaryProfileService';
import { ChessComImporter } from '../services/chessComImporter';
import { LichessImporter } from '../services/lichessImporter';
import { PgnParser } from '../chess/pgnParser';
import { storageService } from '../storage/indexedDb';
import { AnalysisSession, GameAnalysisResult, GameMetadata } from '../types/chess';
import { AccuracyService } from '../chess/accuracy';
import {
  buildBatchAnalysisRoute,
  buildBatchSubRoute,
  buildReviewRoute,
} from '../utils/routes';
import { PlayerIdentityService } from '../services/playerIdentityService';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();

  const [source, setSource] = useState<'chesscom' | 'lichess' | 'pgn'>('chesscom');
  const [username, setUsername] = useState('');
  const [pgnInput, setPgnInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [recentGames, setRecentGames] = useState<GameMetadata[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [activeSession, setActiveSession] = useState<AnalysisSession | null>(null);
  const [primaryProfile, setPrimaryProfile] = useState<PrimaryProfile | null>(() =>
    getPrimaryProfile()
  );
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);

  useEffect(() => {
    const unsub = subscribePrimaryProfile((p) => {
      setPrimaryProfile(p);
      if (p) setShowOnboarding(false);
    });
    return unsub;
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
      storageService.getAllSessions(),
    ])
      .then(([games, results, sessions]) => {
        if (!active) return;
        const sortedGames = [...games]
          .sort((a, b) => (b.endTime || 0) - (a.endTime || 0) || b.date.localeCompare(a.date))
          .slice(0, 5);
        setRecentGames(sortedGames);
        setShowOnboarding(!hasCompletedOnboarding() && games.length === 0);
        setResultsMap(new Map(results.map((r) => [r.gameId, r])));

        const sortedSessions = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const runningOrPaused = sortedSessions.find(
          (s) => s.status === 'running' || s.status === 'paused' || s.status === 'stopped' || s.status === 'pending'
        );
        setActiveSession(runningOrPaused || sortedSessions[0] || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleQuickAction = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      if (source === 'chesscom') {
        const cleanUser = username.trim();
        if (!cleanUser) throw new Error('Enter a Chess.com username.');
        const games = await ChessComImporter.fetchGames(cleanUser, 10);
        if (games.length === 0) throw new Error('No eligible games found for this Chess.com account.');
        await storageService.saveGamesIdempotent(games);
        navigate(
          buildBatchAnalysisRoute(
            games.map((g) => g.id),
            {
              player: cleanUser,
              playerId: PlayerIdentityService.buildStablePlayerId('chesscom', cleanUser),
              platform: 'chesscom',
            }
          )
        );
      } else if (source === 'lichess') {
        const cleanUser = username.trim();
        if (!cleanUser) throw new Error('Enter a Lichess username.');
        const games = await LichessImporter.fetchGames(cleanUser, 10);
        if (games.length === 0) throw new Error('No eligible games found for this Lichess account.');
        await storageService.saveGamesIdempotent(games);
        navigate(
          buildBatchAnalysisRoute(
            games.map((g) => g.id),
            {
              player: cleanUser,
              playerId: PlayerIdentityService.buildStablePlayerId('lichess', cleanUser),
              platform: 'lichess',
            }
          )
        );
      } else {
        if (!pgnInput.trim()) throw new Error('Paste a PGN to review.');
        const parsed = PgnParser.parseMultiPgn(pgnInput);
        if (parsed.length === 0) throw new Error('No valid PGN game could be parsed.');
        const metaGames: GameMetadata[] = parsed.map((p) => p.metadata);
        const { savedGames } = await storageService.saveGamesIdempotent(metaGames);
        const firstId = (savedGames[0] || metaGames[0]).id;
        navigate(buildReviewRoute(firstId, { autoReview: true, source: 'import' }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start.');
    } finally {
      setIsLoading(false);
    }
  };

  const sessionPct =
    activeSession && activeSession.gameIds.length > 0
      ? Math.round((activeSession.completedGameIds.length / activeSession.gameIds.length) * 100)
      : 0;

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
      {showOnboarding && (
        <OnboardingModal
          onComplete={(prof) => {
            setPrimaryProfile(prof);
            setShowOnboarding(false);
            if (prof && prof.platform !== 'guest') {
              setSource(prof.platform);
              setUsername(prof.username);
            }
          }}
        />
      )}

      {/* Focused Workspace Header & Primary Actions */}
      <section className="bg-surface border border-edge rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">
              {primaryProfile && primaryProfile.platform !== 'guest'
                ? `Welcome back, ${primaryProfile.username}`
                : 'Chess Review'}
            </h1>
            <p className="text-sm text-ink-secondary">
              Play chess, learn with Acharya Hari, and analyse with Stockfish 19 NNUE.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/play"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-semibold transition-colors"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Play Chess</span>
            </Link>
            <Link
              to="/coach"
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-ink text-sm font-medium transition-colors"
            >
              <GraduationCap className="w-4 h-4 text-accent" />
              <span>Acharya Hari</span>
            </Link>
            <Link
              to="/analysis"
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-ink text-sm font-medium transition-colors"
            >
              <Cpu className="w-4 h-4 text-ink-muted" />
              <span>Analyse</span>
            </Link>
            <Link
              to="/import"
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-ink text-sm font-medium transition-colors"
            >
              <Upload className="w-4 h-4 text-ink-muted" />
              <span>Import</span>
            </Link>
          </div>
        </div>

        {/* Active / Recent Batch Shortcut */}
        {activeSession && (
          <Link
            to={buildBatchSubRoute(activeSession.id, 'overview')}
            className="block p-3.5 rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover transition-colors"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wider text-accent">
                  {activeSession.status === 'running'
                    ? 'Active Batch Running'
                    : activeSession.status === 'paused' || activeSession.status === 'stopped'
                      ? 'Paused Batch Session'
                      : 'Latest Batch Session'}
                </div>
                <div className="text-sm font-semibold text-ink truncate">
                  {activeSession.player || activeSession.title}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg bg-accent/15 text-accent text-xs font-semibold shrink-0">
                {activeSession.status === 'paused' || activeSession.status === 'stopped'
                  ? 'Resume Batch'
                  : 'Open Batch'}
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs text-ink-secondary tabular-nums">
              <div className="flex-1 h-2 bg-app rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-300"
                  style={{ width: `${sessionPct}%` }}
                />
              </div>
              <span>
                {activeSession.completedGameIds.length}/{activeSession.gameIds.length} games
              </span>
              {typeof activeSession.runningAverageAccuracy === 'number' && (
                <span className="font-semibold text-ink">
                  {AccuracyService.formatAccuracy(activeSession.runningAverageAccuracy, '—')}
                </span>
              )}
            </div>
          </Link>
        )}

        {/* Quick Start Form (Preserves Chess.com / Lichess / Direct PGN Review) */}
        <form onSubmit={handleQuickAction} className="space-y-3 pt-1">
          <div className="flex bg-app p-1 rounded-xl border border-edge">
            <button
              type="button"
              onClick={() => {
                setSource('chesscom');
                setError(null);
              }}
              className={`flex-1 py-2 min-h-[44px] rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                source === 'chesscom'
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Chess.com
            </button>
            <button
              type="button"
              onClick={() => {
                setSource('lichess');
                setError(null);
              }}
              className={`flex-1 py-2 min-h-[44px] rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                source === 'lichess'
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Lichess
            </button>
            <button
              type="button"
              onClick={() => {
                setSource('pgn');
                setError(null);
              }}
              className={`flex-1 py-2 min-h-[44px] rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                source === 'pgn'
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              PGN Upload
            </button>
          </div>

          {source === 'pgn' ? (
            <div className="space-y-2.5">
              <textarea
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
                rows={4}
                placeholder="Paste PGN notation to open and analyse immediately..."
                aria-label="Paste PGN notation"
                className="w-full p-3 rounded-xl bg-app border border-edge text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent font-mono"
              />
              <button
                type="submit"
                disabled={isLoading || !pgnInput.trim()}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-sm font-semibold transition-colors"
              >
                <Play className="w-4 h-4" />
                <span>{isLoading ? 'Loading PGN...' : 'Parse PGN Games'}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={`Enter ${source === 'chesscom' ? 'Chess.com' : 'Lichess'} username...`}
                  aria-label={`${source === 'chesscom' ? 'Chess.com' : 'Lichess'} username`}
                  className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                />
              </div>
              <button
                type="submit"
                disabled={isLoading || !username.trim()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-sm font-semibold transition-colors shrink-0"
              >
                <span>{isLoading ? 'Fetching...' : 'Get Games'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-xs sm:text-sm text-danger flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </form>
      </section>

      {/* Concise Recent Games List (up to 5 rows) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
            <Clock className="w-4 h-4 text-ink-muted" />
            <span>Recent Games</span>
          </h2>
          <Link
            to="/library"
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline min-h-[36px] px-1"
          >
            <Library className="w-3.5 h-3.5" />
            <span>Open Library</span>
          </Link>
        </div>

        {recentGames.length === 0 ? (
          <div className="p-6 rounded-2xl bg-surface border border-edge text-center space-y-2">
            <Swords className="w-6 h-6 text-ink-muted mx-auto" />
            <p className="text-sm text-ink-secondary">
              No saved games yet. Fetch from Chess.com/Lichess above or paste a PGN.
            </p>
          </div>
        ) : (
          <div className="bg-surface border border-edge rounded-2xl divide-y divide-edge overflow-hidden">
            {recentGames.map((g) => {
              const res = resultsMap.get(g.id);
              return (
                <Link
                  key={g.id}
                  to={buildReviewRoute(g.id)}
                  className="flex items-center justify-between gap-3 px-4 py-3 min-h-[56px] hover:bg-surface-hover transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink truncate">
                      {g.white} vs {g.black}
                    </div>
                    <div className="text-xs text-ink-muted flex items-center gap-2">
                      <span className="tabular-nums">{g.date}</span>
                      <span>·</span>
                      <span>{g.result}</span>
                      {g.openingName && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[160px]">{g.openingName}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {res ? (
                      <span className="px-2 py-1 rounded-md bg-surface-selected text-accent text-xs font-semibold tabular-nums">
                        {AccuracyService.formatAccuracy(res.whiteAccuracy, '—')} /{' '}
                        {AccuracyService.formatAccuracy(res.blackAccuracy, '—')}
                      </span>
                    ) : (
                      <span className="text-xs text-ink-muted">Open</span>
                    )}
                    <ChevronRight className="w-4 h-4 text-ink-muted" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
