import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Chess } from 'chess.js';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Cpu,
  ExternalLink,
  FlipVertical2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trophy,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  HumanPredictionResult,
  PositionEvaluation,
} from '../types/chess';
import {
  LiveBoard,
  LiveEvent,
  LiveRound,
  PlayerIdentity,
} from '../types/playerIntelligence';
import { ChessBoard, ManualArrow, ManualHighlight } from '../components/ChessBoard/ChessBoard';
import { BoardThemeId } from '../utils/appearancePreferences';
import { EvaluationBar } from '../components/EvaluationBar/EvaluationBar';
import { WdlBar } from '../components/WdlBar/WdlBar';
import {
  LiveGameSnapshot,
  LiveProvidersService,
  LiveTvChannelGame,
  TablebaseInfo,
} from '../services/liveProvidersService';
import { LiveSpectatorService } from '../services/liveSpectatorService';
import { ChessComImporter } from '../services/chessComImporter';
import { storageService } from '../storage/indexedDb';
import { AccuracyService } from '../chess/accuracy';
import { maiaHumanService } from '../human/maiaService';
import { buildPlayerRoute, buildReportRoute, buildReviewRoute } from '../utils/routes';

type LiveTab = 'games' | 'tournaments' | 'upcoming' | 'completed' | 'followed' | 'saved' | 'import';

function formatClock(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec)) return '--:--';
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const LiveChessPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<LiveTab>(
    (searchParams.get('tab') as LiveTab) || 'tournaments'
  );

  // Feed directories
  const [tvChannels, setTvChannels] = useState<LiveTvChannelGame[]>([]);
  const [activeTournaments, setActiveTournaments] = useState<LiveEvent[]>([]);
  const [upcomingTournaments, setUpcomingTournaments] = useState<LiveEvent[]>([]);
  const [completedTournaments, setCompletedTournaments] = useState<LiveEvent[]>([]);
  const [savedBroadcasts, setSavedBroadcasts] = useState<LiveEvent[]>([]);
  const [followedPlayers, setFollowedPlayers] = useState<PlayerIdentity[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);

  // Multi-board tournament dashboard
  const [selectedEvent, setSelectedEvent] = useState<LiveEvent | null>(null);
  const [selectedRoundId, setSelectedRoundId] = useState<string>('');
  const [roundState, setRoundState] = useState<LiveRound | null>(null);
  const [roundLoading, setRoundLoading] = useState(false);

  // Search / manual import / Chess.com public notice
  const [searchInput, setSearchInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [chessComNotice, setChessComNotice] = useState<string | null>(null);
  const [manualPgnInput, setManualPgnInput] = useState('');
  const [feedUrlInput, setFeedUrlInput] = useState('');

  // Spectator workstation state
  const [activeSnapshot, setActiveSnapshot] = useState<LiveGameSnapshot | null>(null);
  const [streamStatus, setStreamStatus] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting' | 'completed' | 'simulated' | 'error'>('idle');
  const [streamNotice, setStreamNotice] = useState<string>('');
  const [followLive, setFollowLive] = useState(true);
  const [viewedPly, setViewedPly] = useState(0);
  const [pendingNewMovesCount, setPendingNewMovesCount] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>('green');

  // Variation exploration & manual annotations
  const [exploreFens, setExploreFens] = useState<string[] | null>(null);
  const [exploreSans, setExploreSans] = useState<string[]>([]);
  const [manualArrows, setManualArrows] = useState<ManualArrow[]>([]);
  const [manualHighlights, setManualHighlights] = useState<ManualHighlight[]>([]);

  // Managed Stockfish, Maia & Tablebase analysis
  const [liveAnalysisEnabled, setLiveAnalysisEnabled] = useState(true);
  const [analysisDepth, setAnalysisDepth] = useState(10);
  const [maiaEnabled, setMaiaEnabled] = useState(false);
  const [evalMapVersion, setEvalMapVersion] = useState(0);
  const evalCacheRef = useRef<Map<string, PositionEvaluation>>(new Map());
  const [isEvaluatingNow, setIsEvaluatingNow] = useState(false);
  const [analysisQueueCount, setAnalysisQueueCount] = useState(0);
  const [maiaPrediction, setMaiaPrediction] = useState<HumanPredictionResult | null>(null);
  const [tablebaseInfo, setTablebaseInfo] = useState<TablebaseInfo | null>(null);

  // Fair play & finalization
  const [fairPlayUsername, setFairPlayUsername] = useState('');
  const [finalizedStatus, setFinalizedStatus] = useState<string | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const analysisAbortRef = useRef<AbortController | null>(null);
  const viewedPlyRef = useRef(0);
  const followLiveRef = useRef(true);

  useEffect(() => {
    viewedPlyRef.current = viewedPly;
  }, [viewedPly]);

  useEffect(() => {
    followLiveRef.current = followLive;
  }, [followLive]);

  useEffect(() => {
    initLiveCenter();
    return () => {
      cleanupConnections();
    };
  }, []);

  const cleanupConnections = () => {
    streamAbortRef.current?.abort();
    analysisAbortRef.current?.abort();
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const initLiveCenter = async () => {
    const [settings, saved, players] = await Promise.all([
      storageService.getSettings(),
      storageService.getAllLiveBroadcasts(),
      storageService.getAllPlayerIdentities(),
    ]);
    setBoardTheme(settings.boardTheme || 'green');
    setFairPlayUsername(settings.fairPlayUsername || '');
    setSavedBroadcasts(saved);
    setFollowedPlayers(players.filter((p) => p.followed || p.bookmarked));

    await refreshPublicDirectories();

    const pGame = searchParams.get('gameId');
    const pRound = searchParams.get('roundId');
    if (pGame) {
      await connectLichessGame(pGame);
    } else if (pRound) {
      await loadBroadcastRound(pRound);
    }
  };

  const refreshPublicDirectories = async (force = false) => {
    setDirectoryLoading(true);
    setDirectoryError(null);
    try {
      const [bc, tv] = await Promise.all([
        LiveProvidersService.fetchBroadcastDirectory(force),
        LiveProvidersService.fetchLiveTvChannels().catch(() => [] as LiveTvChannelGame[]),
      ]);
      setActiveTournaments(bc.active);
      setUpcomingTournaments(bc.upcoming);
      setCompletedTournaments(bc.completed);
      setTvChannels(tv);

      if (!selectedEvent && bc.active.length > 0) {
        setSelectedEvent(bc.active[0]);
        const rId = bc.active[0].activeRoundId;
        if (rId) {
          setSelectedRoundId(rId);
          void loadBroadcastRound(rId, bc.active[0].id);
        }
      }
    } catch (err: any) {
      setDirectoryError(err?.message || 'Unable to load public tournament feeds right now.');
    } finally {
      setDirectoryLoading(false);
    }
  };

  const loadBroadcastRound = async (roundId: string, eventId?: string) => {
    setRoundLoading(true);
    setLookupError(null);
    try {
      const r = await LiveProvidersService.fetchBroadcastRound(roundId, eventId || '', true);
      setRoundState(r);
      setSelectedRoundId(roundId);
    } catch (err: any) {
      setLookupError(err?.message || 'Failed to load broadcast round.');
    } finally {
      setRoundLoading(false);
    }
  };

  const applySnapshotUpdate = (incoming: LiveGameSnapshot, isSimulated = false) => {
    setActiveSnapshot((prev) => {
      if (!prev || prev.gameId !== incoming.gameId) {
        evalCacheRef.current = new Map();
        setEvalMapVersion((v) => v + 1);
        setExploreFens(null);
        setExploreSans([]);
        setViewedPly(incoming.movesSan.length);
        setPendingNewMovesCount(0);
        setFinalizedStatus(null);
        setStreamNotice(isSimulated ? 'Loaded recorded stream fixture.' : `Loaded ${incoming.white} vs ${incoming.black}.`);
        return incoming;
      }

      const recon = LiveSpectatorService.reconcileMoveHistory(
        prev.movesUci,
        incoming.movesUci.length > 0 ? incoming.movesUci : incoming.movesSan,
        incoming.initialFen
      );

      if (!recon.valid) {
        setStreamNotice(`Ignored invalid incoming update: ${recon.reason}`);
        return prev;
      }

      if (recon.changeType === 'unchanged') {
        // Still allow clocks / result updates cleanly
        if (
          prev.status === incoming.status &&
          prev.currentWhiteClockSec === incoming.currentWhiteClockSec &&
          prev.currentBlackClockSec === incoming.currentBlackClockSec
        ) {
          return prev;
        }
        return {
          ...incoming,
        };
      }

      if (recon.changeType === 'correction_or_takeback') {
        // Invalidate only positions >= divergencePly
        const keepFens = new Set(incoming.fens.slice(0, recon.divergencePly + 1));
        for (const k of Array.from(evalCacheRef.current.keys())) {
          if (!keepFens.has(k)) {
            evalCacheRef.current.delete(k);
          }
        }
        setEvalMapVersion((v) => v + 1);
        setStreamNotice(recon.reason || 'Broadcast move correction detected; invalidated downstream analysis.');
        if (followLiveRef.current) {
          setViewedPly(incoming.movesSan.length);
          setPendingNewMovesCount(0);
        } else {
          setViewedPly((cur) => Math.min(cur, incoming.movesSan.length));
        }
        return incoming;
      }

      // Extension: keep 100% of existing evaluations!
      const addedPlies = Math.max(0, incoming.movesSan.length - prev.movesSan.length);
      if (followLiveRef.current) {
        setViewedPly(incoming.movesSan.length);
        setPendingNewMovesCount(0);
      } else if (addedPlies > 0) {
        setPendingNewMovesCount((c) => c + addedPlies);
      }
      if (incoming.status !== '*') {
        setStreamStatus(isSimulated ? 'simulated' : 'completed');
        setStreamNotice(`Game finished: ${incoming.status}`);
      } else {
        setStreamNotice(`Received move ${incoming.movesSan[incoming.movesSan.length - 1] || ''}`);
      }
      return incoming;
    });
  };

  const connectLichessGame = async (gameId: string, reconnectAttempt = 0) => {
    cleanupConnections();
    const ctrl = new AbortController();
    streamAbortRef.current = ctrl;
    setStreamStatus(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    setLookupError(null);

    try {
      const snap = await LiveProvidersService.fetchLichessGameSnapshot(gameId);
      if (ctrl.signal.aborted) return;
      applySnapshotUpdate(snap);

      if (snap.status !== '*') {
        setStreamStatus('completed');
        return;
      }

      const streamRes = await fetch(`https://lichess.org/api/stream/game/${encodeURIComponent(gameId)}`, {
        signal: ctrl.signal,
      });
      if (!streamRes.ok || !streamRes.body) {
        throw new Error(`Stream unavailable (HTTP ${streamRes.status})`);
      }

      setStreamStatus('connected');
      const reader = streamRes.body.getReader();
      let liveMovesSan = [...snap.movesSan];
      let liveMovesUci = [...snap.movesUci];
      let liveFens = [...snap.fens];
      let liveWClks = [...snap.clocksWhiteSec];
      let liveBClks = [...snap.clocksBlackSec];
      let curW = snap.currentWhiteClockSec;
      let curB = snap.currentBlackClockSec;

      await LiveProvidersService.readNdjsonStream(
        reader,
        (obj) => {
          if (ctrl.signal.aborted) return;
          if (typeof obj.wc === 'number') curW = obj.wc;
          if (typeof obj.bc === 'number') curB = obj.bc;

          // Update move when new `lm` arrives or `fen` differs cleanly
          if (obj.lm && typeof obj.lm === 'string' && obj.lm !== liveMovesUci[liveMovesUci.length - 1]) {
            try {
              const chess = new Chess(liveFens[liveFens.length - 1]);
              const mv = chess.move({
                from: obj.lm.slice(0, 2),
                to: obj.lm.slice(2, 4),
                promotion: obj.lm[4],
              });
              if (mv) {
                liveMovesSan = [...liveMovesSan, mv.san];
                liveMovesUci = [...liveMovesUci, `${mv.from}${mv.to}${mv.promotion || ''}`];
                liveFens = [...liveFens, chess.fen()];
                liveWClks = [...liveWClks, curW];
                liveBClks = [...liveBClks, curB];
              }
            } catch {
              // On takeback / divergence in stream, re-sync cleanly via snapshot
              void LiveProvidersService.fetchLichessGameSnapshot(gameId).then((fresh) => {
                if (!ctrl.signal.aborted) applySnapshotUpdate(fresh);
              });
              return;
            }
          }

          let nextStatus = snap.status;
          if (obj.status?.id && obj.status.id >= 30) {
            nextStatus = obj.winner === 'white' ? '1-0' : obj.winner === 'black' ? '0-1' : '1/2-1/2';
          }

          applySnapshotUpdate({
            ...snap,
            movesSan: liveMovesSan,
            movesUci: liveMovesUci,
            fens: liveFens,
            clocksWhiteSec: liveWClks,
            clocksBlackSec: liveBClks,
            currentWhiteClockSec: curW,
            currentBlackClockSec: curB,
            status: nextStatus,
            pgn: `[Event "Lichess Live Game"]\n[Site "https://lichess.org/${gameId}"]\n[White "${snap.white}"]\n[Black "${snap.black}"]\n[Result "${nextStatus}"]\n\n${liveMovesSan.map((s, idx) => (idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ${s}` : s)).join(' ')} ${nextStatus}`,
          });
        },
        ctrl.signal
      );

      // Refresh terminal result if stream ended while game finished
      if (!ctrl.signal.aborted) {
        const latest = await LiveProvidersService.fetchLichessGameSnapshot(gameId);
        applySnapshotUpdate(latest);
        if (latest.status !== '*') {
          setStreamStatus('completed');
        } else if (reconnectAttempt < 3) {
          setStreamStatus('reconnecting');
          pollTimerRef.current = setTimeout(() => void connectLichessGame(gameId, reconnectAttempt + 1), 2500);
        }
      }
    } catch (err: any) {
      if (ctrl.signal.aborted) return;
      if (reconnectAttempt < 2) {
        setStreamStatus('reconnecting');
        setStreamNotice(`Stream interrupted (${err?.message || 'network'}). Reconnecting...`);
        pollTimerRef.current = setTimeout(() => void connectLichessGame(gameId, reconnectAttempt + 1), 3000);
      } else {
        setStreamStatus('error');
        setLookupError(err?.message || 'Live stream disconnected.');
      }
    }
  };

  const handleOpenTournamentBoard = async (b: LiveBoard) => {
    cleanupConnections();
    setLookupError(null);
    if (b.pgn) {
      try {
        const snap = LiveProvidersService.parsePgnToLiveSnapshot(b.pgn, b.id, 'lichess_broadcast');
        snap.currentWhiteClockSec = b.whiteClockSec;
        snap.currentBlackClockSec = b.blackClockSec;
        snap.url = selectedEvent?.url;
        applySnapshotUpdate(snap);
        setStreamStatus(b.status === '*' ? 'connected' : 'completed');
        return;
      } catch {
        // fallback cleanly to single FEN snapshot if broadcast PGN absent
      }
    }
    const singleSnap: LiveGameSnapshot = {
      gameId: b.id,
      provider: 'lichess_broadcast',
      url: selectedEvent?.url,
      white: b.white,
      black: b.black,
      whiteElo: b.whiteElo,
      blackElo: b.blackElo,
      whiteTitle: b.whiteTitle,
      blackTitle: b.blackTitle,
      variant: 'standard',
      speed: 'classical',
      initialFen: b.fen,
      movesSan: [],
      movesUci: [],
      fens: [b.fen],
      clocksWhiteSec: [],
      clocksBlackSec: [],
      currentWhiteClockSec: b.whiteClockSec,
      currentBlackClockSec: b.blackClockSec,
      status: b.status,
      statusText: b.status === '*' ? 'Live Board' : b.status,
      pgn: `[Event "${selectedEvent?.name || 'Live Broadcast'}"]\n[White "${b.white}"]\n[Black "${b.black}"]\n[FEN "${b.fen}"]\n[Result "${b.status}"]\n\n${b.status}`,
    };
    applySnapshotUpdate(singleSnap);
    setStreamStatus(b.status === '*' ? 'connected' : 'completed');
  };

  // Trigger prioritized Stockfish evaluations (latest position first, then fill uncached history!)
  const fairPlayRestricted = useMemo(() => {
    if (!activeSnapshot) return false;
    return LiveSpectatorService.isFairPlayRestricted(
      activeSnapshot.white,
      activeSnapshot.black,
      activeSnapshot.status,
      fairPlayUsername
    );
  }, [activeSnapshot, fairPlayUsername]);

  const currentBoardFen = useMemo(() => {
    if (exploreFens && exploreFens.length > 0) {
      return exploreFens[exploreFens.length - 1];
    }
    if (!activeSnapshot) return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const clamped = Math.max(0, Math.min(viewedPly, activeSnapshot.fens.length - 1));
    return activeSnapshot.fens[clamped] || activeSnapshot.initialFen;
  }, [activeSnapshot, viewedPly, exploreFens]);

  useEffect(() => {
    if (!activeSnapshot || !liveAnalysisEnabled || fairPlayRestricted) {
      setAnalysisQueueCount(0);
      return;
    }

    analysisAbortRef.current?.abort();
    const ctrl = new AbortController();
    analysisAbortRef.current = ctrl;

    const runQueue = async () => {
      // Build ordered worklist: active/viewed FEN first, latest FEN second, then reverse remaining historical FENs
      const priorityFens: string[] = [];
      const addIfUncached = (f?: string) => {
        if (f && !evalCacheRef.current.has(f) && !priorityFens.includes(f)) {
          priorityFens.push(f);
        }
      };

      addIfUncached(currentBoardFen);
      addIfUncached(activeSnapshot.fens[activeSnapshot.fens.length - 1]);
      for (let i = activeSnapshot.fens.length - 2; i >= 0; i--) {
        addIfUncached(activeSnapshot.fens[i]);
      }

      setAnalysisQueueCount(priorityFens.length);
      if (priorityFens.length === 0) return;

      setIsEvaluatingNow(true);
      for (let idx = 0; idx < priorityFens.length; idx++) {
        if (ctrl.signal.aborted) break;
        const f = priorityFens[idx];
        try {
          const ev = await LiveSpectatorService.evaluateLivePosition(f, {
            depth: analysisDepth,
            movetimeMs: 750,
            multipv: 2,
            signal: ctrl.signal,
          });
          if (!ctrl.signal.aborted) {
            evalCacheRef.current.set(f, ev);
            setEvalMapVersion((v) => v + 1);
            setAnalysisQueueCount(Math.max(0, priorityFens.length - idx - 1));
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || ctrl.signal.aborted) break;
        }
      }
      if (!ctrl.signal.aborted) {
        setIsEvaluatingNow(false);
        setAnalysisQueueCount(0);
      }
    };

    void runQueue();
    return () => ctrl.abort();
  }, [activeSnapshot?.fens.length, currentBoardFen, liveAnalysisEnabled, analysisDepth, fairPlayRestricted]);

  // Syzygy tablebase & optional Maia prediction on current displayed board
  useEffect(() => {
    let active = true;
    void LiveProvidersService.lookupTablebase(currentBoardFen).then((tb) => {
      if (active) setTablebaseInfo(tb);
    });

    if (maiaEnabled && !fairPlayRestricted) {
      void maiaHumanService
        .predictHumanMoves({ fen: currentBoardFen, selfElo: 2000, oppoElo: 2000, topN: 3 })
        .then((res) => {
          if (active) setMaiaPrediction(res);
        })
        .catch(() => {
          if (active) setMaiaPrediction(null);
        });
    } else {
      setMaiaPrediction(null);
    }

    return () => {
      active = false;
    };
  }, [currentBoardFen, maiaEnabled, fairPlayRestricted]);

  const currentEval = useMemo(() => {
    void evalMapVersion;
    return evalCacheRef.current.get(currentBoardFen) || null;
  }, [currentBoardFen, evalMapVersion]);

  const provisionalMetrics = useMemo(() => {
    void evalMapVersion;
    if (!activeSnapshot) return null;
    return LiveSpectatorService.computeProvisionalMetrics(activeSnapshot, evalCacheRef.current);
  }, [activeSnapshot, evalMapVersion]);

  const handleUniversalSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchInput.trim();
    if (!raw) return;
    setLookupError(null);
    setChessComNotice(null);

    const parsed = LiveProvidersService.parseLiveIdentifier(raw);
    if (parsed.kind === 'lichess_game' && parsed.id) {
      await connectLichessGame(parsed.id);
      return;
    }
    if (parsed.kind === 'lichess_broadcast_round' && parsed.id) {
      await loadBroadcastRound(parsed.id);
      setActiveTab('tournaments');
      return;
    }
    if (parsed.kind === 'pgn_url' && parsed.url) {
      try {
        const list = await LiveProvidersService.fetchExternalPgnFeed(parsed.url);
        applySnapshotUpdate(list[0]);
        setStreamStatus('connected');
      } catch (err: any) {
        setLookupError(err?.message || 'External PGN feed failed.');
      }
      return;
    }
    if (parsed.kind === 'raw_pgn') {
      try {
        const snap = LiveProvidersService.parsePgnToLiveSnapshot(parsed.query);
        applySnapshotUpdate(snap);
        setStreamStatus(snap.status === '*' ? 'connected' : 'completed');
      } catch (err: any) {
        setLookupError(err?.message || 'Invalid PGN input.');
      }
      return;
    }

    // Check if Chess.com player exists (honestly stating archive-only public API policy)
    try {
      const cc = await ChessComImporter.fetchGamesDetailed(raw, 3);
      if (cc.games.length > 0) {
        const latest = cc.games[0];
        setChessComNotice(
          `Chess.com player "${raw}" found (latest completed archive: ${latest.white} vs ${latest.black}, ${latest.result}). Note: Chess.com's public Published-Data API provides completed archives rather than an unrestricted live move stream — loaded the latest completed game for inspection.`
        );
        const snap = LiveProvidersService.parsePgnToLiveSnapshot(latest.pgn, latest.id, 'manual_pgn');
        applySnapshotUpdate(snap);
        setStreamStatus('completed');
        return;
      }
    } catch {
      // fall through cleanly to tournament/player filtering
    }
  };

  // Simulated / Recorded Broadcast Stream Fixture (supports testing takeback, pause, & finalization offline!)
  const handleRunRecordedStreamFixture = () => {
    cleanupConnections();
    const fixtureId = `sim_live_${Date.now()}`;
    const stage1 = `[Event "Recorded Broadcast Stream Fixture"]
[Site "Simulated Local Fixture"]
[White "PlayerAlpha"]
[Black "PlayerBeta"]
[WhiteElo "2540"]
[BlackElo "2525"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *`;

    const s1 = LiveProvidersService.parsePgnToLiveSnapshot(stage1, fixtureId, 'manual_pgn');
    applySnapshotUpdate(s1, true);
    setStreamStatus('simulated');
    setStreamNotice('Simulated Stream Step 1/3: Loaded opening through 3... a6 (Ongoing).');

    // Schedule corrected move (takeback of 3... a6 -> 3... Nf6) after 2.2s, then final win at 4.5s
    pollTimerRef.current = setTimeout(() => {
      const stage2Takeback = `[Event "Recorded Broadcast Stream Fixture"]
[Site "Simulated Local Fixture"]
[White "PlayerAlpha"]
[Black "PlayerBeta"]
[WhiteElo "2540"]
[BlackElo "2525"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Be7 *`;
      const s2 = LiveProvidersService.parsePgnToLiveSnapshot(stage2Takeback, fixtureId, 'manual_pgn');
      applySnapshotUpdate(s2, true);

      pollTimerRef.current = setTimeout(() => {
        const stage3Final = `[Event "Recorded Broadcast Stream Fixture"]
[Site "Simulated Local Fixture"]
[White "PlayerAlpha"]
[Black "PlayerBeta"]
[WhiteElo "2540"]
[BlackElo "2525"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Be7 5. Re1 d6 6. c3 O-O 1-0`;
        const s3 = LiveProvidersService.parsePgnToLiveSnapshot(stage3Final, fixtureId, 'manual_pgn');
        applySnapshotUpdate(s3, true);
      }, 2200);
    }, 2200);
  };

  const handleSaveBroadcast = async (ev: LiveEvent) => {
    const withDate = { ...ev, savedAt: new Date().toISOString() };
    await storageService.saveLiveBroadcast(withDate);
    setSavedBroadcasts(await storageService.getAllLiveBroadcasts());
  };

  const handleFinalizeToCareer = async () => {
    if (!activeSnapshot) return;
    try {
      const { savedGame, summary } = await LiveSpectatorService.finalizeLiveGame(
        activeSnapshot,
        evalCacheRef.current,
        { depth: analysisDepth }
      );
      setFinalizedStatus(
        `Finalized "${savedGame.white} vs ${savedGame.black}" (${savedGame.result}) into library & Player Career DB${
          summary ? ' (with analytical summary)' : ' (raw completed game saved; run Review for full depth)'
        }.`
      );
    } catch (err: any) {
      setFinalizedStatus(err?.message || 'Cannot finalize ongoing game yet.');
    }
  };

  const handleExploreMove = (from: string, to: string, promo?: string) => {
    try {
      const c = new Chess(currentBoardFen);
      const mv = c.move({ from, to, promotion: promo || 'q' });
      if (!mv) return;
      setExploreFens((prev) => [...(prev || [currentBoardFen]), c.fen()]);
      setExploreSans((prev) => [...prev, mv.san]);
    } catch {
      // ignore invalid exploration move
    }
  };

  const handleJumpToLive = () => {
    if (!activeSnapshot) return;
    setExploreFens(null);
    setExploreSans([]);
    setFollowLive(true);
    setViewedPly(activeSnapshot.movesSan.length);
    setPendingNewMovesCount(0);
  };

  const queryLower = searchInput.trim().toLowerCase();
  const filterEvents = (list: LiveEvent[]) =>
    !queryLower
      ? list
      : list.filter(
          (e) =>
            e.name.toLowerCase().includes(queryLower) ||
            (e.playersSummary || '').toLowerCase().includes(queryLower) ||
            (e.location || '').toLowerCase().includes(queryLower)
        );

  const visibleScore = fairPlayRestricted ? undefined : currentEval?.score;
  const currentLastMove =
    exploreFens || !activeSnapshot || viewedPly === 0
      ? undefined
      : activeSnapshot.movesUci[viewedPly - 1]
      ? {
          from: activeSnapshot.movesUci[viewedPly - 1].slice(0, 2),
          to: activeSnapshot.movesUci[viewedPly - 1].slice(2, 4),
        }
      : undefined;

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-5 space-y-5 overflow-x-hidden">
      {/* Header & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center border border-rose-500/20">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">Live Chess Center</h1>
            <p className="text-xs text-slate-400">
              Official Lichess broadcasts, public game streams, spectator Stockfish analysis &amp; fair-play protection.
            </p>
          </div>
        </div>

        <form onSubmit={handleUniversalSearch} className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 min-w-[230px] sm:w-80">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Lichess game/broadcast URL, tournament, player, or .pgn URL"
              aria-label="Search live games and broadcasts"
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            Connect / Search
          </button>
          <button
            type="button"
            onClick={() => void refreshPublicDirectories(true)}
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
            title="Refresh public live feeds"
          >
            <RefreshCw className={`h-4 w-4 ${directoryLoading ? 'animate-spin' : ''}`} />
          </button>
        </form>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
        {([
          ['games', `Live Games (${tvChannels.length})`],
          ['tournaments', `Live Tournaments (${activeTournaments.length})`],
          ['upcoming', `Upcoming Events (${upcomingTournaments.length})`],
          ['completed', `Completed Events (${completedTournaments.length})`],
          ['followed', `Followed Players (${followedPlayers.length})`],
          ['saved', `Saved Broadcasts (${savedBroadcasts.length})`],
          ['import', 'Import Live PGN / Fixture'],
        ] as Array<[LiveTab, string]>).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setActiveTab(k)}
            className={`px-3 py-1.5 rounded-xl cursor-pointer transition-colors ${
              activeTab === k
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {directoryError && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{directoryError}</span>
        </div>
      )}
      {lookupError && (
        <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
          {lookupError}
        </div>
      )}
      {chessComNotice && (
        <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
          {chessComNotice}
        </div>
      )}

      {/* Spectator Workstation when a game/board is loaded */}
      {activeSnapshot && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          {fairPlayRestricted && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                <strong>Fair Play Protection Active:</strong> Your configured participant username (
                {fairPlayUsername}) matches an ongoing game (*). Actionable engine suggestions and arrows are locked until completion.
              </span>
            </div>
          )}

          {/* Live Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold flex items-center gap-1 border ${
                  streamStatus === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : streamStatus === 'simulated'
                    ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                    : streamStatus === 'reconnecting'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    : streamStatus === 'completed'
                    ? 'bg-slate-800 text-slate-200 border-slate-700'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                }`}
              >
                {streamStatus === 'error' ? <WifiOff className="h-3 w-3" /> : <Wifi className="h-3 w-3" />}
                <span>{streamStatus.toUpperCase()}</span>
              </span>
              <span className="font-bold text-white text-sm">
                {activeSnapshot.whiteTitle ? `${activeSnapshot.whiteTitle} ` : ''}
                {activeSnapshot.white} ({activeSnapshot.whiteElo ?? '—'}) vs{' '}
                {activeSnapshot.blackTitle ? `${activeSnapshot.blackTitle} ` : ''}
                {activeSnapshot.black} ({activeSnapshot.blackElo ?? '—'})
              </span>
              <span className="font-mono text-slate-400">Result: {activeSnapshot.status}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pendingNewMovesCount > 0 && (
                <button
                  type="button"
                  onClick={handleJumpToLive}
                  className="px-3 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] animate-pulse cursor-pointer"
                >
                  Jump to Live (+{pendingNewMovesCount} new move{pendingNewMovesCount > 1 ? 's' : ''})
                </button>
              )}
              {activeSnapshot.status !== '*' && (
                <button
                  type="button"
                  onClick={handleFinalizeToCareer}
                  className="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Finalize &amp; Save Game</span>
                </button>
              )}
            </div>
          </div>

          {streamNotice && (
            <div className="text-[11px] font-mono text-slate-400">{streamNotice}</div>
          )}
          {finalizedStatus && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex flex-wrap items-center justify-between gap-2">
              <span>{finalizedStatus}</span>
              <div className="flex gap-2">
                <Link
                  to={buildReviewRoute(`live_${activeSnapshot.gameId}`)}
                  className="underline font-bold text-emerald-200"
                >
                  Open Review Studio
                </Link>
                <Link
                  to={buildReportRoute(`live_${activeSnapshot.gameId}`)}
                  className="underline font-bold text-sky-300"
                >
                  Open Report
                </Link>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Board Column */}
            <div className="lg:col-span-5 flex flex-col items-center gap-3 min-w-0 w-full">
              {/* Opponent Clock */}
              <div className="w-full max-w-[460px] flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono">
                <span className="font-bold text-slate-200 truncate">
                  {orientation === 'white' ? activeSnapshot.black : activeSnapshot.white}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300 font-bold">
                  {formatClock(orientation === 'white' ? activeSnapshot.currentBlackClockSec : activeSnapshot.currentWhiteClockSec)}
                </span>
              </div>

              <div className="w-full max-w-[460px] flex items-stretch gap-2">
                <div className="w-6 shrink-0">
                  <EvaluationBar score={visibleScore} orientation={orientation} />
                </div>
                <div className="flex-1 aspect-square min-w-0">
                  <ChessBoard
                    fen={currentBoardFen}
                    orientation={orientation}
                    theme={boardTheme}
                    interactive={true}
                    lastMove={currentLastMove}
                    bestMove={!fairPlayRestricted && liveAnalysisEnabled ? currentEval?.bestMove : undefined}
                    showBestMoveArrow={!fairPlayRestricted && liveAnalysisEnabled}
                    manualArrows={manualArrows}
                    manualHighlights={manualHighlights}
                    onToggleManualArrow={(a) =>
                      setManualArrows((prev) =>
                        prev.some((x) => x.from === a.from && x.to === a.to && x.color === a.color)
                          ? prev.filter((x) => !(x.from === a.from && x.to === a.to && x.color === a.color))
                          : [...prev, a]
                      )
                    }
                    onToggleManualHighlight={(h) =>
                      setManualHighlights((prev) =>
                        prev.some((x) => x.square === h.square && x.color === h.color)
                          ? prev.filter((x) => !(x.square === h.square && x.color === h.color))
                          : [...prev, h]
                      )
                    }
                    onMove={handleExploreMove}
                  />
                </div>
              </div>

              {/* Bottom Player Clock */}
              <div className="w-full max-w-[460px] flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono">
                <span className="font-bold text-slate-200 truncate">
                  {orientation === 'white' ? activeSnapshot.white : activeSnapshot.black}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300 font-bold">
                  {formatClock(orientation === 'white' ? activeSnapshot.currentWhiteClockSec : activeSnapshot.currentBlackClockSec)}
                </span>
              </div>

              {/* Live Navigation Controls */}
              <div className="w-full max-w-[460px] flex flex-wrap items-center justify-between gap-2 bg-slate-950 border border-slate-800 p-2 rounded-xl text-xs">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setExploreFens(null);
                      setFollowLive(false);
                      setViewedPly(0);
                    }}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                    title="First move"
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExploreFens(null);
                      setFollowLive(false);
                      setViewedPly((p) => Math.max(0, p - 1));
                    }}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                    title="Previous move"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExploreFens(null);
                      setViewedPly((p) => Math.min(activeSnapshot.movesSan.length, p + 1));
                    }}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                    title="Next move"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleJumpToLive}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-emerald-400 cursor-pointer"
                    title="Jump to Live"
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !followLive;
                      setFollowLive(next);
                      if (next) handleJumpToLive();
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold border flex items-center gap-1 cursor-pointer ${
                      followLive
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    {followLive ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    <span>{followLive ? 'Following Live' : 'Follow Paused'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
                    title="Flip board"
                  >
                    <FlipVertical2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {exploreFens && (
                <div className="w-full max-w-[460px] flex items-center justify-between px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  <span>Exploring variation ({exploreSans.join(' ')})</span>
                  <button
                    type="button"
                    onClick={handleJumpToLive}
                    className="px-2 py-0.5 rounded bg-amber-500/20 font-bold cursor-pointer"
                  >
                    Return to Live
                  </button>
                </div>
              )}
            </div>

            {/* Right Spectator Analysis Column */}
            <div className="lg:col-span-7 space-y-4 min-w-0 w-full">
              {/* Engine Controls & WDL */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-emerald-400" />
                    <span className="font-bold text-white">Spectator Stockfish</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {fairPlayRestricted
                        ? 'Locked (Fair Play)'
                        : currentEval
                        ? `d=${currentEval.depth}`
                        : isEvaluatingNow
                        ? 'Evaluating...'
                        : 'Pending'}
                    </span>
                    {analysisQueueCount > 0 && !fairPlayRestricted && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[10px]">
                        Behind live ({analysisQueueCount} plies queued)
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={analysisDepth}
                      onChange={(e) => setAnalysisDepth(parseInt(e.target.value, 10))}
                      className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 font-mono"
                    >
                      <option value={8}>Depth 8 (Fast)</option>
                      <option value={10}>Depth 10 (Live)</option>
                      <option value={12}>Depth 12 (Strong)</option>
                      <option value={14}>Depth 14 (Deep)</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setLiveAnalysisEnabled(!liveAnalysisEnabled)}
                      className={`px-2.5 py-1 rounded font-semibold border cursor-pointer ${
                        liveAnalysisEnabled
                          ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {liveAnalysisEnabled ? 'Engine On' : 'Engine Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMaiaEnabled(!maiaEnabled)}
                      className={`px-2.5 py-1 rounded font-semibold border cursor-pointer ${
                        maiaEnabled
                          ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      Maia-3 {maiaEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>

                {!fairPlayRestricted && currentEval?.wdl && (
                  <WdlBar
                    engineWdl={currentEval.wdl}
                    humanWdl={maiaPrediction?.humanWdl}
                    depth={currentEval.depth}
                  />
                )}

                {!fairPlayRestricted && currentEval?.topLines && currentEval.topLines.length > 0 && (
                  <div className="space-y-1 font-mono text-[11px]">
                    {currentEval.topLines.map((line) => (
                      <div key={line.multipv} className="px-2 py-1 rounded bg-slate-900/90 text-slate-300 truncate">
                        <strong className="text-emerald-400 mr-2">
                          {line.score.type === 'mate' ? `M${line.score.value}` : (line.score.value / 100).toFixed(2)}
                        </strong>
                        <span>{(line.pvSan || line.pv).slice(0, 6).join(' ')}</span>
                      </div>
                    ))}
                  </div>
                )}

                {tablebaseInfo?.available && !fairPlayRestricted && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-teal-500/10 border border-teal-500/30 text-teal-200 font-mono text-[11px]">
                    Syzygy Tablebase: <strong>{tablebaseInfo.category?.toUpperCase()}</strong>
                    {tablebaseInfo.dtm !== null && tablebaseInfo.dtm !== undefined ? ` • DTM ${tablebaseInfo.dtm}` : ''}
                    {tablebaseInfo.dtz !== null && tablebaseInfo.dtz !== undefined ? ` • DTZ ${tablebaseInfo.dtz}` : ''}
                    {tablebaseInfo.bestMoveSan ? ` • Best: ${tablebaseInfo.bestMoveSan}` : ''}
                  </div>
                )}

                {maiaPrediction && !fairPlayRestricted && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-200 font-mono text-[11px]">
                    Maia-3 Human Forecast:{' '}
                    {maiaPrediction.topMoves.map((m) => `${m.san} (${m.percentage.toFixed(0)}%)`).join(' • ')}
                  </div>
                )}
              </div>

              {/* Provisional Accuracy & Opening */}
              {provisionalMetrics && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <span className="text-[10px] text-slate-400 block">Provisional W Acc.</span>
                    <strong className="font-mono text-emerald-400">
                      {AccuracyService.formatAccuracy(provisionalMetrics.whiteProvisionalAcc)}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <span className="text-[10px] text-slate-400 block">Provisional B Acc.</span>
                    <strong className="font-mono text-sky-400">
                      {AccuracyService.formatAccuracy(provisionalMetrics.blackProvisionalAcc)}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 col-span-2">
                    <span className="text-[10px] text-slate-400 block">
                      Opening / Progress ({provisionalMetrics.evaluatedPlies}/{provisionalMetrics.totalPlies} plies eval)
                    </span>
                    <strong className="text-slate-200 truncate block">
                      {provisionalMetrics.openingLabel || 'In Progress / Opening Unclassified'}
                    </strong>
                  </div>
                </div>
              )}

              {/* Live Advantage Curve */}
              {provisionalMetrics && provisionalMetrics.evalCurve.length > 1 && !fairPlayRestricted && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] font-bold text-slate-400 mb-1 flex justify-between">
                    <span>Live Advantage Graph (Click point to inspect ply)</span>
                    <span className="font-mono text-amber-300">Provisional Live Review</span>
                  </div>
                  <div className="h-28 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={provisionalMetrics.evalCurve}
                        onClick={(state: any) => {
                          const p = state?.activePayload?.[0]?.payload?.ply;
                          if (typeof p === 'number') {
                            setExploreFens(null);
                            setFollowLive(false);
                            setViewedPly(p);
                          }
                        }}
                      >
                        <XAxis dataKey="ply" hide />
                        <YAxis domain={[-8, 8]} hide />
                        <ReferenceLine y={0} stroke="#334155" />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#020617', borderColor: '#1e293b', fontSize: 11 }}
                        />
                        <Area type="monotone" dataKey="cpPawns" stroke="#10b981" fill="#10b981" fillOpacity={0.25} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Clickable Move List */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 max-h-40 overflow-y-auto flex flex-wrap gap-1 text-xs font-mono">
                {activeSnapshot.movesSan.length === 0 ? (
                  <span className="text-slate-500">Waiting for moves...</span>
                ) : (
                  activeSnapshot.movesSan.map((san, i) => {
                    const ply = i + 1;
                    const active = viewedPly === ply && !exploreFens;
                    return (
                      <button
                        key={ply}
                        type="button"
                        onClick={() => {
                          setExploreFens(null);
                          setFollowLive(ply === activeSnapshot.movesSan.length);
                          setViewedPly(ply);
                        }}
                        className={`px-1.5 py-0.5 rounded cursor-pointer ${
                          active ? 'bg-emerald-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}
                        {san}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab Content */}
      {activeTab === 'games' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400" />
            <span>Featured Live Public Games (Lichess TV)</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            {tvChannels.map((g) => (
              <button
                key={g.channel}
                type="button"
                onClick={() => void connectLichessGame(g.gameId)}
                className="p-3 rounded-xl bg-slate-950 hover:border-emerald-500/50 border border-slate-800 text-left space-y-1 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="uppercase font-mono text-[10px] font-bold text-emerald-400">{g.channel}</span>
                  <span className="font-mono text-[10px] text-rose-400">● LIVE</span>
                </div>
                <div className="font-bold text-white truncate">
                  {g.username} ({g.rating})
                </div>
                <div className="text-[10px] text-slate-400 font-mono">Stream ID: {g.gameId}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {(activeTab === 'tournaments' || activeTab === 'upcoming' || activeTab === 'completed' || activeTab === 'saved') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Tournament List */}
          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5 max-h-[540px] overflow-y-auto">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-400" />
              <span>
                {activeTab === 'tournaments'
                  ? 'Active Live Broadcasts'
                  : activeTab === 'upcoming'
                  ? 'Upcoming Scheduled Events'
                  : activeTab === 'completed'
                  ? 'Completed Events'
                  : 'Saved Broadcasts'}
              </span>
            </h2>
            {filterEvents(
              activeTab === 'tournaments'
                ? activeTournaments
                : activeTab === 'upcoming'
                ? upcomingTournaments
                : activeTab === 'completed'
                ? completedTournaments
                : savedBroadcasts
            ).map((ev) => (
              <div
                key={ev.id}
                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                  selectedEvent?.id === ev.id
                    ? 'bg-emerald-500/10 border-emerald-500/40'
                    : 'bg-slate-950 border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedEvent(ev);
                      if (ev.activeRoundId) void loadBroadcastRound(ev.activeRoundId, ev.id);
                    }}
                    className="text-left font-bold text-white hover:text-emerald-300 cursor-pointer"
                  >
                    {ev.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveBroadcast(ev)}
                    className="p-1 text-slate-400 hover:text-amber-300 cursor-pointer shrink-0"
                    title="Save broadcast"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  {ev.location || ev.format || 'Official Broadcast'} {ev.timeControl ? `• ${ev.timeControl}` : ''}
                </div>
                {ev.playersSummary && (
                  <div className="text-[10px] text-slate-500 truncate">{ev.playersSummary}</div>
                )}
              </div>
            ))}
          </div>

          {/* Multi-Board Tournament Dashboard */}
          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {selectedEvent ? selectedEvent.name : 'Select a Broadcast Event'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {roundState ? `${roundState.name} • ${roundState.boards.length} boards` : 'Select a tournament to inspect pairings, clocks, and live boards.'}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                {selectedEvent?.standingsUrl && (
                  <a
                    href={selectedEvent.standingsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-sky-300 hover:text-sky-200 flex items-center gap-1"
                  >
                    <span>Official Standings</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {selectedRoundId && (
                  <button
                    type="button"
                    onClick={() => void loadBroadcastRound(selectedRoundId, selectedEvent?.id)}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${roundLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh Round</span>
                  </button>
                )}
              </div>
            </div>

            {roundState && roundState.boards.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {roundState.boards.map((b) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 space-y-2 transition-colors"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className={b.status === '*' ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                        {b.status === '*' ? '● LIVE' : `Result: ${b.status}`}
                      </span>
                      <span className="text-slate-500">
                        {b.id === activeSnapshot?.gameId && isEvaluatingNow ? 'Active Engine' : 'Pending / Click to Watch'}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-100 truncate">
                          {b.whiteTitle ? `${b.whiteTitle} ` : ''}{b.white} ({b.whiteElo ?? '—'})
                        </span>
                        <span className="font-mono text-slate-400">{formatClock(b.whiteClockSec)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-300 truncate">
                          {b.blackTitle ? `${b.blackTitle} ` : ''}{b.black} ({b.blackElo ?? '—'})
                        </span>
                        <span className="font-mono text-slate-400">{formatClock(b.blackClockSec)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleOpenTournamentBoard(b)}
                      className="w-full py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 font-bold cursor-pointer"
                    >
                      Watch &amp; Analyse Board
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-slate-500">
                {roundLoading ? 'Loading tournament boards...' : 'No boards currently published for this round yet.'}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'followed' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-white">Followed Players Quick Lookup</h2>
          {followedPlayers.length === 0 ? (
            <p className="text-slate-400">
              Star/Follow players in the <Link to="/player" className="text-emerald-400 underline">Stats Directory</Link> to track them here.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {followedPlayers.map((p) => (
                <div
                  key={p.playerId}
                  className="p-3 rounded-xl bg-surface-subtle border border-edge flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setSearchInput(p.username)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="font-bold text-ink truncate">{p.username}</div>
                    <div className="text-[11px] font-mono text-ink-muted uppercase">{p.platform}</div>
                  </button>
                  <Link
                    to={buildPlayerRoute({ playerId: p.playerId })}
                    className="px-2.5 py-1 rounded-lg bg-surface border border-edge text-accent font-semibold hover:bg-surface-hover shrink-0"
                  >
                    Profile
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'import' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Manual Live PGN Feed / Simulated Stream Fixture</h2>
              <p className="text-slate-400">
                Load an updated public PGN feed URL, paste ongoing PGN moves, or test takeback/finalization with our simulated stream fixture.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunRecordedStreamFixture}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Run Simulated Broadcast Stream Fixture</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="font-semibold text-slate-300 block">Public PGN Feed URL</label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={feedUrlInput}
                  onChange={(e) => setFeedUrlInput(e.target.value)}
                  placeholder="https://example.org/round1.pgn"
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!feedUrlInput.trim()) return;
                    setLookupError(null);
                    try {
                      const list = await LiveProvidersService.fetchExternalPgnFeed(feedUrlInput.trim());
                      applySnapshotUpdate(list[0]);
                      setStreamStatus('connected');
                    } catch (err: any) {
                      setLookupError(err?.message || 'Could not load external PGN feed.');
                    }
                  }}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                >
                  Load Feed
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="font-semibold text-slate-300 block">Paste Updated Live PGN</label>
              <textarea
                rows={4}
                value={manualPgnInput}
                onChange={(e) => setManualPgnInput(e.target.value)}
                placeholder='[Event "Live"] [White "A"] [Black "B"] [Result "*"] 1. e4 e5 *'
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  if (!manualPgnInput.trim()) return;
                  try {
                    const snap = LiveProvidersService.parsePgnToLiveSnapshot(manualPgnInput, 'manual_live', 'manual_pgn');
                    applySnapshotUpdate(snap);
                    setStreamStatus(snap.status === '*' ? 'connected' : 'completed');
                  } catch (err: any) {
                    setLookupError(err?.message || 'Invalid PGN');
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Update Live Board from PGN</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
