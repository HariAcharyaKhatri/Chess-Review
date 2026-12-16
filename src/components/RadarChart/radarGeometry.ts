import { RadarDimensionKey, RadarDimensionScore } from '../../types/playerIntelligence';

export type RadarStyleMode = 'filled' | 'outline';
export type RadarScaleMode = 'standard' | 'zoomed';
export type RadarZoomPreset = 'auto' | '50-100' | '70-100' | '80-100' | '90-100';
export type RadarMissingMode = 'evaluated' | 'all' | 'custom';

export interface RadarSeriesInput {
  id: string;
  name: string;
  color?: string;
  metrics: RadarDimensionScore[];
}

export interface RadarUiPreferences {
  styleMode: RadarStyleMode;
  scaleMode: RadarScaleMode;
  zoomPreset: RadarZoomPreset;
  missingMode: RadarMissingMode;
  showScores: boolean;
  showGridLabels: boolean;
  showDifferenceTable: boolean;
}

export const RADAR_SERIES_PALETTE = [
  '#10b981', // Emerald
  '#3b82f6', // Blue
  '#8b5cf6', // Violet
  '#f59e0b', // Orange
  '#f43f5e', // Rose
];

export const DEFAULT_RADAR_UI_PREFS: RadarUiPreferences = {
  styleMode: 'filled',
  scaleMode: 'standard',
  zoomPreset: 'auto',
  missingMode: 'evaluated',
  showScores: false,
  showGridLabels: true,
  showDifferenceTable: false,
};

const RADAR_PREFS_STORAGE_KEY = 'chess_review_radar_prefs_v1';

export function loadRadarUiPreferences(): RadarUiPreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_RADAR_UI_PREFS };
    const raw = localStorage.getItem(RADAR_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RADAR_UI_PREFS };
    const parsed = JSON.parse(raw);
    return {
      styleMode: parsed?.styleMode === 'outline' ? 'outline' : 'filled',
      scaleMode: parsed?.scaleMode === 'zoomed' ? 'zoomed' : 'standard',
      zoomPreset: ['auto', '50-100', '70-100', '80-100', '90-100'].includes(parsed?.zoomPreset)
        ? parsed.zoomPreset
        : 'auto',
      missingMode: ['evaluated', 'all', 'custom'].includes(parsed?.missingMode)
        ? parsed.missingMode
        : 'evaluated',
      showScores: typeof parsed?.showScores === 'boolean' ? parsed.showScores : false,
      showGridLabels: typeof parsed?.showGridLabels === 'boolean' ? parsed.showGridLabels : true,
      showDifferenceTable:
        typeof parsed?.showDifferenceTable === 'boolean' ? parsed.showDifferenceTable : false,
    };
  } catch {
    return { ...DEFAULT_RADAR_UI_PREFS };
  }
}

export function saveRadarUiPreferences(prefs: RadarUiPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(RADAR_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota / private mode
  }
}

export function clearRadarUiPreferences(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(RADAR_PREFS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Resolves the axes to display on the radar polygon cleanly without ever inventing missing scores.
 * - `'evaluated'`: excludes dimensions that lack a finite score in ANY visible series (recalculating even spacing).
 * - `'all'` / `'custom'`: keeps all requested axes visible around the grid.
 */
export function resolveDisplayedAxes(
  templateMetrics: RadarDimensionScore[],
  requestedKeys: RadarDimensionKey[],
  visibleSeries: Array<{ id: string; name: string; metrics: RadarDimensionScore[] }>,
  missingMode: RadarMissingMode
): {
  displayedAxes: RadarDimensionScore[];
  excludedAxes: RadarDimensionScore[];
  incompatibleAxesWarning: boolean;
} {
  const requestedSet = new Set<string>(requestedKeys);
  const selectedMetrics = templateMetrics.filter((m) => requestedSet.has(m.key));

  // Verify whether all visible series share compatible dimension key sets
  const baseKeyStr = templateMetrics.map((m) => m.key).join('|');
  const incompatibleAxesWarning = visibleSeries.some((s) => {
    const kStr = s.metrics.map((m) => m.key).join('|');
    return kStr !== baseKeyStr;
  });

  if (missingMode !== 'evaluated') {
    return {
      displayedAxes: selectedMetrics,
      excludedAxes: [],
      incompatibleAxesWarning,
    };
  }

  const seriesMaps = visibleSeries.map((s) => new Map(s.metrics.map((m) => [m.key, m])));
  const displayedAxes: RadarDimensionScore[] = [];
  const excludedAxes: RadarDimensionScore[] = [];

  for (const m of selectedMetrics) {
    const allSeriesHaveScore =
      seriesMaps.length > 0 &&
      seriesMaps.every((map) => {
        const val = map.get(m.key)?.score;
        return val !== null && val !== undefined && Number.isFinite(val);
      });
    if (allSeriesHaveScore) {
      displayedAxes.push(m);
    } else {
      excludedAxes.push(m);
    }
  }

  return {
    displayedAxes,
    excludedAxes,
    incompatibleAxesWarning,
  };
}

/**
 * Computes `[minScale, maxScale]` and concentric grid ring values for standard or zoomed scales.
 */
export function resolveRadarScaleBounds(
  scaleMode: RadarScaleMode,
  zoomPreset: RadarZoomPreset,
  displayedAxes: RadarDimensionScore[],
  visibleSeries: Array<{ metrics: RadarDimensionScore[] }>
): { min: number; max: number; ticks: number[]; isZoomed: boolean } {
  if (scaleMode === 'standard') {
    return { min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100], isZoomed: false };
  }

  let minVal = 50;
  if (zoomPreset === '50-100') minVal = 50;
  else if (zoomPreset === '70-100') minVal = 70;
  else if (zoomPreset === '80-100') minVal = 80;
  else if (zoomPreset === '90-100') minVal = 90;
  else {
    // Auto-fit: pick clean 10-point floor cleanly below the lowest visible evaluated score (clamped [0, 90])
    const allScores: number[] = [];
    const allowedKeys = new Set(displayedAxes.map((a) => a.key));
    for (const s of visibleSeries) {
      for (const m of s.metrics) {
        if (allowedKeys.has(m.key) && m.score !== null && Number.isFinite(m.score)) {
          allScores.push(m.score);
        }
      }
    }
    if (allScores.length > 0) {
      const obsMin = Math.min(...allScores);
      minVal = Math.max(0, Math.min(90, Math.floor((obsMin - 5) / 10) * 10));
    } else {
      minVal = 50;
    }
  }

  // Ensure any point slightly below chosen zoom floor still stays clamped smoothly on screen (at min edge)
  const step = (100 - minVal) / 4;
  const ticks = [
    minVal,
    Math.round((minVal + step) * 10) / 10,
    Math.round((minVal + step * 2) * 10) / 10,
    Math.round((minVal + step * 3) * 10) / 10,
    100,
  ];
  return { min: minVal, max: 100, ticks, isZoomed: minVal > 0 };
}

export function normalizeScoreToRadiusRatio(score: number, minScale: number, maxScale: number): number {
  if (maxScale <= minScale) return 0;
  const clamped = Math.max(minScale, Math.min(maxScale, score));
  return (clamped - minScale) / (maxScale - minScale);
}

export function polarCoordinate(
  cx: number,
  cy: number,
  maxR: number,
  axisIdx: number,
  axisCount: number,
  radiusRatio: number
): { x: number; y: number } {
  const safeCount = Math.max(3, axisCount);
  const angle = -Math.PI / 2 + (axisIdx * 2 * Math.PI) / safeCount;
  return {
    x: cx + Math.cos(angle) * maxR * radiusRatio,
    y: cy + Math.sin(angle) * maxR * radiusRatio,
  };
}

export interface SeriesPolygonGeometry {
  pts: Array<{ idx: number; key: RadarDimensionKey; x: number; y: number; score: number }>;
  pathD: string;
  isClosedComplete: boolean;
}

/**
 * Builds SVG path geometry. In `'all'` mode with missing edges, draws separate contiguous open
 * strokes instead of spanning across missing vertices so missing axes never gain misleading fill.
 */
export function buildSeriesPolygonGeometry(
  displayedAxes: RadarDimensionScore[],
  seriesMetrics: RadarDimensionScore[],
  cx: number,
  cy: number,
  maxR: number,
  minScale: number,
  maxScale: number
): SeriesPolygonGeometry {
  const map = new Map(seriesMetrics.map((m) => [m.key, m]));
  const pts: SeriesPolygonGeometry['pts'] = [];
  const segGroups: Array<Array<{ x: number; y: number }>> = [];
  let currentSeg: Array<{ x: number; y: number }> = [];

  displayedAxes.forEach((axis, idx) => {
    const score = map.get(axis.key)?.score ?? null;
    if (score !== null && Number.isFinite(score)) {
      const ratio = normalizeScoreToRadiusRatio(score, minScale, maxScale);
      const pos = polarCoordinate(cx, cy, maxR, idx, displayedAxes.length, ratio);
      pts.push({ idx, key: axis.key, x: pos.x, y: pos.y, score });
      currentSeg.push(pos);
    } else {
      if (currentSeg.length > 0) {
        segGroups.push(currentSeg);
        currentSeg = [];
      }
    }
  });
  if (currentSeg.length > 0) segGroups.push(currentSeg);

  const isClosedComplete = pts.length === displayedAxes.length && displayedAxes.length >= 3;
  const pathD = isClosedComplete
    ? `${pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')} Z`
    : segGroups
        .filter((seg) => seg.length >= 2)
        .map((seg) => seg.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' '))
        .join(' ');

  return { pts, pathD, isClosedComplete };
}

/**
 * Serializes an SVG element into standalone valid SVG XML markup with explicit dimensions & background.
 */
export function serializeRadarSvg(svgEl: SVGSVGElement, isDarkTheme: boolean): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '960');
  clone.setAttribute('height', '780');
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', '0');
  bg.setAttribute('y', '0');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', isDarkTheme ? '#0f172a' : '#ffffff');
  clone.insertBefore(bg, clone.firstChild);
  return new XMLSerializer().serializeToString(clone);
}
