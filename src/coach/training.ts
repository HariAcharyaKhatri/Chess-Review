import type { ChessPlatform, GameAnalysisResult, GameMetadata, MoveAnalysis } from '../types/chess';
import { coachMove, mistake, type Language } from './advice';

export type Player = { name: string; platform: ChessPlatform };
export const normal = (s: string) => s.trim().normalize('NFC').toLowerCase();
const validName = (s: string) => s && !/^(?:\?+|unknown|anonymous|-)$/i.test(s.trim());
const time = (g: GameMetadata) =>
  g.endTime
    ? g.endTime * (g.endTime < 1e11 ? 1000 : 1)
    : Date.parse(g.date?.replace(/^(\d{4})\.(\d\d)\.(\d\d)/, '$1-$2-$3')) ||
      Date.parse(g.importedAt || '') ||
      0;
export function roster(games: GameMetadata[]) {
  const names = new Map<string, Player & { count: number }>();
  for (const g of games) {
    if (normal(g.white) === normal(g.black)) continue;
    for (const name of [g.white, g.black]) {
      if (!validName(normal(name))) continue;
      const key = g.platform + '|' + normal(name);
      const item = names.get(key) || { name: name.trim(), platform: g.platform, count: 0 };
      item.count++;
      names.set(key, item);
    }
  }
  return [...names.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function recentGames(games: GameMetadata[], player: Player) {
  const name = normal(player.name);
  if (!validName(name)) return [];
  const seen = new Set<string>();
  return games
    .filter(
      (g) => g.platform === player.platform && (normal(g.white) === name) !== (normal(g.black) === name),
    )
    .sort((a, b) => time(b) - time(a) || (b.importedAt || '').localeCompare(a.importedAt || ''))
    .filter((g) => {
      const key = g.sourceGameId || g.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 50);
}

export type PersonalInput = {
  player: Player;
  games: GameMetadata[];
  results: GameAnalysisResult[];
  lang: Language;
};
type Evidence = { id: string; opponent: string; ply: number; label: string; better?: string };
export type Puzzle = { id: string; example: Evidence; move: MoveAnalysis; theme: string; tip: string };
const usableRating = (n: number | null | undefined): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 4000;
const concrete =
  /fork|checkmate|mate$|pin$|skewer|double attack|discovered|double check|promotion|[Rr]ook behind|[Dd]oubl.+rook|Alekhine|castling|with tempo|[Kk]night outpost|opposition/i;
export const phases = ['opening', 'middlegame', 'endgame'] as const;
type Area = (typeof phases)[number] | 'tactics';

export function personalTraining(input: PersonalInput) {
  const { player, lang } = input;
  const games = recentGames(input.games, player);
  const results = new Map(input.results.map((r) => [r.gameId, r]));
  const measured: { errors: number; decisions: number }[] = [];
  const patterns = new Map<
    string,
    { theme: string; area: Area; tip: string; games: Set<string>; example: Evidence; count: number }
  >();
  const counts = phases.map((phase) => ({
    phase,
    errors: 0,
    decisions: 0,
    affected: 0,
    example: undefined as Evidence | undefined,
  }));
  const missing: string[] = [],
    performances: number[] = [];
  const puzzles: Puzzle[] = [],
    seen = new Set<string>();
  const speed = games[0]?.timeClass;
  let rating: number | undefined;
  const hi = lang === 'hi';
  for (const game of games) {
    const white = normal(game.white) === normal(player.name);
    const sameSpeed = game.timeClass === speed;
    const elo = white ? game.whiteBeforeRating || game.whiteElo : game.blackBeforeRating || game.blackElo;
    if (sameSpeed && rating === undefined && usableRating(elo)) rating = elo;
    const result = results.get(game.id);
    const moves =
      result?.moves.filter(
        (m) =>
          m.turn === (white ? 'w' : 'b') && m.isEvaluated && !m.isForced && !m.evalBefore?.evalUnavailable,
      ) || [];
    if (!result || !moves.length) {
      if (game.plyCount > 0 && !result) missing.push(game.id);
      continue;
    }
    const details = white ? result.whitePerformanceDetails : result.blackPerformanceDetails;
    const perf = details?.rating ?? (white ? result.whitePerformanceRating : result.blackPerformanceRating);
    if (sameSpeed && usableRating(perf) && details?.sufficientData === true) performances.push(perf);
    const affected = new Set<string>();
    let errors = 0;
    for (const m of moves) {
      const stats = counts.find((p) => p.phase === m.phase);
      if (stats) stats.decisions++;
      if (!mistake(m)) continue;
      errors++;
      const example: Evidence = {
        id: game.id,
        opponent: white ? game.black : game.white,
        ply: m.ply,
        label: m.fenBefore.split(' ')[5] + (white ? '.' : '...') + m.san,
      };
      if (stats) {
        stats.errors++;
        if (!affected.has(stats.phase)) {
          stats.affected++;
          affected.add(stats.phase);
        }
        stats.example ??= example;
      }
      if (!m.bestMove || m.uci === m.bestMove) continue;
      const idea = coachMove(result, m.ply, lang);
      if (!idea?.different) continue;
      example.better = idea.best;
      const reply = idea.title.split(' · ')[0],
        alt = idea.alternativeTitle?.split(' · ')[0];
      const exposed = /^(Undefended |बिना बचाव|Mate in one|एक चाल में मात)/.test(reply);
      const missed = !!alt && concrete.test(alt);
      const theme = exposed
        ? reply
        : missed
          ? (hi ? 'मौका छूटा · ' : 'Missed · ') + alt
          : concrete.test(reply)
            ? (hi ? 'विरोधी का जवाब · ' : 'Allowed · ') + reply
            : '';
      const tip = missed && !exposed ? idea.why : idea.text;
      if (theme) {
        const area = /castling|with tempo/.test(theme)
          ? 'opening'
          : /opposition|passer/.test(theme)
            ? 'endgame'
            : /rook|outpost|Alekhine/i.test(theme) && !exposed
              ? 'middlegame'
              : 'tactics';
        const entry = patterns.get(theme) || {
          theme,
          area,
          tip,
          games: new Set<string>(),
          count: 0,
          example,
        };
        entry.games.add(game.id);
        entry.count++;
        patterns.set(theme, entry);
      }
      if (!(m.centipawnLoss >= 100 || m.classification === 'missed_win')) continue;
      const key = m.fenBefore.split(' ').slice(0, 4).join(' ');
      if (seen.has(key)) continue;
      seen.add(key);
      const contrast =
        (hi ? 'गेम में ' : 'In the game, ') +
        example.label +
        ' · ' +
        idea.text +
        (idea.why ? ' ' + idea.best + ' · ' + idea.why : '');
      puzzles.push({
        id: 'puz_' + game.id + '_' + m.ply,
        example,
        move: m,
        theme: theme || m.phase || 'Practice',
        tip: contrast,
      });
    }
    measured.push({ errors, decisions: moves.length });
  }
  const recurring = [...patterns.values()]
    .filter((p) => p.games.size >= 2)
    .sort((a, b) => b.games.size - a.games.size || b.count - a.count)
    .map(({ games, ...p }) => ({ ...p, affected: games.size }));
  const rate = (values: typeof measured) =>
    Math.round(
      (1000 * values.reduce((s, v) => s + v.errors, 0)) / values.reduce((s, v) => s + v.decisions, 0),
    ) / 10;
  const trend =
    measured.length >= 10 ? { older: rate(measured.slice(-5)), latest: rate(measured.slice(0, 5)) } : null;
  const priority =
    recurring[0]?.area ||
    counts.filter((p) => p.affected >= 2).sort((a, b) => b.errors / b.decisions - a.errors / a.decisions)[0]
      ?.phase;
  const n = performances.sort((a, b) => a - b).length;
  const estimate =
    !rating && n >= 10
      ? Math.round((performances[Math.floor((n - 1) / 2)] + performances[Math.floor(n / 2)]) / 2)
      : undefined;
  return {
    total: games.length,
    analysed: measured.length,
    missing,
    recurring,
    counts,
    puzzles,
    trend,
    rating,
    speed,
    estimate,
    sample: n,
    errors: measured.reduce((s, m) => s + m.errors, 0),
    decisions: measured.reduce((s, m) => s + m.decisions, 0),
    priority,
    lesson: studyPlan(priority || 'tactics', rating ?? estimate, lang),
  };
}
export type Training = ReturnType<typeof personalTraining>;

export function studyPlan(area: Area, level: number | undefined, lang: Language) {
  const advanced = !!level && level >= 1700;
  const hi = lang === 'hi';
  const lessons = {
    opening: [
      hi
        ? 'पहली बार थ्योरी से बाहर निकलने पर रुको। अपने सबसे कम सक्रिय मोहरे की दो चालें जाँचो।'
        : 'Pause at the first move outside theory. Compare two ways to develop your least active piece.',
      'Discovering Chess Openings · John Emms',
    ],
    middlegame: [
      hi
        ? 'सबसे कम सक्रिय मोहरा और विरोधी का कमज़ोर खाना पहचानो। उस खाने तक पहुँचने का रास्ता खेलो।'
        : 'Find your least active piece and a weak enemy square. Play out a route to reach it.',
      advanced ? 'Mastering Chess Strategy · Johan Hellsten' : 'Logical Chess: Move by Move · Irving Chernev',
    ],
    endgame: [
      hi
        ? 'राजा की दूरी गिनो। फिर पास्ड प्यादा रोकने और अपना बढ़ाने की दोनों लाइन खेलो।'
        : 'Count king moves. Compare stopping the opposing passer with pushing your own.',
      advanced
        ? '100 Endgames You Must Know · Jesús de la Villa'
        : 'Silman’s Complete Endgame Course · Jeremy Silman',
    ],
    tactics: [
      hi
        ? 'पहले विरोधी की धमकी खोजो। फिर अपनी सभी शह, मार और दोहरे हमले लिखकर सबसे अच्छा जवाब जाँचो।'
        : 'Name the opponent’s threat. List your checks, captures and forks, then test the strongest reply.',
      advanced
        ? 'The Woodpecker Method · Axel Smith & Hans Tikkanen'
        : 'Winning Chess Tactics · Yasser Seirawan',
    ],
  };
  const [action, book] = lessons[area];
  const depth = advanced
    ? hi
      ? 'तीन संभावित चालें चुनो और हर लाइन दोनों तरफ़ से पाँच आधी चालों तक जाँचो।'
      : 'Compare three candidates and calculate five half-moves down each line.'
    : level && level >= 1200
      ? hi
        ? 'दो चालें चुनकर दोनों का सबसे अच्छा जवाब और अपनी अगली चाल सोचो।'
        : 'Compare two candidates, the best reply and your follow-up.'
      : hi
        ? 'हर चाल से पहले देखो कि कौन सा मोहरा बिना बचाव के है।'
        : 'Before each move, spot any piece that lacks a defender.';
  return { action, book, depth };
}
