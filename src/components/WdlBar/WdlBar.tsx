import React, { useState } from 'react';
import { WdlProbability } from '../../types/chess';
import { formatWdlDisplay } from '../../chess/wdlUtils';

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
        className={`w-full rounded-lg bg-surface border border-edge px-3 py-1.5 text-xs text-ink-secondary flex items-center justify-between gap-2 ${className}`}
      >
        <span>Win / Draw / Loss</span>
        <span className="text-ink-muted truncate">
          {isLegacyAnalysis
            ? 'Unavailable in legacy analysis — reanalyse for Stockfish 19 WDL'
            : 'Run analysis or enable Engine for WDL'}
        </span>
      </div>
    );
  }

  const formattedWdl = formatWdlDisplay(activeWdl, 1);
  if (!formattedWdl.valid) {
    return (
      <div
        className={`w-full rounded-lg bg-surface border border-edge px-3 py-1.5 text-xs text-ink-secondary flex items-center justify-between gap-2 ${className}`}
      >
        <span>Win / Draw / Loss</span>
        <span className="text-ink-muted truncate">Unavailable</span>
      </div>
    );
  }

  const wPct = formattedWdl.white;
  const dPct = formattedWdl.draw;
  const bPct = formattedWdl.black;

  const formatNum = (n: number) => (Number.isInteger(n) ? `${n}%` : `${n.toFixed(1)}%`);

  return (
    <div
      className={`w-full rounded-lg bg-surface border border-edge px-3 ${
        compact ? 'py-1.5 space-y-1' : 'py-2.5 space-y-1.5'
      } ${className}`}
      data-testid="wdl-bar"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5 font-mono">
          <span className="inline-flex items-center gap-1 text-ink font-bold">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#f5f5f4] border border-edge-strong inline-block" />
            W {formatNum(wPct)}
          </span>
          <span className="inline-flex items-center gap-1 text-ink-secondary font-semibold">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#78716c] inline-block" />
            D {formatNum(dPct)}
          </span>
          <span className="inline-flex items-center gap-1 text-ink font-bold">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#292724] border border-edge-strong inline-block" />
            B {formatNum(bPct)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {depth && effectiveMode === 'engine' && (
            <span className="text-[11px] font-mono text-ink-muted hidden sm:inline">d{depth}</span>
          )}
          {hasEngine && hasHuman ? (
            <div className="inline-flex rounded bg-surface-subtle p-0.5 border border-edge">
              <button
                type="button"
                onClick={() => setSourceMode('engine')}
                className={`px-1.5 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                  effectiveMode === 'engine' ? 'bg-surface-selected text-accent' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Engine
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('human')}
                className={`px-1.5 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                  effectiveMode === 'human' ? 'bg-surface-selected text-purple-400' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Human
              </button>
            </div>
          ) : (
            <span className="text-[11px] text-ink-muted font-mono">
              {effectiveMode === 'human' ? 'Maia-3' : 'SF19 WDL'}
            </span>
          )}
        </div>
      </div>

      <div
        className="w-full h-2.5 rounded-full overflow-hidden flex border border-edge-strong"
        role="img"
        aria-label={`Win Draw Loss: White ${formatNum(wPct)}, Draw ${formatNum(dPct)}, Black ${formatNum(bPct)}`}
      >
        <div
          style={{ width: `${wPct}%` }}
          className="h-full bg-[#f5f5f4] transition-all duration-300"
          title={`White win: ${formatNum(wPct)}`}
        />
        <div
          style={{ width: `${dPct}%` }}
          className="h-full bg-[#78716c] transition-all duration-300"
          title={`Draw: ${formatNum(dPct)}`}
        />
        <div
          style={{ width: `${bPct}%` }}
          className="h-full bg-[#292724] transition-all duration-300"
          title={`Black win: ${formatNum(bPct)}`}
        />
      </div>
    </div>
  );
};
