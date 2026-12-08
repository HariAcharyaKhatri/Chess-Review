import { Chess } from 'chess.js';
import {
  HumanMoveCandidate,
  HumanPredictionComparison,
  HumanPredictionResult,
  HumanSkillPreset,
  PositionEvaluation,
  WdlProbability,
} from '../types/chess';
import { getWorkerCandidateUrls } from '../engine/engineClient';
import { UciParser } from '../engine/uciParser';
import { PositionService } from '../chess/positionService';
import { AccuracyService } from '../chess/accuracy';

export const MAIA_RATING_SCALE_NOTE =
  'Conditioned on the Lichess human rating scale (600–2600 active range). Lichess ratings typically run higher than FIDE/USCF over-the-board ratings.';

export const HUMAN_SKILL_PRESETS: Record<
  Exclude<HumanSkillPreset, 'custom'>,
  { label: string; shortLabel: string; elo: number; description: string }
> = {
  beginner: { label: 'Beginner (~800)', shortLabel: '800', elo: 800, description: 'Developing basic tactics and openings' },
  intermediate: { label: 'Intermediate (~1200)', shortLabel: '1200', elo: 1200, description: 'Club novice finding one-to-two move motifs' },
  advanced: { label: 'Advanced (~1600)', shortLabel: '1600', elo: 1600, description: 'Experienced club tactical & positional play' },
  expert: { label: 'Expert (~1900)', shortLabel: '1900', elo: 1900, description: 'Strong tournament candidate level' },
  master: { label: 'Master (~2200)', shortLabel: '2200', elo: 2200, description: 'Titled rapid/blitz intuition band' },
  grandmaster: { label: 'Grandmaster (~2500)', shortLabel: '2500', elo: 2500, description: 'Top titled Lichess human band' },
};

export type MaiaInitStage = 'idle' | 'downloading' | 'initializing' | 'ready' | 'error';

export interface MaiaProgress {
  stage: MaiaInitStage;
  loadedBytes: number;
  totalBytes: number;
  percentage: number | null;
  message: string;
}

export interface PredictHumanOptions {
  fen: string;
  priorFens?: string[];
  selfElo: number;
  oppoElo?: number;
  topN?: number;
  engineEval?: PositionEvaluation | null;
  humanTopAfterEval?: PositionEvaluation | null;
}

/**
 * Clamps human Elo to Maia-3's well-calibrated human rating distribution [600, 2600].
 */
export function clampMaiaElo(elo: number): number {
  if (!Number.isFinite(elo)) return 1500;
  return Math.max(600, Math.min(2600, Math.round(elo)));
}

/**
 * Normalizes a policy map so all legal probabilities are finite, non-negative, and sum to 1.0,
 * returning sorted top-N candidates plus the exact "Other moves" tail probability.
 */
export function extractTopHumanMoves(
  fen: string,
  moveProbabilities: Map<string, number>,
  topN: number = 5
): { topMoves: HumanMoveCandidate[]; otherProbability: number; entropyBits: number } {
  const entries = Array.from(moveProbabilities.entries())
    .filter(([, p]) => Number.isFinite(p) && p > 0)
    .sort((a, b) => b[1] - a[1]);

  const totalMass = entries.reduce((sum, [, p]) => sum + p, 0) || 1;

  let entropyBits = 0;
  const normalized = entries.map(([uci, rawProb]) => {
    const p = rawProb / totalMass;
    if (p > 1e-9) {
      entropyBits -= p * Math.log2(p);
    }
    return { uci, p };
  });

  const topSlice = normalized.slice(0, Math.max(1, topN));
  const topSum = topSlice.reduce((sum, item) => sum + item.p, 0);
  const otherProbability = Math.max(0, Math.min(1, 1 - topSum));

  const topMoves: HumanMoveCandidate[] = topSlice.map(({ uci, p }) => ({
    uci,
    san: PositionService.uciToSan(fen, uci) || uci,
    probability: p,
    percentage: Math.round(p * 1000) / 10,
  }));

  return {
    topMoves,
    otherProbability: Math.round(otherProbability * 10000) / 10000,
    entropyBits: Math.round(entropyBits * 100) / 100,
  };
}

/**
 * Computes Human vs Engine analytical comparison metrics (agreement, diversity/entropy, eval gap).
 */
export function buildHumanEngineComparison(
  fen: string,
  turn: 'w' | 'b',
  topMoves: HumanMoveCandidate[],
  entropyBits: number,
  engineEval?: PositionEvaluation | null,
  humanTopAfterEval?: PositionEvaluation | null
): HumanPredictionComparison | undefined {
  if (topMoves.length === 0 || !engineEval || !engineEval.bestMove || engineEval.bestMove === '(none)') {
    return undefined;
  }

  const humanTop = topMoves[0];
  const engineBestSan = engineEval.bestMoveSan || PositionService.uciToSan(fen, engineEval.bestMove) || engineEval.bestMove;
  const agreesWithEngine = humanTop.uci.toLowerCase() === engineEval.bestMove.toLowerCase();

  let evalDifferenceCp: number | null = agreesWithEngine ? 0 : null;
  if (!agreesWithEngine && AccuracyService.isValidScore(engineEval.score)) {
    const matchingMultiPv = engineEval.topLines?.find(
      (line) => line.bestMove.toLowerCase() === humanTop.uci.toLowerCase()
    );
    const comparisonScore = matchingMultiPv?.score || humanTopAfterEval?.score;
    if (comparisonScore && AccuracyService.isValidScore(comparisonScore)) {
      evalDifferenceCp = AccuracyService.calculateCentipawnLoss(engineEval.score, comparisonScore, turn);
    }
  }

  let moveDiversityLabel: HumanPredictionComparison['moveDiversityLabel'] = 'Balanced';
  let positionComplexity: HumanPredictionComparison['positionComplexity'] = 'Moderate';
  if (entropyBits < 1.0 || humanTop.probability > 0.78) {
    moveDiversityLabel = 'Sharp / Forced';
    positionComplexity = 'Low';
  } else if (entropyBits < 1.85) {
    moveDiversityLabel = 'Focused';
    positionComplexity = 'Moderate';
  } else if (entropyBits >= 2.6) {
    moveDiversityLabel = 'Wide / Ambiguous';
    positionComplexity = 'High';
  }

  const nonEngineProb = (() => {
    const engineCand = topMoves.find((c) => c.uci.toLowerCase() === engineEval.bestMove.toLowerCase());
    return Math.round((1 - (engineCand?.probability ?? 0)) * 100);
  })();

  return {
    humanTopMove: humanTop.uci,
    humanTopSan: humanTop.san,
    engineBestMove: engineEval.bestMove,
    engineBestSan,
    agreesWithEngine,
    evalDifferenceCp,
    entropyBits,
    moveDiversityLabel,
    positionComplexity,
    humanMistakeRisk: Math.max(0, Math.min(100, nonEngineProb)),
  };
}

class MaiaHumanService {
  private instance: any = null;
  private loadPromise: Promise<void> | null = null;
  private status: MaiaInitStage = 'idle';
  private lastError: string | null = null;
  private progress: MaiaProgress = {
    stage: 'idle',
    loadedBytes: 0,
    totalBytes: 22550022,
    percentage: null,
    message: 'Maia-3 model not yet loaded (lazy load ~22.6 MB ONNX on enable).',
  };
  private listeners = new Set<(p: MaiaProgress) => void>();
  private predictionCache = new Map<string, HumanPredictionResult>();
  private queue: Promise<any> = Promise.resolve();

  public getStatus(): MaiaInitStage {
    return this.status;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public getProgress(): MaiaProgress {
    return { ...this.progress };
  }

  public onProgress(listener: (p: MaiaProgress) => void): () => void {
    this.listeners.add(listener);
    listener(this.getProgress());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitProgress(update: Partial<MaiaProgress>): void {
    this.progress = { ...this.progress, ...update };
    this.status = this.progress.stage;
    const snap = this.getProgress();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {}
    }
  }

  /**
   * Resolves validated URLs for both `models/maia3_5m.onnx` and `ort/` WASM binaries.
   */
  private async resolveModelAndOrtUrls(): Promise<{ modelUrl: string; ortWasmPaths: string }> {
    const modelCandidates = getWorkerCandidateUrls(
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173',
      typeof window !== 'undefined' ? window.location.pathname : '/',
      typeof document !== 'undefined' ? document.baseURI : undefined,
      import.meta.env.BASE_URL,
      'models/maia3_5m.onnx'
    );

    let lastErr = '';
    for (const candidate of modelCandidates) {
      try {
        const resp = await fetch(candidate, { headers: { Range: 'bytes=0-3' } });
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (resp.ok && !ct.includes('text/html')) {
          if (resp.status === 206) {
            await resp.arrayBuffer();
          } else {
            await resp.body?.cancel?.().catch(() => {});
          }
          const ortWasmPaths = candidate.replace(/models\/maia3_5m\.onnx([?#].*)?$/i, 'ort/');
          return { modelUrl: candidate, ortWasmPaths };
        }
        lastErr = `HTTP ${resp.status} (${ct}) at ${candidate}`;
      } catch (e: any) {
        lastErr = e?.message || String(e);
      }
    }

    throw new Error(`Could not locate local Maia-3 ONNX weights (${lastErr}).`);
  }

  public async init(): Promise<void> {
    if (this.instance?.isLoaded?.()) {
      return;
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = (async () => {
      try {
        this.lastError = null;
        this.emitProgress({
          stage: 'downloading',
          loadedBytes: 0,
          totalBytes: 22550022,
          percentage: 2,
          message: 'Locating Maia-3 5M ONNX weights...',
        });

        const { modelUrl, ortWasmPaths } = await this.resolveModelAndOrtUrls();
        const { Maia3 } = await import('maia3-js/web');

        const isIsolated = typeof self !== 'undefined' && Boolean((self as any).crossOriginIsolated);
        const hwCores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
        const numThreads = isIsolated ? Math.max(1, Math.min(4, Math.floor(hwCores / 2))) : 1;

        const maia = new Maia3({
          variant: '5m',
          url: modelUrl,
          wasmPaths: ortWasmPaths,
          numThreads,
          simd: true,
          proxy: false,
          onProgress: (loaded: number, total: number) => {
            const safeTotal = total > 0 ? total : 22550022;
            const pct = Math.min(95, Math.round((loaded / safeTotal) * 100));
            this.emitProgress({
              stage: 'downloading',
              loadedBytes: loaded,
              totalBytes: safeTotal,
              percentage: pct,
              message: `Downloading Maia-3 neural weights (${(loaded / 1024 / 1024).toFixed(1)} / ${(safeTotal / 1024 / 1024).toFixed(1)} MB)...`,
            });
          },
        });

        this.emitProgress({
          stage: 'initializing',
          percentage: 96,
          message: 'Initializing ONNX Runtime Web session...',
        });

        await maia.load();
        this.instance = maia;

        this.emitProgress({
          stage: 'ready',
          loadedBytes: 22550022,
          totalBytes: 22550022,
          percentage: 100,
          message: 'Maia-3 5M ONNX ready',
        });
      } catch (err: any) {
        const msg = err?.message || 'Failed to initialize Maia-3 ONNX runtime';
        this.lastError = msg;
        this.instance = null;
        this.emitProgress({
          stage: 'error',
          percentage: null,
          message: msg,
        });
        throw new Error(msg);
      } finally {
        if (!this.instance) {
          this.loadPromise = null;
        }
      }
    })();

    return this.loadPromise;
  }

  public async predictHumanMoves(options: PredictHumanOptions): Promise<HumanPredictionResult> {
    const {
      fen,
      priorFens,
      selfElo,
      oppoElo = selfElo,
      topN = 5,
      engineEval,
      humanTopAfterEval,
    } = options;

    const chess = new Chess(fen);
    const turn = chess.turn();
    const clampedSelfElo = clampMaiaElo(selfElo);
    const clampedOppoElo = clampMaiaElo(oppoElo);

    // Terminal positions have zero legal moves — resolve immediately without running ONNX
    if (chess.isCheckmate() || chess.isStalemate() || chess.isInsufficientMaterial() || chess.moves().length === 0) {
      const whiteWon = chess.isCheckmate() && turn === 'b';
      const blackWon = chess.isCheckmate() && turn === 'w';
      const terminalWdl: WdlProbability = {
        white: whiteWon ? 100 : 0,
        draw: whiteWon || blackWon ? 0 : 100,
        black: blackWon ? 100 : 0,
        source: 'terminal',
      };
      return {
        fen,
        turn,
        selfElo,
        oppoElo,
        clampedSelfElo,
        clampedOppoElo,
        ratingScaleNote: MAIA_RATING_SCALE_NOTE,
        modelId: 'maia3-5m',
        modelName: 'Maia-3 5M (ONNX)',
        topMoves: [],
        otherProbability: 0,
        humanWdl: terminalWdl,
        inferenceTimeMs: 0,
      };
    }

    const boundedPrior = (priorFens || []).slice(-7);
    const cacheKey = `${fen}|${boundedPrior.join(',')}|${clampedSelfElo}|${clampedOppoElo}|${topN}`;

    const cached = this.predictionCache.get(cacheKey);
    if (cached) {
      const comparison = buildHumanEngineComparison(
        fen,
        turn,
        cached.topMoves,
        cached.comparison?.entropyBits ?? 0,
        engineEval,
        humanTopAfterEval
      );
      return comparison ? { ...cached, comparison } : cached;
    }

    // Serialize ORT Web calls cleanly to prevent concurrent session race conditions
    const runPrediction = async (): Promise<HumanPredictionResult> => {
      await this.init();
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

      const raw = await this.instance.predict({
        fen,
        priorFens: boundedPrior.length > 0 ? boundedPrior : undefined,
        selfElo: clampedSelfElo,
        oppoElo: clampedOppoElo,
        topK: 0,
      });

      const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      const { topMoves, otherProbability, entropyBits } = extractTopHumanMoves(fen, raw.moves, topN);

      const whiteProb = turn === 'w' ? raw.wdl.win : raw.wdl.loss;
      const blackProb = turn === 'w' ? raw.wdl.loss : raw.wdl.win;
      const humanWdl = UciParser.normalizeWeightsToWdl([whiteProb, raw.wdl.draw, blackProb], 'maia3_value');

      const comparison = buildHumanEngineComparison(
        fen,
        turn,
        topMoves,
        entropyBits,
        engineEval,
        humanTopAfterEval
      );

      const result: HumanPredictionResult = {
        fen,
        turn,
        selfElo,
        oppoElo,
        clampedSelfElo,
        clampedOppoElo,
        ratingScaleNote: MAIA_RATING_SCALE_NOTE,
        modelId: 'maia3-5m',
        modelName: 'Maia-3 5M (ONNX)',
        topMoves,
        otherProbability,
        humanWdl,
        inferenceTimeMs: elapsed,
        comparison,
      };

      if (this.predictionCache.size > 200) {
        const firstKey = this.predictionCache.keys().next().value;
        if (firstKey) this.predictionCache.delete(firstKey);
      }
      this.predictionCache.set(cacheKey, result);
      return result;
    };

    const next = this.queue.then(runPrediction, runPrediction);
    this.queue = next.catch(() => {});
    return next;
  }

  public async clearCacheAndUnload(): Promise<void> {
    this.predictionCache.clear();
    if (this.instance?.close) {
      try {
        await this.instance.close();
      } catch {}
    }
    this.instance = null;
    this.loadPromise = null;
    this.emitProgress({
      stage: 'idle',
      loadedBytes: 0,
      percentage: null,
      message: 'Maia-3 session unloaded.',
    });
  }
}

export const maiaHumanService = new MaiaHumanService();
