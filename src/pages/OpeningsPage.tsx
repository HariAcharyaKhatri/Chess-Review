import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Chess, Square } from 'chess.js';
import {
  OpeningInfo,
  analyzeOpening,
  getOpeningCatalogEntries,
  getOpeningDatabaseMetadata,
  getOpeningDatabaseState,
  getOpeningGuidance,
  loadOpeningDatabase,
  normalizeOpeningFenKey,
  retryOpeningDatabaseLoad,
  searchOpenings,
  subscribeOpeningDatabase,
} from '../chess/openings';
import { ChessBoard, AnnotationColor, ManualArrow, ManualHighlight } from '../components/ChessBoard/ChessBoard';
import { BoardThemeId } from '../utils/appearancePreferences';
import { WdlBar } from '../components/WdlBar/WdlBar';
import { storageService } from '../storage/indexedDb';
import { engineClient } from '../engine/engineClient';
import { maiaHumanService } from '../human/maiaService';
import {
  OpeningStatisticsService,
  ExplorerSourceType,
  ExplorerPositionStats,
} from '../services/openingStatisticsService';
import {
  RepertoireService,
  Repertoire,
  RepertoireLineTag,
  OpeningTrainingChallenge,
  OpeningMasteryRecord,
} from '../services/repertoireService';
import {
  OPENING_LESSONS,
  OPENING_TRAPS,
  OpeningCategoryGroup,
} from '../services/openingAcademyContent';
import {
  OpeningPerformanceService,
  PlayingStylePreference,
} from '../services/openingPerformanceService';
import {
  OpponentPreparationService,
  OpponentPreparationReport,
} from '../services/opponentPreparationService';
import { buildReviewRoute } from '../utils/routes';
import { soundService } from '../services/soundService';
import {
  GameMetadata,
  GameAnalysisResult,
  PositionEvaluation,
  HumanPredictionResult,
  TimeClass,
} from '../types/chess';
import {
  BookOpen,
  Search,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  RotateCcw,
  Plus,
  Cpu,
  Brain,
  Copy,
  Check,
  ShieldAlert,
  Users,
  BarChart3,
  Trash2,
  Download,
  Upload,
  Lightbulb,
} from 'lucide-react';

type AcademyTab = 'explorer' | 'learn' | 'repertoire' | 'trainer' | 'analytics' | 'traps' | 'prep';

export const OpeningsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [openingDbState, setOpeningDbState] = useState(() => getOpeningDatabaseState());
  const [catalogLimit, setCatalogLimit] = useState<number>(40);

  useEffect(() => {
    const unsubscribe = subscribeOpeningDatabase(() => setOpeningDbState(getOpeningDatabaseState()));
    void loadOpeningDatabase();
    return unsubscribe;
  }, []);

  const dbMeta = useMemo(
    () => getOpeningDatabaseMetadata(),
    // Recompute when loader transitions to ready/error
    [openingDbState.status]
  );

  // Shared Library & Settings
  const [games, setGames] = useState<GameMetadata[]>([]);
  const [results, setResults] = useState<GameAnalysisResult[]>([]);
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>('green');
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');

  // Persistent Main Board State (Tree / Path based)
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [customStartFen, setCustomStartFen] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AcademyTab>('explorer');

  // Annotations on Persistent Board
  const [annotationMode, setAnnotationMode] = useState(false);
  const [annotationColor, setAnnotationColor] = useState<AnnotationColor>('green');
  const [manualAnnotations, setManualAnnotations] = useState<
    Record<string, { arrows: ManualArrow[]; highlights: ManualHighlight[] }>
  >({});

  // Explorer & Catalog State
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | 'A' | 'B' | 'C' | 'D' | 'E'>('ALL');
  const [statsSource, setStatsSource] = useState<ExplorerSourceType>('masters');
  const [positionStats, setPositionStats] = useState<ExplorerPositionStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [myGamesTimeFilter, setMyGamesTimeFilter] = useState<TimeClass | 'all'>('all');
  const [lichessToken, setLichessToken] = useState<string>('');
  const [showImportModal, setShowImportModal] = useState<'fen' | 'pgn' | null>(null);
  const [importText, setImportText] = useState('');
  const [copiedFen, setCopiedFen] = useState(false);

  // Live Stockfish + Maia in Explorer
  const [explorerEngineOn, setExplorerEngineOn] = useState(false);
  const [explorerEngineEval, setExplorerEngineEval] = useState<PositionEvaluation | null>(null);
  const [explorerEngineLoading, setExplorerEngineLoading] = useState(false);
  const [explorerMaiaOn, setExplorerMaiaOn] = useState(false);
  const [explorerMaiaResult, setExplorerMaiaResult] = useState<HumanPredictionResult | null>(null);
  const [maiaElo, setMaiaElo] = useState(1500);
  const engineAbortRef = useRef<AbortController | null>(null);

  // Repertoire State
  const [repertoires, setRepertoires] = useState<Repertoire[]>(() => RepertoireService.loadRepertoires());
  const [activeRepId, setActiveRepId] = useState<string>('');
  const [newRepName, setNewRepName] = useState('');
  const [newRepSide, setNewRepSide] = useState<'w' | 'b'>('w');
  const [lineTag, setLineTag] = useState<RepertoireLineTag>('main');
  const [lineComment, setLineComment] = useState('');
  const [repPgnBox, setRepPgnBox] = useState('');
  const [repStatusMsg, setRepStatusMsg] = useState<string | null>(null);

  // Trainer State
  const [trainerMode, setTrainerMode] = useState<'all' | 'mainline' | 'due' | 'weak' | 'random'>('all');
  const [trainerQueue, setTrainerQueue] = useState<OpeningTrainingChallenge[]>([]);
  const [trainerIndex, setTrainerIndex] = useState(0);
  const [trainerFen, setTrainerFen] = useState<string>('');
  const [trainerFeedback, setTrainerFeedback] = useState<{ isCorrect: boolean; text: string } | null>(null);
  const [trainerHintStep, setTrainerHintStep] = useState(0);
  const [trainerWrongSquares, setTrainerWrongSquares] = useState<{ from: string; to: string } | null>(null);
  const [trainerCorrectSquares, setTrainerCorrectSquares] = useState<{ from: string; to: string } | null>(null);
  const [trainerAnimating, setTrainerAnimating] = useState(false);
  const [trainerSessionCompleted, setTrainerSessionCompleted] = useState(false);
  const [trainerSessionStats, setTrainerSessionStats] = useState({
    completed: 0,
    correctMoves: 0,
    wrongAttempts: 0,
  });
  const [masteryMap, setMasteryMap] = useState<Record<string, OpeningMasteryRecord>>(() =>
    RepertoireService.loadMastery()
  );
  const snapRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const oppReplyRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Lessons & Traps State
  const [lessonGroup, setLessonGroup] = useState<OpeningCategoryGroup | 'ALL'>('ALL');
  const [lessonLevel, setLessonLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [activeLessonId, setActiveLessonId] = useState<string>(OPENING_LESSONS[0].id);
  const [activeTrapId, setActiveTrapId] = useState<string>(OPENING_TRAPS[0].id);

  // My Openings Analytics & Recommendations
  const [analyticsPlayer, setAnalyticsPlayer] = useState<string>('');
  const [analyticsTimeClass, setAnalyticsTimeClass] = useState<TimeClass | 'all'>('all');
  const [analyticsSide, setAnalyticsSide] = useState<'all' | 'w' | 'b'>('all');
  const [stylePref, setStylePref] = useState<PlayingStylePreference>('flexible');

  // Opponent Preparation State
  const [oppUsername, setOppUsername] = useState('');
  const [oppPlatform, setOppPlatform] = useState<'chesscom' | 'lichess'>('chesscom');
  const [oppLimit, setOppLimit] = useState(25);
  const [oppSideFilter, setOppSideFilter] = useState<'all' | 'w' | 'b'>('all');
  const [oppLoading, setOppLoading] = useState(false);
  const [oppError, setOppError] = useState<string | null>(null);
  const [oppGames, setOppGames] = useState<GameMetadata[]>([]);
  const [oppReport, setOppReport] = useState<OpponentPreparationReport | null>(null);

  useEffect(() => {
    storageService.getSettings().then((s) => {
      setBoardTheme(s.boardTheme || 'green');
    });
    Promise.all([storageService.getAllGames(), storageService.getAllAnalysisResults()]).then(
      ([loadedGames, loadedResults]) => {
        setGames(loadedGames);
        setResults(loadedResults);
        if (loadedGames.length > 0) {
          const counts: Record<string, number> = {};
          loadedGames.forEach((g) => {
            if (g.white) counts[g.white] = (counts[g.white] || 0) + 1;
            if (g.black) counts[g.black] = (counts[g.black] || 0) + 1;
          });
          const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
          if (top) setAnalyticsPlayer(top);
        }
      }
    );

    const paramTab = searchParams.get('tab');
    const validTabs: AcademyTab[] = ['explorer', 'learn', 'repertoire', 'trainer', 'analytics', 'traps', 'prep'];
    if (paramTab && validTabs.includes(paramTab as AcademyTab)) {
      setActiveTab(paramTab as AcademyTab);
    }

    const paramEco = searchParams.get('eco');
    if (paramEco && openingDbState.status === 'ready') {
      const match = getOpeningCatalogEntries().find(
        (o) => o.eco.toLowerCase() === paramEco.toLowerCase()
      );
      if (match) {
        const ms = match.moves.split(' ').filter(Boolean);
        setMoveHistory(ms);
        setCurrentPly(ms.length);
      }
    }

    return () => {
      if (snapRef.current) clearTimeout(snapRef.current);
      if (oppReplyRef.current) clearTimeout(oppReplyRef.current);
      if (engineAbortRef.current) engineAbortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    if (!activeRepId && repertoires.length > 0) {
      setActiveRepId(repertoires[0].id);
    }
  }, [repertoires, activeRepId]);

  const activeRep = useMemo(
    () => repertoires.find((r) => r.id === activeRepId) || null,
    [repertoires, activeRepId]
  );

  // Derived Explorer FEN & Last Move
  const { currentFen, lastMove, currentSanPath } = useMemo(() => {
    const startFen = customStartFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const sub = moveHistory.slice(0, currentPly);
    try {
      const c = new Chess(startFen);
      let lm: { from: string; to: string } | undefined;
      for (const m of sub) {
        const res = c.move(m);
        if (!res) break;
        lm = { from: res.from, to: res.to };
      }
      return { currentFen: c.fen(), lastMove: lm, currentSanPath: sub };
    } catch {
      return { currentFen: startFen, lastMove: undefined, currentSanPath: [] as string[] };
    }
  }, [moveHistory, currentPly, customStartFen]);

  // Display FEN switches automatically when actively inside Trainer tab with a queued challenge
  const displayedBoardFen = activeTab === 'trainer' && trainerFen ? trainerFen : currentFen;
  const activeAnnKey = `${activeTab}:${normalizeOpeningFenKey(displayedBoardFen)}`;
  const activeAnnotations = manualAnnotations[activeAnnKey] || { arrows: [], highlights: [] };

  // Transposition-aware opening identification
  const openingIdentification = useMemo(
    () => analyzeOpening(currentSanPath, customStartFen ? currentFen : currentSanPath.length > 0 ? currentFen : undefined),
    [currentSanPath, currentFen, customStartFen]
  );

  const openingGuidance = useMemo(
    () =>
      getOpeningGuidance(
        openingIdentification?.opening.eco,
        openingIdentification?.opening.name
      ),
    [openingIdentification]
  );

  // Repertoire preferred move in current position
  const activeRepNode = useMemo(() => {
    if (!activeRep) return null;
    return activeRep.positions[normalizeOpeningFenKey(currentFen)] || null;
  }, [activeRep, currentFen]);

  // Fetch Explorer stats whenever currentFen / statsSource changes in Explorer tab
  useEffect(() => {
    if (activeTab !== 'explorer') return;
    const ac = new AbortController();
    if (statsSource === 'my_games') {
      setPositionStats(
        OpeningStatisticsService.computeMyGamesStats(games, currentFen, {
          timeClass: myGamesTimeFilter,
        })
      );
      setStatsLoading(false);
      return;
    }

    setStatsLoading(true);
    OpeningStatisticsService.fetchRemoteStats({
      source: statsSource,
      fen: currentFen,
      lichessToken: statsSource === 'lichess' ? lichessToken : undefined,
      signal: ac.signal,
    })
      .then((res) => setPositionStats(res))
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setPositionStats(null);
        }
      })
      .finally(() => setStatsLoading(false));

    return () => ac.abort();
  }, [activeTab, currentFen, statsSource, games, myGamesTimeFilter, lichessToken]);

  // Optional live Stockfish in Explorer
  useEffect(() => {
    if (activeTab !== 'explorer' || !explorerEngineOn) {
      setExplorerEngineEval(null);
      return;
    }
    if (engineAbortRef.current) engineAbortRef.current.abort();
    const ac = new AbortController();
    engineAbortRef.current = ac;
    setExplorerEngineLoading(true);
    engineClient
      .evaluatePosition(currentFen, { depth: 12, multipv: 2, signal: ac.signal })
      .then((ev) => setExplorerEngineEval(ev))
      .catch(() => {})
      .finally(() => setExplorerEngineLoading(false));
    return () => ac.abort();
  }, [activeTab, explorerEngineOn, currentFen]);

  // Optional Maia-3 Human Move Prediction in Explorer
  useEffect(() => {
    if (activeTab !== 'explorer' || !explorerMaiaOn) {
      setExplorerMaiaResult(null);
      return;
    }
    let cancelled = false;
    maiaHumanService
      .predictHumanMoves({ fen: currentFen, selfElo: maiaElo, oppoElo: maiaElo, topN: 4 })
      .then((res) => {
        if (!cancelled) setExplorerMaiaResult(res);
      })
      .catch(() => {
        if (!cancelled) setExplorerMaiaResult(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, explorerMaiaOn, currentFen, maiaElo]);

  // Explorer Catalog Filter — searches entire loaded catalogue (past row 80) with Show more pagination
  const catalogResult = useMemo(() => {
    if (openingDbState.status !== 'ready') {
      return { items: [] as Array<OpeningInfo & { rowId: number }>, totalMatches: 0 };
    }
    return searchOpenings(searchQuery, {
      ecoPrefix: selectedCategory === 'ALL' ? undefined : selectedCategory,
      limit: catalogLimit,
      offset: 0,
    });
  }, [openingDbState.status, searchQuery, selectedCategory, catalogLimit]);

  useEffect(() => {
    setCatalogLimit(40);
  }, [searchQuery, selectedCategory]);

  // Personal Opening Performance & Recommendations
  const personalOpeningStats = useMemo(
    () =>
      OpeningPerformanceService.computePersonalOpeningStats(games, results, {
        playerName: analyticsPlayer || undefined,
        timeClass: analyticsTimeClass,
        side: analyticsSide,
      }),
    [games, results, analyticsPlayer, analyticsTimeClass, analyticsSide]
  );

  const recommendations = useMemo(
    () =>
      OpeningPerformanceService.generateRecommendations({
        personalStats: personalOpeningStats,
        repertoires,
        style: stylePref,
      }),
    [personalOpeningStats, repertoires, stylePref]
  );

  // Actions on Explorer Board
  const playSanMove = (san: string) => {
    try {
      const c = new Chess(currentFen);
      const mv = c.move(san);
      if (!mv) return;
      const prefix = moveHistory.slice(0, currentPly);
      const nextHistory = [...prefix, mv.san];
      setMoveHistory(nextHistory);
      setCurrentPly(nextHistory.length);
    } catch {
      // ignore invalid
    }
  };

  const loadSanLineToBoard = (sans: string[], flipTo?: 'white' | 'black') => {
    setCustomStartFen(null);
    setMoveHistory(sans);
    setCurrentPly(sans.length);
    if (flipTo) setOrientation(flipTo);
  };

  const handleExplorerBoardMove = (from: Square, to: Square, promotion?: string) => {
    if (activeTab === 'trainer') {
      handleTrainerMove(from, to, promotion);
      return;
    }
    try {
      const c = new Chess(currentFen);
      const mv = c.move({ from, to, promotion: promotion as any });
      if (!mv) return;
      const prefix = moveHistory.slice(0, currentPly);
      const next = [...prefix, mv.san];
      setMoveHistory(next);
      setCurrentPly(next.length);
    } catch {
      // ignore
    }
  };

  // Trainer Handlers
  const startTrainingSession = (rep: Repertoire, mode = trainerMode) => {
    if (snapRef.current) clearTimeout(snapRef.current);
    if (oppReplyRef.current) clearTimeout(oppReplyRef.current);
    setTrainerAnimating(false);
    setTrainerWrongSquares(null);
    setTrainerCorrectSquares(null);
    setTrainerFeedback(null);
    setTrainerHintStep(0);

    const queue = RepertoireService.buildTrainingQueue(rep, mode);
    setTrainerQueue(queue);
    setTrainerIndex(0);
    setTrainerSessionCompleted(false);
    setTrainerSessionStats({ completed: 0, correctMoves: 0, wrongAttempts: 0 });
    setTrainerFeedback(null);
    setTrainerHintStep(0);
    setTrainerWrongSquares(null);
    setTrainerCorrectSquares(null);
    setOrientation(rep.side === 'w' ? 'white' : 'black');
    if (queue[0]) {
      setTrainerFen(queue[0].fen);
    } else {
      setTrainerFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    }
    setActiveTab('trainer');
  };

  const currentChallenge = trainerQueue[trainerIndex] || null;

  const handleTrainerMove = (from: Square, to: Square, promotion?: string) => {
    if (!currentChallenge || !activeRep || trainerAnimating || trainerFeedback?.isCorrect || trainerSessionCompleted) {
      return;
    }
    try {
      const preFen = trainerFen || currentChallenge.fen;
      const test = new Chess(preFen);
      const mv = test.move({ from, to, promotion: promotion as any });
      if (!mv) return;

      const uci = `${from}${to}${mv.promotion || ''}`.toLowerCase();
      const matched = currentChallenge.expectedMoves.find((c) => c.uci.toLowerCase() === uci);

      if (matched) {
        soundService.playSuccess();
        const afterUserFen = test.fen();
        setTrainerFen(afterUserFen);
        setTrainerCorrectSquares({ from, to });
        setTrainerWrongSquares(null);

        const updatedRec = RepertoireService.recordOpeningAttempt(activeRep.id, currentChallenge.fenKey, {
          solved: true,
          usedHint: trainerHintStep > 0,
        });
        setMasteryMap((prev) => ({ ...prev, [updatedRec.key]: updatedRec }));

        const isLastChallenge = trainerIndex >= trainerQueue.length - 1;

        // Check if repertoire stores an opponent reply next
        const oppReply = RepertoireService.getOpponentResponse(activeRep, afterUserFen);
        if (oppReply) {
          setTrainerFeedback({
            isCorrect: true,
            text: `Correct (${mv.san})! Playing expected opponent response ${oppReply.san}...`,
          });
          oppReplyRef.current = setTimeout(() => {
            try {
              const followChess = new Chess(afterUserFen);
              const rm = followChess.move({
                from: oppReply.uci.slice(0, 2) as Square,
                to: oppReply.uci.slice(2, 4) as Square,
                promotion: oppReply.uci.slice(4, 5) || undefined,
              });
              if (rm) {
                setTrainerFen(followChess.fen());
              }
            } catch {
              // ignore
            }
            setTrainerSessionStats((prev) => ({
              ...prev,
              completed: Math.min(trainerQueue.length, prev.completed + 1),
              correctMoves: prev.correctMoves + 1,
            }));
            if (isLastChallenge) {
              setTrainerSessionCompleted(true);
            }
            oppReplyRef.current = null;
          }, 420);
        } else {
          setTrainerSessionStats((prev) => ({
            ...prev,
            completed: Math.min(trainerQueue.length, prev.completed + 1),
            correctMoves: prev.correctMoves + 1,
          }));
          if (isLastChallenge) {
            setTrainerSessionCompleted(true);
          }
          setTrainerFeedback({
            isCorrect: true,
            text: isLastChallenge
              ? `Correct (${mv.san})! Training complete — all ${trainerQueue.length} repertoire position(s) finished.`
              : `Correct (${mv.san})!${matched.comment ? ` Note: ${matched.comment}` : ''}`,
          });
        }
      } else {
        setTrainerSessionStats((prev) => ({ ...prev, wrongAttempts: prev.wrongAttempts + 1 }));
        soundService.playMistake();
        setTrainerAnimating(true);
        setTrainerFen(test.fen());
        setTrainerWrongSquares({ from, to });
        setTrainerCorrectSquares(null);

        const updatedRec = RepertoireService.recordOpeningAttempt(activeRep.id, currentChallenge.fenKey, {
          solved: false,
        });
        setMasteryMap((prev) => ({ ...prev, [updatedRec.key]: updatedRec }));

        const expectedSan = currentChallenge.expectedMoves[0]?.san || 'your repertoire move';
        setTrainerFeedback({
          isCorrect: false,
          text: `${mv.san} may be playable, but your selected repertoire recommends ${expectedSan}. Restoring position — try again!`,
        });

        const reduced =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        snapRef.current = setTimeout(() => {
          setTrainerFen(preFen);
          setTrainerWrongSquares(null);
          setTrainerAnimating(false);
          snapRef.current = null;
        }, reduced ? 120 : 550);
      }
    } catch {
      // ignore
    }
  };

  // Manual annotations toggles
  const handleToggleManualArrow = (arrow: ManualArrow) => {
    setManualAnnotations((prev) => {
      const cur = prev[activeAnnKey] || { arrows: [], highlights: [] };
      const exists = cur.arrows.some((a) => a.from === arrow.from && a.to === arrow.to && a.color === arrow.color);
      return {
        ...prev,
        [activeAnnKey]: {
          ...cur,
          arrows: exists
            ? cur.arrows.filter((a) => !(a.from === arrow.from && a.to === arrow.to && a.color === arrow.color))
            : [...cur.arrows, arrow],
        },
      };
    });
  };

  const handleToggleManualHighlight = (hl: ManualHighlight) => {
    setManualAnnotations((prev) => {
      const cur = prev[activeAnnKey] || { arrows: [], highlights: [] };
      const exists = cur.highlights.some((h) => h.square === hl.square && h.color === hl.color);
      return {
        ...prev,
        [activeAnnKey]: {
          ...cur,
          highlights: exists
            ? cur.highlights.filter((h) => !(h.square === hl.square && h.color === hl.color))
            : [...cur.highlights, hl],
        },
      };
    });
  };

  const masteredOpeningCount = Object.values(masteryMap).filter((m) => m.masteryLevel === 'mastered').length;
  const dueOpeningCount = useMemo(() => {
    if (!activeRep) return 0;
    const nowMs = Date.now();
    return Object.values(activeRep.positions).filter((n) => {
      if (n.sideToMove !== activeRep.side) return false;
      const rec = masteryMap[`${activeRep.id}::${n.fenKey}`];
      return !rec?.nextReviewAt || Date.parse(rec.nextReviewAt) <= nowMs;
    }).length;
  }, [activeRep, masteryMap]);

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 space-y-4 overflow-x-hidden">
      {/* Top Header & Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/20">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">Opening Academy</h1>
            <p className="text-xs text-slate-400">
              {dbMeta.totalEntries.toLocaleString()} ECO openings ({dbMeta.uniqueEcoCodes} codes) • Transposition-aware Explorer, Repertoire, Trainer &amp; Prep
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
          {([
            ['explorer', 'Explorer'],
            ['learn', 'Learn'],
            ['repertoire', 'Repertoire'],
            ['trainer', 'Trainer'],
            ['analytics', 'My Openings'],
            ['traps', 'Traps'],
            ['prep', 'Opponent Prep'],
          ] as Array<[AcademyTab, string]>).map(([k, label]) => (
            <button
              key={k}
              type="button"
              data-testid={`academy-tab-${k}`}
              onClick={() => setActiveTab(k)}
              className={`px-3 py-1.5 rounded-xl transition-colors cursor-pointer ${
                activeTab === k
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main 12-Col Layout with Persistent Main Chessboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Persistent Interactive Chessboard + Controls */}
        <div className="lg:col-span-5 flex flex-col items-center gap-3">
          <div className="w-full max-w-[460px] aspect-square">
            <ChessBoard
              fen={displayedBoardFen}
              orientation={orientation}
              theme={boardTheme}
              lastMove={activeTab === 'trainer' ? undefined : lastMove}
              interactive={
                activeTab === 'trainer'
                  ? !trainerAnimating && !trainerSessionCompleted && !trainerFeedback?.isCorrect
                  : true
              }
              wrongMove={activeTab === 'trainer' ? trainerWrongSquares : null}
              correctMove={activeTab === 'trainer' ? trainerCorrectSquares : null}
              bestMove={
                activeTab === 'explorer' && explorerEngineEval?.bestMove
                  ? explorerEngineEval.bestMove
                  : undefined
              }
              showBestMoveArrow={activeTab === 'explorer' && explorerEngineOn}
              humanMove={
                activeTab === 'explorer' && explorerMaiaResult?.topMoves[0]?.uci
                  ? explorerMaiaResult.topMoves[0].uci
                  : undefined
              }
              showHumanMoveArrow={activeTab === 'explorer' && explorerMaiaOn}
              manualArrows={activeAnnotations.arrows}
              manualHighlights={activeAnnotations.highlights}
              annotationMode={annotationMode}
              annotationColor={annotationColor}
              onToggleManualArrow={handleToggleManualArrow}
              onToggleManualHighlight={handleToggleManualHighlight}
              onMove={handleExplorerBoardMove}
            />
          </div>

          {/* Stepper & Quick Board Tools */}
          <div className="w-full max-w-[460px] bg-slate-900 border border-slate-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPly === 0 || activeTab === 'trainer'}
                onClick={() => setCurrentPly(0)}
                className="p-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30 cursor-pointer"
                title="Starting Position"
              >
                <ChevronsLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={currentPly === 0 || activeTab === 'trainer'}
                onClick={() => setCurrentPly((p) => Math.max(0, p - 1))}
                className="p-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30 cursor-pointer"
                title="Previous Move"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={currentPly >= moveHistory.length || activeTab === 'trainer'}
                onClick={() => setCurrentPly((p) => Math.min(moveHistory.length, p + 1))}
                className="p-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30 cursor-pointer"
                title="Next Move"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={currentPly >= moveHistory.length || activeTab === 'trainer'}
                onClick={() => setCurrentPly(moveHistory.length)}
                className="p-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30 cursor-pointer"
                title="End of Line"
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                className="px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer flex items-center gap-1"
                title="Flip Board"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Flip</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(displayedBoardFen);
                  setCopiedFen(true);
                  setTimeout(() => setCopiedFen(false), 1500);
                }}
                className="px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer flex items-center gap-1"
                title="Copy FEN"
              >
                {copiedFen ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>FEN</span>
              </button>
              <button
                type="button"
                onClick={() => setAnnotationMode((v) => !v)}
                className={`px-2 py-1 rounded-lg border cursor-pointer ${
                  annotationMode
                    ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
                title="Touch arrow/highlight mode"
              >
                Draw
              </button>
              {annotationMode && (
                <select
                  value={annotationColor}
                  onChange={(e) => setAnnotationColor(e.target.value as AnnotationColor)}
                  aria-label="Annotation color"
                  className="px-1.5 py-1 rounded bg-slate-950 border border-slate-700 text-slate-200 text-[11px]"
                >
                  <option value="green">Green</option>
                  <option value="red">Red</option>
                  <option value="blue">Blue</option>
                  <option value="yellow">Yellow</option>
                </select>
              )}
            </div>
          </div>

          {/* Interactive Move Path Breadcrumb */}
          {activeTab !== 'trainer' && (
            <div className="w-full max-w-[460px] bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-bold uppercase">Current Line ({currentSanPath.length} plies)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportModal('fen')}
                    className="hover:text-emerald-400 cursor-pointer"
                  >
                    Import FEN
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImportModal('pgn')}
                    className="hover:text-emerald-400 cursor-pointer"
                  >
                    Import PGN
                  </button>
                  {moveHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoveHistory([]);
                        setCurrentPly(0);
                        setCustomStartFen(null);
                      }}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {showImportModal && (
                <div className="p-2 rounded-lg bg-slate-950 border border-slate-700 space-y-2 text-xs">
                  <textarea
                    rows={2}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder={showImportModal === 'fen' ? 'Paste FEN...' : 'Paste PGN moves (e.g. 1. e4 e5 2. Nf3)...'}
                    className="w-full p-2 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[11px]"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowImportModal(null);
                        setImportText('');
                      }}
                      className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (showImportModal === 'fen') {
                          try {
                            const c = new Chess(importText.trim());
                            setCustomStartFen(c.fen());
                            setMoveHistory([]);
                            setCurrentPly(0);
                          } catch {
                            // invalid
                          }
                        } else {
                          try {
                            const c = new Chess();
                            c.loadPgn(importText);
                            const hist = c.history();
                            setCustomStartFen(null);
                            setMoveHistory(hist);
                            setCurrentPly(hist.length);
                          } catch {
                            // invalid
                          }
                        }
                        setShowImportModal(null);
                        setImportText('');
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Load
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {moveHistory.length === 0 ? (
                  <span className="text-[11px] text-slate-500">
                    Starting position — play a move on the board, click a continuation, or select an opening.
                  </span>
                ) : (
                  moveHistory.map((m, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCurrentPly(idx + 1)}
                      className={`px-2 py-0.5 rounded text-xs font-mono cursor-pointer ${
                        idx === currentPly - 1
                          ? 'bg-emerald-500 text-slate-950 font-bold'
                          : idx < currentPly
                          ? 'bg-slate-800 text-emerald-300'
                          : 'bg-slate-950 text-slate-500 border border-slate-800'
                      }`}
                    >
                      {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}.` : ''}{m}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: 7-Tab Opening Academy Workspace */}
        <div className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl space-y-4">
          {/* TAB 1: OPENING EXPLORER */}
          {activeTab === 'explorer' && (
            <div className="space-y-4" data-testid="explorer-panel">
              {/* Transposition-Aware Identified Opening */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      ECO {openingIdentification?.opening.eco || positionStats?.opening?.eco || '—'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {openingIdentification?.isInTheory ? 'Recognized Opening Theory' : 'Position / Custom Order'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {activeRep && currentSanPath.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = RepertoireService.addLineFromSanMoves(activeRep.id, currentSanPath, {
                            tag: 'main',
                          });
                          if (updated) {
                            setRepertoires(RepertoireService.loadRepertoires());
                            setRepStatusMsg(`Saved ${currentSanPath.length}-ply line to "${activeRep.name}"`);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold cursor-pointer flex items-center gap-1"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Save to {activeRep.name}</span>
                      </button>
                    )}
                  </div>
                </div>
                <h2 className="text-sm sm:text-base font-extrabold text-white">
                  {openingIdentification?.opening.name || positionStats?.opening?.name || 'Starting / Custom Position'}
                </h2>
                <p className="text-[11px] text-slate-400">{openingGuidance.plans[0]}</p>
                {repStatusMsg && (
                  <p className="text-[11px] text-emerald-400 font-semibold">{repStatusMsg}</p>
                )}
              </div>

              {/* Engine / Maia / Repertoire Comparison Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                      <Cpu className="h-3 w-3 text-emerald-400" /> Stockfish 19
                    </span>
                    <button
                      type="button"
                      onClick={() => setExplorerEngineOn((v) => !v)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                        explorerEngineOn ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {explorerEngineOn ? 'ON' : 'Enable'}
                    </button>
                  </div>
                  {explorerEngineOn ? (
                    explorerEngineLoading ? (
                      <span className="text-[11px] text-slate-400">Calculating...</span>
                    ) : explorerEngineEval ? (
                      <div className="space-y-1">
                        <div className="font-mono font-bold text-emerald-300">
                          Best: {explorerEngineEval.bestMoveSan || explorerEngineEval.bestMove}
                        </div>
                        {explorerEngineEval.wdl && <WdlBar engineWdl={explorerEngineEval.wdl} depth={explorerEngineEval.depth} />}
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-500">Ready</span>
                    )
                  ) : (
                    <span className="text-[11px] text-slate-500">Click Enable to analyse</span>
                  )}
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                      <Brain className="h-3 w-3 text-violet-400" /> Maia-3 Human
                    </span>
                    <div className="flex items-center gap-1">
                      <select
                        value={maiaElo}
                        onChange={(e) => setMaiaElo(Number(e.target.value))}
                        className="px-1 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-300"
                      >
                        <option value={800}>800</option>
                        <option value={1200}>1200</option>
                        <option value={1500}>1500</option>
                        <option value={1900}>1900</option>
                        <option value={2500}>2500</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setExplorerMaiaOn((v) => !v)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          explorerMaiaOn ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {explorerMaiaOn ? 'ON' : 'Enable'}
                      </button>
                    </div>
                  </div>
                  {explorerMaiaOn && explorerMaiaResult ? (
                    <div className="font-mono font-bold text-violet-300">
                      Likely: {explorerMaiaResult.topMoves[0]?.san} ({explorerMaiaResult.topMoves[0]?.percentage}%)
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-500">Click Enable for Maia-3</span>
                  )}
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">My Repertoire Move</span>
                  {activeRepNode && activeRepNode.candidates.length > 0 ? (
                    <div className="space-y-1">
                      {activeRepNode.candidates.slice(0, 2).map((c) => (
                        <button
                          key={c.uci}
                          type="button"
                          onClick={() => playSanMove(c.san)}
                          className="mr-1.5 px-2 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 font-mono font-bold text-xs cursor-pointer"
                        >
                          {c.san} ({c.tag})
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      {activeRep ? 'Not yet saved here' : 'No repertoire selected'}
                    </span>
                  )}
                </div>
              </div>

              {/* Historical Opening Statistics Source Selector & Continuations */}
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400 font-semibold">Stats Source:</span>
                    {([
                      ['masters', 'Masters DB'],
                      ['lichess', 'Lichess Online'],
                      ['my_games', 'My Games'],
                    ] as Array<[ExplorerSourceType, string]>).map(([src, lbl]) => (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setStatsSource(src)}
                        className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                          statsSource === src ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {statsSource === 'my_games' && (
                    <select
                      value={myGamesTimeFilter}
                      onChange={(e) => setMyGamesTimeFilter(e.target.value as TimeClass | 'all')}
                      className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-300 text-[11px]"
                    >
                      <option value="all">All Time Controls</option>
                      <option value="bullet">Bullet</option>
                      <option value="blitz">Blitz</option>
                      <option value="rapid">Rapid</option>
                      <option value="classical">Classical</option>
                    </select>
                  )}

                  {statsSource === 'lichess' && (
                    <input
                      type="password"
                      placeholder="Optional Lichess token"
                      value={lichessToken}
                      onChange={(e) => setLichessToken(e.target.value)}
                      className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 text-[11px] w-40"
                    />
                  )}
                </div>

                {statsLoading ? (
                  <p className="text-xs text-slate-400">Fetching historical statistics...</p>
                ) : positionStats && !positionStats.available ? (
                  <p className="text-xs text-amber-300">{positionStats.unavailableReason}</p>
                ) : positionStats && positionStats.moves.length > 0 ? (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 pb-1 border-b border-slate-800">
                      <span>Sample: {positionStats.totalGames.toLocaleString()} game(s)</span>
                      <span>
                        W {positionStats.whitePct}% / D {positionStats.drawPct}% / B {positionStats.blackPct}%
                      </span>
                    </div>
                    {positionStats.moves.slice(0, 10).map((m) => (
                      <button
                        key={m.uci}
                        type="button"
                        onClick={() => playSanMove(m.san)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900/70 hover:bg-slate-800 border border-slate-800/80 flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-emerald-300 w-12">{m.san}</span>
                          <span className="text-slate-400 text-[11px]">
                            {m.totalGames.toLocaleString()} ({m.popularityPct}%)
                          </span>
                          {m.averageRating && (
                            <span className="text-slate-500 text-[10px]">Avg {m.averageRating}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 w-36 shrink-0">
                          <div className="flex-1 h-2 rounded-full overflow-hidden flex bg-slate-800">
                            <div style={{ width: `${m.whitePct}%` }} className="bg-slate-100" />
                            <div style={{ width: `${m.drawPct}%` }} className="bg-slate-500" />
                            <div style={{ width: `${m.blackPct}%` }} className="bg-slate-950" />
                          </div>
                          <span className="font-mono text-[10px] text-slate-400 w-16 text-right">
                            {m.whitePct}/{m.drawPct}/{m.blackPct}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No recorded games in this database for the current position.</p>
                )}

                {/* Theory database continuations */}
                {openingIdentification && openingIdentification.candidateContinuations.length > 0 && (
                  <div className="pt-2 border-t border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5">
                      Theory Book Continuations
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {openingIdentification.candidateContinuations.map((c) => (
                        <button
                          key={c.move}
                          type="button"
                          onClick={() => playSanMove(c.move)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-emerald-300 cursor-pointer"
                          title={`${c.eco}: ${c.openingName}`}
                        >
                          {c.move}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Search & Browse Expanded ECO Catalog */}
              <div className="space-y-2">
                {openingDbState.status === 'error' && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-2 text-xs text-rose-300">
                    <span>Opening database unavailable: {openingDbState.error || 'Failed to load.'}</span>
                    <button
                      type="button"
                      onClick={() => void retryOpeningDatabaseLoad()}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      aria-label="Search openings by name, ECO code, or moves"
                      placeholder={
                        dbMeta.isLoaded
                          ? `Search ${dbMeta.totalEntries.toLocaleString()} openings (name, ECO, moves)...`
                          : 'Loading opening catalogue...'
                      }
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100"
                    />
                  </div>
                  <div className="flex gap-1 text-[11px] font-bold">
                    {(['ALL', 'A', 'B', 'C', 'D', 'E'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-2 py-1 rounded-lg cursor-pointer ${
                          selectedCategory === cat ? 'bg-emerald-600 text-white' : 'bg-slate-950 text-slate-400 border border-slate-800'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {openingDbState.status === 'loading' || openingDbState.status === 'idle' ? (
                    <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800/80 text-center text-xs text-slate-400">
                      Loading prebuilt opening graph…
                    </div>
                  ) : catalogResult.items.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800/80 text-center text-xs text-slate-400">
                      No matching openings found.
                    </div>
                  ) : (
                    <>
                      <div className="text-[11px] text-slate-400 px-1 flex items-center justify-between gap-2">
                        <span>
                          Showing {catalogResult.items.length.toLocaleString()} of{' '}
                          {catalogResult.totalMatches.toLocaleString()} matching lines
                        </span>
                        <a
                          href={dbMeta.noticesUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-400 hover:underline"
                        >
                          Sources &amp; notices
                        </a>
                      </div>
                      {catalogResult.items.map((op) => (
                        <button
                          key={`${op.rowId}_${op.eco}_${op.moves}`}
                          type="button"
                          onClick={() => loadSanLineToBoard(op.moves.split(' ').filter(Boolean))}
                          className="w-full text-left p-2 rounded-xl bg-slate-950/70 hover:bg-slate-800/70 border border-slate-800/80 flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-mono font-bold text-emerald-400 mr-2">{op.eco}</span>
                            <span className="font-semibold text-slate-200">{op.name}</span>
                            <span className="text-slate-500 font-mono text-[10px] block truncate">{op.moves}</span>
                          </div>
                          <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                        </button>
                      ))}
                      {catalogResult.items.length < catalogResult.totalMatches && (
                        <button
                          type="button"
                          onClick={() => setCatalogLimit((prev) => prev + 60)}
                          className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-emerald-400 cursor-pointer"
                        >
                          Show more ({(catalogResult.totalMatches - catalogResult.items.length).toLocaleString()} remaining)
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: OPENING ACADEMY LESSONS */}
          {activeTab === 'learn' && (
            <div className="space-y-4" data-testid="learn-panel">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {(['ALL', 'Open Games', 'Semi-Open Games', 'Closed Games', 'Indian Defenses', 'Flank Openings & Systems'] as const).map(
                    (grp) => (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setLessonGroup(grp)}
                        className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                          lessonGroup === grp ? 'bg-emerald-600 text-white' : 'bg-slate-950 text-slate-400 border border-slate-800'
                        }`}
                      >
                        {grp}
                      </button>
                    )
                  )}
                </div>
                <select
                  value={lessonLevel}
                  onChange={(e) => setLessonLevel(e.target.value as any)}
                  className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
                >
                  <option value="beginner">Beginner Level</option>
                  <option value="intermediate">Intermediate Level</option>
                  <option value="advanced">Advanced Level</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                {OPENING_LESSONS.filter((l) => lessonGroup === 'ALL' || l.category === lessonGroup).map((lesson) => (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => {
                      setActiveLessonId(lesson.id);
                      loadSanLineToBoard(lesson.moves);
                    }}
                    className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer ${
                      activeLessonId === lesson.id
                        ? 'bg-emerald-950/50 border-emerald-500/50 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <div className="font-bold">{lesson.name} ({lesson.eco})</div>
                    <div className="text-[10px] text-slate-400">{lesson.category}</div>
                  </button>
                ))}
              </div>

              {(() => {
                const lesson = OPENING_LESSONS.find((l) => l.id === activeLessonId) || OPENING_LESSONS[0];
                return (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-white">
                        {lesson.name} <span className="text-emerald-400 font-mono">({lesson.eco})</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => loadSanLineToBoard(lesson.moves)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
                      >
                        Load Mainline
                      </button>
                    </div>
                    <p className="text-slate-300">
                      <strong className="text-emerald-300 capitalize">{lessonLevel} Focus:</strong> {lesson.levelNotes[lessonLevel]}
                    </p>
                    <p className="text-slate-400">
                      <strong>Pawn Structure:</strong> {lesson.pawnStructure} • <strong>Key Squares:</strong> {lesson.keySquares.join(', ')}
                    </p>
                    <div>
                      <strong className="text-slate-200 block mb-1">Main Ideas:</strong>
                      {lesson.mainIdeas.map((idea, i) => (
                        <div key={i} className="text-slate-400">• {idea}</div>
                      ))}
                    </div>
                    <div>
                      <strong className="text-rose-300 block mb-1">Common Mistakes:</strong>
                      {lesson.commonMistakes.map((m, i) => (
                        <div key={i} className="text-slate-400">• {m}</div>
                      ))}
                    </div>
                    <div className="pt-1 flex flex-wrap gap-1.5">
                      {lesson.sampleVariations.map((v) => (
                        <button
                          key={v.label}
                          type="button"
                          onClick={() => loadSanLineToBoard(v.moves)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-emerald-300 font-semibold text-[11px] cursor-pointer"
                        >
                          Replay: {v.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* TAB 3: PERSONAL REPERTOIRE BUILDER */}
          {activeTab === 'repertoire' && (
            <div className="space-y-4 text-xs" data-testid="repertoire-panel">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="font-bold text-slate-200 block">Create New Repertoire</span>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Repertoire name (e.g. White 1.e4)"
                    value={newRepName}
                    onChange={(e) => setNewRepName(e.target.value)}
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                  />
                  <select
                    value={newRepSide}
                    onChange={(e) => setNewRepSide(e.target.value as 'w' | 'b')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                  >
                    <option value="w">White Repertoire</option>
                    <option value="b">Black Repertoire</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const rep = RepertoireService.createRepertoire({ name: newRepName, side: newRepSide });
                      setRepertoires(RepertoireService.loadRepertoires());
                      setActiveRepId(rep.id);
                      setNewRepName('');
                      setOrientation(rep.side === 'w' ? 'white' : 'black');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    Create
                  </button>
                </div>
              </div>

              {repertoires.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      value={activeRepId}
                      onChange={(e) => setActiveRepId(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 font-bold"
                    >
                      {repertoires.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.side === 'w' ? 'White' : 'Black'} • {Object.keys(r.positions).length} nodes)
                        </option>
                      ))}
                    </select>

                    {activeRep && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => startTrainingSession(activeRep)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                        >
                          Train Repertoire
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const copy = RepertoireService.duplicateRepertoire(activeRep.id);
                            if (copy) {
                              setRepertoires(RepertoireService.loadRepertoires());
                              setActiveRepId(copy.id);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
                        >
                          Duplicate
                        </button>
                        <button
                          type="button"
                          onClick={() => setRepPgnBox(RepertoireService.exportRepertoireAsPgn(activeRep))}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" /> Export PGN
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            RepertoireService.deleteRepertoire(activeRep.id);
                            const next = RepertoireService.loadRepertoires();
                            setRepertoires(next);
                            setActiveRepId(next[0]?.id || '');
                          }}
                          className="p-1.5 rounded-lg bg-rose-950/60 text-rose-400 border border-rose-500/30 cursor-pointer"
                          title="Delete Repertoire"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Save Current Board Path + Tag + Comment into Active Repertoire */}
                  {activeRep && (
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <span className="font-semibold text-slate-300 block">
                        Add Current Board Line ({currentSanPath.length} moves) to {activeRep.name}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <select
                          value={lineTag}
                          onChange={(e) => setLineTag(e.target.value as RepertoireLineTag)}
                          className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200"
                        >
                          <option value="main">Main Repertoire</option>
                          <option value="alternative">Alternative</option>
                          <option value="experimental">Experimental</option>
                          <option value="needs_study">Needs Study</option>
                          <option value="avoid">Avoid</option>
                        </select>
                        <input
                          type="text"
                          placeholder="Optional position comment..."
                          value={lineComment}
                          onChange={(e) => setLineComment(e.target.value)}
                          className="flex-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200"
                        />
                        <button
                          type="button"
                          disabled={currentSanPath.length === 0}
                          onClick={() => {
                            const updated = RepertoireService.addLineFromSanMoves(activeRep.id, currentSanPath, {
                              tag: lineTag,
                              comment: lineComment || undefined,
                            });
                            if (updated) {
                              setRepertoires(RepertoireService.loadRepertoires());
                              setLineComment('');
                              setRepStatusMsg(`Saved line (${currentSanPath.join(' ')}) to ${activeRep.name}`);
                            }
                          }}
                          className="px-3 py-1 rounded bg-emerald-600 disabled:opacity-40 text-white font-bold cursor-pointer"
                        >
                          Save Current Line
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Import / Export PGN Box */}
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <span className="font-semibold text-slate-300 block">Import / Export Repertoire PGN</span>
                    <textarea
                      rows={3}
                      value={repPgnBox}
                      onChange={(e) => setRepPgnBox(e.target.value)}
                      placeholder="Paste PGN line or click Export PGN above..."
                      className="w-full p-2 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-200"
                    />
                    {activeRep && (
                      <button
                        type="button"
                        disabled={!repPgnBox.trim()}
                        onClick={() => {
                          const res = RepertoireService.importPgnIntoRepertoire(activeRep.id, repPgnBox);
                          setRepertoires(RepertoireService.loadRepertoires());
                          setRepStatusMsg(`Imported ${res.importedMoves} move(s) into ${activeRep.name}`);
                        }}
                        className="px-3 py-1 rounded bg-sky-600 disabled:opacity-40 text-white font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" /> Import PGN into {activeRep.name}
                      </button>
                    )}
                  </div>

                  {/* Active Position Branches in Repertoire */}
                  {activeRep && activeRepNode && (
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                      <span className="font-bold text-slate-200 block">Saved Moves at Current Position</span>
                      {activeRepNode.candidates.map((c) => (
                        <div key={c.uci} className="flex items-center justify-between py-1 border-b border-slate-800/60">
                          <button
                            type="button"
                            onClick={() => playSanMove(c.san)}
                            className="font-mono font-bold text-emerald-300 cursor-pointer"
                          >
                            {c.san} <span className="text-[10px] text-slate-400 font-sans">({c.tag})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              RepertoireService.removeBranchMove(activeRep.id, activeRepNode.fenKey, c.uci);
                              setRepertoires(RepertoireService.loadRepertoires());
                            }}
                            className="text-rose-400 hover:text-rose-300 text-[11px] cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: INTERACTIVE OPENING TRAINER */}
          {activeTab === 'trainer' && (
            <div className="space-y-4 text-xs" data-testid="opening-trainer-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeRepId}
                    onChange={(e) => setActiveRepId(e.target.value)}
                    className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200"
                  >
                    {repertoires.length === 0 ? (
                      <option value="">No Repertoires Yet</option>
                    ) : (
                      repertoires.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.side === 'w' ? 'White' : 'Black'})
                        </option>
                      ))
                    )}
                  </select>

                  <select
                    value={trainerMode}
                    onChange={(e) => setTrainerMode(e.target.value as any)}
                    className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200"
                  >
                    <option value="all">Practice All Variations</option>
                    <option value="mainline">Practice Mainline</option>
                    <option value="due">Due for Review ({dueOpeningCount})</option>
                    <option value="weak">Weak Lines Only</option>
                    <option value="random">Random Variation</option>
                  </select>
                </div>

                {activeRep && (
                  <button
                    type="button"
                    onClick={() => startTrainingSession(activeRep, trainerMode)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    Start / Restart Session
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 text-center font-mono">
                <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[10px] text-slate-400 block">Due Today</span>
                  <strong className="text-amber-300">{dueOpeningCount}</strong>
                </div>
                <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[10px] text-slate-400 block">Mastered</span>
                  <strong className="text-emerald-400">{masteredOpeningCount}</strong>
                </div>
                <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[10px] text-slate-400 block">Progress</span>
                  <strong className="text-white">
                    {trainerQueue.length > 0 ? `${trainerIndex + 1} / ${trainerQueue.length}` : '0 / 0'}
                  </strong>
                </div>
              </div>

              {trainerSessionCompleted && currentChallenge ? (
                <div
                  data-testid="trainer-complete-banner"
                  className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-500/40 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-emerald-300">Training Complete!</h3>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-mono text-[11px] font-bold">
                      {trainerQueue.length} / {trainerQueue.length} Solved
                    </span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    You completed all {trainerQueue.length} position(s) in this{' '}
                    <strong>{activeRep?.name}</strong> training session ({trainerSessionStats.correctMoves}{' '}
                    correct move(s), {trainerSessionStats.wrongAttempts} incorrect attempt(s)).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {activeRep && (
                      <button
                        type="button"
                        onClick={() => startTrainingSession(activeRep, trainerMode)}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                      >
                        Restart Session
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('repertoire')}
                      className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold cursor-pointer"
                    >
                      Return to Repertoire
                    </button>
                  </div>
                </div>
              ) : currentChallenge ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div>
                    <span className="text-[11px] font-mono text-slate-400">
                      After: {currentChallenge.sanPath.join(' ') || 'Starting position'}
                    </span>
                    <h3 className="text-sm font-bold text-white mt-0.5">
                      {trainerFeedback?.isCorrect
                        ? 'Line Solved — Advance to the next position!'
                        : `Play your ${currentChallenge.sideToMove === 'w' ? 'White' : 'Black'} repertoire move on the board!`}
                    </h3>
                  </div>

                  {trainerFeedback && (
                    <div
                      data-testid="trainer-feedback"
                      className={`p-3 rounded-xl border font-medium ${
                        trainerFeedback.isCorrect
                          ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                          : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                      }`}
                    >
                      {trainerFeedback.text}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = currentChallenge.expectedMoves[0];
                        if (!target) return;
                        if (trainerHintStep === 0) {
                          setTrainerHintStep(1);
                          setTrainerFeedback({
                            isCorrect: false,
                            text: `Hint 1: Move the piece from ${target.uci.slice(0, 2).toUpperCase()}.`,
                          });
                        } else {
                          setTrainerHintStep(2);
                          setTrainerFeedback({
                            isCorrect: false,
                            text: `Hint 2: Repertoire move is ${target.san} (${target.uci.slice(0, 2)} -> ${target.uci.slice(2, 4)}).`,
                          });
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-amber-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Lightbulb className="h-3.5 w-3.5" /> Hint
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!activeRep) return;
                        const target = currentChallenge.expectedMoves[0];
                        if (!target) return;
                        RepertoireService.recordOpeningAttempt(activeRep.id, currentChallenge.fenKey, {
                          solved: true,
                          revealed: true,
                        });
                        setMasteryMap(RepertoireService.loadMastery());
                        setTrainerFeedback({
                          isCorrect: true,
                          text: `Revealed repertoire move: ${target.san} (not counted as independent solve).`,
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer"
                    >
                      Reveal Answer
                    </button>

                    <button
                      type="button"
                      disabled={trainerIndex >= trainerQueue.length - 1}
                      onClick={() => {
                        const next = trainerIndex + 1;
                        setTrainerIndex(next);
                        setTrainerFeedback(null);
                        setTrainerHintStep(0);
                        setTrainerWrongSquares(null);
                        setTrainerCorrectSquares(null);
                        if (trainerQueue[next]) setTrainerFen(trainerQueue[next].fen);
                      }}
                      className="ml-auto px-4 py-1.5 rounded-lg bg-emerald-600 disabled:opacity-40 text-white font-bold cursor-pointer"
                    >
                      Next Decision →
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-xl bg-slate-950 border border-slate-800 text-center text-slate-400">
                  {activeRep
                    ? 'Click "Start / Restart Session" above to drill positions saved in this repertoire.'
                    : 'Create or select a repertoire in the Repertoire tab first.'}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: MY OPENINGS ANALYTICS & RECOMMENDATIONS */}
          {activeTab === 'analytics' && (
            <div className="space-y-4 text-xs" data-testid="my-openings-panel">
              <div className="flex flex-wrap gap-2 items-center justify-between">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Player username..."
                    value={analyticsPlayer}
                    onChange={(e) => setAnalyticsPlayer(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 w-44"
                  />
                  <select
                    value={analyticsTimeClass}
                    onChange={(e) => setAnalyticsTimeClass(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300"
                  >
                    <option value="all">All Time Controls</option>
                    <option value="bullet">Bullet</option>
                    <option value="blitz">Blitz</option>
                    <option value="rapid">Rapid</option>
                    <option value="classical">Classical</option>
                  </select>
                  <select
                    value={analyticsSide}
                    onChange={(e) => setAnalyticsSide(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300"
                  >
                    <option value="all">Both Colors</option>
                    <option value="w">Playing White</option>
                    <option value="b">Playing Black</option>
                  </select>
                </div>

                <select
                  value={stylePref}
                  onChange={(e) => setStylePref(e.target.value as PlayingStylePreference)}
                  aria-label="Study style preference"
                  className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-emerald-300"
                >
                  <option value="flexible">Style: Flexible</option>
                  <option value="tactical">Style: Tactical</option>
                  <option value="aggressive">Style: Aggressive</option>
                  <option value="positional">Style: Positional</option>
                  <option value="solid">Style: Solid</option>
                </select>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {personalOpeningStats.length === 0 ? (
                  <p className="text-slate-400">No analysed/imported games match the current filter.</p>
                ) : (
                  personalOpeningStats.map((entry) => (
                    <div key={entry.key} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-emerald-400 mr-1.5">{entry.eco}</span>
                          <strong className="text-white">{entry.name}</strong>
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                            {entry.side === 'w' ? 'White' : 'Black'}
                          </span>
                          {!entry.sampleSufficient && (
                            <span className="ml-1.5 text-[10px] text-amber-400">(Small sample)</span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-300">
                          {entry.gamesPlayed}g ({entry.wins}W/{entry.draws}D/{entry.losses}L) • Score:{' '}
                          {entry.scorePct !== null ? `${entry.scorePct}%` : 'N/A'} • Op. Acc:{' '}
                          <strong className="text-emerald-400">
                            {entry.openingAccuracy !== null ? `${entry.openingAccuracy}%` : 'N/A'}
                          </strong>
                        </div>
                      </div>
                      {entry.firstMistakeExamples.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {entry.firstMistakeExamples.slice(0, 2).map((ex, i) => (
                            <Link
                              key={i}
                              to={buildReviewRoute(ex.gameId, { ply: Math.max(0, ex.ply - 1), source: 'skill' })}
                              className="px-2 py-0.5 rounded bg-rose-950/60 border border-rose-500/30 text-rose-300 text-[10px] hover:bg-rose-900/60"
                            >
                              {ex.moveNumber}. {ex.san} (-{ex.cpl} cp) → Open Source Position
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Recommendations & Repertoire Gaps */}
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <strong className="text-slate-200 flex items-center gap-1.5">
                  <BarChart3 className="h-3.5 w-3.5 text-emerald-400" /> Opening Recommendations &amp; Repertoire Gaps
                </strong>
                {recommendations.map((rec) => (
                  <div key={rec.id} className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                    <div className="space-y-0.5 max-w-md">
                      <div className="font-bold text-slate-200">
                        {rec.name} ({rec.eco})
                      </div>
                      <div className="text-[11px] text-slate-400">{rec.reason}</div>
                      <div className="text-[10px] text-slate-500">{rec.limitations}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetRep =
                          repertoires.find((r) => r.side === rec.side) ||
                          RepertoireService.createRepertoire({
                            name: `${rec.side === 'w' ? 'White' : 'Black'} Repertoire`,
                            side: rec.side,
                          });
                        RepertoireService.addLineFromSanMoves(targetRep.id, rec.moves, { tag: 'main' });
                        setRepertoires(RepertoireService.loadRepertoires());
                        setActiveRepId(targetRep.id);
                        loadSanLineToBoard(rec.moves, rec.side === 'w' ? 'white' : 'black');
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Add to Repertoire
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: OPENING TRAPS & COUNTER-TRAPS */}
          {activeTab === 'traps' && (
            <div className="space-y-4 text-xs" data-testid="traps-panel">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {OPENING_TRAPS.map((trap) => (
                  <button
                    key={trap.id}
                    type="button"
                    onClick={() => {
                      setActiveTrapId(trap.id);
                      loadSanLineToBoard(trap.trapMoves);
                    }}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      activeTrapId === trap.id
                        ? 'bg-rose-950/40 border-rose-500/50 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <div className="font-bold flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                      <span>{trap.name}</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {trap.opening} ({trap.eco})
                    </div>
                  </button>
                ))}
              </div>

              {(() => {
                const trap = OPENING_TRAPS.find((t) => t.id === activeTrapId) || OPENING_TRAPS[0];
                return (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                    <h3 className="text-sm font-extrabold text-white">{trap.name}</h3>
                    <p className="text-slate-300">{trap.whyTrapWorks}</p>
                    <p className="text-amber-300/90 text-[11px]">
                      <strong>Soundness Assessment:</strong> {trap.soundnessNote}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => loadSanLineToBoard(trap.trapMoves)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-300 font-bold cursor-pointer"
                      >
                        Replay Trap Line ({trap.trapMoves.length} plies)
                      </button>
                      <button
                        type="button"
                        onClick={() => loadSanLineToBoard(trap.safeDefenseMoves)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                      >
                        Play Safe Refutation
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* TAB 7: OPPONENT PREPARATION MODULE */}
          {activeTab === 'prep' && (
            <div className="space-y-4 text-xs" data-testid="opponent-prep-panel">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="font-bold text-slate-200 flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-sky-400" /> Prepare Against Any Player
                </span>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Opponent username (e.g. hariacharyakhatri)"
                    value={oppUsername}
                    onChange={(e) => setOppUsername(e.target.value)}
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                  />
                  <select
                    value={oppPlatform}
                    onChange={(e) => setOppPlatform(e.target.value as 'chesscom' | 'lichess')}
                    className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                  >
                    <option value="chesscom">Chess.com</option>
                    <option value="lichess">Lichess</option>
                  </select>
                  <select
                    value={oppLimit}
                    onChange={(e) => setOppLimit(Number(e.target.value))}
                    className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                  >
                    <option value={15}>15 Games</option>
                    <option value={25}>25 Games</option>
                    <option value={50}>50 Games</option>
                  </select>
                  <select
                    value={oppSideFilter}
                    onChange={(e) => setOppSideFilter(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                  >
                    <option value="all">Both Colors</option>
                    <option value="w">Opponent White</option>
                    <option value="b">Opponent Black</option>
                  </select>
                  <button
                    type="button"
                    disabled={oppLoading || !oppUsername.trim()}
                    onClick={async () => {
                      setOppLoading(true);
                      setOppError(null);
                      try {
                        const { games: fetched } = await OpponentPreparationService.fetchOpponentGames({
                          username: oppUsername,
                          platform: oppPlatform,
                          limit: oppLimit,
                        });
                        setOppGames(fetched);
                        const resMap = new Map(results.map((r) => [r.gameId, r]));
                        setOppReport(
                          OpponentPreparationService.buildPreparationReport(fetched, oppUsername, {
                            platform: oppPlatform,
                            side: oppSideFilter,
                            resultsMap: resMap,
                          })
                        );
                      } catch (err: any) {
                        setOppError(err?.message || 'Failed to fetch opponent games');
                      } finally {
                        setOppLoading(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold cursor-pointer"
                  >
                    {oppLoading ? 'Fetching...' : 'Analyze Opponent'}
                  </button>
                </div>
                {oppGames.length === 0 && oppUsername.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      const resMap = new Map(results.map((r) => [r.gameId, r]));
                      setOppReport(
                        OpponentPreparationService.buildPreparationReport(games, oppUsername, {
                          platform: 'local',
                          side: oppSideFilter,
                          resultsMap: resMap,
                        })
                      );
                    }}
                    className="text-[11px] text-emerald-400 hover:underline cursor-pointer"
                  >
                    Or analyze from locally saved library games matching "{oppUsername}"
                  </button>
                )}
                {oppError && <p className="text-rose-400">{oppError}</p>}
              </div>

              {oppReport && (
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <strong className="text-white">
                      Preparation Report: {oppReport.username} ({oppReport.gamesAnalysed} games)
                    </strong>
                    <span className="text-[10px] text-slate-400">{oppReport.limitations}</span>
                  </div>

                  {oppReport.firstMoveDistribution.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {oppReport.firstMoveDistribution.slice(0, 6).map((fm) => (
                        <span key={fm.move} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-sky-300">
                          {fm.move}: {fm.count} ({fm.pct}%)
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {oppReport.openings.map((op) => (
                      <div key={`${op.eco}_${op.side}`} className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <span className="font-mono font-bold text-emerald-400 mr-1.5">{op.eco}</span>
                          <strong className="text-slate-200">{op.name}</strong>
                          <span className="ml-2 text-[10px] text-slate-400">
                            Opponent as {op.side === 'w' ? 'White' : 'Black'} • {op.gamesCount}g ({op.frequencyPct}%)
                            {op.scorePct !== null ? ` • Score ${op.scorePct}%` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => loadSanLineToBoard(op.sampleLineSan)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px] font-semibold cursor-pointer"
                        >
                          Study Line
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
