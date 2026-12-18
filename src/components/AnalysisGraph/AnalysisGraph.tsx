import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
} from 'recharts';
import { MoveAnalysis, WdlProbability } from '../../types/chess';
import { AccuracyService } from '../../chess/accuracy';
import { formatWdlDisplay } from '../../chess/wdlUtils';
import { formatMoveLabel, STANDARD_START_FEN } from '../../chess/fenUtils';
import { TurningPointItem } from '../../chess/turningPointSelector';

interface AnalysisGraphProps {
  moves: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  turningPoints?: TurningPointItem[];
  activeTurningPointPly?: number | null;
  onSelectTurningPoint?: (tp: TurningPointItem) => void;
  startingFen?: string;
  compact?: boolean;
  className?: string;
}

interface GraphPoint {
  ply: number;
  label: string;
  san?: string;
  evalVal: number | null;
  whitePct: number | null;
  drawPct: number | null;
  blackPct: number | null;
  wdlDisplay: string | null;
  classification?: string;
  turningPoint?: TurningPointItem;
}

function clampEvalPawns(val: number): number {
  return Math.max(-6, Math.min(6, Number((val / 100).toFixed(2))));
}

function resolveInitialGraphWdl(wdl?: WdlProbability | null): {
  whitePct: number;
  drawPct: number;
  blackPct: number;
  wdlDisplay: string;
} | null {
  if (!wdl || wdl.source === 'unavailable') return null;
  const disp = formatWdlDisplay(wdl, 1);
  if (!disp.valid) return null;
  return {
    whitePct: disp.white,
    drawPct: disp.draw,
    blackPct: disp.black,
    wdlDisplay: `${disp.formattedWhite}% / ${disp.formattedDraw}% / ${disp.formattedBlack}%`,
  };
}

export const AnalysisGraph: React.FC<AnalysisGraphProps> = ({
  moves,
  currentPly,
  onSelectPly,
  turningPoints = [],
  activeTurningPointPly = null,
  onSelectTurningPoint,
  startingFen,
  compact = false,
  className = '',
}) => {
  const [graphMode, setGraphMode] = useState<'eval' | 'wdl'>('eval');

  const tpByPly = useMemo(() => {
    const map = new Map<number, TurningPointItem>();
    for (const tp of turningPoints) {
      map.set(tp.ply, tp);
    }
    return map;
  }, [turningPoints]);

  const hasWdlData = useMemo(
    () =>
      moves.some(
        (m) =>
          m.wdlAfter &&
          m.wdlAfter.source !== 'unavailable' &&
          formatWdlDisplay(m.wdlAfter, 1).valid
      ),
    [moves]
  );

  const rootFen = startingFen || moves[0]?.fenBefore || STANDARD_START_FEN;

  const data = useMemo<GraphPoint[]>(() => {
    if (!moves || moves.length === 0) return [];

    const firstMove = moves[0];
    const startScore = firstMove?.evalBefore?.score;
    const startEvalVal =
      startScore && AccuracyService.isValidScore(startScore)
        ? clampEvalPawns(AccuracyService.scoreToCentipawns(startScore))
        : null;
    const startWdl = resolveInitialGraphWdl(firstMove?.wdlBefore);

    const points: GraphPoint[] = [
      {
        ply: 0,
        label: 'Start',
        evalVal: startEvalVal,
        whitePct: startWdl ? startWdl.whitePct : null,
        drawPct: startWdl ? startWdl.drawPct : null,
        blackPct: startWdl ? startWdl.blackPct : null,
        wdlDisplay: startWdl ? startWdl.wdlDisplay : null,
      },
    ];

    for (const m of moves) {
      const score = m.playedMoveScore || m.evalAfter?.score;
      const validScore = score && AccuracyService.isValidScore(score);
      const evalVal = validScore ? clampEvalPawns(AccuracyService.scoreToCentipawns(score)) : null;

      let whitePct: number | null = null;
      let drawPct: number | null = null;
      let blackPct: number | null = null;
      let wdlDisplay: string | null = null;

      if (m.wdlAfter && m.wdlAfter.source !== 'unavailable') {
        const wdlDisp = formatWdlDisplay(m.wdlAfter, 1);
        if (wdlDisp.valid) {
          whitePct = wdlDisp.white;
          drawPct = wdlDisp.draw;
          blackPct = wdlDisp.black;
          wdlDisplay = `${wdlDisp.formattedWhite}% / ${wdlDisp.formattedDraw}% / ${wdlDisp.formattedBlack}%`;
        }
      }

      points.push({
        ply: m.ply,
        label: formatMoveLabel(m.ply, m.san, rootFen, true),
        san: m.san,
        evalVal,
        whitePct,
        drawPct,
        blackPct,
        wdlDisplay,
        classification: m.classification,
        turningPoint: tpByPly.get(m.ply),
      });
    }

    return points;
  }, [moves, rootFen, tpByPly]);

  // Precompute spaced pin offsets so adjacent turning points don't collide on 150+ move timelines
  const spacedPins = useMemo(() => {
    if (turningPoints.length === 0 || moves.length === 0) return [];
    const totalPlies = Math.max(1, moves[moves.length - 1]?.ply ?? moves.length);
    const ordered = turningPoints.slice().sort((a, b) => a.ply - b.ply);
    const minSeparationPct = 9;
    let lastPct = -100;

    return ordered.map((tp) => {
      const rawPct = Math.max(4, Math.min(96, (tp.ply / totalPlies) * 100));
      let displayPct = rawPct;
      if (displayPct - lastPct < minSeparationPct) {
        displayPct = Math.min(96, lastPct + minSeparationPct);
      }
      lastPct = displayPct;
      return { tp, pct: displayPct };
    });
  }, [turningPoints, moves]);

  const effectiveMode = graphMode === 'wdl' && hasWdlData ? 'wdl' : 'eval';
  const curPoint = data.find((d) => d.ply === currentPly);
  const currentEvalDisplay =
    curPoint && curPoint.evalVal !== null
      ? `${curPoint.evalVal > 0 ? '+' : ''}${curPoint.evalVal.toFixed(1)}`
      : '—';

  const chartHeightClass = compact ? 'h-16 sm:h-20' : 'h-28 sm:h-32';

  return (
    <div
      className={`bg-surface border border-edge rounded-2xl ${compact ? 'p-3' : 'p-3.5'} shadow-sm ${className}`}
      data-testid="analysis-graph"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 px-0.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-secondary">
            {effectiveMode === 'eval' ? 'Evaluation Timeline' : 'WDL Probability Timeline'}
          </span>
          {effectiveMode === 'wdl' && curPoint?.wdlDisplay && (
            <span className="text-[10px] font-mono text-ink-muted hidden sm:inline">
              W/D/B: {curPoint.wdlDisplay}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-surface-subtle p-0.5 border border-edge text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setGraphMode('eval')}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                effectiveMode === 'eval'
                  ? 'bg-accent text-accent-foreground'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Eval
            </button>
            <button
              type="button"
              onClick={() => setGraphMode('wdl')}
              disabled={!hasWdlData}
              title={hasWdlData ? 'Show engine White / Draw / Black win probabilities' : 'WDL unavailable for this game'}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                effectiveMode === 'wdl'
                  ? 'bg-accent text-accent-foreground'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              WDL
            </button>
          </div>
          <span className="text-xs font-mono font-bold text-success min-w-[38px] text-right">
            {currentEvalDisplay}
          </span>
        </div>
      </div>

      {/* Synchronized Numbered Turning-Point Pins for Instant Tap/Click Jump */}
      {spacedPins.length > 0 && (
        <div
          className="relative h-6 mb-1 mx-1 rounded-md bg-surface-subtle/60 border border-edge/60"
          aria-label="Turning points on game timeline"
        >
          {spacedPins.map(({ tp, pct }) => {
            const isSelected = activeTurningPointPly === tp.ply;
            const badgeColor =
              tp.classification === 'blunder'
                ? 'bg-rose-600 text-white border-rose-300/70'
                : tp.classification === 'missed_win'
                ? 'bg-amber-600 text-white border-amber-300/70'
                : 'bg-orange-500 text-white border-orange-200/70';
            return (
              <button
                key={tp.ply}
                type="button"
                data-testid={`timeline-tp-marker-${tp.rank}`}
                onClick={() => {
                  if (onSelectTurningPoint) {
                    onSelectTurningPoint(tp);
                  } else {
                    onSelectPly(tp.preMovePly);
                  }
                }}
                style={{ left: `${pct}%`, transform: 'translate(-50%, -50%)' }}
                className={`absolute top-1/2 w-5 h-5 rounded-full text-[10px] font-extrabold border flex items-center justify-center transition-transform cursor-pointer shadow-sm ${badgeColor} ${
                  isSelected ? 'ring-2 ring-success scale-115 z-10' : 'hover:scale-110 opacity-90 hover:opacity-100'
                }`}
                title={`#${tp.rank} ${tp.playedLabel} (${tp.playerName}, ${tp.classificationLabel}): ${tp.evalTransitionDisplay}`}
                aria-label={`Turning point ${tp.rank}: ${tp.playedLabel}, ${tp.classificationLabel}, ${tp.evalTransitionDisplay}`}
              >
                {tp.rank}
              </button>
            );
          })}
        </div>
      )}

      <div className={`${chartHeightClass} w-full cursor-pointer`}>
        <ResponsiveContainer width="100%" height="100%">
          {effectiveMode === 'eval' ? (
            <AreaChart
              data={data}
              margin={{ top: 6, right: 6, left: 6, bottom: 2 }}
              onClick={(state: any) => {
                if (state && typeof state.activeLabel === 'number') {
                  const clickedTp = tpByPly.get(state.activeLabel);
                  if (clickedTp && onSelectTurningPoint) {
                    onSelectTurningPoint(clickedTp);
                  } else {
                    onSelectPly(state.activeLabel);
                  }
                }
              }}
            >
              <defs>
                <linearGradient id="evalGradientP10" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#81B64C" stopOpacity={0.35} />
                  <stop offset="50%" stopColor="#81B64C" stopOpacity={0.08} />
                  <stop offset="95%" stopColor="#ef4444" stopOpacity={0.25} />
                </linearGradient>
              </defs>
              <XAxis dataKey="ply" hide />
              <YAxis domain={[-6, 6]} hide />
              <ReferenceLine y={0} stroke="var(--chart-grid)" strokeDasharray="3 3" />
              <ReferenceLine x={currentPly} stroke="#81B64C" strokeWidth={2} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border-subtle)',
                  borderRadius: '0.65rem',
                  fontSize: '12px',
                  color: 'var(--text-primary)',
                }}
                labelStyle={{ color: 'var(--text-secondary)', fontWeight: 'bold' }}
                formatter={(value: any, _name: any, props: any) => {
                  const pt: GraphPoint = props.payload;
                  const numVal = typeof value === 'number' ? value : null;
                  const evText = numVal !== null ? `${numVal > 0 ? '+' : ''}${numVal.toFixed(1)}` : 'N/A';
                  const tpText = pt.turningPoint
                    ? ` • #${pt.turningPoint.rank} ${pt.turningPoint.classificationLabel} (${pt.turningPoint.evalTransitionDisplay})`
                    : pt.wdlDisplay
                    ? ` (${pt.wdlDisplay})`
                    : '';
                  return [
                    `${evText}${tpText}`,
                    pt.turningPoint
                      ? `${pt.label} [${pt.turningPoint.playerName}]`
                      : pt.label,
                  ];
                }}
                labelFormatter={(ply) => (ply === 0 ? 'Starting Position' : `Move Ply ${ply}`)}
              />
              <Area
                type="monotone"
                dataKey="evalVal"
                stroke="#81B64C"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#evalGradientP10)"
                connectNulls
                isAnimationActive={false}
              />
              {turningPoints.map((tp) => {
                const pt = data.find((d) => d.ply === tp.ply);
                if (!pt || pt.evalVal === null) return null;
                const isSelected = activeTurningPointPly === tp.ply;
                return (
                  <ReferenceDot
                    key={`dot-${tp.ply}`}
                    x={tp.ply}
                    y={pt.evalVal}
                    r={isSelected ? 6 : 4.5}
                    fill={tp.classification === 'blunder' ? '#ef4444' : '#f59e0b'}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                );
              })}
            </AreaChart>
          ) : (
            <AreaChart
              data={data}
              margin={{ top: 6, right: 6, left: 6, bottom: 2 }}
              onClick={(state: any) => {
                if (state && typeof state.activeLabel === 'number') {
                  const clickedTp = tpByPly.get(state.activeLabel);
                  if (clickedTp && onSelectTurningPoint) {
                    onSelectTurningPoint(clickedTp);
                  } else {
                    onSelectPly(state.activeLabel);
                  }
                }
              }}
            >
              <XAxis dataKey="ply" hide />
              <YAxis domain={[0, 100]} hide />
              <ReferenceLine y={50} stroke="var(--chart-grid)" strokeDasharray="3 3" />
              <ReferenceLine x={currentPly} stroke="#81B64C" strokeWidth={2} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border-subtle)',
                  borderRadius: '0.65rem',
                  fontSize: '12px',
                  color: 'var(--text-primary)',
                }}
                formatter={(_value: any, _name: any, props: any) => {
                  const pt: GraphPoint = props.payload;
                  if (!pt.wdlDisplay) return ['Unavailable', pt.label];
                  return [`W/D/B: ${pt.wdlDisplay}`, pt.label];
                }}
                labelFormatter={(ply) => (ply === 0 ? 'Starting Position' : `Move Ply ${ply}`)}
              />
              <Area
                type="monotone"
                dataKey="whitePct"
                stackId="wdl"
                stroke="#f8fafc"
                strokeWidth={1.5}
                fill="#e2e8f0"
                fillOpacity={0.75}
                connectNulls
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="drawPct"
                stackId="wdl"
                stroke="#94a3b8"
                strokeWidth={1}
                fill="#64748b"
                fillOpacity={0.5}
                connectNulls
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="blackPct"
                stackId="wdl"
                stroke="#334155"
                strokeWidth={1}
                fill="#0f172a"
                fillOpacity={0.85}
                connectNulls
                isAnimationActive={false}
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
