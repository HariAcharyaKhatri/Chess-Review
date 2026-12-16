import React, { useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { MoveAnalysis } from '../../types/chess';
import { AccuracyService } from '../../chess/accuracy';
import { formatMoveLabel } from '../../chess/fenUtils';

interface AnalysisGraphProps {
  moves: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  initialFen?: string;
  className?: string;
}

export const AnalysisGraph: React.FC<AnalysisGraphProps> = ({
  moves,
  currentPly,
  onSelectPly,
  initialFen,
  className = '',
}) => {
  const [graphMode, setGraphMode] = useState<'eval' | 'wdl'>('eval');
  const hasRealWdl = moves.some((m) => m.wdlAfter && m.wdlAfter.source !== 'unavailable');
  const activeMode = graphMode === 'wdl' && hasRealWdl ? 'wdl' : 'eval';
  const resolvedStartFen = initialFen || moves[0]?.fenBefore;

  const data = [
    {
      ply: 0,
      evalVal: 0,
      label: 'Start',
      turn: 'w',
      move: 'Start',
      whitePct: 20,
      drawPct: 65,
      blackPct: 15,
    },
    ...moves.map((m) => {
      const cp = AccuracyService.scoreToCentipawns(m.evalAfter.score);
      const clampedCp = Math.max(-1000, Math.min(1000, cp));
      const evalInPawns = clampedCp / 100;
      const wdl = m.wdlAfter;

      return {
        ply: m.ply,
        evalVal: evalInPawns,
        label: formatMoveLabel(m.ply, m.san, resolvedStartFen, true),
        turn: m.turn,
        move: m.san,
        classification: m.classification,
        whitePct: wdl ? wdl.white : Math.round(AccuracyService.centipawnsToWinProb(cp) * 10) / 10,
        drawPct: wdl ? wdl.draw : 0,
        blackPct: wdl
          ? wdl.black
          : Math.round((100 - AccuracyService.centipawnsToWinProb(cp)) * 10) / 10,
      };
    }),
  ];

  return (
    <div className={`w-full h-28 sm:h-34 bg-surface border border-edge rounded-xl p-2.5 flex flex-col ${className}`}>
      <div className="flex items-center justify-between px-1.5 text-xs text-ink-secondary font-medium">
        <div className="flex items-center gap-2">
          <span>{activeMode === 'wdl' ? 'Win / Draw / Loss %' : 'Evaluation Advantage'}</span>
          {hasRealWdl && (
            <div className="inline-flex rounded-lg bg-surface-subtle p-0.5 border border-edge">
              <button
                type="button"
                onClick={() => setGraphMode('eval')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  activeMode === 'eval' ? 'bg-surface-selected text-accent' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Eval
              </button>
              <button
                type="button"
                onClick={() => setGraphMode('wdl')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  activeMode === 'wdl' ? 'bg-surface-selected text-accent' : 'text-ink-muted hover:text-ink'
                }`}
              >
                WDL
              </button>
            </div>
          )}
        </div>
        <span className="font-mono font-bold text-accent">
          {currentPly > 0 && moves[currentPly - 1]
            ? moves[currentPly - 1].evalAfter.score.type === 'mate'
              ? `M${moves[currentPly - 1].evalAfter.score.value}`
              : `${(AccuracyService.scoreToCentipawns(moves[currentPly - 1].evalAfter.score) / 100).toFixed(1)}`
            : '0.0'}
        </span>
      </div>

      <div className="flex-1 min-h-0 mt-1">
        <ResponsiveContainer width="100%" height="100%">
          {activeMode === 'wdl' ? (
            <AreaChart
              data={data}
              margin={{ top: 4, right: 4, left: 4, bottom: 0 }}
              onClick={(e) => {
                if (e && e.activeLabel !== undefined) {
                  onSelectPly(Number(e.activeLabel));
                }
              }}
            >
              <XAxis dataKey="ply" hide />
              <YAxis domain={[0, 100]} hide />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    const item = payload[0].payload;
                    return (
                      <div className="bg-surface border border-edge-strong p-2 rounded-lg text-xs shadow-xl">
                        <span className="font-bold text-ink block">{item.label}</span>
                        <div className="font-mono text-[11px] space-x-2 mt-0.5 text-ink-secondary">
                          <span className="text-ink">W {item.whitePct}%</span>
                          <span className="text-ink-muted">D {item.drawPct}%</span>
                          <span>B {item.blackPct}%</span>
                        </div>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <ReferenceLine x={currentPly} stroke="var(--accent)" strokeWidth={1.5} />
              <Area type="monotone" dataKey="whitePct" stackId="wdl" stroke="#e5e5e5" fill="#f5f5f4" fillOpacity={0.75} isAnimationActive={false} />
              <Area type="monotone" dataKey="drawPct" stackId="wdl" stroke="#78716c" fill="#78716c" fillOpacity={0.55} isAnimationActive={false} />
              <Area type="monotone" dataKey="blackPct" stackId="wdl" stroke="#44403c" fill="#292524" fillOpacity={0.85} isAnimationActive={false} />
            </AreaChart>
          ) : (
            <AreaChart
              data={data}
              margin={{ top: 4, right: 4, left: 4, bottom: 0 }}
              onClick={(e) => {
                if (e && e.activeLabel !== undefined) {
                  onSelectPly(Number(e.activeLabel));
                }
              }}
            >
              <defs>
                <linearGradient id="evalGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#81B64C" stopOpacity={0.75} />
                  <stop offset="50%" stopColor="var(--border-subtle)" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="#EF4444" stopOpacity={0.75} />
                </linearGradient>
              </defs>
              <XAxis dataKey="ply" hide />
              <YAxis domain={[-10, 10]} hide />
              <ReferenceLine y={0} stroke="var(--chart-grid)" strokeDasharray="3 3" />
              <ReferenceLine x={currentPly} stroke="var(--accent)" strokeWidth={1.5} />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    const item = payload[0].payload;
                    return (
                      <div className="bg-surface border border-edge-strong p-2 rounded-lg text-xs shadow-xl">
                        <span className="font-bold text-ink block">{item.label}</span>
                        <span className="text-accent font-mono">
                          Eval: {item.evalVal > 0 ? `+${item.evalVal.toFixed(1)}` : item.evalVal.toFixed(1)}
                        </span>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Area
                type="monotone"
                dataKey="evalVal"
                stroke="#81B64C"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#evalGradient)"
                isAnimationActive={false}
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
