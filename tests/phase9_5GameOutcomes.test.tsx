import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import {
  computeMatchScore,
  evaluatePerformanceTier,
  formatEstimatedDuration,
  getPlayerOutcome,
} from '../src/chess/gameResultUtils';
import { GameReportPage } from '../src/pages/GameReportPage';
import { BatchReportDashboard } from '../src/components/BatchIntelligence/BatchReportDashboard';
import { PlayerAnalytics } from '../src/services/playerAnalytics';
import { storageService } from '../src/storage/indexedDb';
import { AnalysisSession, GameAnalysisResult, GameMetadata } from '../src/types/chess';

describe('Phase 9.5 — CR-958 Match Denominator, CR-960 Loss Label, CR-963 Ongoing Outcomes, CR-970 Tier Gating', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('CR-958 / CR-960 / CR-963 / CR-970: Pure utility checks for outcome mapping, score denominator, duration, and 1-move badges', () => {
    expect(getPlayerOutcome('1-0', 'w').label).toBe('Winner (1-0)');
    expect(getPlayerOutcome('1-0', 'b').label).toBe('Loss (1-0)');
    expect(getPlayerOutcome('0-1', 'w').label).toBe('Loss (0-1)');
    expect(getPlayerOutcome('0-1', 'b').label).toBe('Winner (0-1)');
    expect(getPlayerOutcome('1/2-1/2', 'w').label).toBe('Draw (1/2-1/2)');
    expect(getPlayerOutcome('*', 'w').label).toBe('Ongoing (*)');
    expect(getPlayerOutcome('*', 'b').label).toBe('Ongoing (*)');

    // Ongoing game excluded from finished denominator
    const onlyOngoing = computeMatchScore(['ongoing']);
    expect(onlyOngoing.finishedGames).toBe(0);
    expect(onlyOngoing.ongoingGames).toBe(1);
    expect(onlyOngoing.displayText).toBe('No finished games');

    const mixed = computeMatchScore(['win', 'draw', 'ongoing', 'loss']);
    expect(mixed.finishedGames).toBe(3);
    expect(mixed.points).toBe(1.5);
    expect(mixed.displayText).toBe('1.5/3 (1W–1D–1L)');

    expect(formatEstimatedDuration(5)).toBe('~5s');
    expect(formatEstimatedDuration(45)).toBe('~45s');
    expect(formatEstimatedDuration(90)).toBe('~1 min 30s');
    expect(formatEstimatedDuration(180)).toBe('~3 min');

    // Fixture H: 1. e4 * has only 1 evaluated move -> NEVER Grandmaster Standard
    const oneMoveTier = evaluatePerformanceTier(100, 1, false);
    expect(oneMoveTier.sufficientData).toBe(false);
    expect(oneMoveTier.label).toBe('Insufficient data (1 move)');
    expect(oneMoveTier.label).not.toContain('Grandmaster');

    const tenMoveTier = evaluatePerformanceTier(94.2, 12, true);
    expect(tenMoveTier.sufficientData).toBe(true);
    expect(tenMoveTier.label).toBe('Grandmaster Standard');
  });

  it('CR-963 & CR-970 Fixture H: Ongoing 1-move game report avoids contradictory 0-1/1-0 results and hides Grandmaster Standard', async () => {
    const gameH: GameMetadata = {
      id: 'fixture_h_game',
      platform: 'pgn_upload',
      white: 'Gukesh',
      black: 'Sindarov',
      result: '*',
      date: '2026.12.15',
      timeClass: 'classical',
      pgn: '[Event "Ongoing Test"]\n[White "Gukesh"]\n[Black "Sindarov"]\n[Result "*"]\n\n1. e4 *',
      plyCount: 1,
      isPartial: true,
    };

    const resH: GameAnalysisResult = {
      gameId: 'fixture_h_game',
      analyzedAt: '2026-12-16T10:00:00Z',
      engineVersion: 'Stockfish 19 NNUE',
      engineId: 'stockfish-19-lite-single',
      targetDepth: 12,
      whiteAccuracy: 100,
      blackAccuracy: null,
      whiteAcpl: 0,
      blackAcpl: null,
      totalPlies: 1,
      whiteClassifications: {
        brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, book: 0,
        inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
      },
      blackClassifications: {
        brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0,
        inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
      },
      moves: [
        {
          ply: 1, turn: 'w', san: 'e4', uci: 'e2e4',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          evalBefore: { depth: 12, bestMove: 'e2e4', score: { type: 'cp', value: 25 }, pv: ['e2e4'] },
          evalAfter: { depth: 12, bestMove: 'e7e5', score: { type: 'cp', value: 25 }, pv: ['e7e5'] },
          bestMove: 'e2e4', bestMoveSan: 'e4', centipawnLoss: 0,
          winProbabilityBefore: 52, winProbabilityAfter: 52,
          accuracy: 100, isEvaluated: true, classification: 'best', commentary: 'Best', phase: 'opening',
        },
      ],
    };

    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([gameH]);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(resH);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([resH]);

    render(
      <MemoryRouter initialEntries={['/report?gameId=fixture_h_game']}>
        <Routes>
          <Route path="/report" element={<GameReportPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByTestId('report-white-result')).toBeInTheDocument());
    expect(screen.getByTestId('report-white-result').textContent).toBe('Ongoing (*)');
    expect(screen.getByTestId('report-black-result').textContent).toBe('Ongoing (*)');
    expect(screen.getByTestId('report-white-tier').textContent).toBe('Insufficient data (1 move)');
    expect(screen.getByTestId('report-black-tier').textContent).toBe('Unavailable');
    expect(screen.queryByText('Grandmaster Standard')).not.toBeInTheDocument();
  });

  it('CR-960: GameReportPage renders explicit Winner (1-0) for White and Loss (1-0) for Black on decisive games', async () => {
    const gameDecisive: GameMetadata = {
      id: 'decisive_10',
      platform: 'pgn_upload',
      white: 'Alpha',
      black: 'Beta',
      result: '1-0',
      date: '2026.12.16',
      timeClass: 'rapid',
      pgn: '1. e4 e5 1-0',
      plyCount: 2,
    };
    const resD: GameAnalysisResult = {
      gameId: 'decisive_10',
      analyzedAt: '2026-12-16T10:00:00Z',
      engineVersion: 'Stockfish 19 NNUE',
      targetDepth: 12,
      whiteAccuracy: 92,
      blackAccuracy: 68,
      whiteAcpl: 15,
      blackAcpl: 90,
      totalPlies: 2,
      whiteClassifications: {
        brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, book: 0,
        inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
      },
      blackClassifications: {
        brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0,
        inaccuracy: 0, mistake: 1, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
      },
      moves: [],
    };

    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([gameDecisive]);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(resD);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([resD]);

    render(
      <MemoryRouter initialEntries={['/report?gameId=decisive_10']}>
        <Routes>
          <Route path="/report" element={<GameReportPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByTestId('report-white-result')).toBeInTheDocument());
    expect(screen.getByTestId('report-white-result').textContent).toBe('Winner (1-0)');
    expect(screen.getByTestId('report-black-result').textContent).toBe('Loss (1-0)');
  });

  it('CR-958: BatchReportDashboard excludes ongoing (*) games from match score denominator and PlayerAnalytics does not count * as draw', () => {
    const ongoingGame: GameMetadata = {
      id: 'batch_ongoing_1',
      platform: 'pgn_upload',
      white: 'Gukesh',
      black: 'Sindarov',
      result: '*',
      date: '2026.12.16',
      timeClass: 'classical',
      pgn: '1. e4 *',
      plyCount: 1,
      isPartial: true,
    };

    const stats = PlayerAnalytics.generateStats('Gukesh', [ongoingGame], new Map());
    expect(stats.draws).toBe(0);
    expect(stats.wins).toBe(0);
    expect(stats.losses).toBe(0);

    const session: AnalysisSession = {
      id: 'sess_ongoing',
      title: 'Ongoing Batch Session',
      platform: 'pgn_upload',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
      status: 'completed',
      gameIds: ['batch_ongoing_1'],
      games: [ongoingGame],
      completedGameIds: ['batch_ongoing_1'],
      currentGameIndex: 0,
      currentPly: 1,
      totalPliesInCurrentGame: 1,
      gameAccuracies: { batch_ongoing_1: 100 },
      completedResults: {
        batch_ongoing_1: {
          gameId: 'batch_ongoing_1',
          analyzedAt: '2026-12-16T10:00:00Z',
          engineVersion: 'Stockfish 19',
          targetDepth: 12,
          whiteAccuracy: 100,
          blackAccuracy: null,
          whiteAcpl: 0,
          blackAcpl: null,
          totalPlies: 1,
          whiteClassifications: {
            brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, book: 0,
            inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
          },
          blackClassifications: {
            brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0,
            inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
          },
          moves: [],
        },
      },
      settings: {
        preset: 'balanced',
        depth: 12,
        threads: 1,
        hashMb: 32,
        sessionTimeLimitMinutes: 0,
        boardTheme: 'green',
        soundEnabled: false,
      },
    };

    render(
      <MemoryRouter>
        <BatchReportDashboard session={session} />
      </MemoryRouter>
    );

    const scoreNodes = screen.getAllByTestId('batch-participant-score');
    expect(scoreNodes[0].textContent).toContain('No finished games');
    expect(scoreNodes[0].textContent).not.toContain('0/1');
  });
});
