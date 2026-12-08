import { DeviceCapabilities, EnginePreset, EngineVariant } from '../types/chess';
import { storageService } from '../storage/indexedDb';

const WASM_SIMD_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d,
  0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x0a, 0x01, 0x08, 0x00, 0x41, 0x00, 0xfd, 0x0f, 0xfd, 0x62, 0x0b,
]);

export class DeviceMonitor {
  /**
   * Checks whether WebAssembly fixed-width SIMD is supported in the current runtime.
   */
  static isWasmSimdSupported(): boolean {
    if (typeof WebAssembly !== 'object' || typeof WebAssembly.validate !== 'function') {
      return false;
    }
    try {
      return WebAssembly.validate(WASM_SIMD_PROBE);
    } catch {
      return false;
    }
  }

  /**
   * Recommends Stockfish 19 WASM variant based on device capabilities and workload mode.
   */
  static getRecommendedEngineVariant(
    caps: Pick<DeviceCapabilities, 'hardwareConcurrency' | 'deviceMemoryGb' | 'isWasmSupported'>,
    purpose: 'interactive' | 'batch' = 'interactive'
  ): Exclude<EngineVariant, 'auto'> {
    if (!caps.isWasmSupported) return 'lite';
    const isLowMemory = caps.deviceMemoryGb !== undefined && caps.deviceMemoryGb <= 2;
    if (isLowMemory || purpose === 'batch') {
      return 'lite';
    }
    if (caps.hardwareConcurrency >= 4 && (caps.deviceMemoryGb === undefined || caps.deviceMemoryGb >= 4)) {
      return purpose === 'interactive' ? 'lite' : 'lite';
    }
    return 'lite';
  }

  /**
   * Resolves concrete runtime choice when engineVariant is 'auto'.
   * Auto prefers Stockfish 19 Lite (~1.85 MB WASM) for fast cold start and batch stability,
   * while permitting Full (~94.6 MB NNUE WASM) when explicitly selected or for deep interactive desktop sessions.
   */
  static resolveAutoEngineVariant(
    variant: EngineVariant,
    caps?: Pick<DeviceCapabilities, 'hardwareConcurrency' | 'deviceMemoryGb' | 'isWasmSupported'>,
    options?: { isBatch?: boolean; targetDepth?: number }
  ): 'lite' | 'full' {
    if (variant === 'lite' || variant === 'full') {
      return variant;
    }
    const isBatch = Boolean(options?.isBatch);
    const depth = options?.targetDepth ?? 12;
    const lowMem = caps?.deviceMemoryGb !== undefined && caps.deviceMemoryGb <= 2;
    if (lowMem || isBatch) return 'lite';
    // Use Full NNUE automatically only on high-memory desktop machines doing single-game deep analysis (>= 16)
    if (
      !isBatch &&
      depth >= 16 &&
      caps &&
      caps.isWasmSupported &&
      caps.hardwareConcurrency >= 6 &&
      (caps.deviceMemoryGb === undefined || caps.deviceMemoryGb >= 8)
    ) {
      return 'full';
    }
    return 'lite';
  }
  /**
   * Retrieves honest, verified browser device capabilities.
   */
  static async getDeviceCapabilities(): Promise<DeviceCapabilities> {
    const hardwareConcurrency =
      typeof navigator !== 'undefined' && navigator.hardwareConcurrency
        ? navigator.hardwareConcurrency
        : 4;

    const deviceMemoryGb =
      typeof navigator !== 'undefined' && (navigator as any).deviceMemory
        ? (navigator as any).deviceMemory
        : undefined;

    const isWasmSupported =
      typeof WebAssembly === 'object' && typeof WebAssembly.validate === 'function';

    let storageUsageBytes: number | undefined;
    let storageQuotaBytes: number | undefined;

    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
      try {
        const estimate = await navigator.storage.estimate();
        storageUsageBytes = estimate.usage;
        storageQuotaBytes = estimate.quota;
      } catch {
        // Storage estimate failed or denied
      }
    }

    let measuredNps: number | undefined;
    if (typeof indexedDB !== 'undefined') {
      try {
        const latestBenchmark = await storageService.getLatestBenchmark();
        measuredNps = latestBenchmark ? latestBenchmark.measuredNps : undefined;
      } catch {
        // Storage access unavailable
      }
    }

    // Determine conservative auto configuration
    let recommendedPreset: EnginePreset = 'balanced';
    let recommendedDepth = 12;

    if (hardwareConcurrency <= 2 || (deviceMemoryGb && deviceMemoryGb <= 2)) {
      recommendedPreset = 'fast';
      recommendedDepth = 10;
    } else if (hardwareConcurrency >= 8 && (!deviceMemoryGb || deviceMemoryGb >= 8)) {
      recommendedPreset = 'balanced';
      recommendedDepth = 12;
    }

    return {
      hardwareConcurrency,
      deviceMemoryGb,
      isWasmSupported,
      storageUsageBytes,
      storageQuotaBytes,
      measuredNps,
      recommendedPreset,
      recommendedDepth,
    };
  }

  /**
   * Generates honest workload duration and resource estimation.
   */
  static estimateWorkload(
    gameCount: number,
    avgPliesPerGame: number,
    depth: number,
    measuredNps?: number
  ): {
    totalPlies: number;
    estimatedSeconds: number;
    comfortLevel: 'Light' | 'Moderate' | 'Heavy';
    comfortDescription: string;
    memoryNote: string;
    confidence: 'Calibrated from benchmark' | 'Approximate baseline estimate';
    nodesPerPlyEstimate: number;
  } {
    const totalPlies = Math.max(1, gameCount * Math.max(10, Math.round(avgPliesPerGame || 60)));

    // Approximate average search tree nodes by depth for chess positions
    const nodesByDepth: Record<number, number> = {
      8: 3000,
      9: 6000,
      10: 12000,
      11: 22000,
      12: 45000,
      13: 85000,
      14: 160000,
      15: 320000,
      16: 650000,
      17: 1300000,
      18: 2500000,
    };

    const nodesPerPly = nodesByDepth[depth] || Math.round(45000 * Math.pow(1.9, depth - 12));
    const effectiveNps = measuredNps && measuredNps > 10000 ? measuredNps : 280000;

    const estimatedTotalNodes = totalPlies * nodesPerPly;
    const estimatedSeconds = Math.max(2, Math.round(estimatedTotalNodes / effectiveNps));

    let comfortLevel: 'Light' | 'Moderate' | 'Heavy' = 'Light';
    let comfortDescription = 'Easily handled in the background without noticeable system impact.';

    if (estimatedSeconds > 300 || gameCount > 30 || depth >= 15) {
      comfortLevel = 'Heavy';
      comfortDescription = 'Substantial workload. Consider a lower depth or batching if on battery power.';
    } else if (estimatedSeconds > 90 || depth >= 13) {
      comfortLevel = 'Moderate';
      comfortDescription = 'Balanced search suitable for standard desktop and laptop browsers.';
    }

    const memoryNote =
      'Stockfish 19 NNUE WASM runs single-threaded in a Web Worker (Lite ~1.85 MB WASM / Full ~94.6 MB large-net WASM) with configurable Hash memory, and Maia-3 (5M ONNX ~22.6 MB) runs locally via onnxruntime-web. Browser JavaScript cannot read live operating system RAM usage directly.';

    const confidence: 'Calibrated from benchmark' | 'Approximate baseline estimate' =
      measuredNps && measuredNps > 10000
        ? 'Calibrated from benchmark'
        : 'Approximate baseline estimate';

    return {
      totalPlies,
      estimatedSeconds,
      comfortLevel,
      comfortDescription,
      memoryNote,
      confidence,
      nodesPerPlyEstimate: nodesPerPly,
    };
  }
}
