import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import { RadarDimensionKey, RadarDimensionScore } from '../../types/playerIntelligence';
import { RADAR_AXIS_PRESETS } from '../../services/radarMetricsService';
import { formatPercent } from '../../chess/accuracyCore.mjs';
import {
  buildSeriesPolygonGeometry,
  clearRadarUiPreferences,
  DEFAULT_RADAR_UI_PREFS,
  loadRadarUiPreferences,
  normalizeScoreToRadiusRatio,
  polarCoordinate,
  RADAR_SERIES_PALETTE,
  RadarMissingMode,
  RadarScaleMode,
  RadarSeriesInput,
  RadarStyleMode,
  RadarUiPreferences,
  RadarZoomPreset,
  resolveDisplayedAxes,
  resolveRadarScaleBounds,
  saveRadarUiPreferences,
  serializeRadarSvg,
} from './radarGeometry';

export interface RadarChartProps {
  title: string;
  scopeLabel: string;
  methodologyLabel?: string;
  versionLabel?: string;
  primaryName: string;
  primaryColor?: string;
  primaryMetrics: RadarDimensionScore[];
  secondaryName?: string;
  secondaryColor?: string;
  secondaryMetrics?: RadarDimensionScore[];
  /** Optional multi-player series (up to 5). Overrides primary/secondary if supplied. */
  series?: RadarSeriesInput[];
  selectableDimensions?: boolean;
  defaultSelectedKeys?: RadarDimensionKey[];
  compact?: boolean;
}

export const RadarChart: React.FC<RadarChartProps> = ({
  title,
  scopeLabel,
  methodologyLabel,
  versionLabel,
  primaryName,
  primaryColor = RADAR_SERIES_PALETTE[0],
  primaryMetrics,
  secondaryName,
  secondaryColor = RADAR_SERIES_PALETTE[1],
  secondaryMetrics,
  series,
  selectableDimensions = true,
  defaultSelectedKeys,
  compact = false,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const normalizedSeries: Array<Required<RadarSeriesInput>> = useMemo(() => {
    if (series && series.length > 0) {
      return series.slice(0, 5).map((s, idx) => ({
        id: s.id || `series_${idx}`,
        name: s.name,
        color: s.color || RADAR_SERIES_PALETTE[idx % RADAR_SERIES_PALETTE.length],
        metrics: s.metrics,
      }));
    }
    const list: Array<Required<RadarSeriesInput>> = [
      {
        id: 'primary',
        name: primaryName,
        color: primaryColor || RADAR_SERIES_PALETTE[0],
        metrics: primaryMetrics,
      },
    ];
    if (secondaryName && secondaryMetrics) {
      list.push({
        id: 'secondary',
        name: secondaryName,
        color: secondaryColor || RADAR_SERIES_PALETTE[1],
        metrics: secondaryMetrics,
      });
    }
    return list;
  }, [series, primaryName, primaryColor, primaryMetrics, secondaryName, secondaryColor, secondaryMetrics]);

  const templateMetrics = normalizedSeries[0]?.metrics || primaryMetrics;

  const [prefs, setPrefs] = useState<RadarUiPreferences>(() => loadRadarUiPreferences());
  const [selectedKeys, setSelectedKeys] = useState<RadarDimensionKey[]>(
    () => defaultSelectedKeys || templateMetrics.map((m) => m.key)
  );
  const [hiddenSeriesIds, setHiddenSeriesIds] = useState<Set<string>>(() => new Set());
  const [highlightedSeriesId, setHighlightedSeriesId] = useState<string | null>(null);
  const [inspectedAxisKey, setInspectedAxisKey] = useState<RadarDimensionKey | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exportStatus, setExportStatus] = useState<string>('');
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => setIsDarkTheme(document.documentElement.classList.contains('dark'));
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('chess-theme-change', syncTheme);
    return () => {
      obs.disconnect();
      window.removeEventListener('chess-theme-change', syncTheme);
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  const updatePrefs = (patch: Partial<RadarUiPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveRadarUiPreferences(next);
      return next;
    });
  };

  const resetView = () => {
    clearRadarUiPreferences();
    setPrefs({ ...DEFAULT_RADAR_UI_PREFS });
    setSelectedKeys(defaultSelectedKeys || templateMetrics.map((m) => m.key));
    setHiddenSeriesIds(new Set());
    setHighlightedSeriesId(null);
    setInspectedAxisKey(null);
  };

  const visibleSeries = useMemo(
    () => normalizedSeries.filter((s) => !hiddenSeriesIds.has(s.id)),
    [normalizedSeries, hiddenSeriesIds]
  );

  // Sync selectedKeys if template gains newly introduced dimensions (e.g. 10 -> 12 upgrade)
  useEffect(() => {
    if (defaultSelectedKeys) return;
    const available = new Set(templateMetrics.map((m) => m.key));
    setSelectedKeys((prev) => {
      const preserved = prev.filter((k) => available.has(k));
      return preserved.length >= 3 ? preserved : templateMetrics.map((m) => m.key);
    });
  }, [templateMetrics, defaultSelectedKeys]);

  const requestedMetrics = useMemo(
    () => templateMetrics.filter((m) => selectedKeys.includes(m.key)),
    [templateMetrics, selectedKeys]
  );

  const { displayedAxes, excludedAxes, incompatibleAxesWarning } = useMemo(
    () => resolveDisplayedAxes(templateMetrics, selectedKeys, visibleSeries, prefs.missingMode),
    [templateMetrics, selectedKeys, visibleSeries, prefs.missingMode]
  );

  const scaleInfo = useMemo(
    () => resolveRadarScaleBounds(prefs.scaleMode, prefs.zoomPreset, displayedAxes, visibleSeries),
    [prefs.scaleMode, prefs.zoomPreset, displayedAxes, visibleSeries]
  );

  const seriesMaps = useMemo(
    () =>
      normalizedSeries.map((s) => ({
        series: s,
        map: new Map(s.metrics.map((m) => [m.key, m])),
      })),
    [normalizedSeries]
  );

  // Check how many valid axes exist across displayedAxes
  const maxValidDisplayed = useMemo(() => {
    let best = 0;
    for (const s of visibleSeries) {
      const map = new Map(s.metrics.map((m) => [m.key, m]));
      const c = displayedAxes.filter((ax) => {
        const v = map.get(ax.key)?.score;
        return v !== null && v !== undefined && Number.isFinite(v);
      }).length;
      if (c > best) best = c;
    }
    return best;
  }, [visibleSeries, displayedAxes]);

  const hasEnoughAxesForPolygon = displayedAxes.length >= 3 && maxValidDisplayed >= 3 && visibleSeries.length > 0;
  const gridAxes = displayedAxes.length >= 3 ? displayedAxes : requestedMetrics.slice(0, Math.max(3, requestedMetrics.length));

  // Large readable plotting geometry
  const vbWidth = 640;
  const vbHeight = 520;
  const cx = 320;
  const cy = 260;
  const maxR = 178;
  const labelR = 216;

  const seriesGeometries = useMemo(() => {
    if (!hasEnoughAxesForPolygon) return [];
    return visibleSeries.map((s) => ({
      series: s,
      geom: buildSeriesPolygonGeometry(
        displayedAxes,
        s.metrics,
        cx,
        cy,
        maxR,
        scaleInfo.min,
        scaleInfo.max
      ),
    }));
  }, [hasEnoughAxesForPolygon, visibleSeries, displayedAxes, scaleInfo.min, scaleInfo.max]);

  const toggleSeriesVisibility = (id: string) => {
    setHiddenSeriesIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const activePreset = (['6', '8', '10', '12'] as const).find(
    (p) =>
      RADAR_AXIS_PRESETS[p].length === selectedKeys.length &&
      RADAR_AXIS_PRESETS[p].every((k) => selectedKeys.includes(k))
  );

  const applyPreset = (preset: '6' | '8' | '10' | '12') => {
    const allowed = new Set(templateMetrics.map((m) => m.key));
    const next = RADAR_AXIS_PRESETS[preset].filter((k) => allowed.has(k));
    if (next.length >= 3) setSelectedKeys(next);
  };

  const toggleAxisKey = (key: RadarDimensionKey) => {
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        return prev.length <= 3 ? prev : prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const inspectedDimension = useMemo(() => {
    const targetKey = inspectedAxisKey || displayedAxes[0]?.key || requestedMetrics[0]?.key;
    if (!targetKey) return null;
    const baseMetric = templateMetrics.find((m) => m.key === targetKey);
    if (!baseMetric) return null;

    const entries = seriesMaps
      .filter((sm) => !hiddenSeriesIds.has(sm.series.id))
      .map((sm) => ({
        series: sm.series,
        metric: sm.map.get(targetKey),
      }));

    const numericVals = entries
      .map((e) => ({ name: e.series.name, score: e.metric?.score ?? null }))
      .filter((x): x is { name: string; score: number } => x.score !== null && Number.isFinite(x.score));

    let deltaInfo: { diff: number; leader: string } | null = null;
    if (numericVals.length >= 2) {
      const sorted = [...numericVals].sort((a, b) => b.score - a.score);
      deltaInfo = {
        diff: Math.round((sorted[0].score - sorted[sorted.length - 1].score) * 10) / 10,
        leader: sorted[0].score === sorted[1].score ? 'Equal' : sorted[0].name,
      };
    }

    return { baseMetric, entries, deltaInfo };
  }, [inspectedAxisKey, displayedAxes, requestedMetrics, templateMetrics, seriesMaps, hiddenSeriesIds]);

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    try {
      const markup = serializeRadarSvg(svgRef.current, isDarkTheme);
      const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_radar.svg`;
      a.click();
      URL.revokeObjectURL(url);
      setExportStatus('Exported SVG');
      setTimeout(() => setExportStatus(''), 2500);
    } catch {
      setExportStatus('SVG export unavailable');
    }
  };

  const handleExportPng = () => {
    if (!svgRef.current) return;
    try {
      const markup = serializeRadarSvg(svgRef.current, isDarkTheme);
      const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 1280;
        canvas.height = 1040;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = isDarkTheme ? '#302E2B' : '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const pngUrl = canvas.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_radar.png`;
          a.click();
          setExportStatus('Exported PNG');
          setTimeout(() => setExportStatus(''), 2500);
        }
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setExportStatus('PNG rasterization unavailable in this browser; use Export SVG.');
      };
      img.src = url;
    } catch {
      setExportStatus('PNG export unavailable');
    }
  };

  const gridStroke = isDarkTheme ? '#4A4842' : '#D5D4CE';
  const ringStrokeOuter = isDarkTheme ? '#6B6860' : '#A8A69E';
  const spokeStroke = isDarkTheme ? '#3F3D38' : '#D5D4CE';
  const labelFill = isDarkTheme ? '#F5F5F4' : '#292824';
  const mutedLabelFill = isDarkTheme ? '#9A9790' : '#706E68';
  const scaleLabelFill = isDarkTheme ? '#C8C6C2' : '#45433E';
  const scaleBadgeBg = isDarkTheme ? '#302E2B' : '#FFFFFF';

  const outerWrapperClass = isFullscreen
    ? 'fixed inset-0 z-50 bg-app p-4 sm:p-8 overflow-y-auto flex flex-col gap-4'
    : 'bg-surface border border-edge rounded-2xl p-4 sm:p-5 space-y-4 shadow-md';

  return (
    <div className={outerWrapperClass} data-testid="radar-chart-card">
      {/* Header & Primary Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm sm:text-base font-extrabold text-white">{title}</h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              {scopeLabel}
            </span>
            {methodologyLabel && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                {methodologyLabel}
              </span>
            )}
            {versionLabel && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-950 text-slate-400 border border-slate-800">
                {versionLabel}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            {scopeLabel.toLowerCase().includes('single')
              ? 'Measures observed performance in this single game only (not complete career ability). '
              : ''}
            {prefs.missingMode === 'evaluated'
              ? 'Unavailable dimensions are automatically excluded from polygon axes while preserved as Unavailable in the evidence table.'
              : 'All selected dimensions are plotted; unavailable axes remain N/A and never zero-filled.'}
          </p>
        </div>

        {/* Compact Primary Control Strip */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] min-w-0 max-w-full">
          <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
            {(['filled', 'outline'] as RadarStyleMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => updatePrefs({ styleMode: mode })}
                className={`px-2 py-1 rounded-md font-bold capitalize cursor-pointer transition-colors ${
                  prefs.styleMode === mode
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
            {([
              ['standard', '0–100'],
              ['zoomed', 'Zoomed'],
            ] as Array<[RadarScaleMode, string]>).map(([mode, lbl]) => (
              <button
                key={mode}
                type="button"
                onClick={() => updatePrefs({ scaleMode: mode })}
                className={`px-2 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                  prefs.scaleMode === mode
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              updatePrefs({
                missingMode: prefs.missingMode === 'evaluated' ? 'all' : 'evaluated',
              })
            }
            className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer transition-colors ${
              prefs.missingMode === 'evaluated'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-950 border-slate-700 text-slate-300'
            }`}
            title="Toggle between Evaluated Axes Only (clean filled polygon) and All Selected Axes"
          >
            {prefs.missingMode === 'evaluated' ? 'Evaluated Only' : 'All Axes'}
          </button>

          <button
            type="button"
            onClick={() => setControlsOpen((v) => !v)}
            aria-expanded={controlsOpen}
            className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
              controlsOpen
                ? 'bg-slate-800 border-slate-600 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Controls</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            aria-label={isFullscreen ? 'Exit fullscreen radar' : 'Expand fullscreen radar'}
            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen View'}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Collapsible Advanced Controls & Presets Drawer */}
      {controlsOpen && (
        <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-mono uppercase text-slate-400">
                Missing Data Mode:
              </span>
              {([
                ['evaluated', 'Evaluated Only'],
                ['all', 'All Selected'],
                ['custom', 'Custom Axes'],
              ] as Array<[RadarMissingMode, string]>).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => updatePrefs({ missingMode: m })}
                  className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                    prefs.missingMode === m
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}

              {prefs.scaleMode === 'zoomed' && (
                <select
                  value={prefs.zoomPreset}
                  onChange={(e) => updatePrefs({ zoomPreset: e.target.value as RadarZoomPreset })}
                  aria-label="Zoom scale range"
                  className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 text-[11px]"
                >
                  <option value="auto">Zoom: Auto-Fit ({scaleInfo.min}–100)</option>
                  <option value="50-100">Zoom: 50–100</option>
                  <option value="70-100">Zoom: 70–100</option>
                  <option value="80-100">Zoom: 80–100</option>
                  <option value="90-100">Zoom: 90–100</option>
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.showScores}
                  onChange={(e) => updatePrefs({ showScores: e.target.checked })}
                />
                <span>Show Scores</span>
              </label>
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.showGridLabels}
                  onChange={(e) => updatePrefs({ showGridLabels: e.target.checked })}
                />
                <span>Grid Labels</span>
              </label>
              {normalizedSeries.length >= 2 && (
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.showDifferenceTable}
                    onChange={(e) => updatePrefs({ showDifferenceTable: e.target.checked })}
                  />
                  <span>Difference View</span>
                </label>
              )}
            </div>
          </div>

          {selectableDimensions && (
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase text-slate-400">
                  Axis Layout (Requested: {requestedMetrics.length} • Displayed: {displayedAxes.length} • Evaluated: {maxValidDisplayed}):
                </span>
                <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                  {(['6', '8', '10', '12'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                        activePreset === preset
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {preset}-Axis
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {templateMetrics.map((m) => {
                  const active = selectedKeys.includes(m.key);
                  const hasAnyVal = seriesMaps.some((sm) => {
                    const sc = sm.map.get(m.key)?.score;
                    return sc !== null && sc !== undefined && Number.isFinite(sc);
                  });
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => toggleAxisKey(m.key)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                      title={m.formula}
                    >
                      {m.label}
                      {!hasAnyVal ? ' (N/A)' : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportPng}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <ImageIcon className="h-3.5 w-3.5 text-emerald-400" />
                <span>Export PNG</span>
              </button>
              <button
                type="button"
                onClick={handleExportSvg}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-indigo-400" />
                <span>Export SVG</span>
              </button>
              <button
                type="button"
                onClick={resetView}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset View</span>
              </button>
            </div>
            {exportStatus && <span className="text-emerald-400 font-mono">{exportStatus}</span>}
          </div>
        </div>
      )}

      {/* Quick Inline Notices */}
      <div className="space-y-1.5">
        {incompatibleAxesWarning && (
          <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-[11px] text-ink">
            <strong>Axis Compatibility Notice:</strong> Compared datasets contain slightly different dimension sets; alignment is applied by shared axis key.
          </div>
        )}

        {prefs.missingMode === 'evaluated' && excludedAxes.length > 0 && (
          <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-300">
            <strong className="text-emerald-300">
              {displayedAxes.length} of {requestedMetrics.length} dimensions evaluated.
            </strong>{' '}
            {excludedAxes.map((a) => a.label).join(', ')} excluded from polygon because sufficient sample/clock data is unavailable.
          </div>
        )}

        {scaleInfo.isZoomed && (
          <div className="px-3 py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-500/35 text-[11px] text-indigo-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Zoomed Comparison Scale ({scaleInfo.min}–{scaleInfo.max}):</strong> Center vertex represents{' '}
              <strong>{scaleInfo.min}%</strong>, NOT 0%. Small gaps appear magnified.
            </span>
            <select
              value={prefs.zoomPreset}
              onChange={(e) => updatePrefs({ zoomPreset: e.target.value as RadarZoomPreset })}
              aria-label="Quick zoom range"
              className="px-2 py-0.5 rounded bg-slate-900 border border-indigo-500/40 text-indigo-200 text-[10px] font-mono"
            >
              <option value="auto">Auto ({scaleInfo.min}–100)</option>
              <option value="50-100">50–100</option>
              <option value="70-100">70–100</option>
              <option value="80-100">80–100</option>
              <option value="90-100">90–100</option>
            </select>
          </div>
        )}
      </div>

      {/* Interactive Player Series Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Player series legend">
          {normalizedSeries.map((s) => {
            const isHidden = hiddenSeriesIds.has(s.id);
            const isHighlighted = highlightedSeriesId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleSeriesVisibility(s.id)}
                onMouseEnter={() => !isHidden && setHighlightedSeriesId(s.id)}
                onMouseLeave={() => setHighlightedSeriesId(null)}
                onFocus={() => !isHidden && setHighlightedSeriesId(s.id)}
                onBlur={() => setHighlightedSeriesId(null)}
                aria-pressed={!isHidden}
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                  isHidden
                    ? 'bg-slate-950/60 border-slate-800 text-slate-500 line-through opacity-60'
                    : isHighlighted
                    ? 'bg-slate-800 border-slate-500 text-white shadow-sm'
                    : 'bg-slate-950 border-slate-700 text-slate-200 hover:border-slate-500'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span>{s.name}</span>
              </button>
            );
          })}
        </div>

        {normalizedSeries.length >= 2 && (
          <button
            type="button"
            onClick={() => updatePrefs({ showDifferenceTable: !prefs.showDifferenceTable })}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
              prefs.showDifferenceTable
                ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            <span>{prefs.showDifferenceTable ? 'Evidence Table' : 'Difference View'}</span>
          </button>
        )}
      </div>

      {!hasEnoughAxesForPolygon && (
        <div className="p-4 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs text-ink">
          {visibleSeries.length === 0
            ? 'All player series are currently hidden. Click a player name in the legend above to display their polygon.'
            : 'Insufficient evaluated dimensions (requires at least 3 valid dimensions) to render a radar polygon. Full sample details appear in the table.'}
        </div>
      )}

      {/* Main Radar Canvas + Accessible Table */}
      <div className={compact || isFullscreen ? 'space-y-4' : 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'}>
        <div className={`${compact || isFullscreen ? '' : 'xl:col-span-6'} flex flex-col items-center space-y-3`}>
          {gridAxes.length >= 3 && (
            <svg
              ref={svgRef}
              viewBox={`0 0 ${vbWidth} ${vbHeight}`}
              className={`w-full ${isFullscreen ? 'max-w-[720px]' : compact ? 'max-w-[500px]' : 'max-w-[580px]'} h-auto select-none`}
              role="img"
              aria-label={`${title} radar chart`}
            >
              {scaleInfo.ticks.map((tick, tIdx) => {
                const ratio = normalizeScoreToRadiusRatio(tick, scaleInfo.min, scaleInfo.max);
                if (ratio <= 0 && scaleInfo.ticks.length > 1) return null;
                const ringPts = gridAxes
                  .map((_, idx) => {
                    const p = polarCoordinate(cx, cy, maxR, idx, gridAxes.length, ratio);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(' ');
                const isOuter = tIdx === scaleInfo.ticks.length - 1;
                return (
                  <polygon
                    key={tick}
                    points={ringPts}
                    fill="none"
                    stroke={isOuter ? ringStrokeOuter : gridStroke}
                    strokeOpacity={isOuter ? 0.85 : 0.65}
                    strokeWidth={isOuter ? 1.5 : 1.1}
                  />
                );
              })}

              {gridAxes.map((axis, idx) => {
                const end = polarCoordinate(cx, cy, maxR, idx, gridAxes.length, 1);
                const lbl = polarCoordinate(cx, cy, labelR, idx, gridAxes.length, 1);
                const shortLabel = axis.label
                  .replace(' Knowledge', '')
                  .replace(' Ability', '')
                  .replace(' Decisions', '')
                  .replace(' Technique', '')
                  .replace('Advantage ', '')
                  .replace(' Quality', '')
                  .replace(' Management', ' Mgmt')
                  .replace('Mistake Avoidance', 'Mistake Avoid.');
                const anchor = lbl.x < cx - 18 ? 'end' : lbl.x > cx + 18 ? 'start' : 'middle';
                const anySeriesScore = visibleSeries.some((s) => {
                  const sc = s.metrics.find((m) => m.key === axis.key)?.score;
                  return sc !== null && sc !== undefined && Number.isFinite(sc);
                });
                const isInspected = inspectedAxisKey === axis.key;

                return (
                  <g
                    key={axis.key}
                    className="cursor-pointer"
                    tabIndex={0}
                    role="button"
                    aria-label={`Inspect ${axis.label}`}
                    onMouseEnter={() => setInspectedAxisKey(axis.key)}
                    onFocus={() => setInspectedAxisKey(axis.key)}
                    onClick={() => setInspectedAxisKey(axis.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInspectedAxisKey(axis.key);
                      }
                    }}
                  >
                    <line
                      x1={cx}
                      y1={cy}
                      x2={end.x}
                      y2={end.y}
                      stroke={isInspected ? '#10b981' : spokeStroke}
                      strokeOpacity={isInspected ? 0.95 : 0.75}
                      strokeWidth={isInspected ? 1.8 : 1.1}
                    />
                    <text
                      x={lbl.x}
                      y={lbl.y + 4}
                      textAnchor={anchor}
                      fill={!anySeriesScore ? mutedLabelFill : isInspected ? '#10b981' : labelFill}
                      fontSize="12"
                      fontWeight={isInspected ? '800' : '600'}
                    >
                      {shortLabel}
                      {!anySeriesScore ? ' (N/A)' : ''}
                    </text>
                  </g>
                );
              })}

              {prefs.showGridLabels &&
                scaleInfo.ticks.map((tick) => {
                  const ratio = normalizeScoreToRadiusRatio(tick, scaleInfo.min, scaleInfo.max);
                  const ty = cy - maxR * ratio;
                  return (
                    <g key={`lbl_${tick}`} pointerEvents="none">
                      <rect
                        x={cx + 4}
                        y={ty - 8}
                        width={26}
                        height={14}
                        rx={3}
                        fill={scaleBadgeBg}
                        fillOpacity={0.85}
                      />
                      <text
                        x={cx + 17}
                        y={ty + 3}
                        textAnchor="middle"
                        fill={scaleLabelFill}
                        fontSize="10"
                        fontWeight="700"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

              {seriesGeometries.map(({ series: s, geom }) => {
                if (!geom.pathD) return null;
                const isHighlighted = highlightedSeriesId === s.id;
                const anyHighlighted = highlightedSeriesId !== null;
                const shouldFill = prefs.styleMode === 'filled' && geom.isClosedComplete;
                const fillOpacity = !shouldFill ? 0 : isHighlighted ? 0.34 : anyHighlighted ? 0.1 : 0.24;
                const strokeOpacity = isHighlighted ? 1 : anyHighlighted ? 0.45 : 0.95;
                const strokeWidth = isHighlighted ? 3 : 2.3;

                return (
                  <g key={s.id}>
                    <path
                      data-testid="radar-series-path"
                      d={geom.pathD}
                      fill={shouldFill ? s.color : 'none'}
                      fillOpacity={fillOpacity}
                      stroke={s.color}
                      strokeOpacity={strokeOpacity}
                      strokeWidth={strokeWidth}
                      strokeLinejoin="round"
                    />
                    {geom.pts.map((p) => {
                      const isPointActive = inspectedAxisKey === p.key;
                      return (
                        <g
                          key={`${s.id}_${p.key}`}
                          className="cursor-pointer"
                          onMouseEnter={() => setInspectedAxisKey(p.key)}
                          onClick={() => setInspectedAxisKey(p.key)}
                        >
                          {isPointActive && (
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r={7}
                              fill={s.color}
                              fillOpacity={0.28}
                            />
                          )}
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r={isPointActive || isHighlighted ? 4.8 : 3.8}
                            fill={s.color}
                            stroke={isDarkTheme ? '#0f172a' : '#ffffff'}
                            strokeWidth={1.3}
                          />
                          {prefs.showScores && (
                            <text
                              x={p.x}
                              y={p.y - 8}
                              textAnchor="middle"
                              fill={s.color}
                              fontSize="10"
                              fontWeight="700"
                            >
                              {formatPercent(p.score)}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
          )}

          {inspectedDimension && (
            <div
              className="w-full rounded-xl bg-slate-950/90 border border-slate-800 p-3 text-xs space-y-1.5"
              data-testid="radar-axis-tooltip"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-white text-xs sm:text-sm">
                  {inspectedDimension.baseMetric.label}
                </strong>
                {inspectedDimension.deltaInfo && (
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                    Difference: {inspectedDimension.deltaInfo.diff} pp (
                    {inspectedDimension.deltaInfo.leader === 'Equal'
                      ? 'Tied'
                      : `Higher observed: ${inspectedDimension.deltaInfo.leader}`}
                    )
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                {inspectedDimension.entries.map((e) => (
                  <span key={e.series.id} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: e.series.color }}
                    />
                    <span className="text-slate-300">{e.series.name}:</span>
                    <strong style={{ color: e.series.color }}>
                      {e.metric && e.metric.score !== null ? formatPercent(e.metric.score) : 'Unavailable'}
                    </strong>
                    {e.metric && (
                      <span className="text-slate-500">({e.metric.sampleSize} moves)</span>
                    )}
                  </span>
                ))}
              </div>

              <p className="text-[11px] text-slate-400">
                {inspectedDimension.baseMetric.formula} • {inspectedDimension.baseMetric.evidence}
              </p>
            </div>
          )}
        </div>

        <div className={`${compact || isFullscreen ? '' : 'xl:col-span-6'} overflow-x-auto`}>
          {prefs.showDifferenceTable && visibleSeries.length >= 2 ? (
            <table className="w-full text-left border-collapse text-xs" data-testid="radar-difference-table">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase font-mono">
                  <th className="py-1.5 pr-2">Dimension</th>
                  {visibleSeries.map((s) => (
                    <th key={s.id} className="py-1.5 px-2" style={{ color: s.color }}>
                      {s.name}
                    </th>
                  ))}
                  <th className="py-1.5 px-2">Delta (pp)</th>
                  <th className="py-1.5 pl-2">Higher Observed &amp; Samples</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {requestedMetrics.map((m) => {
                  const rowMetrics = visibleSeries.map((s) => ({
                    series: s,
                    metric: s.metrics.find((x) => x.key === m.key),
                  }));
                  const first = rowMetrics[0]?.metric?.score ?? null;
                  const second = rowMetrics[1]?.metric?.score ?? null;
                  const validPairs = rowMetrics
                    .map((r) => ({ name: r.series.name, score: r.metric?.score ?? null }))
                    .filter((x): x is { name: string; score: number } => x.score !== null);

                  let deltaText = 'Unavailable';
                  let leaderText = 'Incomplete comparison';
                  if (visibleSeries.length === 2 && first !== null && second !== null) {
                    const diff = Math.round((first - second) * 10) / 10;
                    deltaText = `${diff > 0 ? '+' : ''}${diff} pp`;
                    leaderText =
                      diff === 0
                        ? 'Equal'
                        : diff > 0
                        ? rowMetrics[0].series.name
                        : rowMetrics[1].series.name;
                  } else if (validPairs.length >= 2) {
                    const sorted = [...validPairs].sort((a, b) => b.score - a.score);
                    const spread = Math.round((sorted[0].score - sorted[sorted.length - 1].score) * 10) / 10;
                    deltaText = `${spread} pp spread`;
                    leaderText = sorted[0].score === sorted[1].score ? 'Equal top' : sorted[0].name;
                  }

                  return (
                    <tr
                      key={m.key}
                      className="hover:bg-slate-950/60 cursor-pointer"
                      onClick={() => setInspectedAxisKey(m.key)}
                    >
                      <td className="py-1.5 pr-2 font-semibold text-slate-200">{m.label}</td>
                      {rowMetrics.map(({ series: s, metric }) => (
                        <td key={s.id} className="py-1.5 px-2 font-mono font-bold">
                          {metric && metric.score !== null ? (
                            <span style={{ color: s.color }}>{formatPercent(metric.score)}</span>
                          ) : (
                            <span className="text-slate-500 text-[11px]" title={metric?.unavailableReason}>
                              Unavailable
                            </span>
                          )}
                        </td>
                      ))}
                      <td className="py-1.5 px-2 font-mono text-slate-200">{deltaText}</td>
                      <td className="py-1.5 pl-2 text-[11px] text-slate-400">
                        <strong className="text-slate-200 block">{leaderText}</strong>
                        <span className="font-mono text-[10px]">
                          Samples:{' '}
                          {rowMetrics.map((r) => `${r.metric?.sampleSize ?? 0}`).join(' vs ')} moves
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase font-mono">
                  <th className="py-1.5 pr-2">Dimension</th>
                  {visibleSeries.map((s) => (
                    <th key={s.id} className="py-1.5 px-2" style={{ color: s.color }}>
                      {s.name}
                    </th>
                  ))}
                  <th className="py-1.5 pl-2">Evidence &amp; Sample</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {requestedMetrics.map((m) => (
                  <tr
                    key={m.key}
                    className={`hover:bg-slate-950/60 cursor-pointer ${
                      inspectedAxisKey === m.key ? 'bg-emerald-500/5' : ''
                    }`}
                    onClick={() => setInspectedAxisKey(m.key)}
                  >
                    <td className="py-1.5 pr-2 font-semibold text-slate-200">{m.label}</td>
                    {visibleSeries.map((s) => {
                      const metric = s.metrics.find((x) => x.key === m.key);
                      return (
                        <td key={s.id} className="py-1.5 px-2 font-mono font-bold">
                          {metric && metric.score !== null ? (
                            <span style={{ color: s.color }}>{formatPercent(metric.score)}</span>
                          ) : (
                            <span className="text-slate-500 text-[11px]" title={metric?.unavailableReason}>
                              Unavailable
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-1.5 pl-2 text-[11px] text-slate-400">
                      <span className="block">{m.evidence}</span>
                      <span className="text-[10px] text-slate-500">
                        {m.score === null && m.unavailableReason ? m.unavailableReason : m.formula}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
