import { Chess } from 'chess.js';
import { GameResult } from '../types/chess';
import { LiveBoard, LiveEvent, LiveRound } from '../types/playerIntelligence';
import { PgnParser } from '../chess/pgnParser';

export interface BroadcastDirectoryResponse {
  active: LiveEvent[];
  upcoming: LiveEvent[];
  completed: LiveEvent[];
  fetchedAt: string;
}

export interface LiveTvChannelGame {
  channel: string;
  gameId: string;
  username: string;
  rating: number;
  color: 'white' | 'black';
  url: string;
}

export interface LiveGameSnapshot {
  gameId: string;
  provider: 'lichess_game' | 'manual_pgn' | 'custom_pgn_feed' | 'lichess_broadcast';
  url?: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  whiteTitle?: string;
  blackTitle?: string;
  variant: string;
  speed: string;
  timeControl?: string;
  initialFen: string;
  movesSan: string[];
  movesUci: string[];
  fens: string[]; // length = movesSan.length + 1 (starting at initialFen)
  clocksWhiteSec: Array<number | undefined>;
  clocksBlackSec: Array<number | undefined>;
  currentWhiteClockSec?: number;
  currentBlackClockSec?: number;
  status: GameResult;
  statusText: string;
  openingName?: string;
  openingEco?: string;
  pgn: string;
}

export interface TablebaseInfo {
  available: boolean;
  category?: string;
  dtm?: number | null;
  dtz?: number | null;
  bestMoveSan?: string;
  bestMoveUci?: string;
  reason?: string;
}

function mapResultFromStatus(statusName?: string, winner?: string): GameResult {
  if (winner === 'white') return '1-0';
  if (winner === 'black') return '0-1';
  if (statusName === 'draw' || statusName === 'stalemate' || statusName === 'insufficientMaterial' || statusName === 'repetition' || statusName === 'fiftyMoves') {
    return '1/2-1/2';
  }
  return '*';
}

function mapLichessBroadcastStatus(status?: string): GameResult {
  if (status === '1-0' || status === '0-1' || status === '1/2-1/2') return status;
  return '*';
}

function toLiveEvent(item: any, status: LiveEvent['status']): LiveEvent {
  const tour = item.tour || {};
  const round = item.round || {};
  return {
    id: `bc_${tour.id || round.id || Math.random().toString(36).slice(2)}`,
    provider: 'lichess_broadcast',
    name: tour.name || 'Official Broadcast',
    group: item.group,
    format: tour.info?.format,
    timeControl: tour.info?.tc,
    fideTC: tour.info?.fideTC,
    location: tour.info?.location,
    playersSummary: tour.info?.players,
    url: round.url || tour.url,
    standingsUrl: tour.info?.standings,
    websiteUrl: tour.info?.website,
    tier: tour.tier,
    dates: Array.isArray(tour.dates) ? tour.dates : undefined,
    status,
    activeRoundId: round.id,
    rounds: round.id
      ? [
          {
            id: round.id,
            name: round.name || 'Current Round',
            ongoing: Boolean(round.ongoing),
            finished: Boolean(round.finished),
            startsAt: round.startsAt,
            url: round.url,
          },
        ]
      : [],
  };
}

export class LiveProvidersService {
  private static readonly LICHESS_BASE = 'https://lichess.org';
  private static readonly TABLEBASE_URL = 'https://tablebase.lichess.ovh/standard';
  private static cache = new Map<string, { ts: number; data: any }>();

  private static getCached<T>(key: string, maxAgeMs: number): T | null {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.ts < maxAgeMs) return hit.data as T;
    return null;
  }

  private static setCache(key: string, data: any): void {
    this.cache.set(key, { ts: Date.now(), data });
  }

  static clearCache(): void {
    this.cache.clear();
  }

  /**
   * Parses Lichess game URL/ID or Broadcast URL/Round ID cleanly.
   */
  static parseLiveIdentifier(input: string): {
    kind: 'lichess_broadcast_round' | 'lichess_game' | 'pgn_url' | 'raw_pgn' | 'search_query';
    id?: string;
    url?: string;
    query: string;
  } {
    const trimmed = input.trim();
    if (trimmed.includes('1.') || trimmed.includes('[Event ')) {
      return { kind: 'raw_pgn', query: trimmed };
    }
    const bcMatch = trimmed.match(/lichess\.org\/broadcast\/[^/]+\/(?:[^/]+\/)?([a-zA-Z0-9]{8})/i);
    if (bcMatch) {
      return { kind: 'lichess_broadcast_round', id: bcMatch[1], url: trimmed, query: trimmed };
    }
    if (/^https?:\/\/.+\.pgn(?:\?.*)?$/i.test(trimmed)) {
      return { kind: 'pgn_url', url: trimmed, query: trimmed };
    }
    const gameUrlMatch = trimmed.match(/lichess\.org\/([a-zA-Z0-9]{8})(?:\/(?:white|black))?/i);
    if (gameUrlMatch) {
      return { kind: 'lichess_game', id: gameUrlMatch[1], url: trimmed, query: trimmed };
    }
    if (/^[a-zA-Z0-9]{8}$/.test(trimmed)) {
      return { kind: 'lichess_game', id: trimmed, query: trimmed };
    }
    return { kind: 'search_query', query: trimmed };
  }

  /**
   * Fetches official Lichess active, upcoming, and past tournament broadcasts.
   */
  static async fetchBroadcastDirectory(forceRefresh = false): Promise<BroadcastDirectoryResponse> {
    if (!forceRefresh) {
      const cached = this.getCached<BroadcastDirectoryResponse>('bc_top', 15000);
      if (cached) return cached;
    }
    const res = await fetch(`${this.LICHESS_BASE}/api/broadcast/top`);
    if (res.status === 429) {
      throw new Error('Lichess Broadcast rate limit reached. Respecting API cooldown before retrying.');
    }
    if (!res.ok) {
      throw new Error(`Failed to load Lichess Broadcast directory (HTTP ${res.status}).`);
    }
    const json = await res.json();
    const out: BroadcastDirectoryResponse = {
      active: Array.isArray(json.active) ? json.active.map((x: any) => toLiveEvent(x, 'active')) : [],
      upcoming: Array.isArray(json.upcoming) ? json.upcoming.map((x: any) => toLiveEvent(x, 'upcoming')) : [],
      completed: Array.isArray(json.past) ? json.past.map((x: any) => toLiveEvent(x, 'completed')) : [],
      fetchedAt: new Date().toISOString(),
    };
    this.setCache('bc_top', out);
    return out;
  }

  /**
   * Fetches round JSON metadata & board summary from `/api/broadcast/-/-/{roundId}`,
   * plus full multi-game PGN when `includePgn` is requested.
   */
  static async fetchBroadcastRound(
    roundId: string,
    eventId: string = '',
    includePgn: boolean = true
  ): Promise<LiveRound> {
    const cleanRound = roundId.trim();
    const res = await fetch(`${this.LICHESS_BASE}/api/broadcast/-/-/${encodeURIComponent(cleanRound)}`);
    if (res.status === 429) {
      throw new Error('Lichess Broadcast rate limit reached. Retrying cleanly after cooldown.');
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch broadcast round "${cleanRound}" (HTTP ${res.status}).`);
    }
    const data = await res.json();

    let pgnByUrl = new Map<string, string>();
    let pgnByPlayers = new Map<string, string>();
    if (includePgn) {
      try {
        const pgnRes = await fetch(`${this.LICHESS_BASE}/api/broadcast/round/${encodeURIComponent(cleanRound)}.pgn`);
        if (pgnRes.ok) {
          const fullPgn = await pgnRes.text();
          const split = PgnParser.splitMultiPgn(fullPgn);
          for (const raw of split) {
            const gameUrl = raw.match(/\[GameURL\s+"([^"]+)"\]/)?.[1] || raw.match(/\[Site\s+"([^"]+)"\]/)?.[1];
            if (gameUrl) pgnByUrl.set(gameUrl.trim(), raw);
            const w = raw.match(/\[White\s+"([^"]+)"\]/)?.[1]?.trim().toLowerCase() || '';
            const b = raw.match(/\[Black\s+"([^"]+)"\]/)?.[1]?.trim().toLowerCase() || '';
            if (w || b) pgnByPlayers.set(`${w}|${b}`, raw);
          }
        }
      } catch {
        // tolerate temporary PGN fetch failure cleanly while returning JSON board metadata
      }
    }

    const rawGames: any[] = Array.isArray(data.games) ? data.games : [];
    const boards: LiveBoard[] = rawGames.map((g, idx) => {
      const p0 = g.players?.[0] || {};
      const p1 = g.players?.[1] || {};
      const wName = p0.name || `White Board ${idx + 1}`;
      const bName = p1.name || `Black Board ${idx + 1}`;
      const gameUrlSuffix = g.id ? `/${g.id}` : '';
      let matchedPgn: string | undefined;
      if (gameUrlSuffix) {
        for (const [u, raw] of pgnByUrl.entries()) {
          if (u.endsWith(gameUrlSuffix)) {
            matchedPgn = raw;
            break;
          }
        }
      }
      if (!matchedPgn) {
        matchedPgn = pgnByPlayers.get(`${wName.toLowerCase()}|${bName.toLowerCase()}`);
      }

      return {
        id: String(g.id || `board_${cleanRound}_${idx + 1}`),
        roundId: cleanRound,
        name: g.name || `${wName} - ${bName}`,
        white: wName,
        black: bName,
        whiteTitle: p0.title,
        blackTitle: p1.title,
        whiteFideId: p0.fideId ? String(p0.fideId) : undefined,
        blackFideId: p1.fideId ? String(p1.fideId) : undefined,
        whiteFed: p0.fed,
        blackFed: p1.fed,
        whiteElo: typeof p0.rating === 'number' ? p0.rating : undefined,
        blackElo: typeof p1.rating === 'number' ? p1.rating : undefined,
        whiteClockSec: typeof p0.clock === 'number' ? Math.round(p0.clock / 100) : undefined,
        blackClockSec: typeof p1.clock === 'number' ? Math.round(p1.clock / 100) : undefined,
        fen: g.fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        lastMoveUci: g.lastMove,
        thinkTimeSec: typeof g.thinkTime === 'number' ? g.thinkTime : undefined,
        status: mapLichessBroadcastStatus(g.status),
        pgn: matchedPgn,
        analysisStatus: 'idle',
      };
    });

    return {
      id: cleanRound,
      eventId: eventId || data.tour?.id || '',
      name: data.round?.name || 'Broadcast Round',
      slug: data.round?.slug,
      ongoing: Boolean(data.round?.ongoing),
      finished: Boolean(data.round?.finished),
      startsAt: data.round?.startsAt,
      finishedAt: data.round?.finishedAt,
      url: data.round?.url,
      boards,
      lastFetchedAt: new Date().toISOString(),
    };
  }

  /**
   * Fetches currently active featured public Lichess TV games across formats.
   */
  static async fetchLiveTvChannels(): Promise<LiveTvChannelGame[]> {
    const res = await fetch(`${this.LICHESS_BASE}/api/tv/channels`);
    if (res.status === 429) {
      throw new Error('Lichess TV rate limit reached. Please wait a few seconds.');
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch Lichess TV channels (HTTP ${res.status}).`);
    }
    const data = await res.json();
    const out: LiveTvChannelGame[] = [];
    for (const [channel, val] of Object.entries<any>(data)) {
      if (!val || !val.gameId) continue;
      out.push({
        channel,
        gameId: val.gameId,
        username: val.user?.name || 'Anonymous',
        rating: typeof val.rating === 'number' ? val.rating : 0,
        color: val.color === 'black' ? 'black' : 'white',
        url: `https://lichess.org/${val.gameId}`,
      });
    }
    return out;
  }

  /**
   * Fetches a full public Lichess game snapshot (even while ongoing!) via `/game/export/{id}`.
   */
  static async fetchLichessGameSnapshot(gameId: string): Promise<LiveGameSnapshot> {
    const cleanId = gameId.trim();
    const res = await fetch(
      `${this.LICHESS_BASE}/game/export/${encodeURIComponent(cleanId)}?clocks=true&opening=true`,
      { headers: { Accept: 'application/json' } }
    );
    if (res.status === 404) {
      throw new Error(`Lichess game "${cleanId}" was not found or is private.`);
    }
    if (res.status === 429) {
      throw new Error('Lichess API rate limit reached.');
    }
    if (!res.ok) {
      throw new Error(`Failed to load Lichess game "${cleanId}" (HTTP ${res.status}).`);
    }
    const d = await res.json();
    const variantKey = d.variant?.key || 'standard';
    if (variantKey !== 'standard') {
      throw new Error(`Game "${cleanId}" uses variant "${d.variant?.name || variantKey}". Only Standard chess live analysis is currently supported.`);
    }

    const initialFen = d.initialFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const chess = new Chess(initialFen === 'startpos' ? undefined : initialFen);
    const rawSans = typeof d.moves === 'string' && d.moves.trim() ? d.moves.trim().split(/\s+/) : [];
    const movesSan: string[] = [];
    const movesUci: string[] = [];
    const fens: string[] = [chess.fen()];

    for (const token of rawSans) {
      try {
        const mv = chess.move(token);
        if (!mv) break;
        movesSan.push(mv.san);
        movesUci.push(`${mv.from}${mv.to}${mv.promotion || ''}`);
        fens.push(chess.fen());
      } catch {
        break;
      }
    }

    const clocksRaw: number[] = Array.isArray(d.clocks) ? d.clocks : [];
    const clocksWhiteSec: Array<number | undefined> = [];
    const clocksBlackSec: Array<number | undefined> = [];
    let curW: number | undefined = d.clock?.initial;
    let curB: number | undefined = d.clock?.initial;
    for (let i = 0; i < movesSan.length; i++) {
      const clkCentis = clocksRaw[i];
      const clkSec = typeof clkCentis === 'number' ? Math.round(clkCentis / 100) : undefined;
      if (i % 2 === 0) {
        if (clkSec !== undefined) curW = clkSec;
        clocksWhiteSec.push(curW);
        clocksBlackSec.push(curB);
      } else {
        if (clkSec !== undefined) curB = clkSec;
        clocksWhiteSec.push(curW);
        clocksBlackSec.push(curB);
      }
    }

    const tcStr =
      d.clock && typeof d.clock.initial === 'number'
        ? `${d.clock.initial}+${d.clock.increment || 0}`
        : undefined;

    const status = mapResultFromStatus(d.status, d.winner);
    const white = d.players?.white?.user?.name || 'White';
    const black = d.players?.black?.user?.name || 'Black';

    return {
      gameId: cleanId,
      provider: 'lichess_game',
      url: `https://lichess.org/${cleanId}`,
      white,
      black,
      whiteElo: d.players?.white?.rating,
      blackElo: d.players?.black?.rating,
      whiteTitle: d.players?.white?.user?.title,
      blackTitle: d.players?.black?.user?.title,
      variant: variantKey,
      speed: d.speed || 'unknown',
      timeControl: tcStr,
      initialFen: fens[0],
      movesSan,
      movesUci,
      fens,
      clocksWhiteSec,
      clocksBlackSec,
      currentWhiteClockSec: curW,
      currentBlackClockSec: curB,
      status,
      statusText: d.status || (status === '*' ? 'started' : status),
      openingName: d.opening?.name,
      openingEco: d.opening?.eco,
      pgn: `[Event "Lichess Live Game"]\n[Site "https://lichess.org/${cleanId}"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${status}"]\n${tcStr ? `[TimeControl "${tcStr}"]\n` : ''}\n${chess.pgn() || status}`,
    };
  }

  /**
   * Parses a public PGN feed or pasted PGN string into a `LiveGameSnapshot`.
   */
  static parsePgnToLiveSnapshot(
    pgnText: string,
    idPrefix: string = `pgn_${Date.now()}`,
    provider: LiveGameSnapshot['provider'] = 'manual_pgn'
  ): LiveGameSnapshot {
    const parsed = PgnParser.parseGame(pgnText, idPrefix);
    const initialFen = parsed.moves[0]?.fenBefore || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const fens = [initialFen, ...parsed.moves.map((m) => m.fenAfter)];
    const clocksW: Array<number | undefined> = [];
    const clocksB: Array<number | undefined> = [];
    let lastW: number | undefined;
    let lastB: number | undefined;
    for (const m of parsed.moves) {
      if (m.turn === 'w' && m.clockSeconds !== undefined) lastW = m.clockSeconds;
      if (m.turn === 'b' && m.clockSeconds !== undefined) lastB = m.clockSeconds;
      clocksW.push(lastW);
      clocksB.push(lastB);
    }

    return {
      gameId: parsed.metadata.id,
      provider,
      url: parsed.metadata.url,
      white: parsed.metadata.white,
      black: parsed.metadata.black,
      whiteElo: parsed.metadata.whiteElo,
      blackElo: parsed.metadata.blackElo,
      whiteTitle: parsed.metadata.whiteTitle,
      blackTitle: parsed.metadata.blackTitle,
      variant: 'standard',
      speed: parsed.metadata.timeClass,
      timeControl: parsed.metadata.timeControl,
      initialFen,
      movesSan: parsed.moves.map((m) => m.san),
      movesUci: parsed.moves.map((m) => m.uci),
      fens,
      clocksWhiteSec: clocksW,
      clocksBlackSec: clocksB,
      currentWhiteClockSec: lastW,
      currentBlackClockSec: lastB,
      status: parsed.metadata.result,
      statusText: parsed.metadata.result === '*' ? 'In Progress' : `Finished (${parsed.metadata.result})`,
      openingName: parsed.metadata.openingName,
      openingEco: parsed.metadata.eco,
      pgn: pgnText,
    };
  }

  /**
   * Fetches a continuous external PGN URL when allowed by the publisher's CORS headers.
   */
  static async fetchExternalPgnFeed(url: string): Promise<LiveGameSnapshot[]> {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url.trim());
    } catch {
      throw new Error('Invalid external PGN URL. Provide a valid https:// or http:// feed URL.');
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error(`Unsupported URL scheme "${parsedUrl.protocol}". Only https:// and http:// PGN feeds are permitted.`);
    }
    let res: Response;
    try {
      res = await fetch(parsedUrl.toString());
    } catch (err: any) {
      throw new Error(
        `Could not connect to external PGN feed (${err?.message || 'CORS or network restriction'}). You can paste live PGN updates manually instead.`
      );
    }
    if (!res.ok) {
      throw new Error(`PGN feed returned HTTP ${res.status}.`);
    }
    const text = await res.text();
    const parts = PgnParser.splitMultiPgn(text);
    const out: LiveGameSnapshot[] = [];
    parts.forEach((raw, idx) => {
      try {
        out.push(this.parsePgnToLiveSnapshot(raw, `feed_${idx + 1}`, 'custom_pgn_feed'));
      } catch {
        // skip invalid fragments safely
      }
    });
    if (out.length === 0) {
      throw new Error('PGN feed did not contain any valid games.');
    }
    return out;
  }

  /**
   * Reads a Lichess `/api/stream/game/{id}` NDJSON response body safely (supporting tests and live browser streams).
   */
  static async readNdjsonStream(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    onObject: (obj: any) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = '';
    while (!signal?.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          onObject(JSON.parse(trimmed));
        } catch {
          // ignore malformed keepalive / partial frame cleanly
        }
      }
    }
    if (buffer.trim()) {
      try {
        onObject(JSON.parse(buffer.trim()));
      } catch {
        // ignore trailing partial frame
      }
    }
  }

  /**
   * Queries Lichess Syzygy 7-man Tablebase API cleanly when board piece count <= 7.
   */
  static async lookupTablebase(fen: string): Promise<TablebaseInfo> {
    const boardPart = fen.split(' ')[0] || '';
    const pieces = boardPart.replace(/[^a-zA-Z]/g, '');
    if (pieces.length > 7) {
      return {
        available: false,
        reason: `Position has ${pieces.length} pieces (Syzygy tablebases cover <= 7 pieces).`,
      };
    }
    const normalized = fen.trim().replace(/\s+/g, '_');
    const cached = this.getCached<TablebaseInfo>(`tb:${normalized}`, 60000);
    if (cached) return cached;

    try {
      const res = await fetch(`${this.TABLEBASE_URL}?fen=${encodeURIComponent(fen.trim())}`);
      if (!res.ok) {
        return { available: false, reason: `Tablebase HTTP ${res.status}` };
      }
      const d = await res.json();
      const top = Array.isArray(d.moves) && d.moves.length > 0 ? d.moves[0] : undefined;
      const info: TablebaseInfo = {
        available: true,
        category: d.category,
        dtm: d.dtm ?? null,
        dtz: d.dtz ?? null,
        bestMoveSan: top?.san,
        bestMoveUci: top?.uci,
      };
      this.setCache(`tb:${normalized}`, info);
      return info;
    } catch {
      return { available: false, reason: 'Tablebase API unreachable.' };
    }
  }
}
