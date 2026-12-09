import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const NATIVE_SF =
  process.env.STOCKFISH_PATH ||
  'C:\\Users\\harik\\.gemini\\antigravity\\brain\\ec10230a-cb53-4170-966d-c88c001a07f0\\scratch\\stockfish\\stockfish\\stockfish-windows-x86-64-universal.exe';

function scoreToCp(score) {
  if (!score || !Number.isFinite(score.value)) return 0;
  if (score.type === 'cp') return Math.max(-2000, Math.min(2000, score.value));
  if (score.value > 0) return Math.max(1000, 2500 - score.value * 50);
  if (score.value < 0) return Math.min(-1000, -2500 - score.value * 50);
  return Object.is(score.value, -0) ? -2500 : 2500;
}

function cpToWinProb(cp) {
  const clamped = Math.max(-3000, Math.min(3000, cp));
  const prob = 2 / (1 + Math.exp(-0.00368208 * clamped)) - 1;
  return Math.max(0, Math.min(100, 50 + 50 * prob));
}

function playerWinProb(score, turn) {
  const wp = cpToWinProb(scoreToCp(score));
  return turn === 'w' ? wp : 100 - wp;
}

function calcCpl(scoreBefore, scoreAfter, turn) {
  const b = scoreToCp(scoreBefore);
  const a = scoreToCp(scoreAfter);
  const pb = turn === 'w' ? b : -b;
  const pa = turn === 'w' ? a : -a;
  return Math.max(0, pb - pa);
}

function oldMoveAcc(wpB, wpA, cpl) {
  const delta = Math.max(0, wpB - wpA);
  if (delta <= 0.65 && cpl <= 12) return 100;
  const eff = Math.max(0, delta - 0.55);
  const wpAcc = 103.1668 * Math.exp(-0.04354 * eff) - 3.1668;
  let cplAcc = 100;
  if (wpB < 20 && cpl > 60) cplAcc = 100 * Math.exp(-0.0045 * cpl);
  return Math.max(0, Math.min(100, Math.round(Math.min(wpAcc, cplAcc) * 10) / 10));
}

function balancedMoveAcc(wpB, wpA, cpl, evalB, evalA, turn) {
  const delta = Math.max(0, wpB - wpA);
  if (delta <= 0.35 && cpl <= 8) return 100;
  const eff = Math.max(0, delta - 0.25);
  const wpAcc = 103.1668 * Math.exp(-0.04354 * eff) - 3.1668;
  let convAcc = 100;
  if (wpB >= 80 && cpl >= 80) {
    convAcc = 100 * Math.exp(-0.0014 * (cpl - 40));
    if (evalB.type === 'mate' && ((turn === 'w' && evalB.value > 0) || (turn === 'b' && evalB.value < 0)) && evalA.type !== 'mate') {
      convAcc *= 0.85;
    }
    convAcc = 0.4 * wpAcc + 0.6 * convAcc;
  }
  let lostAcc = 100;
  if (wpB < 20 && cpl > 60) lostAcc = 100 * Math.exp(-0.0045 * cpl);
  return Math.max(0, Math.min(100, Math.round(Math.min(wpAcc, convAcc, lostAcc) * 10) / 10));
}

function lichessMoveAcc(wpB, wpA) {
  const delta = Math.max(0, wpB - wpA);
  const raw = 103.1668 * Math.exp(-0.04354 * delta) - 3.1668;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

function lichessAgg(accs, wps) {
  if (accs.length === 0) return null;
  if (accs.length === 1) return Math.round(accs[0] * 10) / 10;
  const windowSize = Math.max(2, Math.min(8, Math.floor(accs.length / 2) || 2));
  const weights = [];
  for (let i = 0; i < accs.length; i++) {
    const start = Math.max(0, i - Math.floor(windowSize / 2));
    const end = Math.min(accs.length, start + windowSize);
    const slice = wps.slice(start, end);
    const mean = slice.reduce((s, v) => s + v, 0) / slice.length;
    const stdev = Math.sqrt(slice.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / slice.length);
    weights.push(Math.max(0.5, Math.min(12, stdev)));
  }
  const wSum = weights.reduce((s, w) => s + w, 0);
  const wMean = accs.reduce((s, a, idx) => s + a * weights[idx], 0) / (wSum || 1);
  const hMean = accs.length / accs.reduce((s, a) => s + 1 / Math.max(1, a), 0);
  return Math.round(((wMean + hMean) / 2) * 10) / 10;
}

class NativeEngine {
  constructor() {
    this.proc = spawn(NATIVE_SF, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.buffer = '';
    this.waiters = [];
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString();
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (line) for (const w of this.waiters) w(line);
      }
    });
  }
  send(cmd) { this.proc.stdin.write(cmd + '\n'); }
  async init() {
    await new Promise((res) => {
      const fn = (l) => { if (l === 'uciok') { this.waiters = this.waiters.filter((w) => w !== fn); res(); } };
      this.waiters.push(fn);
      this.send('uci');
    });
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 32');
    await new Promise((res) => {
      const fn = (l) => { if (l === 'readyok') { this.waiters = this.waiters.filter((w) => w !== fn); res(); } };
      this.waiters.push(fn);
      this.send('isready');
    });
  }
  async evalPos(fen, depth = 12, searchmove = null) {
    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const chess = new Chess(fen);
    if (chess.isCheckmate()) return { bestMove: '', score: { type: 'mate', value: turn === 'w' ? -0 : 0 } };
    if (chess.isStalemate() || chess.isDraw()) return { bestMove: '', score: { type: 'cp', value: 0 } };
    return new Promise((res) => {
      let bestScore = { type: 'cp', value: 0 };
      let bestDepth = 0;
      const fn = (line) => {
        if (line.startsWith('info ') && line.includes(' score ')) {
          const dm = line.match(/\bdepth (\d+)/);
          const d = dm ? parseInt(dm[1], 10) : 0;
          const sm = line.match(/\bscore (cp|mate) (-?\d+)/);
          if (sm && d >= bestDepth) {
            bestDepth = d;
            let val = parseInt(sm[2], 10);
            if (turn === 'b') val = -val;
            bestScore = { type: sm[1], value: val };
          }
        } else if (line.startsWith('bestmove ')) {
          this.waiters = this.waiters.filter((w) => w !== fn);
          res({ bestMove: line.split(/\s+/)[1] || '', score: bestScore });
        }
      };
      this.waiters.push(fn);
      this.send(`position fen ${fen}`);
      this.send(searchmove ? `go depth ${depth} searchmoves ${searchmove}` : `go depth ${depth}`);
    });
  }
  close() { this.send('quit'); this.proc.kill(); }
}

const GUKESH_PGN = `[Event "FIDE World Cup"]
[Date "2024.01.20"]
[White "Gukesh, Dommaraju"]
[Black "Sindarov, Javokhir"]
[Result "1/2-1/2"]
1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O d6 6. c3 a6 7. Bb3 Ba7 8. Nbd2 O-O 9. h3 h6 10. Re1 Re8 11. Nf1 Be6 12. Bxe6 Rxe6 13. Ng3 d5 14. Qc2 Qd7 15. b4 Rd8 16. Bb2 dxe4 17. dxe4 Qd3 18. Qb3 Qb5 19. a4 Qb6 20. Qc2 a5 21. b5 Nb8 22. c4 Nbd7 23. Rad1 Ree8 24. Ba3 Qe6 25. Nf5 Bc5 26. Bxc5 Nxc5 27. Rxd8 Rxd8 28. Qc3 Nfd7 29. Qxa5 b6 30. Qa7 Qxc4 31. Qxc7 Re8 32. Nd6 Qe6 33. Nxe8 Qxe8 34. Rd1 1/2-1/2`;

const BYRNE_FISCHER_PGN = `[Event "Rosenwald Memorial"]
[Date "1956.10.17"]
[White "Byrne, Donald"]
[Black "Fischer, Robert James"]
[Result "0-1"]
1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 10. Qc5 Bg4 11. Bg5 Na4 12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1 Be6 18. Bxb6 Bxc4+ 19. Kg1 Ne2+ 20. Kf1 Nxd4+ 21. Kg1 Ne2+ 22. Kf1 Nc3+ 23. Kg1 axb6 24. Qb4 Ra4 25. Qxb6 Nxd1 26. h3 Rxa2 27. Kh2 Nxf2 28. Re1 Rxe1 29. Qd8+ Bf8 30. Nxe1 Bd5 31. Nf3 Ne4 32. Qb8 b5 33. h4 h5 34. Ne5 Kg7 35. Kg1 Bc5+ 36. Kf1 Ng3+ 37. Ke1 Bb4+ 38. Kd1 Bb3+ 39. Kc1 Ne2+ 40. Kb1 Nc3+ 41. Kc1 Rc2# 0-1`;

async function analyzeOne(eng, label, pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn.replace(/^\uFEFF/, ''));
  const history = chess.history({ verbose: true });
  const c = new Chess();

  const wOld = [], bOld = [], wBal = [], bBal = [], wLich = [], bLich = [], wWp = [], bWp = [];
  for (const m of history) {
    const fenB = c.fen();
    const legal = c.moves().length;
    const turn = c.turn();
    const uci = m.from + m.to + (m.promotion || '');
    c.move(m);
    const fenA = c.fen();
    if (legal === 1) continue;

    const eB = await eng.evalPos(fenB, 12);
    const isBest = eB.bestMove === uci;
    const eA = await eng.evalPos(fenA, 12);
    let eRoot = eB;
    if (!isBest) {
      const prelimCpl = calcCpl(eB.score, eA.score, turn);
      if (prelimCpl >= 15 || eB.score.type === 'mate' || eA.score.type === 'mate') {
        eRoot = await eng.evalPos(fenB, 12, uci);
      } else {
        eRoot = eA;
      }
    }

    const wpB = playerWinProb(eB.score, turn);
    const wpAIndep = playerWinProb(eA.score, turn);
    const wpARoot = playerWinProb(eRoot.score, turn);
    const cplIndep = isBest ? 0 : calcCpl(eB.score, eA.score, turn);
    const cplRoot = isBest ? 0 : calcCpl(eB.score, eRoot.score, turn);

    const oAcc = isBest ? 100 : oldMoveAcc(wpB, wpAIndep, cplIndep);
    const bAcc = isBest ? 100 : balancedMoveAcc(wpB, wpARoot, cplRoot, eB.score, eRoot.score, turn);
    const lAcc = isBest ? 100 : lichessMoveAcc(wpB, wpARoot);

    if (turn === 'w') { wOld.push(oAcc); wBal.push(bAcc); wLich.push(lAcc); wWp.push(wpB); }
    else { bOld.push(oAcc); bBal.push(bAcc); bLich.push(lAcc); bWp.push(wpB); }
  }
  const mean = (arr) => Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10;
  return {
    label,
    plies: history.length,
    white: { old: mean(wOld), balanced: lichessAgg(wBal, wWp), lichess: lichessAgg(wLich, wWp) },
    black: { old: mean(bOld), balanced: lichessAgg(bBal, bWp), lichess: lichessAgg(bLich, bWp) },
  };
}

async function main() {
  const eng = new NativeEngine();
  await eng.init();
  const pgn189 = fs.readFileSync(path.join(__dirname, 'game_189028275404.pgn'), 'utf8');
  const results = [];
  results.push(await analyzeOne(eng, 'Tarek-lotfy vs HariAcharyaKhatri (189028275404, ~760 Bullet)', pgn189));
  results.push(await analyzeOne(eng, 'Gukesh vs Sindarov (GM Classical)', GUKESH_PGN));
  results.push(await analyzeOne(eng, 'Byrne vs Fischer 1956 (GM)', BYRNE_FISCHER_PGN));
  eng.close();

  console.table(
    results.map((r) => ({
      Game: r.label,
      Plies: r.plies,
      'W Old': r.white.old,
      'W Bal': r.white.balanced,
      'W Lich': r.white.lichess,
      'B Old': r.black.old,
      'B Bal': r.black.balanced,
      'B Lich': r.black.lichess,
    }))
  );
  fs.writeFileSync(path.join(ROOT, 'benchmarks', 'phase5-multi-game-calibration.json'), JSON.stringify(results, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
