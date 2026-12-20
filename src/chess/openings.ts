import { Chess } from 'chess.js';
import type { OpeningMetadataCache } from '../types/chess';

export interface OpeningInfo {
  eco: string;
  name: string;
  moves: string;
}

/**
 * Compact graph node tuple from `openingGraph.json`:
 * `[positionKey, terminalRowIds, outgoingEdges]`
 * where each edge is `[uci, san, nextNodeIndex, exampleLineRowId]`.
 */
export type OpeningGraphEdge = [uci: string, san: string, nextNodeIndex: number, exampleLineRowId: number];
export type OpeningGraphNode = [positionKey: string, terminalRowIds: number[], outgoingEdges: OpeningGraphEdge[]];

export interface OpeningManifest {
  format: number;
  counts: {
    baseline_input: number;
    baseline_new: number;
    lichess_input: number;
    lichess_duplicate: number;
    lichess_new: number;
    extended_input: number;
    extended_new: number;
    extended_duplicate: number;
    lines: number;
    unique_names: number;
    eco_codes: number;
    named_positions: number;
    graph_positions_incl_start: number;
    legal_continuations: number;
    baseline_named_positions?: number;
    baseline_graph_positions_incl_start?: number;
    baseline_legal_continuations?: number;
    plies_replayed: number;
    max_plies: number;
    lines_over_20_plies: number;
    baseline_lines_over_20_plies?: number;
  };
  sourceTotals?: Record<string, number>;
  sourceCommits?: Record<string, string>;
  sha256?: Record<string, string>;
}

export type OpeningDatabaseLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface OpeningDatabaseState {
  status: OpeningDatabaseLoadStatus;
  error: string | null;
  manifest: OpeningManifest | null;
  loadTimeMs: number | null;
}

export interface OpeningContinuationOption {
  uci: string;
  move: string;
  name: string;
  eco: string;
  exampleLineRowId: number;
  nextNodeIndex: number;
}

export interface OpeningDeviation {
  ply: number;
  moveNumber: number;
  side: 'w' | 'b';
  playedMove: string;
  theoreticalMove: string;
  preMoveFen?: string;
  continuation: string[];
  alternatives: OpeningContinuationOption[];
}

export interface OpeningLineTrace {
  available: boolean;
  startKind: 'standard' | 'custom';
  matchedPlies: number;
  whiteMatchedPlies: number;
  blackMatchedPlies: number;
  totalPliesPlayed: number;
  inCoverageAtEnd: boolean;
  stopReason: 'unlisted-move' | 'coverage-ended' | 'game-ended' | 'custom-start' | 'unavailable';
  lastReachedOpening: (OpeningInfo & { ply: number; alternateNames: string[] }) | null;
  firstOutside: {
    ply: number;
    moveNumber: number;
    side: 'w' | 'b';
    san: string;
    uci: string;
    preMoveFen: string;
    recordedAlternatives: OpeningContinuationOption[];
  } | null;
  reentryAtPly: number | null;
  terminalNodeEdges: OpeningContinuationOption[];
  finalPositionInGraph: boolean;
  finalPositionUnnamed: boolean;
  membershipByPly: boolean[];
}

export interface OpeningAnalysisResult {
  opening: OpeningInfo;
  alternateNames: string[];
  matchedPlies: number;
  whiteMatchedPlies: number;
  blackMatchedPlies: number;
  totalTheoryPlies: number;
  isInTheory: boolean;
  stopReason: OpeningLineTrace['stopReason'];
  reentryAtPly: number | null;
  deviation?: OpeningDeviation;
  candidateContinuations: {
    move: string;
    uci?: string;
    openingName: string;
    eco: string;
    exampleLineRowId?: number;
  }[];
  allContinuationCount: number;
}

export const STANDARD_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const STANDARD_START_KEY = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
export const OPENING_DATABASE_VERSION = 'phase11_2-12724';
export const MOVE_SEQUENCE_VERSION = 'v2-fen4-uci';

export function splitOpeningName(fullName: string): { family: string; variation?: string } {
  const clean = (fullName || '').trim();
  if (!clean) return { family: 'Unclassified' };
  const idx = clean.indexOf(':');
  if (idx === -1) return { family: clean };
  const family = clean.slice(0, idx).trim();
  const variation = clean.slice(idx + 1).trim();
  return variation ? { family, variation } : { family };
}

export function formatPlayedMoveNotation(moveNumber: number, turn: 'w' | 'b', san: string): string {
  return turn === 'w' ? `${moveNumber}. ${san}` : `${moveNumber}... ${san}`;
}

/**
 * Strips move counters from a canonical FEN string while preserving placement,
 * active colour, castling rights, and en passant square.
 */
export function normalizeOpeningFenKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

/**
 * Canonicalizes an arbitrary FEN string via chess.js so en passant targets
 * reflect only legally capturable en passant squares.
 */
export function canonicalizeOpeningFenKey(fen: string): string {
  try {
    const c = new Chess(fen);
    return normalizeOpeningFenKey(c.fen());
  } catch {
    return normalizeOpeningFenKey(fen);
  }
}

/**
 * Normalizes PGN/SAN opening search queries (CR-961) so strings containing move numbers
 * like `"1. e4 e5 2. Nf3 Nc6 3. Bb5"`, `"1.e4 e5"`, or `"1... c5"` match `"e4 e5 Nf3 Nc6 Bb5"`.
 */
export function normalizeOpeningSearchMoves(rawQuery: string): string {
  return rawQuery
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\r\n]*/g, ' ')
    .replace(/\$\d+/g, ' ')
    .replace(/\b\d+\.{1,3}/g, ' ')
    .replace(/(\d+)\.+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// ── Shared Memoized Runtime Store ────────────────────────────────────────────

let entriesStore: OpeningInfo[] = [];
let graphStore: OpeningGraphNode[] = [];
let manifestStore: OpeningManifest | null = null;
let positionIndex = new Map<string, number>();
let exactMovesMap = new Map<string, number>(); // normalized SAN sequence -> rowId
let normalizedSearchIndex: Array<{ rowId: number; nameLower: string; ecoLower: string; movesLower: string }> = [];

let loadStatus: OpeningDatabaseLoadStatus = 'idle';
let loadError: string | null = null;
let loadTimeMs: number | null = null;
let inFlightLoad: Promise<OpeningDatabaseState> | null = null;

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber failures
    }
  }
}

export function subscribeOpeningDatabase(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getOpeningDatabaseState(): OpeningDatabaseState {
  return {
    status: loadStatus,
    error: loadError,
    manifest: manifestStore,
    loadTimeMs,
  };
}

/**
 * Hydrates the shared opening store from pre-validated paired JSON payloads.
 * Performs zero full-line replay — only O(V + L) map indexing.
 */
export function hydrateOpeningDatabase(
  lines: OpeningInfo[],
  graph: OpeningGraphNode[],
  manifest: OpeningManifest,
  elapsedMs?: number
): OpeningDatabaseState {
  if (!Array.isArray(lines) || !Array.isArray(graph) || !manifest?.counts) {
    throw new Error('Opening database payload is malformed.');
  }
  if (lines.length !== manifest.counts.lines) {
    throw new Error(
      `Opening catalogue mismatch: expected ${manifest.counts.lines} lines, received ${lines.length}.`
    );
  }
  if (graph.length !== manifest.counts.graph_positions_incl_start) {
    throw new Error(
      `Opening graph mismatch: expected ${manifest.counts.graph_positions_incl_start} positions, received ${graph.length}.`
    );
  }

  const nextPosIndex = new Map<string, number>();
  for (let i = 0; i < graph.length; i++) {
    nextPosIndex.set(graph[i][0], i);
  }

  const nextMovesMap = new Map<string, number>();
  const nextSearch: Array<{ rowId: number; nameLower: string; ecoLower: string; movesLower: string }> =
    new Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i];
    if (!nextMovesMap.has(row.moves)) {
      nextMovesMap.set(row.moves, i);
    }
    nextSearch[i] = {
      rowId: i,
      nameLower: row.name.toLowerCase(),
      ecoLower: row.eco.toLowerCase(),
      movesLower: row.moves.toLowerCase(),
    };
  }

  entriesStore = lines;
  graphStore = graph;
  manifestStore = manifest;
  positionIndex = nextPosIndex;
  exactMovesMap = nextMovesMap;
  normalizedSearchIndex = nextSearch;
  loadStatus = 'ready';
  loadError = null;
  loadTimeMs = typeof elapsedMs === 'number' ? Math.round(elapsedMs * 10) / 10 : null;
  notifyListeners();
  return getOpeningDatabaseState();
}

function getBaseAssetUrl(): string {
  // Relative `./openings/` works across Vite dev, preview, and GitHub Pages `/Chess-Review/`
  return './openings/';
}

/**
 * Shared, memoized, versioned lazy loader for the paired opening catalogue & graph.
 * Safe to call concurrently from multiple pages; retries cleanly after a transient failure.
 */
export async function loadOpeningDatabase(): Promise<OpeningDatabaseState> {
  if (loadStatus === 'ready' && entriesStore.length > 0 && graphStore.length > 0) {
    return getOpeningDatabaseState();
  }
  if (inFlightLoad) {
    return inFlightLoad;
  }

  loadStatus = 'loading';
  loadError = null;
  notifyListeners();

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const base = getBaseAssetUrl();

  inFlightLoad = (async () => {
    try {
      const [manifestRes, linesRes, graphRes] = await Promise.all([
        fetch(`${base}manifest.json`),
        fetch(`${base}openingsData.json`),
        fetch(`${base}openingGraph.json`),
      ]);
      if (!manifestRes.ok || !linesRes.ok || !graphRes.ok) {
        const failed = [
          !manifestRes.ok ? `manifest (${manifestRes.status})` : null,
          !linesRes.ok ? `openingsData (${linesRes.status})` : null,
          !graphRes.ok ? `openingGraph (${graphRes.status})` : null,
        ]
          .filter(Boolean)
          .join(', ');
        throw new Error(`Failed to load opening assets: ${failed}`);
      }

      const [manifest, lines, graph] = await Promise.all([
        manifestRes.json() as Promise<OpeningManifest>,
        linesRes.json() as Promise<OpeningInfo[]>,
        graphRes.json() as Promise<OpeningGraphNode[]>,
      ]);

      const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return hydrateOpeningDatabase(lines, graph, manifest, endedAt - startedAt);
    } catch (err: unknown) {
      loadStatus = 'error';
      loadError = err instanceof Error ? err.message : 'Opening database unavailable';
      notifyListeners();
      return getOpeningDatabaseState();
    } finally {
      inFlightLoad = null;
    }
  })();

  return inFlightLoad;
}

export async function retryOpeningDatabaseLoad(): Promise<OpeningDatabaseState> {
  if (loadStatus === 'error') {
    loadStatus = 'idle';
    loadError = null;
  }
  return loadOpeningDatabase();
}

export function isOpeningDatabaseReady(): boolean {
  return loadStatus === 'ready' && entriesStore.length > 0 && graphStore.length > 0;
}

export function getOpeningCatalogEntries(): readonly OpeningInfo[] {
  return entriesStore;
}

export function getOpeningByRowId(rowId: number): OpeningInfo | undefined {
  return entriesStore[rowId];
}

export function getOpeningDatabaseMetadata() {
  const counts = manifestStore?.counts;
  return {
    status: loadStatus,
    isLoaded: isOpeningDatabaseReady(),
    error: loadError,
    totalEntries: counts?.lines ?? entriesStore.length,
    uniqueEcoCodes: counts?.eco_codes ?? (entriesStore.length > 0 ? new Set(entriesStore.map((o) => o.eco)).size : 0),
    uniqueNames: counts?.unique_names ?? (entriesStore.length > 0 ? new Set(entriesStore.map((o) => o.name)).size : 0),
    namedPositions: counts?.named_positions ?? 0,
    graphPositions: counts?.graph_positions_incl_start ?? graphStore.length,
    legalContinuations: counts?.legal_continuations ?? 0,
    pliesReplayed: counts?.plies_replayed ?? 0,
    maxPlies: counts?.max_plies ?? 0,
    linesOver20Plies: counts?.lines_over_20_plies ?? 0,
    sourceName:
      'Combined local catalogue: Chess Review baseline (Lichess CC0) + lichess-org/chess-openings (CC0) + JeffML/eco.json (MIT)',
    sourceCommits: manifestStore?.sourceCommits ?? {},
    sourceTotals: manifestStore?.sourceTotals ?? {},
    loadTimeMs,
    indexedByTransposition: true,
    noticesUrl: `${getBaseAssetUrl()}NOTICES.md`,
    licenseUrl: `${getBaseAssetUrl()}LICENSE-eco.txt`,
  };
}

// ── Graph Helpers ────────────────────────────────────────────────────────────

function mapEdgesToOptions(edges: OpeningGraphEdge[]): OpeningContinuationOption[] {
  return edges.map(([uci, san, nextNodeIndex, exampleLineRowId]) => {
    const line = entriesStore[exampleLineRowId];
    return {
      uci,
      move: san,
      name: line?.name || '',
      eco: line?.eco || '',
      exampleLineRowId,
      nextNodeIndex,
    };
  });
}

function getNodeByKey(key: string): { index: number; node: OpeningGraphNode } | null {
  const idx = positionIndex.get(key);
  if (idx === undefined) return null;
  const node = graphStore[idx];
  return node ? { index: idx, node } : null;
}

function getOpeningFromTerminalIds(
  terminalIds: number[]
): { primary: OpeningInfo; alternateNames: string[] } | null {
  if (!terminalIds || terminalIds.length === 0) return null;
  const primary = entriesStore[terminalIds[0]];
  if (!primary) return null;
  const seen = new Set<string>([primary.name]);
  const alternateNames: string[] = [];
  for (let i = 1; i < terminalIds.length; i++) {
    const alt = entriesStore[terminalIds[i]];
    if (alt && !seen.has(alt.name)) {
      seen.add(alt.name);
      alternateNames.push(alt.name);
    }
  }
  return { primary, alternateNames };
}

export function lookupOpeningByFen(fen: string): OpeningInfo | undefined {
  if (!isOpeningDatabaseReady() || !fen) return undefined;
  const key = canonicalizeOpeningFenKey(fen);
  const found = getNodeByKey(key);
  if (!found) return undefined;
  const resolved = getOpeningFromTerminalIds(found.node[1]);
  return resolved?.primary;
}

export function getTranspositionContinuations(fen: string): OpeningContinuationOption[] {
  if (!isOpeningDatabaseReady() || !fen) return [];
  const key = canonicalizeOpeningFenKey(fen);
  const found = getNodeByKey(key);
  if (!found) return [];
  return mapEdgesToOptions(found.node[2]);
}

/**
 * Searches across the ENTIRE loaded catalogue (including entries well past row 80).
 * Supports name, ECO code, raw SAN, and numbered PGN move sequences.
 */
export function searchOpenings(
  rawQuery: string,
  options?: { ecoPrefix?: string; limit?: number; offset?: number }
): { items: Array<OpeningInfo & { rowId: number }>; totalMatches: number } {
  if (!isOpeningDatabaseReady()) {
    return { items: [], totalMatches: 0 };
  }
  const qRaw = (rawQuery || '').trim().toLowerCase();
  const qMoves = normalizeOpeningSearchMoves(rawQuery || '');
  const ecoPrefix = (options?.ecoPrefix || '').trim().toLowerCase();
  const offset = Math.max(0, options?.offset ?? 0);
  const limit = Math.max(1, options?.limit ?? 80);

  const matched: Array<OpeningInfo & { rowId: number }> = [];
  let totalMatches = 0;

  for (let i = 0; i < normalizedSearchIndex.length; i++) {
    const idx = normalizedSearchIndex[i];
    if (ecoPrefix && !idx.ecoLower.startsWith(ecoPrefix)) continue;

    if (qRaw) {
      const nameHit = idx.nameLower.includes(qRaw);
      const ecoHit = idx.ecoLower.includes(qRaw);
      const movesHit = Boolean(qMoves) && idx.movesLower.includes(qMoves);
      if (!nameHit && !ecoHit && !movesHit) continue;
    }

    totalMatches++;
    if (totalMatches > offset && matched.length < limit) {
      matched.push({ ...entriesStore[idx.rowId], rowId: idx.rowId });
    }
  }

  return { items: matched, totalMatches };
}

/**
 * Traces a sequence of played SAN moves against the prebuilt opening graph.
 * Uses canonical pre-move position + legal UCI edge matching with NO ply cutoff.
 * Distinguishes:
 * - initial uninterrupted streak (`matchedPlies`, split by side)
 * - first unlisted move or coverage end (`stopReason`, `firstOutside`)
 * - later transposition back into the graph (`reentryAtPly`, kept separate from initial streak)
 * - custom starts / Black-to-move FENs (never fabricates earlier book depth)
 */
export function traceOpeningLine(
  movesSan: string[],
  options?: { startFen?: string }
): OpeningLineTrace {
  const startFen = options?.startFen?.trim() || STANDARD_START_FEN;
  const startKey = canonicalizeOpeningFenKey(startFen);
  const isStandardStart = startKey === STANDARD_START_KEY;

  if (!isOpeningDatabaseReady()) {
    return {
      available: false,
      startKind: isStandardStart ? 'standard' : 'custom',
      matchedPlies: 0,
      whiteMatchedPlies: 0,
      blackMatchedPlies: 0,
      totalPliesPlayed: movesSan?.length || 0,
      inCoverageAtEnd: false,
      stopReason: 'unavailable',
      lastReachedOpening: null,
      firstOutside: null,
      reentryAtPly: null,
      terminalNodeEdges: [],
      finalPositionInGraph: false,
      finalPositionUnnamed: false,
      membershipByPly: (movesSan || []).map(() => false),
    };
  }

  if (!isStandardStart) {
    return {
      available: true,
      startKind: 'custom',
      matchedPlies: 0,
      whiteMatchedPlies: 0,
      blackMatchedPlies: 0,
      totalPliesPlayed: movesSan?.length || 0,
      inCoverageAtEnd: false,
      stopReason: 'custom-start',
      lastReachedOpening: null,
      firstOutside: null,
      reentryAtPly: null,
      terminalNodeEdges: [],
      finalPositionInGraph: positionIndex.has(startKey),
      finalPositionUnnamed: (() => {
        const node = getNodeByKey(startKey);
        return Boolean(node && node.node[1].length === 0);
      })(),
      membershipByPly: (movesSan || []).map(() => false),
    };
  }

  const game = new Chess();
  let currentNodeIdx: number | undefined = 0;
  let exited = false;
  let matchedPlies = 0;
  let whiteMatchedPlies = 0;
  let blackMatchedPlies = 0;
  let firstOutside: OpeningLineTrace['firstOutside'] = null;
  let reentryAtPly: number | null = null;
  let lastReachedOpening: OpeningLineTrace['lastReachedOpening'] = null;
  let stopReason: OpeningLineTrace['stopReason'] = 'game-ended';
  const membershipByPly: boolean[] = [];

  for (let i = 0; i < (movesSan || []).length; i++) {
    const token = movesSan[i];
    const preMoveFen = game.fen();
    const preMoveNode: OpeningGraphNode | undefined =
      currentNodeIdx !== undefined ? graphStore[currentNodeIdx] : undefined;
    const preMoveEdges: OpeningGraphEdge[] = preMoveNode ? preMoveNode[2] : [];

    let moveObj;
    try {
      moveObj = game.move(token, { strict: false });
    } catch {
      break;
    }
    if (!moveObj) break;

    const uci = moveObj.from + moveObj.to + (moveObj.promotion || '');
    const ply = i + 1;
    const moveNumber = Math.floor(i / 2) + 1;
    const side = moveObj.color;
    const postKey = normalizeOpeningFenKey(game.fen());
    const postNodeIdx = positionIndex.get(postKey);

    const matchedEdge = preMoveEdges.find((e) => e[0] === uci);
    membershipByPly.push(Boolean(matchedEdge));

    if (!exited) {
      if (matchedEdge) {
        matchedPlies = ply;
        if (side === 'w') whiteMatchedPlies++;
        else blackMatchedPlies++;

        const nextIdx = matchedEdge[2];
        const nextNode = graphStore[nextIdx];
        if (nextNode) {
          const resolved = getOpeningFromTerminalIds(nextNode[1]);
          if (resolved) {
            lastReachedOpening = {
              ...resolved.primary,
              ply,
              alternateNames: resolved.alternateNames,
            };
          }
        }
        currentNodeIdx = nextIdx;
      } else {
        exited = true;
        stopReason = preMoveEdges.length === 0 ? 'coverage-ended' : 'unlisted-move';
        firstOutside = {
          ply,
          moveNumber,
          side,
          san: moveObj.san,
          uci,
          preMoveFen,
          recordedAlternatives: mapEdgesToOptions(preMoveEdges),
        };
        currentNodeIdx = postNodeIdx;
        if (postNodeIdx !== undefined) {
          reentryAtPly = ply;
          const postNode = graphStore[postNodeIdx];
          if (postNode) {
            const resolved = getOpeningFromTerminalIds(postNode[1]);
            if (resolved) {
              lastReachedOpening = {
                ...resolved.primary,
                ply,
                alternateNames: resolved.alternateNames,
              };
            }
          }
        }
      }
    } else {
      currentNodeIdx = postNodeIdx;
      if (reentryAtPly === null && postNodeIdx !== undefined) {
        reentryAtPly = ply;
      }
      if (postNodeIdx !== undefined) {
        const postNode = graphStore[postNodeIdx];
        if (postNode) {
          const resolved = getOpeningFromTerminalIds(postNode[1]);
          if (resolved) {
            lastReachedOpening = {
              ...resolved.primary,
              ply,
              alternateNames: resolved.alternateNames,
            };
          }
        }
      }
    }
  }

  const finalNode = currentNodeIdx !== undefined ? graphStore[currentNodeIdx] : undefined;
  const terminalNodeEdges = finalNode ? mapEdgesToOptions(finalNode[2]) : [];
  const finalPositionInGraph = currentNodeIdx !== undefined;
  const finalPositionUnnamed = Boolean(finalNode && finalNode[1].length === 0);

  return {
    available: true,
    startKind: 'standard',
    matchedPlies,
    whiteMatchedPlies,
    blackMatchedPlies,
    totalPliesPlayed: membershipByPly.length,
    inCoverageAtEnd: !exited,
    stopReason,
    lastReachedOpening,
    firstOutside,
    reentryAtPly,
    terminalNodeEdges,
    finalPositionInGraph,
    finalPositionUnnamed,
    membershipByPly,
  };
}

/**
 * O(N) opening graph trace directly from ALREADY PARSED moves (`fenBefore`, `fenAfter`, `uci`, `san`, `turn`, `ply`).
 * Performs ZERO `new Chess()` instantiations and ZERO quadratic prefix replays!
 */
export function traceOpeningFromParsedMoves(
  moves: Array<{
    ply: number;
    san: string;
    uci: string;
    turn: 'w' | 'b';
    fenBefore: string;
    fenAfter: string;
  }>,
  options?: { startFen?: string }
): OpeningLineTrace {
  const startFen =
    options?.startFen?.trim() ||
    (moves.length > 0 ? moves[0].fenBefore : STANDARD_START_FEN);
  const startKey = normalizeOpeningFenKey(startFen);
  const isStandardStart = startKey === STANDARD_START_KEY;

  if (!isOpeningDatabaseReady()) {
    return {
      available: false,
      startKind: isStandardStart ? 'standard' : 'custom',
      matchedPlies: 0,
      whiteMatchedPlies: 0,
      blackMatchedPlies: 0,
      totalPliesPlayed: moves.length,
      inCoverageAtEnd: false,
      stopReason: 'unavailable',
      lastReachedOpening: null,
      firstOutside: null,
      reentryAtPly: null,
      terminalNodeEdges: [],
      finalPositionInGraph: false,
      finalPositionUnnamed: false,
      membershipByPly: moves.map(() => false),
    };
  }

  if (!isStandardStart) {
    const startNode = getNodeByKey(startKey);
    return {
      available: true,
      startKind: 'custom',
      matchedPlies: 0,
      whiteMatchedPlies: 0,
      blackMatchedPlies: 0,
      totalPliesPlayed: moves.length,
      inCoverageAtEnd: false,
      stopReason: 'custom-start',
      lastReachedOpening: null,
      firstOutside: null,
      reentryAtPly: null,
      terminalNodeEdges: [],
      finalPositionInGraph: Boolean(startNode),
      finalPositionUnnamed: Boolean(startNode && startNode.node[1].length === 0),
      membershipByPly: moves.map(() => false),
    };
  }

  let currentNodeIdx: number | undefined = positionIndex.get(STANDARD_START_KEY) ?? 0;
  let exited = false;
  let matchedPlies = 0;
  let whiteMatchedPlies = 0;
  let blackMatchedPlies = 0;
  let firstOutside: OpeningLineTrace['firstOutside'] = null;
  let reentryAtPly: number | null = null;
  let lastReachedOpening: OpeningLineTrace['lastReachedOpening'] = null;
  let stopReason: OpeningLineTrace['stopReason'] = 'game-ended';
  const membershipByPly: boolean[] = new Array(moves.length);

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const preMoveNode: OpeningGraphNode | undefined =
      currentNodeIdx !== undefined ? graphStore[currentNodeIdx] : undefined;
    const preMoveEdges: OpeningGraphEdge[] = preMoveNode ? preMoveNode[2] : [];
    const matchedEdge = preMoveEdges.find((e) => e[0] === move.uci);

    membershipByPly[i] = Boolean(matchedEdge);

    const postKey = normalizeOpeningFenKey(move.fenAfter);
    const postNodeIdx = positionIndex.get(postKey);
    const ply = i + 1;
    const moveNumber = Math.floor(i / 2) + 1;

    if (!exited) {
      if (matchedEdge) {
        matchedPlies = ply;
        if (move.turn === 'w') whiteMatchedPlies++;
        else blackMatchedPlies++;

        const nextIdx = matchedEdge[2];
        const nextNode = graphStore[nextIdx];
        if (nextNode) {
          const resolved = getOpeningFromTerminalIds(nextNode[1]);
          if (resolved) {
            lastReachedOpening = {
              ...resolved.primary,
              ply,
              alternateNames: resolved.alternateNames,
            };
          }
        }
        currentNodeIdx = nextIdx;
      } else {
        exited = true;
        stopReason = preMoveEdges.length === 0 ? 'coverage-ended' : 'unlisted-move';
        firstOutside = {
          ply,
          moveNumber,
          side: move.turn,
          san: move.san,
          uci: move.uci,
          preMoveFen: move.fenBefore,
          recordedAlternatives: mapEdgesToOptions(preMoveEdges),
        };
        currentNodeIdx = postNodeIdx;
        if (postNodeIdx !== undefined) {
          reentryAtPly = ply;
          const postNode = graphStore[postNodeIdx];
          if (postNode) {
            const resolved = getOpeningFromTerminalIds(postNode[1]);
            if (resolved) {
              lastReachedOpening = {
                ...resolved.primary,
                ply,
                alternateNames: resolved.alternateNames,
              };
            }
          }
        }
      }
    } else {
      currentNodeIdx = postNodeIdx;
      if (reentryAtPly === null && postNodeIdx !== undefined) {
        reentryAtPly = ply;
      }
      if (postNodeIdx !== undefined) {
        const postNode = graphStore[postNodeIdx];
        if (postNode) {
          const resolved = getOpeningFromTerminalIds(postNode[1]);
          if (resolved) {
            lastReachedOpening = {
              ...resolved.primary,
              ply,
              alternateNames: resolved.alternateNames,
            };
          }
        }
      }
    }
  }

  const finalNode = currentNodeIdx !== undefined ? graphStore[currentNodeIdx] : undefined;
  return {
    available: true,
    startKind: 'standard',
    matchedPlies,
    whiteMatchedPlies,
    blackMatchedPlies,
    totalPliesPlayed: moves.length,
    inCoverageAtEnd: !exited,
    stopReason,
    lastReachedOpening,
    firstOutside,
    reentryAtPly,
    terminalNodeEdges: finalNode ? mapEdgesToOptions(finalNode[2]) : [],
    finalPositionInGraph: currentNodeIdx !== undefined,
    finalPositionUnnamed: Boolean(finalNode && finalNode[1].length === 0),
    membershipByPly,
  };
}

/**
 * Builds a persistent, versioned OpeningMetadataCache record from a completed trace.
 * Never returns fabricated names when the database was not yet ready.
 */
export function buildOpeningMetadataCache(
  trace: OpeningLineTrace,
  initialFen: string
): OpeningMetadataCache | null {
  if (!trace.available) return null;
  const fullName = trace.lastReachedOpening?.name || '';
  const { family, variation } = splitOpeningName(fullName);
  return {
    openingName: fullName,
    openingFamily: fullName ? family : '',
    variation,
    eco: trace.lastReachedOpening?.eco || '',
    matchedPlies: trace.matchedPlies,
    whiteBookMoves: trace.whiteMatchedPlies,
    blackBookMoves: trace.blackMatchedPlies,
    firstOutsidePly: trace.firstOutside?.ply ?? null,
    firstOutsideMove: trace.firstOutside
      ? formatPlayedMoveNotation(
          trace.firstOutside.moveNumber,
          trace.firstOutside.side,
          trace.firstOutside.san
        )
      : null,
    firstOutsideSide: trace.firstOutside?.side ?? null,
    reentryAtPly: trace.reentryAtPly,
    coverageEndReason: trace.stopReason,
    membershipByPly: trace.membershipByPly,
    openingDatabaseVersion: OPENING_DATABASE_VERSION,
    moveSequenceVersion: MOVE_SEQUENCE_VERSION,
    initialFenKey: normalizeOpeningFenKey(initialFen || STANDARD_START_FEN),
    plyCount: trace.totalPliesPlayed,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Looks up the most specific opening matching the played moves sequence.
 * Precedence:
 * 1. Exact played sequence match.
 * 2. Matching terminal board position (transposition).
 * 3. Most recent actually reached named position along the played sequence.
 * Never promotes a future variation just because it shares a prefix.
 */
export function lookupOpening(movesSan: string[], currentFen?: string): OpeningInfo | undefined {
  if (!isOpeningDatabaseReady()) return undefined;

  if (movesSan && movesSan.length > 0) {
    const exactId = exactMovesMap.get(movesSan.join(' '));
    if (exactId !== undefined) {
      return entriesStore[exactId];
    }
  }

  if (currentFen) {
    const byFen = lookupOpeningByFen(currentFen);
    if (byFen) {
      return byFen;
    }
  }

  if (movesSan && movesSan.length > 0) {
    const trace = traceOpeningLine(movesSan);
    if (trace.lastReachedOpening) {
      return {
        eco: trace.lastReachedOpening.eco,
        name: trace.lastReachedOpening.name,
        moves: trace.lastReachedOpening.moves,
      };
    }
  }

  return undefined;
}

/**
 * Checks whether the final move in `movesSan` matches a recorded graph edge from
 * the preceding canonical position (NO ply 20/24 artificial cutoff).
 */
export function isOpeningBookMove(movesSan: string[], startFen?: string): boolean {
  if (!isOpeningDatabaseReady() || !movesSan || movesSan.length === 0) return false;
  const trace = traceOpeningLine(movesSan, startFen ? { startFen } : undefined);
  return trace.membershipByPly.length === movesSan.length && trace.membershipByPly[movesSan.length - 1] === true;
}

/**
 * Performs complete graph-backed opening analysis on a sequence of moves.
 */
export function analyzeOpening(
  movesSan: string[],
  currentFen?: string,
  options?: { startFen?: string }
): OpeningAnalysisResult | undefined {
  if (!isOpeningDatabaseReady()) return undefined;
  if ((!movesSan || movesSan.length === 0) && !currentFen) return undefined;

  if (!movesSan || movesSan.length === 0) {
    if (!currentFen) return undefined;
    const byFen = lookupOpeningByFen(currentFen);
    if (!byFen) return undefined;
    const allConts = getTranspositionContinuations(currentFen);
    return {
      opening: byFen,
      alternateNames: [],
      matchedPlies: 0,
      whiteMatchedPlies: 0,
      blackMatchedPlies: 0,
      totalTheoryPlies: byFen.moves.split(' ').filter(Boolean).length,
      isInTheory: true,
      stopReason: 'custom-start',
      reentryAtPly: null,
      candidateContinuations: allConts.map((c) => ({
        move: c.move,
        uci: c.uci,
        openingName: c.name,
        eco: c.eco,
        exampleLineRowId: c.exampleLineRowId,
      })),
      allContinuationCount: allConts.length,
    };
  }

  const trace = traceOpeningLine(movesSan, options?.startFen ? { startFen: options.startFen } : undefined);
  const exactId = exactMovesMap.get(movesSan.join(' '));
  let primaryOpening: OpeningInfo | undefined = exactId !== undefined ? entriesStore[exactId] : undefined;
  let alternateNames: string[] = [];

  if (!primaryOpening && currentFen) {
    const found = getNodeByKey(canonicalizeOpeningFenKey(currentFen));
    if (found) {
      const resolved = getOpeningFromTerminalIds(found.node[1]);
      if (resolved) {
        primaryOpening = resolved.primary;
        alternateNames = resolved.alternateNames;
      }
    }
  }

  if (!primaryOpening && trace.lastReachedOpening) {
    primaryOpening = {
      eco: trace.lastReachedOpening.eco,
      name: trace.lastReachedOpening.name,
      moves: trace.lastReachedOpening.moves,
    };
    alternateNames = trace.lastReachedOpening.alternateNames;
  }

  if (!primaryOpening) {
    return undefined;
  }

  let deviation: OpeningDeviation | undefined;
  if (trace.firstOutside && trace.firstOutside.recordedAlternatives.length > 0) {
    const alt = trace.firstOutside.recordedAlternatives[0];
    const lineMoves = entriesStore[alt.exampleLineRowId]?.moves.split(' ').filter(Boolean) || [];
    const suffix = lineMoves.slice(trace.firstOutside.ply - 1);
    deviation = {
      ply: trace.firstOutside.ply,
      moveNumber: trace.firstOutside.moveNumber,
      side: trace.firstOutside.side,
      playedMove: trace.firstOutside.san,
      theoreticalMove: alt.move,
      preMoveFen: trace.firstOutside.preMoveFen,
      continuation: suffix.length > 0 ? suffix : [alt.move],
      alternatives: trace.firstOutside.recordedAlternatives,
    };
  }

  const allConts =
    trace.terminalNodeEdges.length > 0
      ? trace.terminalNodeEdges
      : currentFen
      ? getTranspositionContinuations(currentFen)
      : [];

  return {
    opening: primaryOpening,
    alternateNames,
    matchedPlies: trace.matchedPlies,
    whiteMatchedPlies: trace.whiteMatchedPlies,
    blackMatchedPlies: trace.blackMatchedPlies,
    totalTheoryPlies: primaryOpening.moves.split(' ').filter(Boolean).length,
    isInTheory: trace.inCoverageAtEnd,
    stopReason: trace.stopReason,
    reentryAtPly: trace.reentryAtPly,
    deviation,
    candidateContinuations: allConts.map((c) => ({
      move: c.move,
      uci: c.uci,
      openingName: c.name,
      eco: c.eco,
      exampleLineRowId: c.exampleLineRowId,
    })),
    allContinuationCount: allConts.length,
  };
}

/**
 * Returns ALL recorded legal continuations from the position reached by `movesSan`.
 */
export function getOpeningContinuations(
  movesSan: string[],
  limit?: number
): {
  move: string;
  uci: string;
  name: string;
  eco: string;
  exampleLineRowId: number;
}[] {
  if (!isOpeningDatabaseReady()) return [];
  const trace = traceOpeningLine(movesSan || []);
  const all = trace.terminalNodeEdges.map((e) => ({
    move: e.move,
    uci: e.uci,
    name: e.name,
    eco: e.eco,
    exampleLineRowId: e.exampleLineRowId,
  }));
  return typeof limit === 'number' && limit > 0 ? all.slice(0, limit) : all;
}

/**
 * Provides strategic principles and typical mistakes based on ECO code and opening name.
 */
export function getOpeningGuidance(eco?: string, name?: string): {
  plans: string[];
  typicalMistakes: string[];
} {
  const n = (name || '').toLowerCase();
  const code = (eco || 'A00').toUpperCase();

  if (n.includes('sicilian')) {
    return {
      plans: [
        'Control the d4/d5 central squares and fight for the half-open c-file as Black.',
        'White typically aims for kingside space, f4/e5 breaks, or opposite-side castling attacks.',
      ],
      typicalMistakes: [
        'Playing ...d5 prematurely before king safety or piece coordination is ready.',
        'Neglecting dark-square control around d6 and f7.',
      ],
    };
  }
  if (n.includes('italian') || n.includes('giuoco') || n.includes('ruy lopez') || code.startsWith('C')) {
    return {
      plans: [
        'Build a strong pawn center with c3 and d4 while routing the b1-knight via d2-f1-g3.',
        'Maintain tension in the center and target the f7/e5 weaknesses.',
      ],
      typicalMistakes: [
        'Allowing early ...Bg4 pins without timely h3 or Be2/Re1 preparation.',
        'Opening the center before completing kingside castling.',
      ],
    };
  }
  if (n.includes("queen's gambit") || n.includes('slav') || code.startsWith('D')) {
    return {
      plans: [
        "Challenge Black's d5 foothold with c4 and Nc3 while contesting the c-file.",
        'Black aims for timely ...c5 or ...e5 pawn breaks to free the light-squared bishop.',
      ],
      typicalMistakes: [
        'Trying to hold the c4-pawn at all costs with ...b5 when White can undermine with a4.',
        'Blocking the c-pawn behind Nc6 before challenging the center.',
      ],
    };
  }
  if (n.includes('indian') || code.startsWith('E') || n.includes("king's indian")) {
    return {
      plans: [
        'Fianchetto the bishop on g7/g2 to exert long-diagonal pressure on the center.',
        'Prepare dynamic pawn breaks (...e5 or ...c5) once minor pieces are mobilized.',
      ],
      typicalMistakes: [
        'Leaving the fianchettoed bishop passive or trading it without compensation.',
        'Overextending flank pawns before securing the king.',
      ],
    };
  }

  return {
    plans: [
      'Prioritize rapid minor-piece development, central control, and early castling.',
      'Connect rooks toward open or half-open central files.',
    ],
    typicalMistakes: [
      'Moving the same piece repeatedly in the opening without tactical justification.',
      'Grabbing flank pawns while neglecting king safety.',
    ],
  };
}
