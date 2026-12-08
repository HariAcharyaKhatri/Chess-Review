import { describe, it, expect, vi } from 'vitest';
import { UciParser } from '../src/engine/uciParser';
import { EngineClient, ENGINE_PROFILES } from '../src/engine/engineClient';

describe('Phase 3 Stockfish 19 Engine, WDL & Depth Priority', () => {
  it('parses UCI wdl tokens and normalizes side-to-move POV strictly to White/Draw/Black summing to 100%', () => {
    const infoLine =
      'info depth 15 seldepth 21 multipv 1 score cp 42 wdl 180 790 30 nodes 120000 nps 400000 time 300 pv e2e4 e7e5';

    const whitePov = UciParser.parseInfoLine(infoLine, 'w');
    expect(whitePov?.rawWdl).toEqual([180, 790, 30]);
    expect(whitePov?.wdl).toEqual({
      white: 18,
      draw: 79,
      black: 3,
      source: 'stockfish_wdl',
      rawPerMille: [180, 790, 30],
    });
    expect(
      whitePov!.wdl!.white + whitePov!.wdl!.draw + whitePov!.wdl!.black
    ).toBeCloseTo(100, 1);

    // Same raw per-mille when Black to move means Black wins 18%, White wins 3%
    const blackPov = UciParser.parseInfoLine(infoLine, 'b');
    expect(blackPov?.wdl).toEqual({
      white: 3,
      draw: 79,
      black: 18,
      source: 'stockfish_wdl',
      rawPerMille: [180, 790, 30],
    });
  });

  it('preserves -0 mate sign during UCI info parsing', () => {
    const mateNegZero = UciParser.parseInfoLine('info depth 0 score mate -0');
    expect(mateNegZero?.score?.type).toBe('mate');
    expect(Object.is(mateNegZero?.score?.value, -0)).toBe(true);
    expect(UciParser.formatScore(mateNegZero!.score!)).toBe('-M0');
  });

  it('handshakes Stockfish 19 UCI_ShowWDL & EvalFile, populates diagnostics, and honors depthPriority', async () => {
    const sentCommands: string[] = [];
    const mockWorker: any = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn((cmd: any) => {
        if (typeof cmd === 'string') {
          sentCommands.push(cmd);
        }
        if (cmd === 'uci') {
          setTimeout(() => {
            mockWorker.onmessage?.({ data: 'id name Stockfish 19 Lite WASM' });
            mockWorker.onmessage?.({ data: 'option name UCI_ShowWDL type check default false' });
            mockWorker.onmessage?.({ data: 'option name EvalFile type string default nn-61e7af4bb97d.nnue' });
            mockWorker.onmessage?.({ data: 'uciok' });
          }, 2);
        } else if (cmd === 'isready') {
          setTimeout(() => mockWorker.onmessage?.({ data: 'readyok' }), 2);
        } else if (typeof cmd === 'string' && cmd.startsWith('go ')) {
          setTimeout(() => {
            mockWorker.onmessage?.({
              data: 'info depth 15 multipv 1 score cp -35 wdl 120 760 120 pv c7c5 g1f3',
            });
            mockWorker.onmessage?.({ data: 'bestmove c7c5' });
          }, 2);
        }
      }),
      terminate: vi.fn(),
    };

    const client = new EngineClient(async () => ({
      worker: mockWorker,
      workerUrl: 'https://example.com/engines/stockfish-19-lite-single.js',
      runtimeId: 'stockfish-19-lite-single',
    }));

    const stages: string[] = [];
    const unsub = client.onProgress((p) => stages.push(p.stage));

    await client.init(500);
    expect(sentCommands).toContain('setoption name UCI_ShowWDL value true');

    const diag = client.getDiagnostics();
    expect(diag.engineId).toBe('stockfish-19-lite-single');
    expect(diag.engineBuild).toBe('Stockfish 19 Lite WASM');
    expect(diag.nnueNetwork).toBe('nn-61e7af4bb97d.nnue');
    expect(diag.supportsWdl).toBe(true);
    expect(stages).toContain('ready');

    // Black to move with negative score from Black's POV -> positive cp from White's POV
    const evalRes = await client.evaluatePosition(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      { depth: 15, depthPriority: true, multipv: 1 }
    );

    expect(sentCommands).toContain('go depth 15');
    expect(evalRes.depth).toBe(15);
    expect(evalRes.score).toEqual({ type: 'cp', value: 35 });
    expect(evalRes.wdl).toEqual({
      white: 12,
      draw: 76,
      black: 12,
      source: 'stockfish_wdl',
      rawPerMille: [120, 760, 120],
    });

    unsub();
    client.destroy();
  });

  it('returns exact terminal WDL for checkmate and stalemate without calling worker search', async () => {
    const client = new EngineClient(async () => {
      throw new Error('Worker should not launch for terminal short-circuits');
    });

    const whiteMatedBlack = await client.evaluatePosition(
      'r1bqkbnr/pppp1Qpp/2n5/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4',
      { depth: 12 }
    );
    expect(whiteMatedBlack.isTerminal).toBe(true);
    expect(whiteMatedBlack.wdl).toEqual({ white: 100, draw: 0, black: 0, source: 'terminal' });

    const stalemate = await client.evaluatePosition('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', { depth: 12 });
    expect(stalemate.isTerminal).toBe(true);
    expect(stalemate.wdl).toEqual({ white: 0, draw: 100, black: 0, source: 'terminal' });
  });

  it('defines distinct Lite, Full, and ASM runtime profiles matching bundled Stockfish 19 assets', () => {
    expect(ENGINE_PROFILES['stockfish-19-lite-single'].wasmFile).toBe('engines/stockfish-19-lite-single.wasm');
    expect(ENGINE_PROFILES['stockfish-19-single'].wasmFile).toBe('engines/stockfish-19-single.wasm');
    expect(ENGINE_PROFILES['stockfish-19-asm'].wasmFile).toBeUndefined();
  });
});
