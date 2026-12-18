import { describe, it, expect, vi } from 'vitest';
import { EngineClient, getWorkerCandidateUrls } from '../src/engine/engineClient';

describe('EngineClient Candidate URLs Discovery', () => {
  it('resolves correct root engine path for local dev', () => {
    const urls = getWorkerCandidateUrls('http://localhost:5173', '/', undefined, './');
    expect(urls).toContain('http://localhost:5173/engines/stockfish-19-lite-single.js');
    expect(urls[0]).toBe('http://localhost:5173/engines/stockfish-19-lite-single.js');
  });

  it('resolves GitHub Pages repository subpath correctly', () => {
    const urls = getWorkerCandidateUrls(
      'https://hariacharyakhatri.github.io',
      '/Chess-Review/',
      undefined,
      './'
    );
    expect(urls).toContain('https://hariacharyakhatri.github.io/Chess-Review/engines/stockfish-19-lite-single.js');
    // First candidate must point to the repository subpath, not the user root
    expect(urls[0]).toBe('https://hariacharyakhatri.github.io/Chess-Review/engines/stockfish-19-lite-single.js');
  });

  it('resolves GitHub Pages with index.html in pathname correctly', () => {
    const urls = getWorkerCandidateUrls(
      'https://hariacharyakhatri.github.io',
      '/Chess-Review/index.html',
      undefined,
      './'
    );
    expect(urls[0]).toBe('https://hariacharyakhatri.github.io/Chess-Review/engines/stockfish-19-lite-single.js');
  });

  it('resolves deep subdirectories correctly', () => {
    const urls = getWorkerCandidateUrls(
      'https://example.com',
      '/apps/chess/',
      undefined,
      './'
    );
    expect(urls[0]).toBe('https://example.com/apps/chess/engines/stockfish-19-lite-single.js');
  });

  it('handles explicit document.baseURI override', () => {
    const urls = getWorkerCandidateUrls(
      'https://example.com',
      '/index.html',
      'https://example.com/custom/base/index.html',
      './'
    );
    expect(urls).toContain('https://example.com/custom/base/engines/stockfish-19-lite-single.js');
  });

  it('resolves full and asm engine script paths cleanly', () => {
    const fullUrls = getWorkerCandidateUrls(
      'https://hariacharyakhatri.github.io',
      '/Chess-Review/',
      undefined,
      './',
      'engines/stockfish-19-single.js'
    );
    expect(fullUrls[0]).toBe('https://hariacharyakhatri.github.io/Chess-Review/engines/stockfish-19-single.js');
  });

  it('deduplicates candidate paths', () => {
    const urls = getWorkerCandidateUrls('http://localhost:5173', '/', undefined, './');
    const set = new Set(urls);
    expect(urls.length).toBe(set.size);
  });
});

describe('EngineClient Handshake & Recovery (CR-02)', () => {
  it('rejects within bounded timeout if uciok arrives but readyok never arrives', async () => {
    const mockWorker: any = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn((cmd: string) => {
        if (cmd === 'uci') {
          setTimeout(() => {
            mockWorker.onmessage?.({ data: 'uciok' });
          }, 5);
        }
        // Intentionally never respond with 'readyok' to 'isready'
      }),
      terminate: vi.fn(),
    };

    const client = new EngineClient(async () => ({
      worker: mockWorker,
      workerUrl: 'blob:mock',
    }));

    await expect(client.init(60)).rejects.toThrow(/readyok/i);
    client.destroy();
  });

  it('recovers via a single worker reset when evaluatePosition stalls on first attempt', async () => {
    vi.useFakeTimers();
    try {
      let attemptCount = 0;
      const createWorker = async () => {
        attemptCount++;
        const currentAttempt = attemptCount;
        const mockWorker: any = {
          onmessage: null,
          onerror: null,
          postMessage: vi.fn((cmd: string) => {
            if (cmd === 'uci') {
              setTimeout(() => mockWorker.onmessage?.({ data: 'uciok' }), 2);
            } else if (cmd === 'isready') {
              setTimeout(() => mockWorker.onmessage?.({ data: 'readyok' }), 2);
            } else if (cmd.startsWith('go ')) {
              if (currentAttempt === 1) {
                // First attempt stalls and never emits bestmove
                return;
              }
              setTimeout(() => {
                mockWorker.onmessage?.({ data: 'info depth 10 score cp 25 pv e2e4 e7e5' });
                mockWorker.onmessage?.({ data: 'bestmove e2e4' });
              }, 5);
            }
          }),
          terminate: vi.fn(),
        };
        return { worker: mockWorker, workerUrl: `blob:mock-${currentAttempt}` };
      };

      const client = new EngineClient(createWorker);
      const initPromise = client.init(500);
      await vi.advanceTimersByTimeAsync(20);
      await initPromise;

      const evalPromise = client.evaluatePosition(
        'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        { depth: 10, timeLimitMs: 200, multipv: 1 }
      );
      await vi.advanceTimersByTimeAsync(9000);
      const result = await evalPromise;

      expect(attemptCount).toBe(2);
      expect(result.bestMove).toBe('e2e4');
      expect(result.score.value).toBe(25);
      client.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('completes init + evaluatePosition with mocked worker', async () => {
    const mockWorker: any = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn((cmd: string) => {
        if (cmd === 'uci') {
          setTimeout(() => mockWorker.onmessage?.({ data: 'uciok' }), 2);
        } else if (cmd === 'isready') {
          setTimeout(() => mockWorker.onmessage?.({ data: 'readyok' }), 2);
        } else if (cmd.startsWith('go ')) {
          setTimeout(() => {
            mockWorker.onmessage?.({ data: 'info depth 12 score cp 34 pv e2e4 e7e5' });
            mockWorker.onmessage?.({ data: 'bestmove e2e4' });
          }, 5);
        }
      }),
      terminate: vi.fn(),
    };

    const client = new EngineClient(async () => ({
      worker: mockWorker,
      workerUrl: 'blob:mock',
    }));

    await client.init(500);
    const evalRes = await client.evaluatePosition('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', {
      depth: 12,
      timeLimitMs: 500,
      multipv: 1,
    });
    expect(evalRes.bestMove).toBe('e2e4');
    expect(evalRes.score.value).toBe(34);
    expect(evalRes.depth).toBe(12);
    client.destroy();
  });

  it('normalizes terminal mate 0 scores to White perspective (+1 when Black is mated, -1 when White is mated)', async () => {
    const mockWorker: any = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn((cmd: string) => {
        if (cmd === 'uci') {
          setTimeout(() => mockWorker.onmessage?.({ data: 'uciok' }), 2);
        } else if (cmd === 'isready') {
          setTimeout(() => mockWorker.onmessage?.({ data: 'readyok' }), 2);
        } else if (cmd.startsWith('go ')) {
          setTimeout(() => {
            mockWorker.onmessage?.({ data: 'info depth 0 score mate 0' });
            mockWorker.onmessage?.({ data: 'bestmove (none)' });
          }, 5);
        }
      }),
      terminate: vi.fn(),
    };

    const client = new EngineClient(async () => ({
      worker: mockWorker,
      workerUrl: 'blob:mock',
    }));

    await client.init(500);

    // Black to move is checkmated -> White won (+1)
    const whiteWon = await client.evaluatePosition('rnb1kbnr/pppp1Qpp/8/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4', {
      depth: 10,
      timeLimitMs: 500,
    });
    expect(whiteWon.score).toEqual({ type: 'mate', value: 1 });

    // White to move is checkmated -> Black won (-1)
    const blackWon = await client.evaluatePosition('6k1/5ppp/8/8/8/8/2r5/2K5 w - - 0 42', {
      depth: 10,
      timeLimitMs: 500,
    });
    expect(blackWon.score).toEqual({ type: 'mate', value: -1 });
    client.destroy();
  });
});

describe('EngineClient game search reset', () => {
  it('starts a new UCI game on the same worker and waits for readyok', async () => {
    let acknowledge = true;
    const mockWorker = {
      onmessage: (_e: { data: string }) => {},
      postMessage: vi.fn((command: string) => {
        if (command === 'uci') queueMicrotask(() => mockWorker.onmessage({ data: 'uciok' }));
        if (command === 'isready' && acknowledge) {
          queueMicrotask(() => mockWorker.onmessage({ data: 'readyok' }));
        }
      }),
      terminate: vi.fn(),
    };
    const factory = vi.fn(async () => ({ worker: mockWorker as unknown as Worker, workerUrl: 'blob:mock' }));
    const client = new EngineClient(factory);
    try {
      await client.init();
      mockWorker.postMessage.mockClear();
      acknowledge = false;
      const finished = vi.fn();
      const reset = client.resetGameSearchState().then(finished);
      await Promise.resolve();
      expect(mockWorker.postMessage.mock.calls).toEqual([['ucinewgame'], ['isready']]);
      expect(finished).not.toHaveBeenCalled();
      mockWorker.onmessage({ data: 'readyok' });
      await reset;
      expect(finished).toHaveBeenCalledOnce();
      expect(factory).toHaveBeenCalledOnce();
    } finally {
      client.destroy();
    }
  });

  it('rejects missing readyok acknowledgement and aborts immediately when cancelled', async () => {
    let allowReady = true;
    const mockWorker = {
      onmessage: (_e: { data: string }) => {},
      postMessage: vi.fn((command: string) => {
        if (command === 'uci') queueMicrotask(() => mockWorker.onmessage({ data: 'uciok' }));
        if (command === 'isready' && allowReady) {
          queueMicrotask(() => mockWorker.onmessage({ data: 'readyok' }));
        }
      }),
      terminate: vi.fn(),
    };
    const factory = vi.fn(async () => ({ worker: mockWorker as unknown as Worker, workerUrl: 'blob:mock' }));
    const client = new EngineClient(factory);
    try {
      await client.init();
      allowReady = false;

      // Missing readyok acknowledgement rejects with explicit reset error
      await expect(client.waitUntilReady(20, true)).rejects.toThrow('Stockfish did not acknowledge game reset');

      // AbortSignal cancels resetGameSearchState cleanly with AbortError without waiting for timeout
      const controller = new AbortController();
      const pending = client.resetGameSearchState(controller.signal);
      await Promise.resolve();
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      client.destroy();
    }
  });
});
