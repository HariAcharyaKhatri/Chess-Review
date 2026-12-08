import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Chess } from 'chess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const BROWSER_CANDIDATES = [
  process.env.BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

const HELD_OUT_GAMES = [
  {
    id: 'beginner_800_heldout',
    label: 'Held-out ~800 Novice Game',
    selfElo: 800,
    oppoElo: 800,
    pgn: `[Event "Held-out 800"]
1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 4. Qf3 Nf6 5. c3 Bc5 6. d3 d6 7. Bg5 Bg4 8. Qxf6 Qxf6 9. Bxf6 Rg8 10. Nd2 Na5 11. Bb5+ c6 12. Ba4 b5 13. Bc2 Kd7 14. b4 Bxf2+ 15. Kxf2 Nb7 16. h3 Be6 17. Ngf3 h6 18. a4 bxa4 19. Bxa4 a5 20. b5 Nc5 21. bxc6+ Kc7 22. Bb5 Kb6 23. c4 Nxd3+ 24. Ke3 Nf4 25. g3 Nxh3 26. Be7 Nf2 27. Kxf2 Rae8 28. Bxd6 1-0`,
  },
  {
    id: 'club_1200_heldout',
    label: 'Held-out ~1200 Club Rapid',
    selfElo: 1200,
    oppoElo: 1200,
    pgn: `[Event "Held-out 1200"]
1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O O-O 12. Rfe1 c6 13. Ne4 Qb6 14. Qa3 Bf5 15. Ng3 Bg6 16. Nh4 Qxd4 17. Nxg6 Nxg6 18. Bxd5 Qxd5 19. Rad1 Qg5 20. Qb4 b6 21. Ne4 Qh4 22. Rd4 Nf4 23. g3 Nh3+ 24. Kg2 Qh6 25. Nd6 c5 26. Qc4 cxd4 27. Nf5 Qd2 28. Re2 Qg5 29. Ne7+ Kh8 30. Kxh3 Rfe8 31. Qxf7 Rf8 32. Qd5 Qf6 33. Re6 Qxf2 34. Ng6+ hxg6 35. Rxg6 Qf1+ 36. Kh4 Qf2 37. h3 Qxg3+ 38. Rxg3 1-0`,
  },
  {
    id: 'gm_2500_gukesh_sindarov_g12',
    label: 'Held-out GM WCC 2026 Gukesh-Sindarov Game 12',
    selfElo: 2500,
    oppoElo: 2500,
    pgn: `[Event "WCC 2026 G12"]
1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. Nc3 Nxc3 6. dxc3 Nc6 7. Be3 Bf5
8. Qd5 Qd7 9. O-O-O Be7 10. h4 a6 11. Kb1 h6 12. Re1 Be6 13. Qd2 O-O-O
14. Nd4 Nxd4 15. Bxd4 Rhg8 16. c4 h5 17. b3 g6 18. f3 Rde8 19. Qf2 Kb8
20. Be2 Qd8 21. g4 Bf6 22. Bd3 Bd7 23. Reg1 Bc6 24. Rh3 Qe7 25. Kc1 Qe6
26. Kd2 Be5 27. c3 Bf4+ 28. Kc2 Re7 29. Rhh1 Rge8 30. gxh5 gxh5
31. Rg7 Bd7 32. Qg2 c5 33. Bf2 Qe2+ 0-1`,
  },
];

function extractPositions(pgn, skipOpeningPlies = 8) {
  const c = new Chess();
  c.loadPgn(pgn);
  const hist = c.history({ verbose: true });
  const r = new Chess();
  const fens = [];
  const items = [];
  for (let i = 0; i < hist.length; i++) {
    const m = hist[i];
    const fen = r.fen();
    const uci = `${m.from}${m.to}${m.promotion || ''}`;
    if (i >= skipOpeningPlies) {
      items.push({
        ply: i + 1,
        fen,
        priorFens: fens.slice(-7),
        playedUci: uci,
        playedSan: m.san,
      });
    }
    fens.push(fen);
    r.move(m);
  }
  return items;
}

async function main() {
  const browserExe = BROWSER_CANDIDATES.find((p) => fs.existsSync(p));
  if (!browserExe) throw new Error('Chrome/Edge not found');

  const viteServer = await createServer({
    root: ROOT,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    logLevel: 'silent',
  });
  await viteServer.listen();
  const port = viteServer.httpServer.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maia3-val-'));
  const browserProc = spawn(
    browserExe,
    ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let ws;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let stderr = '';
      browserProc.stderr.on('data', (d) => {
        stderr += d.toString('utf8');
        const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) resolve(m[1]);
      });
      setTimeout(() => reject(new Error('CDP timeout')), 15000);
    });

    const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '');
    const targets = await (await fetch(`${baseHttp}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));

    let msgId = 1;
    const cdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        const onMsg = (ev) => {
          const data = JSON.parse(ev.data);
          if (data.id === id) {
            ws.removeEventListener('message', onMsg);
            if (data.error) reject(new Error(data.error.message));
            else resolve(data.result);
          }
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    const evalJsAsync = async (expr) => {
      const res = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error('Browser error: ' + JSON.stringify(res.exceptionDetails));
      return res.result?.value;
    };

    await cdp('Page.enable');
    await cdp('Page.navigate', { url: baseUrl });
    await new Promise((r) => setTimeout(r, 1500));

    // Dynamically import production MaiaHumanService inside live Vite app context
    const initMs = await evalJsAsync(`(async () => {
      const mod = await import('/src/human/maiaService.ts');
      window.__maia = mod.maiaHumanService;
      const t0 = performance.now();
      await window.__maia.init();
      return Math.round(performance.now() - t0);
    })()`);
    console.log(`Maia-3 5M ONNX initialized in browser in ${initMs} ms`);

    const datasetResults = [];
    for (const ds of HELD_OUT_GAMES) {
      const positions = extractPositions(ds.pgn, 8);
      const t0 = Date.now();
      let top1Hits = 0;
      let top3Hits = 0;
      let nllSum = 0;
      let wdlSumErrors = 0;
      let illegalCount = 0;
      const samples = [];

      for (const pos of positions) {
        const res = await evalJsAsync(`window.__maia.predictHumanMoves({
          fen: ${JSON.stringify(pos.fen)},
          priorFens: ${JSON.stringify(pos.priorFens)},
          selfElo: ${ds.selfElo},
          oppoElo: ${ds.oppoElo},
          topN: 5
        })`);

        const legalMoves = new Chess(pos.fen).moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion || ''}`);
        if (res.topMoves.some((m) => !legalMoves.includes(m.uci))) illegalCount++;

        const wdlTotal = Math.round((res.humanWdl.white + res.humanWdl.draw + res.humanWdl.black) * 10) / 10;
        if (Math.abs(wdlTotal - 100) > 0.2) wdlSumErrors++;

        const rank = res.topMoves.findIndex((m) => m.uci === pos.playedUci);
        if (rank === 0) top1Hits++;
        if (rank >= 0 && rank < 3) top3Hits++;
        const playedCand = res.topMoves.find((m) => m.uci === pos.playedUci);
        const prob = playedCand ? playedCand.probability : Math.max(0.005, res.otherProbability / Math.max(1, legalMoves.length - 5));
        nllSum += -Math.log(Math.max(1e-6, prob));

        if (samples.length < 3) {
          samples.push({
            ply: pos.ply,
            playedSan: pos.playedSan,
            predictedTop: res.topMoves.slice(0, 3).map((m) => `${m.san} (${m.percentage}%)`),
            humanWdl: res.humanWdl,
            inferenceMs: res.inferenceTimeMs,
          });
        }
      }

      const elapsedMs = Date.now() - t0;
      datasetResults.push({
        id: ds.id,
        label: ds.label,
        selfElo: ds.selfElo,
        positionsEvaluated: positions.length,
        top1AccuracyPct: Math.round((top1Hits / positions.length) * 1000) / 10,
        top3AccuracyPct: Math.round((top3Hits / positions.length) * 1000) / 10,
        meanNegLogLikelihood: Math.round((nllSum / positions.length) * 1000) / 1000,
        illegalMovePredictions: illegalCount,
        wdlSumErrors,
        totalMs: elapsedMs,
        avgMsPerPosition: Math.round(elapsedMs / positions.length),
        samples,
      });
    }

    // Skill-band sensitivity test on tactical middlegame position (800 vs 1500 vs 2500)
    const testFen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 b kq - 0 6';
    const sensitivity = [];
    for (const elo of [800, 1200, 1600, 1900, 2200, 2500]) {
      const res = await evalJsAsync(`window.__maia.predictHumanMoves({
        fen: ${JSON.stringify(testFen)},
        selfElo: ${elo},
        oppoElo: ${elo},
        topN: 3
      })`);
      sensitivity.push({
        elo,
        topMoves: res.topMoves.map((m) => ({ san: m.san, uci: m.uci, pct: m.percentage })),
        humanWdl: res.humanWdl,
      });
    }

    const report = {
      generatedAt: new Date().toISOString(),
      modelId: 'maia3-5m',
      initMs,
      ratingScaleNote: 'Lichess human Elo scale [600-2600]',
      datasets: datasetResults,
      ratingBandSensitivity: { fen: testFen, bands: sensitivity },
    };

    fs.writeFileSync(path.join(ROOT, 'benchmarks', 'maia3-validation-results.json'), JSON.stringify(report, null, 2));
    console.log('Maia-3 Validation Report:', JSON.stringify(report.datasets.map((d) => ({
      id: d.id,
      positions: d.positionsEvaluated,
      top1Pct: d.top1AccuracyPct,
      top3Pct: d.top3AccuracyPct,
      avgMs: d.avgMsPerPosition,
      illegal: d.illegalMovePredictions,
      wdlErrors: d.wdlSumErrors,
    })), null, 2));
  } finally {
    try { ws?.close(); } catch {}
    try { browserProc.kill(); } catch {}
    await viteServer.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
