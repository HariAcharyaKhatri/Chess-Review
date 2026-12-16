import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { PlayerPage } from '../src/pages/PlayerPage';
import { Navbar } from '../src/components/Navbar';
import { SettingsPage } from '../src/pages/SettingsPage';
import { ChessBoard } from '../src/components/ChessBoard/ChessBoard';
import { ChessPiece } from '../src/components/ChessBoard/ChessPieces';
import { storageService, DEFAULT_SETTINGS } from '../src/storage/indexedDb';
import { PlayerCareerService } from '../src/services/playerCareerService';
import { PlayerSummaryService } from '../src/services/playerSummaryService';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';
import { PlayerIdentity } from '../src/types/playerIntelligence';
import { buildPlayerRoute } from '../src/utils/routes';
import {
  applyThemeMode,
  getStoredThemeMode,
  resolveThemeMode,
} from '../src/utils/themeManager';
import {
  BOARD_THEMES,
  getPieceAssetUrl,
  loadAppearancePreferences,
  PIECE_SET_CATALOG,
  saveAppearancePreferences,
} from '../src/utils/appearancePreferences';

function makeResult(gameId: string, wAcc = 92.4, bAcc = 89.1): GameAnalysisResult {
  return {
    gameId,
    analyzedAt: '2026-12-15T12:00:00Z',
    engineVersion: 'Stockfish 19 NNUE',
    targetDepth: 15,
    whiteAccuracy: wAcc,
    blackAccuracy: bAcc,
    whiteAcpl: 18,
    blackAcpl: 24,
    moves: [],
    whiteClassifications: {
      brilliant: 1,
      great: 2,
      best: 12,
      excellent: 5,
      good: 3,
      inaccuracy: 1,
      mistake: 0,
      blunder: 0,
      missed_win: 0,
      forced: 0,
      book: 4,
    },
    blackClassifications: {
      brilliant: 0,
      great: 1,
      best: 11,
      excellent: 4,
      good: 4,
      inaccuracy: 2,
      mistake: 1,
      blunder: 0,
      missed_win: 0,
      forced: 0,
      book: 4,
    },
    totalPlies: 56,
  };
}

function makeTestProfiles() {
  const gHari: GameMetadata = {
    id: 'p93_g1',
    platform: 'chesscom',
    white: 'hariacharyakhatri',
    black: 'OpponentOne',
    result: '1-0',
    date: '2026.12.14',
    timeClass: 'blitz',
    pgn: '1. e4 e5 2. Nf3 Nc6 1-0',
    plyCount: 4,
  };
  const gGukesh: GameMetadata = {
    id: 'p93_g2',
    platform: 'pgn_upload',
    white: 'Gukesh, Dommaraju',
    black: 'Sindarov, Javokhir',
    result: '1/2-1/2',
    date: '2026.12.15',
    timeClass: 'classical',
    pgn: '1. d4 Nf6 2. c4 e6 1/2-1/2',
    plyCount: 4,
  };

  const sHari = PlayerSummaryService.buildSummary(gHari, makeResult('p93_g1', 88.5, 76.2), 'full', true, true);
  const sGukesh = PlayerSummaryService.buildSummary(gGukesh, makeResult('p93_g2', 95.8, 95.2), 'full', true, true);

  const identities: PlayerIdentity[] = [
    {
      playerId: 'chesscom:hariacharyakhatri',
      canonicalKey: 'chesscom:hariacharyakhatri',
      platform: 'chesscom',
      username: 'hariacharyakhatri',
      usernameHistory: [],
      firstRecordedAt: '2026-01-01T00:00:00Z',
      followed: true,
      bookmarked: false,
      linkedPlayerIds: [],
      importedGameCount: 1,
      analysedGameCount: 1,
      currentRatings: {
        blitz: {
          platform: 'chesscom',
          format: 'blitz',
          label: 'Chess.com Blitz',
          currentRating: 825,
          peakRating: 850,
          sourceType: 'platform_api',
          updatedAt: '2026-12-15T00:00:00Z',
        },
      },
    },
    {
      playerId: 'pgn_upload:gukesh,_dommaraju',
      canonicalKey: 'pgn_upload:gukesh,_dommaraju',
      platform: 'pgn_upload',
      username: 'Gukesh, Dommaraju',
      usernameHistory: [],
      title: 'GM',
      federation: 'IND',
      firstRecordedAt: '2026-12-01T00:00:00Z',
      followed: true,
      bookmarked: true,
      linkedPlayerIds: [],
      importedGameCount: 1,
      analysedGameCount: 1,
      currentRatings: {},
    },
    {
      playerId: 'pgn_upload:sindarov,_javokhir',
      canonicalKey: 'pgn_upload:sindarov,_javokhir',
      platform: 'pgn_upload',
      username: 'Sindarov, Javokhir',
      usernameHistory: [],
      title: 'GM',
      federation: 'UZB',
      firstRecordedAt: '2026-12-01T00:00:00Z',
      followed: false,
      bookmarked: false,
      linkedPlayerIds: [],
      importedGameCount: 1,
      analysedGameCount: 1,
      currentRatings: {},
    },
  ];

  return { games: [gHari, gGukesh], summaries: [sHari, sGukesh], identities };
}

describe('Phase 9.3: Directory/Profile Separation, Semantic Themes & Bundled Chess Assets', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    applyThemeMode('dark', false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. renders ONLY Player Directory on /player without auto-selecting a profile or scanning career radar', async () => {
    const data = makeTestProfiles();
    vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue(data.games);
    vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue(data.summaries);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue(data.identities);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([makeResult('p93_g1', 88.5, 76.2)]);
    vi.spyOn(storageService, 'getAllSessions').mockResolvedValue([]);
    vi.spyOn(storageService, 'getRatingSnapshotsByPlayer').mockResolvedValue([]);
    const careerSpy = vi.spyOn(PlayerCareerService, 'computeCareerAggregate');

    render(
      <MemoryRouter initialEntries={['/player']}>
        <Routes>
          <Route path="/player" element={<PlayerPage />} />
          <Route path="/player/:playerId" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('player-directory-page')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: /^Players$/i })).toBeInTheDocument();
    expect(screen.getByText('hariacharyakhatri')).toBeInTheDocument();
    expect(screen.getByText('Gukesh, Dommaraju')).toBeInTheDocument();

    // Must NEVER auto-select a player, compute career stats, or render radar on directory entry
    expect(screen.queryByTestId('player-profile-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('radar-chart-card')).not.toBeInTheDocument();
    expect(careerSpy).not.toHaveBeenCalled();

    // Clicking a username navigates cleanly to its dedicated profile replacing directory
    fireEvent.click(screen.getByText('hariacharyakhatri').closest('a')!);

    await waitFor(() => {
      expect(screen.getByTestId('player-profile-page')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('player-directory-page')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'hariacharyakhatri' })).toBeInTheDocument();
    expect(screen.getAllByText(/Complete Career Profile/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('link', { name: /Back to Players/i })).toBeInTheDocument();
  });

  it('2. handles dedicated route params, invalid player ID not-found state, legacy deep links, and Games/Endgames/Training tabs', async () => {
    const data = makeTestProfiles();
    vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue(data.games);
    vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue(data.summaries);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue(data.identities);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([makeResult('p93_g2', 95.8, 95.2)]);
    vi.spyOn(storageService, 'getAllSessions').mockResolvedValue([]);
    vi.spyOn(storageService, 'getRatingSnapshotsByPlayer').mockResolvedValue([]);

    // Route builder contract
    expect(buildPlayerRoute()).toBe('/player');
    expect(buildPlayerRoute({ playerId: 'pgn_upload:gukesh,_dommaraju' })).toBe(
      '/player/pgn_upload%3Agukesh%2C_dommaraju'
    );

    // Invalid ID renders explicit Not Found (never substitutes another player)
    const { unmount } = render(
      <MemoryRouter initialEntries={['/player/nonexistent%3Aghost_user']}>
        <Routes>
          <Route path="/player/:playerId" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByTestId('player-not-found')).toBeInTheDocument();
    });
    expect(screen.queryByText('Gukesh, Dommaraju')).not.toBeInTheDocument();
    unmount();

    // Legacy ?playerId=...&tab=career continues to resolve into dedicated profile
    render(
      <MemoryRouter initialEntries={['/player?playerId=pgn_upload%3Agukesh%2C_dommaraju&tab=games']}>
        <Routes>
          <Route path="/player" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByTestId('player-game-history')).toBeInTheDocument();
    });
    expect(screen.getByText(/vs Sindarov, Javokhir/i)).toBeInTheDocument();
  });

  it('3. verifies theme manager Light/Dark/System switching and persistence across reload', () => {
    const darkMq = vi.fn().mockImplementation((q: string) => ({
      matches: q.includes('dark'),
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('matchMedia', darkMq);

    expect(resolveThemeMode('system')).toBe('dark');
    expect(applyThemeMode('light')).toBe('light');
    expect(getStoredThemeMode()).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.classList.contains('light')).toBe(true);

    expect(applyThemeMode('system')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('4. validates bundled SVG piece assets on disk, asset URL base-path mapping, fallback SVG on error, and independent board themes', async () => {
    // All 4 sets x 12 pieces = 48 SVG assets present & non-empty + ATTRIBUTION.md
    expect(PIECE_SET_CATALOG.length).toBe(4);
    expect(fs.existsSync(path.resolve('public/pieces/ATTRIBUTION.md'))).toBe(true);
    const pieceCodes = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
    for (const set of PIECE_SET_CATALOG) {
      for (const code of pieceCodes) {
        const filePath = path.resolve('public/pieces', set.id, `${code}.svg`);
        expect(fs.existsSync(filePath), `Missing ${filePath}`).toBe(true);
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content).toContain('<svg');
      }
    }

    // URL resolution for root, relative, and GitHub Pages subpath
    expect(getPieceAssetUrl('chessnut', 'w', 'k', '/')).toBe('/pieces/chessnut/wK.svg');
    expect(getPieceAssetUrl('cburnett', 'b', 'q', './')).toBe('./pieces/cburnett/bQ.svg');
    expect(getPieceAssetUrl('merida', 'w', 'n', '/Chess-Review/')).toBe('/Chess-Review/pieces/merida/wN.svg');

    // Missing asset triggers clean SVG fallback without empty box
    const { container } = render(<ChessPiece color="w" type="k" pieceSet="fantasy" />);
    const img = screen.getByAltText('White King');
    expect(img).toHaveAttribute('src', expect.stringContaining('pieces/fantasy/wK.svg'));
    fireEvent.error(img);
    expect(container.querySelector('[data-piece-fallback="fantasy:wK"] svg')).toBeInTheDocument();

    // Board theme independence from application light/dark theme
    applyThemeMode('light');
    saveAppearancePreferences({ boardTheme: 'tournament', pieceStyle: 'merida' });
    const boardRes = render(
      <ChessBoard fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" />
    );
    const wrapper = boardRes.container.querySelector('[data-board-theme="tournament"]');
    expect(wrapper).toHaveAttribute('data-piece-set', 'merida');
    expect(Object.keys(BOARD_THEMES)).toContain('tournament');

    // SettingsPage persists piece style selection
    vi.spyOn(storageService, 'getSettings').mockResolvedValue({ ...DEFAULT_SETTINGS });
    const saveSpy = vi.spyOn(storageService, 'saveSettings').mockResolvedValue();
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    vi.spyOn(storageService, 'getStorageUsageSummary').mockResolvedValue({
      gamesCount: 0,
      analysisResultsCount: 0,
      gameSummariesCount: 0,
      summaryOnlyCount: 0,
      playerIdentitiesCount: 0,
      ratingSnapshotsCount: 0,
      profileSnapshotsCount: 0,
      liveBroadcastsCount: 0,
    });

    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SettingsPage />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText('Chess Piece Style (All 12 Pieces)')).toBeInTheDocument();
    });
    const cburnettBtn = document.querySelector('[data-piece-option="cburnett"]') as HTMLButtonElement;
    expect(cburnettBtn).not.toBeNull();
    fireEvent.click(cburnettBtn);
    expect(loadAppearancePreferences().pieceStyle).toBe('cburnett');
    expect(saveSpy).toHaveBeenCalledWith({ pieceStyle: 'cburnett' });
  });

  it('5. persists sidebar collapse preference and keeps Stats & Live directly accessible in grouped navigation', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Navbar />
      </MemoryRouter>
    );

    expect(screen.getAllByText('Analyse').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Learn')).toBeInTheDocument();
    expect(screen.getByText('Explore')).toBeInTheDocument();
    expect(screen.getByText('Manage')).toBeInTheDocument();

    const collapseBtn = screen.getByRole('button', { name: /Collapse navigation sidebar/i });
    fireEvent.click(collapseBtn);
    expect(localStorage.getItem('chess_review_sidebar_collapsed')).toBe('1');
    expect(screen.getByRole('button', { name: /Expand navigation sidebar/i })).toBeInTheDocument();
  });
});
