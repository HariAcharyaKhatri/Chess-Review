import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { Chess, Square } from 'chess.js';
import { GameMetadata } from '../types/chess';
import { storageService } from '../storage/indexedDb';
import { ChessBoard } from '../components/ChessBoard/ChessBoard';
import { BoardThemeId } from '../utils/appearancePreferences';
import { soundService } from '../services/soundService';
import { engineClient } from '../engine/engineClient';
import { AccuracyService } from '../chess/accuracy';
import {
  PuzzleGenerationService,
  PersonalPuzzle,
  PuzzleProgressRecord,
} from '../services/puzzleGenerationService';
import { buildReviewRoute } from '../utils/routes';
import {
  Target,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
  Eye,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Flame,
  Swords,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';

const ACTIVE_PUZZLE_STORAGE_KEY = 'chess_review_active_puzzle_id';
const DRILLS_CONTEXT_KEY = 'chess_review_drills_context_v1';
const DRILLS_STREAK_STORAGE_KEY = 'chess_review_drill_streak_v1';

function loadSavedStreak(): { streak: number; maxStreak: number } {
  try {
    const raw = localStorage.getItem(DRILLS_STREAK_STORAGE_KEY);
    if (!raw) return { streak: 0, maxStreak: 0 };
    const parsed = JSON.parse(raw);
    return {
      streak: typeof parsed?.streak === 'number' && parsed.streak >= 0 ? parsed.streak : 0,
      maxStreak: typeof parsed?.maxStreak === 'number' && parsed.maxStreak >= 0 ? parsed.maxStreak : 0,
    };
  } catch {
    return { streak: 0, maxStreak: 0 };
  }
}

function saveStreak(streak: number, maxStreak: number): void {
  try {
    localStorage.setItem(DRILLS_STREAK_STORAGE_KEY, JSON.stringify({ streak, maxStreak }));
  } catch {
    // ignore storage errors
  }
}

interface SavedDrillsContext {
  selectedGameId?: string;
  statusFilter?: 'all' | 'unsolved' | 'solved' | 'failed' | 'due';
  difficultyFilter?: 'all' | 'easy' | 'medium' | 'hard';
  sideFilter?: 'all' | 'w' | 'b';
  themeFilter?: string;
  puzzleId?: string;
}

export const DrillsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [games, setGames] = useState<GameMetadata[]>([]);
  const [allPuzzles, setAllPuzzles] = useState<PersonalPuzzle[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, PuzzleProgressRecord>>({});

  // Filters (restored if returning from source game or page reload)
  const initialCtx = useMemo<SavedDrillsContext>(() => {
    try {
      const raw = sessionStorage.getItem(DRILLS_CONTEXT_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }, []);

  const [selectedGameId, setSelectedGameId] = useState<string>(
    searchParams.get('gameId') || initialCtx.selectedGameId || 'all'
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'unsolved' | 'solved' | 'failed' | 'due'>(
    initialCtx.statusFilter || 'all'
  );
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | 'easy' | 'medium' | 'hard'>(
    initialCtx.difficultyFilter || 'all'
  );
  const [sideFilter, setSideFilter] = useState<'all' | 'w' | 'b'>(initialCtx.sideFilter || 'all');
  const [themeFilter, setThemeFilter] = useState<string>(initialCtx.themeFilter || 'all');

  // Active puzzle state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [pinnedSolvedId, setPinnedSolvedId] = useState<string | null>(null);
  const [solutionStepIndex, setSolutionStepIndex] = useState(0);
  const [jumpInput, setJumpInput] = useState('');
  const [boardFen, setBoardFen] = useState<string>('');
  const [feedback, setFeedback] = useState<{ isCorrect: boolean; text: string } | null>(null);
  const [hintLevel, setHintLevel] = useState<number>(0);
  const [wasRevealed, setWasRevealed] = useState<boolean>(false);
  const [isCheckingMove, setIsCheckingMove] = useState<boolean>(false);
  const [wrongMoveSquares, setWrongMoveSquares] = useState<{ from: string; to: string } | null>(null);
  const [correctMoveSquares, setCorrectMoveSquares] = useState<{ from: string; to: string } | null>(null);
  const [isAnimatingSnapBack, setIsAnimatingSnapBack] = useState<boolean>(false);

  const initialStreak = useMemo(() => loadSavedStreak(), []);
  const [streak, setStreak] = useState(initialStreak.streak);
  const [maxStreak, setMaxStreak] = useState(initialStreak.maxStreak);
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>('green');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opponentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelSnapBack = () => {
    if (snapTimerRef.current) {
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
    if (opponentTimerRef.current) {
      clearTimeout(opponentTimerRef.current);
      opponentTimerRef.current = null;
    }
    setIsAnimatingSnapBack(false);
    setWrongMoveSquares(null);
  };

  useEffect(() => {
    loadPuzzles();
    return () => cancelSnapBack();
  }, []);

  const loadPuzzles = async () => {
    const [loadedGames, loadedResults, settings] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
      storageService.getSettings(),
    ]);
    setBoardTheme(settings.boardTheme || 'green');
    setGames(loadedGames);

    const generated = PuzzleGenerationService.generateFromGames(loadedGames, loadedResults);
    setAllPuzzles(generated);
    const prog = PuzzleGenerationService.loadProgress();
    setProgressMap(prog);

    const paramGameId = searchParams.get('gameId');
    const resolvedGameId = paramGameId || selectedGameId;
    if (paramGameId) setSelectedGameId(paramGameId);

    const requestedPuzzleId =
      searchParams.get('puzzleId') ||
      initialCtx.puzzleId ||
      (() => {
        try {
          return sessionStorage.getItem(ACTIVE_PUZZLE_STORAGE_KEY);
        } catch {
          return null;
        }
      })();

    const nowMs = Date.now();
    const initialList = generated.filter((p) => {
      if (resolvedGameId !== 'all' && p.sourceGameId !== resolvedGameId) return false;
      if (difficultyFilter !== 'all' && p.difficulty !== difficultyFilter) return false;
      if (sideFilter !== 'all' && p.sideToMove !== sideFilter) return false;
      if (themeFilter !== 'all' && !p.themes.includes(themeFilter)) return false;
      const rec = prog[p.id];
      if (statusFilter === 'solved' && !(rec && rec.solvedCount > 0)) return false;
      if (statusFilter === 'unsolved' && rec && rec.solvedCount > 0) return false;
      if (statusFilter === 'failed' && !(rec && rec.attempts > rec.solvedCount)) return false;
      if (statusFilter === 'due' && rec?.nextReviewAt && Date.parse(rec.nextReviewAt) > nowMs) return false;
      return true;
    });
    let idx = 0;
    if (requestedPuzzleId) {
      const found = initialList.findIndex((p) => p.id === requestedPuzzleId);
      if (found >= 0) idx = found;
    }

    setCurrentIndex(idx);
    if (initialList[idx]) {
      setBoardFen(initialList[idx].fen);
    }
  };

  const filteredPuzzles = useMemo(() => {
    const nowMs = Date.now();
    return allPuzzles.filter((p) => {
      if (selectedGameId !== 'all' && p.sourceGameId !== selectedGameId) return false;
      if (difficultyFilter !== 'all' && p.difficulty !== difficultyFilter) return false;
      if (sideFilter !== 'all' && p.sideToMove !== sideFilter) return false;
      if (themeFilter !== 'all' && !p.themes.includes(themeFilter)) return false;

      const prog = progressMap[p.id];
      if (statusFilter === 'solved' && !(prog && prog.solvedCount > 0)) return false;
      if (statusFilter === 'unsolved' && prog && prog.solvedCount > 0 && p.id !== pinnedSolvedId) {
        return false;
      }
      if (statusFilter === 'failed' && !(prog && prog.attempts > prog.solvedCount)) return false;
      if (statusFilter === 'due') {
        if (prog?.nextReviewAt && Date.parse(prog.nextReviewAt) > nowMs) return false;
      }
      return true;
    });
  }, [allPuzzles, selectedGameId, difficultyFilter, sideFilter, themeFilter, statusFilter, progressMap, pinnedSolvedId]);

  const availableThemes = useMemo(() => {
    const s = new Set<string>();
    allPuzzles.forEach((p) => p.themes.forEach((t) => s.add(t)));
    return Array.from(s).sort();
  }, [allPuzzles]);

  const safeIndex = filteredPuzzles.length > 0 ? Math.min(currentIndex, filteredPuzzles.length - 1) : 0;
  const currentPuzzle = filteredPuzzles[safeIndex] || null;

  useEffect(() => {
    cancelSnapBack();
    setSolutionStepIndex(0);
    if (currentPuzzle) {
      setBoardFen(currentPuzzle.fen);
      setFeedback(null);
      setHintLevel(0);
      setWasRevealed(false);
      setCorrectMoveSquares(null);
      try {
        sessionStorage.setItem(ACTIVE_PUZZLE_STORAGE_KEY, currentPuzzle.id);
        sessionStorage.setItem(
          DRILLS_CONTEXT_KEY,
          JSON.stringify({
            selectedGameId,
            statusFilter,
            difficultyFilter,
            sideFilter,
            themeFilter,
            puzzleId: currentPuzzle.id,
          })
        );
      } catch {
        // ignore
      }
    }
  }, [currentPuzzle?.id, selectedGameId, statusFilter, difficultyFilter, sideFilter, themeFilter]);

  const handleSelectIndex = (idx: number, targetPuzzleOverride?: typeof currentPuzzle) => {
    cancelSnapBack();
    setPinnedSolvedId(null);
    setSolutionStepIndex(0);
    const listWithoutPinned = filteredPuzzles.filter((p) => p.id !== pinnedSolvedId);
    let nextPuzzle = targetPuzzleOverride || null;
    if (!nextPuzzle && filteredPuzzles[idx]) {
      const candidate = filteredPuzzles[idx];
      if (candidate.id !== pinnedSolvedId) {
        nextPuzzle = candidate;
      }
    }
    const targetIdx =
      nextPuzzle && listWithoutPinned.length > 0
        ? Math.max(0, listWithoutPinned.findIndex((p) => p.id === nextPuzzle!.id))
        : Math.max(0, Math.min(Math.max(0, listWithoutPinned.length - 1), idx));
    setCurrentIndex(targetIdx);
    const chosen = listWithoutPinned[targetIdx] || null;
    if (chosen) {
      setBoardFen(chosen.fen);
      setFeedback(null);
      setHintLevel(0);
      setWasRevealed(false);
      setCorrectMoveSquares(null);
    }
  };

  const handleBoardMove = async (from: Square, to: Square, promotion?: string) => {
    if (!currentPuzzle || isAnimatingSnapBack || isCheckingMove || (feedback && feedback.isCorrect)) return;

    try {
      const currentPositionFen = boardFen || currentPuzzle.fen;
      const testChess = new Chess(currentPositionFen);
      const played = testChess.move({ from, to, promotion: promotion as any });
      if (!played) return;

      const playedUci = `${from}${to}${played.promotion || ''}`;
      let validation = PuzzleGenerationService.validateMoveAttempt(currentPuzzle, playedUci, solutionStepIndex);

      // Optional on-demand Stockfish verification when an engine is already ready and a novel alternative is played
      if (
        !validation.correct &&
        solutionStepIndex === 0 &&
        engineClient.getStatus() === 'ready' &&
        currentPuzzle.evalBeforeScore
      ) {
        setIsCheckingMove(true);
        setFeedback({ isCorrect: false, text: `Checking move (${played.san})...` });
        try {
          const checkRes = await engineClient.evaluatePosition(currentPositionFen, {
            depth: 10,
            searchMoves: [playedUci],
          });
          if (AccuracyService.isValidScore(checkRes?.score)) {
            const cpl = AccuracyService.calculateCentipawnLoss(
              currentPuzzle.evalBeforeScore,
              checkRes.score,
              currentPuzzle.sideToMove
            );
            if (cpl <= 25) {
              validation = { correct: true, isAlternative: true };
            }
          }
        } catch {
          // Fall back safely to stored candidates
        } finally {
          setIsCheckingMove(false);
        }
      }

      if (validation.correct) {
        soundService.playSuccess();
        const afterUserFen = testChess.fen();
        setBoardFen(afterUserFen);
        setCorrectMoveSquares({ from, to });
        setWrongMoveSquares(null);

        const totalLineLen = currentPuzzle.solutionLineUci?.length || 1;
        const hasOpponentFollowUp = !validation.isAlternative && solutionStepIndex + 2 < totalLineLen;

        if (hasOpponentFollowUp) {
          const oppUci = currentPuzzle.solutionLineUci[solutionStepIndex + 1];
          const oppSan = currentPuzzle.solutionLineSan?.[solutionStepIndex + 1] || oppUci;
          setFeedback({
            isCorrect: false,
            text: `Good move (${played.san})! Waiting for opponent response (${oppSan}) — keep going...`,
          });
          opponentTimerRef.current = setTimeout(() => {
            try {
              const followChess = new Chess(afterUserFen);
              const oppMove = followChess.move({
                from: oppUci.slice(0, 2),
                to: oppUci.slice(2, 4),
                promotion: oppUci.slice(4, 5) || undefined,
              });
              if (oppMove) {
                setBoardFen(followChess.fen());
                setCorrectMoveSquares({ from: oppMove.from, to: oppMove.to });
                setSolutionStepIndex((prev) => prev + 2);
                setFeedback({
                  isCorrect: false,
                  text: `Opponent played ${oppMove.san}. Find the follow-up winning move!`,
                });
              }
            } catch {
              // ignore
            }
            opponentTimerRef.current = null;
          }, 360);
          return;
        }

        if (!wasRevealed) {
          setPinnedSolvedId(currentPuzzle.id);
          const updated = PuzzleGenerationService.recordAttempt(currentPuzzle.id, true);
          setProgressMap((prev) => ({ ...prev, [currentPuzzle.id]: updated }));
          const nextStreak = streak + 1;
          const nextMax = Math.max(maxStreak, nextStreak);
          setStreak(nextStreak);
          if (nextStreak > maxStreak) setMaxStreak(nextMax);
          saveStreak(nextStreak, nextMax);
        }

        const pvLine = currentPuzzle.supportingPv.join(' ');
        setFeedback({
          isCorrect: true,
          text: validation.isAlternative
            ? `Strong alternative! ${played.san} is objectively equivalent to ${currentPuzzle.verifiedSolutionSan}. Engine line: ${pvLine}`
            : `Correct! ${played.san} completes the solution. Line: ${pvLine}`,
        });
      } else {
        soundService.playMistake();
        setIsAnimatingSnapBack(true);
        setBoardFen(testChess.fen());
        setWrongMoveSquares({ from, to });
        setCorrectMoveSquares(null);
        setStreak(0);
        saveStreak(0, maxStreak);

        const updated = PuzzleGenerationService.recordAttempt(currentPuzzle.id, false);
        setProgressMap((prev) => ({ ...prev, [currentPuzzle.id]: updated }));

        setFeedback({
          isCorrect: false,
          text: `Incorrect move (${played.san}). Restoring position — try again!`,
        });

        const reducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const delayMs = reducedMotion ? 120 : 550;

        snapTimerRef.current = setTimeout(() => {
          setBoardFen(currentPositionFen);
          setWrongMoveSquares(null);
          setIsAnimatingSnapBack(false);
          snapTimerRef.current = null;
        }, delayMs);
      }
    } catch {
      // Ignore illegal moves
    }
  };

  const handleShowHint = () => {
    if (!currentPuzzle || isAnimatingSnapBack || isCheckingMove) return;
    const targetUci = currentPuzzle.solutionLineUci?.[solutionStepIndex] || currentPuzzle.verifiedSolutionUci;
    if (hintLevel === 0) {
      const pieceFrom = targetUci.substring(0, 2);
      setHintLevel(1);
      setFeedback({
        isCorrect: false,
        text: `Hint 1: Look at the piece on ${pieceFrom.toUpperCase()} (${currentPuzzle.themes[0] || 'tactic'}).`,
      });
    } else {
      setHintLevel(2);
      setFeedback({
        isCorrect: false,
        text: `Hint 2: Move from ${targetUci.substring(0, 2).toUpperCase()} to ${targetUci.substring(2, 4).toUpperCase()}.`,
      });
    }
  };

  const handleRevealSolution = () => {
    if (!currentPuzzle) return;
    cancelSnapBack();
    try {
      const chess = new Chess(currentPuzzle.fen);
      const from = currentPuzzle.verifiedSolutionUci.slice(0, 2) as Square;
      const to = currentPuzzle.verifiedSolutionUci.slice(2, 4) as Square;
      const promo = currentPuzzle.verifiedSolutionUci.slice(4, 5) || undefined;
      const mv = chess.move({ from, to, promotion: promo as any });
      if (mv) {
        setBoardFen(chess.fen());
        setCorrectMoveSquares({ from, to });
      }
    } catch {
      // ignore
    }
    setWasRevealed(true);
    setFeedback({
      isCorrect: true,
      text: `Solution revealed: ${currentPuzzle.verifiedSolutionSan} (line: ${currentPuzzle.supportingPv.join(' ')}). Revealing does not count as an independent solve.`,
    });
  };

  const handleResetPosition = () => {
    if (!currentPuzzle) return;
    cancelSnapBack();
    setSolutionStepIndex(0);
    setBoardFen(currentPuzzle.fen);
    setFeedback(null);
    setHintLevel(0);
    setWasRevealed(false);
    setCorrectMoveSquares(null);
  };

  if (allPuzzles.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center space-y-4">
        <Target className="h-12 w-12 text-slate-600 mx-auto" />
        <h2 className="text-xl font-bold text-white">No Tactical Puzzles Generated Yet</h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Analyse your games with Stockfish 19 to automatically generate deduplicated personal puzzles from your mistakes and missed wins.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            to="/import"
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-colors"
          >
            Import Games
          </Link>
          <Link
            to="/analysis"
            className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm transition-colors"
          >
            Go to Analysis
          </Link>
        </div>
      </div>
    );
  }

  const totalSolved = Object.values(progressMap).filter((p) => p.solvedCount > 0).length;
  const activeProg = currentPuzzle ? progressMap[currentPuzzle.id] : undefined;

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-5 space-y-4 overflow-x-hidden">
      {/* Top Header & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3 w-full max-w-full">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 shrink-0 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center border border-rose-500/20">
            <Target className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">Personal Puzzle Trainer</h1>
            <p className="text-xs text-slate-400">
              {allPuzzles.length} deduplicated puzzles • {totalSolved} mastered
            </p>
          </div>
        </div>

        <div className="w-full max-w-full min-w-0 flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-surface border border-edge shrink-0">
            <Flame className="h-4 w-4 text-amber-500" />
            <span className="text-ink-muted">Streak:</span>
            <strong className="text-ink tabular-nums">{streak}</strong>
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setPinnedSolvedId(null);
              setStatusFilter(e.target.value as any);
              setCurrentIndex(0);
            }}
            aria-label="Filter by puzzle status"
            className="px-3 py-2 min-h-[44px] rounded-xl bg-surface border border-edge text-ink max-w-full min-w-0"
          >
            <option value="all">All Statuses</option>
            <option value="unsolved">Unsolved</option>
            <option value="solved">Solved</option>
            <option value="failed">Previously Failed</option>
            <option value="due">Due for Review</option>
          </select>

          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl border font-medium transition-colors cursor-pointer ${
              filtersOpen ||
              selectedGameId !== 'all' ||
              difficultyFilter !== 'all' ||
              sideFilter !== 'all' ||
              themeFilter !== 'all'
                ? 'bg-surface-selected border-accent text-accent'
                : 'bg-surface border-edge text-ink hover:bg-surface-hover'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>
              Filters
              {(selectedGameId !== 'all' ? 1 : 0) +
                (difficultyFilter !== 'all' ? 1 : 0) +
                (sideFilter !== 'all' ? 1 : 0) +
                (themeFilter !== 'all' ? 1 : 0) >
              0
                ? ` (${
                    (selectedGameId !== 'all' ? 1 : 0) +
                    (difficultyFilter !== 'all' ? 1 : 0) +
                    (sideFilter !== 'all' ? 1 : 0) +
                    (themeFilter !== 'all' ? 1 : 0)
                  })`
                : ''}
            </span>
          </button>
        </div>

        {filtersOpen && (
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs p-3 rounded-xl bg-surface border border-edge">
            <select
              value={selectedGameId}
              onChange={(e) => {
                setPinnedSolvedId(null);
                setSelectedGameId(e.target.value);
                setCurrentIndex(0);
              }}
              aria-label="Filter by source game"
              className="px-2.5 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink min-w-0"
            >
              <option value="all">All Games ({allPuzzles.length})</option>
              {games.map((g) => {
                const count = allPuzzles.filter((p) => p.sourceGameId === g.id).length;
                if (count === 0) return null;
                return (
                  <option key={g.id} value={g.id}>
                    {g.white} vs {g.black} ({count})
                  </option>
                );
              })}
            </select>

            <select
              value={difficultyFilter}
              onChange={(e) => {
                setPinnedSolvedId(null);
                setDifficultyFilter(e.target.value as any);
                setCurrentIndex(0);
              }}
              aria-label="Filter by difficulty"
              className="px-2.5 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink min-w-0"
            >
              <option value="all">All Difficulties</option>
              <option value="easy">Easy (300+ cp)</option>
              <option value="medium">Medium (180+ cp)</option>
              <option value="hard">Hard (100+ cp)</option>
            </select>

            <select
              value={sideFilter}
              onChange={(e) => {
                setPinnedSolvedId(null);
                setSideFilter(e.target.value as any);
                setCurrentIndex(0);
              }}
              aria-label="Filter by side to move"
              className="px-2.5 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink min-w-0"
            >
              <option value="all">White &amp; Black</option>
              <option value="w">White to Move</option>
              <option value="b">Black to Move</option>
            </select>

            <select
              value={themeFilter}
              onChange={(e) => {
                setPinnedSolvedId(null);
                setThemeFilter(e.target.value);
                setCurrentIndex(0);
              }}
              aria-label="Filter by tactical theme"
              className="px-2.5 py-2 min-h-[40px] rounded-lg bg-app border border-edge text-ink min-w-0"
            >
              <option value="all">All Themes</option>
              {availableThemes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {filteredPuzzles.length === 0 ? (
        <div className="p-12 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-3">
          <p className="text-sm text-slate-300">No puzzles match the selected filters.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedGameId('all');
              setStatusFilter('all');
              setDifficultyFilter('all');
              setSideFilter('all');
              setThemeFilter('all');
            }}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : currentPuzzle ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start w-full min-w-0">
          {/* Left: Interactive ChessBoard */}
          <div className="lg:col-span-7 flex flex-col items-center gap-3 w-full min-w-0">
            <div className="w-full flex justify-center min-w-0">
              <div className="w-full max-w-[480px] aspect-square">
                <ChessBoard
                  fen={boardFen || currentPuzzle.fen}
                  orientation={currentPuzzle.sideToMove === 'w' ? 'white' : 'black'}
                  theme={boardTheme}
                  interactive={!isAnimatingSnapBack && !feedback?.isCorrect}
                  wrongMove={wrongMoveSquares}
                  correctMove={correctMoveSquares}
                  onMove={handleBoardMove}
                  showBestMoveArrow={Boolean(feedback?.isCorrect || hintLevel === 2)}
                  bestMove={currentPuzzle.verifiedSolutionUci}
                />
              </div>
            </div>

            <div className="w-full max-w-[480px] flex items-center justify-between px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs font-semibold">
              <span className="flex items-center gap-2">
                <span
                  className={`h-3 w-3 rounded-full border ${
                    currentPuzzle.sideToMove === 'w' ? 'bg-slate-100 border-slate-300' : 'bg-slate-900 border-slate-600'
                  }`}
                />
                <span className="text-white font-bold">
                  {currentPuzzle.sideToMove === 'w' ? 'White' : 'Black'} to Move
                </span>
              </span>
              <span className="font-mono text-slate-400">
                Puzzle {safeIndex + 1} of {filteredPuzzles.length}
              </span>
            </div>
          </div>

          {/* Right: Puzzle Details, Feedback & Controls */}
          <div className="lg:col-span-5 flex flex-col gap-3.5 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl w-full min-w-0">
            <div className="border-b border-slate-800 pb-3 space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-mono font-bold text-slate-400">
                  Move {currentPuzzle.moveNumber}{currentPuzzle.sideToMove === 'w' ? '.' : '...'} •{' '}
                  <span className="capitalize text-slate-300">{currentPuzzle.difficulty}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {activeProg && activeProg.solvedCount > 0 && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      Solved ({activeProg.solvedCount}x)
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-500/20 text-rose-400 border border-rose-500/30">
                    -{currentPuzzle.centipawnLoss} cp
                  </span>
                  {activeProg && activeProg.solvedCount > 0 && (
                    <span
                      data-testid="puzzle-solved-badge"
                      className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    >
                      Solved
                    </span>
                  )}
                </div>
              </div>
              <h2 className="text-base font-bold text-white">{currentPuzzle.sourceTitle}</h2>
              <p className="text-xs text-slate-400">
                In the game, <strong className="text-slate-200">{currentPuzzle.playedBadMoveSan}</strong> was played.
                {activeProg ? ` Attempts: ${activeProg.attempts}.` : ''}
              </p>
            </div>

            {/* Dynamic Feedback Box */}
            <div
              data-testid="puzzle-feedback"
              className={`p-3.5 rounded-xl border text-xs ${
                feedback
                  ? feedback.isCorrect
                    ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
                    : 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                  : 'bg-slate-950 border-slate-800 text-slate-300'
              }`}
            >
              {feedback ? (
                <div className="flex items-start gap-2">
                  {feedback.isCorrect ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <p className="leading-relaxed font-medium">{feedback.text}</p>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-slate-400">
                  <Target className="h-4 w-4 text-emerald-400" />
                  <span>Click or drag a piece to play your solution.</span>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShowHint}
                className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-amber-400 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Lightbulb className="h-3.5 w-3.5" />
                <span>{hintLevel === 0 ? 'Show Hint' : 'Deeper Hint'}</span>
              </button>

              <button
                type="button"
                onClick={handleRevealSolution}
                className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5 text-slate-400" />
                <span>Show Solution</span>
              </button>

              <button
                type="button"
                onClick={handleResetPosition}
                className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retry Puzzle</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleSelectIndex(Math.floor(Math.random() * filteredPuzzles.length))
                }
                className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Random Puzzle</span>
              </button>
            </div>

            {/* Source Position Navigation (exact ply before mistake vs after mistake) */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/80">
              <button
                type="button"
                data-testid="open-puzzle-position-btn"
                onClick={() =>
                  navigate(
                    buildReviewRoute(currentPuzzle.sourceGameId, {
                      ply: Math.max(0, currentPuzzle.ply - 1),
                      source: 'drill',
                      puzzleId: currentPuzzle.id,
                    })
                  )
                }
                className="py-2 px-3 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/40 text-emerald-300 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Swords className="h-3.5 w-3.5" />
                <span>Open Puzzle Position</span>
              </button>

              <button
                type="button"
                data-testid="show-original-mistake-btn"
                onClick={() =>
                  navigate(
                    buildReviewRoute(currentPuzzle.sourceGameId, {
                      ply: currentPuzzle.ply,
                      source: 'drill',
                      puzzleId: currentPuzzle.id,
                    })
                  )
                }
                className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Show Original Mistake</span>
              </button>
            </div>

            {/* Navigation: Prev / Jump / Next */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => handleSelectIndex(safeIndex - 1, filteredPuzzles[safeIndex - 1])}
                className="px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-40 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Prev</span>
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const num = parseInt(jumpInput, 10);
                  if (Number.isFinite(num) && num >= 1 && num <= filteredPuzzles.length) {
                    handleSelectIndex(num - 1);
                    setJumpInput('');
                  }
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="number"
                  min={1}
                  max={filteredPuzzles.length}
                  placeholder={`#1-${filteredPuzzles.length}`}
                  value={jumpInput}
                  onChange={(e) => setJumpInput(e.target.value)}
                  className="w-16 sm:w-20 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 font-mono"
                />
                <button
                  type="submit"
                  className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Go
                </button>
              </form>

              {feedback?.isCorrect && safeIndex >= filteredPuzzles.length - 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    setPinnedSolvedId(null);
                    setFeedback(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1 cursor-pointer shadow-md"
                >
                  <span>Done</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={safeIndex >= filteredPuzzles.length - 1}
                  onClick={() => handleSelectIndex(safeIndex + 1, filteredPuzzles[safeIndex + 1])}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 font-bold text-xs flex items-center gap-1 cursor-pointer shadow-md"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
