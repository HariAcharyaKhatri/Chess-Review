import { Chess } from 'chess.js';
import { PositionEvaluation, EngineTelemetry, BenchmarkResult, EngineScore, EngineLine } from '../types/chess';
import { UciParser } from './uciParser';

export type EngineStatus = 'uninitialized' | 'initializing' | 'ready' | 'evaluating' | 'error';

export interface EvaluateOptions {
  depth?: number;
  timeLimitMs?: number;
  multipv?: number;
  onTelemetry?: (telemetry: EngineTelemetry) => void;
  signal?: AbortSignal;
}

/**
 * Computes candidate URLs for the Stockfish worker script based on
 * current window location, base URI, and Vite configuration.
 */
export function getWorkerCandidateUrls(
  origin: string = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173',
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '/',
  baseUri?: string,
  rawBase: string = import.meta.env.BASE_URL || './'
): string[] {
  const baseDir = pathname.replace(/[^/]*$/, ''); // keeps trailing slash

  const candidates: string[] = [];

  // Candidate 1: relative to current base directory (handles subpaths like /Chess-Review/)
  try {
    candidates.push(new URL('engines/stockfish.js', origin + baseDir).href);
  } catch {}

  // Candidate 2: first segment of path (standard GitHub Pages repo path: /<repo-name>/engines/stockfish.js)
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > 0 && !segments[0].includes('.')) {
    try {
      candidates.push(new URL(`/${segments[0]}/engines/stockfish.js`, origin).href);
    } catch {}
  }

  // Candidate 3: root /engines/stockfish.js
  try {
    candidates.push(new URL('/engines/stockfish.js', origin).href);
  } catch {}

  // Candidate 4: baseUri if available
  if (baseUri) {
    try {
      const docBaseDir = baseUri.split(/[?#]/)[0].replace(/[^/]*$/, '');
      candidates.push(new URL('engines/stockfish.js', docBaseDir).href);
    } catch {}
  }

  // Candidate 5: Vite BASE_URL if explicitly configured and not default './' or '/'
  if (rawBase && rawBase !== './' && rawBase !== '/') {
    try {
      const cleanBase = rawBase.startsWith('/') ? rawBase : '/' + rawBase;
      const finalBase = cleanBase.endsWith('/') ? cleanBase : cleanBase + '/';
      candidates.push(new URL(`${finalBase}engines/stockfish.js`, origin).href);
    } catch {}
  }

  return Array.from(new Set(candidates));
}

export class EngineClient {
  private worker: Worker | null = null;
  private workerBlobUrl: string | null = null;
  private resolvedWorkerUrl: string | null = null;
  private status: EngineStatus = 'uninitialized';
  private currentResolve: ((evalResult: PositionEvaluation) => void) | null = null;
  private currentReject: ((err: Error) => void) | null = null;
  private currentTelemetryCallback: ((telemetry: EngineTelemetry) => void) | null = null;
  private latestEvaluation: PositionEvaluation | null = null;
  private latestMultiPvLines = new Map<number, EngineLine>();
  private currentMultiPv = 1;
  private currentEvaluatingFen: string | null = null;
  private isEvaluating = false;
  private isStopping = false;
  private initPromise: Promise<void> | null = null;
  private lastError: string | null = null;
  private engineVersionString: string = 'Stockfish WASM';

  // Ready listener for sequential command synchronization
  private readyResolve: (() => void) | null = null;
  private workerFactory?: () => Promise<{ worker: Worker; workerUrl: string; blobUrl?: string }>;

  constructor(
    workerFactory?: () => Promise<{ worker: Worker; workerUrl: string; blobUrl?: string }>
  ) {
    this.workerFactory = workerFactory;
  }

  public getStatus(): EngineStatus {
    return this.status;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public getVersion(): string {
    return this.engineVersionString;
  }

  public getResolvedWorkerUrl(): string | null {
    return this.resolvedWorkerUrl;
  }

  /**
   * Discovers and instantiates the Stockfish Worker using candidate URL probing
   * and Blob URL creation for 100% reliable cross-environment loading.
   */
  private async createWorker(): Promise<{ worker: Worker; workerUrl: string; blobUrl?: string }> {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      throw new Error('Web Workers are not available in this environment.');
    }

    const docBase = typeof document !== 'undefined' ? document.baseURI : undefined;
    const uniqueCandidates = getWorkerCandidateUrls(
      window.location.origin,
      window.location.pathname,
      docBase,
      import.meta.env.BASE_URL
    );

    let lastProbeError = '';

    // Probe candidates with fetch to find the script and create a reliable Blob worker
    for (const candidateUrl of uniqueCandidates) {
      try {
        const resp = await fetch(candidateUrl);
        if (!resp.ok) {
          lastProbeError = `HTTP ${resp.status} ${resp.statusText} from ${candidateUrl}`;
          continue;
        }

        const contentType = resp.headers.get('content-type') || '';
        if (contentType.includes('text/html')) {
          lastProbeError = `Received text/html instead of javascript from ${candidateUrl}`;
          continue;
        }

        const scriptText = await resp.text();
        if (
          !scriptText.includes('uci_command') &&
          !scriptText.includes('Stockfish') &&
          !scriptText.includes('Module')
        ) {
          lastProbeError = `File at ${candidateUrl} did not match expected Stockfish engine signature`;
          continue;
        }

        // Script content validated! Create Blob worker for optimal cross-origin / path resilience
        try {
          const blob = new Blob([scriptText], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          const worker = new Worker(blobUrl);
          return { worker, workerUrl: candidateUrl, blobUrl };
        } catch (blobErr) {
          console.warn('Blob worker creation failed, falling back to direct URL worker:', blobErr);
          const worker = new Worker(candidateUrl);
          return { worker, workerUrl: candidateUrl };
        }
      } catch (fetchErr: any) {
        lastProbeError = `Fetch failed for ${candidateUrl}: ${fetchErr?.message || fetchErr}`;
      }
    }

    // Direct fallback if all fetch requests failed (e.g. strict CORS or offline with cached assets)
    const fallbackUrl = uniqueCandidates[0] || new URL('engines/stockfish.js', window.location.href).href;
    try {
      const worker = new Worker(fallbackUrl);
      return { worker, workerUrl: fallbackUrl };
    } catch (directErr: any) {
      throw new Error(
        `Failed to initialize Stockfish worker. Probed: ${uniqueCandidates.join(', ')}. Details: ${lastProbeError || directErr?.message || directErr}`
      );
    }
  }

  /**
   * Initializes the Stockfish Web Worker and executes the UCI handshake.
   * Enforces bounded timeouts for both `uciok` and `readyok`.
   */
  public async init(timeoutMs: number = 15000): Promise<void> {
    if (this.status === 'ready') return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      this.status = 'initializing';
      this.lastError = null;

      let workerRef: Worker | null = null;
      let targetUrl = '';

      try {
        const { worker, workerUrl, blobUrl } = this.workerFactory
          ? await this.workerFactory()
          : await this.createWorker();
        workerRef = worker;
        this.worker = worker;
        this.resolvedWorkerUrl = workerUrl;
        targetUrl = workerUrl;
        if (blobUrl) {
          this.workerBlobUrl = blobUrl;
        }
      } catch (err: any) {
        const msg = err.message || `Failed to create Stockfish Worker: ${err}`;
        this.status = 'error';
        this.lastError = msg;
        this.initPromise = null;
        throw new Error(msg);
      }

      await new Promise<void>((resolve, reject) => {
        let uciOkReceived = false;
        let readyOkReceived = false;

        const timeout = setTimeout(() => {
          if (!readyOkReceived) {
            const err = new Error(
              !uciOkReceived
                ? `Stockfish engine initialization timed out. Failed to receive uciok from ${targetUrl}`
                : `Stockfish engine initialization timed out waiting for readyok after uciok from ${targetUrl}`
            );
            this.status = 'error';
            this.lastError = err.message;
            this.initPromise = null;
            this.destroy();
            reject(err);
          }
        }, timeoutMs);

        workerRef!.onmessage = (e: MessageEvent) => {
          const line = typeof e.data === 'string' ? e.data.trim() : '';

          if (line.startsWith('id name ')) {
            this.engineVersionString = line.replace('id name ', '').trim();
          }

          if (line === 'uciok') {
            uciOkReceived = true;
            this.worker?.postMessage('isready');
          } else if (line === 'readyok') {
            readyOkReceived = true;
            clearTimeout(timeout);
            this.status = 'ready';
            if (this.readyResolve) {
              const res = this.readyResolve;
              this.readyResolve = null;
              res();
            }
            resolve();
          } else {
            this.handleEngineLine(line);
          }
        };

        workerRef!.onerror = (err: ErrorEvent) => {
          clearTimeout(timeout);
          console.error('[ENGINE ONERROR]', err);
          const detail = err.message ? `: ${err.message}` : '';
          const msg = `Stockfish Worker encountered an error${detail} (loaded from ${targetUrl})`;
          console.error(msg, err);
          this.status = 'error';
          this.lastError = msg;
          this.initPromise = null;
          if (this.currentReject) {
            const rejectFn = this.currentReject;
            this.currentReject = null;
            this.currentResolve = null;
            rejectFn(new Error(msg));
          }
          this.destroy();
          reject(new Error(msg));
        };

        // Send initial UCI handshake
        workerRef!.postMessage('uci');
      });
    })();

    return this.initPromise;
  }

  private handleEngineLine(line: string) {
    if (this.isStopping || !this.isEvaluating) {
      return;
    }

    if (line.startsWith('info ')) {
      const parsed = UciParser.parseInfoLine(line);
      if (parsed && parsed.score) {
        // UCI specification: Stockfish reports score from the perspective of the side to move in that FEN.
        // We normalize to White's perspective (positive = white advantage) as required by EngineScore.
        const fenTurn = this.currentEvaluatingFen
          ? (this.currentEvaluatingFen.split(' ')[1] as 'w' | 'b')
          : 'w';
        const normalizedScore: EngineScore = {
          type: parsed.score.type,
          value:
            parsed.score.type === 'mate' && parsed.score.value === 0
              ? fenTurn === 'b'
                ? 1
                : -1
              : fenTurn === 'b'
              ? -parsed.score.value
              : parsed.score.value,
        };
        const mpv = parsed.multipv || 1;
        const pvArr = parsed.pv || [];

        this.latestMultiPvLines.set(mpv, {
          multipv: mpv,
          depth: parsed.depth || 1,
          score: normalizedScore,
          pv: pvArr,
          bestMove: parsed.bestMove || pvArr[0] || '',
        });

        const sortedLines = Array.from(this.latestMultiPvLines.values()).sort(
          (a, b) => a.multipv - b.multipv
        );

        // Keep primary latestEvaluation strictly tied to MultiPV line 1
        if (mpv === 1 || !this.latestEvaluation) {
          this.latestEvaluation = {
            score: normalizedScore,
            depth: parsed.depth || 1,
            seldepth: parsed.seldepth,
            bestMove: parsed.bestMove || (this.latestEvaluation ? this.latestEvaluation.bestMove : ''),
            pv: pvArr,
            topLines: sortedLines,
            nodes: parsed.nodes,
            nps: parsed.nps,
            timeMs: parsed.timeMs,
            currmove: parsed.currmove,
            currmovenumber: parsed.currmovenumber,
            hashfull: parsed.hashfull,
          };
        } else if (this.latestEvaluation) {
          this.latestEvaluation.topLines = sortedLines;
        }

        if (this.currentTelemetryCallback && this.latestEvaluation) {
          const primary = this.latestEvaluation;
          const telemetry: EngineTelemetry = {
            depth: primary.depth || 1,
            seldepth: primary.seldepth,
            score: primary.score,
            nodes: parsed.nodes ?? primary.nodes ?? 0,
            nps: parsed.nps ?? primary.nps ?? 0,
            timeMs: parsed.timeMs ?? primary.timeMs ?? 0,
            pv: primary.pv || [],
            topLines: sortedLines,
            bestMove: primary.bestMove || (primary.pv && primary.pv[0]) || '',
            currmove: parsed.currmove,
            currmovenumber: parsed.currmovenumber,
            hashfull: parsed.hashfull,
            rawScoreString: UciParser.formatScore(primary.score),
          };
          this.currentTelemetryCallback(telemetry);
        }
      }
    } else if (line.startsWith('bestmove ')) {
      const parsed = UciParser.parseBestMove(line);
      if (parsed) {
        const finalEval: PositionEvaluation = this.latestEvaluation || {
          score: { type: 'cp', value: 0 },
          depth: 1,
          bestMove: parsed.bestMove,
          pv: [parsed.bestMove],
        };

        finalEval.bestMove = parsed.bestMove;
        this.isEvaluating = false;
        this.status = 'ready';
        this.currentTelemetryCallback = null;
        this.currentEvaluatingFen = null;

        if (this.currentResolve) {
          const resolve = this.currentResolve;
          this.currentResolve = null;
          this.currentReject = null;
          resolve(finalEval);
        }
      }
    }
  }

  /**
   * Waits for the engine to confirm it is idle and ready for the next task.
   */
  public async waitUntilReady(timeoutMs: number = 3000): Promise<void> {
    if (!this.worker || this.status === 'error') return;
    return new Promise<void>((resolve) => {
      let resolved = false;
      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          this.readyResolve = null;
          resolve();
        }
      }, timeoutMs);

      this.readyResolve = () => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timer);
          resolve();
        }
      };
      this.worker?.postMessage('isready');
    });
  }

  /**
   * Evaluates a chess position given its FEN and options.
   * Includes controlled single-retry recovery if a cold worker stalls or times out.
   */
  public async evaluatePosition(
    fen: string,
    optionsOrDepth: EvaluateOptions | number = 12,
    legacyTimeLimitMs: number = 3000,
    legacySignal?: AbortSignal
  ): Promise<PositionEvaluation> {
    let depth = 12;
    let timeLimitMs = 3000;
    let multipv = 1;
    let onTelemetry: ((t: EngineTelemetry) => void) | undefined;
    let signal: AbortSignal | undefined;

    if (typeof optionsOrDepth === 'number') {
      depth = optionsOrDepth;
      timeLimitMs = legacyTimeLimitMs;
      signal = legacySignal;
    } else {
      depth = optionsOrDepth.depth || 12;
      timeLimitMs = optionsOrDepth.timeLimitMs || 3000;
      multipv = Math.max(1, Math.min(5, optionsOrDepth.multipv || 1));
      onTelemetry = optionsOrDepth.onTelemetry;
      signal = optionsOrDepth.signal;
    }

    if (signal?.aborted) {
      throw new DOMException('Evaluation aborted', 'AbortError');
    }

    // Fast terminal check: Stockfish 10 asm.js emits `info depth 0 score mate 0` without `bestmove`
    // on checkmate positions, which would otherwise stall for the full safety timeout.
    try {
      const chess = new Chess(fen);
      if (chess.isCheckmate()) {
        const turn = chess.turn();
        return {
          score: { type: 'mate', value: turn === 'b' ? 1 : -1 },
          depth: 0,
          bestMove: '(none)',
          pv: [],
        };
      }
      if (chess.isStalemate() || chess.isInsufficientMaterial()) {
        return {
          score: { type: 'cp', value: 0 },
          depth: 0,
          bestMove: '(none)',
          pv: [],
        };
      }
    } catch {
      // Ignore FEN parse edge cases and proceed normally
    }

    const maxAttempts = 2;
    let lastErr: any = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) {
        throw new DOMException('Evaluation aborted', 'AbortError');
      }

      try {
        return await this.executeSingleSearch(fen, depth, timeLimitMs, multipv, onTelemetry, signal);
      } catch (err: any) {
        lastErr = err;
        if (err?.name === 'AbortError' || signal?.aborted || attempt === maxAttempts) {
          throw err;
        }
        // Reset stalled worker and retry once cleanly without requiring browser reload
        console.warn(`[EngineClient] Search attempt ${attempt} failed (${err?.message}). Resetting worker and retrying...`);
        this.destroy();
      }
    }

    throw lastErr || new Error('Stockfish search failed.');
  }

  private async executeSingleSearch(
    fen: string,
    depth: number,
    timeLimitMs: number,
    multipv: number,
    onTelemetry?: (t: EngineTelemetry) => void,
    signal?: AbortSignal
  ): Promise<PositionEvaluation> {
    await this.init();

    if (!this.worker || this.status === 'error') {
      throw new Error(`Stockfish engine is unavailable: ${this.lastError || 'Engine not initialized'}`);
    }

    // If already evaluating or awaiting a stop acknowledgment, synchronize cleanly via UCI isready
    if (this.isEvaluating || this.isStopping) {
      await this.stopAndWait();
    }

    if (signal?.aborted) {
      throw new DOMException('Evaluation aborted', 'AbortError');
    }

    if (multipv !== this.currentMultiPv) {
      this.currentMultiPv = multipv;
      this.worker?.postMessage(`setoption name MultiPV value ${multipv}`);
      await this.waitUntilReady(3000);
    }

    if (signal?.aborted) {
      throw new DOMException('Evaluation aborted', 'AbortError');
    }

    return new Promise<PositionEvaluation>((resolve, reject) => {
      this.isEvaluating = true;
      this.status = 'evaluating';
      this.latestEvaluation = null;
      this.latestMultiPvLines.clear();
      this.currentEvaluatingFen = fen;
      this.currentResolve = resolve;
      this.currentReject = reject;
      this.currentTelemetryCallback = onTelemetry || null;

      // Handle abort signal
      let abortHandler: (() => void) | null = null;
      if (signal) {
        if (signal.aborted) {
          this.stop();
          reject(new DOMException('Evaluation aborted', 'AbortError'));
          return;
        }
        abortHandler = () => {
          this.stop();
          reject(new DOMException('Evaluation aborted', 'AbortError'));
        };
        signal.addEventListener('abort', abortHandler, { once: true });
      }

      // Generous safety timeout accounting for cold WASM compilation & hash allocation
      const safetyTimeoutMs = Math.max(8000, timeLimitMs + 6000);
      const timer = setTimeout(() => {
        if (this.isEvaluating) {
          this.stop();
          if (this.latestEvaluation) {
            resolve(this.latestEvaluation);
          } else {
            reject(new Error('Search timed out before receiving engine evaluation.'));
          }
        }
      }, safetyTimeoutMs);

      this.worker?.postMessage(`position fen ${fen}`);
      this.worker?.postMessage(`go depth ${depth} movetime ${timeLimitMs}`);

      // Clear timer and remove event listener on complete or reject
      const origResolve = this.currentResolve;
      this.currentResolve = (result) => {
        clearTimeout(timer);
        if (signal && abortHandler) {
          signal.removeEventListener('abort', abortHandler);
        }
        this.currentEvaluatingFen = null;
        origResolve?.(result);
      };

      const origReject = this.currentReject;
      this.currentReject = (err) => {
        clearTimeout(timer);
        if (signal && abortHandler) {
          signal.removeEventListener('abort', abortHandler);
        }
        this.currentEvaluatingFen = null;
        origReject?.(err);
      };
    });
  }

  /**
   * Sets a UCI engine option (e.g. Threads, Hash).
   */
  public setOption(name: string, value: string | number): void {
    if (this.worker && (this.status === 'ready' || this.status === 'evaluating')) {
      this.worker.postMessage(`setoption name ${name} value ${value}`);
    }
  }

  /**
   * Applies configured thread and hash table settings to the engine.
   */
  public applySettings(threads?: number, hashMb?: number): void {
    if (threads && threads >= 1) {
      this.setOption('Threads', threads);
    }
    if (hashMb && hashMb >= 4) {
      this.setOption('Hash', hashMb);
    }
  }

  /**
   * Stops the current search.
   */
  public stop(): void {
    if (this.worker && this.isEvaluating) {
      this.isStopping = true;
      this.worker.postMessage('stop');
      this.isEvaluating = false;
      this.status = 'ready';
      this.currentResolve = null;
      this.currentReject = null;
      this.currentTelemetryCallback = null;
      this.currentEvaluatingFen = null;
    }
  }

  /**
   * Stops search and waits until the engine confirms readyok.
   */
  public async stopAndWait(): Promise<void> {
    this.stop();
    await this.waitUntilReady();
    this.isStopping = false;
  }

  /**
   * Benchmarks the local Stockfish WASM engine using standard positions.
   * Measures actual elapsed time, total nodes searched, and real measured NPS.
   */
  public async runBenchmark(
    targetDepth: number = 10,
    positions: string[] = [
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      'r1bqkb1r/pppp1ppp/2n5/4p3/2B1n3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5',
      'r1b1k2r/ppppqppp/2n5/4P3/2B5/1Q3N2/PB1b1PPP/R4RK1 b kq - 1 11',
    ]
  ): Promise<BenchmarkResult> {
    await this.init();

    let totalNodes = 0;
    const startTime = performance.now();

    for (const fen of positions) {
      const res = await this.evaluatePosition(fen, {
        depth: targetDepth,
        timeLimitMs: 8000,
      });
      totalNodes += res.nodes || 0;
    }

    const elapsedMs = Math.round(performance.now() - startTime);
    const measuredNps = elapsedMs > 0 ? Math.round((totalNodes / elapsedMs) * 1000) : 0;

    return {
      date: new Date().toISOString(),
      positionsAnalyzed: positions.length,
      totalNodes,
      elapsedMs,
      measuredNps,
      depth: targetDepth,
      deviceCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
      deviceMemoryGb: typeof navigator !== 'undefined' ? (navigator as any).deviceMemory : undefined,
    };
  }

  /**
   * Destroys worker instance and releases allocated blob resources.
   */
  public destroy(): void {
    if (this.worker) {
      try {
        this.worker.postMessage('quit');
      } catch {
        // Ignore if already terminated
      }
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workerBlobUrl) {
      try {
        URL.revokeObjectURL(this.workerBlobUrl);
      } catch {}
      this.workerBlobUrl = null;
    }
    this.status = 'uninitialized';
    this.initPromise = null;
    this.isEvaluating = false;
    this.isStopping = false;
    this.currentMultiPv = 1;
    this.latestMultiPvLines.clear();
    this.currentResolve = null;
    this.currentReject = null;
    this.currentTelemetryCallback = null;
  }
}

// Export singleton instance for reuse across pages
export const engineClient = new EngineClient();

if (typeof window !== 'undefined') {
  (window as any).engineClient = engineClient;
}
