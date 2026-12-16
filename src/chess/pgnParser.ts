import { Chess } from 'chess.js';
import { GameMetadata, TimeClass, GameResult } from '../types/chess';
import { lookupOpening } from './openings';
import { isStandardStartFen, resolveGameInitialFen, validateLegalFen } from './fenUtils';
import { validateOngoingGameUpdate } from './gameCompatibility';

export interface ParsedMove {
  ply: number;
  turn: 'w' | 'b';
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  clockSeconds?: number;
  thinkTimeSeconds?: number;
}

export interface ParsedGame {
  metadata: GameMetadata;
  moves: ParsedMove[];
}

export class PgnParser {
  /**
   * Strips HTML tags, control characters, and leading/trailing whitespace from PGN header values.
   */
  static sanitizeHeader(value?: string | null): string | undefined {
    if (!value) return undefined;
    const cleaned = value
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
      .replace(/<[^>]*>/g, '')
      .trim();
    return cleaned.length > 0 ? cleaned : undefined;
  }

  /**
   * Formats a seconds count cleanly (e.g. 60 -> "1m", 90 -> "1m30s", 5400 -> "90m").
   */
  private static formatMinutesOrSeconds(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    const rem = seconds % 60;
    return rem === 0 ? `${mins}` : `${mins}m${rem}s`;
  }

  /**
   * Parses PGN TimeControl strings (simple, multi-stage, correspondence, untimed, or FIDE broadcast)
   * and returns the accurate TimeClass, a human-readable display string, and an optional stage description.
   * Never defaults missing or unparseable time controls to 'blitz'.
   */
  static parseTimeControlDetails(
    timeControl?: string,
    eventName?: string
  ): { timeClass: TimeClass; display: string; description?: string } {
    const raw = (timeControl || '').trim();
    const rawLower = raw.toLowerCase();
    const eventLower = (eventName || '').toLowerCase();

    const classLabel = (tc: TimeClass): string => {
      switch (tc) {
        case 'bullet':
          return 'Bullet';
        case 'blitz':
          return 'Blitz';
        case 'rapid':
          return 'Rapid';
        case 'classical':
          return 'Classical';
        case 'daily':
          return 'Daily';
        case 'correspondence':
          return 'Correspondence';
        default:
          return 'Unknown';
      }
    };

    // Explicit untimed / unknown PGN markers
    if (!raw || raw === '?') {
      // Only use event name hints when TimeControl is missing or '?'
      if (eventLower.includes('bullet') || eventLower.includes('hyperbullet')) {
        return { timeClass: 'bullet', display: 'Bullet' };
      }
      if (eventLower.includes('blitz')) {
        return { timeClass: 'blitz', display: 'Blitz' };
      }
      if (eventLower.includes('rapid')) {
        return { timeClass: 'rapid', display: 'Rapid' };
      }
      if (
        eventLower.includes('classical') ||
        eventLower.includes('world chess championship') ||
        eventLower.includes('world championship') ||
        eventLower.includes('candidates')
      ) {
        return { timeClass: 'classical', display: 'Classical' };
      }
      if (eventLower.includes('correspondence')) {
        return { timeClass: 'correspondence', display: 'Correspondence' };
      }
      if (eventLower.includes('daily')) {
        return { timeClass: 'daily', display: 'Daily' };
      }
      return { timeClass: 'unknown', display: 'Unknown' };
    }

    if (raw === '-') {
      return { timeClass: 'unknown', display: 'Untimed (-)', description: 'No time limit specified' };
    }

    // Correspondence / Daily formats e.g. "1/86400", "1/259200", "daily"
    // Note: Do NOT match tournament controls like "40/7200" (40 moves in 7200s = classical)
    const corrMatch = raw.match(/^(\d+)\/(\d+)$/);
    const isPerMoveDaily = corrMatch ? parseInt(corrMatch[1], 10) <= 2 && parseInt(corrMatch[2], 10) >= 21600 : false;
    if (rawLower.includes('correspondence') || rawLower.includes('daily') || isPerMoveDaily) {
      const isDaily = rawLower.includes('daily') || raw === '1/86400';
      const tc: TimeClass = isDaily ? 'daily' : 'correspondence';
      return {
        timeClass: tc,
        display: `${classLabel(tc)} — ${raw}`,
        description: 'Correspondence / multi-day time control',
      };
    }

    // FIDE/Lichess broadcast descriptive strings e.g. "120'/40m + 30'/end, 30/move from move 41"
    if (rawLower.includes("'") && (rawLower.includes('move') || rawLower.includes('/end'))) {
      return {
        timeClass: 'classical',
        display: `Classical — ${raw}`,
        description: `Tournament time control: ${raw}`,
      };
    }

    // Standard PGN multi-stage or single-stage: e.g. "40/7200:1800+30", "5400+30", "180+2", "60"
    // Also normalizes unambiguous legacy reversed headers like "7200/40:1800+30" (seconds/moves)
    const stages = raw.split(':').map((s) => s.trim()).filter(Boolean);
    if (stages.length > 0 && stages.every((s) => /^(?:\d+\/)?\d+(?:\+\d+)?$/.test(s))) {
      let totalEstimated60 = 0;
      const stageDescriptions: string[] = [];
      const shortParts: string[] = [];
      let hadReversedNotation = false;
      let invalidStage = false;

      for (let i = 0; i < stages.length; i++) {
        const m = stages[i].match(/^(?:(\d+)\/)?(\d+)(?:\+(\d+))?$/);
        if (!m) {
          invalidStage = true;
          break;
        }
        let moves = m[1] ? parseInt(m[1], 10) : null;
        let baseSec = parseInt(m[2], 10);
        const incSec = m[3] ? parseInt(m[3], 10) : 0;

        if (moves !== null) {
          if (moves <= 0 || baseSec <= 0) {
            invalidStage = true;
            break;
          }
          // Detect unambiguous reversed seconds/moves notation (e.g. "7200/40" instead of "40/7200")
          if (moves >= 300 && baseSec >= 10 && baseSec <= 200) {
            const actualSec = moves;
            const actualMoves = baseSec;
            moves = actualMoves;
            baseSec = actualSec;
            hadReversedNotation = true;
          }
          totalEstimated60 += baseSec + incSec * moves;
          const mins = Math.round(baseSec / 60);
          shortParts.push(`${mins}m/${moves}${incSec ? `+${incSec}s` : ''}`);
          stageDescriptions.push(
            `Stage ${i + 1}: ${moves} moves in ${mins} min${incSec ? ` + ${incSec}s/move` : ''}`
          );
        } else {
          if (baseSec <= 0 && incSec <= 0) {
            invalidStage = true;
            break;
          }
          const estMoves = stages.length > 1 ? 20 : 40;
          totalEstimated60 += baseSec + incSec * estMoves;
          const baseLabel = this.formatMinutesOrSeconds(baseSec);
          shortParts.push(`${baseLabel}+${incSec}`);
          stageDescriptions.push(
            stages.length > 1
              ? `Stage ${i + 1}: ${baseSec >= 60 ? `${Math.round(baseSec / 60)} min` : `${baseSec}s`}${incSec ? ` + ${incSec}s/move` : ''}`
              : `${baseSec >= 60 ? `${Math.round(baseSec / 60)} min` : `${baseSec}s`}${incSec ? ` + ${incSec}s increment` : ' (no increment)'}`
          );
        }
      }

      if (!invalidStage) {
        let tc: TimeClass;
        if (totalEstimated60 < 180) tc = 'bullet';
        else if (totalEstimated60 < 600) tc = 'blitz';
        else if (totalEstimated60 < 2400) tc = 'rapid';
        else tc = 'classical';

        const descBase =
          stages.length > 1 ? stageDescriptions.join(' • ') : stageDescriptions[0];
        return {
          timeClass: tc,
          display: `${classLabel(tc)} — ${shortParts.join(' + ')}`,
          description: hadReversedNotation
            ? `${descBase} (normalized from legacy seconds/moves header)`
            : descBase,
        };
      }
    }

    // Textual fallback if TimeControl itself is a word like "classical"
    if (rawLower.includes('bullet') || rawLower.includes('hyperbullet')) return { timeClass: 'bullet', display: `Bullet — ${raw}` };
    if (rawLower.includes('blitz')) return { timeClass: 'blitz', display: `Blitz — ${raw}` };
    if (rawLower.includes('rapid')) return { timeClass: 'rapid', display: `Rapid — ${raw}` };
    if (rawLower.includes('classical') || rawLower.includes('standard')) return { timeClass: 'classical', display: `Classical — ${raw}` };

    return { timeClass: 'unknown', display: `Unknown (${raw})` };
  }

  /**
   * Determines time control classification from timeControl string or event name.
   */
  static parseTimeClass(timeControl?: string, eventName?: string): TimeClass {
    return this.parseTimeControlDetails(timeControl, eventName).timeClass;
  }

  /**
   * Splits a multi-game PGN string into individual PGN game strings.
   * Supports both [Event "..."] separated games and headerless games separated by result markers + blank lines.
   */
  static splitMultiPgn(pgnText: string): string[] {
    const cleanText = pgnText.replace(/\uFEFF/g, '').replace(/\r\n/g, '\n').trim();
    if (!cleanText) return [];

    const games: string[] = [];
    const lines = cleanText.split('\n');
    let currentGameLines: string[] = [];
    let insideGame = false;
    let sawMoves = false;
    let endedWithResult = false;

    const resultRegex = /(?:^|\s)(1-0|0-1|1\/2-1\/2|\*)\s*$/;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith('[Event ') && currentGameLines.length > 0 && insideGame) {
        const gameStr = currentGameLines.join('\n').trim();
        if (gameStr) games.push(gameStr);
        currentGameLines = [line];
        sawMoves = false;
        endedWithResult = false;
        continue;
      }

      // Split headerless games separated by a blank line after a game result marker
      if (trimmed === '' && sawMoves && endedWithResult && currentGameLines.length > 0) {
        const nextNonEmpty = lines.slice(i + 1).find((l) => l.trim().length > 0);
        if (nextNonEmpty && !nextNonEmpty.trim().startsWith('[Event ')) {
          const gameStr = currentGameLines.join('\n').trim();
          if (gameStr) games.push(gameStr);
          currentGameLines = [];
          insideGame = false;
          sawMoves = false;
          endedWithResult = false;
          continue;
        }
      }

      if (trimmed.length > 0) {
        insideGame = true;
        if (!trimmed.startsWith('[')) {
          sawMoves = true;
          endedWithResult = resultRegex.test(trimmed);
        }
      }
      currentGameLines.push(line);
    }

    if (currentGameLines.length > 0) {
      const gameStr = currentGameLines.join('\n').trim();
      if (gameStr) games.push(gameStr);
    }

    return games;
  }

  /**
   * Parses a single PGN string into game metadata and full move list.
   */
  static parseGame(pgnText: string, defaultId?: string): ParsedGame {
    const chess = new Chess();
    // Merge adjacent brace comments (`{a} {b}`) common in FIDE/Lichess broadcast PGNs
    // so chess.js parses both annotations and [%clk] timestamps cleanly without syntax errors.
    const normalizedPgn = pgnText.replace(/\uFEFF/g, '').replace(/\}\s*\{/g, ' ');
    try {
      chess.loadPgn(normalizedPgn, { strict: false });
    } catch {
      throw new Error('Failed to parse PGN: syntax or move legality error');
    }

    const headers = chess.header();
    const white = PgnParser.sanitizeHeader((headers['White'] || 'White') as string) || 'White';
    const black = PgnParser.sanitizeHeader((headers['Black'] || 'Black') as string) || 'Black';
    const rawResult = (headers['Result'] || '*') as string;
    const result: GameResult = ['1-0', '0-1', '1/2-1/2'].includes(rawResult)
      ? (rawResult as GameResult)
      : '*';

    const whiteEloStr = headers['WhiteElo'];
    const blackEloStr = headers['BlackElo'];
    const whiteEloParsed = whiteEloStr ? parseInt(whiteEloStr, 10) : NaN;
    const blackEloParsed = blackEloStr ? parseInt(blackEloStr, 10) : NaN;
    const whiteElo = Number.isFinite(whiteEloParsed) && whiteEloParsed > 0 ? whiteEloParsed : undefined;
    const blackElo = Number.isFinite(blackEloParsed) && blackEloParsed > 0 ? blackEloParsed : undefined;
    const whiteRatingDiffRaw = headers['WhiteRatingDiff'] ? parseInt(headers['WhiteRatingDiff'], 10) : undefined;
    const blackRatingDiffRaw = headers['BlackRatingDiff'] ? parseInt(headers['BlackRatingDiff'], 10) : undefined;
    const whiteRatingDiff = Number.isFinite(whiteRatingDiffRaw) ? whiteRatingDiffRaw : undefined;
    const blackRatingDiff = Number.isFinite(blackRatingDiffRaw) ? blackRatingDiffRaw : undefined;
    const whiteTitle = PgnParser.sanitizeHeader(headers['WhiteTitle']);
    const blackTitle = PgnParser.sanitizeHeader(headers['BlackTitle']);
    const whiteFideId = PgnParser.sanitizeHeader(headers['WhiteFideId']);
    const blackFideId = PgnParser.sanitizeHeader(headers['BlackFideId']);
    const date = PgnParser.sanitizeHeader((headers['Date'] || headers['UTCDate'] || new Date().toISOString().split('T')[0]) as string) || new Date().toISOString().split('T')[0];
    const timeControl = PgnParser.sanitizeHeader(headers['TimeControl']);
    const event = PgnParser.sanitizeHeader(headers['Event']);
    const siteRaw = PgnParser.sanitizeHeader(headers['Site']);
    const site = siteRaw && siteRaw !== '?' ? siteRaw : undefined;
    const roundRaw = PgnParser.sanitizeHeader(headers['Round']);
    const round = roundRaw && roundRaw !== '?' && roundRaw !== '-' ? roundRaw : undefined;
    const tcDetails = this.parseTimeControlDetails(timeControl, event);
    const timeClass = tcDetails.timeClass;

    // Validate starting FEN if explicitly present in PGN headers (blocks adjacent kings / illegal setups)
    const initialResolution = resolveGameInitialFen(
      { initialFen: PgnParser.sanitizeHeader(headers['FEN']), pgn: normalizedPgn }
    );
    if (initialResolution.error) {
      throw new Error(initialResolution.error);
    }

    // Parse base & increment seconds when standard format (for genuine clock think-time delta)
    let tcBaseSec: number | undefined;
    let tcIncSec = 0;
    if (timeControl) {
      const firstStage = timeControl.trim().split(':')[0]?.trim() || '';
      const m = firstStage.match(/^(?:(\d+)\/)?(\d+)(?:\+(\d+))?$/);
      if (m) {
        let parsedFirst = m[1] ? parseInt(m[1], 10) : null;
        let parsedBase = parseInt(m[2], 10);
        if (parsedFirst !== null && parsedFirst >= 300 && parsedBase >= 10 && parsedBase <= 200) {
          parsedBase = parsedFirst;
        }
        tcBaseSec = parsedBase;
        tcIncSec = m[3] ? parseInt(m[3], 10) : 0;
      }
    }

    // Parse UTCDate + UTCTime or Date into epoch ms for accurate chronological sorting
    let endTime: number | undefined;
    const utcDate = PgnParser.sanitizeHeader(headers['UTCDate']) || date;
    const utcTime = PgnParser.sanitizeHeader(headers['UTCTime']) || PgnParser.sanitizeHeader(headers['EndTime']);
    if (utcDate && /^\d{4}[.-]\d{2}[.-]\d{2}$/.test(utcDate)) {
      const isoDate = utcDate.replace(/\./g, '-');
      const timePart = utcTime && /^\d{2}:\d{2}:\d{2}$/.test(utcTime) ? utcTime : '00:00:00';
      const parsedMs = Date.parse(`${isoDate}T${timePart}Z`);
      if (Number.isFinite(parsedMs)) {
        endTime = parsedMs;
      }
    }

    // Build queue map of PGN comments keyed by FEN to extract [%clk H:MM:SS] accurately
    const commentQueues = new Map<string, string[]>();
    try {
      for (const c of chess.getComments()) {
        const list = commentQueues.get(c.fen) || [];
        list.push(c.comment);
        commentQueues.set(c.fen, list);
      }
    } catch {
      // fallback safely if comments unavailable
    }

    const extractClockSeconds = (comment?: string): number | undefined => {
      if (!comment) return undefined;
      const m = comment.match(/\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/);
      if (!m) {
        const shortM = comment.match(/\[%clk\s+(\d+):(\d{1,2}(?:\.\d+)?)\]/);
        if (!shortM) return undefined;
        return parseInt(shortM[1], 10) * 60 + parseFloat(shortM[2]);
      }
      return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
    };

    // Replay moves to extract FENs, SAN/UCI, and optional clock deltas
    const history = chess.history({ verbose: true });
    const moves: ParsedMove[] = [];
    let replayChess: Chess;
    try {
      replayChess = headers['FEN'] ? new Chess(headers['FEN']) : new Chess();
    } catch {
      replayChess = new Chess();
    }
    const sanList: string[] = [];
    let prevWhiteClk = tcBaseSec;
    let prevBlackClk = tcBaseSec;

    for (let i = 0; i < history.length; i++) {
      const move = history[i];
      const fenBefore = replayChess.fen();
      const madeMove = replayChess.move(move.san);
      if (!madeMove) break;
      const fenAfter = replayChess.fen();

      const commentList = commentQueues.get(fenAfter);
      const comment = commentList && commentList.length > 0 ? commentList.shift() : undefined;
      const clockSeconds = extractClockSeconds(comment);
      let thinkTimeSeconds: number | undefined;
      if (clockSeconds !== undefined) {
        if (move.color === 'w') {
          if (prevWhiteClk !== undefined) {
            thinkTimeSeconds = Math.max(0, Math.round((prevWhiteClk + tcIncSec - clockSeconds) * 10) / 10);
          }
          prevWhiteClk = clockSeconds;
        } else {
          if (prevBlackClk !== undefined) {
            thinkTimeSeconds = Math.max(0, Math.round((prevBlackClk + tcIncSec - clockSeconds) * 10) / 10);
          }
          prevBlackClk = clockSeconds;
        }
      }

      sanList.push(move.san);
      moves.push({
        ply: i + 1,
        turn: move.color,
        san: move.san,
        uci: `${move.from}${move.to}${move.promotion || ''}`,
        fenBefore,
        fenAfter,
        clockSeconds,
        thinkTimeSeconds,
      });
    }

    // Determine ECO / opening name
    let eco = PgnParser.sanitizeHeader(headers['ECO']);
    let openingName = PgnParser.sanitizeHeader(headers['Opening'] || headers['Variant']);
    if (!openingName) {
      const identified = lookupOpening(sanList);
      if (identified) {
        if (!eco) eco = identified.eco;
        openingName = identified.name;
      }
    }

    // Normalize unicode (NFKD) for player names and compute deterministic canonical fingerprint
    const safeWhite = white.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeBlack = black.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDate = date.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fingerprintInput = `${safeWhite}|${safeBlack}|${safeDate}|${headers['FEN'] || ''}|${sanList.join(' ')}`;
    let hash = 2166136261;
    for (let i = 0; i < fingerprintInput.length; i++) {
      hash ^= fingerprintInput.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const canonicalHash = (hash >>> 0).toString(36);
    const id = defaultId || `${safeWhite}_vs_${safeBlack}_${safeDate}_${canonicalHash}`;

    const metadata: GameMetadata = {
      id,
      platform: 'pgn_upload',
      url: headers['Link'] || (site && site.startsWith('http') ? site : undefined),
      white,
      black,
      whiteElo: Number.isNaN(whiteElo) ? undefined : whiteElo,
      blackElo: Number.isNaN(blackElo) ? undefined : blackElo,
      whiteBeforeRating: Number.isFinite(whiteElo) && whiteRatingDiff !== undefined ? whiteElo : undefined,
      blackBeforeRating: Number.isFinite(blackElo) && blackRatingDiff !== undefined ? blackElo : undefined,
      whiteRatingDiff,
      blackRatingDiff,
      whiteTitle,
      blackTitle,
      whiteFideId,
      blackFideId,
      result,
      date,
      event,
      site,
      round,
      timeControl,
      timeClass,
      timeControlDisplay: tcDetails.display,
      timeControlDescription: tcDetails.description,
      endTime,
      importedAt: new Date().toISOString(),
      eco,
      openingName,
      initialFen:
        initialResolution.isCustomStart || headers['FEN']
          ? initialResolution.fen
          : undefined,
      pgn: pgnText,
      plyCount: moves.length,
      isPartial: result === '*',
    };

    return { metadata, moves };
  }

  /**
   * Parses multiple PGN games and returns detailed valid/invalid breakdown.
   */
  static parseMultiPgnDetailed(pgnText: string): {
    validGames: ParsedGame[];
    totalDetected: number;
    errors: { index: number; reason: string; preview: string }[];
  } {
    const pgnStrings = this.splitMultiPgn(pgnText);
    const validGames: ParsedGame[] = [];
    const errors: { index: number; reason: string; preview: string }[] = [];

    for (let i = 0; i < pgnStrings.length; i++) {
      const raw = pgnStrings[i];
      try {
        const game = this.parseGame(raw);
        // Require at least 1 move unless explicit FEN setup
        if (game.moves.length === 0 && !raw.includes('[FEN ')) {
          throw new Error('No legal moves found in PGN entry');
        }
        validGames.push(game);
      } catch (err: any) {
        const firstLine = raw.split('\n').find((l) => l.trim().length > 0) || '';
        errors.push({
          index: i + 1,
          reason: err?.message || 'Malformed PGN or illegal move',
          preview: firstLine.slice(0, 60),
        });
      }
    }

    return {
      validGames,
      totalDetected: pgnStrings.length,
      errors,
    };
  }

  /**
   * Parses multiple PGN games from a single text.
   */
  static parseMultiPgn(pgnText: string): ParsedGame[] {
    return this.parseMultiPgnDetailed(pgnText).validGames;
  }

  /**
   * Creates a GameMetadata entry from a valid FEN position for direct Review Studio analysis.
   */
  static fromFen(fenText: string, title?: string): GameMetadata {
    const check = validateLegalFen(fenText);
    if (!check.valid || !check.normalizedFen) {
      throw new Error(
        check.error || 'Invalid FEN string. Please provide a valid Forsyth-Edwards Notation position.'
      );
    }

    const validFen = check.normalizedFen;
    const safeId = `fen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const today = new Date().toISOString().split('T')[0];
    const cleanTitle = PgnParser.sanitizeHeader(title) || 'Custom FEN Position';
    const pgn = `[Event "${cleanTitle}"]\n[Site "Chess Review"]\n[Date "${today}"]\n[White "White"]\n[Black "Black"]\n[Result "*"]\n[SetUp "1"]\n[FEN "${validFen}"]\n\n*`;

    return {
      id: safeId,
      platform: 'manual',
      white: 'White',
      black: 'Black',
      result: '*',
      date: today,
      event: cleanTitle,
      timeClass: 'unknown',
      openingName: 'Custom FEN Position',
      initialFen: validFen,
      pgn,
      plyCount: 0,
      isPartial: true,
    };
  }

  /**
   * Checks whether `updatedPgn` cleanly extends or matches `existingPgn` without
   * allowing unrelated games, swapped/mismatched players, or different starting FENs.
   */
  static checkOngoingExtension(
    existingPgn: string,
    updatedPgn: string,
    existingMeta?: Partial<GameMetadata>
  ): {
    compatible: boolean;
    relationship: 'exact_match' | 'extension' | 'shorter' | 'divergent' | 'unrelated';
    isValidUpdatedPgn: boolean;
    isExtension: boolean;
    existingPlies: number;
    updatedPlies: number;
    addedPlies: number;
    prefixPlies: number;
    divergencePly: number | null;
    reasons: string[];
    error?: string;
  } {
    const existingCandidate: Pick<
      GameMetadata,
      'id' | 'pgn' | 'white' | 'black' | 'result' | 'sourceGameId' | 'url' | 'platform' | 'initialFen'
    > = {
      id: existingMeta?.id || 'existing',
      pgn: existingPgn,
      white: existingMeta?.white || '',
      black: existingMeta?.black || '',
      result: existingMeta?.result || '*',
      sourceGameId: existingMeta?.sourceGameId,
      url: existingMeta?.url,
      platform: existingMeta?.platform || 'pgn_upload',
      initialFen: existingMeta?.initialFen,
    };

    let candidateParsedMeta: Partial<GameMetadata> = {};
    try {
      const candidateMeta = this.parseGame(updatedPgn).metadata;
      candidateParsedMeta = candidateMeta;
    } catch {
      // Let validateOngoingGameUpdate produce structured parse error below
    }

    const candidate: Pick<
      GameMetadata,
      'pgn' | 'white' | 'black' | 'result' | 'sourceGameId' | 'url' | 'platform' | 'initialFen'
    > = {
      pgn: updatedPgn,
      white: candidateParsedMeta.white || '',
      black: candidateParsedMeta.black || '',
      result: candidateParsedMeta.result || '*',
      sourceGameId: candidateParsedMeta.sourceGameId,
      url: candidateParsedMeta.url,
      platform: candidateParsedMeta.platform || 'pgn_upload',
      initialFen: candidateParsedMeta.initialFen || (isStandardStartFen(undefined) ? undefined : undefined),
    };

    const res = validateOngoingGameUpdate(existingCandidate, candidate);
    return {
      ...res,
      error: res.reasons[0],
    };
  }
}
