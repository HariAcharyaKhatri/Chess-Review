import { Chess } from 'chess.js';
import { GameMetadata, TimeClass, GameResult } from '../types/chess';
import { lookupOpening } from './openings';

export interface ParsedMove {
  ply: number;
  turn: 'w' | 'b';
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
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
   * Determines time control classification from timeControl string or event name.
   */
  static parseTimeClass(timeControl?: string, eventName?: string): TimeClass {
    const text = `${timeControl || ''} ${eventName || ''}`.toLowerCase();

    if (text.includes('bullet') || text.includes('hyperbullet') || text.includes('ultra')) {
      return 'bullet';
    }
    if (text.includes('blitz')) {
      return 'blitz';
    }
    if (text.includes('rapid')) {
      return 'rapid';
    }
    if (text.includes('classical') || text.includes('standard')) {
      return 'classical';
    }
    if (text.includes('daily') || text.includes('correspondence')) {
      return 'daily';
    }

    // Try parsing numbers e.g. "180+2", "300", "600+5"
    if (timeControl) {
      const match = timeControl.match(/^(\d+)(?:\+(\d+))?$/);
      if (match) {
        const baseSeconds = parseInt(match[1], 10);
        const inc = match[2] ? parseInt(match[2], 10) : 0;
        const totalEstimated = baseSeconds + inc * 40;

        if (totalEstimated < 180) return 'bullet';
        if (totalEstimated < 600) return 'blitz';
        if (totalEstimated < 3600) return 'rapid';
        return 'classical';
      }
    }

    return 'blitz'; // sensible fallback
  }

  /**
   * Splits a multi-game PGN string into individual PGN game strings.
   */
  static splitMultiPgn(pgnText: string): string[] {
    const cleanText = pgnText.replace(/\r\n/g, '\n').trim();
    if (!cleanText) return [];

    // Split on headers starting with [Event
    const games: string[] = [];
    const lines = cleanText.split('\n');
    let currentGameLines: string[] = [];
    let insideGame = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('[Event ') && currentGameLines.length > 0 && insideGame) {
        const gameStr = currentGameLines.join('\n').trim();
        if (gameStr) games.push(gameStr);
        currentGameLines = [line];
      } else {
        if (line.trim().length > 0) {
          insideGame = true;
        }
        currentGameLines.push(line);
      }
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
    try {
      chess.loadPgn(pgnText, { strict: false });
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
    const whiteElo = whiteEloStr ? parseInt(whiteEloStr, 10) : undefined;
    const blackElo = blackEloStr ? parseInt(blackEloStr, 10) : undefined;
    const date = PgnParser.sanitizeHeader((headers['Date'] || headers['UTCDate'] || new Date().toISOString().split('T')[0]) as string) || new Date().toISOString().split('T')[0];
    const timeControl = PgnParser.sanitizeHeader(headers['TimeControl']);
    const event = PgnParser.sanitizeHeader(headers['Event']);
    const site = PgnParser.sanitizeHeader(headers['Site']);
    const timeClass = this.parseTimeClass(timeControl, event);

    // Replay moves to extract FENs and SAN/UCI
    const history = chess.history({ verbose: true });
    const moves: ParsedMove[] = [];
    let replayChess: Chess;
    try {
      replayChess = headers['FEN'] ? new Chess(headers['FEN']) : new Chess();
    } catch {
      replayChess = new Chess();
    }
    const sanList: string[] = [];

    for (let i = 0; i < history.length; i++) {
      const move = history[i];
      const fenBefore = replayChess.fen();
      const madeMove = replayChess.move(move.san);
      if (!madeMove) break;
      const fenAfter = replayChess.fen();

      sanList.push(move.san);
      moves.push({
        ply: i + 1,
        turn: move.color,
        san: move.san,
        uci: `${move.from}${move.to}${move.promotion || ''}`,
        fenBefore,
        fenAfter,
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

    // Normalize unicode (NFKD) for player names so accented characters (e.g. José -> Jose) generate clean IDs
    const safeWhite = white.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeBlack = black.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDate = date.replace(/[^a-zA-Z0-9_-]/g, '_');
    const randomSuffix = Math.random().toString(36).substring(2, 7);
    const id = defaultId || `${safeWhite}_vs_${safeBlack}_${safeDate}_${randomSuffix}`;

    const metadata: GameMetadata = {
      id,
      platform: 'pgn_upload',
      url: headers['Link'] || (site && site.startsWith('http') ? site : undefined),
      white,
      black,
      whiteElo: Number.isNaN(whiteElo) ? undefined : whiteElo,
      blackElo: Number.isNaN(blackElo) ? undefined : blackElo,
      result,
      date,
      event,
      site,
      timeControl,
      timeClass,
      eco,
      openingName,
      pgn: pgnText,
      plyCount: moves.length,
    };

    return { metadata, moves };
  }

  /**
   * Parses multiple PGN games from a single text.
   */
  static parseMultiPgn(pgnText: string): ParsedGame[] {
    const pgnStrings = this.splitMultiPgn(pgnText);
    const results: ParsedGame[] = [];

    for (let i = 0; i < pgnStrings.length; i++) {
      try {
        const game = this.parseGame(pgnStrings[i]);
        results.push(game);
      } catch (err) {
        console.warn(`Skipping malformed PGN game index ${i}:`, err);
      }
    }

    return results;
  }

  /**
   * Creates a GameMetadata entry from a valid FEN position for direct Review Studio analysis.
   */
  static fromFen(fenText: string, title?: string): GameMetadata {
    const cleanFen = fenText.trim();
    const chess = new Chess();
    try {
      chess.load(cleanFen);
    } catch {
      throw new Error('Invalid FEN string. Please provide a valid Forsyth-Edwards Notation position.');
    }

    const validFen = chess.fen();
    const safeId = `fen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const today = new Date().toISOString().split('T')[0];
    const pgn = `[Event "${PgnParser.sanitizeHeader(title) || 'Custom FEN Position'}"]\n[Site "Chess Review"]\n[Date "${today}"]\n[White "White"]\n[Black "Black"]\n[Result "*"]\n[SetUp "1"]\n[FEN "${validFen}"]\n\n*`;

    return {
      id: safeId,
      platform: 'manual',
      white: 'White',
      black: 'Black',
      result: '*',
      date: today,
      event: PgnParser.sanitizeHeader(title) || 'Custom FEN Position',
      timeClass: 'classical',
      openingName: 'Custom FEN Position',
      pgn,
      plyCount: 0,
    };
  }
}
