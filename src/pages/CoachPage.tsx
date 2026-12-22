import { useState, useMemo, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, ChevronRight, GraduationCap } from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard/ChessBoard';
import { useCoachLanguage } from '../coach/CoachCard';
import { chip, primary, Practice } from '../coach/Practice';
import { principles } from '../coach/principles';
import {
  normal,
  personalTraining,
  recentGames,
  roster,
  type PersonalInput,
  type Player,
  type Training,
} from '../coach/training';
import type { Language } from '../coach/advice';
import { PuzzleGenerationService } from '../services/puzzleGenerationService';
import { storageService } from '../storage/indexedDb';
import { buildAnalysisRoute, buildReviewRoute } from '../utils/routes';
import type { GameMetadata, GameAnalysisResult } from '../types/chess';

const card = 'bg-surface rounded-2xl border border-edge p-4 sm:p-5 min-w-0 space-y-3';
const input = 'bg-surface-subtle border border-edge rounded-lg px-3 py-2.5 w-full text-sm text-ink';
const muted = 'text-sm text-ink-secondary leading-relaxed';
const tabs = ['Progress', 'Puzzles', 'Plan'] as const;
const platformName = { chesscom: 'Chess.com', lichess: 'Lichess', pgn_upload: 'PGN', manual: 'Manual' };
const topicHi: Record<string, string> = {
  Tactics: 'रणनीतिक चालें',
  'Heavy pieces': 'हाथी और वज़ीर',
  Opening: 'ओपनिंग',
  Pawns: 'प्यादे',
  Endgame: 'एंडगेम',
  'Piece play': 'मोहरों का खेल',
};
const topics = [...new Set(principles.map((p) => p.topic))];
const areas = { opening: 'ओपनिंग', middlegame: 'मिडिलगेम', endgame: 'एंडगेम', tactics: 'टैक्टिक्स' };

function RookDiagram({ hi }: { hi: boolean }) {
  const [front, change] = useState(false);
  return (
    <div className="space-y-2 mt-3">
      <div className="flex gap-2">
        <button className={!front ? primary : chip} aria-pressed={!front} onClick={() => change(false)}>
          {hi ? 'वज़ीर पीछे' : 'Queen behind'}
        </button>
        <button className={front ? primary : chip} aria-pressed={front} onClick={() => change(true)}>
          {hi ? 'वज़ीर आगे' : 'Queen in front'}
        </button>
      </div>
      <div className="max-w-[265px] mx-auto aspect-square">
        <ChessBoard
          fen={
            front
              ? '3r2k1/5ppp/8/3Q4/3R4/3R4/5PPP/6K1 b - - 0 1'
              : '3r2k1/5ppp/8/8/3R4/3R4/5PPP/3Q2K1 b - - 0 1'
          }
        />
      </div>
      <p className={muted}>
        {front
          ? hi
            ? 'यहाँ काला हाथी Rxd5 से वज़ीर ले सकता है। वापस मारने पर भी वज़ीर के बदले सिर्फ हाथी मिलेगा।'
            : 'Here Black has Rxd5. Even after the recapture White has exchanged a queen for a rook.'
          : hi
            ? 'यहाँ Rxd4 के बाद Rxd4 से हाथियों की बराबर अदला-बदली होगी। वज़ीर पीछे से फ़ाइल संभालेगा।'
            : 'Here Rxd4 Rxd4 trades rooks evenly. The queen stays behind to support the remaining rook.'}
      </p>
    </div>
  );
}

function Handbook({ lang }: { lang: Language }) {
  const hi = lang === 'hi';
  const [query, search] = useState('');
  const [topic, change] = useState('Heavy pieces');
  const [limit, more] = useState(6);
  const list = principles.filter((p) =>
    query.trim()
      ? normal(
          [p.topic, p.title, p.en, p.hi, p.title === 'Alekhine’s Gun' ? 'rocket रॉकेट gun' : ''].join(' '),
        ).includes(normal(query))
      : p.topic === topic,
  );
  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 font-bold">
        <BookOpen size={17} className="text-accent" />
        {principles.length} {hi ? 'शतरंज के विचार' : 'chess ideas'}
      </h2>
      <input
        className={input}
        type="search"
        aria-label="Search chess ideas"
        placeholder={hi ? 'पिन, हाथी, Alekhine…' : 'Search all ideas, e.g. fork, tempo, Alekhine…'}
        value={query}
        onChange={(e) => {
          search(e.target.value);
          more(6);
        }}
      />
      <div className="flex flex-wrap gap-1.5">
        {topics.map((t) => (
          <button
            key={t}
            aria-pressed={topic === t && !query}
            className={topic === t && !query ? primary : chip}
            onClick={() => {
              change(t);
              search('');
              more(6);
            }}
          >
            {hi ? topicHi[t] || t : t}
          </button>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 items-start gap-2">
        {list.slice(0, limit).map((item) => (
          <article className="bg-surface-subtle border border-edge rounded-xl p-3" key={item.title}>
            <h3 className="font-bold text-sm mb-1">{item.title}</h3>
            <p className={muted}>{item[lang]}</p>
            {item.title === 'Alekhine’s Gun' && <RookDiagram hi={hi} />}
          </article>
        ))}
      </div>
      {!list.length && <p className={muted}>{hi ? 'इससे मिलता विचार नहीं मिला।' : 'No matching ideas.'}</p>}
      {list.length > limit && (
        <button className={chip} onClick={() => more(limit + 6)}>
          {hi ? 'और दिखाओ' : 'More ideas'} · {list.length - limit}
        </button>
      )}
    </section>
  );
}

function PlayerList({
  players,
  choose,
  hi,
}: {
  players: Player[];
  choose: (p: Player) => void;
  hi: boolean;
}) {
  const [query, search] = useState('');
  const [limit, more] = useState(5);
  const list = players.filter((p) => normal(p.name).includes(normal(query)));
  if (!players.length)
    return (
      <section className={card}>
        <h2 className="font-bold">{hi ? 'अपने गेम से सीखो' : 'Learn from your own games'}</h2>
        <p className={muted}>
          {hi
            ? 'गेम इम्पोर्ट करके उनका विश्लेषण चलाओ। फिर अपना नाम चुनो।'
            : 'Import games, run analysis and select your name to get personal puzzles and lessons.'}
        </p>
        <Link className={primary} to="/import">
          {hi ? 'गेम जोड़ो' : 'Import games'} <ArrowRight size={14} />
        </Link>
      </section>
    );
  return (
    <section className={card}>
      <h2 className="font-bold">{hi ? 'अपना नाम चुनो' : 'Choose your username'}</h2>
      {players.length > 5 && (
        <input
          aria-label="Search players"
          type="search"
          className={input}
          value={query}
          onChange={(e) => {
            search(e.target.value);
            more(5);
          }}
          placeholder={hi ? 'खिलाड़ी खोजो' : 'Find a player'}
        />
      )}
      <div className="divide-y divide-edge">
        {list.slice(0, limit).map((p) => (
          <button
            key={p.platform + p.name}
            className="w-full flex justify-between items-center gap-2 hover:bg-surface-hover py-3 text-left"
            onClick={() => choose(p)}
          >
            <span className="font-semibold truncate">{p.name}</span>
            <span className="ml-auto text-xs text-ink-muted">{platformName[p.platform]}</span>
            <ChevronRight className="shrink-0" size={15} />
          </button>
        ))}
      </div>
      {list.length > limit && (
        <button className={chip} onClick={() => more(limit + 10)}>
          {hi ? 'और खिलाड़ी' : 'More players'}
        </button>
      )}
      {!list.length && <p className={muted}>{hi ? 'खिलाड़ी नहीं मिला।' : 'No matching players.'}</p>}
    </section>
  );
}

function Example({ example: e }: { example: Training['puzzles'][number]['example'] }) {
  return (
    <Link
      className="flex items-center gap-1 font-semibold text-xs text-ink underline underline-offset-4 max-w-full"
      to={buildReviewRoute(e.id, { ply: e.ply, source: 'skill' })}
    >
      <span className="truncate">
        {e.label} {e.better && '→ ' + e.better} · vs {e.opponent}
      </span>{' '}
      <ArrowRight className="shrink-0" size={13} />
    </Link>
  );
}

function Puzzles({ data, lang }: { data: Training; lang: Language }) {
  const hi = lang === 'hi';
  const [index, select] = useState(0);
  const [solved, mark] = useState(false);
  // Freeze order for this session. Saving a solve must not replace the board.
  const [queue] = useState(() => {
    const history = PuzzleGenerationService.loadProgress(),
      now = Date.now();
    const rank = (id: string) => {
      const prev = history[id];
      if (!prev) return 1;
      if (prev.nextReviewAt && Date.parse(prev.nextReviewAt) <= now) return 0;
      return prev.solvedCount ? 2 : 1;
    };
    return [...data.puzzles].sort(
      (a, b) => rank(a.id) - rank(b.id) || b.move.centipawnLoss - a.move.centipawnLoss,
    );
  });
  const item = queue[index];
  if (!queue.length)
    return (
      <p className={card}>
        {hi
          ? 'अभी कोई उपयुक्त पज़ल नहीं है।'
          : 'No verified puzzles yet. Look for a missed win or a loss of at least 100 cp in an analysed game.'}
      </p>
    );
  if (!item)
    return (
      <div className={card}>
        <p>{hi ? 'सत्र पूरा हुआ।' : 'Practice session complete.'}</p>
        <button className={chip} onClick={() => select(0)}>
          {hi ? 'फिर खेलो' : 'Start over'}
        </button>
      </div>
    );
  return (
    <div className={card + ' max-w-lg mx-auto'}>
      <div className="flex gap-2 items-center justify-between text-xs text-ink-muted">
        <span className="truncate">vs {item.example.opponent}</span>
        <b>
          {index + 1} / {queue.length}
        </b>
      </div>
      <Practice
        key={item.id}
        id={item.id}
        move={item.move}
        mode="try"
        lang={lang}
        onSolved={() => mark(true)}
        onReset={() => mark(false)}
      />
      {solved && (
        <div className="border-l-2 border-emerald-600 pl-3 space-y-1">
          <b className="text-sm">{item.theme}</b>
          <p className={muted}>{item.tip}</p>
          <Example example={item.example} />
        </div>
      )}
      <div className="flex justify-between items-center gap-2">
        <button
          className={chip}
          disabled={!index}
          onClick={() => {
            mark(false);
            select(index - 1);
          }}
        >
          {hi ? 'पिछला' : 'Previous'}
        </button>
        <button
          className={primary}
          onClick={() => {
            mark(false);
            select(index + 1);
          }}
        >
          {index === queue.length - 1 ? (hi ? 'पूरा' : 'Done') : hi ? 'अगला पज़ल' : 'Next puzzle'}{' '}
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}

function Report({ data: d, lang }: { data: Training; lang: Language }) {
  const [tab, choose] = useState<(typeof tabs)[number]>('Progress');
  const hi = lang === 'hi';
  const focus = d.priority ? (hi ? areas[d.priority] : d.priority) : hi ? 'बुनियादी अभ्यास' : 'Fundamentals';
  return (
    <div className="space-y-3" data-testid="coach-profile">
      <nav className="grid grid-cols-3 gap-1 bg-surface p-1 border border-edge rounded-xl">
        {tabs.map((t, i) => (
          <button
            className={tab === t ? primary : chip}
            aria-pressed={t === tab}
            key={t}
            onClick={() => choose(t)}
          >
            {hi ? ['प्रगति', 'पज़ल', 'योजना'][i] : t}
            {i === 1 ? ' · ' + d.puzzles.length : ''}
          </button>
        ))}
      </nav>
      {tab === 'Puzzles' ? (
        <Puzzles data={d} lang={lang} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2 items-center text-xs text-ink-secondary">
            <span>
              {d.analysed}/{d.total} {hi ? 'हाल के गेम इस्तेमाल हुए' : 'recent games used'}
            </span>
            <span>
              · {d.speed} ·{' '}
              {d.rating
                ? (hi ? 'दर्ज रेटिंग ' : 'Recorded rating ') + d.rating
                : d.estimate
                  ? (d.sample < 20
                      ? hi
                        ? 'शुरुआती अनुमान '
                        : 'Preliminary estimate '
                      : hi
                        ? 'प्रदर्शन का अनुमान '
                        : 'Performance estimate ') +
                    d.estimate +
                    ' (' +
                    d.sample +
                    ')'
                  : (hi ? 'अनुमान के लिए पर्याप्त डेटा नहीं' : 'No rating estimate') +
                    ' (' +
                    d.sample +
                    '/10)'}
            </span>
            {!!d.missing.length && (
              <Link
                className="text-accent hover:underline font-semibold"
                to={buildAnalysisRoute({ gameIds: d.missing, source: 'selected' })}
              >
                {hi ? 'बचे हुए गेम का विश्लेषण' : 'Analyse remaining games'} ({d.missing.length})
              </Link>
            )}
          </div>
          {tab === 'Progress' ? (
            <div className="grid md:grid-cols-2 gap-3">
              <section className={card}>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {hi ? 'पहली प्राथमिकता' : 'Focus first'}
                </h2>
                <h3 className="text-xl font-bold capitalize">{focus}</h3>
                <p className={muted}>{d.lesson.action}</p>
                {d.recurring.slice(0, 3).map((p) => (
                  <article key={p.theme} className="space-y-2 border-t border-edge pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-sm">{p.theme}</b>
                      <span className="text-xs text-ink-muted shrink-0">
                        {p.affected}/{d.analysed} {hi ? 'गेम' : 'games'}
                      </span>
                    </div>
                    <p className={muted}>{p.tip}</p>
                    <Example example={p.example} />
                  </article>
                ))}
                {!d.recurring.length && (
                  <p className="text-xs text-ink-muted">
                    {hi
                      ? 'दो अलग गेम में एक जैसी खास चूक अभी नहीं मिली।'
                      : 'No specific pattern repeated across two games yet.'}
                  </p>
                )}
                <button className={primary} onClick={() => choose(d.puzzles.length ? 'Puzzles' : 'Plan')}>
                  {d.puzzles.length ? (hi ? 'अभ्यास करो' : 'Practise now') : hi ? 'योजना देखो' : 'View plan'}{' '}
                  <ArrowRight size={14} />
                </button>
              </section>
              <section className={card}>
                <h2 className="font-bold">{hi ? 'तुम्हारी चालें' : 'Your decisions'}</h2>
                <p className={muted}>
                  {d.decisions
                    ? d.errors +
                      ' / ' +
                      d.decisions +
                      (hi ? ' में चूक या उससे बड़ी गलती' : ' inaccuracies or worse')
                    : hi
                      ? 'पहले विश्लेषण करो।'
                      : 'Analyse games to see your breakdown.'}
                </p>
                {d.counts.map((p) => (
                  <div key={p.phase} className="space-y-1.5">
                    <div className="flex justify-between items-center font-semibold text-sm">
                      <span className="capitalize">{hi ? areas[p.phase] : p.phase}</span>
                      <span className="tabular-nums">
                        {p.decisions
                          ? p.errors +
                            ' / ' +
                            p.decisions +
                            ' · ' +
                            Math.round((1000 * p.errors) / p.decisions) / 10 +
                            '%'
                          : '—'}
                      </span>
                    </div>
                    <div className="rounded-full h-1.5 bg-surface-hover overflow-hidden">
                      <div
                        className="bg-amber-500 h-full rounded-full"
                        style={{ width: (p.decisions ? (100 * p.errors) / p.decisions : 0) + '%' }}
                      />
                    </div>
                    {p.example && <Example example={p.example} />}
                  </div>
                ))}
                {d.trend && (
                  <div className="text-sm font-medium border-t border-edge pt-3">
                    {hi ? 'चूक दर · पहले पाँच से हाल के पाँच' : 'Error rate · Oldest five to latest five'}{' '}
                    <b>
                      {d.trend.older}% → {d.trend.latest}%
                    </b>
                  </div>
                )}
                <p className="text-xs text-ink-muted">
                  {hi
                    ? 'सिर्फ तुम्हारी जाँची हुई चालें। मजबूर चालें अलग हैं।'
                    : 'Only your evaluated decisions. Forced moves are excluded.'}
                </p>
              </section>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              <section className={card}>
                <h2 className="font-bold text-lg capitalize">{focus} · 20 min</h2>
                {[
                  d.lesson.action,
                  d.puzzles.length
                    ? hi
                      ? 'अपने गेम के पज़ल खेलो और हल देखने से पहले जवाब सोचो।'
                      : 'Solve your game puzzles. Predict the reply before revealing the line.'
                    : d.lesson.depth,
                  hi
                    ? 'एक स्थिति दोबारा खेलो। अपनी चाल और इंजन की चाल का फ़र्क बताओ।'
                    : 'Replay one position and explain how your move differs from the engine line.',
                ].map((s, i) => (
                  <div key={i} className="flex items-baseline gap-3">
                    <b className="text-xs shrink-0 text-accent">{i === 1 ? 10 : 5} min</b>
                    <p className={muted}>{s}</p>
                  </div>
                ))}
                {d.puzzles.length > 0 && (
                  <button className={primary} onClick={() => choose('Puzzles')}>
                    {hi ? 'पज़ल खोलो' : 'Start puzzles'}
                  </button>
                )}
              </section>
              <section className={card}>
                <h2 className="flex font-bold items-center gap-2">
                  <BookOpen size={17} />
                  {hi ? 'इस स्तर के लिए' : 'Suggested reading'}
                </h2>
                <b className="block">{d.lesson.book}</b>
                <p className={muted}>{d.lesson.depth}</p>
                <p className="text-xs text-ink-muted">
                  {hi
                    ? 'स्तर के लिए इसी गति की दर्ज रेटिंग या कम से कम 10 योग्य गेम के प्रदर्शन का मध्यक लिया जाता है।'
                    : 'Level uses the recorded rating at this time control or the median estimated performance of 10+ eligible games. With less data, start with fundamentals.'}
                </p>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Profile({ player, games, lang }: { player: Player; games: GameMetadata[]; lang: Language }) {
  const [data, set] = useState<Training>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let stopped = false;
    let worker: Worker | undefined;
    const recent = recentGames(games, player);
    Promise.all(recent.map((g) => storageService.getAnalysisResult(g.id)))
      .then((results) => {
        if (stopped) return;
        const payload: PersonalInput = {
          player,
          games: recent,
          lang,
          results: results
            .filter((r): r is GameAnalysisResult => !!r)
            .map((r) => ({ ...r, previousAnalysis: undefined })),
        };
        const fallback = () => {
          worker?.terminate();
          if (!stopped) {
            try {
              set(personalTraining(payload));
            } catch {
              fail(true);
            }
          }
        };
        try {
          worker = new Worker(new URL('../coach/training.worker.ts', import.meta.url), { type: 'module' });
          worker.onmessage = (e) => {
            if (!stopped) set(e.data);
            worker?.terminate();
          };
          worker.onerror = fallback;
          worker.postMessage(payload);
        } catch {
          fallback();
        }
      })
      .catch(() => {
        if (!stopped) fail(true);
      });
    return () => {
      stopped = true;
      worker?.terminate();
    };
  }, [games, player, lang]);
  if (failed)
    return (
      <p role="alert" className={card}>
        Could not read analysis. Reopen the player to retry.
      </p>
    );
  if (!data)
    return (
      <p role="status" className={card}>
        {lang === 'hi' ? 'तुम्हारी चालें जाँच रहा हूँ…' : 'Reading your games…'}
      </p>
    );
  return <Report data={data} lang={lang} />;
}

export function CoachPage() {
  const { lang, switcher } = useCoachLanguage();
  const hi = lang === 'hi';
  const [params, update] = useSearchParams();
  const [games, set] = useState<GameMetadata[]>();
  const [failed, fail] = useState(false);
  const [show, toggle] = useState(false);
  useEffect(() => {
    let live = true;
    storageService
      .getAllGames()
      .then((g) => {
        if (live) set(g);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, []);
  const players = useMemo(() => roster(games || []), [games]);
  const selected = players.find(
    (p) => p.platform === params.get('platform') && normal(p.name) === normal(params.get('player') || ''),
  );
  return (
    <div className="max-w-4xl mx-auto px-3 py-4 sm:p-6 space-y-4 text-ink" lang={lang}>
      <header className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <div className="rounded-xl p-2.5 bg-surface-selected text-accent">
            <GraduationCap size={26} />
          </div>
          <div>
            <h1 className="hidden md:block font-bold text-xl">Acharya Hari</h1>
            <p className="text-xs text-ink-muted">{hi ? 'तुम्हारा शतरंज कोच' : 'Personal chess coach'}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {switcher}
          <button className={chip} onClick={() => toggle(!show)} aria-expanded={show}>
            <BookOpen size={15} />
            {show ? (hi ? 'वापस' : 'Back') : principles.length + (hi ? ' विचार' : ' ideas')}
          </button>
        </div>
      </header>
      {show && <Handbook lang={lang} />}
      <div hidden={show} className="space-y-3">
        {failed ? (
          <p role="alert">Could not read the local game library.</p>
        ) : !games ? (
          <p>…</p>
        ) : selected ? (
          <>
            <div className="flex items-center gap-2 text-sm">
              <b className="truncate">{selected.name}</b>
              <span className="text-xs text-ink-muted">{platformName[selected.platform]}</span>
              <button
                className="text-ink underline underline-offset-4 text-xs font-bold ml-auto shrink-0"
                onClick={() => update({})}
              >
                {hi ? 'नाम बदलो' : 'Change player'}
              </button>
            </div>
            <Profile
              key={JSON.stringify([selected.platform, selected.name, lang])}
              player={selected}
              games={games}
              lang={lang}
            />
          </>
        ) : (
          <PlayerList
            players={players}
            choose={(p) => update({ player: p.name, platform: p.platform })}
            hi={hi}
          />
        )}
      </div>
    </div>
  );
}
