import { PositionEvaluation } from '../types/chess';

export interface SharedEvalCacheKeyParams {
  fen: string;
  engineId: string;
  engineBuild?: string;
  nnueNetwork?: string;
  depth: number;
  multipv: number;
  depthPriority: boolean;
  timeLimitMs: number;
  nodeLimit?: number;
  hasSearchMovesRestriction?: boolean;
  hasRepetitionContext?: boolean;
}

interface CacheEntry {
  eval: PositionEvaluation;
  depth: number;
  multipv: number;
  createdAt: number;
}

export interface SharedEvalCacheStats {
  hits: number;
  misses: number;
  size: number;
  maxEntries: number;
  evictions: number;
  stores: number;
}

/**
 * Bounded LRU evaluation cache shared safely across parallel batch workers.
 * Only caches unrestricted searches matching exact position + halfmove clock,
 * engine build, NNUE network, depthPriority, timeLimitMs, and multipv compatibility.
 */
export class SharedEvalCache {
  private map = new Map<string, CacheEntry>();
  private maxEntries: number;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private stores = 0;

  constructor(maxEntries = 5000) {
    this.maxEntries = Math.max(100, maxEntries);
  }

  private buildKey(params: SharedEvalCacheKeyParams): string | null {
    // Never cache restricted searchmoves or repetition-sensitive evaluations
    if (params.hasSearchMovesRestriction || params.hasRepetitionContext) {
      return null;
    }
    const fenParts = params.fen.trim().split(/\s+/);
    if (fenParts.length < 4) return null;
    // Include placement, side, castling, ep, AND halfmove clock (50-move rule)
    const positionKey = fenParts.slice(0, 5).join(' ');
    const engineKey = `${params.engineId}|${params.engineBuild || ''}|${params.nnueNetwork || ''}`;
    const budgetKey = `${params.depthPriority ? 'dp' : `t:${params.timeLimitMs}`}|n:${params.nodeLimit || 0}`;
    return `${positionKey}||${engineKey}||${budgetKey}`;
  }

  public get(params: SharedEvalCacheKeyParams): PositionEvaluation | undefined {
    const key = this.buildKey(params);
    if (!key) {
      this.misses++;
      return undefined;
    }
    const entry = this.map.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    // Compatibility guard: cached depth & multipv must satisfy requested minimums
    if (entry.depth < params.depth || entry.multipv < params.multipv) {
      this.misses++;
      return undefined;
    }
    // LRU touch
    this.map.delete(key);
    this.map.set(key, entry);
    this.hits++;
    return entry.eval;
  }

  public set(params: SharedEvalCacheKeyParams, evaluation: PositionEvaluation): void {
    const key = this.buildKey(params);
    if (!key || !evaluation || evaluation.depth <= 0 || !evaluation.score) return;
    if (!Number.isFinite(evaluation.score.value)) return;

    const existing = this.map.get(key);
    if (
      existing &&
      existing.depth > evaluation.depth &&
      existing.multipv >= params.multipv
    ) {
      return;
    }

    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
        this.evictions++;
      }
    }

    this.map.set(key, {
      eval: evaluation,
      depth: evaluation.depth,
      multipv: params.multipv,
      createdAt: Date.now(),
    });
    this.stores++;
  }

  public getStats(): SharedEvalCacheStats {
    return {
      hits: this.hits,
      misses: this.misses,
      size: this.map.size,
      maxEntries: this.maxEntries,
      evictions: this.evictions,
      stores: this.stores,
    };
  }

  public clear(): void {
    this.map.clear();
  }
}
