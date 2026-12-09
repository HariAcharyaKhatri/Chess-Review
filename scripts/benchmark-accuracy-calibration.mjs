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

function currentMoveAcc(wpB, wpA, cpl) {
  const delta = Math.max(0, wpB - wpA);
  if (delta <= 0.65 && cpl <= 12) return 100;
  const eff = Math.max(0, delta - 0.55);
  const wpAcc = 103.1668 * Math.exp(-0.04354 * eff) - 3.1668;
  let cplAcc = 100;
  if (wpB < 20 && cpl > 60) cplAcc = 100 * Math.exp(-0.0045 * cpl);
  return Math.max(0, Math.min(100, Math.round(Math.min(wpAcc, cplAcc) * 10) / 10));
}

function lichessMoveAcc(wpB, wpA) {
  const delta = Math.max(0, wpB - wpA);
  const raw = 103.1668 * Math.exp(-0.04354 * delta) - 3.1668;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

function lichessAggregate(accs, wps) {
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
        if (line) {
          for (const w of this.waiters) w(line);
        }
      }
    });
  }
  send(cmd) {
    this.proc.stdin.write(cmd + '\n');
  }
  async init() {
    await new Promise((resolve) => {
      const fn = (line) => {
        if (line === 'uciok') {
          this.waiters = this.waiters.filter((w) => w !== fn);
          resolve();
        }
      };
      this.waiters.push(fn);
      this.send('uci');
    });
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 32');
    this.send('setoption name UCI_ShowWDL value true');
    await new Promise((resolve) => {
      const fn = (line) => {
        if (line === 'readyok') {
          this.waiters = this.waiters.filter((w) => w !== fn);
          resolve();
        }
      };
      this.waiters.push(fn);
      this.send('isready');
    });
  }
  async evalPos(fen, depth = 12, searchmove = null) {
    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      return {
        bestMove: '',
        score: { type: 'mate', value: turn === 'w' ? -0 : 0 },
        wdl: turn === 'w' ? { win: 0, draw: 0, loss: 100 } : { win: 100, draw: 0, loss: 0 },
        depth: 0,
      };
    }
    if (chess.isStalemate() || chess.isDraw()) {
      return { bestMove: '', score: { type: 'cp', value: 0 }, wdl: { win: 0, draw: 100, loss: 0 }, depth: 0 };
    }
    return new Promise((resolve) => {
      let bestScore = { type: 'cp', value: 0 };
      let bestDepth = 0;
      let wdl = null;
      const fn = (line) => {
        if (line.startsWith('info ') && line.includes(' score ')) {
          const dm = line.match(/\bdepth (\d+)/);
          const d = dm ? parseInt(dm[1], 10) : 0;
          const sm = line.match(/\bscore (cp|mate) (-?\d+)/);
          if (sm && d >= bestDepth) {
            bestDepth = d;
            let val = parseInt(sm[2], 10);
            if (turn === 'b') val = -val; // normalize to White perspective
            bestScore = { type: sm[1], value: val };
            const wm = line.match(/\bwdl (\d+) (\d+) (\d+)/);
            if (wm) {
              const w = parseInt(wm[1], 10) / 10;
              const dr = parseInt(wm[2], 10) / 10;
              const l = parseInt(wm[3], 10) / 10;
              wdl = turn === 'w' ? { win: w, draw: dr, loss: l } : { win: l, draw: dr, loss: w };
            }
          }
        } else if (line.startsWith('bestmove ')) {
          this.waiters = this.waiters.filter((w) => w !== fn);
          const bm = line.split(/\s+/)[1] || '';
          resolve({ bestMove: bm, score: bestScore, wdl, depth: bestDepth });
        }
      };
      this.waiters.push(fn);
      this.send(`position fen ${fen}`);
      this.send(searchmove ? `go depth ${depth} searchmoves ${searchmove}` : `go depth ${depth}`);
    });
  }
  close() {
    this.send('quit');
    this.proc.kill();
  }
}

async function run() {
  const pgn = fs.readFileSync(path.join(__dirname, 'game_189028275404.pgn'), 'utf8').replace(/^\uFEFF/, '');
  const chess = new Chess();
  chess.loadPgn(pgn);
  const history = chess.history({ verbose: true });

  const eng = new NativeEngine();
  await eng.init();

  const rows = [];
  const c = new Chess();
  for (let i = 0; i < history.length; i++) {
    const m = history[i];
    const fenBefore = c.fen();
    const legalCount = c.moves().length;
    const turn = c.turn();
    const uci = m.from + m.to + (m.promotion || '');
    c.move(m);
    const fenAfter = c.fen();

    const evalBefore = await eng.evalPos(fenBefore, 12);
    const isBest = evalBefore.bestMove === uci;
    const evalPlayedRoot = isBest ? evalBefore : await eng.evalPos(fenBefore, 12, uci);
    const evalAfter = await eng.evalPos(fenAfter, 12);

    const wpBefore = playerWinProb(evalBefore.score, turn);
    const wpAfterIndep = playerWinProb(evalAfter.score, turn);
    const wpAfterRoot = playerWinProb(evalPlayedRoot.score, turn);

    const cplIndep = isBest ? 0 : calcCpl(evalBefore.score, evalAfter.score, turn);
    const cplRoot = isBest ? 0 : calcCpl(evalBefore.score, evalPlayedRoot.score, turn);

    const accCurrent = isBest ? 100 : currentMoveAcc(wpBefore, wpAfterIndep, cplIndep);
    const accLichessRoot = isBest ? 100 : lichessMoveAcc(wpBefore, wpAfterRoot);

    rows.push({
      ply: i + 1,
      moveNum: Math.floor(i / 2) + 1,
      turn,
      san: m.san,
      uci,
      bestMove: evalBefore.bestMove,
      isBest,
      legalCount,
      cpBefore: scoreToCp(evalBefore.score),
      cpAfterIndep: scoreToCp(evalAfter.score),
      cpAfterRoot: scoreToCp(evalPlayedRoot.score),
      wpBefore: Math.round(wpBefore * 10) / 10,
      wpAfterIndep: Math.round(wpAfterIndep * 10) / 10,
      wpAfterRoot: Math.round(wpAfterRoot * 10) / 10,
      cplIndep,
      cplRoot,
      accCurrent,
      accLichessRoot,
    });
  }
  eng.close();

  const wRows = rows.filter((r) => r.turn === 'w');
  const bRows = rows.filter((r) => r.turn === 'b');
  const mean = (arr) => Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10;

  console.log('=== Game 189028275404 Diagnostic (Native SF19 Depth 12) ===');
  console.log('Total plies:', rows.length, '(W:', wRows.length, 'B:', bRows.length, ')');
  console.log('White Current Arith:', mean(wRows.map((r) => r.accCurrent)), '% | ACPL(indep):', mean(wRows.map((r) => r.cplIndep)));
  console.log('Black Current Arith:', mean(bRows.map((r) => r.accCurrent)), '% | ACPL(indep):', mean(bRows.map((r) => r.cplIndep)));
  console.log('White Lichess(Root):', lichessAggregate(wRows.map((r) => r.accLichessRoot), wRows.map((r) => r.wpBefore)), '% | ACPL(root):', mean(wRows.map((r) => r.cplRoot)));
  console.log('Black Lichess(Root):', lichessAggregate(bRows.map((r) => r.accLichessRoot), bRows.map((r) => r.wpBefore)), '% | ACPL(root):', mean(bRows.map((r) => r.cplRoot)));

  console.log('\nTop Black moves with CPL >= 30 (Root vs Indep):');
  for (const r of bRows.filter((x) => x.cplRoot >= 30 || x.cplIndep >= 30)) {
    console.log(
      `  ${r.moveNum}...${r.san} (best ${r.bestMove}) | cpB:${r.cpBefore} cpRoot:${r.cpAfterRoot} cpIndep:${r.cpAfterIndep} | cplRoot:${r.cplRoot} cplIndep:${r.cplIndep} | wpB:${r.wpBefore} wpR:${r.wpAfterRoot} | accCurr:${r.accCurrent} accLichR:${r.accLichessRoot}`
    );
  }

  fs.writeFileSync(path.join(ROOT, 'benchmarks', 'game-189028275404-diagnostics.json'), JSON.stringify(rows, null, 2));
  const csvHeader = Object.keys(rows[0]).join(',');
  const csvBody = rows.map((r) => Object.values(r).join(',')).join('\n');
  fs.writeFileSync(path.join(ROOT, 'benchmarks', 'game-189028275404-diagnostics.csv'), `${csvHeader}\n${csvBody}\n`);
  console.log('\nSaved benchmarks/game-189028275404-diagnostics.{json,csv}');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
