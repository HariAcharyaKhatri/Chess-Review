import React, { useMemo, useState } from 'react';
import { RadarDimensionScore } from '../../types/playerIntelligence';

export interface RadarChartProps {
  title: string;
  scopeLabel: string;
  primaryName: string;
  primaryColor?: string;
  primaryMetrics: RadarDimensionScore[];
  secondaryName?: string;
  secondaryColor?: string;
  secondaryMetrics?: RadarDimensionScore[];
  selectableDimensions?: boolean;
  defaultSelectedKeys?: string[];
}

export const RadarChart: React.FC<RadarChartProps> = ({
  title,
  scopeLabel,
  primaryName,
  primaryColor = '#10b981',
  primaryMetrics,
  secondaryName,
  secondaryColor = '#38bdf8',
  secondaryMetrics,
  selectableDimensions = true,
  defaultSelectedKeys,
}) => {
  const [selectedKeys, setSelectedKeys] = useState<string[]>(
    () => defaultSelectedKeys || primaryMetrics.map((m) => m.key)
  );

  const visiblePrimary = useMemo(
    () => primaryMetrics.filter((m) => selectedKeys.includes(m.key)),
    [primaryMetrics, selectedKeys]
  );

  const secondaryMap = useMemo(
    () => new Map((secondaryMetrics || []).map((m) => [m.key, m])),
    [secondaryMetrics]
  );

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        return prev.length <= 3 ? prev : prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  // Geometry in 380x320 SVG
  const cx = 190;
  const cy = 160;
  const maxR = 104;
  const count = Math.max(3, visiblePrimary.length);
  const rings = [20, 40, 60, 80, 100];

  const polar = (idx: number, radiusRatio: number) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / count;
    return {
      x: cx + Math.cos(angle) * maxR * radiusRatio,
      y: cy + Math.sin(angle) * maxR * radiusRatio,
    };
  };

  // Build connected segments across contiguous valid values (never plots null as 0!)
  const buildValidPointsAndPath = (metrics: RadarDimensionScore[], getScore: (m: RadarDimensionScore) => number | null) => {
    const pts: Array<{ idx: number; x: number; y: number; score: number }> = [];
    metrics.forEach((m, idx) => {
      const s = getScore(m);
      if (s !== null && Number.isFinite(s)) {
        const clamped = Math.max(0, Math.min(100, s));
        const p = polar(idx, clamped / 100);
        pts.push({ idx, x: p.x, y: p.y, score: clamped });
      }
    });
    const allPresent = pts.length === metrics.length && pts.length >= 3;
    const pathD =
      pts.length >= 2
        ? pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
          (allPresent ? ' Z' : '')
        : '';
    return { pts, pathD, allPresent };
  };

  const primaryShape = buildValidPointsAndPath(visiblePrimary, (m) => m.score);
  const secondaryShape = secondaryMetrics
    ? buildValidPointsAndPath(visiblePrimary, (m) => secondaryMap.get(m.key)?.score ?? null)
    : null;

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm sm:text-base font-bold text-white">{title}</h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              {scopeLabel}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Missing dimensions display <strong className="text-slate-300">Unavailable</strong> (never substituted with 0).
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs font-semibold">
          <span className="inline-flex items-center gap-1.5 text-slate-200">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: primaryColor }} />
            {primaryName}
          </span>
          {secondaryName && (
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: secondaryColor }} />
              {secondaryName}
            </span>
          )}
        </div>
      </div>

      {selectableDimensions && (
        <div className="flex flex-wrap gap-1.5">
          {primaryMetrics.map((m) => {
            const active = selectedKeys.includes(m.key);
            const hasVal = m.score !== null || (secondaryMap.get(m.key)?.score ?? null) !== null;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => toggleKey(m.key)}
                className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
                title={m.formula}
              >
                {m.label}
                {!hasVal ? ' (N/A)' : ''}
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Responsive SVG Polygon Radar */}
        <div className="lg:col-span-5 flex justify-center">
          <svg
            viewBox="0 0 380 320"
            className="w-full max-w-[360px] h-auto select-none"
            role="img"
            aria-label={`${title} radar chart`}
          >
            {/* Concentric Grid */}
            {rings.map((ring) => {
              const ringPts = visiblePrimary
                .map((_, idx) => {
                  const p = polar(idx, ring / 100);
                  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <polygon
                  key={ring}
                  points={ringPts}
                  fill="none"
                  stroke="#334155"
                  strokeOpacity={0.55}
                  strokeDasharray={ring === 100 ? undefined : '2,2'}
                  strokeWidth={1}
                />
              );
            })}

            {/* Axes & Labels */}
            {visiblePrimary.map((m, idx) => {
              const end = polar(idx, 1);
              const lbl = polar(idx, 1.24);
              const shortLabel = m.label
                .replace(' Knowledge', '')
                .replace(' Ability', '')
                .replace(' Decisions', '')
                .replace(' Technique', '')
                .replace('Advantage ', '')
                .replace(' Quality', '')
                .replace(' Management', '');
              const anchor = lbl.x < cx - 12 ? 'end' : lbl.x > cx + 12 ? 'start' : 'middle';
              return (
                <g key={m.key}>
                  <line x1={cx} y1={cy} x2={end.x} y2={end.y} stroke="#334155" strokeOpacity={0.65} strokeWidth={1} />
                  <text
                    x={lbl.x}
                    y={lbl.y + 3}
                    textAnchor={anchor}
                    fill={m.score === null ? '#64748b' : '#cbd5e1'}
                    fontSize="10"
                    fontWeight="600"
                  >
                    {shortLabel}
                    {m.score === null ? ' (N/A)' : ''}
                  </text>
                </g>
              );
            })}

            {/* Secondary Polygon / Series */}
            {secondaryShape && secondaryShape.pathD && (
              <path
                d={secondaryShape.pathD}
                fill={secondaryShape.allPresent ? secondaryColor : 'none'}
                fillOpacity={0.18}
                stroke={secondaryColor}
                strokeWidth={2}
                strokeDasharray={secondaryShape.allPresent ? undefined : '4,3'}
              />
            )}
            {secondaryShape?.pts.map((p) => (
              <circle key={`s_${p.idx}`} cx={p.x} cy={p.y} r={3.2} fill={secondaryColor} />
            ))}

            {/* Primary Polygon / Series */}
            {primaryShape.pathD && (
              <path
                d={primaryShape.pathD}
                fill={primaryShape.allPresent ? primaryColor : 'none'}
                fillOpacity={0.22}
                stroke={primaryColor}
                strokeWidth={2.2}
                strokeDasharray={primaryShape.allPresent ? undefined : '4,3'}
              />
            )}
            {primaryShape.pts.map((p) => (
              <circle key={`p_${p.idx}`} cx={p.x} cy={p.y} r={3.6} fill={primaryColor} />
            ))}
          </svg>
        </div>

        {/* Accessible Numerical Table & Evidence */}
        <div className="lg:col-span-7 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase font-mono">
                <th className="py-1.5 pr-2">Dimension</th>
                <th className="py-1.5 px-2">{primaryName}</th>
                {secondaryName && <th className="py-1.5 px-2">{secondaryName}</th>}
                <th className="py-1.5 pl-2">Evidence &amp; Sample</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visiblePrimary.map((m) => {
                const sec = secondaryMap.get(m.key);
                return (
                  <tr key={m.key} className="hover:bg-slate-950/60">
                    <td className="py-1.5 pr-2 font-semibold text-slate-200">{m.label}</td>
                    <td className="py-1.5 px-2 font-mono font-bold">
                      {m.score !== null ? (
                        <span style={{ color: primaryColor }}>{m.score}%</span>
                      ) : (
                        <span className="text-slate-500 text-[11px]" title={m.unavailableReason}>
                          Unavailable
                        </span>
                      )}
                    </td>
                    {secondaryName && (
                      <td className="py-1.5 px-2 font-mono font-bold">
                        {sec && sec.score !== null ? (
                          <span style={{ color: secondaryColor }}>{sec.score}%</span>
                        ) : (
                          <span className="text-slate-500 text-[11px]" title={sec?.unavailableReason}>
                            Unavailable
                          </span>
                        )}
                      </td>
                    )}
                    <td className="py-1.5 pl-2 text-[11px] text-slate-400">
                      <span className="block">{m.evidence}</span>
                      <span className="text-[10px] text-slate-500">
                        {m.score === null && m.unavailableReason ? m.unavailableReason : m.formula}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
