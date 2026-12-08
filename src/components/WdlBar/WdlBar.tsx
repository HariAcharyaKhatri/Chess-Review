import React, { useState } from 'react';
import { WdlProbability } from '../../types/chess';

interface WdlBarProps {
  engineWdl?: WdlProbability | null;
  humanWdl?: WdlProbability | null;
  depth?: number;
  isLegacyAnalysis?: boolean;
  compact?: boolean;
  className?: string;
}

export const WdlBar: React.FC<WdlBarProps> = ({
  engineWdl,
  humanWdl,
  depth,
  isLegacyAnalysis = false,
  compact = true,
  className = '',
}) => {
  const [sourceMode, setSourceMode] = useState<'engine' | 'human'>('engine');

  const hasEngine = Boolean(engineWdl && engineWdl.source !== 'unavailable');
  const hasHuman = Boolean(humanWdl && humanWdl.source !== 'unavailable');

  const effectiveMode =
    sourceMode === 'human' && hasHuman
      ? 'human'
      : hasEngine
      ? 'engine'
      : hasHuman
      ? 'human'
      : 'engine';

  const activeWdl = effectiveMode === 'human' ? humanWdl : engineWdl;

  if (!activeWdl || activeWdl.source === 'unavailable') {
    return (
      <div
        className={`w-full rounded-lg bg-slate-900/90 border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-400 flex items-center justify-between ${className}`}
      >
        <span>Win / Draw / Loss</span>
        <span className="text-slate-500">
          {isLegacyAnalysis
            ? 'Unavailable in Stockfish 10 legacy — reanalyse for Stockfish 19 WDL'
            : 'Run analysis or enable Engine for WDL'}
        </span>
      </div>
    );
  }

  // Ensure displayed segments add to 100% smoothly
  const wPct = Math.max(0, Math.min(100, activeWdl.white));
  const dPct = Math.max(0, Math.min(100, activeWdl.draw));
  const bPct = Math.max(0, Math.min(100, activeWdl.black));

  const formatNum = (n: number) => (Number.isInteger(n) ? `${n}%` : `${n.toFixed(1)}%`);

  return (
    <div
      className={`w-full rounded-lg bg-slate-900/95 border border-slate-800 px-2.5 ${
        compact ? 'py-1.5 space-y-1' : 'py-2.5 space-y-1.5'
      } ${className}`}
      data-testid="wdl-bar"
    >
      <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
        <div className="flex items-center gap-2 font-mono">
          <span className="inline-flex items-center gap-1 text-slate-100 font-bold">
            <span className="w-2 h-2 rounded-xs bg-slate-100 border border-slate-400 inline-block" />
            W {formatNum(wPct)}
          </span>
          <span className="inline-flex items-center gap-1 text-slate-300 font-semibold">
            <span className="w-2 h-2 rounded-xs bg-slate-500 inline-block" />
            D {formatNum(dPct)}
          </span>
          <span className="inline-flex items-center gap-1 text-slate-300 font-bold">
            <span className="w-2 h-2 rounded-xs bg-slate-950 border border-slate-600 inline-block" />
            B {formatNum(bPct)}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {hasEngine && hasHuman ? (
            <div className="inline-flex rounded-md bg-slate-950 p-0.5 border border-slate-800">
              <button
                type="button"
                onClick={() => setSourceMode('engine')}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  effectiveMode === 'engine'
                    ? 'bg-emerald-600/30 text-emerald-300'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Engine{depth ? ` d${depth}` : ''}
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('human')}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  effectiveMode === 'human'
                    ? 'bg-purple-600/30 text-purple-300'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Human
              </button>
            </div>
          ) : (
            <span className="text-[10px] font-mono text-slate-400">
              {activeWdl.source === 'terminal'
                ? 'Terminal'
                : effectiveMode === 'human'
                ? 'Maia-3 Forecast'
                : `SF19 WDL${depth ? ` • d${depth}` : ''}`}
            </span>
          )}
        </div>
      </div>

      {/* Fixed White (left) / Draw (center) / Black (right) proportional bar */}
      <div className="w-full h-2.5 rounded-full overflow-hidden flex bg-slate-950 border border-slate-800">
        {wPct > 0 && (
          <div
            style={{ width: `${wPct}%` }}
            className="h-full bg-slate-100 transition-all duration-300"
            title={`White Win: ${formatNum(wPct)}`}
          />
        )}
        {dPct > 0 && (
          <div
            style={{ width: `${dPct}%` }}
            className="h-full bg-slate-500 transition-all duration-300"
            title={`Draw: ${formatNum(dPct)}`}
          />
        )}
        {bPct > 0 && (
          <div
            style={{ width: `${bPct}%` }}
            className="h-full bg-slate-900 border-l border-slate-700 transition-all duration-300"
            title={`Black Win: ${formatNum(bPct)}`}
          />
        )}
      </div>
    </div>
  );
};
