import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const DEFAULT_NATIVE_SF =
  process.env.STOCKFISH_PATH ||
  'C:\\Users\\harik\\.gemini\\antigravity\\brain\\ec10230a-cb53-4170-966d-c88c001a07f0\\scratch\\stockfish\\stockfish\\stockfish-windows-x86-64-universal.exe';

const BROWSER_CANDIDATES = [
  process.env.BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

const DEPTH = 12;
const HASH_MB = 32;
const THREADS = 1;

const BENCHMARK_POSITIONS = [
  // Openings (5)
  { id: 'OP-01', category: 'opening', turn: 'w', name: 'Starting Position', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
  { id: 'OP-02', category: 'opening', turn: 'b', name: 'Sicilian Najdorf (5...a6)', fen: 'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6' },
  { id: 'OP-03', category: 'opening', turn: 'b', name: 'Italian Giuoco Pianissimo (4. d3)', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq - 0 4' },
  { id: 'OP-04', category: 'opening', turn: 'w', name: 'Ruy Lopez Morphy Defense (5. O-O)', fen: 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 3 5' },
  { id: 'OP-05', category: 'opening', turn: 'b', name: "Queen's Gambit Declined (4. Bg5)", fen: 'rnbqkbnr/ppp2ppp/4p3/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 1 4' },
  // Middlegames (6)
  { id: 'MG-01', category: 'middlegame', turn: 'b', name: 'Byrne-Fischer before 11...Na4', fen: 'r2q1rk1/pp2ppbp/2np1np1/8/3PP3/2N1BP2/PPPQ2PP/R3KB1R b KQ - 2 11' },
  { id: 'MG-02', category: 'middlegame', turn: 'b', name: 'Byrne-Fischer before 17...Be6!!', fen: 'r3r1k1/pp3pbp/2p1b1p1/q7/2BP4/2N2P2/PPQ2P1P/3R1RK1 b - - 1 17' },
  { id: 'MG-03', category: 'middlegame', turn: 'w', name: 'Gukesh-Sindarov Middlegame (move 20)', fen: 'r2qr1k1/1p1nbppp/p2p1n2/4p3/2P1P3/1PN2NP1/PBQP1PBP/R4RK1 w - - 0 13' },
  { id: 'MG-04', category: 'middlegame', turn: 'w', name: 'Carlsbad Minority Attack', fen: 'r1bq1rk1/pp1n1ppp/2pbpn2/3p4/2PP4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 8' },
  { id: 'MG-05', category: 'middlegame', turn: 'b', name: "King's Indian Classical Mar del Plata", fen: 'r1bq1rk1/ppp2pbp/n2p1np1/3Pp3/2P1P3/2N2N2/PP2BPPP/R1BQ1RK1 b - - 2 8' },
  { id: 'MG-06', category: 'middlegame', turn: 'w', name: 'Opposite-Side Castling Sharp Position', fen: '2kr1b1r/pp1n1ppp/2p1pn2/q7/3P4/2N1BN2/PPPQ1PPP/2KR1B1R w - - 2 10' },
  // Endgames (5)
  { id: 'EG-01', category: 'endgame', turn: 'w', name: 'Lucena Rook Endgame', fen: '1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1' },
  { id: 'EG-02', category: 'endgame', turn: 'b', name: 'Philidor Rook Endgame', fen: '4k3/8/4P3/4K3/8/8/3r4/5R2 b - - 0 1' },
  { id: 'EG-03', category: 'endgame', turn: 'w', name: 'King & Pawn Opposition', fen: '8/8/3k4/8/3P4/3K4/8/8 w - - 0 1' },
  { id: 'EG-04', category: 'endgame', turn: 'b', name: 'Bishop vs Knight Endgame', fen: '6k1/5ppp/8/3b4/8/2N5/5PPP/6K1 b - - 0 1' },
  { id: 'EG-05', category: 'endgame', turn: 'w', name: 'Queen vs Rook Technical Endgame', fen: '6k1/8/6K1/8/8/8/5r2/4Q3 w - - 0 1' },
  // Tactical & Forced Mate & Terminal (6)
  { id: 'TC-01', category: 'tactical', turn: 'w', name: 'Greek Gift Sacrifice Bxh7+', fen: 'r1bq1rk1/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PPP2PPP/R1BQK2R w KQ - 0 8' },
  { id: 'TC-02', category: 'tactical', turn: 'w', name: 'Fork / Double Attack Motif', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4' },
  { id: 'FM-01', category: 'mate', turn: 'w', name: 'Forced Mate in 2 (White)', fen: '6k1/5ppp/8/8/8/8/5QPP/6K1 w - - 0 1' },
  { id: 'FM-02', category: 'mate', turn: 'w', name: 'Back-Rank Mate in 2 (White)', fen: '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1' },
  { id: 'FM-03', category: 'mate', turn: 'b', name: 'Forced Mate in 2 (Black)', fen: '6k1/5qpp/8/8/8/8/5PPP/6K1 b - - 0 1' },
  { id: 'TM-01', category: 'terminal', turn: 'b', name: 'Terminal Checkmate (White delivered mate)', fen: 'r1bqkbnr/pppp1Qpp/2n5/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4' },
];

const BYRNE_FISCHER_PGN = `[Event "Rosenwald Memorial"]
[Site "New York, NY USA"]
[Date "1956.10.17"]
[Round "8"]
[White "Donald Byrne"]
[Black "Robert James Fischer"]
[Result "0-1"]

1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 10. Qc5 Bg4 11. Bg5 Na4 12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1 Be6 18. Bxb6 Bxc4+ 19. Kg1 Ne2+ 20. Kf1 Nxd4+ 21. Kg1 Ne2+ 22. Kf1 Nc3+ 23. Kg1 axb6 24. Qb4 Ra4 25. Qxb6 Nxd1 26. h3 Rxa2 27. Kh2 Nxf2 28. Re1 Rxe1 29. Qd8+ Bf8 30. Nxe1 Bd5 31. Nf3 Ne4 32. Qb8 b5 33. h4 h5 34. Ne5 Kg7 35. Kg1 Bc5+ 36. Kf1 Ng3+ 37. Ke1 Bb4+ 38. Kd1 Bb3+ 39. Kc1 Ne2+ 40. Kb1 Nc3+ 41. Kc1 Rc2# 0-1`;

const GUKESH_SINDAROV_PGN = `[Event "Tata Steel Masters"]
[Site "Wijk aan Zee NED"]
[Date "2024.01.20"]
[White "Gukesh, Dommaraju"]
[Black "Sindarov, Javokhir"]
[Result "1/2-1/2"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O d6 6. c3 a6 7. Bb3 Ba7 8. Nbd2 O-O 9. h3 h6 10. Re1 Re8 11. Nf1 Be6 12. Bxe6 Rxe6 13. Ng3 d5 14. Qc2 Qd7 15. b4 Rd8 16. Bb2 dxe4 17. dxe4 Qd3 18. Qb3 Qb5 19. a4 Qb6 20. Qc2 a5 21. b5 Nb8 22. c4 Nbd7 23. Rad1 Ree8 24. Ba3 Qe6 25. Nf5 Bc5 26. Bxc5 Nxc5 27. Rxd8 Rxd8 28. Qc3 Nfd7 29. Qxa5 b6 30. Qa7 Qxc4 31. Qxc7 Re8 32. Nd6 Qe6 33. Nxe8 Qxe8 34. Rd1 1/2-1/2`;

function parseUciInfo(line, fenTurn) {
  const tokens = line.split(' ');
  let depth = 0;
  let score = null;
  let nodes = 0;
  let pv = [];
  let isBound = false;
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'depth') {
      depth = parseInt(tokens[i + 1], 10) || 0;
      i++;
    } else if (t === 'score') {
      const st = tokens[i + 1];
      const sv = parseInt(tokens[i + 2], 10) || 0;
      if (st === 'cp' || st === 'mate') {
        const normVal =
          st === 'mate' && sv === 0 ? (fenTurn === 'b' ? 1 : -1) : fenTurn === 'b' ? -sv : sv;
        score = { type: st, value: normVal };
      }
      if (tokens[i + 3] === 'upperbound' || tokens[i + 3] === 'lowerbound') {
        isBound = true;
        i += 3;
      } else {
        i += 2;
      }
    } else if (t === 'nodes') {
      nodes = parseInt(tokens[i + 1], 10) || 0;
      i++;
    } else if (t === 'pv') {
      pv = tokens.slice(i + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m));
      break;
    }
  }
  if (!score || isBound) return null;
  return { depth, score, nodes, pv, bestMove: pv[0] || '' };
}

function scoreToCp(score) {
  if (!score || !Number.isFinite(score.value)) return 0;
  if (score.type === 'cp') return Math.max(-2000, Math.min(2000, score.value));
  if (score.value > 0) return Math.max(1000, 2500 - score.value * 50);
  if (score.value < 0) return Math.min(-1000, -2500 - score.value * 50);
  return Object.is(score.value, -0) ? -2500 : 2500;
}

function cpToWinProb(cp) {
  const clamped = Math.max(-3000, Math.min(3000, cp));
  return Math.max(0, Math.min(100, 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1)));
}

function calcMoveAcc(wpBefore, wpAfter, cpl) {
  const deltaWp = Math.max(0, wpBefore - wpAfter);
  if (deltaWp <= 0.65 && cpl <= 12) return 100;
  const eff = Math.max(0, deltaWp - 0.55);
  let acc = 103.1668 * Math.exp(-0.04354 * eff) - 3.1668;
  if (wpBefore < 20 && cpl > 60) {
    acc = Math.min(acc, 100 * Math.exp(-0.0045 * cpl));
  }
  return Math.max(0, Math.min(100, Math.round(acc * 10) / 10));
}

function createNativeEngine(exePath) {
  const proc = spawn(exePath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  let lineListeners = [];

  proc.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const parts = buffer.split(/\r?\n/);
    buffer = parts.pop() || '';
    for (const line of parts) {
      if (!line) continue;
      for (const fn of lineListeners) fn(line);
    }
  });

  const send = (cmd) => proc.stdin.write(cmd + '\n');
  const waitFor = (predicate, label = 'uci') =>
    new Promise((resolve, reject) => {
      const collected = [];
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          lineListeners = lineListeners.filter((f) => f !== handler);
          reject(new Error(`Native Stockfish timeout waiting for ${label}. Collected: ${collected.slice(-5).join(' | ')}`));
        }
      }, 15000);
      const handler = (line) => {
        collected.push(line);
        if (predicate(line)) {
          done = true;
          clearTimeout(timer);
          lineListeners = lineListeners.filter((f) => f !== handler);
          resolve(collected);
        }
      };
      lineListeners.push(handler);
    });

  return {
    async init() {
      send('uci');
      const uciLines = await waitFor((l) => l === 'uciok');
      send(`setoption name Hash value ${HASH_MB}`);
      send(`setoption name Threads value ${THREADS}`);
      send('isready');
      await waitFor((l) => l === 'readyok');
      const idName = uciLines.find((l) => l.startsWith('id name '))?.replace('id name ', '') || 'Native Stockfish';
      const options = uciLines.filter((l) => l.startsWith('option name '));
      return { idName, options };
    },
    async evalFen(fen, depth) {
      send('ucinewgame');
      send('isready');
      await waitFor((l) => l === 'readyok');
      send(`position fen ${fen}`);
      send(`go depth ${depth} movetime 2500`);
      const lines = await waitFor((l) => l.startsWith('bestmove '));
      const fenTurn = fen.split(' ')[1];
      let latest = null;
      for (const l of lines) {
        if (l.startsWith('info ')) {
          const parsed = parseUciInfo(l, fenTurn);
          if (parsed) latest = parsed;
        }
      }
      const bmLine = lines[lines.length - 1];
      const bestMove = bmLine.split(' ')[1] || '';
      return {
        bestMove,
        depth: latest?.depth ?? 0,
        score: latest?.score ?? { type: 'cp', value: 0 },
        nodes: latest?.nodes ?? 0,
        pv: latest?.pv ?? [],
      };
    },
    close() {
      send('quit');
      proc.kill();
    },
  };
}

async function createBrowserEngine(browserExe) {
  const engineDir = path.join(ROOT, 'public', 'engines');
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    console.log('[HTTP]', cleanUrl);
    if (cleanUrl === '/' || cleanUrl === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><html><body><script>
        window.__lines = [];
        window.__uciLines = [];
        window.__send = (cmd) => {
          if (window.__sf) window.__sf.postMessage(cmd);
          else window.__lines.push('NO_WORKER_YET');
        };
        window.__drain = () => { const out = window.__lines.slice(); window.__lines = []; return out; };
        fetch('/stockfish.js').then(r => r.text()).then(txt => {
          const blob = new Blob([txt], { type: 'application/javascript' });
          const w = new Worker(URL.createObjectURL(blob));
          w.onmessage = (e) => {
            const s = String(e.data).trim();
            if (!window.__ready) {
              window.__uciLines.push(s);
              if (s === 'uciok') w.postMessage('isready');
              if (s === 'readyok') window.__ready = true;
            } else {
              window.__lines.push(s);
            }
          };
          w.onerror = (e) => window.__lines.push('WORKER_ERROR: ' + (e.message || e.type));
          window.__sf = w;
          w.postMessage('uci');
        }).catch(err => window.__lines.push('FETCH_ERR: ' + err.message));
      </script></body></html>`);
      return;
    }
    const filePath = path.join(engineDir, cleanUrl.replace(/^\//, ''));
    if (fs.existsSync(filePath)) {
      const ext = path.extname(filePath);
      const mime = ext === '.wasm' ? 'application/wasm' : 'application/javascript';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-bench-'));
  const browserProc = spawn(
    browserExe,
    [
      '--headless=new',
      '--disable-gpu',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const onData = (d) => {
      stderr += d.toString('utf8');
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) resolve(m[1]);
    };
    browserProc.stderr.on('data', onData);
    setTimeout(() => reject(new Error('Timed out waiting for CDP')), 15000);
  });

  // Get page target WS
  const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '');
  const targets = await (await fetch(`${baseHttp}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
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

  const evalJs = async (expr) => {
    const res = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error('CDP eval error: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  };

  await cdp('Runtime.enable');
  await cdp('Page.enable');
  const loadedPromise = new Promise((resolve) => {
    const onEv = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Page.loadEventFired') {
        ws.removeEventListener('message', onEv);
        resolve();
      }
    };
    ws.addEventListener('message', onEv);
  });
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
  await loadedPromise;
  await new Promise((r) => setTimeout(r, 500));

  // Wait for Worker global
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (await evalJs('window.__ready === true')) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) {
    throw new Error('Browser page failed to initialize Worker at ' + (await evalJs('location.href')));
  }

  const sendAndWait = async (cmds, stopPredicate) => {
    for (const c of cmds) await evalJs(`window.__send(${JSON.stringify(c)})`);
    const all = [];
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const raw = await evalJs('JSON.stringify(window.__drain())');
      const batch = raw ? JSON.parse(raw) : [];
      if (Array.isArray(batch) && batch.length > 0) {
        all.push(...batch);
        if (all.some(stopPredicate)) return all;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('Browser Stockfish command timed out. Output: ' + JSON.stringify(all.slice(0, 10)));
  };

  return {
    async init() {
      const uciLines = JSON.parse(await evalJs('JSON.stringify(window.__uciLines)'));
      const idName = uciLines.find((l) => l.startsWith('id name '))?.replace('id name ', '') || 'Browser Stockfish';
      const options = uciLines.filter((l) => l.startsWith('option name '));
      return { idName, options };
    },
    async evalFen(fen, depth) {
      await sendAndWait(['ucinewgame', 'isready'], (l) => l === 'readyok');
      const lines = await sendAndWait(
        [`position fen ${fen}`, `go depth ${depth} movetime 2500`],
        (l) => l.startsWith('bestmove ') || l.includes('score mate 0')
      );
      const fenTurn = fen.split(' ')[1];
      let latest = null;
      for (const l of lines) {
        if (l.startsWith('info ')) {
          const parsed = parseUciInfo(l, fenTurn);
          if (parsed) latest = parsed;
        }
      }
      const bmLine = lines.find((l) => l.startsWith('bestmove ')) || '';
      const bestMove = bmLine.split(' ')[1] || '';
      return {
        bestMove,
        depth: latest?.depth ?? 0,
        score: latest?.score ?? { type: 'cp', value: 0 },
        nodes: latest?.nodes ?? 0,
        pv: latest?.pv ?? [],
      };
    },
    close() {
      try { ws.close(); } catch {}
      try { browserProc.kill(); } catch {}
      try { server.close(); } catch {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

function extractGameMoves(pgn) {
  const body = pgn.replace(/^\[.*\]\s*$/gm, '').trim();
  const tokens = body.split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !['1-0', '0-1', '1/2-1/2', '*'].includes(t));
  const replay = new Chess();
  const moves = [];
  for (let i = 0; i < tokens.length; i++) {
    const fenBefore = replay.fen();
    const m = replay.move(tokens[i]);
    const fenAfter = replay.fen();
    moves.push({
      ply: i + 1,
      turn: m.color,
      san: m.san,
      uci: m.from + m.to + (m.promotion || ''),
      fenBefore,
      fenAfter,
    });
  }
  return moves;
}

function computeGameMetrics(moves, evalMap) {
  const wAcc = [];
  const bAcc = [];
  const wCpl = [];
  const bCpl = [];
  for (const m of moves) {
    const eb = evalMap.get(m.fenBefore);
    const ea = evalMap.get(m.fenAfter);
    const cpB = scoreToCp(eb.score);
    const cpA = scoreToCp(ea.score);
    const wpB = m.turn === 'w' ? cpToWinProb(cpB) : 100 - cpToWinProb(cpB);
    const wpA = m.turn === 'w' ? cpToWinProb(cpA) : 100 - cpToWinProb(cpA);
    const pCpB = m.turn === 'w' ? cpB : -cpB;
    const pCpA = m.turn === 'w' ? cpA : -cpA;
    const cpl = m.uci === eb.bestMove ? 0 : Math.max(0, pCpB - pCpA);
    const acc = m.uci === eb.bestMove ? 100 : calcMoveAcc(wpB, wpA, cpl);
    if (m.turn === 'w') {
      wAcc.push(acc);
      wCpl.push(cpl);
    } else {
      bAcc.push(acc);
      bCpl.push(cpl);
    }
  }
  const avg = (arr) => Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;
  return {
    whiteAccuracy: avg(wAcc),
    blackAccuracy: avg(bAcc),
    whiteAcpl: avg(wCpl),
    blackAcpl: avg(bCpl),
    plies: moves.length,
  };
}

async function main() {
  const browserExe = BROWSER_CANDIDATES.find((p) => fs.existsSync(p));
  if (!browserExe) throw new Error('No Chromium/Edge executable found for browser Stockfish worker');
  if (!fs.existsSync(DEFAULT_NATIVE_SF)) throw new Error(`Native Stockfish not found at ${DEFAULT_NATIVE_SF}`);

  console.log(`Native Stockfish: ${DEFAULT_NATIVE_SF}`);
  console.log(`Browser Host: ${browserExe}`);

  const nativeEngine = createNativeEngine(DEFAULT_NATIVE_SF);
  const browserEngine = await createBrowserEngine(browserExe);

  try {
    const nativeInfo = await nativeEngine.init();
    const browserInfo = await browserEngine.init();
    console.log(`Native Engine ID: ${nativeInfo.idName}`);
    console.log(`Browser Engine ID: ${browserInfo.idName}`);

    // 1. 22-position benchmark
    const positionComparisons = [];
    for (const pos of BENCHMARK_POSITIONS) {
      console.log(`[POS] ${pos.id} ${pos.name}...`);
      const bRes = await browserEngine.evalFen(pos.fen, DEPTH);
      const nRes = await nativeEngine.evalFen(pos.fen, DEPTH);
      console.log(`  -> browser=${bRes.bestMove} (${bRes.score.type}:${bRes.score.value}), native=${nRes.bestMove} (${nRes.score.type}:${nRes.score.value})`);
      const bCp = scoreToCp(bRes.score);
      const nCp = scoreToCp(nRes.score);
      positionComparisons.push({
        id: pos.id,
        category: pos.category,
        turn: pos.turn,
        name: pos.name,
        browser: { ...bRes, cpWhite: bCp },
        native: { ...nRes, cpWhite: nCp },
        bestMoveMatch: bRes.bestMove === nRes.bestMove,
        deltaCp: bCp - nCp,
        absDeltaCp: Math.abs(bCp - nCp),
      });
    }

    const nonTerminal = positionComparisons.filter((p) => p.category !== 'terminal');
    const bestMoveMatches = positionComparisons.filter((p) => p.bestMoveMatch).length;
    const meanAbsDeltaCp =
      Math.round(
        (nonTerminal.reduce((s, p) => s + p.absDeltaCp, 0) / Math.max(1, nonTerminal.length)) * 10
      ) / 10;

    // 2. Full-game benchmarks
    const games = [
      { id: 'byrne_fischer_1956', title: 'Donald Byrne vs Robert James Fischer (1956)', moves: extractGameMoves(BYRNE_FISCHER_PGN) },
      { id: 'gukesh_sindarov_2024', title: 'Gukesh, Dommaraju vs Sindarov, Javokhir (2024)', moves: extractGameMoves(GUKESH_SINDAROV_PGN) },
    ];

    const gameBenchmarks = [];
    for (const g of games) {
      const uniqueFens = Array.from(new Set(g.moves.flatMap((m) => [m.fenBefore, m.fenAfter])));
      const browserMap = new Map();
      const nativeMap = new Map();
      for (let idx = 0; idx < uniqueFens.length; idx++) {
        const fen = uniqueFens[idx];
        if (idx % 20 === 0) console.log(`[GAME ${g.id}] ${idx}/${uniqueFens.length}...`);
        browserMap.set(fen, await browserEngine.evalFen(fen, DEPTH));
        nativeMap.set(fen, await nativeEngine.evalFen(fen, DEPTH));
      }
      const browserMetrics = computeGameMetrics(g.moves, browserMap);
      const nativeMetrics = computeGameMetrics(g.moves, nativeMap);
      let moveAgree = 0;
      for (const m of g.moves) {
        if (browserMap.get(m.fenBefore).bestMove === nativeMap.get(m.fenBefore).bestMove) moveAgree++;
      }
      gameBenchmarks.push({
        id: g.id,
        title: g.title,
        plies: g.moves.length,
        uniquePositions: uniqueFens.length,
        bestMoveAgreementPct: Math.round((moveAgree / g.moves.length) * 1000) / 10,
        browserStockfish10Wasm: browserMetrics,
        nativeStockfish19: nativeMetrics,
      });
    }

    const outDir = path.join(ROOT, 'benchmarks');
    fs.mkdirSync(outDir, { recursive: true });
    const report = {
      generatedAt: new Date().toISOString(),
      settings: { depth: DEPTH, hashMb: HASH_MB, threads: THREADS },
      engines: {
        browser: { idName: browserInfo.idName, packageVersion: 'stockfish.js@10.0.2', optionCount: browserInfo.options.length },
        native: { idName: nativeInfo.idName, optionCount: nativeInfo.options.length },
      },
      positionSummary: {
        totalPositions: positionComparisons.length,
        bestMoveMatches,
        bestMoveMatchPct: Math.round((bestMoveMatches / positionComparisons.length) * 1000) / 10,
        meanAbsDeltaCpNonTerminal: meanAbsDeltaCp,
      },
      positions: positionComparisons,
      games: gameBenchmarks,
    };

    fs.writeFileSync(path.join(outDir, 'stockfish-parity-results.json'), JSON.stringify(report, null, 2));
    console.log('Benchmark complete! Summary:');
    console.log(JSON.stringify({ positionSummary: report.positionSummary, games: report.games }, null, 2));
  } finally {
    nativeEngine.close();
    browserEngine.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
