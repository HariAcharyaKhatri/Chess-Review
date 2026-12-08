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

const HASH_MB = 32;
const THREADS = 1;

const BENCHMARK_POSITIONS = [
  { id: 'OP-01', category: 'opening', turn: 'w', name: 'Starting Position', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
  { id: 'OP-02', category: 'opening', turn: 'w', name: 'Sicilian Najdorf (6. Be3/Bg5)', fen: 'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6' },
  { id: 'OP-03', category: 'opening', turn: 'b', name: 'Italian Giuoco Pianissimo (4. d3)', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq - 0 4' },
  { id: 'OP-04', category: 'opening', turn: 'b', name: 'Ruy Lopez Morphy Defense (5. O-O)', fen: 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 3 5' },
  { id: 'OP-05', category: 'opening', turn: 'b', name: "Queen's Gambit Declined (4. Bg5)", fen: 'rnbqkbnr/ppp2ppp/4p3/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 1 4' },
  { id: 'MG-01', category: 'middlegame', turn: 'b', name: 'Byrne-Fischer before 11...Na4', fen: 'r2q1rk1/pp2ppbp/2np1np1/8/3PP3/2N1BP2/PPPQ2PP/R3KB1R b KQ - 2 11' },
  { id: 'MG-02', category: 'middlegame', turn: 'b', name: 'Byrne-Fischer before 17...Be6!!', fen: 'r3r1k1/pp3pbp/2p1b1p1/q7/2BP4/2N2P2/PPQ2P1P/3R1RK1 b - - 1 17' },
  { id: 'MG-03', category: 'middlegame', turn: 'w', name: 'Gukesh-Sindarov Middlegame', fen: 'r2qr1k1/1p1nbppp/p2p1n2/4p3/2P1P3/1PN2NP1/PBQP1PBP/R4RK1 w - - 0 13' },
  { id: 'MG-04', category: 'middlegame', turn: 'w', name: 'Carlsbad Minority Attack', fen: 'r1bq1rk1/pp1n1ppp/2pbpn2/3p4/2PP4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 8' },
  { id: 'MG-05', category: 'middlegame', turn: 'b', name: "King's Indian Classical Mar del Plata", fen: 'r1bq1rk1/ppp2pbp/n2p1np1/3Pp3/2P1P3/2N2N2/PP2BPPP/R1BQ1RK1 b - - 2 8' },
  { id: 'MG-06', category: 'middlegame', turn: 'w', name: 'Opposite-Side Castling Sharp Position', fen: '2kr1b1r/pp1n1ppp/2p1pn2/q7/3P4/2N1BN2/PPPQ1PPP/2KR1B1R w - - 2 10' },
  { id: 'EG-01', category: 'endgame', turn: 'w', name: 'Lucena Rook Endgame', fen: '1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1' },
  { id: 'EG-02', category: 'endgame', turn: 'b', name: 'Philidor Rook Endgame', fen: '4k3/8/4P3/4K3/8/8/3r4/5R2 b - - 0 1' },
  { id: 'EG-03', category: 'endgame', turn: 'w', name: 'King & Pawn Opposition', fen: '8/8/3k4/8/3P4/3K4/8/8 w - - 0 1' },
  { id: 'EG-04', category: 'endgame', turn: 'b', name: 'Bishop vs Knight Endgame', fen: '6k1/5ppp/8/3b4/8/2N5/5PPP/6K1 b - - 0 1' },
  { id: 'EG-05', category: 'endgame', turn: 'w', name: 'Queen vs Rook Technical Endgame', fen: '6k1/8/6K1/8/8/8/5r2/4Q3 w - - 0 1' },
  { id: 'TC-01', category: 'tactical', turn: 'w', name: 'Greek Gift Sacrifice Bxh7+', fen: 'r1bq1rk1/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PPP2PPP/R1BQK2R w KQ - 0 8' },
  { id: 'TC-02', category: 'tactical', turn: 'w', name: 'Fork / Double Attack Motif', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4' },
  { id: 'FM-01', category: 'mate', turn: 'w', name: 'Forced Mate in 2 (White)', fen: '6k1/5ppp/8/8/8/8/5QPP/6K1 w - - 0 1' },
  { id: 'FM-02', category: 'mate', turn: 'w', name: 'Back-Rank Mate in 2 (White)', fen: '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1' },
  { id: 'FM-03', category: 'mate', turn: 'b', name: 'Forced Mate in 2 (Black)', fen: '6k1/5qpp/8/8/8/8/5PPP/6K1 b - - 0 1' },
  { id: 'TM-01', category: 'terminal', turn: 'b', name: 'Terminal Checkmate (White delivered mate)', fen: 'r1bqkbnr/pppp1Qpp/2n5/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4' },
];

const GUKESH_SINDAROV_2026_G12_PGN = `[Event "FIDE World Chess Championship Match"]
[Site "Geneva, Switzerland"]
[Date "2026.11.11"]
[Round "12.1"]
[White "Gukesh D"]
[Black "Sindarov, Javokhir"]
[Result "0-1"]
[WhiteElo "2710"]
[BlackElo "2782"]
[ECO "C42"]
[Opening "Petrov's Defense: Nimzowitsch Attack"]

1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. Nc3 Nxc3 6. dxc3 Nc6 7. Be3 Bf5
8. Qd5 Qd7 9. O-O-O Be7 10. h4 a6 11. Kb1 h6 12. Re1 Be6 13. Qd2 O-O-O
14. Nd4 Nxd4 15. Bxd4 Rhg8 16. c4 h5 17. b3 g6 18. f3 Rde8 19. Qf2 Kb8
20. Be2 Qd8 21. g4 Bf6 22. Bd3 Bd7 23. Reg1 Bc6 24. Rh3 Qe7 25. Kc1 Qe6
26. Kd2 Be5 27. c3 Bf4+ 28. Kc2 Re7 29. Rhh1 Rge8 30. gxh5 gxh5
31. Rg7 Bd7 32. Qg2 c5 33. Bf2 Qe2+ 0-1`;

const GUKESH_SINDAROV_2026_ONGOING_PGN = `[Event "FIDE World Chess Championship Match (Ongoing Prefix)"]
[Site "Geneva, Switzerland"]
[Date "2026.11.11"]
[Round "12.1"]
[White "Gukesh D"]
[Black "Sindarov, Javokhir"]
[Result "*"]
[WhiteElo "2710"]
[BlackElo "2782"]
[ECO "C42"]

1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. Nc3 Nxc3 6. dxc3 Nc6 7. Be3 Bf5
8. Qd5 Qd7 9. O-O-O Be7 10. h4 a6 11. Kb1 h6 12. Re1 Be6 13. Qd2 O-O-O
14. Nd4 Nxd4 15. Bxd4 Rhg8 16. c4 h5 17. b3 g6 18. f3 Rde8 19. Qf2 Kb8
20. Be2 Qd8 21. g4 Bf6 22. Bd3 Bd7 23. Reg1 Bc6 24. Rh3 Qe7 25. Kc1 Qe6
26. Kd2 Be5 27. c3 Bf4+ 28. Kc2 Re7 29. Rhh1 Rge8 30. gxh5 gxh5 *`;


const GUKESH_SINDAROV_2024_PGN = `[Event "Tata Steel Masters"]
[Site "Wijk aan Zee NED"]
[Date "2024.01.20"]
[White "Gukesh, Dommaraju"]
[Black "Sindarov, Javokhir"]
[Result "1/2-1/2"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O d6 6. c3 a6 7. Bb3 Ba7 8. Nbd2 O-O 9. h3 h6 10. Re1 Re8 11. Nf1 Be6 12. Bxe6 Rxe6 13. Ng3 d5 14. Qc2 Qd7 15. b4 Rd8 16. Bb2 dxe4 17. dxe4 Qd3 18. Qb3 Qb5 19. a4 Qb6 20. Qc2 a5 21. b5 Nb8 22. c4 Nbd7 23. Rad1 Ree8 24. Ba3 Qe6 25. Nf5 Bc5 26. Bxc5 Nxc5 27. Rxd8 Rxd8 28. Qc3 Nfd7 29. Qxa5 b6 30. Qa7 Qxc4 31. Qxc7 Re8 32. Nd6 Qe6 33. Nxe8 Qxe8 34. Rd1 1/2-1/2`;

const BYRNE_FISCHER_PGN = `[Event "Rosenwald Memorial"]
[Site "New York, NY USA"]
[Date "1956.10.17"]
[White "Donald Byrne"]
[Black "Robert James Fischer"]
[Result "0-1"]

1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 10. Qc5 Bg4 11. Bg5 Na4 12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1 Be6 18. Bxb6 Bxc4+ 19. Kg1 Ne2+ 20. Kf1 Nxd4+ 21. Kg1 Ne2+ 22. Kf1 Nc3+ 23. Kg1 axb6 24. Qb4 Ra4 25. Qxb6 Nxd1 26. h3 Rxa2 27. Kh2 Nxf2 28. Re1 Rxe1 29. Qd8+ Bf8 30. Nxe1 Bd5 31. Nf3 Ne4 32. Qb8 b5 33. h4 h5 34. Ne5 Kg7 35. Kg1 Bc5+ 36. Kf1 Ng3+ 37. Ke1 Bb4+ 38. Kd1 Bb3+ 39. Kc1 Ne2+ 40. Kb1 Nc3+ 41. Kc1 Rc2# 0-1`;

const AMATEUR_1200_PGN = `[Event "Club Rapid (~1200)"]
[Site "Online"]
[Date "2026.01.15"]
[White "ClubWhite"]
[Black "ClubBlack"]
[WhiteElo "1210"]
[BlackElo "1195"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O O-O 12. Rfe1 c6 13. Ne4 Qb6 14. Qa3 Bf5 15. Ng3 Bg6 16. Nh4 Qxd4 17. Nxg6 Nxg6 18. Bxd5 Qxd5 19. Rad1 Qg5 20. Qb4 b6 21. Ne4 Qh4 22. Rd4 Nf4 23. g3 Nh3+ 24. Kg2 Qh6 25. Nd6 c5 26. Qc4 cxd4 27. Nf5 Qd2 28. Re2 Qg5 29. Ne7+ Kh8 30. Kxh3 Rfe8 31. Qxf7 Rf8 32. Qd5 Qf6 33. Re6 Qxf2 34. Ng6+ hxg6 35. Rxg6 Qf1+ 36. Kh4 Qf2 37. h3 Qxg3+ 38. Rxg3 1-0`;

const BEGINNER_800_PGN = `[Event "Beginner Practice (~800)"]
[Site "Online"]
[Date "2026.01.16"]
[White "BeginnerW"]
[Black "BeginnerB"]
[WhiteElo "810"]
[BlackElo "795"]
[Result "1-0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 4. Qf3 Nf6 5. c3 Bc5 6. d3 d6 7. Bg5 Bg4 8. Qxf6 Qxf6 9. Bxf6 Rg8 10. Nd2 Na5 11. Bb5+ c6 12. Ba4 b5 13. Bc2 Kd7 14. b4 Bxf2+ 15. Kxf2 Nb7 16. h3 Be6 17. Ngf3 h6 18. a4 bxa4 19. Bxa4 a5 20. b5 Nc5 21. bxc6+ Kc7 22. Bb5 Kb6 23. c4 Nxd3+ 24. Ke3 Nf4 25. g3 Nxh3 26. Be7 Nf2 27. Kxf2 Rae8 28. Bxd6 1-0`;

function parseUciInfo(line, fenTurn) {
  const tokens = line.trim().split(/\s+/);
  let depth = 0;
  let score = null;
  let rawWdl = null;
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
    } else if (t === 'wdl') {
      const w = parseInt(tokens[i + 1], 10);
      const d = parseInt(tokens[i + 2], 10);
      const l = parseInt(tokens[i + 3], 10);
      if (Number.isFinite(w) && Number.isFinite(d) && Number.isFinite(l)) {
        rawWdl = [w, d, l];
      }
      i += 3;
    } else if (t === 'nodes') {
      nodes = parseInt(tokens[i + 1], 10) || 0;
      i++;
    } else if (t === 'pv') {
      pv = tokens.slice(i + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m));
      break;
    }
  }
  if (!score || isBound) return null;
  let wdl = null;
  if (rawWdl) {
    const [rw, rd, rl] = rawWdl;
    const white = fenTurn === 'w' ? rw / 10 : rl / 10;
    const draw = rd / 10;
    const black = fenTurn === 'w' ? rl / 10 : rw / 10;
    wdl = { white, draw, black, rawWdl };
  }
  return { depth, score, nodes, pv, bestMove: pv[0] || '', wdl };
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

function calcMoveAccStandard(wpBefore, wpAfter, cpl) {
  const deltaWp = Math.max(0, wpBefore - wpAfter);
  if (deltaWp <= 0.65 && cpl <= 12) return 100;
  const eff = Math.max(0, deltaWp - 0.55);
  let acc = 103.1668 * Math.exp(-0.04354 * eff) - 3.1668;
  if (wpBefore < 20 && cpl > 60) {
    acc = Math.min(acc, 100 * Math.exp(-0.0045 * cpl));
  }
  return Math.max(0, Math.min(100, Math.round(acc * 10) / 10));
}

function calcMoveAccLichess(wpBefore, wpAfter) {
  const delta = Math.max(0, wpBefore - wpAfter);
  const raw = 103.1668 * Math.exp(-0.04354 * delta) - 3.1668;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

function calcLichessAggregate(accs, wps) {
  if (accs.length === 0) return null;
  if (accs.length === 1) return Math.round(accs[0] * 10) / 10;
  const win = Math.max(2, Math.min(8, Math.floor(accs.length / 2) || 2));
  const weights = accs.map((_, i) => {
    const start = Math.max(0, i - Math.floor(win / 2));
    const slice = wps.slice(start, Math.min(wps.length, start + win));
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const stdev = Math.sqrt(slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / slice.length);
    return Math.max(0.5, Math.min(12, stdev));
  });
  const wSum = weights.reduce((a, b) => a + b, 0);
  const weightedMean = accs.reduce((s, a, i) => s + a * weights[i], 0) / (wSum || 1);
  const harmDenom = accs.reduce((s, a) => s + 1 / Math.max(1, a), 0);
  const harmMean = accs.length / harmDenom;
  return Math.round(((weightedMean + harmMean) / 2) * 10) / 10;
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
          reject(new Error(`Native SF timeout waiting for ${label}`));
        }
      }, 60000);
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
      send('setoption name UCI_ShowWDL value true');
      send('isready');
      await waitFor((l) => l === 'readyok');
      const idName = uciLines.find((l) => l.startsWith('id name '))?.replace('id name ', '') || 'Native Stockfish';
      return { idName };
    },
    async evalFen(fen, depth, clearTt = false) {
      if (clearTt) {
        send('ucinewgame');
        send('isready');
        await waitFor((l) => l === 'readyok');
      }
      send(`position fen ${fen}`);
      send(`go depth ${depth}`);
      const lines = await waitFor((l) => l.startsWith('bestmove '), `depth ${depth}`);
      const fenTurn = fen.split(' ')[1];
      let latest = null;
      for (const l of lines) {
        if (l.startsWith('info ')) {
          const p = parseUciInfo(l, fenTurn);
          if (p) latest = p;
        }
      }
      const bestMove = lines[lines.length - 1].split(' ')[1] || '';
      return {
        bestMove,
        depth: latest?.depth ?? 0,
        score: latest?.score ?? { type: 'cp', value: 0 },
        nodes: latest?.nodes ?? 0,
        pv: latest?.pv ?? [],
        wdl: latest?.wdl ?? null,
      };
    },
    close() {
      send('quit');
      proc.kill();
    },
  };
}

async function createBrowserEngine(browserExe, scriptFile) {
  const engineDir = path.join(ROOT, 'public', 'engines');
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    if (cleanUrl === '/' || cleanUrl === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><html><body><script>
        window.__lines = [];
        window.__uciLines = [];
        window.__ready = false;
        window.__send = (cmd) => {
          if (window.__sf) window.__sf.postMessage(cmd);
        };
        window.__drain = () => { const out = window.__lines.slice(); window.__lines = []; return out; };
        const wasmUrl = location.origin + '/${scriptFile.replace(/\.js$/, '.wasm')}';
        fetch('/${scriptFile}').then(r => r.text()).then(txt => {
          const blob = new Blob([txt], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          const w = new Worker(blobUrl + '#' + encodeURIComponent(wasmUrl));
          w.onmessage = (e) => {
            const s = String(e.data).trim();
            if (!window.__ready) {
              window.__uciLines.push(s);
              if (s === 'uciok') {
                w.postMessage('setoption name UCI_ShowWDL value true');
                w.postMessage('isready');
              }
              if (s === 'readyok') window.__ready = true;
            } else {
              window.__lines.push(s);
            }
          };
          w.onerror = (e) => window.__lines.push('WORKER_ERROR:' + (e.message || e.type));
          window.__sf = w;
          w.postMessage('uci');
        }).catch(err => window.__lines.push('FETCH_ERR:' + err.message));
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf19-bench-'));
  const browserProc = spawn(
    browserExe,
    ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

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
    if (res.exceptionDetails) throw new Error('JS error: ' + JSON.stringify(res.exceptionDetails));
    return res.result?.value;
  };

  await cdp('Page.enable');
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });

  const start = Date.now();
  while (Date.now() - start < 45000) {
    const ready = await evalJs('window.__ready === true');
    if (ready) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const uciLines = await evalJs('window.__uciLines');
  await evalJs(`window.__send("setoption name Hash value ${HASH_MB}"); window.__send("setoption name Threads value ${THREADS}"); window.__send("isready");`);
  await new Promise((r) => setTimeout(r, 150));
  await evalJs('window.__drain()');

  return {
    idName: uciLines.find((l) => l.startsWith('id name '))?.replace('id name ', '') || scriptFile,
    nnueNetwork: uciLines.find((l) => l.startsWith('option name EvalFile ')) || '',
    async evalFen(fen, depth, clearTt = false) {
      if (clearTt) {
        await evalJs(`window.__send("ucinewgame"); window.__send("isready");`);
        for (let i = 0; i < 40; i++) {
          const lines = await evalJs('window.__drain()');
          if (lines.includes('readyok')) break;
          await new Promise((r) => setTimeout(r, 25));
        }
      }
      await evalJs(`window.__send(${JSON.stringify(`position fen ${fen}`)}); window.__send("go depth ${depth}");`);
      const fenTurn = fen.split(' ')[1];
      let latest = null;
      let bestMove = '';
      const t0 = Date.now();
      while (Date.now() - t0 < 60000) {
        const lines = await evalJs('window.__drain()');
        for (const l of lines) {
          if (l.startsWith('info ')) {
            const p = parseUciInfo(l, fenTurn);
            if (p) latest = p;
          } else if (l.startsWith('bestmove ')) {
            bestMove = l.split(' ')[1] || '';
          }
        }
        if (bestMove) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      return {
        bestMove,
        depth: latest?.depth ?? 0,
        score: latest?.score ?? { type: 'cp', value: 0 },
        nodes: latest?.nodes ?? 0,
        pv: latest?.pv ?? [],
        wdl: latest?.wdl ?? null,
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

function buildMoves(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const hist = chess.history({ verbose: true });
  const r = new Chess();
  const out = [];
  for (let i = 0; i < hist.length; i++) {
    const m = hist[i];
    const fenBefore = r.fen();
    r.move(m);
    const fenAfter = r.fen();
    out.push({
      ply: i + 1,
      turn: m.color,
      san: m.san,
      uci: `${m.from}${m.to}${m.promotion || ''}`,
      fenBefore,
      fenAfter,
      legalMoves: new Chess(fenBefore).moves().length,
      isTerminalAfter: r.isCheckmate() || r.isStalemate() || r.isInsufficientMaterial(),
      isCheckmateAfter: r.isCheckmate(),
    });
  }
  return out;
}

async function evalGameWithEngine(engine, pgn, depth, clearTt = false) {
  const moves = buildMoves(pgn);
  const cache = new Map();
  const get = async (fen, isTerminalCheckmate, turn) => {
    const c = new Chess(fen);
    if (c.isCheckmate()) {
      return { bestMove: '(none)', depth: 0, score: { type: 'mate', value: c.turn() === 'b' ? 1 : -1 }, nodes: 0, pv: [], wdl: null };
    }
    if (c.isStalemate() || c.isInsufficientMaterial()) {
      return { bestMove: '(none)', depth: 0, score: { type: 'cp', value: 0 }, nodes: 0, pv: [], wdl: null };
    }
    if (!cache.has(fen)) {
      cache.set(fen, await engine.evalFen(fen, depth, clearTt));
    }
    return cache.get(fen);
  };

  const wStdAcc = [], bStdAcc = [], wLichAcc = [], bLichAcc = [];
  const wWpBefore = [], bWpBefore = [];
  const wCpl = [], bCpl = [];
  const diagnostics = [];

  for (const m of moves) {
    const eb = await get(m.fenBefore);
    const ea = await get(m.fenAfter);
    const cpBefore = scoreToCp(eb.score);
    const cpAfter = scoreToCp(ea.score);
    const wpB = m.turn === 'w' ? cpToWinProb(cpBefore) : 100 - cpToWinProb(cpBefore);
    const wpA = m.turn === 'w' ? cpToWinProb(cpAfter) : 100 - cpToWinProb(cpAfter);
    const isBest = m.uci.toLowerCase() === (eb.bestMove || '').toLowerCase();
    const isForced = m.legalMoves === 1;
    let cpl = isBest || isForced ? 0 : Math.max(0, (m.turn === 'w' ? cpBefore - cpAfter : cpAfter - cpBefore));
    const stdAcc = isBest || isForced ? 100 : calcMoveAccStandard(wpB, wpA, cpl);
    const lichAcc = isBest || isForced ? 100 : calcMoveAccLichess(wpB, wpA);

    if (m.turn === 'w') {
      wStdAcc.push(stdAcc);
      wLichAcc.push(lichAcc);
      wWpBefore.push(wpB);
      wCpl.push(cpl);
    } else {
      bStdAcc.push(stdAcc);
      bLichAcc.push(lichAcc);
      bWpBefore.push(wpB);
      bCpl.push(cpl);
    }

    diagnostics.push({
      ply: m.ply,
      turn: m.turn,
      san: m.san,
      uci: m.uci,
      bestMove: eb.bestMove,
      achievedDepth: eb.depth,
      evalBeforeCp: cpBefore,
      evalAfterCp: cpAfter,
      wdlBefore: eb.wdl ? `${eb.wdl.white}/${eb.wdl.draw}/${eb.wdl.black}` : 'N/A',
      cpl,
      stdAcc,
      lichAcc,
    });
  }

  const mean = (arr) => Math.round((arr.reduce((a, b) => a + b, 0) / (arr.length || 1)) * 10) / 10;
  return {
    plies: moves.length,
    whiteStandardAcc: mean(wStdAcc),
    blackStandardAcc: mean(bStdAcc),
    whiteLichessAcc: calcLichessAggregate(wLichAcc, wWpBefore),
    blackLichessAcc: calcLichessAggregate(bLichAcc, bWpBefore),
    whiteAcpl: mean(wCpl),
    blackAcpl: mean(bCpl),
    diagnostics,
  };
}

async function main() {
  const browserExe = BROWSER_CANDIDATES.find((p) => fs.existsSync(p));
  if (!browserExe) throw new Error('Chrome/Edge not found');
  if (!fs.existsSync(DEFAULT_NATIVE_SF)) throw new Error('Native Stockfish exe not found');

  console.log('Launching Native Stockfish 19 & Browser Stockfish 19 (Lite + Full)...');
  const nativeSf = createNativeEngine(DEFAULT_NATIVE_SF);
  const liteSf = await createBrowserEngine(browserExe, 'stockfish-19-lite-single.js');
  const fullSf = await createBrowserEngine(browserExe, 'stockfish-19-single.js');

  try {
    const natMeta = await nativeSf.init();
    console.log('Native:', natMeta.idName);
    console.log('Lite WASM:', liteSf.idName, liteSf.nnueNetwork);
    console.log('Full WASM:', fullSf.idName, fullSf.nnueNetwork);

    // 1. 22-position benchmark at Depth 12 (Lite vs Native and Full vs Native)
    const posResults = [];
    for (const pos of BENCHMARK_POSITIONS) {
      const c = new Chess(pos.fen);
      let l, f, n;
      if (c.isCheckmate()) {
        const val = c.turn() === 'b' ? 1 : -1;
        l = f = n = { bestMove: '(none)', depth: 0, score: { type: 'mate', value: val }, nodes: 0, pv: [], wdl: null };
      } else {
        l = await liteSf.evalFen(pos.fen, 12, true);
        f = await fullSf.evalFen(pos.fen, 12, true);
        n = await nativeSf.evalFen(pos.fen, 12, true);
      }
      const lCp = scoreToCp(l.score);
      const fCp = scoreToCp(f.score);
      const nCp = scoreToCp(n.score);
      posResults.push({
        id: pos.id,
        category: pos.category,
        name: pos.name,
        lite: l,
        full: f,
        native: n,
        liteMatchesNative: l.bestMove === n.bestMove,
        fullMatchesNative: f.bestMove === n.bestMove,
        liteAbsDeltaCp: l.score.type === 'cp' && n.score.type === 'cp' ? Math.abs(lCp - nCp) : 0,
        fullAbsDeltaCp: f.score.type === 'cp' && n.score.type === 'cp' ? Math.abs(fCp - nCp) : 0,
      });
    }

    const nonTerm = posResults.filter((r) => r.lite.score.type === 'cp' && r.native.score.type === 'cp');
    const summary22 = {
      totalPositions: posResults.length,
      liteBestMoveMatchPct: Math.round((posResults.filter((r) => r.liteMatchesNative).length / posResults.length) * 1000) / 10,
      fullBestMoveMatchPct: Math.round((posResults.filter((r) => r.fullMatchesNative).length / posResults.length) * 1000) / 10,
      liteMeanAbsDeltaCp: Math.round((nonTerm.reduce((s, r) => s + r.liteAbsDeltaCp, 0) / nonTerm.length) * 10) / 10,
      fullMeanAbsDeltaCp: Math.round((nonTerm.reduce((s, r) => s + r.fullAbsDeltaCp, 0) / nonTerm.length) * 10) / 10,
    };
    console.log('22-Position Parity Summary:', summary22);

    // 2. Game 12 Gukesh-Sindarov depth ladder (Depth 12, 15, 17) + ongoing prefix + reference games
    console.log('Running Gukesh-Sindarov Game 12 Depth 12/15/17 & ongoing prefix...');
    const g12LiteD12 = await evalGameWithEngine(liteSf, GUKESH_SINDAROV_2026_G12_PGN, 12, false);
    const g12FullD12 = await evalGameWithEngine(fullSf, GUKESH_SINDAROV_2026_G12_PGN, 12, false);
    const g12NativeD15 = await evalGameWithEngine(nativeSf, GUKESH_SINDAROV_2026_G12_PGN, 15, false);
    const g12NativeD17 = await evalGameWithEngine(nativeSf, GUKESH_SINDAROV_2026_G12_PGN, 17, false);
    const g12OngoingNativeD17 = await evalGameWithEngine(nativeSf, GUKESH_SINDAROV_2026_ONGOING_PGN, 17, false);
    const g12OngoingLiteD15 = await evalGameWithEngine(liteSf, GUKESH_SINDAROV_2026_ONGOING_PGN, 15, false);

    // Reference complete games at Depth 12 with Stockfish 19 Lite + Full
    const byrneLiteD12 = await evalGameWithEngine(liteSf, BYRNE_FISCHER_PGN, 12, false);
    const byrneFullD12 = await evalGameWithEngine(fullSf, BYRNE_FISCHER_PGN, 12, false);
    const gukesh2024LiteD12 = await evalGameWithEngine(liteSf, GUKESH_SINDAROV_2024_PGN, 12, false);
    const amateurLiteD12 = await evalGameWithEngine(liteSf, AMATEUR_1200_PGN, 12, false);
    const beginnerLiteD12 = await evalGameWithEngine(liteSf, BEGINNER_800_PGN, 12, false);

    // Save CSV move-by-move diagnostic for Gukesh-Sindarov Game 12 (Native D17 vs Lite D12)
    const csvRows = ['ply,turn,san,uci,liteD12_best,liteD12_cpBefore,liteD12_cpl,liteD12_stdAcc,nativeD17_best,nativeD17_cpBefore,nativeD17_wdl,nativeD17_cpl,nativeD17_stdAcc,nativeD17_lichAcc'];
    for (let i = 0; i < g12LiteD12.diagnostics.length; i++) {
      const a = g12LiteD12.diagnostics[i];
      const b = g12NativeD17.diagnostics[i];
      csvRows.push([a.ply, a.turn, a.san, a.uci, a.bestMove, a.evalBeforeCp, a.cpl, a.stdAcc, b.bestMove, b.evalBeforeCp, b.wdlBefore, b.cpl, b.stdAcc, b.lichAcc].join(','));
    }
    fs.writeFileSync(path.join(ROOT, 'benchmarks', 'gukesh-sindarov-diagnostics.csv'), csvRows.join('\n'));

    const stripDiag = ({ diagnostics: _d, ...rest }) => rest;
    const report = {
      generatedAt: new Date().toISOString(),
      engines: {
        lite: { idName: liteSf.idName, nnue: liteSf.nnueNetwork },
        full: { idName: fullSf.idName, nnue: fullSf.nnueNetwork },
        native: { idName: natMeta.idName },
      },
      positionSummary: summary22,
      positions: posResults,
      games: {
        gukeshSindarov2026G12: {
          liteD12: stripDiag(g12LiteD12),
          fullD12: stripDiag(g12FullD12),
          nativeD15: stripDiag(g12NativeD15),
          nativeD17: stripDiag(g12NativeD17),
        },
        gukeshSindarov2026G12OngoingMoves1to29: {
          liteD15: stripDiag(g12OngoingLiteD15),
          nativeD17: stripDiag(g12OngoingNativeD17),
        },
        byrneFischer1956: {
          liteD12: stripDiag(byrneLiteD12),
          fullD12: stripDiag(byrneFullD12),
        },
        gukeshSindarov2024: {
          liteD12: stripDiag(gukesh2024LiteD12),
        },
        amateur1200: {
          liteD12: stripDiag(amateurLiteD12),
        },
        beginner800: {
          liteD12: stripDiag(beginnerLiteD12),
        },
      },
    };
    fs.writeFileSync(path.join(ROOT, 'benchmarks', 'stockfish19-parity-results.json'), JSON.stringify(report, null, 2));
    console.log('Game Calibration Summary:', JSON.stringify(report.games, null, 2));
  } finally {
    nativeSf.close();
    liteSf.close();
    fullSf.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
