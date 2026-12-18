import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { GameMetadata, GameAnalysisResult } from '../types/chess';
import { storageService } from '../storage/indexedDb';
import { ChessComImporter } from '../services/chessComImporter';
import { LichessImporter } from '../services/lichessImporter';
import { PgnParser } from '../chess/pgnParser';
import { buildAnalysisRoute, buildReviewRoute } from '../utils/routes';
import { sortGamesChronologically } from '../utils/gameSorting';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  Swords,
  Trash2,
  ArrowRight,
  Database,
  Cpu,
  Zap,
  Sparkles,
  FileText,
  Play,
} from 'lucide-react';

const SAMPLE_PGN = `[Event "Tata Steel Masters"]
[Site "Wijk aan Zee NED"]
[Date "2024.01.20"]
[White "Gukesh, Dommaraju"]
[Black "Sindarov, Javokhir"]
[Result "1/2-1/2"]
[WhiteElo "2725"]
[BlackElo "2701"]
[ECO "C50"]
[Opening "Italian Game: Giuoco Pianissimo"]
[TimeControl "5400+30"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O d6 6. c3 a6 7. Bb3 Ba7 8. Nbd2 O-O 9. h3 h6 10. Re1 Re8 11. Nf1 Be6 12. Bxe6 Rxe6 13. Ng3 d5 14. Qc2 Qd7 15. b4 Rd8 16. Bb2 dxe4 17. dxe4 Qd3 18. Qb3 Qb5 19. a4 Qb6 20. Qc2 a5 21. b5 Nb8 22. c4 Nbd7 23. Rad1 Ree8 24. Ba3 Qe6 25. Nf5 Bc5 26. Bxc5 Nxc5 27. Rxd8 Rxd8 28. Qc3 Nfd7 29. Qxa5 b6 30. Qa7 Qxc4 31. Qxc7 Re8 32. Nd6 Qe6 33. Nxe8 Qxe8 34. Rd1 1/2-1/2`;

function getUniquePgnPreview(games: GameMetadata[]) {
  const byId = new Map<string, GameMetadata>();
  for (const game of games) {
    if (!byId.has(game.id)) byId.set(game.id, game);
  }
  const repeated = games.length - byId.size;
  return {
    games: Array.from(byId.values()),
    notice: repeated > 0
      ? ` ${repeated} repeated PGN ${repeated === 1 ? 'entry' : 'entries'} omitted from preview.`
      : '',
  };
}

export const ImportPage: React.FC = () => {
  const navigate = useNavigate();
  const [platform, setPlatform] = useState<'chesscom' | 'lichess' | 'pgn' | 'fen'>('pgn');
  const [username, setUsername] = useState('');
  const [pgnInput, setPgnInput] = useState('');
  const latestPgnUpload = useRef(0);
  const [fenInput, setFenInput] = useState('');
  const [gameLimit, setGameLimit] = useState(10);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<{
    requested?: number;
    retrieved?: number;
    detected: number;
    imported: number;
    duplicates: number;
    unsupported?: number;
    archiveErrors?: string[];
    errors: { index: number; reason: string; preview: string }[];
  } | null>(null);
  const [retrievedGames, setRetrievedGames] = useState<GameMetadata[]>([]);
  const [newlyImportedIds, setNewlyImportedIds] = useState<string[]>([]);
  const [selectedRetrievedIds, setSelectedRetrievedIds] = useState<Set<string>>(new Set());
  const [pendingPreviewGames, setPendingPreviewGames] = useState<GameMetadata[]>([]);
  const [selectedPendingIds, setSelectedPendingIds] = useState<Set<string>>(new Set());
  const [isPreviewPendingSave, setIsPreviewPendingSave] = useState(false);
  const [importedGames, setImportedGames] = useState<GameMetadata[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [previewGame, setPreviewGame] = useState<GameMetadata | null>(null);
  const [repairPreview, setRepairPreview] = useState<Array<{
    gameId: string;
    white: string;
    black: string;
    changes: Array<{ field: string; before: string; after: string }>;
  }> | null>(null);
  const [duplicateGroups, setDuplicateGroups] = useState<Array<{
    key: string;
    reason: string;
    games: GameMetadata[];
  }> | null>(null);

  useEffect(() => {
    loadGames();
  }, []);

  const loadGames = async () => {
    const [games, results] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
    ]);
    setImportedGames(sortGamesChronologically(games, 'newest'));
    const map = new Map<string, GameAnalysisResult>();
    results.forEach((r) => map.set(r.gameId, r));
    setResultsMap(map);
  };

  const launchDirectReview = (gameId: string, depth?: number, forceReanalyse: boolean = false) => {
    navigate(buildReviewRoute(gameId, { autoReview: true, forceReanalyse, depth }));
  };

  const commitGamesToLibrary = async (
    gamesToCommit: GameMetadata[],
    options?: {
      totalDetected?: number;
      requested?: number;
      retrieved?: number;
      unsupported?: number;
      archiveErrors?: string[];
      errors?: { index: number; reason: string; preview: string }[];
      successLabel?: string;
    }
  ) => {
    if (gamesToCommit.length === 0) return null;
    const { savedCount, skippedDuplicates, savedGames } = await storageService.saveGamesIdempotent(gamesToCommit);
    await loadGames();
    setPendingPreviewGames([]);
    setSelectedPendingIds(new Set());
    setIsPreviewPendingSave(false);
    setRetrievedGames(gamesToCommit);
    const newIds = savedGames.map((g) => g.id);
    setNewlyImportedIds(newIds);
    setSelectedRetrievedIds(new Set(gamesToCommit.map((g) => g.id)));
    try {
      sessionStorage.setItem('chess_review_last_retrieved_ids', JSON.stringify(gamesToCommit.map((g) => g.id)));
    } catch {
      // Ignore storage quota errors
    }

    const totalDetected = options?.totalDetected ?? gamesToCommit.length;
    const errors = options?.errors ?? [];
    setImportReport({
      requested: options?.requested ?? totalDetected,
      retrieved: options?.retrieved ?? gamesToCommit.length,
      detected: totalDetected,
      imported: savedCount,
      duplicates: skippedDuplicates,
      unsupported: options?.unsupported ?? 0,
      archiveErrors: options?.archiveErrors ?? [],
      errors,
    });

    if (gamesToCommit.length === 1 && errors.length === 0) {
      setPreviewGame(gamesToCommit[0]);
    }

    setSuccessMessage(
      options?.successLabel ||
        `Imported ${savedCount} game(s) into library (${skippedDuplicates} already saved${
          errors.length > 0 ? `, ${errors.length} failed` : ''
        }).`
    );
    return { savedCount, skippedDuplicates, savedGames };
  };

  const ensurePreviewGameSavedAndNavigate = async (
    game: GameMetadata,
    mode: 'review_only' | 'analyse',
    depth?: number
  ) => {
    const existing = importedGames.find((g) => g.id === game.id);
    if (!existing) {
      await commitGamesToLibrary([game]);
    } else {
      setIsPreviewPendingSave(false);
    }
    if (mode === 'analyse') {
      launchDirectReview(game.id, depth, Boolean(resultsMap.has(game.id)));
    } else {
      navigate(buildReviewRoute(game.id));
    }
  };

  const handleLoadSample = async () => {
    latestPgnUpload.current += 1;
    setError(null);
    setImportReport(null);
    setRetrievedGames([]);
    setPendingPreviewGames([]);
    setSelectedPendingIds(new Set());
    setPreviewGame(null);
    setIsPreviewPendingSave(false);
    setPlatform('pgn');
    setPgnInput(SAMPLE_PGN);
    try {
      const parsed = PgnParser.parseGame(SAMPLE_PGN);
      setPendingPreviewGames([parsed.metadata]);
      setSelectedPendingIds(new Set([parsed.metadata.id]));
      setPreviewGame(parsed.metadata);
      setIsPreviewPendingSave(true);
      setSuccessMessage('Sample GM game parsed for preview (not saved yet). Import or choose an analysis mode below.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    latestPgnUpload.current += 1;
    setError(null);
    setSuccessMessage(null);
    setImportReport(null);
    setPendingPreviewGames([]);
    setSelectedPendingIds(new Set());
    setPreviewGame(null);
    setIsPreviewPendingSave(false);
    setIsFetching(true);

    try {
      let fetched: GameMetadata[] = [];
      let totalDetected = 0;
      let requestedCount = gameLimit;
      let retrievedCount = 0;
      let unsupportedCount = 0;
      let archiveErrors: string[] = [];
      let parseErrors: { index: number; reason: string; preview: string }[] = [];

      if (platform === 'chesscom') {
        if (!username.trim()) throw new Error('Please enter a Chess.com username');
        const res = await ChessComImporter.fetchGamesDetailed(username, gameLimit);
        fetched = res.games;
        retrievedCount = res.retrievedCount;
        totalDetected = res.games.length;
        unsupportedCount = res.unsupportedCount;
        archiveErrors = res.archiveErrors;
        parseErrors = res.gameErrors;
        if (fetched.length === 0 && archiveErrors.length === 0) {
          throw new Error(`No standard chess games found for Chess.com user "${username}".`);
        }
      } else if (platform === 'lichess') {
        if (!username.trim()) throw new Error('Please enter a Lichess username');
        const res = await LichessImporter.fetchGamesDetailed(username, gameLimit);
        fetched = res.games;
        retrievedCount = res.retrievedCount;
        totalDetected = res.games.length;
        unsupportedCount = res.unsupportedCount;
        parseErrors = res.gameErrors;
        if (fetched.length === 0) {
          throw new Error(`No standard chess games found for Lichess user "${username}".`);
        }
      } else if (platform === 'fen') {
        if (!fenInput.trim()) throw new Error('Please enter a valid FEN position');
        const meta = PgnParser.fromFen(fenInput);
        setRetrievedGames([]);
        setPendingPreviewGames([meta]);
        setSelectedPendingIds(new Set([meta.id]));
        setPreviewGame(meta);
        setIsPreviewPendingSave(true);
        setImportReport({
          requested: 1,
          retrieved: 1,
          detected: 1,
          imported: 0,
          duplicates: 0,
          errors: [],
        });
        setSuccessMessage('FEN position validated for preview (not yet saved to library).');
        return;
      } else {
        if (!pgnInput.trim()) throw new Error('Please paste or upload valid PGN text');
        const detailed = PgnParser.parseMultiPgnDetailed(pgnInput);
        totalDetected = detailed.totalDetected;
        requestedCount = totalDetected;
        retrievedCount = detailed.validGames.length;
        parseErrors = detailed.errors;
        if (detailed.validGames.length === 0) {
          if (parseErrors.length > 0) {
            setImportReport({
              requested: totalDetected,
              retrieved: 0,
              detected: totalDetected,
              imported: 0,
              duplicates: 0,
              errors: parseErrors,
            });
          }
          throw new Error(
            parseErrors[0]?.reason || 'Could not parse any valid chess games from the provided PGN.'
          );
        }
        const preview = getUniquePgnPreview(detailed.validGames.map((p) => p.metadata));
        fetched = preview.games;
        const existingIds = new Set(importedGames.map((g) => g.id));
        const duplicatePreviewCount = fetched.filter((g) => existingIds.has(g.id)).length;
        setRetrievedGames([]);
        setPendingPreviewGames(fetched);
        setSelectedPendingIds(new Set(fetched.map((g) => g.id)));
        setIsPreviewPendingSave(true);
        if (fetched.length === 1 && parseErrors.length === 0) {
          setPreviewGame(fetched[0]);
        }
        setImportReport({
          requested: requestedCount,
          retrieved: retrievedCount,
          detected: totalDetected,
          imported: 0,
          duplicates: duplicatePreviewCount,
          unsupported: unsupportedCount,
          archiveErrors,
          errors: parseErrors,
        });
        setSuccessMessage(
          `Parsed ${fetched.length} game(s) for preview (not yet saved to library). Click Import Selected or launch analysis below.${preview.notice}`
        );
        return;
      }

      const committed = await commitGamesToLibrary(fetched, {
        requested: requestedCount,
        retrieved: retrievedCount,
        totalDetected,
        unsupported: unsupportedCount,
        archiveErrors,
        errors: parseErrors,
      });
      if (committed && (fetched.length !== 1 || parseErrors.length > 0)) {
        setSuccessMessage(
          `Retrieved ${retrievedCount} game(s): ${committed.savedCount} newly imported, ${committed.skippedDuplicates} already saved${
            parseErrors.length > 0 ? `, ${parseErrors.length} failed` : ''
          }${unsupportedCount > 0 ? `, ${unsupportedCount} unsupported` : ''}.`
        );
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred during import');
    } finally {
      setIsFetching(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const upload = ++latestPgnUpload.current;

    // Once another file is chosen, the previous selection must no longer be importable.
    setPendingPreviewGames([]);
    setSelectedPendingIds(new Set());
    setIsPreviewPendingSave(false);
    setError(null);
    setSuccessMessage(null);
    setImportReport(null);
    setRetrievedGames([]);
    setPreviewGame(null);
    const reader = new FileReader();
    reader.onerror = () => {
      if (upload === latestPgnUpload.current) setError('Could not read the selected PGN file.');
    };
    reader.onload = (event) => {
      if (upload !== latestPgnUpload.current) return;
      try {
        const text = event.target?.result as string;
        setPgnInput(text);
        const detailed = PgnParser.parseMultiPgnDetailed(text);
        if (detailed.validGames.length === 0) {
          if (detailed.errors.length > 0) {
            setImportReport({
              detected: detailed.totalDetected,
              imported: 0,
              duplicates: 0,
              errors: detailed.errors,
            });
          }
          setError(detailed.errors[0]?.reason || 'No valid games found in uploaded PGN file.');
          return;
        }
        const { games: parsedGames, notice } = getUniquePgnPreview(detailed.validGames.map((p) => p.metadata));
        const existingIds = new Set(importedGames.map((g) => g.id));
        const duplicatePreviewCount = parsedGames.filter((g) => existingIds.has(g.id)).length;
        setPendingPreviewGames(parsedGames);
        setSelectedPendingIds(new Set(parsedGames.map((g) => g.id)));
        setIsPreviewPendingSave(true);
        if (parsedGames.length === 1 && detailed.errors.length === 0) {
          setPreviewGame(parsedGames[0]);
        }
        setImportReport({
          detected: detailed.totalDetected,
          imported: 0,
          duplicates: duplicatePreviewCount,
          errors: detailed.errors,
        });
        setSuccessMessage(
          `Parsed ${parsedGames.length} game(s) from "${file.name}" for preview (not yet saved).${
            detailed.errors.length > 0 ? ` ${detailed.errors.length} invalid.` : ''
          }${notice}`
        );
      } catch (err: any) {
        setError(err.message || 'Error parsing uploaded PGN');
      }
    };
    reader.readAsText(file);
  };

  const handleClearGames = async () => {
    if (window.confirm('Are you sure you want to delete all saved games?')) {
      await storageService.clearAllGames();
      setPreviewGame(null);
      await loadGames();
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-2.5">
            <Database className="h-7 w-7 text-emerald-400" />
            <span>Import Games &amp; Positions</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Paste PGNs, upload .pgn files, load FEN positions, or fetch directly from Chess.com and Lichess.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {importedGames.length > 0 && (
            <button
              onClick={handleClearGames}
              className="px-3.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Library</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Import Form + Direct Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="grid grid-cols-4 rounded-xl bg-slate-950 p-1 border border-slate-800 text-xs font-semibold gap-1">
              {(['pgn', 'fen', 'chesscom', 'lichess'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setPlatform(tab);
                    setError(null);
                  }}
                  className={`py-2 px-1 rounded-lg transition-colors text-center cursor-pointer ${
                    platform === tab ? 'bg-emerald-600 text-white shadow font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab === 'pgn' ? 'PGN' : tab === 'fen' ? 'FEN' : tab === 'chesscom' ? 'Chess.com' : 'Lichess'}
                </button>
              ))}
            </div>

            <form onSubmit={handleFetch} className="space-y-4">
              {platform === 'chesscom' || platform === 'lichess' ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-400 block mb-1">
                      {platform === 'chesscom' ? 'Chess.com Username' : 'Lichess Username'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Hikaru, MagnusCarlsen"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:border-emerald-500 font-medium"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-400 block mb-1">Game Limit</label>
                    <select
                      value={gameLimit}
                      onChange={(e) => setGameLimit(Number(e.target.value))}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-medium focus:outline-none focus:border-emerald-500"
                    >
                      <option value={10}>Last 10 Games</option>
                      <option value={25}>Last 25 Games</option>
                      <option value={50}>Last 50 Games</option>
                      <option value={100}>Last 100 Games</option>
                    </select>
                  </div>
                </div>
              ) : platform === 'fen' ? (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 block">Paste FEN Position</label>
                  <input
                    type="text"
                    placeholder="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
                    value={fenInput}
                    onChange={(e) => setFenInput(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 placeholder-slate-500 text-xs font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <p className="text-[11px] text-slate-500">
                    Load any custom board position to explore lines and evaluate moves live with Stockfish.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-400">Paste PGN (Single or Multi-Game)</label>
                      <button
                        type="button"
                        onClick={handleLoadSample}
                        className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer"
                      >
                        <FileText className="h-3 w-3" />
                        <span>Load Sample Game</span>
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      aria-label="Paste PGN text for single or multi-game import"
                      placeholder="[White &quot;Player 1&quot;]&#10;[Black &quot;Player 2&quot;]&#10;&#10;1. e4 e5 2. Nf3 Nc6..."
                      value={pgnInput}
                      onChange={(e) => setPgnInput(e.target.value)}
                      className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 placeholder-slate-500 text-xs font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Or upload a .pgn file:</span>
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors">
                      <Upload className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Choose File</span>
                      <input type="file" accept=".pgn" onChange={handleFileUpload} className="hidden" />
                    </label>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isFetching}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-900/30 transition-all cursor-pointer disabled:opacity-50"
              >
                {isFetching
                  ? 'Processing...'
                  : platform === 'pgn'
                  ? 'Parse & Preview PGN'
                  : platform === 'fen'
                  ? 'Load FEN Position'
                  : 'Retrieve Games'}
              </button>

              {error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              {successMessage && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{successMessage}</span>
                </div>
              )}

              {importReport && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2" data-testid="import-report-summary">
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center font-mono">
                    <div className="p-1.5 rounded bg-slate-900">
                      <span className="text-[10px] text-slate-400 block">Requested</span>
                      <strong className="text-white">{importReport.requested ?? importReport.detected}</strong>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <span className="text-[10px] text-sky-400 block">Retrieved</span>
                      <strong className="text-sky-300">{importReport.retrieved ?? importReport.detected}</strong>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <span className="text-[10px] text-emerald-400 block">Newly Imported</span>
                      <strong className="text-emerald-300">{importReport.imported}</strong>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <span className="text-[10px] text-amber-400 block">Already Saved</span>
                      <strong className="text-amber-300">{importReport.duplicates}</strong>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <span className="text-[10px] text-slate-400 block">Unsupported</span>
                      <strong className="text-slate-300">{importReport.unsupported ?? 0}</strong>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <span className="text-[10px] text-rose-400 block">Failed</span>
                      <strong className="text-rose-300">{importReport.errors.length}</strong>
                    </div>
                  </div>
                  {importReport.archiveErrors && importReport.archiveErrors.length > 0 && (
                    <div className="space-y-1 max-h-20 overflow-y-auto pt-1 border-t border-slate-800">
                      {importReport.archiveErrors.map((msg, i) => (
                        <div key={i} className="text-[11px] text-amber-300">
                          <strong>Archive warning:</strong> {msg}
                        </div>
                      ))}
                    </div>
                  )}
                  {importReport.errors.length > 0 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto pt-1 border-t border-slate-800">
                      {importReport.errors.map((errItem) => (
                        <div key={errItem.index} className="text-[11px] text-rose-300">
                          <strong>Game #{errItem.index}:</strong> {errItem.reason}
                          {errItem.preview ? ` ("${errItem.preview}...")` : ''}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {pendingPreviewGames.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-950/90 border border-amber-500/35 text-xs space-y-2.5" data-testid="pending-pgn-preview">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-amber-300">
                      Preview (Not Yet Saved) — {pendingPreviewGames.length} parsed
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={selectedPendingIds.size === 0}
                        onClick={async () => {
                          const selected = pendingPreviewGames.filter((g) => selectedPendingIds.has(g.id));
                          await commitGamesToLibrary(selected);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-[11px] transition-colors cursor-pointer"
                      >
                        Import Selected ({selectedPendingIds.size})
                      </button>
                      <button
                        type="button"
                        disabled={selectedPendingIds.size === 0}
                        onClick={async () => {
                          const selected = pendingPreviewGames.filter((g) => selectedPendingIds.has(g.id));
                          const committed = await commitGamesToLibrary(selected);
                          if (!committed) return;
                          if (selected.length === 1) {
                            launchDirectReview(selected[0].id, 12);
                          } else {
                            navigate(buildAnalysisRoute({ gameIds: selected.map((g) => g.id), source: 'selected' }));
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold text-[11px] transition-colors cursor-pointer"
                      >
                        Import &amp; Analyse Selected ({selectedPendingIds.size})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingPreviewGames([]);
                          setSelectedPendingIds(new Set());
                          setPreviewGame(null);
                          setIsPreviewPendingSave(false);
                          setImportReport(null);
                          setSuccessMessage('Preview cleared. No games were saved to your library.');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-[11px] cursor-pointer"
                      >
                        Cancel Preview
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    <button
                      type="button"
                      onClick={() => setSelectedPendingIds(new Set(pendingPreviewGames.map((g) => g.id)))}
                      className="hover:text-emerald-400 underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedPendingIds(new Set())}
                      className="hover:text-slate-200 underline cursor-pointer"
                    >
                      Clear Selection
                    </button>
                    <span className="ml-auto font-mono text-slate-400">
                      Selected: {selectedPendingIds.size}/{pendingPreviewGames.length}
                    </span>
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/80">
                    {pendingPreviewGames.map((g) => {
                      const alreadyInDb = importedGames.some((ex) => ex.id === g.id);
                      const checked = selectedPendingIds.has(g.id);
                      return (
                        <div key={g.id} className="py-2 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedPendingIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(g.id)) next.delete(g.id);
                                  else next.add(g.id);
                                  return next;
                                });
                              }}
                              className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                            />
                            <div className="min-w-0 truncate">
                              <span className="text-slate-200 font-medium">{g.white}</span>
                              <span className="text-slate-500 mx-1">vs</span>
                              <span className="text-slate-200 font-medium">{g.black}</span>
                              <span className="text-slate-400 ml-2 text-[10px]">
                                {g.result} · {g.timeControlDisplay || g.timeClass} · {g.date}
                              </span>
                              <span
                                className={`ml-2 px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                                  alreadyInDb
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-sky-500/15 text-sky-300'
                                }`}
                              >
                                {alreadyInDb ? 'Already Saved' : 'Pending'}
                              </span>
                            </div>
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {retrievedGames.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs space-y-2.5" data-testid="retrieved-games-panel">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-slate-200">
                      Retrieved Games ({retrievedGames.length})
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => navigate(buildAnalysisRoute({ gameIds: retrievedGames.map((g) => g.id), source: 'retrieved' }))}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-[11px] transition-colors cursor-pointer"
                      >
                        Analyse All Retrieved ({retrievedGames.length})
                      </button>
                      {newlyImportedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => navigate(buildAnalysisRoute({ gameIds: newlyImportedIds, source: 'newly_imported' }))}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium text-[11px] transition-colors cursor-pointer"
                        >
                          Analyse Newly Imported ({newlyImportedIds.length})
                        </button>
                      )}
                      {selectedRetrievedIds.size > 0 && selectedRetrievedIds.size < retrievedGames.length && (
                        <button
                          type="button"
                          onClick={() => navigate(buildAnalysisRoute({ gameIds: Array.from(selectedRetrievedIds), source: 'selected' }))}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-[11px] transition-colors cursor-pointer"
                        >
                          Analyse Selected ({selectedRetrievedIds.size})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate(buildAnalysisRoute({ gameIds: retrievedGames.map((g) => g.id), source: 'retrieved' }))}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-[11px] transition-colors cursor-pointer"
                      >
                        Open Batch Queue
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    <button
                      type="button"
                      onClick={() => setSelectedRetrievedIds(new Set(retrievedGames.map((g) => g.id)))}
                      className="hover:text-emerald-400 underline cursor-pointer"
                    >
                      Select All Retrieved
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedRetrievedIds(new Set())}
                      className="hover:text-slate-200 underline cursor-pointer"
                    >
                      Clear Selection
                    </button>
                    <span className="ml-auto font-mono text-slate-400">
                      Selected: {selectedRetrievedIds.size}/{retrievedGames.length}
                    </span>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/80">
                    {retrievedGames.map((g) => {
                      const isNew = newlyImportedIds.includes(g.id);
                      const hasAnalysis = resultsMap.has(g.id);
                      const isSelected = selectedRetrievedIds.has(g.id);
                      return (
                        <div key={g.id} className="py-2 flex items-center justify-between gap-2 flex-wrap">
                          <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                setSelectedRetrievedIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(g.id)) next.delete(g.id);
                                  else next.add(g.id);
                                  return next;
                                });
                              }}
                              className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                            />
                            <div className="min-w-0 truncate">
                              <span className="text-slate-200 font-medium">{g.white}</span>
                              <span className="text-slate-500 mx-1">vs</span>
                              <span className="text-slate-200 font-medium">{g.black}</span>
                              <span className="text-slate-400 ml-2 text-[10px]">
                                {g.result} · {g.timeControlDisplay || g.timeClass} · {g.date}
                              </span>
                              <span className={`ml-2 px-1.5 py-0.5 rounded text-[9px] font-semibold ${isNew ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                                {isNew ? 'New' : 'Saved'}
                              </span>
                              <span className={`ml-1 px-1.5 py-0.5 rounded text-[9px] font-semibold ${hasAnalysis ? 'bg-sky-500/15 text-sky-300' : 'bg-slate-800/70 text-slate-500'}`}>
                                {hasAnalysis ? 'Analysed' : 'Unanalysed'}
                              </span>
                            </div>
                          </label>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => launchDirectReview(g.id, 12, hasAnalysis)}
                              className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] cursor-pointer"
                            >
                              {hasAnalysis ? 'Reanalyse' : 'Analyse'}
                            </button>
                            <button
                              type="button"
                              onClick={() => navigate(buildReviewRoute(g.id))}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] cursor-pointer"
                            >
                              {hasAnalysis ? 'Review' : 'Open'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </form>
          </div>

          {/* Direct Imported Game Preview & Immediate Analysis Launcher */}
          {previewGame && (
            <div className="bg-gradient-to-br from-slate-900 to-emerald-950/30 border border-emerald-500/40 rounded-2xl p-5 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-400 block">
                    {isPreviewPendingSave ? 'Preview Only — Not Saved Yet' : 'Ready for Analysis'}
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold text-white mt-0.5">
                    {previewGame.white}{' '}
                    {previewGame.whiteElo ? <span className="text-slate-400 font-mono text-xs">({previewGame.whiteElo})</span> : null}{' '}
                    <span className="text-slate-500 font-normal">vs</span> {previewGame.black}{' '}
                    {previewGame.blackElo ? <span className="text-slate-400 font-mono text-xs">({previewGame.blackElo})</span> : null}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {previewGame.openingName || previewGame.eco || 'Chess Game'} • Result:{' '}
                    <strong className="text-emerald-300 font-mono">{previewGame.result}</strong> •{' '}
                    {Math.ceil((previewGame.plyCount || 0) / 2)} moves •{' '}
                    <span className="text-sky-300 font-medium">{previewGame.timeControlDisplay || previewGame.timeClass}</span>
                    {previewGame.event ? ` • ${previewGame.event}` : ''}
                  </p>
                </div>
              </div>

              {previewGame.platform === 'manual' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {isPreviewPendingSave && (
                    <button
                      type="button"
                      onClick={() => commitGamesToLibrary([previewGame])}
                      className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs cursor-pointer"
                    >
                      Save FEN to Library
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => ensurePreviewGameSavedAndNavigate(previewGame, 'review_only')}
                    className={`py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                      isPreviewPendingSave ? '' : 'sm:col-span-2'
                    }`}
                  >
                    <Cpu className="h-4 w-4" />
                    <span>Open in Review Studio (Live Engine)</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => ensurePreviewGameSavedAndNavigate(previewGame, 'analyse', 12)}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-900/40 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Analyse Game (Standard Depth 12)</span>
                  </button>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => ensurePreviewGameSavedAndNavigate(previewGame, 'analyse', 10)}
                      className="py-2 px-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Zap className="h-3.5 w-3.5 text-amber-400" />
                      <span>Quick (d10)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => ensurePreviewGameSavedAndNavigate(previewGame, 'analyse', 15)}
                      className="py-2 px-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Cpu className="h-3.5 w-3.5 text-indigo-400" />
                      <span>Deep (d15)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => ensurePreviewGameSavedAndNavigate(previewGame, 'review_only')}
                      className="py-2 px-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Open Board</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Imported Games Library */}
        <div className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-2 flex-wrap">
            <div>
              <h2 className="text-base font-bold text-white">Imported Games Library</h2>
              <p className="text-xs text-slate-400">
                {importedGames.length} saved games in local browser storage.
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={async () => {
                  const preview = await storageService.previewLibraryMetadataRepair();
                  setRepairPreview(preview);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
                title="Reparse stored PGNs to repair time controls & round metadata"
              >
                Repair Metadata
              </button>
              <button
                type="button"
                onClick={() => {
                  setDuplicateGroups(storageService.findPossibleDuplicates(importedGames));
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
              >
                Check Duplicates
              </button>
              <Link
                to={buildAnalysisRoute(
                  retrievedGames.length > 0
                    ? { gameIds: retrievedGames.map((g) => g.id), source: 'retrieved' }
                    : undefined
                )}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition-colors flex items-center gap-1.5"
              >
                <span>Batch Queue</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {repairPreview && (
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-slate-200">
                  Metadata Repair Preview ({repairPreview.length} game(s) with updates)
                </strong>
                <div className="flex items-center gap-1.5">
                  {repairPreview.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await storageService.applyLibraryMetadataRepair();
                        await loadGames();
                        setRepairPreview(null);
                        setSuccessMessage(`Repaired metadata on ${res.repairedCount} game(s) while preserving all analyses.`);
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Apply Repair
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRepairPreview(null)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
              {repairPreview.length > 0 && (
                <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] text-slate-400">
                  {repairPreview.slice(0, 10).map((item) => (
                    <div key={item.gameId}>
                      <span className="text-slate-200">{item.white} vs {item.black}:</span>{' '}
                      {item.changes.map((c) => `${c.field}: ${c.before} → ${c.after}`).join(', ')}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {duplicateGroups && (
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-slate-200">
                  Possible Duplicate Groups ({duplicateGroups.length})
                </strong>
                <button
                  type="button"
                  onClick={() => setDuplicateGroups(null)}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              {duplicateGroups.map((grp) => (
                <div key={grp.key} className="p-2 rounded bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-[11px] text-slate-300">
                    <strong>{grp.games[0].white} vs {grp.games[0].black}</strong> ({grp.games.length} copies) · {grp.reason}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const [primary, ...rest] = grp.games;
                      for (const dup of rest) {
                        await storageService.mergeDuplicateGames(primary.id, dup.id);
                      }
                      await loadGames();
                      setDuplicateGroups((prev) => prev ? prev.filter((g) => g.key !== grp.key) : null);
                    }}
                    className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold text-[11px] cursor-pointer"
                  >
                    Merge &amp; Keep Primary
                  </button>
                </div>
              ))}
            </div>
          )}

          {importedGames.length > 0 ? (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {importedGames.map((g) => (
                <div
                  key={g.id}
                  className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white text-xs truncate">
                        {g.white} <span className="text-slate-500 font-normal">vs</span> {g.black}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 shrink-0">
                        {g.result}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 block mt-0.5 truncate">
                      {g.openingName || g.eco || 'Chess Game'} • {g.timeControlDisplay || g.timeClass} • {g.date}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {resultsMap.has(g.id) ? (
                      <>
                        <button
                          onClick={() => launchDirectReview(g.id, 12, true)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs transition-colors flex items-center gap-1 cursor-pointer"
                          title="Perform fresh Stockfish analysis (preserves previous version)"
                        >
                          <Cpu className="h-3 w-3" />
                          <span>Reanalyse</span>
                        </button>
                        <Link
                          to={buildReviewRoute(g.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-bold text-xs transition-colors flex items-center gap-1"
                        >
                          <Swords className="h-3 w-3" />
                          <span>Review</span>
                        </Link>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => launchDirectReview(g.id, 12, false)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors flex items-center gap-1 cursor-pointer"
                          title="Analyze directly in Review Studio"
                        >
                          <Cpu className="h-3 w-3" />
                          <span>Analyse</span>
                        </button>
                        <Link
                          to={buildReviewRoute(g.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition-colors flex items-center gap-1"
                        >
                          <Swords className="h-3 w-3" />
                          <span>Open</span>
                        </Link>
                      </>
                    )}

                    <Link
                      to={`/report?gameId=${encodeURIComponent(g.id)}`}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs transition-colors"
                    >
                      <span>Report</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-16 text-center text-slate-500 space-y-2">
              <Database className="h-8 w-8 mx-auto text-slate-600" />
              <p className="text-xs">
                No games imported yet. Paste a PGN, load the sample game, or fetch from Chess.com/Lichess to begin.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
