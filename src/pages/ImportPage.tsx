import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Upload,
  FileText,
  Play,
  Library,
  AlertCircle,
  CheckCircle2,
  Eye,
  RotateCcw,
  FileBarChart2,
  Sparkles,
  CheckSquare,
  Square,
  Trash2,
} from 'lucide-react';
import { ChessComImporter } from '../services/chessComImporter';
import { LichessImporter } from '../services/lichessImporter';
import { PgnParser } from '../chess/pgnParser';
import { storageService } from '../storage/indexedDb';
import { ChessPlatform, GameAnalysisResult, GameMetadata, TimeClass } from '../types/chess';
import { TimeControlChipOption, TimeControlFilterChips } from '../components/TimeControlFilterChips';
import { AccuracyService } from '../chess/accuracy';
import {
  buildBatchAnalysisRoute,
  buildReportRoute,
  buildReviewRoute,
} from '../utils/routes';
import { PlayerIdentityService } from '../services/playerIdentityService';
import { deriveBatchRoster } from '../chess/personalBatchSelector';
import {
  buildOpeningMetadataCache,
  getOpeningDatabaseState,
  loadOpeningDatabase,
  subscribeOpeningDatabase,
  traceOpeningFromParsedMoves,
} from '../chess/openings';

const SAMPLE_PGN = `[Event "Tata Steel Masters"]
[Site "Wijk aan Zee NED"]
[Date "2026.01.18"]
[White "Gukesh, Dommaraju"]
[Black "Sindarov, Javokhir"]
[Result "1-0"]
[WhiteElo "2777"]
[BlackElo "2707"]
[TimeControl "5400+30"]
[ECO "C50"]
[Opening "Italian Game: Giuoco Pianissimo"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O d6 6. c3 a6 7. a4 Ba7 8. Re1 O-O 9. Nbd2 h6 10. h3 Re8 11. Nf1 Be6 12. Bxe6 Rxe6 13. Be3 Bxe3 14. Nxe3 d5 15. Qc2 Qd7 16. Rad1 Rd8 17. Nf5 Qe8 18. d4 exd4 19. cxd4 Rxe4 20. Nxh6+ gxh6 21. Rxe4 dxe4 22. Qxe4 Nxe4 23. d5 Ne7 24. Re1 f5 25. Nh4 Qd7 26. Nxf5 Nxf5 27. Rxe4 Qxd5 28. Rg4+ Kh7 1-0`;

interface ImportReportState {
  source: string;
  requested: number | string;
  retrieved: number;
  newlySaved: number;
  duplicates: number;
  failed: number;
  notes: string[];
}

export const ImportPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [source, setSource] = useState<'chesscom' | 'lichess' | 'pgn' | 'fen'>(() => {
    const param = searchParams.get('source');
    if (param === 'chesscom' || param === 'lichess' || param === 'fen' || param === 'pgn') {
      return param;
    }
    return 'pgn';
  });
  const [username, setUsername] = useState(() => searchParams.get('username') || '');
  const [gameLimit, setGameLimit] = useState<number>(25);
  const [selectedTimeClasses, setSelectedTimeClasses] = useState<TimeControlChipOption[]>([]);
  const [pgnInput, setPgnInput] = useState('');
  const [fenInput, setFenInput] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<ImportReportState | null>(null);

  // Strict CR-953 preview-only buffer (never persisted until user clicks Import Selected / Import & Analyse)
  const [pendingGames, setPendingGames] = useState<GameMetadata[]>([]);
  const [selectedPendingIds, setSelectedPendingIds] = useState<Set<string>>(new Set());
  const [duplicatePreviewCount, setDuplicatePreviewCount] = useState(0);
  const [pastedDuplicateNote, setPastedDuplicateNote] = useState<string | null>(null);

  // Just imported / retrieved strip (keeps newly retrieved actions + single-game Open immediately reachable)
  const [retrievedGames, setRetrievedGames] = useState<GameMetadata[]>([]);
  const [newlySavedIds, setNewlySavedIds] = useState<Set<string>>(new Set());
  const [selectedRetrievedIds, setSelectedRetrievedIds] = useState<Set<string>>(new Set());
  const [retrievedPage, setRetrievedPage] = useState(1);
  const [fetchedContext, setFetchedContext] = useState<{
    username?: string;
    playerId?: string;
    platform?: ChessPlatform | 'local' | 'mixed';
  } | null>(null);

  const [libraryTotalCount, setLibraryTotalCount] = useState(0);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());

  const uploadSeqRef = useRef(0);
  const [openingDbStatus, setOpeningDbStatus] = useState(() => getOpeningDatabaseState().status);

  useEffect(() => {
    const unsub = subscribeOpeningDatabase(() =>
      setOpeningDbStatus(getOpeningDatabaseState().status)
    );
    void loadOpeningDatabase();
    return unsub;
  }, []);

  // Instant opening recognition in memory for preview rows (no Stockfish, no IndexedDB write!)
  const previewOpeningMeta = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildOpeningMetadataCache>>();
    if (openingDbStatus !== 'ready' || pendingGames.length === 0) return map;
    for (const g of pendingGames) {
      try {
        const parsed = PgnParser.parseGame(g.pgn, g.id);
        const trace = traceOpeningFromParsedMoves(parsed.moves, {
          startFen: g.initialFen || parsed.metadata.initialFen,
        });
        const cached = buildOpeningMetadataCache(trace, g.initialFen || parsed.metadata.initialFen || '');
        if (cached) map.set(g.id, cached);
      } catch {
        // Ignore unparseable preview PGN
      }
    }
    return map;
  }, [openingDbStatus, pendingGames]);

  const RETRIEVED_PAGE_SIZE = 10;
  const retrievedTotalPages = Math.max(1, Math.ceil(retrievedGames.length / RETRIEVED_PAGE_SIZE));
  const safeRetrievedPage = Math.min(retrievedPage, retrievedTotalPages);
  const visibleRetrievedGames = useMemo(
    () =>
      retrievedGames.slice(
        (safeRetrievedPage - 1) * RETRIEVED_PAGE_SIZE,
        safeRetrievedPage * RETRIEVED_PAGE_SIZE
      ),
    [retrievedGames, safeRetrievedPage]
  );

  const retrievedRosterPreview = useMemo(() => {
    const selected = retrievedGames.filter((g) => selectedRetrievedIds.has(g.id));
    return deriveBatchRoster(selected, {
      explicitPlayer: fetchedContext?.username,
      explicitPlayerId: fetchedContext?.playerId,
      explicitPlatform: fetchedContext?.platform,
    });
  }, [retrievedGames, selectedRetrievedIds, fetchedContext]);

  useEffect(() => {
    setRetrievedPage(1);
  }, [retrievedGames.length]);

  const refreshLibraryCounts = async () => {
    try {
      const [allGames, allResults] = await Promise.all([
        storageService.getAllGames(),
        storageService.getAllAnalysisResults(),
      ]);
      setLibraryTotalCount(allGames.length);
      setResultsMap(new Map(allResults.map((r) => [r.gameId, r])));
    } catch {
      // Ignore count fetch error
    }
  };

  useEffect(() => {
    refreshLibraryCounts();
  }, []);

  const populatePreview = async (
    parsedGames: GameMetadata[],
    dedupedRepeats = 0,
    note?: string
  ) => {
    const dedupMap = new Map<string, GameMetadata>();
    let repeats = dedupedRepeats;
    for (const g of parsedGames) {
      const sig = `${g.white.toLowerCase()}|${g.black.toLowerCase()}|${g.pgn.trim()}`;
      if (dedupMap.has(g.id) || dedupMap.has(sig)) {
        repeats += 1;
        continue;
      }
      dedupMap.set(g.id, g);
      dedupMap.set(sig, g);
    }
    const uniqueList = Array.from(new Set(dedupMap.values()));
    const existing = await storageService.getAllGames();
    const existingIds = new Set(existing.map((e) => e.id));
    const alreadySaved = uniqueList.filter((g) => existingIds.has(g.id)).length;

    setPendingGames(uniqueList);
    setSelectedPendingIds(new Set(uniqueList.map((g) => g.id)));
    setDuplicatePreviewCount(alreadySaved);
    setPastedDuplicateNote(
      repeats > 0 ? `${repeats} repeated PGN entr${repeats === 1 ? 'y' : 'ies'} collapsed cleanly.` : null
    );
    if (note) setSuccessMessage(note);
  };

  const handleLoadSample = async () => {
    setErrorMessage(null);
    setSource('pgn');
    setPgnInput(SAMPLE_PGN);
    try {
      const parsed = PgnParser.parseGame(SAMPLE_PGN);
      await populatePreview(
        [parsed.metadata],
        0,
        'Sample GM game parsed for preview (not yet saved to library).'
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to parse sample PGN.');
    }
  };

  const handleFetchPlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    const cleanUser = username.trim();
    if (!cleanUser) {
      setErrorMessage(`Please enter a ${source === 'chesscom' ? 'Chess.com' : 'Lichess'} username.`);
      return;
    }

    if (source !== 'chesscom' && source !== 'lichess') return;
    const targetPlatform: 'chesscom' | 'lichess' = source;

    setIsLoading(true);
    try {
      const activeClasses = selectedTimeClasses.filter((c): c is TimeClass => c !== 'all');
      const res =
        targetPlatform === 'chesscom'
          ? await ChessComImporter.fetchGamesDetailed(cleanUser, gameLimit, undefined, {
              timeClasses: activeClasses,
            })
          : await LichessImporter.fetchGamesDetailed(
              cleanUser,
              gameLimit,
              activeClasses.length > 0 ? activeClasses.join(',') : undefined
            );

      if (res.games.length === 0) {
        throw new Error(
          res.archiveErrors[0] ||
            res.gameErrors[0]?.reason ||
            `No eligible games found for "${cleanUser}".`
        );
      }

      const { savedCount, skippedDuplicates, savedGames } =
        await storageService.saveGamesIdempotent(res.games);

      const resolvedIdentity = await PlayerIdentityService.resolveOrCreateIdentity({
        platform: targetPlatform,
        username: cleanUser,
      });
      const canonId = resolvedIdentity.playerId;

      setRetrievedGames(res.games);
      setNewlySavedIds(new Set(savedGames.map((g) => g.id)));
      setSelectedRetrievedIds(new Set(res.games.map((g) => g.id)));
      setFetchedContext({
        username: cleanUser,
        playerId: canonId,
        platform: targetPlatform,
      });

      setImportReport({
        source: targetPlatform === 'chesscom' ? 'Chess.com' : 'Lichess',
        requested: gameLimit,
        retrieved: res.retrievedCount,
        newlySaved: savedCount,
        duplicates: skippedDuplicates,
        failed: res.failedCount,
        notes: [...res.archiveErrors, ...res.gameErrors.map((g) => g.reason)].slice(0, 3),
      });
      setSuccessMessage(
        `Retrieved ${res.games.length} game(s) for ${cleanUser}: ${savedCount} newly imported, ${skippedDuplicates} already saved.`
      );
      await refreshLibraryCounts();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleParsePgnPreview = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (!pgnInput.trim()) {
      setErrorMessage('Paste PGN text before previewing.');
      return;
    }
    setIsLoading(true);
    try {
      const detailed = PgnParser.parseMultiPgnDetailed(pgnInput);
      const valid = detailed.validGames.map((g) => g.metadata);
      if (valid.length === 0) {
        setPendingGames([]);
        setSelectedPendingIds(new Set());
        throw new Error(detailed.errors[0]?.reason || 'Failed to parse PGN game.');
      }
      await populatePreview(
        valid,
        0,
        `Parsed ${valid.length} game(s) for preview (not yet saved to library). Click Import Selected to save.`
      );
      if (detailed.errors.length > 0) {
        setImportReport({
          source: 'PGN Paste',
          requested: detailed.validGames.length + detailed.errors.length,
          retrieved: detailed.validGames.length,
          newlySaved: 0,
          duplicates: 0,
          failed: detailed.errors.length,
          notes: detailed.errors.map((err) => `Game #${err.index}: ${err.reason}`).slice(0, 5),
        });
      } else {
        setImportReport(null);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to parse PGN.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const seq = ++uploadSeqRef.current;
    setErrorMessage(null);
    setSuccessMessage(null);

    const reader = new FileReader();
    reader.onload = async (ev) => {
      if (seq !== uploadSeqRef.current) return;
      const text = typeof ev.target?.result === 'string' ? ev.target.result : '';
      setPgnInput(text);
      try {
        const detailed = PgnParser.parseMultiPgnDetailed(text);
        const valid = detailed.validGames.map((g) => g.metadata);
        if (valid.length === 0) {
          setPendingGames([]);
          setSelectedPendingIds(new Set());
          setPastedDuplicateNote(null);
          setImportReport(null);
          setErrorMessage(detailed.errors[0]?.reason || 'Failed to parse PGN file.');
          return;
        }
        await populatePreview(
          valid,
          0,
          `Loaded ${valid.length} game(s) from "${file.name}" for preview (not yet saved).`
        );
        if (detailed.errors.length > 0) {
          setImportReport({
            source: 'PGN File',
            requested: detailed.validGames.length + detailed.errors.length,
            retrieved: detailed.validGames.length,
            newlySaved: 0,
            duplicates: 0,
            failed: detailed.errors.length,
            notes: detailed.errors.map((err) => `Game #${err.index}: ${err.reason}`).slice(0, 5),
          });
        } else {
          setImportReport(null);
        }
      } catch (err) {
        if (seq !== uploadSeqRef.current) return;
        setPendingGames([]);
        setSelectedPendingIds(new Set());
        setErrorMessage(err instanceof Error ? err.message : 'Failed to parse PGN file.');
      }
    };
    reader.onerror = () => {
      if (seq !== uploadSeqRef.current) return;
      setPendingGames([]);
      setSelectedPendingIds(new Set());
      setErrorMessage('Could not read the selected PGN file.');
    };
    reader.readAsText(file);
  };

  const handleLoadFen = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (!fenInput.trim()) {
      setErrorMessage('Please enter a valid FEN position.');
      return;
    }
    try {
      const meta = PgnParser.fromFen(fenInput.trim());
      await populatePreview(
        [meta],
        0,
        'Custom FEN position validated for preview (not saved yet).'
      );
    } catch (err) {
      setPendingGames([]);
      setSelectedPendingIds(new Set());
      setErrorMessage(err instanceof Error ? err.message : 'Invalid FEN position.');
    }
  };

  const commitSelectedPending = async (analyseAfter: boolean, depthOverride?: number) => {
    const chosen = pendingGames.filter((g) => selectedPendingIds.has(g.id));
    if (chosen.length === 0) return;

    const { savedCount, skippedDuplicates } = await storageService.saveGamesIdempotent(chosen);
    setPendingGames([]);
    setSelectedPendingIds(new Set());
    setPastedDuplicateNote(null);

    setRetrievedGames(chosen);
    setNewlySavedIds(new Set(chosen.map((g) => g.id)));
    setSelectedRetrievedIds(new Set(chosen.map((g) => g.id)));
    setFetchedContext({ platform: chosen[0]?.platform || 'pgn_upload' });

    setSuccessMessage(
      `Imported ${savedCount} game(s) into library (${skippedDuplicates} already saved).`
    );
    await refreshLibraryCounts();

    if (analyseAfter) {
      if (chosen.length === 1) {
        navigate(
          buildReviewRoute(chosen[0].id, {
            autoReview: true,
            depth: depthOverride,
            source: 'import',
          })
        );
      } else {
        navigate(
          buildBatchAnalysisRoute(
            chosen.map((g) => g.id),
            {
              platform: chosen[0]?.platform || 'pgn_upload',
              sourceLabel: 'import_pending',
            }
          )
        );
      }
    }
  };

  const handleBatchRoute = (ids: string[]) => {
    if (ids.length === 0) return;
    navigate(
      buildBatchAnalysisRoute(ids, {
        player: fetchedContext?.username,
        playerId: fetchedContext?.playerId,
        platform: fetchedContext?.platform,
        sourceLabel: 'import_retrieved',
      })
    );
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">Import Games</h1>
          <p className="text-sm text-ink-secondary">
            Fetch from Chess.com/Lichess, paste PGNs, upload .pgn files, or inspect a FEN position.
          </p>
        </div>
        <Link
          to="/library"
          className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-sm font-medium text-ink self-start"
        >
          <Library className="w-4 h-4 text-accent" />
          <span>Saved Library ({libraryTotalCount})</span>
        </Link>
      </div>

      {/* Source Tabs */}
      <div className="bg-surface border border-edge rounded-2xl p-4 space-y-4">
        <div className="grid grid-cols-4 gap-1 bg-app p-1 rounded-xl border border-edge">
          {(
            [
              { id: 'chesscom', label: 'Chess.com' },
              { id: 'lichess', label: 'Lichess' },
              { id: 'pgn', label: 'PGN' },
              { id: 'fen', label: 'FEN' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSource(tab.id);
                setErrorMessage(null);
              }}
              className={`py-2 min-h-[44px] rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                source === tab.id
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {(source === 'chesscom' || source === 'lichess') && (
          <form onSubmit={handleFetchPlatform} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink-muted mb-1">
                  {source === 'chesscom' ? 'Chess.com' : 'Lichess'} Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={`e.g. HariAcharyaKhatri`}
                  className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">
                  Recent Games
                </label>
                <select
                  value={gameLimit}
                  onChange={(e) => setGameLimit(Number(e.target.value))}
                  aria-label="Number of games to fetch"
                  className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink"
                >
                  <option value={10}>Last 10</option>
                  <option value={25}>Last 25</option>
                  <option value={50}>Last 50</option>
                  <option value={100}>Last 100</option>
                  <option value={200}>Last 200</option>
                  <option value={500}>Last 500</option>
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-ink-muted">
                Time Control Filter (optional)
              </span>
              <TimeControlFilterChips
                selected={selectedTimeClasses}
                onChange={setSelectedTimeClasses}
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-sm font-semibold transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>{isLoading ? 'Retrieving Games...' : 'Fetch & Import'}</span>
            </button>
          </form>
        )}

        {source === 'pgn' && (
          <div className="space-y-3">
            <textarea
              value={pgnInput}
              onChange={(e) => setPgnInput(e.target.value)}
              rows={6}
              aria-label="Paste PGN text"
              placeholder="Paste single or multi-game PGN text here..."
              className="w-full p-3 rounded-xl bg-app border border-edge text-sm text-ink placeholder:text-ink-muted font-mono focus:outline-none focus:border-accent"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleParsePgnPreview}
                disabled={isLoading || !pgnInput.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-sm font-semibold transition-colors"
              >
                <FileText className="w-4 h-4" />
                <span>Parse &amp; Preview PGN</span>
              </button>
              <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-sm font-medium text-ink cursor-pointer">
                <Upload className="w-4 h-4 text-ink-muted" />
                <span>Upload .pgn</span>
                <input
                  type="file"
                  accept=".pgn"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-sm font-medium text-ink-secondary"
              >
                <Sparkles className="w-4 h-4 text-accent" />
                <span>Load Sample Game</span>
              </button>
            </div>
          </div>
        )}

        {source === 'fen' && (
          <div className="space-y-3">
            <input
              type="text"
              value={fenInput}
              onChange={(e) => setFenInput(e.target.value)}
              placeholder="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
              className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink font-mono placeholder:text-ink-muted focus:outline-none focus:border-accent"
            />
            <button
              type="button"
              onClick={handleLoadFen}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-sm font-semibold transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>Load FEN Position</span>
            </button>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-sm text-danger flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-3 rounded-xl bg-surface-selected border border-accent/40 text-sm text-ink flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

          {importReport && (
          <div className="p-3 rounded-xl bg-surface-subtle border border-edge text-xs text-ink-secondary space-y-1">
            <div className="font-semibold text-ink">
              {importReport.source} summary: {importReport.retrieved} retrieved ·{' '}
              {importReport.newlySaved} new · {importReport.duplicates} already saved ·{' '}
              {importReport.failed} failed
            </div>
            {importReport.notes.length > 0 && (
              <ul className="space-y-0.5 text-ink-muted">
                {importReport.notes.map((n, idx) => {
                  const match = n.match(/^(Game #\d+:)\s*(.*)$/);
                  return (
                    <li key={idx}>
                      {match ? (
                        <>
                          <strong className="text-ink-secondary">{match[1]}</strong> {match[2]}
                        </>
                      ) : (
                        n
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Preview Before Saving (CR-953 compliant) */}
      {pendingGames.length > 0 && (
        <section
          data-testid="pending-pgn-preview"
          className="bg-surface border border-edge rounded-2xl p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink flex flex-wrap items-center gap-2">
                <span>Preview (Not Yet Saved) — {pendingGames.length} parsed</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-surface-subtle border border-edge text-ink-secondary tabular-nums">
                  Selected: {selectedPendingIds.size}/{pendingGames.length}
                </span>
              </h2>
              <p className="text-xs text-ink-muted">
                Preview only — nothing is written to IndexedDB until you confirm below.
                {duplicatePreviewCount > 0 && ` (${duplicatePreviewCount} already saved)`}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedPendingIds(new Set())}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-edge text-xs text-ink-secondary hover:text-ink"
              >
                <span>Clear Selection</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingGames([]);
                  setSelectedPendingIds(new Set());
                  setPastedDuplicateNote(null);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg border border-edge text-xs text-ink-secondary hover:text-ink"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Cancel Preview</span>
              </button>
            </div>
          </div>

          {pastedDuplicateNote && (
            <div className="text-xs text-ink-secondary bg-surface-subtle border border-edge rounded-lg px-3 py-2">
              {pastedDuplicateNote}
            </div>
          )}

          <div className="max-h-60 overflow-y-auto divide-y divide-edge border border-edge rounded-xl bg-app">
            {pendingGames.map((g) => {
              const checked = selectedPendingIds.has(g.id);
              return (
                <label
                  key={g.id}
                  className="flex items-center gap-3 px-3 py-2.5 min-h-[44px] cursor-pointer hover:bg-surface-hover"
                >
                  <input
                    type="checkbox"
                    aria-label={`${g.white} vs ${g.black}`}
                    checked={checked}
                    onChange={() => {
                      setSelectedPendingIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(g.id)) next.delete(g.id);
                        else next.add(g.id);
                        return next;
                      });
                    }}
                    className="w-4 h-4 accent-emerald-600 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-ink truncate">
                      {g.white} vs {g.black}
                    </div>
                    {(() => {
                      const om = previewOpeningMeta.get(g.id);
                      const openingLabel = om?.openingName
                        ? `${om.openingName}${om.eco ? ` (${om.eco})` : ''}`
                        : g.openingName ||
                          (openingDbStatus === 'loading' || openingDbStatus === 'idle'
                            ? 'Identifying opening…'
                            : '');
                      return (
                        <>
                          <div className="text-xs text-ink-muted truncate">
                            {g.result} · {g.timeControlDisplay || g.timeClass} · {g.plyCount} plies
                            {openingLabel ? ` · ${openingLabel}` : ''}
                          </div>
                          {om && om.matchedPlies > 0 && (
                            <div className="text-[11px] text-ink-secondary truncate mt-0.5 tabular-nums">
                              Recorded theory: {om.matchedPlies} plies ({om.whiteBookMoves}W / {om.blackBookMoves}B)
                              {om.firstOutsideMove ? ` · First unlisted: ${om.firstOutsideMove}` : ''}
                              {' · Engine analysis: Pending'}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={selectedPendingIds.size === 0}
              onClick={() => commitSelectedPending(false)}
              className="px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover disabled:opacity-40 text-sm font-semibold text-ink"
            >
              Import Selected ({selectedPendingIds.size})
            </button>
            <button
              type="button"
              disabled={selectedPendingIds.size === 0}
              onClick={() => commitSelectedPending(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-40 text-sm font-semibold text-accent-fg"
            >
              <Play className="w-4 h-4" />
              <span>Import &amp; Analyse Selected ({selectedPendingIds.size})</span>
            </button>
            {selectedPendingIds.size === 1 && (
              <button
                type="button"
                onClick={() => commitSelectedPending(true, 10)}
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface border border-edge hover:bg-surface-hover text-xs font-semibold text-ink-secondary"
              >
                Quick (d10)
              </button>
            )}
          </div>
        </section>
      )}

      {/* Current Retrieved / Just Imported Batch */}
      {retrievedGames.length > 0 && (
        <section className="bg-surface border border-edge rounded-2xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">
                {fetchedContext?.username
                  ? `Retrieved for ${fetchedContext.username} (${retrievedGames.length})`
                  : `Imported Games (${retrievedGames.length})`}
              </h2>
              <p className="text-xs text-ink-muted">
                Launch batch review directly with player identity preserved, or open an individual board.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleBatchRoute(retrievedGames.map((g) => g.id))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs sm:text-sm font-semibold"
              >
                <Play className="w-4 h-4" />
                <span>Analyse All Retrieved ({retrievedGames.length})</span>
              </button>
              {newlySavedIds.size > 0 && newlySavedIds.size < retrievedGames.length && (
                <button
                  type="button"
                  onClick={() => handleBatchRoute(Array.from(newlySavedIds))}
                  className="px-3 py-2 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-xs font-semibold text-ink"
                >
                  Analyse Newly Imported ({newlySavedIds.size})
                </button>
              )}
              {selectedRetrievedIds.size > 0 && selectedRetrievedIds.size < retrievedGames.length && (
                <button
                  type="button"
                  onClick={() => handleBatchRoute(Array.from(selectedRetrievedIds))}
                  className="px-3 py-2 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-xs font-semibold text-ink"
                >
                  Analyse Selected ({selectedRetrievedIds.size})
                </button>
              )}
            </div>
          </div>

          {/* Live Roster Preview using shared deriveBatchRoster */}
          <div
            className="rounded-xl bg-surface-subtle border border-edge px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs"
            data-testid="import-roster-preview"
          >
            <span className="font-semibold text-ink">
              Player:{' '}
              {retrievedRosterPreview.totalGames === 0
                ? 'None selected'
                : retrievedRosterPreview.focus
                ? retrievedRosterPreview.focus.username
                : fetchedContext?.username || 'Unresolved / Neutral'}
            </span>
            <span className="text-ink-secondary tabular-nums">
              Selected: <strong className="text-ink">{retrievedRosterPreview.totalGames}</strong>
            </span>
            <span className="text-ink-secondary tabular-nums">
              White/Black:{' '}
              <strong className="text-ink">
                {retrievedRosterPreview.whiteGames}W / {retrievedRosterPreview.blackGames}B
              </strong>
            </span>
            <span className="text-ink-secondary tabular-nums">
              Opponents: <strong className="text-ink">{retrievedRosterPreview.uniqueOpponentsCount}</strong> unique ·{' '}
              <strong className="text-ink">{retrievedRosterPreview.eligibleOpponents.length}</strong> repeated
            </span>
          </div>

          <div className="divide-y divide-edge border border-edge rounded-xl bg-app overflow-hidden">
            {visibleRetrievedGames.map((g) => {
              const res = resultsMap.get(g.id);
              const checked = selectedRetrievedIds.has(g.id);
              return (
                <div
                  key={g.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedRetrievedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(g.id)) next.delete(g.id);
                          else next.add(g.id);
                          return next;
                        })
                      }
                      aria-label={`Select ${g.white} vs ${g.black}`}
                      className="text-ink-muted hover:text-ink shrink-0"
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-accent" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink truncate">
                        {g.white} vs {g.black}
                      </div>
                      <div className="text-xs text-ink-muted truncate">
                        {g.result} · {g.timeControlDisplay || g.timeClass} · {g.date}
                        {res &&
                          ` · W ${AccuracyService.formatAccuracy(res.whiteAccuracy, '—')} / B ${AccuracyService.formatAccuracy(res.blackAccuracy, '—')}`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigate(buildReviewRoute(g.id))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </button>
                    {res ? (
                      <>
                        <button
                          type="button"
                          onClick={() => navigate(buildReportRoute(g.id))}
                          className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink"
                        >
                          <FileBarChart2 className="w-3.5 h-3.5" />
                          <span>Report</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              buildReviewRoute(g.id, { autoReview: true, forceReanalyse: true })
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg bg-surface border border-edge hover:bg-surface-hover text-xs font-medium text-ink-secondary"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reanalyse</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigate(buildReviewRoute(g.id, { autoReview: true }))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg bg-accent hover:bg-accent-hover text-accent-fg text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Analyse</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {retrievedGames.length > RETRIEVED_PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted pt-1">
              <span className="tabular-nums">
                Page {safeRetrievedPage} of {retrievedTotalPages} ({retrievedGames.length} retrieved,{' '}
                {selectedRetrievedIds.size} selected)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeRetrievedPage <= 1}
                  onClick={() => setRetrievedPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-lg border border-edge bg-surface-subtle hover:bg-surface-hover disabled:opacity-40 text-ink cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safeRetrievedPage >= retrievedTotalPages}
                  onClick={() => setRetrievedPage((p) => Math.min(retrievedTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded-lg border border-edge bg-surface-subtle hover:bg-surface-hover disabled:opacity-40 text-ink cursor-pointer"
                >
                  Next
                </button>
                <Link to="/library" className="text-accent font-medium hover:underline ml-1">
                  Library →
                </Link>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
