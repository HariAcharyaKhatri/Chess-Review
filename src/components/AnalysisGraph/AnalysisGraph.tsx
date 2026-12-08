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

interface AnalysisGraphProps {
  moves: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  className?: string;
}

export const AnalysisGraph: React.FC<AnalysisGraphProps> = ({
  moves,
  currentPly,
  onSelectPly,
  className = '',
}) => {
  const [graphMode, setGraphMode] = useState<'eval' | 'wdl'>('eval');
  const hasRealWdl = moves.some((m) => m.wdlAfter && m.wdlAfter.source !== 'unavailable');
  const activeMode = graphMode === 'wdl' && hasRealWdl ? 'wdl' : 'eval';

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
        label: `${Math.floor((m.ply - 1) / 2) + 1}${m.turn === 'w' ? '.' : '...'}${m.san}`,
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
    <div className={`w-full h-28 sm:h-36 bg-slate-900 border border-slate-800 rounded-xl p-2 flex flex-col ${className}`}>
      <div className="flex items-center justify-between px-2 text-xs text-slate-400 font-medium">
        <div className="flex items-center gap-2">
          <span>{activeMode === 'wdl' ? 'Win / Draw / Loss %' : 'Evaluation Advantage'}</span>
          {hasRealWdl && (
            <div className="inline-flex rounded bg-slate-950 p-0.5 border border-slate-800">
              <button
                type="button"
                onClick={() => setGraphMode('eval')}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  activeMode === 'eval' ? 'bg-slate-800 text-emerald-300' : 'text-slate-500 hover:text-white'
                }`}
              >
                Eval
              </button>
              <button
                type="button"
                onClick={() => setGraphMode('wdl')}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  activeMode === 'wdl' ? 'bg-slate-800 text-emerald-300' : 'text-slate-500 hover:text-white'
                }`}
              >
                WDL
              </button>
            </div>
          )}
        </div>
        <span className="font-mono text-emerald-400">
          {currentPly > 0 && moves[currentPly - 1]
            ? moves[currentPly - 1].evalAfter.score.type === 'mate'
              ? `M${moves[currentPly - 1].evalAfter.score.value}`
              : `${(AccuracyService.scoreToCentipawns(moves[currentPly - 1].evalAfter.score) / 100).toFixed(1)}`
            : '0.0'}
        </span>
      </div>

      <div className="flex-1 w-full mt-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            onClick={(state) => {
              if (state && state.activePayload && state.activePayload.length > 0) {
                const ply = state.activePayload[0].payload.ply;
                onSelectPly(ply);
              }
            }}
          >
            <defs>
              <linearGradient id="evalGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.6} />
                <stop offset="50%" stopColor="#64748b" stopOpacity={0.1} />
                <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.6} />
              </linearGradient>
            </defs>
            <XAxis dataKey="ply" hide />
            <YAxis domain={activeMode === 'wdl' ? [0, 100] : [-8, 8]} hide />
            {activeMode === 'eval' && <ReferenceLine y={0} stroke="#475569" strokeDasharray="3 3" />}
            {currentPly > 0 && (
              <ReferenceLine x={currentPly} stroke="#38bdf8" strokeWidth={2} />
            )}
            <Tooltip
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const p = payload[0].payload;
                  return (
                    <div className="bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded-md shadow-xl text-xs">
                      <div className="font-bold text-slate-200">{p.label}</div>
                      {activeMode === 'wdl' ? (
                        <div className="font-mono text-[11px] text-slate-300">
                          W {p.whitePct}% • D {p.drawPct}% • B {p.blackPct}%
                        </div>
                      ) : (
                        <div className="text-emerald-400 font-mono">
                          Eval: {p.evalVal > 0 ? `+${p.evalVal.toFixed(1)}` : p.evalVal.toFixed(1)}
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              }}
            />
            {activeMode === 'wdl' ? (
              <>
                <Area type="monotone" dataKey="whitePct" stackId="wdl" stroke="#f8fafc" fill="#f1f5f9" fillOpacity={0.75} />
                <Area type="monotone" dataKey="drawPct" stackId="wdl" stroke="#94a3b8" fill="#64748b" fillOpacity={0.55} />
                <Area type="monotone" dataKey="blackPct" stackId="wdl" stroke="#334155" fill="#0f172a" fillOpacity={0.85} />
              </>
            ) : (
              <Area
                type="monotone"
                dataKey="evalVal"
                stroke="#10b981"
                strokeWidth={1.5}
                fill="url(#evalGradient)"
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
