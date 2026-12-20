import { Chess } from 'chess.js';
import {
  PositionEvaluation,
  EngineTelemetry,
  BenchmarkResult,
  EngineScore,
  EngineLine,
  EngineVariant,
  EngineRuntimeId,
  EngineDownloadProgress,
  EngineDiagnostics,
  WdlProbability,
} from '../types/chess';
import { UciParser } from './uciParser';
import { DeviceMonitor } from '../services/deviceMonitor';

export type EngineStatus = 'uninitialized' | 'initializing' | 'ready' | 'evaluating' | 'error';

export interface EvaluateOptions {
  depth?: number;
  timeLimitMs?: number;
  depthPriority?: boolean;
  nodeLimit?: number;
  multipv?: number;
  searchMoves?: string[];
  onTelemetry?: (telemetry: EngineTelemetry) => void;
  signal?: AbortSignal;
}

export interface EngineRuntimeProfile {
  id: EngineRuntimeId;
  label: string;
  scriptFile: string;
  wasmFile?: string;
  expectedWasmBytes?: number;
  defaultNnue: string;
}

export const ENGINE_PROFILES: Record<Exclude<EngineRuntimeId, 'stockfish-10'>, EngineRuntimeProfile> = {
  'stockfish-19-lite-single': {
    id: 'stockfish-19-lite-single',
    label: 'Stockfish 19 NNUE Lite',
    scriptFile: 'engines/stockfish-19-lite-single.js',
    wasmFile: 'engines/stockfish-19-lite-single.wasm',
    expectedWasmBytes: 1845971,
    defaultNnue: 'nn-61e7af4bb97d.nnue',
  },
  'stockfish-19-single': {
    id: 'stockfish-19-single',
    label: 'Stockfish 19 NNUE Full',
    scriptFile: 'engines/stockfish-19-single.js',
    wasmFile: 'engines/stockfish-19-single.wasm',
    expectedWasmBytes: 99169054,
    defaultNnue: 'nn-1a298aa575a0.nnue',
  },
  'stockfish-19-asm': {
    id: 'stockfish-19-asm',
    label: 'Stockfish 19 ASM.js Fallback',
    scriptFile: 'engines/stockfish-19-asm.js',
    defaultNnue: 'nn-61e7af4bb97d.nnue',
  },
};

/**
 * Computes candidate URLs for a static worker or model asset based on
 * current window location, base URI, and Vite configuration.
 */
export function getWorkerCandidateUrls(
  origin: string = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173',
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '/',
  baseUri?: string,
  rawBase: string = import.meta.env.BASE_URL || './',
  assetRelativePath: string = 'engines/stockfish-19-lite-single.js'
): string[] {
  const normalizedAsset = assetRelativePath.replace(/^\/+/, '');
  const baseDir = pathname.replace(/[^/]*$/, ''); // keeps trailing slash

  const candidates: string[] = [];

  // Candidate 1: relative to current base directory (handles subpaths like /Chess-Review/)
  try {
    candidates.push(new URL(normalizedAsset, origin + baseDir).href);
  } catch {}

  // Candidate 2: first segment of path (standard GitHub Pages repo path: /<repo-name>/<asset>)
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > 0 && !segments[0].includes('.')) {
    try {
      candidates.push(new URL(`/${segments[0]}/${normalizedAsset}`, origin).href);
    } catch {}
  }

  // Candidate 3: root /<asset>
  try {
    candidates.push(new URL(`/${normalizedAsset}`, origin).href);
  } catch {}

  // Candidate 4: baseUri if available
  if (baseUri) {
    try {
      const docBaseDir = baseUri.split(/[?#]/)[0].replace(/[^/]*$/, '');
      candidates.push(new URL(normalizedAsset, docBaseDir).href);
    } catch {}
  }

  // Candidate 5: Vite BASE_URL if explicitly configured and not default './' or '/'
  if (rawBase && rawBase !== './' && rawBase !== '/') {
    try {
      const cleanBase = rawBase.startsWith('/') ? rawBase : '/' + rawBase;
      const finalBase = cleanBase.endsWith('/') ? cleanBase : cleanBase + '/';
      candidates.push(new URL(`${finalBase}${normalizedAsset}`, origin).href);
    } catch {}
  }

  return Array.from(new Set(candidates));
}

export function deriveMateWdl(score: EngineScore): WdlProbability {
  if (score.value === 0) {
    const whiteWon = !Object.is(score.value, -0);
    return {
      white: whiteWon ? 100 : 0,
      draw: 0,
      black: whiteWon ? 0 : 100,
      source: 'stockfish_wdl',
    };
  }
  const whiteWinning = score.value > 0;
  return {
    white: whiteWinning ? 100 : 0,
    draw: 0,
    black: whiteWinning ? 0 : 100,
    source: 'stockfish_wdl',
  };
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

  // Stockfish 19 version, NNUE, WDL, and download progress metadata
  private requestedVariant: EngineVariant = 'auto';
  private currentRuntimeId: EngineRuntimeId | null = null;
  private engineVersionString: string = 'Stockfish 19 Lite WASM';
  private nnueNetworkString: string = 'nn-61e7af4bb97d.nnue';
  private supportsWdl: boolean = false;
  private fallbackReason: string | undefined;
  private configuredThreads: number = 1;
  private configuredHashMb: number = 32;
  private lastInitMs: number | undefined;
  private lastMeasuredNps: number | undefined;
  private progressState: EngineDownloadProgress = {
    stage: 'idle',
    variant: 'stockfish-19-lite-single',
    loadedBytes: 0,
    totalBytes: 0,
    percentage: null,
    message: 'Engine idle',
  };
  private progressListeners = new Set<(progress: EngineDownloadProgress) => void>();

  // Ready listener for sequential command synchronization
  private readyResolve: (() => void) | null = null;
  private workerFactory?: () => Promise<{ worker: Worker; workerUrl: string; blobUrl?: string; runtimeId?: EngineRuntimeId }>;

  constructor(
    workerFactory?: () => Promise<{ worker: Worker; workerUrl: string; blobUrl?: string; runtimeId?: EngineRuntimeId }>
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

  public getEngineId(): EngineRuntimeId | null {
    return this.currentRuntimeId;
  }

  public getNnueNetwork(): string {
    return this.nnueNetworkString;
  }

  public supportsNativeWdl(): boolean {
    return this.supportsWdl;
  }

  public getRequestedVariant(): EngineVariant {
    return this.requestedVariant;
  }

  public getResolvedWorkerUrl(): string | null {
    return this.resolvedWorkerUrl;
  }

  public getProgress(): EngineDownloadProgress {
    return { ...this.progressState };
  }

  public onProgress(listener: (progress: EngineDownloadProgress) => void): () => void {
    this.progressListeners.add(listener);
    listener(this.getProgress());
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private emitProgress(update: Partial<EngineDownloadProgress>): void {
    this.progressState = {
      ...this.progressState,
      ...update,
    };
    const snapshot = this.getProgress();
    for (const listener of this.progressListeners) {
      try {
        listener(snapshot);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  public getDiagnostics(): EngineDiagnostics {
    const wasmSupported = typeof WebAssembly === 'object' && typeof WebAssembly.validate === 'function';
    const crossOriginIsolated = typeof self !== 'undefined' && Boolean((self as any).crossOriginIsolated);
    return {
      engineId: this.currentRuntimeId,
      engineBuild: this.engineVersionString,
      nnueNetwork: this.nnueNetworkString,
      supportsWdl: this.supportsWdl,
      threads: this.configuredThreads,
      hashMb: this.configuredHashMb,
      wasmSupported,
      crossOriginIsolated,
      assetUrl: this.resolvedWorkerUrl || undefined,
      fallbackReason: this.fallbackReason,
      measuredNps: this.lastMeasuredNps,
      lastInitMs: this.lastInitMs,
    };
  }

  /**
   * Configures desired engine variant ('auto' | 'lite' | 'full').
   * Destroys and re-initializes only if a different concrete runtime is needed.
   */
  public async configureVariant(
    variant: EngineVariant,
    context?: { isBatch?: boolean; targetDepth?: number }
  ): Promise<void> {
    this.requestedVariant = variant;
    const resolved = await this.resolvePreferredRuntimeId(variant, context);
    if (this.currentRuntimeId && this.currentRuntimeId !== resolved && !this.isEvaluating) {
      // Do not switch away from ASM fallback if WASM isn't supported
      if (resolved === 'stockfish-19-asm' || typeof WebAssembly === 'object') {
        this.destroy();
      }
    }
  }

  private async resolvePreferredRuntimeId(
    variant: EngineVariant = this.requestedVariant,
    context?: { isBatch?: boolean; targetDepth?: number }
  ): Promise<Exclude<EngineRuntimeId, 'stockfish-10'>> {
    const wasmSupported = typeof WebAssembly === 'object' && typeof WebAssembly.validate === 'function';
    if (!wasmSupported) {
      return 'stockfish-19-asm';
    }
    try {
      const caps = await DeviceMonitor.getDeviceCapabilities();
      const chosen = DeviceMonitor.resolveAutoEngineVariant(variant, caps, context);
      return chosen === 'full' ? 'stockfish-19-single' : 'stockfish-19-lite-single';
    } catch {
      return variant === 'full' ? 'stockfish-19-single' : 'stockfish-19-lite-single';
    }
  }

  /**
   * Validates that a `.wasm` binary exists at `wasmUrl` and is not HTML (SPA 404 fallback)
   * using an uncached HTTP HEAD request (no body transfer, zero HTTP cache poisoning when servers omit Vary: Range,
   * and zero cancelled GET stream warnings).
   */
  private async validateWasmAsset(wasmUrl: string): Promise<{ ok: boolean; reason?: string }> {
    try {
      const resp = await fetch(wasmUrl, { method: 'HEAD', cache: 'no-store' });
      if (!resp.ok) {
        return { ok: false, reason: `HTTP ${resp.status} ${resp.statusText} from ${wasmUrl}` };
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        return { ok: false, reason: `Received text/html instead of application/wasm from ${wasmUrl}` };
      }

      return { ok: true };
    } catch (err: any) {
      return { ok: false, reason: `WASM probe failed for ${wasmUrl}: ${err?.message || err}` };
    }
  }

  /**
   * Discovers and instantiates a Stockfish 19 Worker for the given runtime profile,
   * validating JS + WASM availability and hooking Stockfish's `progressPort` when available.
   */
  private async createWorkerForProfile(
    profile: EngineRuntimeProfile
  ): Promise<{ worker: Worker; workerUrl: string; blobUrl?: string; runtimeId: EngineRuntimeId; progressPort?: MessagePort }> {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      throw new Error('Web Workers are not available in this environment.');
    }

    const docBase = typeof document !== 'undefined' ? document.baseURI : undefined;
    const uniqueCandidates = getWorkerCandidateUrls(
      window.location.origin,
      window.location.pathname,
      docBase,
      import.meta.env.BASE_URL,
      profile.scriptFile
    );

    const wasmCandidates = profile.wasmFile
      ? getWorkerCandidateUrls(
          window.location.origin,
          window.location.pathname,
          docBase,
          import.meta.env.BASE_URL,
          profile.wasmFile
        )
      : [];

    this.emitProgress({
      stage: 'checking_cache',
      variant: profile.id,
      loadedBytes: 0,
      totalBytes: profile.expectedWasmBytes || 0,
      percentage: 0,
      message: `Checking ${profile.label} assets...`,
    });

    let lastProbeError = '';

    for (let idx = 0; idx < uniqueCandidates.length; idx++) {
      const candidateUrl = uniqueCandidates[idx];
      try {
        const resp = await fetch(candidateUrl);
        if (!resp.ok) {
          lastProbeError = `HTTP ${resp.status} ${resp.statusText} from ${candidateUrl}`;
          continue;
        }

        const contentType = (resp.headers.get('content-type') || '').toLowerCase();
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
          lastProbeError = `File at ${candidateUrl} did not match expected Stockfish signature`;
          continue;
        }

        let resolvedWasmUrl: string | undefined;
        if (profile.wasmFile) {
          // Derive matching wasm URL from the exact base directory that served scriptUrl
          const derivedWasm = candidateUrl.replace(/\.js([?#].*)?$/i, '.wasm');
          const wasmToTry = Array.from(new Set([derivedWasm, ...wasmCandidates]));
          for (const wUrl of wasmToTry) {
            const check = await this.validateWasmAsset(wUrl);
            if (check.ok) {
              resolvedWasmUrl = wUrl;
              break;
            } else {
              lastProbeError = check.reason || lastProbeError;
            }
          }
          if (!resolvedWasmUrl) {
            throw new Error(lastProbeError || `WASM binary unavailable for ${profile.id}`);
          }
        }

        this.emitProgress({
          stage: profile.wasmFile ? 'downloading_wasm' : 'initializing_worker',
          variant: profile.id,
          loadedBytes: 0,
          totalBytes: profile.expectedWasmBytes || 0,
          percentage: 5,
          message: profile.wasmFile
            ? `Loading ${profile.label} (${Math.round((profile.expectedWasmBytes || 0) / 1024 / 1024 * 10) / 10} MB)...`
            : `Starting ${profile.label}...`,
        });

        let worker: Worker;
        let blobUrl: string | undefined;
        try {
          const blob = new Blob([scriptText], { type: 'application/javascript' });
          blobUrl = URL.createObjectURL(blob);
          const workerTarget = resolvedWasmUrl
            ? `${blobUrl}#${encodeURIComponent(resolvedWasmUrl)}`
            : blobUrl;
          worker = new Worker(workerTarget);
        } catch (blobErr) {
          console.warn('Blob worker creation failed, falling back to direct URL worker:', blobErr);
          const directTarget = resolvedWasmUrl
            ? `${candidateUrl}#${encodeURIComponent(resolvedWasmUrl)}`
            : candidateUrl;
          worker = new Worker(directTarget);
          blobUrl = undefined;
        }

        let progressPort: MessagePort | undefined;
        if (profile.wasmFile && typeof MessageChannel !== 'undefined') {
          try {
            const channel = new MessageChannel();
            channel.port1.onmessage = (ev: MessageEvent) => {
              const data = ev.data;
              if (data && typeof data.loaded === 'number') {
                const total = data.total || profile.expectedWasmBytes || 0;
                const pct = total > 0 ? Math.min(99, Math.round((data.loaded / total) * 100)) : null;
                this.emitProgress({
                  stage: 'downloading_wasm',
                  variant: profile.id,
                  loadedBytes: data.loaded,
                  totalBytes: total,
                  percentage: pct,
                  message: data.speedText
                    ? `Downloading ${profile.label}: ${pct ?? 0}% (${data.speedText})`
                    : `Downloading ${profile.label}: ${pct ?? 0}%`,
                });
              }
            };
            worker.postMessage({ progressPort: channel.port2 }, [channel.port2]);
            progressPort = channel.port1;
          } catch {
            // Optional progress channel unsupported
          }
        }

        return {
          worker,
          workerUrl: candidateUrl,
          blobUrl,
          runtimeId: profile.id,
          progressPort,
        };
      } catch (fetchErr: any) {
        lastProbeError = `Fetch failed for ${candidateUrl}: ${fetchErr?.message || fetchErr}`;
      }
    }

    throw new Error(
      `Failed to load ${profile.label}. Probed: ${uniqueCandidates.join(', ')}. Details: ${lastProbeError}`
    );
  }

  /**
   * Initializes the Stockfish Web Worker and executes the UCI handshake.
   * Supports automatic fallback Full -> Lite -> ASM.js and bounded timeouts for `uciok`/`readyok`.
   */
  public async init(timeoutMs?: number): Promise<void> {
    if (this.status === 'ready') return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const initStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.status = 'initializing';
      this.lastError = null;
      this.supportsWdl = false;

      if (this.workerFactory) {
        const effectiveTimeout = timeoutMs ?? 15000;
        await this.initFromFactory(
          () => this.workerFactory!(),
          'stockfish-19-lite-single',
          effectiveTimeout
        );
        this.lastInitMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - initStart);
        return;
      }

      const preferred = await this.resolvePreferredRuntimeId(this.requestedVariant);
      const fallbackOrder: Exclude<EngineRuntimeId, 'stockfish-10'>[] =
        preferred === 'stockfish-19-single'
          ? ['stockfish-19-single', 'stockfish-19-lite-single', 'stockfish-19-asm']
          : preferred === 'stockfish-19-lite-single'
          ? ['stockfish-19-lite-single', 'stockfish-19-asm']
          : ['stockfish-19-asm'];

      const errors: string[] = [];

      for (let i = 0; i < fallbackOrder.length; i++) {
        const runtimeId = fallbackOrder[i];
        const profile = ENGINE_PROFILES[runtimeId];
        const perAttemptTimeout =
          timeoutMs ??
          (runtimeId === 'stockfish-19-single'
            ? 90000
            : runtimeId === 'stockfish-19-asm'
            ? 30000
            : 25000);

        if (i > 0) {
          this.fallbackReason = `${ENGINE_PROFILES[fallbackOrder[i - 1]].label} unavailable (${errors[errors.length - 1]}); using ${profile.label}.`;
          this.emitProgress({
            stage: runtimeId === 'stockfish-19-asm' ? 'fallback_asm' : 'initializing_worker',
            variant: runtimeId,
            percentage: 0,
            message: this.fallbackReason,
          });
        }

        try {
          await this.initFromFactory(
            () => this.createWorkerForProfile(profile),
            runtimeId,
            perAttemptTimeout
          );
          if (i === 0) {
            this.fallbackReason =
              runtimeId === 'stockfish-19-asm'
                ? 'WebAssembly unsupported; running ASM.js fallback.'
                : undefined;
          }
          this.lastInitMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - initStart);
          return;
        } catch (err: any) {
          const msg = err?.message || String(err);
          errors.push(msg);
          this.cleanupWorkerOnly();
          if (i === fallbackOrder.length - 1) {
            this.status = 'error';
            this.lastError = errors.join(' | ');
            this.emitProgress({
              stage: 'error',
              variant: runtimeId,
              percentage: null,
              message: this.lastError,
            });
            this.initPromise = null;
            throw new Error(this.lastError);
          }
        }
      }
    })();

    return this.initPromise;
  }

  private cleanupWorkerOnly(): void {
    if (this.worker) {
      try {
        this.worker.postMessage('quit');
      } catch {}
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workerBlobUrl) {
      try {
        URL.revokeObjectURL(this.workerBlobUrl);
      } catch {}
      this.workerBlobUrl = null;
    }
  }

  private async initFromFactory(
    factory: () => Promise<{ worker: Worker; workerUrl: string; blobUrl?: string; runtimeId?: EngineRuntimeId; progressPort?: MessagePort }>,
    defaultRuntimeId: Exclude<EngineRuntimeId, 'stockfish-10'>,
    timeoutMs: number
  ): Promise<void> {
    let workerRef: Worker | null = null;
    let targetUrl = '';
    let progressPortRef: MessagePort | undefined;

    try {
      const created = await factory();
      workerRef = created.worker;
      this.worker = created.worker;
      this.resolvedWorkerUrl = created.workerUrl;
      targetUrl = created.workerUrl;
      this.currentRuntimeId = created.runtimeId || defaultRuntimeId;
      const fallbackProfile = ENGINE_PROFILES[defaultRuntimeId];
      this.engineVersionString = fallbackProfile.label;
      this.nnueNetworkString = fallbackProfile.defaultNnue;
      if (created.blobUrl) {
        this.workerBlobUrl = created.blobUrl;
      }
      progressPortRef = created.progressPort;
    } catch (err: any) {
      const msg = err?.message || `Failed to create Stockfish Worker: ${err}`;
      this.status = 'error';
      this.lastError = msg;
      throw new Error(msg);
    }

    await new Promise<void>((resolve, reject) => {
      let uciOkReceived = false;
      let readyOkReceived = false;

      const timeout = setTimeout(() => {
        if (!readyOkReceived) {
          try {
            progressPortRef?.close();
          } catch {}
          const err = new Error(
            !uciOkReceived
              ? `Stockfish engine initialization timed out. Failed to receive uciok from ${targetUrl}`
              : `Stockfish engine initialization timed out waiting for readyok after uciok from ${targetUrl}`
          );
          this.status = 'error';
          this.lastError = err.message;
          if (!this.workerFactory) {
            this.cleanupWorkerOnly();
          } else {
            this.initPromise = null;
            this.destroy();
          }
          reject(err);
        }
      }, timeoutMs);

      workerRef!.onmessage = (e: MessageEvent) => {
        const line = typeof e.data === 'string' ? e.data.trim() : '';
        if (!line) return;

        if (line.startsWith('id name ')) {
          this.engineVersionString = line.replace('id name ', '').trim();
        } else if (line.startsWith('option name UCI_ShowWDL ')) {
          this.supportsWdl = true;
        } else if (line.startsWith('option name EvalFile ')) {
          const match = line.match(/default\s+([^\s]+)/i);
          if (match && match[1]) {
            this.nnueNetworkString = match[1].trim();
          }
        }

        if (line === 'uciok') {
          uciOkReceived = true;
          this.emitProgress({
            stage: 'loading_nnue',
            variant: this.currentRuntimeId || defaultRuntimeId,
            percentage: 98,
            message: `Initializing NNUE (${this.nnueNetworkString})...`,
          });
          if (this.supportsWdl) {
            this.worker?.postMessage('setoption name UCI_ShowWDL value true');
          }
          this.worker?.postMessage('isready');
        } else if (line === 'readyok') {
          readyOkReceived = true;
          clearTimeout(timeout);
          try {
            progressPortRef?.close();
          } catch {}
          this.status = 'ready';
          this.emitProgress({
            stage: 'ready',
            variant: this.currentRuntimeId || defaultRuntimeId,
            percentage: 100,
            message: `${this.engineVersionString} ready`,
          });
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
        try {
          progressPortRef?.close();
        } catch {}
        const detail = err.message ? `: ${err.message}` : '';
        const msg = `Stockfish Worker encountered an error${detail} (loaded from ${targetUrl})`;
        this.status = 'error';
        this.lastError = msg;
        if (this.currentReject) {
          const rejectFn = this.currentReject;
          this.currentReject = null;
          this.currentResolve = null;
          rejectFn(new Error(msg));
        }
        if (this.workerFactory) {
          this.initPromise = null;
          this.destroy();
        } else {
          this.cleanupWorkerOnly();
        }
        reject(new Error(msg));
      };

      this.emitProgress({
        stage: 'initializing_worker',
        variant: this.currentRuntimeId || defaultRuntimeId,
        percentage: 95,
        message: 'Running UCI handshake...',
      });
      workerRef!.postMessage('uci');
    });
  }

  private handleEngineLine(line: string) {
    if (this.isStopping || !this.isEvaluating) {
      return;
    }

    if (line.startsWith('info ')) {
      const fenTurn: 'w' | 'b' = this.currentEvaluatingFen
        ? (this.currentEvaluatingFen.split(' ')[1] as 'w' | 'b') === 'b'
          ? 'b'
          : 'w'
        : 'w';

      const parsed = UciParser.parseInfoLine(line, fenTurn);
      if (parsed && parsed.score) {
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

        const lineWdl: WdlProbability | undefined =
          parsed.wdl ||
          (this.supportsWdl && normalizedScore.type === 'mate'
            ? deriveMateWdl(normalizedScore)
            : this.latestMultiPvLines.get(mpv)?.wdl);

        this.latestMultiPvLines.set(mpv, {
          multipv: mpv,
          depth: parsed.depth || 1,
          score: normalizedScore,
          pv: pvArr,
          bestMove: parsed.bestMove || pvArr[0] || '',
          wdl: lineWdl,
        });

        const sortedLines = Array.from(this.latestMultiPvLines.values()).sort(
          (a, b) => a.multipv - b.multipv
        );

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
            wdl: lineWdl,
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
            wdl: primary.wdl,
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
        if (!finalEval.wdl && this.supportsWdl && finalEval.score.type === 'mate') {
          finalEval.wdl = deriveMateWdl(finalEval.score);
        }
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
  public async waitUntilReady(
    timeoutMs: number = 3000,
    requireReady = false,
    signal?: AbortSignal
  ): Promise<void> {
    if (signal?.aborted) {
      throw new DOMException('Engine reset cancelled', 'AbortError');
    }
    if (!this.worker || this.status === 'error') {
      if (requireReady) throw new Error(this.lastError || 'Stockfish engine is unavailable');
      return;
    }
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this.readyResolve = null;
          reject(new DOMException('Engine reset cancelled', 'AbortError'));
        }
      };
      const cleanupAbort = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanupAbort();
          this.readyResolve = null;
          if (requireReady) reject(new Error('Stockfish did not acknowledge game reset'));
          else resolve();
        }
      }, timeoutMs);

      this.readyResolve = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          cleanupAbort();
          resolve();
        }
      };
      this.worker?.postMessage('isready');
    });
  }

  /** Discards search state from the previous game without reloading the worker. */
  public async resetGameSearchState(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw new DOMException('Engine reset cancelled', 'AbortError');
    }
    await this.init();
    if (signal?.aborted) {
      throw new DOMException('Engine reset cancelled', 'AbortError');
    }
    if (this.isEvaluating || this.isStopping) await this.stopAndWait();
    if (signal?.aborted) {
      throw new DOMException('Engine reset cancelled', 'AbortError');
    }
    this.worker?.postMessage('ucinewgame');
    await this.waitUntilReady(3000, true, signal);
  }

  /**
   * Evaluates a chess position given its FEN and options.
   * Supports depth-priority searches (completing target depth without arbitrary mid-search movetime truncation)
   * and bounded single-retry recovery if a cold worker stalls or times out.
   */
  public async evaluatePosition(
    fen: string,
    optionsOrDepth: EvaluateOptions | number = 12,
    legacyTimeLimitMs: number = 3000,
    legacySignal?: AbortSignal
  ): Promise<PositionEvaluation> {
    let depth = 12;
    let timeLimitMs = 3000;
    let depthPriority = false;
    let nodeLimit = 0;
    let multipv = 1;
    let searchMoves: string[] | undefined;
    let onTelemetry: ((t: EngineTelemetry) => void) | undefined;
    let signal: AbortSignal | undefined;

    if (typeof optionsOrDepth === 'number') {
      depth = optionsOrDepth;
      timeLimitMs = legacyTimeLimitMs;
      signal = legacySignal;
    } else {
      depth = optionsOrDepth.depth || 12;
      depthPriority = Boolean(optionsOrDepth.depthPriority);
      timeLimitMs = optionsOrDepth.timeLimitMs ?? (depthPriority ? 0 : 3000);
      nodeLimit = Math.max(0, Math.floor(optionsOrDepth.nodeLimit || 0));
      multipv = Math.max(1, Math.min(5, optionsOrDepth.multipv || 1));
      searchMoves = optionsOrDepth.searchMoves;
      onTelemetry = optionsOrDepth.onTelemetry;
      signal = optionsOrDepth.signal;
    }

    if (signal?.aborted) {
      throw new DOMException('Evaluation aborted', 'AbortError');
    }

    // Fast terminal position short-circuit: exact ground truth for checkmate, stalemate & insufficient material
    try {
      const chess = new Chess(fen);
      if (chess.isCheckmate()) {
        const turn = chess.turn();
        const whiteWon = turn === 'b';
        return {
          score: { type: 'mate', value: whiteWon ? 1 : -1 },
          depth: 0,
          bestMove: '(none)',
          pv: [],
          isTerminal: true,
          wdl: {
            white: whiteWon ? 100 : 0,
            draw: 0,
            black: whiteWon ? 0 : 100,
            source: 'terminal',
          },
        };
      }
      if (chess.isStalemate() || chess.isInsufficientMaterial()) {
        return {
          score: { type: 'cp', value: 0 },
          depth: 0,
          bestMove: '(none)',
          pv: [],
          isTerminal: true,
          wdl: {
            white: 0,
            draw: 100,
            black: 0,
            source: 'terminal',
          },
        };
      }
    } catch {
      // Proceed normally on non-standard FEN parse edge cases
    }

    const maxAttempts = 2;
    let lastErr: any = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) {
        throw new DOMException('Evaluation aborted', 'AbortError');
      }

      try {
        return await this.executeSingleSearch(fen, depth, timeLimitMs, depthPriority, nodeLimit, multipv, searchMoves, onTelemetry, signal);
      } catch (err: any) {
        lastErr = err;
        if (err?.name === 'AbortError' || signal?.aborted || attempt === maxAttempts) {
          throw err;
        }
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
    depthPriority: boolean,
    nodeLimit: number,
    multipv: number,
    searchMoves?: string[],
    onTelemetry?: (t: EngineTelemetry) => void,
    signal?: AbortSignal
  ): Promise<PositionEvaluation> {
    await this.init();

    if (!this.worker || this.status === 'error') {
      throw new Error(`Stockfish engine is unavailable: ${this.lastError || 'Engine not initialized'}`);
    }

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

      // Safety watchdog: generous timeout for depth-priority searches so cold WASM doesn't truncate
      const safetyTimeoutMs = depthPriority || timeLimitMs <= 0
        ? Math.max(30000, depth * 2500)
        : Math.max(8000, timeLimitMs + 6000);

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
      const goParts: string[] = [`go depth ${depth}`];
      if (nodeLimit > 0) {
        goParts.push(`nodes ${nodeLimit}`);
      }
      if (!depthPriority && timeLimitMs > 0) {
        goParts.push(`movetime ${timeLimitMs}`);
      }
      const baseGoCmd = goParts.join(' ');
      const safeMoves = (searchMoves || []).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(m));
      const goCmd = safeMoves.length > 0 ? `${baseGoCmd} searchmoves ${safeMoves.join(' ')}` : baseGoCmd;
      this.worker?.postMessage(goCmd);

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

  public setOption(name: string, value: string | number): void {
    if (this.worker && (this.status === 'ready' || this.status === 'evaluating')) {
      this.worker.postMessage(`setoption name ${name} value ${value}`);
    }
  }

  public applySettings(threads?: number, hashMb?: number): void {
    if (threads && threads >= 1) {
      this.configuredThreads = threads;
      this.setOption('Threads', threads);
    }
    if (hashMb && hashMb >= 4) {
      this.configuredHashMb = hashMb;
      this.setOption('Hash', hashMb);
    }
  }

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

  public async stopAndWait(): Promise<void> {
    this.stop();
    await this.waitUntilReady();
    this.isStopping = false;
  }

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
        depthPriority: true,
      });
      totalNodes += res.nodes || 0;
    }

    const elapsedMs = Math.round(performance.now() - startTime);
    const measuredNps = elapsedMs > 0 ? Math.round((totalNodes / elapsedMs) * 1000) : 0;
    this.lastMeasuredNps = measuredNps;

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

  public destroy(): void {
    this.cleanupWorkerOnly();
    this.status = 'uninitialized';
    this.initPromise = null;
    this.isEvaluating = false;
    this.isStopping = false;
    this.currentMultiPv = 1;
    this.latestMultiPvLines.clear();
    this.currentResolve = null;
    this.currentReject = null;
    this.currentTelemetryCallback = null;
    this.currentEvaluatingFen = null;
    this.currentRuntimeId = null;
    this.supportsWdl = false;
  }
}

export const engineClient = new EngineClient();

if (typeof window !== 'undefined') {
  (window as any).engineClient = engineClient;
}
