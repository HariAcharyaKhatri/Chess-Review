import { EngineScore, PositionEvaluation, EngineTelemetry, WdlProbability, WdlSource } from '../types/chess';

export interface ParsedInfoResult extends Partial<PositionEvaluation> {
  multipv?: number;
  rawWdl?: [number, number, number];
}

export class UciParser {
  /**
   * Normalizes UCI side-to-move per-mille WDL [win, draw, loss] into fixed White-POV
   * percentages summing cleanly to 100.0 (1-decimal precision via largest-remainder).
   */
  static normalizeWdlToWhite(
    rawPerMille: [number, number, number],
    turn: 'w' | 'b',
    source: WdlSource = 'stockfish_wdl'
  ): WdlProbability {
    const [rawW, rawD, rawL] = rawPerMille;
    const whiteRaw = turn === 'w' ? rawW : rawL;
    const drawRaw = rawD;
    const blackRaw = turn === 'w' ? rawL : rawW;
    return this.normalizeWeightsToWdl([whiteRaw, drawRaw, blackRaw], source, rawPerMille);
  }

  /**
   * Normalizes arbitrary non-negative White-POV [white, draw, black] weights or probabilities
   * into percentages (1 decimal place) whose sum equals 100.0.
   */
  static normalizeWeightsToWdl(
    weights: [number, number, number],
    source: WdlSource,
    rawPerMille?: [number, number, number]
  ): WdlProbability {
    const safe = weights.map((v) => (Number.isFinite(v) && v > 0 ? v : 0)) as [number, number, number];
    const sum = safe[0] + safe[1] + safe[2];
    if (sum <= 0) {
      return {
        white: 0,
        draw: 100,
        black: 0,
        source: 'unavailable',
        rawPerMille,
      };
    }

    // Scale to tenths of a percent (total = 1000 tenths = 100.0%)
    const exactTenths = safe.map((v) => (v / sum) * 1000);
    const floors = exactTenths.map((v) => Math.floor(v));
    let remainder = 1000 - (floors[0] + floors[1] + floors[2]);

    const order = exactTenths
      .map((v, idx) => ({ idx, frac: v - floors[idx] }))
      .sort((a, b) => b.frac - a.frac);

    let k = 0;
    while (remainder > 0 && k < 3) {
      floors[order[k].idx] += 1;
      remainder--;
      k++;
    }

    return {
      white: floors[0] / 10,
      draw: floors[1] / 10,
      black: floors[2] / 10,
      source,
      rawPerMille,
    };
  }

  /**
   * Formats an EngineScore into human-readable score string (e.g. "+1.42", "-0.80", "M3", "-M1").
   */
  static formatScore(score: EngineScore): string {
    if (score.type === 'mate') {
      if (score.value === 0) return Object.is(score.value, -0) ? '-M0' : 'M0';
      return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
    }
    const pawns = score.value / 100;
    const formatted = pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
    return formatted === '-0.00' ? '0.00' : formatted;
  }

  /**
   * Parses an `info ...` line from Stockfish and extracts complete telemetry including WDL.
   */
  static parseInfoLine(line: string, turn?: 'w' | 'b'): ParsedInfoResult | null {
    if (!line.startsWith('info ')) return null;

    const tokens = line.split(/\s+/);
    let depth = 0;
    let multipv = 1;
    let seldepth: number | undefined;
    let score: EngineScore | null = null;
    let rawWdl: [number, number, number] | undefined;
    let nodes: number | undefined;
    let nps: number | undefined;
    let timeMs: number | undefined;
    let hashfull: number | undefined;
    let currmove: string | undefined;
    let currmovenumber: number | undefined;
    let isBound = false;
    const pv: string[] = [];

    let i = 1;
    while (i < tokens.length) {
      const token = tokens[i];
      if (token === 'depth') {
        depth = parseInt(tokens[i + 1], 10) || 0;
        i += 2;
      } else if (token === 'multipv') {
        multipv = parseInt(tokens[i + 1], 10) || 1;
        i += 2;
      } else if (token === 'seldepth') {
        seldepth = parseInt(tokens[i + 1], 10) || undefined;
        i += 2;
      } else if (token === 'score') {
        const scoreType = tokens[i + 1]; // 'cp' or 'mate'
        const parsedVal = parseInt(tokens[i + 2], 10);
        const scoreVal = Number.isNaN(parsedVal) ? 0 : parsedVal;
        if (scoreType === 'cp' || scoreType === 'mate') {
          score = { type: scoreType, value: scoreVal };
        }
        if (tokens[i + 3] === 'upperbound' || tokens[i + 3] === 'lowerbound') {
          isBound = true;
          i += 4;
        } else {
          i += 3;
        }
      } else if (token === 'wdl') {
        const w = parseInt(tokens[i + 1], 10);
        const d = parseInt(tokens[i + 2], 10);
        const l = parseInt(tokens[i + 3], 10);
        if (Number.isFinite(w) && Number.isFinite(d) && Number.isFinite(l) && w >= 0 && d >= 0 && l >= 0) {
          rawWdl = [w, d, l];
        }
        i += 4;
      } else if (token === 'nodes') {
        nodes = parseInt(tokens[i + 1], 10);
        i += 2;
      } else if (token === 'nps') {
        nps = parseInt(tokens[i + 1], 10);
        i += 2;
      } else if (token === 'time') {
        timeMs = parseInt(tokens[i + 1], 10);
        i += 2;
      } else if (token === 'hashfull') {
        hashfull = parseInt(tokens[i + 1], 10);
        i += 2;
      } else if (token === 'currmove') {
        currmove = tokens[i + 1];
        i += 2;
      } else if (token === 'currmovenumber') {
        currmovenumber = parseInt(tokens[i + 1], 10);
        i += 2;
      } else if (token === 'pv') {
        // All remaining tokens up to non-move are PV moves
        for (let j = i + 1; j < tokens.length; j++) {
          const move = tokens[j];
          if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) {
            pv.push(move);
          } else {
            break;
          }
        }
        break;
      } else {
        i++;
      }
    }

    if (!score) return null;
    if (isBound) return null;

    const wdl = rawWdl && turn ? this.normalizeWdlToWhite(rawWdl, turn, 'stockfish_wdl') : undefined;

    return {
      depth,
      multipv,
      seldepth,
      score,
      rawWdl,
      wdl,
      nodes,
      nps,
      timeMs,
      hashfull,
      currmove,
      currmovenumber,
      pv,
      bestMove: pv[0] || '',
    };
  }

  /**
   * Converts a parsed info line into full EngineTelemetry if score is present.
   */
  static parseTelemetry(line: string, turn?: 'w' | 'b'): EngineTelemetry | null {
    const parsed = this.parseInfoLine(line, turn);
    if (!parsed || !parsed.score || !parsed.depth) return null;

    return {
      depth: parsed.depth,
      seldepth: parsed.seldepth,
      score: parsed.score,
      nodes: parsed.nodes || 0,
      nps: parsed.nps || 0,
      timeMs: parsed.timeMs || 0,
      pv: parsed.pv || [],
      bestMove: parsed.bestMove || (parsed.pv && parsed.pv[0]) || '',
      currmove: parsed.currmove,
      currmovenumber: parsed.currmovenumber,
      hashfull: parsed.hashfull,
      rawScoreString: this.formatScore(parsed.score),
      wdl: parsed.wdl,
    };
  }

  /**
   * Parses a `bestmove ...` line.
   */
  static parseBestMove(line: string): { bestMove: string; ponder?: string } | null {
    if (!line.startsWith('bestmove ')) return null;
    const tokens = line.trim().split(/\s+/);
    const bestMove = tokens[1];
    let ponder: string | undefined;

    const ponderIndex = tokens.indexOf('ponder');
    if (ponderIndex !== -1 && tokens[ponderIndex + 1]) {
      ponder = tokens[ponderIndex + 1];
    }

    return { bestMove, ponder };
  }
}
