import { Chess, Square } from 'chess.js';
import { normalizeOpeningFenKey } from '../chess/openings';

export type RepertoireLineTag = 'main' | 'alternative' | 'experimental' | 'avoid' | 'needs_study' | 'mastered';

export interface RepertoireCandidateMove {
  uci: string;
  san: string;
  tag: RepertoireLineTag;
  priority: 'high' | 'normal';
  comment?: string;
  isOpponentResponse?: boolean;
}

export interface RepertoirePositionNode {
  fenKey: string;
  fen: string;
  sanPath: string[];
  sideToMove: 'w' | 'b';
  candidates: RepertoireCandidateMove[];
  note?: string;
}

export interface Repertoire {
  id: string;
  name: string;
  side: 'w' | 'b';
  category: string;
  archived?: boolean;
  createdAt: string;
  updatedAt: string;
  positions: Record<string, RepertoirePositionNode>;
}

export interface OpeningMasteryRecord {
  key: string; // `${repId}::${fenKey}`
  repertoireId: string;
  fenKey: string;
  attempts: number;
  correctAttempts: number;
  incorrectAttempts: number;
  hintsUsed: number;
  revealedCount: number;
  intervalDays: number;
  easeFactor: number;
  lastPracticedAt?: string;
  nextReviewAt?: string;
  masteryLevel: 'new' | 'learning' | 'mastered';
}

export interface OpeningTrainingChallenge {
  fenKey: string;
  fen: string;
  sideToMove: 'w' | 'b';
  sanPath: string[];
  expectedMoves: RepertoireCandidateMove[];
  comment?: string;
  lineIndex: number;
}

const REPERTOIRE_STORAGE_KEY = 'chess_review_repertoires_v1';
const MASTERY_STORAGE_KEY = 'chess_review_opening_srs_v1';

export class RepertoireService {
  static loadRepertoires(): Repertoire[] {
    try {
      const raw = localStorage.getItem(REPERTOIRE_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  static saveRepertoires(list: Repertoire[]): void {
    try {
      localStorage.setItem(REPERTOIRE_STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota errors
    }
  }

  static loadMastery(): Record<string, OpeningMasteryRecord> {
    try {
      const raw = localStorage.getItem(MASTERY_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  static saveMastery(map: Record<string, OpeningMasteryRecord>): void {
    try {
      localStorage.setItem(MASTERY_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore quota errors
    }
  }

  static createRepertoire(params: { name: string; side: 'w' | 'b'; category?: string }): Repertoire {
    const now = new Date().toISOString();
    const rep: Repertoire = {
      id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: params.name.trim() || (params.side === 'w' ? 'White Repertoire' : 'Black Repertoire'),
      side: params.side,
      category: params.category || 'General',
      createdAt: now,
      updatedAt: now,
      positions: {},
    };
    const all = this.loadRepertoires();
    this.saveRepertoires([rep, ...all]);
    return rep;
  }

  static renameRepertoire(repId: string, name: string): Repertoire | null {
    const all = this.loadRepertoires();
    const idx = all.findIndex((r) => r.id === repId);
    if (idx < 0) return null;
    all[idx] = { ...all[idx], name: name.trim() || all[idx].name, updatedAt: new Date().toISOString() };
    this.saveRepertoires(all);
    return all[idx];
  }

  static duplicateRepertoire(repId: string): Repertoire | null {
    const all = this.loadRepertoires();
    const src = all.find((r) => r.id === repId);
    if (!src) return null;
    const now = new Date().toISOString();
    const copy: Repertoire = {
      ...JSON.parse(JSON.stringify(src)),
      id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${src.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    this.saveRepertoires([copy, ...all]);
    return copy;
  }

  static toggleArchiveRepertoire(repId: string): Repertoire | null {
    const all = this.loadRepertoires();
    const idx = all.findIndex((r) => r.id === repId);
    if (idx < 0) return null;
    all[idx] = { ...all[idx], archived: !all[idx].archived, updatedAt: new Date().toISOString() };
    this.saveRepertoires(all);
    return all[idx];
  }

  static deleteRepertoire(repId: string): void {
    const all = this.loadRepertoires().filter((r) => r.id !== repId);
    this.saveRepertoires(all);
  }

  /**
   * Adds a SAN move sequence into `repId`, storing every position indexed by normalized FEN
   * so transpositions naturally converge onto shared decision nodes.
   */
  static addLineFromSanMoves(
    repId: string,
    sanMoves: string[],
    options?: {
      tag?: RepertoireLineTag;
      comment?: string;
      startFen?: string;
    }
  ): Repertoire | null {
    const all = this.loadRepertoires();
    const idx = all.findIndex((r) => r.id === repId);
    if (idx < 0) return null;

    const rep: Repertoire = {
      ...all[idx],
      positions: { ...all[idx].positions },
      updatedAt: new Date().toISOString(),
    };

    const chess = options?.startFen ? new Chess(options.startFen) : new Chess();
    const sanHistory: string[] = [];

    for (let i = 0; i < sanMoves.length; i++) {
      const fenBefore = chess.fen();
      const fenKey = normalizeOpeningFenKey(fenBefore);
      const sideToMove = chess.turn();
      const mv = chess.move(sanMoves[i]);
      if (!mv) break;

      const uci = mv.from + mv.to + (mv.promotion || '');
      const existingNode = rep.positions[fenKey] || {
        fenKey,
        fen: fenBefore,
        sanPath: [...sanHistory],
        sideToMove,
        candidates: [],
      };

      const isPlayerMove = sideToMove === rep.side;
      const isLastMove = i === sanMoves.length - 1;
      const existingCandIdx = existingNode.candidates.findIndex(
        (c) => c.uci.toLowerCase() === uci.toLowerCase()
      );

      if (existingCandIdx < 0) {
        const cand: RepertoireCandidateMove = {
          uci,
          san: mv.san,
          tag: isLastMove && options?.tag ? options.tag : existingNode.candidates.length === 0 ? 'main' : 'alternative',
          priority: existingNode.candidates.length === 0 ? 'high' : 'normal',
          comment: isLastMove ? options?.comment : undefined,
          isOpponentResponse: !isPlayerMove,
        };
        existingNode.candidates = [...existingNode.candidates, cand];
      } else if (isLastMove && (options?.tag || options?.comment)) {
        const updatedCand = { ...existingNode.candidates[existingCandIdx] };
        if (options.tag) updatedCand.tag = options.tag;
        if (options.comment) updatedCand.comment = options.comment;
        existingNode.candidates = [
          ...existingNode.candidates.slice(0, existingCandIdx),
          updatedCand,
          ...existingNode.candidates.slice(existingCandIdx + 1),
        ];
      }

      if (isLastMove && options?.comment) {
        existingNode.note = options.comment;
      }

      rep.positions[fenKey] = existingNode;
      sanHistory.push(mv.san);
    }

    all[idx] = rep;
    this.saveRepertoires(all);
    return rep;
  }

  /**
   * Removes a specific branch/candidate move from a position node in the repertoire.
   */
  static removeBranchMove(repId: string, fenKey: string, uci: string): Repertoire | null {
    const all = this.loadRepertoires();
    const idx = all.findIndex((r) => r.id === repId);
    if (idx < 0) return null;

    const rep = { ...all[idx], positions: { ...all[idx].positions }, updatedAt: new Date().toISOString() };
    const node = rep.positions[fenKey];
    if (!node) return rep;

    const remaining = node.candidates.filter((c) => c.uci.toLowerCase() !== uci.toLowerCase());
    if (remaining.length === 0) {
      delete rep.positions[fenKey];
    } else {
      rep.positions[fenKey] = { ...node, candidates: remaining };
    }
    all[idx] = rep;
    this.saveRepertoires(all);
    return rep;
  }

  /**
   * Imports a PGN (including multi-line / variation-containing PGNs or simple PGNs) into a repertoire.
   */
  static importPgnIntoRepertoire(repId: string, pgnText: string): { repertoire: Repertoire | null; importedMoves: number } {
    const chess = new Chess();
    try {
      chess.loadPgn(pgnText);
      const sans = chess.history();
      if (sans.length === 0) return { repertoire: null, importedMoves: 0 };
      const rep = this.addLineFromSanMoves(repId, sans, { tag: 'main' });
      return { repertoire: rep, importedMoves: sans.length };
    } catch {
      // Try raw space-separated SAN tokens as fallback
      const tokens = pgnText
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\{[^}]*\}/g, ' ')
        .replace(/\d+\.+/g, ' ')
        .replace(/(1-0|0-1|1\/2-1\/2|\*)/g, ' ')
        .split(/\s+/)
        .filter(Boolean);
      if (tokens.length === 0) return { repertoire: null, importedMoves: 0 };
      const rep = this.addLineFromSanMoves(repId, tokens, { tag: 'main' });
      return { repertoire: rep, importedMoves: tokens.length };
    }
  }

  /**
   * Exports all paths in the repertoire as valid PGN text (preserving comments & variations).
   */
  static exportRepertoireAsPgn(rep: Repertoire): string {
    const startChess = new Chess();
    const startKey = normalizeOpeningFenKey(startChess.fen());

    const buildLine = (fen: string, visited: Set<string>, depth = 0): string => {
      if (depth > 30) return '';
      const c = new Chess(fen);
      const key = normalizeOpeningFenKey(fen);
      const node = rep.positions[key];
      if (!node || node.candidates.length === 0 || visited.has(key)) return '';

      visited.add(key);
      const primary = node.candidates[0];
      const moveNum = c.moveNumber();
      const isW = c.turn() === 'w';
      const mv = c.move({
        from: primary.uci.slice(0, 2) as Square,
        to: primary.uci.slice(2, 4) as Square,
        promotion: (primary.uci.slice(4, 5) || undefined) as any,
      });
      if (!mv) return '';

      let out = isW ? `${moveNum}. ${mv.san}` : `${moveNum}... ${mv.san}`;
      if (primary.comment) out += ` {${primary.comment}}`;

      // Export alternative branches inside PGN parentheses
      for (const alt of node.candidates.slice(1)) {
        const altChess = new Chess(fen);
        const amv = altChess.move({
          from: alt.uci.slice(0, 2) as Square,
          to: alt.uci.slice(2, 4) as Square,
          promotion: (alt.uci.slice(4, 5) || undefined) as any,
        });
        if (amv) {
          const altPrefix = isW ? `${moveNum}. ${amv.san}` : `${moveNum}... ${amv.san}`;
          const altTail = buildLine(altChess.fen(), new Set(visited), depth + 1);
          out += ` (${altPrefix}${alt.comment ? ` {${alt.comment}}` : ''}${altTail ? ` ${altTail}` : ''})`;
        }
      }

      const rest = buildLine(c.fen(), visited, depth + 1);
      if (rest) out += ` ${rest}`;
      return out;
    };

    const movesPgn = buildLine(startChess.fen(), new Set<string>());
    const header = [
      `[Event "${rep.name}"]`,
      `[Site "Chess Review Opening Academy"]`,
      `[White "${rep.side === 'w' ? 'Repertoire Player' : 'Opponent'}"]`,
      `[Black "${rep.side === 'b' ? 'Repertoire Player' : 'Opponent'}"]`,
      `[Result "*"]`,
      rep.positions[startKey] ? '' : '',
    ]
      .filter(Boolean)
      .join('\n');

    return `${header}\n\n${movesPgn || '*'} *`;
  }

  /**
   * Builds decision-level training challenges for a repertoire.
   */
  static buildTrainingQueue(
    rep: Repertoire,
    mode: 'learn' | 'mainline' | 'all' | 'random' | 'weak' | 'due' = 'all'
  ): OpeningTrainingChallenge[] {
    const masteryMap = this.loadMastery();
    const nowMs = Date.now();
    const nodes = Object.values(rep.positions).filter((n) => n.sideToMove === rep.side && n.candidates.length > 0);

    let filtered = nodes;
    if (mode === 'mainline') {
      filtered = nodes.filter((n) => n.candidates.some((c) => c.tag === 'main' || c.priority === 'high'));
    } else if (mode === 'due') {
      filtered = nodes.filter((n) => {
        const rec = masteryMap[`${rep.id}::${n.fenKey}`];
        return !rec?.nextReviewAt || Date.parse(rec.nextReviewAt) <= nowMs;
      });
    } else if (mode === 'weak') {
      filtered = nodes.filter((n) => {
        const rec = masteryMap[`${rep.id}::${n.fenKey}`];
        return (rec && rec.incorrectAttempts > 0) || n.candidates.some((c) => c.tag === 'needs_study');
      });
      if (filtered.length === 0) filtered = nodes;
    }

    const challenges: OpeningTrainingChallenge[] = filtered.map((n, idx) => ({
      fenKey: n.fenKey,
      fen: n.fen,
      sideToMove: n.sideToMove,
      sanPath: n.sanPath,
      expectedMoves: n.candidates.filter((c) => c.tag !== 'avoid'),
      comment: n.note || n.candidates[0]?.comment,
      lineIndex: idx,
    }));

    if (mode === 'random') {
      return [...challenges].sort(() => Math.random() - 0.5);
    }
    return challenges.sort((a, b) => a.sanPath.length - b.sanPath.length);
  }

  /**
   * Picks the next opponent response stored in the repertoire after `fenAfterUserMove`, if any.
   */
  static getOpponentResponse(rep: Repertoire, fenAfterUserMove: string): RepertoireCandidateMove | null {
    const key = normalizeOpeningFenKey(fenAfterUserMove);
    const node = rep.positions[key];
    if (!node || node.candidates.length === 0 || node.sideToMove === rep.side) return null;
    return node.candidates[0];
  }

  /**
   * Updates SM-2 spaced-repetition mastery at position decision level.
   * Revealed answers NEVER count as independent solves.
   */
  static recordOpeningAttempt(
    repertoireId: string,
    fenKey: string,
    outcome: { solved: boolean; usedHint?: boolean; revealed?: boolean }
  ): OpeningMasteryRecord {
    const all = this.loadMastery();
    const key = `${repertoireId}::${fenKey}`;
    const prev: OpeningMasteryRecord = all[key] || {
      key,
      repertoireId,
      fenKey,
      attempts: 0,
      correctAttempts: 0,
      incorrectAttempts: 0,
      hintsUsed: 0,
      revealedCount: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      masteryLevel: 'new',
    };

    const attempts = prev.attempts + 1;
    const hintsUsed = prev.hintsUsed + (outcome.usedHint ? 1 : 0);
    const revealedCount = prev.revealedCount + (outcome.revealed ? 1 : 0);
    const independentSolve = outcome.solved && !outcome.revealed;
    const correctAttempts = prev.correctAttempts + (independentSolve ? 1 : 0);
    const incorrectAttempts = prev.incorrectAttempts + (!outcome.solved ? 1 : 0);

    let intervalDays = prev.intervalDays;
    let easeFactor = prev.easeFactor;

    if (independentSolve && !outcome.usedHint) {
      if (intervalDays <= 0) intervalDays = 1;
      else if (intervalDays === 1) intervalDays = 3;
      else intervalDays = Math.round(intervalDays * easeFactor);
      easeFactor = Math.min(2.8, easeFactor + 0.1);
    } else if (!outcome.solved || outcome.revealed) {
      intervalDays = 1;
      easeFactor = Math.max(1.3, easeFactor - 0.15);
    }

    const masteryLevel: OpeningMasteryRecord['masteryLevel'] =
      correctAttempts >= 2 && intervalDays >= 3 ? 'mastered' : attempts > 0 ? 'learning' : 'new';

    const now = new Date();
    const nextDate = new Date(now.getTime() + intervalDays * 86400 * 1000);

    const updated: OpeningMasteryRecord = {
      ...prev,
      attempts,
      correctAttempts,
      incorrectAttempts,
      hintsUsed,
      revealedCount,
      intervalDays,
      easeFactor,
      lastPracticedAt: now.toISOString(),
      nextReviewAt: nextDate.toISOString(),
      masteryLevel,
    };

    all[key] = updated;
    this.saveMastery(all);
    return updated;
  }
}
