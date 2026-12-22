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
  requestedDepth: number;
  multipv: number;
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
  private pending = new Map<string, Promise<PositionEvaluation>>();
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
    // Node-limited searches often finish below the ceiling. Reuse only a fully
    // spent, identical budget. Never pass off achieved depth as target depth.
    const spent = !!params.nodeLimit && (entry.eval.nodes ?? 0) >= params.nodeLimit &&
      entry.requestedDepth === params.depth && entry.multipv === params.multipv;
    if ((!spent && entry.depth < params.depth) || entry.multipv < params.multipv) {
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
    if (evaluation.evalUnavailable || !Number.isFinite(evaluation.score.value)) return;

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
      requestedDepth: params.depth,
    });
    this.stores++;
  }

  // Only identical unrestricted work can share an in-flight search. A failed
  // owner cannot abort a different game. Waiters fall back to their own engine.
  async evaluate(params: SharedEvalCacheKeyParams, search: () => Promise<PositionEvaluation>, signal?: AbortSignal) {
    if (signal?.aborted) throw new DOMException('Analysis aborted', 'AbortError');
    const key = this.buildKey(params);
    if (!key) return search();
    const ready = this.get(params);
    if (ready) return ready;
    const id = [key, params.depth, params.multipv].join('|');
    const owner = this.pending.get(id);
    if (owner) {
      // A skipped game detaches immediately, without stopping the owner's engine.
      await new Promise<void>(resolve => {
        const finish = () => {
          signal?.removeEventListener('abort', finish);
          resolve();
        };
        signal?.addEventListener('abort', finish, { once: true });
        owner.then(finish, finish);
      });
      if (signal?.aborted) throw new DOMException('Analysis aborted', 'AbortError');
      const reused = this.get(params);
      if (reused) return reused;
    }
    const task = search();
    this.pending.set(id, task);
    try {
      const value = await task;
      if (!signal?.aborted && this.pending.get(id) === task) this.set(params, value);
      return value;
    } finally {
      if (this.pending.get(id) === task) this.pending.delete(id);
    }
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
    this.pending.clear();
    this.map.clear();
  }
}
