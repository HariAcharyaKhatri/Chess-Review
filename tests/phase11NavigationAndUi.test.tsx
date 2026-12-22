import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Navbar } from '../src/components/Navbar';
import { MobileBottomNav } from '../src/components/MobileBottomNav';
import { ToolsPage } from '../src/pages/ToolsPage';
import { AnalysisPage } from '../src/pages/AnalysisPage';
import { SessionAnalysisPage } from '../src/pages/SessionAnalysisPage';
import { buildBatchAnalysisRoute, buildBatchSubRoute } from '../src/utils/routes';
import { storageService, DEFAULT_SETTINGS } from '../src/storage/indexedDb';
import {
  AnalysisSession,
  GameAnalysisResult,
  GameMetadata,
  MoveClassification,
} from '../src/types/chess';

function makeCls(overrides: Partial<Record<MoveClassification, number>> = {}) {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    missed_win: 0,
    blunder: 0,
    forced: 0,
    unevaluated: 0,
    ...overrides,
  };
}

function makeBulkSession(count: number): {
  games: GameMetadata[];
  session: AnalysisSession;
} {
  const games: GameMetadata[] = [];
  const completedIds: string[] = [];
  const completedResults: Record<string, GameAnalysisResult> = {};
  const gameAccuracies: Record<string, number> = {};

  const fenStart = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const fenAfterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

  for (let i = 0; i < count; i += 1) {
    const id = `bulk_${i}`;
    // First 3 games match mandatory Samay fixture: 2 White (90, 80), 1 Black (70); game 3 (i===3) excludes Samay
    const isSamayW = i === 0 || i === 1;
    const isSamayB = i === 2;
    const white = isSamayW ? 'Samay' : i === 2 ? 'OppTwo' : i === 3 ? 'OtherW_3' : i < 8 ? 'Samay' : `OtherW_${i}`;
    const black = isSamayB ? 'Samay' : i === 0 || i === 1 ? 'OppOne' : i === 3 ? 'OtherB_3' : i < 8 ? (i < 5 ? 'OppOne' : 'OppThree') : `OtherB_${i}`;

    games.push({
      id,
      platform: 'chesscom',
      white,
      black,
      result: i === 2 ? '0-1' : '1-0',
      date: '2026.12.18',
      timeClass: 'rapid',
      timeControl: '600+5',
      timeControlDisplay: 'Rapid — 10+5',
      pgn: `[White "${white}"]\n[Black "${black}"]\n[Result "${i === 2 ? '0-1' : '1-0'}"]\n\n1. e4 e5 1-0`,
      plyCount: 2,
    });

    if (i < Math.min(count, 4)) {
      completedIds.push(id);
      const wAcc = i === 0 ? 90 : i === 1 ? 80 : 60;
      const bAcc = i === 0 ? 40 : i === 1 ? 50 : i === 2 ? 70 : 65;
      const wBr = i === 0 ? 4 : i === 1 ? 3 : i === 2 ? 3 : 2;
      const bBr = i === 0 ? 5 : i === 1 ? 4 : i === 2 ? 3 : 2;
      if (i === 0) gameAccuracies[id] = 90;
      if (i === 1) gameAccuracies[id] = 80;
      if (i === 2) gameAccuracies[id] = 70;

      completedResults[id] = {
        gameId: id,
        analyzedAt: '2026-12-18T12:00:00Z',
        engineVersion: 'Stockfish 19 Lite',
        targetDepth: 10,
        whiteAccuracy: wAcc,
        blackAccuracy: bAcc,
        whiteAcpl: i === 0 || i === 1 ? 12 : 48,
        blackAcpl: i === 2 ? 18 : 55,
        whiteClassifications: makeCls({ brilliant: wBr, best: 4 }),
        blackClassifications: makeCls({ brilliant: bBr, blunder: i === 0 ? 1 : 0 }),
        totalPlies: 2,
        moves: [
          {
            ply: 1,
            turn: 'w',
            san: 'e4',
            uci: 'e2e4',
            fenBefore: fenStart,
            fenAfter: fenAfterE4,
            evalBefore: { depth: 10, bestMove: 'e2e4', pv: ['e2e4'], score: { type: 'cp', value: 25 } },
            evalAfter: { depth: 10, bestMove: 'e7e5', pv: ['e7e5'], score: { type: 'cp', value: 20 } },
            bestMove: 'e2e4',
            bestMoveSan: 'e4',
            centipawnLoss: 5,
            winProbabilityBefore: 53,
            winProbabilityAfter: 52,
            accuracy: 98,
            isEvaluated: true,
            classification: 'best',
            commentary: 'Good opening move.',
            phase: 'opening',
          },
        ],
      };
    }
  }

  const session: AnalysisSession = {
    id: `sess_bulk_${count}`,
    title: `Samay ${count} Batch`,
    player: 'Samay',
    focusPlayerId: 'chesscom:samay',
    focusPlatform: 'chesscom',
    platform: 'chesscom',
    createdAt: '2026-12-18T12:00:00Z',
    updatedAt: '2026-12-18T12:00:00Z',
    status: 'paused',
    settings: DEFAULT_SETTINGS,
    gameIds: games.map((g) => g.id),
    games,
    completedGameIds: completedIds,
    currentGameIndex: 4,
    currentPly: 0,
    totalPliesInCurrentGame: 2,
    completedResults,
    gameAccuracies,
    runningAverageAccuracy: 80,
  };

  return { games, session };
}

describe('Phase 11 (2/3): Mobile-First Nav, Flow Simplification & Scoped Batch Pages', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders 5-destination MobileBottomNav and single-utility Mobile Header without duplicating Live/Stats', () => {
    render(
      <MemoryRouter initialEntries={['/analysis/session/demo_1']}>
        <Navbar />
        <MobileBottomNav />
      </MemoryRouter>
    );

    const mobileHeader = screen.getByTestId('mobile-top-header');
    expect(mobileHeader).toHaveTextContent('Batch Analysis');
    expect(mobileHeader).not.toHaveTextContent(/\bLive\b/);
    expect(mobileHeader).not.toHaveTextContent(/\bStats\b/);
    expect(mobileHeader.querySelector('a[href="/tools"]')).toBeTruthy();

    const bottomNav = screen.getByTestId('mobile-bottom-nav');
    const bottomLinks = Array.from(bottomNav.querySelectorAll('a')).map((a) =>
      a.textContent?.trim()
    );
    expect(bottomLinks).toEqual(['Home', 'Play', 'Review', 'Coach']);
    expect(bottomNav).toHaveTextContent('More');
  });

  it('exposes secondary rooms on ToolsPage within one tap', async () => {
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllSessions').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/tools']}>
        <ToolsPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Tools & Library')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: /Import Games/i })).toHaveAttribute('href', '/import');
    expect(screen.getByRole('link', { name: /Saved Library/i })).toHaveAttribute('href', '/library');
    expect(screen.getByRole('link', { name: /Drills & Puzzles/i })).toHaveAttribute('href', '/drills');
    expect(screen.getByRole('link', { name: /Opening Academy/i })).toHaveAttribute('href', '/openings');
    expect(screen.getByRole('link', { name: /Compare Players/i })).toHaveAttribute('href', '/compare');
    expect(screen.getByRole('link', { name: /Settings & Appearance/i })).toHaveAttribute('href', '/settings');
  });

  it('uses compact selRef for large selections and refuses to fall back to whole library if selRef expired', async () => {
    const bulkIds = Array.from({ length: 500 }, (_, i) => `g_${i}`);
    const url = buildBatchAnalysisRoute(bulkIds, {
      player: 'HariAcharyaKhatri',
      playerId: 'chesscom:hariacharyakhatri',
      platform: 'chesscom',
    });
    expect(url).toContain('/analysis?selRef=');
    expect(url.length).toBeLessThan(200);

    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([
      {
        id: 'lib_1',
        platform: 'chesscom',
        white: 'HariAcharyaKhatri',
        black: 'Someone',
        result: '1-0',
        date: '2026.12.18',
        timeClass: 'blitz',
        pgn: '1. e4 e5 1-0',
        plyCount: 2,
      },
    ]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllSessions').mockResolvedValue([]);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter initialEntries={['/analysis?selRef=sel_expired_test']}>
        <Routes>
          <Route path="/analysis" element={<AnalysisPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByText(/selection reference expired/i)).toBeInTheDocument()
    );
    expect(screen.getByText('0 games ready')).toBeInTheDocument();
  });

  it('renders bounded Batch Overview for 1,000 games cleanly with Samay personal accuracy 80% / 85% / 70%', async () => {
    const { session } = makeBulkSession(1000);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
    vi.spyOn(storageService, 'getSession').mockResolvedValue(session);

    const { container } = render(
      <MemoryRouter initialEntries={[buildBatchSubRoute(session.id, 'overview')]}>
        <Routes>
          <Route path="/analysis/session/:sessionId" element={<SessionAnalysisPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByTestId('personal-accuracy-headline')).toHaveTextContent('80%')
    );
    expect(screen.getByTestId('personal-white-accuracy')).toHaveTextContent('85%');
    expect(screen.getByTestId('personal-black-accuracy')).toHaveTextContent('70%');
    expect(screen.getByText('4/1000 Completed')).toBeInTheDocument();
    expect(screen.queryByText(/Multi-Game Analysis Progress/i)).not.toBeInTheDocument();
    // Strictly bounded overview DOM (no 1,000 rendered queue rows!)
    expect(container.querySelectorAll('a[href*="/review"]').length).toBeLessThanOrEqual(6);
  });

  it('navigates typed Batch child routes: games (no explicit ply), moves (10 Brilliant), opponents (2+ eligible), diagnostics (0 busy idle) and ability pre-move link', async () => {
    const { session } = makeBulkSession(8);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
    vi.spyOn(storageService, 'getSession').mockResolvedValue(session);

    // 1. Games subpage: paginated & Review links do not force ?ply=
    const rGames = render(
      <MemoryRouter initialEntries={[buildBatchSubRoute(session.id, 'games')]}>
        <Routes>
          <Route
            path="/analysis/session/:sessionId/games"
            element={<SessionAnalysisPage activeView="games" />}
          />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Analysed Games')).toBeInTheDocument());
    const reviewLinks = Array.from(rGames.container.querySelectorAll('a[href*="/review?"]'));
    expect(reviewLinks.length).toBeGreaterThan(0);
    expect(reviewLinks[0].getAttribute('href')).not.toContain('ply=');
    rGames.unmount();

    // 2. Move statistics subpage: Samay shows 10 brilliant moves, NOT 22+
    const rMoves = render(
      <MemoryRouter initialEntries={[buildBatchSubRoute(session.id, 'moves')]}>
        <Routes>
          <Route
            path="/analysis/session/:sessionId/moves"
            element={<SessionAnalysisPage activeView="moves" />}
          />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Move Statistics')).toBeInTheDocument());
    const brRow = screen.getByText('Brilliant (!!)').closest('div');
    expect(brRow?.textContent).toContain('10');
    rMoves.unmount();

    // 3. Opponents subpage: OppOne has >=2 games, OppThree (single or eligible check) handled cleanly
    const rOpp = render(
      <MemoryRouter initialEntries={[buildBatchSubRoute(session.id, 'opponents')]}>
        <Routes>
          <Route
            path="/analysis/session/:sessionId/opponents"
            element={<SessionAnalysisPage activeView="opponents" />}
          />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Repeated Opponents')).toBeInTheDocument());
    expect(screen.getByText('OppOne')).toBeInTheDocument();
    expect(screen.queryByText('OppTwo')).not.toBeInTheDocument(); // 1-off opponent excluded cleanly
    fireEvent.click(screen.getByText('OppOne'));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Samay vs OppOne/i })).toBeInTheDocument()
    );
    rOpp.unmount();

    // 4. Ability detail subpage: pre-move ply link + honest insufficient chronological trend note
    const rAbility = render(
      <MemoryRouter initialEntries={[buildBatchSubRoute(session.id, 'abilities', { dimensionKey: 'opening' })]}>
        <Routes>
          <Route
            path="/analysis/session/:sessionId/abilities/:dimensionKey"
            element={<SessionAnalysisPage activeView="ability_detail" />}
          />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Opening Accuracy' })).toBeInTheDocument()
    );
    expect(screen.getByText(/At least 6 comparable analysed games/i)).toBeInTheDocument();
    expect(rAbility.container.querySelector('a[href*="/review?gameId="][href*="ply=0"]')).toBeTruthy();
    rAbility.unmount();

    // 5. Diagnostics subpage: 0 busy workers when paused/idle
    const rDiag = render(
      <MemoryRouter initialEntries={[buildBatchSubRoute(session.id, 'diagnostics')]}>
        <Routes>
          <Route
            path="/analysis/session/:sessionId/diagnostics"
            element={<SessionAnalysisPage activeView="diagnostics" />}
          />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() =>
      expect(screen.getByText('Engine & Worker Diagnostics')).toBeInTheDocument()
    );
    expect(screen.getByText(/Busy Workers/i).parentElement?.textContent).toContain('0');
    rDiag.unmount();
  });
});
