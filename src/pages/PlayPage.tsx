import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Chess, Square } from 'chess.js';
import {
  Cpu,
  GraduationCap,
  Users,
  RotateCcw,
  Flag,
  Handshake,
  Undo2,
  FlipVertical2,
  Download,
  Swords,
  Volume2,
  VolumeX,
  HelpCircle,
  Lightbulb,
  BookOpen,
  Target,
  Sparkles,
  Play as PlayIcon,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard/ChessBoard';
import { engineClient } from '../engine/engineClient';
import { storageService } from '../storage/indexedDb';
import { soundService } from '../services/soundService';
import { PositionService } from '../chess/positionService';
import { analyzeOpening, STANDARD_START_FEN } from '../chess/openings';
import {
  BoardThemeId,
  loadAppearancePreferences,
  subscribeAppearanceChange,
} from '../utils/appearancePreferences';
import { getPrimaryProfile } from '../services/primaryProfileService';
import { coachMove, type Language } from '../coach/advice';
import { spokenMoves } from '../coach/speech';
import { buildReviewRoute } from '../utils/routes';
import { GameMetadata, GameResult } from '../types/chess';

type PlayMode = 'coach' | 'computer' | 'local';
type CoachMode = 'learn' | 'guided' | 'challenge';
type DifficultyId =
  | 'beginner'
  | 'casual'
  | 'intermediate'
  | 'advanced'
  | 'expert'
  | 'master'
  | 'max'
  | 'adaptive';

interface DifficultySpec {
  id: DifficultyId;
  label: string;
  approxLabel: string;
  depth: number;
  nodeLimit: number;
  movetimeMs: number;
  blunderRate: number; // probability of choosing a suboptimal legal move for beginner-friendliness
}

const DIFFICULTIES: DifficultySpec[] = [
  { id: 'beginner', label: 'Beginner', approxLabel: '~600–900 (approx.)', depth: 4, nodeLimit: 600, movetimeMs: 120, blunderRate: 0.42 },
  { id: 'casual', label: 'Casual', approxLabel: '~900–1200 (approx.)', depth: 6, nodeLimit: 1800, movetimeMs: 180, blunderRate: 0.25 },
  { id: 'intermediate', label: 'Intermediate', approxLabel: '~1200–1500 (approx.)', depth: 8, nodeLimit: 4500, movetimeMs: 250, blunderRate: 0.12 },
  { id: 'advanced', label: 'Advanced', approxLabel: '~1500–1850 (approx.)', depth: 10, nodeLimit: 12000, movetimeMs: 320, blunderRate: 0.04 },
  { id: 'expert', label: 'Expert', approxLabel: '~1850–2150 (approx.)', depth: 12, nodeLimit: 25000, movetimeMs: 420, blunderRate: 0 },
  { id: 'master', label: 'Master', approxLabel: '~2150–2500 (approx.)', depth: 14, nodeLimit: 55000, movetimeMs: 550, blunderRate: 0 },
  { id: 'max', label: 'Maximum Strength', approxLabel: 'SF19 full search', depth: 16, nodeLimit: 120000, movetimeMs: 900, blunderRate: 0 },
  { id: 'adaptive', label: 'Adaptive', approxLabel: 'Adjusts to your play', depth: 8, nodeLimit: 5000, movetimeMs: 250, blunderRate: 0.14 },
];

const CLOCK_PRESETS: Array<{ id: string; label: string; baseSec: number; incSec: number }> = [
  { id: 'untimed', label: 'Untimed', baseSec: 0, incSec: 0 },
  { id: '1+0', label: '1+0', baseSec: 60, incSec: 0 },
  { id: '1+1', label: '1+1', baseSec: 60, incSec: 1 },
  { id: '2+1', label: '2+1', baseSec: 120, incSec: 1 },
  { id: '3+0', label: '3+0', baseSec: 180, incSec: 0 },
  { id: '3+2', label: '3+2', baseSec: 180, incSec: 2 },
  { id: '5+0', label: '5+0', baseSec: 300, incSec: 0 },
  { id: '5+3', label: '5+3', baseSec: 300, incSec: 3 },
  { id: '10+0', label: '10+0', baseSec: 600, incSec: 0 },
  { id: '10+5', label: '10+5', baseSec: 600, incSec: 5 },
  { id: '15+10', label: '15+10', baseSec: 900, incSec: 10 },
  { id: '30+0', label: '30+0', baseSec: 1800, incSec: 0 },
];

const ACTIVE_PLAY_KEY = 'chess_review_active_play_v1';

interface SavedActiveGame {
  id: string;
  mode: PlayMode;
  coachMode: CoachMode;
  difficulty: DifficultyId;
  playerColor: 'w' | 'b';
  clockId: string;
  startFen: string;
  movesSan: string[];
  whiteMs: number;
  blackMs: number;
  savedAt: string;
}

const ASK_QUESTIONS: Array<{ id: string; en: string; hi: string }> = [
  { id: 'threat', en: 'What is my opponent threatening?', hi: 'सामने वाले का खतरा क्या है?' },
  { id: 'best', en: 'Why is this the best move?', hi: 'यह सबसे अच्छी चाल क्यों है?' },
  { id: 'improve', en: 'Which piece should I improve?', hi: 'कौन सा मोहरा सुधारना चाहिए?' },
  { id: 'castle', en: 'Should I castle now?', hi: 'क्या अब किलेबंदी करूँ?' },
  { id: 'opening', en: 'What is the opening plan?', hi: 'ओपनिंग की योजना क्या है?' },
];

function formatClock(ms: number): string {
  const safe = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const PlayPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const primaryProfile = useMemo(() => getPrimaryProfile(), []);
  const [language, setLanguage] = useState<Language>(primaryProfile?.language || 'en');
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>(() => loadAppearancePreferences().boardTheme);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [fullscreenBoard, setFullscreenBoard] = useState(false);

  // Setup state
  const [inGame, setInGame] = useState(false);
  const [playMode, setPlayMode] = useState<PlayMode>('coach');
  const [coachMode, setCoachMode] = useState<CoachMode>('learn');
  const [difficulty, setDifficulty] = useState<DifficultyId>('intermediate');
  const [colorChoice, setColorChoice] = useState<'w' | 'b' | 'random'>('w');
  const [playerColor, setPlayerColor] = useState<'w' | 'b'>('w');
  const [clockId, setClockId] = useState<string>('10+0');
  const [startFen, setStartFen] = useState<string>(STANDARD_START_FEN);
  const [customFenInput, setCustomFenInput] = useState('');
  const [savedResume, setSavedResume] = useState<SavedActiveGame | null>(null);

  // Active game state
  const [gameId, setGameId] = useState<string>(() => `local_${Date.now()}`);
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [resultReason, setResultReason] = useState<string | null>(null);
  const [drawOffered, setDrawOffered] = useState(false);
  const [savedGameId, setSavedGameId] = useState<string | null>(null);
  const [isThinking, setIsThinking] = useState(false);

  // Clocks using monotonic performance.now()
  const [whiteMs, setWhiteMs] = useState(600000);
  const [blackMs, setBlackMs] = useState(600000);
  const lastClockTickRef = useRef<number | null>(null);

  // Coach state (strictly separate from opponent move selector!)
  const [coachMessage, setCoachMessage] = useState<string>('');
  const [coachHintUci, setCoachHintUci] = useState<string | undefined>(undefined);
  const [coachAnswer, setCoachAnswer] = useState<string>('');
  const [showWhy, setShowWhy] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [undoCount, setUndoCount] = useState(0);

  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const unsub = subscribeAppearanceChange((p) => setBoardTheme(p.boardTheme));
    try {
      const raw = localStorage.getItem(ACTIVE_PLAY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedActiveGame;
        if (parsed && Array.isArray(parsed.movesSan)) {
          setSavedResume(parsed);
        }
      }
    } catch {
      // ignore
    }
    const fenParam = searchParams.get('fen');
    if (fenParam) {
      setCustomFenInput(fenParam);
    }
    return () => {
      unsub();
      aiAbortRef.current?.abort();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [searchParams]);

  // Reconstruct canonical Chess instance from startFen + movesSan
  const chess = useMemo(() => {
    const c = new Chess(startFen === STANDARD_START_FEN ? undefined : startFen);
    for (const san of movesSan) {
      try {
        c.move(san);
      } catch {
        break;
      }
    }
    return c;
  }, [startFen, movesSan]);

  const currentFen = chess.fen();
  const currentTurn = chess.turn();
  const isUserTurn = playMode === 'local' || currentTurn === playerColor;
  const activeClockPreset = useMemo(
    () => CLOCK_PRESETS.find((c) => c.id === clockId) || CLOCK_PRESETS[0],
    [clockId]
  );

  const openingInfo = useMemo(() => {
    if (startFen !== STANDARD_START_FEN || movesSan.length === 0) return null;
    return analyzeOpening(movesSan, currentFen) || null;
  }, [startFen, movesSan, currentFen]);

  const lastMove = useMemo(() => {
    const hist = chess.history({ verbose: true });
    if (hist.length === 0) return undefined;
    const m = hist[hist.length - 1];
    return { from: m.from as Square, to: m.to as Square };
  }, [chess]);

  const material = useMemo(() => PositionService.getMaterialBalance(currentFen), [currentFen]);

  const speakText = useCallback(
    (text: string) => {
      if (!voiceEnabled || !text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(spokenMoves(text, language));
        utt.lang = language === 'hi' ? 'hi-IN' : 'en-US';
        utt.rate = 0.98;
        window.speechSynthesis.speak(utt);
      } catch {
        // graceful fallback
      }
    },
    [voiceEnabled, language]
  );

  // Persist active unfinished game locally so refresh never loses it
  useEffect(() => {
    if (!inGame || gameResult) return;
    const payload: SavedActiveGame = {
      id: gameId,
      mode: playMode,
      coachMode,
      difficulty,
      playerColor,
      clockId,
      startFen,
      movesSan,
      whiteMs,
      blackMs,
      savedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(ACTIVE_PLAY_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota
    }
  }, [inGame, gameResult, gameId, playMode, coachMode, difficulty, playerColor, clockId, startFen, movesSan, whiteMs, blackMs]);

  const finishAndSaveGame = useCallback(
    async (result: GameResult, reason: string, finalMoves: string[]) => {
      setGameResult(result);
      setResultReason(reason);
      aiAbortRef.current?.abort();
      try {
        localStorage.removeItem(ACTIVE_PLAY_KEY);
      } catch {}

      if (soundEnabled) {
        try {
          if (result === '1/2-1/2') soundService.playMove();
          else soundService.playCheckmate();
        } catch {}
      }

      const c = new Chess(startFen === STANDARD_START_FEN ? undefined : startFen);
      for (const san of finalMoves) {
        try {
          c.move(san);
        } catch {
          break;
        }
      }
      const whiteName =
        playMode === 'local'
          ? 'White'
          : playerColor === 'w'
            ? primaryProfile?.username || 'You'
            : playMode === 'coach'
              ? 'Acharya Hari'
              : `Stockfish (${difficulty})`;
      const blackName =
        playMode === 'local'
          ? 'Black'
          : playerColor === 'b'
            ? primaryProfile?.username || 'You'
            : playMode === 'coach'
              ? 'Acharya Hari'
              : `Stockfish (${difficulty})`;

      c.header('Event', playMode === 'coach' ? 'Acharya Hari Coaching Game' : playMode === 'computer' ? 'Computer Game' : 'Local Pass & Play');
      c.header('Site', 'Chess Review Local');
      c.header('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
      c.header('White', whiteName);
      c.header('Black', blackName);
      c.header('Result', result);
      if (activeClockPreset.baseSec > 0) {
        c.header('TimeControl', `${activeClockPreset.baseSec}+${activeClockPreset.incSec}`);
      }
      if (startFen !== STANDARD_START_FEN) {
        c.header('SetUp', '1');
        c.header('FEN', startFen);
      }

      const meta: GameMetadata = {
        id: gameId,
        platform: 'manual',
        white: whiteName,
        black: blackName,
        result,
        date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
        event:
          playMode === 'coach'
            ? `Acharya Hari (${coachMode})`
            : playMode === 'computer'
              ? `Computer (${difficulty})`
              : 'Local Pass & Play',
        timeControl: activeClockPreset.baseSec > 0 ? `${activeClockPreset.baseSec}+${activeClockPreset.incSec}` : '-',
        timeClass:
          activeClockPreset.baseSec === 0
            ? 'unknown'
            : activeClockPreset.baseSec <= 120
              ? 'bullet'
              : activeClockPreset.baseSec <= 300
                ? 'blitz'
                : activeClockPreset.baseSec <= 900
                  ? 'rapid'
                  : 'classical',
        timeControlDisplay: activeClockPreset.label,
        initialFen: startFen !== STANDARD_START_FEN ? startFen : undefined,
        openingName: openingInfo?.opening.name,
        eco: openingInfo?.opening.eco,
        pgn: c.pgn(),
        plyCount: finalMoves.length,
        importedAt: new Date().toISOString(),
      };

      try {
        await storageService.saveGamesIdempotent([meta]);
        setSavedGameId(meta.id);
      } catch {
        // non-fatal
      }
    },
    [
      activeClockPreset,
      coachMode,
      difficulty,
      gameId,
      openingInfo,
      playMode,
      playerColor,
      primaryProfile,
      soundEnabled,
      startFen,
    ]
  );

  // Check terminal states after every move
  useEffect(() => {
    if (!inGame || gameResult) return;
    if (chess.isCheckmate()) {
      const winner: GameResult = chess.turn() === 'w' ? '0-1' : '1-0';
      void finishAndSaveGame(winner, 'Checkmate', movesSan);
    } else if (chess.isStalemate()) {
      void finishAndSaveGame('1/2-1/2', 'Stalemate', movesSan);
    } else if (chess.isThreefoldRepetition()) {
      void finishAndSaveGame('1/2-1/2', 'Threefold repetition', movesSan);
    } else if (chess.isInsufficientMaterial()) {
      void finishAndSaveGame('1/2-1/2', 'Insufficient material', movesSan);
    } else if (chess.isDraw()) {
      void finishAndSaveGame('1/2-1/2', 'Fifty-move rule / Draw', movesSan);
    }
  }, [chess, inGame, gameResult, movesSan, finishAndSaveGame]);

  // Monotonic clock ticker (resistant to background-tab setInterval drift!)
  useEffect(() => {
    if (!inGame || gameResult || activeClockPreset.baseSec === 0 || movesSan.length === 0) {
      lastClockTickRef.current = null;
      return;
    }
    lastClockTickRef.current = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const prev = lastClockTickRef.current ?? now;
      lastClockTickRef.current = now;
      const elapsed = Math.max(0, now - prev);

      if (chess.turn() === 'w') {
        setWhiteMs((cur) => {
          const next = cur - elapsed;
          if (next <= 0) {
            void finishAndSaveGame('0-1', 'White ran out of time', movesSan);
            return 0;
          }
          return next;
        });
      } else {
        setBlackMs((cur) => {
          const next = cur - elapsed;
          if (next <= 0) {
            void finishAndSaveGame('1-0', 'Black ran out of time', movesSan);
            return 0;
          }
          return next;
        });
      }
    }, 100);
    return () => clearInterval(id);
  }, [inGame, gameResult, activeClockPreset.baseSec, movesSan, chess, finishAndSaveGame]);

  const applyMoveInternal = useCallback(
    (san: string, moverColor: 'w' | 'b', fenBeforeMove: string, uci: string) => {
      setDrawOffered(false);
      setCoachHintUci(undefined);

      if (activeClockPreset.incSec > 0 && movesSan.length > 0) {
        if (moverColor === 'w') setWhiteMs((v) => v + activeClockPreset.incSec * 1000);
        else setBlackMs((v) => v + activeClockPreset.incSec * 1000);
      }

      setMovesSan((prev) => [...prev, san]);

      if (soundEnabled) {
        try {
          if (san.includes('#')) soundService.playCheckmate();
          else if (san.includes('+')) soundService.playCheck();
          else if (san.includes('x')) soundService.playCapture();
          else soundService.playMove();
        } catch {}
      }

      // Live Acharya Hari coaching in Learn mode (strictly in-app!)
      if (playMode === 'coach' && coachMode === 'learn') {
        try {
          const tmp = new Chess(fenBeforeMove);
          const mv = tmp.move(san);
          if (mv) {
            const singleMoveAnalysis = {
              ply: 1,
              turn: moverColor,
              san: mv.san,
              uci,
              fenBefore: fenBeforeMove,
              fenAfter: tmp.fen(),
              evalBefore: { score: { type: 'cp' as const, value: 0 }, depth: 0, bestMove: uci, pv: [uci], topLines: [] },
              evalAfter: { score: { type: 'cp' as const, value: 0 }, depth: 0, bestMove: '', pv: [], topLines: [] },
              bestMove: uci,
              bestMoveSan: mv.san,
              centipawnLoss: 0,
              winProbabilityBefore: 50,
              winProbabilityAfter: 50,
              accuracy: 100,
              isEvaluated: false,
              isForced: false,
              classification: 'good' as const,
              commentary: '',
              phase: PositionService.getGamePhase(fenBeforeMove, movesSan.length + 1),
            };
            const evalAdvice = coachMove(
              {
                gameId,
                analyzedAt: new Date().toISOString(),
                engineVersion: 'Stockfish 19',
                targetDepth: 0,
                whiteAccuracy: null,
                blackAccuracy: null,
                whiteAcpl: null,
                blackAcpl: null,
                moves: [singleMoveAnalysis],
                whiteClassifications: {} as any,
                blackClassifications: {} as any,
                totalPlies: 1,
              },
              1,
              language
            );
            const msg = evalAdvice?.text || evalAdvice?.why || `${mv.san} played.`;
            setCoachMessage(msg);
            speakText(msg);
          }
        } catch {
          // ignore non-critical coaching preview failure
        }
      }
    },
    [activeClockPreset.incSec, coachMode, language, movesSan.length, playMode, soundEnabled, speakText]
  );

  // Computer / Acharya Hari opponent move selection
  useEffect(() => {
    if (!inGame || gameResult || playMode === 'local' || currentTurn === playerColor) return;
    if (chess.isGameOver()) return;

    const spec = DIFFICULTIES.find((d) => d.id === difficulty) || DIFFICULTIES[2];
    const abortCtrl = new AbortController();
    aiAbortRef.current = abortCtrl;
    setIsThinking(true);

    const run = async () => {
      try {
        const legal = chess.moves({ verbose: true });
        if (legal.length === 0) return;

        // Controlled beginner/casual inaccuracy rate
        if (spec.blunderRate > 0 && Math.random() < spec.blunderRate) {
          const pick = legal[Math.floor(Math.random() * legal.length)];
          if (!abortCtrl.signal.aborted) {
            applyMoveInternal(pick.san, chess.turn(), currentFen, `${pick.from}${pick.to}${pick.promotion || ''}`);
          }
          return;
        }

        await engineClient.init();
        if (abortCtrl.signal.aborted) return;
        const evalRes = await engineClient.evaluatePosition(currentFen, {
          depth: spec.depth,
          nodeLimit: spec.nodeLimit,
          timeLimitMs: spec.movetimeMs,
          depthPriority: false,
          multipv: 1,
          signal: abortCtrl.signal,
        });
        if (abortCtrl.signal.aborted) return;

        const bestUci = evalRes.bestMove;
        if (bestUci && bestUci !== '(none)' && bestUci.length >= 4) {
          const san = PositionService.uciToSan(currentFen, bestUci);
          if (san) {
            applyMoveInternal(san, chess.turn(), currentFen, bestUci);
            return;
          }
        }
        // Fallback legal move
        const fallback = legal[0];
        applyMoveInternal(fallback.san, chess.turn(), currentFen, `${fallback.from}${fallback.to}${fallback.promotion || ''}`);
      } catch {
        if (!abortCtrl.signal.aborted) {
          const legal = chess.moves({ verbose: true });
          if (legal.length > 0) {
            const pick = legal[0];
            applyMoveInternal(pick.san, chess.turn(), currentFen, `${pick.from}${pick.to}${pick.promotion || ''}`);
          }
        }
      } finally {
        if (!abortCtrl.signal.aborted) setIsThinking(false);
      }
    };

    const timer = setTimeout(() => void run(), 180);
    return () => {
      clearTimeout(timer);
      abortCtrl.abort();
    };
  }, [inGame, gameResult, playMode, currentTurn, playerColor, difficulty, currentFen, chess, applyMoveInternal]);

  const handleUserMove = (from: Square, to: Square, promotion?: string): boolean => {
    if (!inGame || gameResult || !isUserTurn || isThinking) return false;
    try {
      const tmp = new Chess(currentFen);
      const mv = tmp.move({ from, to, promotion: promotion || 'q' });
      if (!mv) return false;
      applyMoveInternal(mv.san, mv.color, currentFen, `${mv.from}${mv.to}${mv.promotion || ''}`);
      return true;
    } catch {
      return false;
    }
  };

  const handleStartGame = (mode: PlayMode, fenOverride?: string) => {
    const resolvedColor: 'w' | 'b' =
      colorChoice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : colorChoice;
    const preset = CLOCK_PRESETS.find((c) => c.id === clockId) || CLOCK_PRESETS[0];
    const startPos = fenOverride?.trim() || STANDARD_START_FEN;

    // Validate custom FEN before entering game
    try {
      new Chess(startPos);
    } catch {
      setCoachMessage('Invalid FEN position. Check piece placement and try again.');
      return;
    }

    setGameId(`local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    setPlayMode(mode);
    setPlayerColor(resolvedColor);
    setOrientation(resolvedColor === 'b' ? 'black' : 'white');
    setStartFen(startPos);
    setMovesSan([]);
    setGameResult(null);
    setResultReason(null);
    setSavedGameId(null);
    setWhiteMs(preset.baseSec * 1000);
    setBlackMs(preset.baseSec * 1000);
    setHintsUsed(0);
    setUndoCount(0);
    setCoachHintUci(undefined);
    setCoachAnswer('');
    setCoachMessage(
      mode === 'coach'
        ? language === 'hi'
          ? 'नमस्ते! मैं आचार्य हरि हूँ। हर चाल सोचकर चलो — ज़रूरत हो तो Hint या Ask Coach दबाओ।'
          : 'Welcome! I am Acharya Hari. Play thoughtfully — tap Hint or Ask Coach whenever you need guidance.'
        : ''
    );
    setInGame(true);
  };

  const handleResumeSaved = () => {
    if (!savedResume) return;
    setGameId(savedResume.id);
    setPlayMode(savedResume.mode);
    setCoachMode(savedResume.coachMode);
    setDifficulty(savedResume.difficulty);
    setPlayerColor(savedResume.playerColor);
    setOrientation(savedResume.playerColor === 'b' ? 'black' : 'white');
    setClockId(savedResume.clockId);
    setStartFen(savedResume.startFen);
    setMovesSan(savedResume.movesSan);
    setWhiteMs(savedResume.whiteMs);
    setBlackMs(savedResume.blackMs);
    setGameResult(null);
    setResultReason(null);
    setInGame(true);
  };

  const handleUndo = () => {
    if (movesSan.length === 0 || gameResult || isThinking) return;
    aiAbortRef.current?.abort();
    setUndoCount((u) => u + 1);
    setMovesSan((prev) => {
      if (playMode === 'local') return prev.slice(0, -1);
      // Undo both engine reply and user's last move
      return prev.length >= 2 && currentTurn === playerColor ? prev.slice(0, -2) : prev.slice(0, -1);
    });
  };

  const handleHint = async () => {
    if (!inGame || gameResult || playMode === 'local' || !isUserTurn) return;
    if (playMode === 'coach' && coachMode === 'challenge') return;
    setHintsUsed((h) => h + 1);
    try {
      await engineClient.init();
      const res = await engineClient.evaluatePosition(currentFen, {
        depth: 10,
        nodeLimit: 12000,
        timeLimitMs: 300,
        depthPriority: false,
      });
      if (res.bestMove && res.bestMove !== '(none)') {
        setCoachHintUci(res.bestMove);
        const san = PositionService.uciToSan(currentFen, res.bestMove) || res.bestMove;
        setCoachMessage(
          language === 'hi'
            ? `सुझाव: ${san} पर विचार करो। इससे स्थिति बेहतर रहती है।`
            : `Hint: Consider ${san} in this position.`
        );
      }
    } catch {
      setCoachMessage('Hint unavailable while engine initializes.');
    }
  };

  const handleAskCoach = async (questionId: string) => {
    if (playMode === 'coach' && coachMode === 'challenge') return;
    if (questionId === 'opening') {
      setCoachAnswer(
        openingInfo
          ? `${openingInfo.opening.name} (${openingInfo.opening.eco}) — Focus on central control, minor piece development, and early king safety.`
          : 'Develop minor pieces toward the center, contest e4/d4/e5/d5, and castle early.'
      );
      return;
    }
    if (questionId === 'castle') {
      const castleLegal = chess.moves().some((m) => m === 'O-O' || m === 'O-O-O');
      setCoachAnswer(
        castleLegal
          ? 'Castling is currently legal. Getting your king safe and connecting rooks is usually high priority.'
          : 'Castling is not currently legal here — focus on clearing pieces or addressing checks first.'
      );
      return;
    }
    if (questionId === 'improve') {
      setCoachAnswer(
        'Check which minor piece or rook is still on its starting square or has the fewest legal moves — improving your least active piece often creates plans.'
      );
      return;
    }
    await handleHint();
    setCoachAnswer(
      questionId === 'threat'
        ? 'Watch checks, captures, and undefended pieces first — the highlighted arrow shows the strongest active response.'
        : 'The highlighted candidate improves piece coordination or solves the immediate tactical demand.'
    );
  };

  const handleExportPgn = () => {
    const pgn = chess.pgn();
    const blob = new Blob([pgn || movesSan.join(' ')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${gameId}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!inGame) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-5 space-y-5" data-testid="play-setup-page">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">Play Chess</h1>
          <p className="text-xs sm:text-sm text-ink-secondary">
            Play locally with Stockfish 19 or learn live with Acharya Hari.
          </p>
        </div>

        {/* Continue previous unfinished game */}
        {savedResume && savedResume.movesSan.length > 0 && (
          <div className="p-4 rounded-2xl bg-surface-selected border border-accent/40 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-ink">Continue Unfinished Game</div>
              <div className="text-xs text-ink-secondary tabular-nums">
                {savedResume.movesSan.length} moves · {savedResume.mode === 'coach' ? 'Acharya Hari' : savedResume.mode}
              </div>
            </div>
            <button
              type="button"
              onClick={handleResumeSaved}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-bold cursor-pointer"
            >
              <PlayIcon className="w-4 h-4" />
              <span>Continue</span>
            </button>
          </div>
        )}

        {/* Primary 3 Play Modes */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => handleStartGame('coach')}
            className="text-left p-5 rounded-2xl bg-surface border border-edge hover:border-accent/60 transition-colors space-y-2 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-surface-selected border border-accent/30 flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-accent" />
            </div>
            <div className="text-base font-bold text-ink">Play with Acharya Hari</div>
            <p className="text-xs text-ink-secondary">
              Personal coach &amp; opponent with live hints, explanations, and guided practice.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleStartGame('computer')}
            className="text-left p-5 rounded-2xl bg-surface border border-edge hover:border-accent/60 transition-colors space-y-2 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-surface-subtle border border-edge flex items-center justify-center">
              <Cpu className="w-5 h-5 text-accent" />
            </div>
            <div className="text-base font-bold text-ink">Play vs Computer</div>
            <p className="text-xs text-ink-secondary">
              Stockfish 19 local engine from Beginner to Maximum Strength or Adaptive.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleStartGame('local')}
            className="text-left p-5 rounded-2xl bg-surface border border-edge hover:border-accent/60 transition-colors space-y-2 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-surface-subtle border border-edge flex items-center justify-center">
              <Users className="w-5 h-5 text-accent" />
            </div>
            <div className="text-base font-bold text-ink">Two Players</div>
            <p className="text-xs text-ink-secondary">
              Local pass &amp; play on the same device with optional chess clocks.
            </p>
          </button>
        </div>

        {/* Simple Configuration */}
        <section className="bg-surface border border-edge rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="space-y-1.5">
              <label className="font-semibold text-ink-muted uppercase tracking-wider">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyId)}
                className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink"
              >
                {DIFFICULTIES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} — {d.approxLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-ink-muted uppercase tracking-wider">Your Color</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['w', 'random', 'b'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColorChoice(c)}
                    className={`py-2 min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
                      colorChoice === c
                        ? 'bg-surface-selected border-accent text-accent'
                        : 'bg-app border-edge text-ink-secondary'
                    }`}
                  >
                    {c === 'w' ? 'White' : c === 'b' ? 'Black' : 'Random'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-ink-muted uppercase tracking-wider">Clock</label>
              <select
                value={clockId}
                onChange={(e) => setClockId(e.target.value)}
                className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink"
              >
                {CLOCK_PRESETS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-edge text-xs">
            <span className="font-semibold text-ink-muted mr-1">Coach Mode:</span>
            {(
              [
                { id: 'learn', label: 'Learn While Playing' },
                { id: 'guided', label: 'Guided Practice' },
                { id: 'challenge', label: 'Challenge Mode' },
              ] as const
            ).map((cm) => (
              <button
                key={cm.id}
                type="button"
                onClick={() => setCoachMode(cm.id)}
                className={`px-3 py-1.5 min-h-[36px] rounded-xl border font-semibold cursor-pointer ${
                  coachMode === cm.id
                    ? 'bg-surface-selected border-accent text-accent'
                    : 'bg-app border-edge text-ink-secondary'
                }`}
              >
                {cm.label}
              </button>
            ))}
          </div>
        </section>

        {/* Secondary Practice Modes */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-4 rounded-2xl bg-surface border border-edge space-y-2">
            <div className="font-bold text-ink flex items-center gap-1.5">
              <Target className="w-4 h-4 text-accent" />
              <span>Practice from Position</span>
            </div>
            <input
              type="text"
              value={customFenInput}
              onChange={(e) => setCustomFenInput(e.target.value)}
              placeholder="Paste FEN..."
              className="w-full px-2.5 py-2 rounded-lg bg-app border border-edge text-xs font-mono text-ink"
            />
            <button
              type="button"
              disabled={!customFenInput.trim()}
              onClick={() => handleStartGame('computer', customFenInput)}
              className="w-full py-2 rounded-lg bg-surface-subtle border border-edge hover:bg-surface-hover disabled:opacity-40 font-semibold text-ink cursor-pointer"
            >
              Start Position
            </button>
          </div>

          <Link
            to="/openings"
            className="p-4 rounded-2xl bg-surface border border-edge hover:border-accent/50 space-y-1.5"
          >
            <div className="font-bold text-ink flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-accent" />
              <span>Opening Practice</span>
            </div>
            <p className="text-ink-secondary">Explore 12,724 lines and drill your repertoire.</p>
          </Link>

          <Link
            to="/drills"
            className="p-4 rounded-2xl bg-surface border border-edge hover:border-accent/50 space-y-1.5"
          >
            <div className="font-bold text-ink flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-accent" />
              <span>Endgame &amp; Mistake Drills</span>
            </div>
            <p className="text-ink-secondary">Practise real positions from your own games.</p>
          </Link>
        </section>
      </div>
    );
  }

  const topSide: 'w' | 'b' = orientation === 'white' ? 'b' : 'w';
  const bottomSide: 'w' | 'b' = orientation === 'white' ? 'w' : 'b';
  const topLabel =
    topSide === playerColor
      ? primaryProfile?.username || 'You'
      : playMode === 'local'
        ? topSide === 'w'
          ? 'White'
          : 'Black'
        : playMode === 'coach'
          ? 'Acharya Hari'
          : `Stockfish (${difficulty})`;
  const bottomLabel =
    bottomSide === playerColor
      ? primaryProfile?.username || 'You'
      : playMode === 'local'
        ? bottomSide === 'w'
          ? 'White'
          : 'Black'
        : playMode === 'coach'
          ? 'Acharya Hari'
          : `Stockfish (${difficulty})`;

  return (
    <div
      className={`max-w-6xl mx-auto px-3 sm:px-4 py-3 sm:py-4 ${fullscreenBoard ? 'fixed inset-0 z-50 bg-app overflow-y-auto max-w-none' : ''}`}
      data-testid="play-active-board"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: Board Column */}
        <div className="lg:col-span-7 flex flex-col items-center gap-2">
          {/* Top player + clock */}
          <div className="w-full max-w-[520px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface border border-edge">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2.5 h-2.5 rounded-full ${currentTurn === topSide && !gameResult ? 'bg-accent animate-pulse' : 'bg-ink-muted/40'}`} />
              <span className="text-sm font-semibold text-ink truncate">{topLabel}</span>
              {isThinking && currentTurn === topSide && (
                <span className="text-xs text-accent">Thinking…</span>
              )}
              {(topSide === 'w' ? material.whiteAdvantage : material.blackAdvantage) > 0 && (
                <span className="text-xs font-mono text-ink-muted">
                  +{topSide === 'w' ? material.whiteAdvantage : material.blackAdvantage}
                </span>
              )}
            </div>
            {activeClockPreset.baseSec > 0 && (
              <span className="font-mono text-base font-bold text-ink tabular-nums px-2 py-0.5 rounded bg-app border border-edge">
                {formatClock(topSide === 'w' ? whiteMs : blackMs)}
              </span>
            )}
          </div>

          {/* Interactive Board */}
          <div className="w-[min(92vw,520px)] aspect-square touch-none">
            <ChessBoard
              fen={currentFen}
              orientation={orientation}
              lastMove={lastMove}
              bestMove={coachHintUci}
              theme={boardTheme}
              interactive={!gameResult && isUserTurn && !isThinking}
              onMove={handleUserMove}
            />
          </div>

          {/* Bottom player + clock */}
          <div className="w-full max-w-[520px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface border border-edge">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2.5 h-2.5 rounded-full ${currentTurn === bottomSide && !gameResult ? 'bg-accent animate-pulse' : 'bg-ink-muted/40'}`} />
              <span className="text-sm font-semibold text-ink truncate">{bottomLabel}</span>
              {(bottomSide === 'w' ? material.whiteAdvantage : material.blackAdvantage) > 0 && (
                <span className="text-xs font-mono text-ink-muted">
                  +{bottomSide === 'w' ? material.whiteAdvantage : material.blackAdvantage}
                </span>
              )}
            </div>
            {activeClockPreset.baseSec > 0 && (
              <span className="font-mono text-base font-bold text-ink tabular-nums px-2 py-0.5 rounded bg-app border border-edge">
                {formatClock(bottomSide === 'w' ? whiteMs : blackMs)}
              </span>
            )}
          </div>

          {/* Essential Controls */}
          <div className="w-full max-w-[520px] flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              className="px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FlipVertical2 className="w-4 h-4" />
              <span>Flip</span>
            </button>
            <button
              type="button"
              disabled={movesSan.length === 0 || Boolean(gameResult)}
              onClick={handleUndo}
              className="px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-edge hover:bg-surface-hover disabled:opacity-40 text-xs font-medium text-ink inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
              <span>Undo</span>
            </button>
            {playMode !== 'local' && coachMode !== 'challenge' && !gameResult && (
              <button
                type="button"
                onClick={handleHint}
                className="px-3 py-2 min-h-[40px] rounded-xl bg-surface-selected border border-accent/40 text-xs font-semibold text-accent inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lightbulb className="w-4 h-4" />
                <span>Hint</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="p-2 min-h-[40px] min-w-[40px] rounded-xl bg-surface border border-edge text-ink inline-flex items-center justify-center cursor-pointer"
              aria-label="Toggle sound"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setFullscreenBoard((f) => !f)}
              className="p-2 min-h-[40px] min-w-[40px] rounded-xl bg-surface border border-edge text-ink inline-flex items-center justify-center cursor-pointer"
              aria-label="Toggle fullscreen board"
            >
              {fullscreenBoard ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            {!gameResult && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (playMode === 'local' && !drawOffered) setDrawOffered(true);
                    else void finishAndSaveGame('1/2-1/2', 'Draw agreed', movesSan);
                  }}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Handshake className="w-4 h-4" />
                  <span>{drawOffered ? 'Accept Draw' : 'Draw'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const winner: GameResult = currentTurn === 'w' ? '0-1' : '1-0';
                    void finishAndSaveGame(winner, 'Resignation', movesSan);
                  }}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-danger/10 border border-danger/30 text-xs font-semibold text-danger inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                  <span>Resign</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* RIGHT: Coach + Opening + Moves + Result */}
        <div className="lg:col-span-5 space-y-3">
          {gameResult && (
            <section className="bg-surface-selected border border-accent/40 rounded-2xl p-4 space-y-3">
              <div>
                <div className="text-lg font-bold text-ink">Game Over — {gameResult}</div>
                <div className="text-xs text-ink-secondary">{resultReason}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                {savedGameId && (
                  <button
                    type="button"
                    onClick={() => navigate(buildReviewRoute(savedGameId))}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-bold cursor-pointer"
                  >
                    <Swords className="w-4 h-4" />
                    <span>Open in Review</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleStartGame(playMode, startFen)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-edge text-xs font-semibold text-ink cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Rematch</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPgn}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-edge text-xs font-medium text-ink cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Export PGN</span>
                </button>
              </div>
            </section>
          )}

          {/* Opening info */}
          {openingInfo && (
            <div className="p-3 rounded-xl bg-surface border border-edge text-xs flex items-center justify-between gap-2">
              <div className="min-w-0 truncate">
                <span className="font-mono font-bold text-accent mr-1.5">{openingInfo.opening.eco}</span>
                <span className="font-semibold text-ink">{openingInfo.opening.name}</span>
              </div>
              <span className="text-ink-muted shrink-0 tabular-nums">{openingInfo.matchedPlies}p</span>
            </div>
          )}

          {/* Acharya Hari live coaching card (in-app games ONLY) */}
          {playMode === 'coach' && coachMode !== 'challenge' && (
            <section className="bg-surface border border-edge rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-accent" />
                  <span>Acharya Hari ({coachMode})</span>
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setLanguage((l) => (l === 'en' ? 'hi' : 'en'))}
                    className="px-2 py-1 rounded-lg bg-app border border-edge text-[11px] font-semibold text-ink cursor-pointer"
                  >
                    {language === 'en' ? 'EN' : 'हिन्दी'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceEnabled((v) => !v)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      voiceEnabled ? 'bg-surface-selected border-accent text-accent' : 'bg-app border-edge text-ink-muted'
                    }`}
                  >
                    Voice
                  </button>
                </div>
              </div>

              {coachMessage && (
                <p className="text-xs sm:text-sm text-ink leading-relaxed bg-surface-subtle p-3 rounded-xl border border-edge">
                  {coachMessage}
                </p>
              )}

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowWhy((w) => !w)}
                  className="px-2.5 py-1.5 rounded-lg bg-app border border-edge text-xs font-medium text-ink cursor-pointer inline-flex items-center gap-1"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-accent" />
                  <span>Why?</span>
                </button>
                {ASK_QUESTIONS.slice(0, 3).map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => void handleAskCoach(q.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-app border border-edge hover:border-accent/40 text-xs text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    {language === 'hi' ? q.hi : q.en}
                  </button>
                ))}
              </div>

              {(coachAnswer || showWhy) && (
                <div className="text-xs text-ink-secondary bg-app p-2.5 rounded-xl border border-edge">
                  {coachAnswer ||
                    `Hints used: ${hintsUsed} · Undos: ${undoCount}. This coaching game is saved separately from external competitive stats.`}
                </div>
              )}
            </section>
          )}

          {/* Move list */}
          <section className="bg-surface border border-edge rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-ink">Moves ({movesSan.length} plies)</span>
              <button
                type="button"
                onClick={() => {
                  aiAbortRef.current?.abort();
                  setInGame(false);
                }}
                className="text-ink-muted hover:text-ink cursor-pointer"
              >
                New Game
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto grid grid-cols-2 gap-x-3 gap-y-1 text-xs font-mono">
              {movesSan.length === 0 ? (
                <span className="text-ink-muted col-span-2">Make your first move on the board.</span>
              ) : (
                Array.from({ length: Math.ceil(movesSan.length / 2) }, (_, idx) => (
                  <React.Fragment key={idx}>
                    <div className="text-ink">
                      <span className="text-ink-muted mr-1">{idx + 1}.</span>
                      {movesSan[idx * 2]}
                    </div>
                    <div className="text-ink">{movesSan[idx * 2 + 1] || ''}</div>
                  </React.Fragment>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
