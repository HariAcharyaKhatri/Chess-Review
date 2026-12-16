import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import {
  isValidScore,
  getPlayerWinProbability,
  calculateCentipawnLoss,
  computeSingleMoveAccuracy,
  aggregateMetricsByMode,
  calculatePerformanceRating,
} from '../src/chess/accuracyCore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const NATIVE_SF =
  process.env.STOCKFISH_PATH ||
  'C:\\Users\\harik\\.gemini\\antigravity\\brain\\ec10230a-cb53-4170-966d-c88c001a07f0\\scratch\\stockfish\\stockfish\\stockfish-windows-x86-64-universal.exe';

const CORPUS_PATH = path.join(ROOT, 'benchmarks', 'phase9_4-calibration-corpus.json');
const REGRESSION_PATH = path.join(ROOT, 'benchmarks', 'mandatory-regression-games.json');
const OUT_CORPUS_RESULTS = path.join(ROOT, 'benchmarks', 'phase9_4-calibration-280games.json');
const OUT_REG_RESULTS = path.join(ROOT, 'benchmarks', 'phase9_4-mandatory-regressions.json');

const TARGET_DEPTH = parseInt(process.env.BENCH_DEPTH || '10', 10);
const HASH_MB = parseInt(process.env.BENCH_HASH || '32', 10);
const THREADS_PER_WORKER = 1; // deterministic 1-thread search per worker
const WORKER_COUNT = Math.max(1, Math.min(4, parseInt(process.env.BENCH_WORKERS || String(Math.min(4, os.cpus().length || 2)), 10)));
const MAX_CORPUS_PLIES = 80; // full analysis up to 80 plies per corpus game for throughput; mandatory games use full plies

class DeterministicEngine {
  constructor() {
    this.proc = spawn(NATIVE_SF, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.buffer = '';
    this.waiters = [];
    this.engineName = 'Stockfish';
    this.nnueFile = null;
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString();
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        if (line.startsWith('id name ')) this.engineName = line.slice(8).trim();
        if (line.startsWith('option name EvalFile ')) {
          const defMatch = line.match(/\bdefault\s+(\S+)/);
          if (defMatch) this.nnueFile = defMatch[1];
        }
        for (const w of [...this.waiters]) w(line);
      }
    });
  }

  send(cmd) {
    this.proc.stdin.write(cmd + '\n');
  }

  async init() {
    await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('UCI handshake timeout')), 15000);
      const fn = (l) => {
        if (l === 'uciok') {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== fn);
          res();
        }
      };
      this.waiters.push(fn);
      this.send('uci');
    });
    this.send(`setoption name Threads value ${THREADS_PER_WORKER}`);
    this.send(`setoption name Hash value ${HASH_MB}`);
    this.send('setoption name UCI_ShowWDL value true');
    await this.isReady();
  }

  async isReady() {
    await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('isready timeout')), 15000);
      const fn = (l) => {
        if (l === 'readyok') {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== fn);
          res();
        }
      };
      this.waiters.push(fn);
      this.send('isready');
    });
  }

  async clearHash() {
    this.send('setoption name Clear Hash');
    await this.isReady();
  }

  async evalPos(fen, depth, searchmove = null) {
    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      return { bestMove: '', score: { type: 'mate', value: turn === 'w' ? -0 : 0 }, depth, nodes: 0, timedOut: false };
    }
    if (chess.isStalemate() || chess.isDraw()) {
      return { bestMove: '', score: { type: 'cp', value: 0 }, depth, nodes: 0, timedOut: false };
    }
    return new Promise((res) => {
      let bestScore = null;
      let bestDepth = -1;
      let nodes = 0;
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== fn);
        this.send('stop');
        res({ bestMove: '', score: null, depth: bestDepth, nodes, timedOut: true });
      }, 20000);

      const fn = (line) => {
        if (line.startsWith('info ') && line.includes(' score ')) {
          const dm = line.match(/\bdepth (\d+)/);
          const d = dm ? parseInt(dm[1], 10) : 0;
          const nm = line.match(/\bnodes (\d+)/);
          if (nm) nodes = parseInt(nm[1], 10);
          const sm = line.match(/\bscore (cp|mate) (-?\d+)/);
          if (sm && !line.includes('upperbound') && !line.includes('lowerbound') && d >= bestDepth) {
            bestDepth = d;
            let val = parseInt(sm[2], 10);
            if (turn === 'b') val = -val;
            bestScore = { type: sm[1], value: val };
          } else if (sm && bestScore === null) {
            let val = parseInt(sm[2], 10);
            if (turn === 'b') val = -val;
            bestScore = { type: sm[1], value: val };
          }
        } else if (line.startsWith('bestmove ')) {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== fn);
          res({ bestMove: line.split(/\s+/)[1] || '', score: bestScore, depth: bestDepth, nodes, timedOut: false });
        }
      };
      this.waiters.push(fn);
      this.send(`position fen ${fen}`);
      this.send(searchmove ? `go depth ${depth} searchmoves ${searchmove}` : `go depth ${depth}`);
    });
  }

  close() {
    try { this.send('quit'); } catch {}
    try { this.proc.kill(); } catch {}
  }
}

async function analyzeOneGame(engine, game, options = {}) {
  const { depth = TARGET_DEPTH, maxPlies = MAX_CORPUS_PLIES, clearHashBefore = false, posCache = null } = options;
  if (clearHashBefore) await engine.clearHash();

  const chess = new Chess();
  try {
    chess.loadPgn(game.pgn.replace(/\}\s*\{/g, ' '), { strict: false });
  } catch (e) {
    return { id: game.id, error: e.message };
  }
  const verboseMoves = chess.history({ verbose: true });
  const totalPlies = verboseMoves.length;
  const evalPlies = maxPlies ? Math.min(totalPlies, maxPlies) : totalPlies;

  const evalPosition = async (fen, searchmove = null) => {
    const key = searchmove ? `${fen}|${depth}|${searchmove}` : `${fen}|${depth}`;
    if (posCache && posCache.has(key)) return posCache.get(key);
    const out = await engine.evalPos(fen, depth, searchmove);
    if (posCache && out.score && !out.timedOut) posCache.set(key, out);
    return out;
  };

  const replay = new Chess();
  const sideData = {
    w: { std: [], bal: [], lic: [], cpls: [], wps: [], failed: 0, total: 0 },
    b: { std: [], bal: [], lic: [], cpls: [], wps: [], failed: 0, total: 0 },
  };
  let nodesTotal = 0;

  // Evaluate initial position
  let currFen = replay.fen();
  let currEval = await evalPosition(currFen);
  nodesTotal += currEval.nodes || 0;

  for (let i = 0; i < evalPlies; i++) {
    const m = verboseMoves[i];
    const turn = m.color;
    const uci = `${m.from}${m.to}${m.promotion || ''}`;
    const legalCount = replay.moves().length;
    replay.move(m.san);
    const nextFen = replay.fen();
    const nextEval = await evalPosition(nextFen);
    nodesTotal += nextEval.nodes || 0;

    const bucket = sideData[turn];
    bucket.total++;

    let playedEval = nextEval;
    const preCpl =
      isValidScore(currEval.score) && isValidScore(nextEval.score)
        ? calculateCentipawnLoss(currEval.score, nextEval.score, turn)
        : 0;

    if (currEval.bestMove && uci !== currEval.bestMove && preCpl >= 15) {
      const smEval = await evalPosition(currFen, uci);
      nodesTotal += smEval.nodes || 0;
      if (isValidScore(smEval.score)) playedEval = smEval;
    }

    if (!isValidScore(currEval.score) || !isValidScore(playedEval.score)) {
      bucket.failed++;
    } else if (legalCount > 1) {
      const isBest = Boolean(currEval.bestMove && uci.toLowerCase() === currEval.bestMove.toLowerCase());
      const wpB = getPlayerWinProbability(currEval.score, turn);
      const wpA = getPlayerWinProbability(playedEval.score, turn);
      const cpl = isBest ? 0 : calculateCentipawnLoss(currEval.score, playedEval.score, turn);

      bucket.std.push(computeSingleMoveAccuracy('standard', { winProbBefore: wpB, winProbAfter: wpA, centipawnLoss: cpl, evalBefore: currEval.score, evalAfter: playedEval.score, turn, isBest }));
      bucket.bal.push(computeSingleMoveAccuracy('balanced', { winProbBefore: wpB, winProbAfter: wpA, centipawnLoss: cpl, evalBefore: currEval.score, evalAfter: playedEval.score, turn, isBest }));
      bucket.lic.push(computeSingleMoveAccuracy('lichess', { winProbBefore: wpB, winProbAfter: wpA, centipawnLoss: cpl, evalBefore: currEval.score, evalAfter: playedEval.score, turn, isBest }));
      bucket.cpls.push(cpl);
      bucket.wps.push(wpB);
    }

    currFen = nextFen;
    currEval = nextEval;
  }

  const summarizeSide = (sKey, playerElo, oppElo) => {
    const b = sideData[sKey];
    const stdAgg = aggregateMetricsByMode('standard', b.std, b.cpls, b.wps);
    const balAgg = aggregateMetricsByMode('balanced', b.bal, b.cpls, b.wps);
    const licAgg = aggregateMetricsByMode('lichess', b.lic, b.cpls, b.wps);
    const estPerfNoOpp = calculatePerformanceRating(stdAgg.accuracy, stdAgg.acpl, undefined, 'standard');
    const estPerfWithOpp = calculatePerformanceRating(stdAgg.accuracy, stdAgg.acpl, oppElo || undefined, 'standard');
    const estPerfBalancedNoOpp = calculatePerformanceRating(balAgg.accuracy, balAgg.acpl, undefined, 'balanced');
    return {
      elo: Number.isFinite(playerElo) ? playerElo : null,
      oppElo: Number.isFinite(oppElo) ? oppElo : null,
      evaluatedMoves: b.std.length,
      failedEvaluations: b.failed,
      standard: stdAgg.accuracy,
      balanced: balAgg.accuracy,
      lichess: licAgg.accuracy,
      acpl: stdAgg.acpl,
      estPerfNoOpp,
      estPerfWithOpp,
    };
  };

  return {
    id: game.id,
    ratingSystem: game.ratingSystem,
    platform: game.platform,
    timeClass: game.timeClass,
    white: game.white,
    black: game.black,
    result: game.result,
    totalPlies,
    analyzedPlies: evalPlies,
    nodesTotal,
    whiteSummary: summarizeSide('w', game.whiteElo, game.blackElo),
    blackSummary: summarizeSide('b', game.blackElo, game.whiteElo),
  };
}

function tierOf(elo) {
  if (!Number.isFinite(elo)) return 'unrated';
  if (elo < 1000) return 'beginner (<1000)';
  if (elo < 1600) return 'intermediate (1000-1599)';
  if (elo < 2200) return 'advanced (1600-2199)';
  if (elo < 2500) return 'master (2200-2499)';
  return 'grandmaster (2500+)';
}

function mean(arr) {
  return arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null;
}

function median(arr) {
  if (arr.length === 0) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : Math.round(((s[mid - 1] + s[mid]) / 2) * 10) / 10;
}

function pearson(xs, ys) {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const den = Math.sqrt(dx2 * dy2);
  return den > 0 ? Math.round((num / den) * 1000) / 1000 : null;
}

function computePerfErrors(samples, estKey) {
  const valid = samples.filter((s) => Number.isFinite(s.elo) && Number.isFinite(s[estKey]) && s.evaluatedMoves >= 10);
  if (valid.length === 0) return { n: 0, mae: null, medianAe: null, rmse: null, signedBias: null, r: null };
  const absErrs = valid.map((s) => Math.abs(s[estKey] - s.elo));
  const sqErrs = valid.map((s) => Math.pow(s[estKey] - s.elo, 2));
  const signed = valid.map((s) => s[estKey] - s.elo);
  return {
    n: valid.length,
    mae: Math.round((absErrs.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10,
    medianAe: median(absErrs),
    rmse: Math.round(Math.sqrt(sqErrs.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10,
    signedBias: Math.round((signed.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10,
    r: pearson(valid.map((s) => s.elo), valid.map((s) => s[estKey])),
  };
}

async function main() {
  const corpus = JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf8'));
  const regGames = JSON.parse(fs.readFileSync(REGRESSION_PATH, 'utf8'));

  console.log(`Launching ${WORKER_COUNT} Stockfish 19 workers (depth=${TARGET_DEPTH}, hash=${HASH_MB}MB, threads=${THREADS_PER_WORKER})...`);
  const workers = [];
  for (let i = 0; i < WORKER_COUNT; i++) {
    const e = new DeterministicEngine();
    await e.init();
    workers.push(e);
  }
  const engineMeta = {
    engineName: workers[0].engineName,
    nnueFile: workers[0].nnueFile,
    depth: TARGET_DEPTH,
    hashMb: HASH_MB,
    threadsPerWorker: THREADS_PER_WORKER,
    workerCount: WORKER_COUNT,
    maxCorpusPlies: MAX_CORPUS_PLIES,
  };
  console.log('Engine confirmed:', engineMeta);

  const t0 = Date.now();
  const corpusResults = new Array(corpus.length);
  let nextIdx = 0;

  await Promise.all(
    workers.map(async (worker) => {
      const cache = new Map();
      while (true) {
        const idx = nextIdx++;
        if (idx >= corpus.length) break;
        const g = corpus[idx];
        corpusResults[idx] = await analyzeOneGame(worker, g, { depth: TARGET_DEPTH, maxPlies: MAX_CORPUS_PLIES, posCache: cache });
        if ((idx + 1) % 35 === 0 || idx + 1 === corpus.length) {
          console.log(`Corpus progress: ${idx + 1}/${corpus.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
        }
      }
    })
  );

  // Full-ply Mandatory Regression Games + Cold vs Warm Hash Check
  console.log(`Running ${regGames.length} full-ply mandatory regression games...`);
  const regResults = [];
  for (const rg of regGames) {
    const r = await analyzeOneGame(workers[0], rg, { depth: Math.max(TARGET_DEPTH, 12), maxPlies: null, clearHashBefore: true });
    regResults.push(r);
  }

  // Reproducibility: Cold Hash vs Warm Hash + Repeat determinism on game 189028275404
  const g189 = regGames.find((g) => g.id === 'reg_189028275404') || regGames[0];
  const coldRun = await analyzeOneGame(workers[0], g189, { depth: 12, maxPlies: null, clearHashBefore: true });
  const warmRun1 = await analyzeOneGame(workers[0], g189, { depth: 12, maxPlies: null, clearHashBefore: false });
  const warmRun2 = await analyzeOneGame(workers[0], g189, { depth: 12, maxPlies: null, clearHashBefore: false });

  for (const w of workers) w.close();

  const elapsedSec = Math.round((Date.now() - t0) / 1000);

  // Flatten player-game samples for statistical analysis (deterministic 60/40 split by game index)
  const allSamples = [];
  const trainSamples = [];
  const valSamples = [];
  let failedEvalCount = 0;
  let totalNodes = 0;
  let totalAnalyzedPlies = 0;

  corpusResults.forEach((gr, idx) => {
    if (gr.error) return;
    totalNodes += gr.nodesTotal || 0;
    totalAnalyzedPlies += gr.analyzedPlies || 0;
    for (const side of ['whiteSummary', 'blackSummary']) {
      const s = gr[side];
      failedEvalCount += s.failedEvaluations || 0;
      const sample = {
        gameId: gr.id,
        side: side === 'whiteSummary' ? 'w' : 'b',
        ratingSystem: gr.ratingSystem,
        timeClass: gr.timeClass,
        ...s,
        tier: tierOf(s.elo),
      };
      allSamples.push(sample);
      if (idx % 5 < 3) trainSamples.push(sample); // exact 60% train
      else valSamples.push(sample); // exact 40% held-out validation
    }
  });

  // Group stats by Tier, TimeControl, and RatingSystem
  const groupStats = (arr, keyFn) => {
    const map = {};
    for (const s of arr) {
      const k = keyFn(s);
      if (!map[k]) map[k] = [];
      map[k].push(s);
    }
    const out = {};
    for (const [k, items] of Object.entries(map)) {
      const rated = items.filter((x) => Number.isFinite(x.elo));
      out[k] = {
        playerSamples: items.length,
        ratedSamples: rated.length,
        meanElo: mean(rated.map((x) => x.elo)),
        meanStandard: mean(items.map((x) => x.standard).filter(Number.isFinite)),
        meanBalanced: mean(items.map((x) => x.balanced).filter(Number.isFinite)),
        meanLichess: mean(items.map((x) => x.lichess).filter(Number.isFinite)),
        meanAcpl: mean(items.map((x) => x.acpl).filter(Number.isFinite)),
        perfErrorsNoOpp: computePerfErrors(items, 'estPerfNoOpp'),
        perfErrorsWithOpp: computePerfErrors(items, 'estPerfWithOpp'),
      };
    }
    return out;
  };

  const ratedAll = allSamples.filter((s) => Number.isFinite(s.elo) && s.balanced !== null);
  const summaryReport = {
    generatedAt: new Date().toISOString(),
    engine: engineMeta,
    elapsedSec,
    gamesAnalyzed: corpusResults.filter((x) => !x.error).length,
    playerSamplesTotal: allSamples.length,
    totalAnalyzedPlies,
    totalNodes,
    avgNodesPerPly: totalAnalyzedPlies > 0 ? Math.round(totalNodes / totalAnalyzedPlies) : 0,
    failedEvaluations: failedEvalCount,
    correlationsWithRealElo: {
      overall: {
        n: ratedAll.length,
        standardR: pearson(ratedAll.map((s) => s.elo), ratedAll.map((s) => s.standard)),
        balancedR: pearson(ratedAll.map((s) => s.elo), ratedAll.map((s) => s.balanced)),
        lichessR: pearson(ratedAll.map((s) => s.elo), ratedAll.map((s) => s.lichess)),
      },
      byRatingSystem: Object.fromEntries(
        ['lichess', 'chesscom', 'fide_otb'].map((sys) => {
          const sub = ratedAll.filter((s) => s.ratingSystem === sys);
          return [
            sys,
            {
              n: sub.length,
              standardR: pearson(sub.map((s) => s.elo), sub.map((s) => s.standard)),
              balancedR: pearson(sub.map((s) => s.elo), sub.map((s) => s.balanced)),
              lichessR: pearson(sub.map((s) => s.elo), sub.map((s) => s.lichess)),
            },
          ];
        })
      ),
    },
    byRatingTier: groupStats(allSamples, (s) => s.tier),
    byTimeControl: groupStats(allSamples, (s) => s.timeClass),
    byRatingSystem: groupStats(allSamples, (s) => s.ratingSystem),
    performanceCalibrationValidation: {
      trainCount: trainSamples.length,
      validationCount: valSamples.length,
      trainNoOpp: computePerfErrors(trainSamples, 'estPerfNoOpp'),
      valNoOpp: computePerfErrors(valSamples, 'estPerfNoOpp'),
      trainWithOpp: computePerfErrors(trainSamples, 'estPerfWithOpp'),
      valWithOpp: computePerfErrors(valSamples, 'estPerfWithOpp'),
    },
    reproducibilityCheck: {
      gameId: g189.id,
      depth: 12,
      coldHash: { wAcc: coldRun.whiteSummary.balanced, bAcc: coldRun.blackSummary.balanced, nodes: coldRun.nodesTotal },
      warmHashPass1: { wAcc: warmRun1.whiteSummary.balanced, bAcc: warmRun1.blackSummary.balanced, nodes: warmRun1.nodesTotal },
      warmHashPass2: { wAcc: warmRun2.whiteSummary.balanced, bAcc: warmRun2.blackSummary.balanced, nodes: warmRun2.nodesTotal },
      coldVsWarmDeltaW: Math.round(Math.abs(coldRun.whiteSummary.balanced - warmRun1.whiteSummary.balanced) * 10) / 10,
      coldVsWarmDeltaB: Math.round(Math.abs(coldRun.blackSummary.balanced - warmRun1.blackSummary.balanced) * 10) / 10,
      warmRepeatExactMatch: warmRun1.whiteSummary.balanced === warmRun2.whiteSummary.balanced && warmRun1.blackSummary.balanced === warmRun2.blackSummary.balanced,
    },
    samples: corpusResults,
  };

  fs.writeFileSync(OUT_CORPUS_RESULTS, JSON.stringify(summaryReport, null, 2));
  fs.writeFileSync(OUT_REG_RESULTS, JSON.stringify({ engine: engineMeta, games: regResults }, null, 2));

  console.log('\n=== PHASE 9.4 CALIBRATION SUMMARY ===');
  console.log(JSON.stringify({ ...summaryReport, samples: `[${corpusResults.length} games]` }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
