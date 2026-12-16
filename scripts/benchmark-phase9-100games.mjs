import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import {
  isValidScore,
  getPlayerWinProbability,
  calculateCentipawnLoss,
  computeSingleMoveAccuracy,
  aggregateMetricsByMode,
} from '../src/chess/accuracyCore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const NATIVE_SF =
  process.env.STOCKFISH_PATH ||
  'C:\\Users\\harik\\.gemini\\antigravity\\brain\\ec10230a-cb53-4170-966d-c88c001a07f0\\scratch\\stockfish\\stockfish\\stockfish-windows-x86-64-universal.exe';

const CORPUS_PATH = path.join(ROOT, 'benchmarks', 'phase9-calibration-corpus.json');
const OUTPUT_PATH = path.join(ROOT, 'benchmarks', 'phase9-calibration-100games.json');
const TARGET_DEPTH = parseInt(process.env.BENCH_DEPTH || '10', 10);
const THREADS = parseInt(process.env.BENCH_THREADS || '4', 10);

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

function tierOf(elo) {
  if (!elo || !Number.isFinite(elo)) return 'unrated';
  if (elo < 1200) return 'beginner (<1200)';
  if (elo < 1800) return 'intermediate (1200-1799)';
  if (elo < 2200) return 'advanced (1800-2199)';
  return 'master_gm (2200+)';
}

class NativeEngine {
  constructor() {
    this.proc = spawn(NATIVE_SF, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.buffer = '';
    this.waiters = [];
    this.engineName = 'Stockfish 19';
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString();
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (line) {
          if (line.startsWith('id name ')) this.engineName = line.slice(8).trim();
          for (const w of [...this.waiters]) w(line);
        }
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
    this.send(`setoption name Threads value ${THREADS}`);
    this.send('setoption name Hash value 64');
    await new Promise((res) => {
      const fn = (l) => { if (l === 'readyok') { this.waiters = this.waiters.filter((w) => w !== fn); res(); } };
      this.waiters.push(fn);
      this.send('isready');
    });
  }
  async evalPos(fen, depth, searchmove = null) {
    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const chess = new Chess(fen);
    if (chess.isCheckmate()) return { bestMove: '', score: { type: 'mate', value: turn === 'w' ? -0 : 0 } };
    if (chess.isStalemate() || chess.isDraw()) return { bestMove: '', score: { type: 'cp', value: 0 } };
    return new Promise((res) => {
      let bestScore = null;
      let bestDepth = -1;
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

async function ensureCorpus() {
  if (fs.existsSync(CORPUS_PATH)) {
    const existing = JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf8'));
    if (Array.isArray(existing) && existing.length >= 100) return existing;
  }

  console.log('Fetching 100+ diverse public rated & broadcast games...');
  const collected = [];
  const seen = new Set();

  const addParsedGame = (id, white, black, wElo, bElo, timeClass, movesSan, result) => {
    if (seen.has(id) || movesSan.length < 16 || movesSan.length > 130) return;
    seen.add(id);
    collected.push({ id, white, black, whiteElo: wElo, blackElo: bElo, timeClass, movesSan, result });
  };

  // 1. Fetch arenas (beginner <=1300 bullet, intermediate <=1500 rapid, advanced <=2000 blitz, general)
  try {
    const tListRes = await fetch('https://lichess.org/api/tournament');
    const tList = await tListRes.json();
    const targets = (tList.finished || []).filter((t) =>
      ['bullet', 'blitz', 'rapid', 'classical'].includes(t.perf?.key)
    ).slice(0, 6);

    for (const t of targets) {
      if (collected.length >= 75) break;
      try {
        const res = await fetch(`https://lichess.org/api/tournament/${t.id}/games?moves=true&pgnInJson=false`, {
          headers: { Accept: 'application/x-ndjson' },
        });
        if (!res.ok) continue;
        const txt = await res.text();
        let taken = 0;
        for (const line of txt.split('\n')) {
          if (!line.trim() || taken >= 22) break;
          try {
            const g = JSON.parse(line);
            if (g.variant !== 'standard' || !g.moves) continue;
            const sans = g.moves.trim().split(/\s+/);
            const wElo = Number.isFinite(g.players?.white?.rating) ? g.players.white.rating : null;
            const bElo = Number.isFinite(g.players?.black?.rating) ? g.players.black.rating : null;
            const wName = g.players?.white?.user?.name;
            const bName = g.players?.black?.user?.name;
            if (!wName || !bName) continue;
            const resStr = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2';
            addParsedGame(
              `li_${g.id}`,
              wName,
              bName,
              wElo,
              bElo,
              g.speed || t.perf.key,
              sans,
              resStr
            );
            taken++;
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }
  } catch (e) {
    console.warn('Tournament fetch warning:', e.message);
  }

  // 2. Fetch finished classical/rapid GM Broadcast rounds (25+ games)
  try {
    const bcRes = await fetch('https://lichess.org/api/broadcast/top');
    const bc = await bcRes.json();
    const candidates = [...(bc.active || []), ...(bc.past || [])];
    for (const ev of candidates) {
      if (collected.length >= 105) break;
      const rId = ev.roundToLink?.id || ev.round?.id;
      if (!rId) continue;
      try {
        const pgnRes = await fetch(`https://lichess.org/api/broadcast/round/${rId}.pgn`);
        if (!pgnRes.ok) continue;
        const pgnText = await pgnRes.text();
        const blocks = pgnText.split(/\n(?=\[Event )/);
        for (let i = 0; i < blocks.length && collected.length < 105; i++) {
          try {
            const c = new Chess();
            c.loadPgn(blocks[i], { strict: false });
            const h = c.header();
            const hist = c.history();
            const wEloParsed = parseInt(h['WhiteElo'] || '', 10);
            const bEloParsed = parseInt(h['BlackElo'] || '', 10);
            const wElo = Number.isFinite(wEloParsed) ? wEloParsed : null;
            const bElo = Number.isFinite(bEloParsed) ? bEloParsed : null;
            if (!h['White'] || !h['Black']) continue;
            addParsedGame(
              `bc_${rId}_${i}`,
              h['White'],
              h['Black'],
              wElo,
              bElo,
              ev.tour?.info?.fideTC === 'rapid' ? 'rapid' : 'classical',
              hist,
              h['Result'] || '*'
            );
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }
  } catch (e) {
    console.warn('Broadcast fetch warning:', e.message);
  }

  // Fallback top-up from active Lichess blitz/rapid arenas if needed
  if (collected.length < 100) {
    try {
      const res = await fetch(`https://lichess.org/api/games/user/penguingim1?max=${110 - collected.length}&perfType=bullet,blitz,rapid`, {
        headers: { Accept: 'application/x-ndjson' },
      });
      if (res.ok) {
        const txt = await res.text();
        for (const line of txt.split('\n')) {
          if (!line.trim() || collected.length >= 102) break;
          try {
            const g = JSON.parse(line);
            if (g.variant !== 'standard' || !g.moves) continue;
            if (!g.players?.white?.user?.name || !g.players?.black?.user?.name) continue;
            addParsedGame(
              `li_${g.id}`,
              g.players.white.user.name,
              g.players.black.user.name,
              Number.isFinite(g.players?.white?.rating) ? g.players.white.rating : null,
              Number.isFinite(g.players?.black?.rating) ? g.players.black.rating : null,
              g.speed || 'blitz',
              g.moves.trim().split(/\s+/),
              g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2'
            );
          } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }
  }

  fs.mkdirSync(path.dirname(CORPUS_PATH), { recursive: true });
  fs.writeFileSync(CORPUS_PATH, JSON.stringify(collected, null, 2));
  return collected;
}

async function run() {
  const corpus = await ensureCorpus();
  const targetGames = corpus.slice(0, Math.min(corpus.length, 100));
  console.log(`Benchmarking ${targetGames.length} distinct games with native Stockfish depth=${TARGET_DEPTH} threads=${THREADS}...`);

  const engine = new NativeEngine();
  await engine.init();
  const posCache = new Map();
  const tStart = Date.now();

  const gameReports = [];
  const tierStats = {};
  const tcStats = {};

  const elosForCorr = [];
  const stdForCorr = [];
  const balForCorr = [];
  const licForCorr = [];

  for (let gIdx = 0; gIdx < targetGames.length; gIdx++) {
    const g = targetGames[gIdx];
    const chess = new Chess();
    const wStd = [], bStd = [];
    const wBal = [], bBal = [];
    const wLic = [], bLic = [];
    const wWp = [], bWp = [];
    const wCpls = [], bCpls = [];

    for (let i = 0; i < g.movesSan.length; i++) {
      const fenBefore = chess.fen();
      const legalCount = chess.moves().length;
      const mv = chess.move(g.movesSan[i]);
      if (!mv) break;
      const fenAfter = chess.fen();
      const uci = `${mv.from}${mv.to}${mv.promotion || ''}`;
      const turn = mv.color;

      if (!posCache.has(fenBefore)) posCache.set(fenBefore, await engine.evalPos(fenBefore, TARGET_DEPTH));
      if (!posCache.has(fenAfter)) posCache.set(fenAfter, await engine.evalPos(fenAfter, TARGET_DEPTH));
      const eb = posCache.get(fenBefore);
      const ea = posCache.get(fenAfter);

      const isForced = legalCount <= 1;
      if (isForced) continue;

      if (!isValidScore(eb.score)) continue;
      const isBest = eb.bestMove.toLowerCase() === uci.toLowerCase();
      let playedScore = isBest ? eb.score : ea.score;
      if (!isBest && isValidScore(ea.score)) {
        const preWp = Math.max(0, getPlayerWinProbability(eb.score, turn) - getPlayerWinProbability(ea.score, turn));
        const preCpl = calculateCentipawnLoss(eb.score, ea.score, turn);
        if (preCpl >= 15 || preWp >= 2) {
          const r = await engine.evalPos(fenBefore, TARGET_DEPTH, uci);
          if (isValidScore(r.score)) playedScore = r.score;
        }
      }
      if (!isValidScore(playedScore)) continue;

      const cpl = isBest ? 0 : calculateCentipawnLoss(eb.score, playedScore, turn);
      const wpB = getPlayerWinProbability(eb.score, turn);
      const wpA = isBest ? Math.max(wpB, getPlayerWinProbability(playedScore, turn)) : getPlayerWinProbability(playedScore, turn);

      const sAcc = computeSingleMoveAccuracy('standard', { winProbBefore: wpB, winProbAfter: wpA, centipawnLoss: cpl, evalBefore: eb.score, evalAfter: playedScore, turn, isBest });
      const bAcc = computeSingleMoveAccuracy('balanced', { winProbBefore: wpB, winProbAfter: wpA, centipawnLoss: cpl, evalBefore: eb.score, evalAfter: playedScore, turn, isBest });
      const lAcc = computeSingleMoveAccuracy('lichess', { winProbBefore: wpB, winProbAfter: wpA, centipawnLoss: cpl, evalBefore: eb.score, evalAfter: playedScore, turn, isBest });

      if (turn === 'w') {
        wStd.push(sAcc); wBal.push(bAcc); wLic.push(lAcc); wWp.push(wpB); wCpls.push(cpl);
      } else {
        bStd.push(sAcc); bBal.push(bAcc); bLic.push(lAcc); bWp.push(wpB); bCpls.push(cpl);
      }
    }

    const wStdAgg = aggregateMetricsByMode('standard', wStd, wCpls, wWp);
    const bStdAgg = aggregateMetricsByMode('standard', bStd, bCpls, bWp);
    const wBalAgg = aggregateMetricsByMode('balanced', wBal, wCpls, wWp);
    const bBalAgg = aggregateMetricsByMode('balanced', bBal, bCpls, bWp);
    const wLicAgg = aggregateMetricsByMode('lichess', wLic, wCpls, wWp);
    const bLicAgg = aggregateMetricsByMode('lichess', bLic, bCpls, bWp);
    const wStdG = wStdAgg.accuracy, bStdG = bStdAgg.accuracy;
    const wBalG = wBalAgg.accuracy, bBalG = bBalAgg.accuracy;
    const wLicG = wLicAgg.accuracy, bLicG = bLicAgg.accuracy;
    const wAcpl = wStdAgg.acpl, bAcpl = bStdAgg.acpl;

    gameReports.push({
      id: g.id,
      timeClass: g.timeClass,
      plies: g.movesSan.length,
      white: { elo: g.whiteElo, std: wStdG, bal: wBalG, lic: wLicG, acpl: wAcpl },
      black: { elo: g.blackElo, std: bStdG, bal: bBalG, lic: bLicG, acpl: bAcpl },
    });

    for (const sideObj of [
      { elo: g.whiteElo, std: wStdG, bal: wBalG, lic: wLicG, acpl: wAcpl },
      { elo: g.blackElo, std: bStdG, bal: bBalG, lic: bLicG, acpl: bAcpl },
    ]) {
      if (sideObj.std !== null && sideObj.elo) {
        elosForCorr.push(sideObj.elo);
        stdForCorr.push(sideObj.std);
        balForCorr.push(sideObj.bal);
        licForCorr.push(sideObj.lic);
      }
      const tier = tierOf(sideObj.elo);
      if (!tierStats[tier]) tierStats[tier] = { count: 0, std: [], bal: [], lic: [], acpl: [] };
      if (sideObj.std !== null) {
        tierStats[tier].count++;
        tierStats[tier].std.push(sideObj.std);
        tierStats[tier].bal.push(sideObj.bal);
        tierStats[tier].lic.push(sideObj.lic);
        tierStats[tier].acpl.push(sideObj.acpl);
      }
      if (!tcStats[g.timeClass]) tcStats[g.timeClass] = { count: 0, std: [], bal: [], lic: [], acpl: [] };
      if (sideObj.std !== null) {
        tcStats[g.timeClass].count++;
        tcStats[g.timeClass].std.push(sideObj.std);
        tcStats[g.timeClass].bal.push(sideObj.bal);
        tcStats[g.timeClass].lic.push(sideObj.lic);
        tcStats[g.timeClass].acpl.push(sideObj.acpl);
      }
    }

    if ((gIdx + 1) % 20 === 0 || gIdx + 1 === targetGames.length) {
      console.log(`Processed ${gIdx + 1}/${targetGames.length} games (${Math.round((Date.now() - tStart) / 1000)}s)...`);
    }
  }

  // Repeated-analysis determinism check on Game 0
  const repeatCheck = [];
  for (let pass = 0; pass < 2; pass++) {
    const c = new Chess();
    const res = [];
    for (let i = 0; i < Math.min(8, targetGames[0].movesSan.length); i++) {
      c.move(targetGames[0].movesSan[i]);
      const ev = await engine.evalPos(c.fen(), TARGET_DEPTH);
      res.push({ ply: i + 1, bestMove: ev.bestMove, score: ev.score });
    }
    repeatCheck.push(res);
  }
  const deterministicAgreementPct = Math.round(
    (repeatCheck[0].filter((x, idx) => x.bestMove === repeatCheck[1][idx].bestMove).length / repeatCheck[0].length) * 100
  );

  engine.close();

  const avg = (a) => (a.length > 0 ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
  const summarizeGroup = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = {
        playerSamples: v.count,
        meanStandard: avg(v.std),
        meanBalanced: avg(v.bal),
        meanLichess: avg(v.lic),
        meanAcpl: avg(v.acpl),
      };
    }
    return out;
  };

  const summary = {
    generatedAt: new Date().toISOString(),
    engineVersion: engine.engineName,
    depth: TARGET_DEPTH,
    threads: THREADS,
    gamesAnalyzed: targetGames.length,
    playerGameSamples: elosForCorr.length,
    elapsedSec: Math.round((Date.now() - tStart) / 1000),
    correlationsWithElo: {
      standardPearsonR: pearson(elosForCorr, stdForCorr),
      balancedPearsonR: pearson(elosForCorr, balForCorr),
      lichessPearsonR: pearson(elosForCorr, licForCorr),
    },
    byRatingTier: summarizeGroup(tierStats),
    byTimeControl: summarizeGroup(tcStats),
    repeatedAnalysisCheck: {
      gameId: targetGames[0].id,
      checkedPlies: repeatCheck[0].length,
      bestMoveAgreementPct: deterministicAgreementPct,
    },
    games: gameReports,
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(summary, null, 2));
  console.log('Saved 100-game benchmark to', OUTPUT_PATH);
  console.log('Summary:', JSON.stringify({ ...summary, games: `[${gameReports.length} games]` }, null, 2));
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
