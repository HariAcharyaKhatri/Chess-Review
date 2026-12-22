import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, BarChart3, Sparkles, ArrowLeft } from 'lucide-react';
import { GameAnalysisResult, GameMetadata, TimeClass } from '../types/chess';
import { storageService } from '../storage/indexedDb';
import { getPrimaryProfile } from '../services/primaryProfileService';
import { formatPercent } from '../chess/accuracyCore.mjs';

interface FormatSummary {
  timeClass: TimeClass;
  label: string;
  games: number;
  analysed: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number | null;
  accuracy: number | null;
  acpl: number | null;
  blundersPerGame: number | null;
  openingAccuracy: number | null;
  middlegameAccuracy: number | null;
  endgameAccuracy: number | null;
}

const FORMAT_ORDER: Array<{ id: TimeClass; label: string }> = [
  { id: 'bullet', label: 'Bullet' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'rapid', label: 'Rapid' },
  { id: 'classical', label: 'Classical' },
  { id: 'daily', label: 'Daily' },
  { id: 'correspondence', label: 'Correspondence' },
];

export const CompareFormatsPage: React.FC = () => {
  const [games, setGames] = useState<GameMetadata[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [selectedPlayer, setSelectedPlayer] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const primary = getPrimaryProfile();
    if (primary && primary.platform !== 'guest') {
      setSelectedPlayer(primary.username);
    }
    Promise.all([storageService.getAllGames(), storageService.getAllAnalysisResults()])
      .then(([allGames, allResults]) => {
        setGames(allGames);
        setResultsMap(new Map(allResults.map((r) => [r.gameId, r])));
      })
      .finally(() => setLoading(false));
  }, []);

  const availablePlayers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of games) {
      if (g.platform === 'manual' && g.white === g.black) continue;
      for (const n of [g.white, g.black]) {
        const clean = (n || '').trim();
        if (!clean || clean === '?') continue;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([name]) => name);
  }, [games]);

  const effectivePlayer = selectedPlayer || availablePlayers[0] || '';

  const summaries: FormatSummary[] = useMemo(() => {
    const targetLower = effectivePlayer.trim().toLowerCase();
    return FORMAT_ORDER.map(({ id, label }) => {
      const formatGames = games.filter((g) => {
        if (g.timeClass !== id) return false;
        if (g.white === g.black) return false;
        if (!targetLower) return true;
        return (
          g.white.trim().toLowerCase() === targetLower ||
          g.black.trim().toLowerCase() === targetLower
        );
      });

      let wins = 0;
      let draws = 0;
      let losses = 0;
      let analysed = 0;
      const accs: number[] = [];
      const cpls: number[] = [];
      let blunders = 0;
      const openAccs: number[] = [];
      const midAccs: number[] = [];
      const endAccs: number[] = [];

      for (const g of formatGames) {
        const isWhite = targetLower ? g.white.trim().toLowerCase() === targetLower : true;
        if (g.result === '1-0') {
          if (isWhite) wins++;
          else losses++;
        } else if (g.result === '0-1') {
          if (isWhite) losses++;
          else wins++;
        } else if (g.result === '1/2-1/2') {
          draws++;
        }

        const r = resultsMap.get(g.id);
        if (!r) continue;
        analysed++;
        const acc = isWhite ? r.whiteAccuracy : r.blackAccuracy;
        const cpl = isWhite ? r.whiteAcpl : r.blackAcpl;
        const cls = isWhite ? r.whiteClassifications : r.blackClassifications;
        if (typeof acc === 'number' && Number.isFinite(acc)) accs.push(acc);
        if (typeof cpl === 'number' && Number.isFinite(cpl)) cpls.push(cpl);
        if (cls?.blunder) blunders += cls.blunder;

        const pm = r.phaseMetrics;
        if (pm) {
          const oa = isWhite ? pm.opening.whiteAccuracy : pm.opening.blackAccuracy;
          const ma = isWhite ? pm.middlegame.whiteAccuracy : pm.middlegame.blackAccuracy;
          const ea = isWhite ? pm.endgame.whiteAccuracy : pm.endgame.blackAccuracy;
          if (typeof oa === 'number' && Number.isFinite(oa)) openAccs.push(oa);
          if (typeof ma === 'number' && Number.isFinite(ma)) midAccs.push(ma);
          if (typeof ea === 'number' && Number.isFinite(ea)) endAccs.push(ea);
        }
      }

      const avg = (arr: number[]) => (arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
      const finished = wins + draws + losses;
      return {
        timeClass: id,
        label,
        games: formatGames.length,
        analysed,
        wins,
        draws,
        losses,
        winRate: finished > 0 ? ((wins + draws * 0.5) / finished) * 100 : null,
        accuracy: avg(accs),
        acpl: avg(cpls),
        blundersPerGame: analysed > 0 ? blunders / analysed : null,
        openingAccuracy: avg(openAccs),
        middlegameAccuracy: avg(midAccs),
        endgameAccuracy: avg(endAccs),
      };
    }).filter((s) => s.games > 0 || ['bullet', 'blitz', 'rapid', 'classical'].includes(s.timeClass));
  }, [games, resultsMap, effectivePlayer]);

  const coachInsights = useMemo(() => {
    const insights: string[] = [];
    const byId = new Map(summaries.map((s) => [s.timeClass, s]));
    const bullet = byId.get('bullet');
    const blitz = byId.get('blitz');
    const rapid = byId.get('rapid');

    if (
      rapid &&
      bullet &&
      rapid.analysed >= 3 &&
      bullet.analysed >= 3 &&
      rapid.accuracy !== null &&
      bullet.accuracy !== null
    ) {
      const diff = rapid.accuracy - bullet.accuracy;
      if (diff >= 3) {
        insights.push(
          `Your overall accuracy is ${diff.toFixed(1)} pp stronger in Rapid (${formatPercent(rapid.accuracy)}) than in Bullet (${formatPercent(bullet.accuracy)}).`
        );
      }
    }

    if (
      rapid &&
      blitz &&
      rapid.analysed >= 3 &&
      blitz.analysed >= 3 &&
      rapid.endgameAccuracy !== null &&
      blitz.endgameAccuracy !== null &&
      rapid.endgameAccuracy - blitz.endgameAccuracy >= 4
    ) {
      insights.push(
        `Your endgame accuracy drops from ${formatPercent(rapid.endgameAccuracy)} in Rapid to ${formatPercent(blitz.endgameAccuracy)} in Blitz.`
      );
    }

    if (
      bullet &&
      rapid &&
      bullet.analysed >= 3 &&
      rapid.analysed >= 3 &&
      bullet.blundersPerGame !== null &&
      rapid.blundersPerGame !== null &&
      bullet.blundersPerGame - rapid.blundersPerGame >= 0.5
    ) {
      insights.push(
        `Blunder frequency is higher in Bullet (${bullet.blundersPerGame.toFixed(1)}/game) than Rapid (${rapid.blundersPerGame.toFixed(1)}/game).`
      );
    }

    return insights;
  }, [summaries]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center text-sm text-ink-muted">
        Loading time control comparison…
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-5 space-y-5" data-testid="compare-formats-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <Link to="/compare" className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink mb-1">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Compare</span>
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2">
            <Clock className="w-5 h-5 text-accent" />
            <span>Compare Time Controls</span>
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary">
            Strictly personal moves separated by time control — ratings are never blended across formats.
          </p>
        </div>

        {availablePlayers.length > 0 && (
          <select
            aria-label="Select player for format comparison"
            value={effectivePlayer}
            onChange={(e) => setSelectedPlayer(e.target.value)}
            className="px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-edge text-sm text-ink"
          >
            {availablePlayers.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Side-by-side comparison table */}
      <div className="bg-surface border border-edge rounded-2xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-edge text-[11px] uppercase tracking-wider text-ink-muted bg-surface-subtle">
              <th className="py-3 px-4 font-semibold">Metric</th>
              {summaries.map((s) => (
                <th key={s.timeClass} className="py-3 px-4 font-semibold text-right">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-edge tabular-nums">
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Games</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink">
                  {s.games}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Analysed</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink-secondary">
                  {s.analysed}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Win Rate</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink">
                  {s.winRate !== null ? formatPercent(s.winRate) : '—'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Accuracy</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right font-bold text-accent">
                  {s.accuracy !== null ? formatPercent(s.accuracy) : 'Not analysed'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">ACPL</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink-secondary">
                  {s.acpl !== null ? s.acpl.toFixed(1) : '—'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Blunders / Game</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink-secondary">
                  {s.blundersPerGame !== null ? s.blundersPerGame.toFixed(1) : '—'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Opening Accuracy</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink-secondary">
                  {s.openingAccuracy !== null ? formatPercent(s.openingAccuracy) : '—'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Middlegame Accuracy</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink-secondary">
                  {s.middlegameAccuracy !== null ? formatPercent(s.middlegameAccuracy) : '—'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium text-ink">Endgame Accuracy</td>
              {summaries.map((s) => (
                <td key={s.timeClass} className="py-2.5 px-4 text-right text-ink-secondary">
                  {s.endgameAccuracy !== null ? formatPercent(s.endgameAccuracy) : '—'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Acharya Hari evidence-based format insights */}
      <section className="bg-surface border border-edge rounded-2xl p-4 sm:p-5 space-y-3">
        <h2 className="text-base font-bold text-ink flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-accent" />
          <span>Acharya Hari Format Insights</span>
        </h2>
        {coachInsights.length === 0 ? (
          <p className="text-xs sm:text-sm text-ink-secondary flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-ink-muted shrink-0" />
            <span>
              Analyse at least 3 games in two or more time controls to unlock evidence-based format comparisons.
            </span>
          </p>
        ) : (
          <ul className="space-y-2 text-sm text-ink">
            {coachInsights.map((line, i) => (
              <li key={i} className="p-3 rounded-xl bg-surface-subtle border border-edge">
                {line}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
