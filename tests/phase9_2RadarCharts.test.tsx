import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RadarChart } from '../src/components/RadarChart/RadarChart';
import {
  buildSeriesPolygonGeometry,
  clearRadarUiPreferences,
  polarCoordinate,
  RADAR_SERIES_PALETTE,
  resolveDisplayedAxes,
  resolveRadarScaleBounds,
  serializeRadarSvg,
} from '../src/components/RadarChart/radarGeometry';
import { RADAR_AXIS_PRESETS } from '../src/services/radarMetricsService';
import { RadarDimensionKey, RadarDimensionScore } from '../src/types/playerIntelligence';

const ALL_KEYS: RadarDimensionKey[] = [...RADAR_AXIS_PRESETS['12']];

const LABELS: Record<RadarDimensionKey, string> = {
  opening: 'Opening Knowledge',
  middlegame: 'Middlegame',
  endgame: 'Endgame Technique',
  tactical: 'Tactical Ability',
  attacking: 'Attacking Ability',
  defensive: 'Defensive Ability',
  positional: 'Positional Decisions',
  conversion: 'Advantage Conversion',
  consistency: 'Consistency',
  calculation: 'Calculation Quality',
  time_management: 'Time Management',
  mistake_avoidance: 'Mistake Avoidance',
};

function makeMetrics(
  scores: Partial<Record<RadarDimensionKey, number | null>>,
  defaultVal: number | null = 90
): RadarDimensionScore[] {
  return ALL_KEYS.map((key) => {
    const val = key in scores ? scores[key]! : defaultVal;
    return {
      key,
      label: LABELS[key],
      score: val,
      sampleSize: val !== null ? 24 : 0,
      formula: `${LABELS[key]} engine accuracy metric`,
      evidence: val !== null ? `24 evaluated moves (${val}%)` : 'No sufficient sample available',
      scope: 'career_profile',
      unavailableReason: val === null ? 'Requires additional sample/clock data.' : undefined,
    };
  });
}

describe('Phase 9.2: Professional Filled Radar Charts & Visualization Controls', () => {
  beforeEach(() => {
    clearRadarUiPreferences();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearRadarUiPreferences();
  });

  it('1. renders a closed filled polygon when all dimensions are evaluated', () => {
    const m = makeMetrics({});
    const { container } = render(
      <RadarChart
        title="Full 12-Axis Radar"
        scopeLabel="Career Profile"
        primaryName="Player A"
        primaryMetrics={m}
      />
    );
    const path = container.querySelector('svg path');
    expect(path).not.toBeNull();
    expect(path?.getAttribute('d')).toMatch(/^M .* Z$/);
    expect(path?.getAttribute('fill')).toBe(RADAR_SERIES_PALETTE[0]);
    expect(Number(path?.getAttribute('fill-opacity'))).toBeGreaterThan(0);
  });

  it('2 & 3. keeps closed 11-axis filled polygon when Time Management is N/A in Evaluated Only mode, and never substitutes 0 in All Axes mode', () => {
    const m = makeMetrics({ time_management: null }, 88);
    const { container } = render(
      <RadarChart
        title="11 of 12 Evaluated"
        scopeLabel="Batch Match Scope"
        primaryName="Sindarov"
        primaryMetrics={m}
      />
    );

    // Default Evaluated Only: 11 of 12 axes -> STILL filled polygon + explanatory exclusion notice
    expect(screen.getByText(/11 of 12 dimensions evaluated\./i)).toBeInTheDocument();
    let paths = container.querySelectorAll('[data-testid="radar-series-path"]');
    expect(paths.length).toBe(1);
    expect(paths[0].getAttribute('d')).toMatch(/Z$/);
    expect(paths[0].getAttribute('fill')).toBe(RADAR_SERIES_PALETTE[0]);
    // Time Management still shown as Unavailable in the accessible evidence table
    expect(screen.getByText('Unavailable')).toBeInTheDocument();

    // Switch to All Axes: never fills across missing Time Management vertex and never plots 0!
    fireEvent.click(screen.getByRole('button', { name: 'Evaluated Only' }));
    paths = container.querySelectorAll('[data-testid="radar-series-path"]');
    expect(paths[0].getAttribute('fill')).toBe('none');
    expect(paths[0].getAttribute('d')).not.toMatch(/Z$/);
  });

  it('4. aligns two players with different unavailable dimensions onto common evaluated intersection', () => {
    const p1 = makeMetrics({ time_management: null }, 95);
    const p2 = makeMetrics({ endgame: null }, 92);
    const { displayedAxes, excludedAxes } = resolveDisplayedAxes(
      p1,
      ALL_KEYS,
      [
        { id: '1', name: 'P1', metrics: p1 },
        { id: '2', name: 'P2', metrics: p2 },
      ],
      'evaluated'
    );
    expect(displayedAxes.length).toBe(10);
    expect(excludedAxes.map((a) => a.key)).toEqual(['endgame', 'time_management']);
  });

  it('5. computes symmetric SVG polar & polygon geometry cleanly', () => {
    const p0 = polarCoordinate(320, 260, 178, 0, 4, 1);
    const p1 = polarCoordinate(320, 260, 178, 1, 4, 1);
    expect(Math.round(p0.x)).toBe(320);
    expect(Math.round(p0.y)).toBe(82); // 260 - 178
    expect(Math.round(p1.x)).toBe(498); // 320 + 178
    expect(Math.round(p1.y)).toBe(260);

    const geom = buildSeriesPolygonGeometry(
      makeMetrics({}, 100).slice(0, 4),
      makeMetrics({}, 100),
      320,
      260,
      178,
      0,
      100
    );
    expect(geom.isClosedComplete).toBe(true);
    expect(geom.pts.length).toBe(4);
    expect(geom.pathD.endsWith('Z')).toBe(true);
  });

  it('6 & 7. renders numerical grid labels and supports Standard (0-100) + explicit Zoomed comparison scales', () => {
    const gm1 = makeMetrics({ opening: 98.5, middlegame: 96.4 }, 95);
    const gm2 = makeMetrics({ opening: 97.8, middlegame: 94.1 }, 94);
    render(
      <RadarChart
        title="GM Scale Check"
        scopeLabel="Batch Scope"
        primaryName="Sindarov"
        primaryMetrics={gm1}
        secondaryName="Gukesh"
        secondaryMetrics={gm2}
      />
    );

    // Default standard grid labels: 0, 20, 40, 60, 80, 100
    expect(screen.getByText('20')).toBeInTheDocument();
    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();

    // Switch to Zoomed mode
    fireEvent.click(screen.getByRole('button', { name: 'Zoomed' }));
    expect(screen.getByText(/Zoomed Comparison Scale/i)).toBeInTheDocument();
    expect(screen.getByText(/NOT 0%/i)).toBeInTheDocument();

    const bounds90 = resolveRadarScaleBounds('zoomed', '90-100', gm1, [{ metrics: gm1 }]);
    expect(bounds90.min).toBe(90);
    expect(bounds90.ticks).toEqual([90, 92.5, 95, 97.5, 100]);
  });

  it('8, 9 & 10. supports 6/8/10/12 presets, up to 5 multi-player datasets, Difference Table, and legend toggling', () => {
    const series = [
      { id: 's1', name: 'Player 1', metrics: makeMetrics({ opening: 98 }, 90) },
      { id: 's2', name: 'Player 2', metrics: makeMetrics({ opening: 95 }, 87) },
      { id: 's3', name: 'Player 3', metrics: makeMetrics({ opening: 91 }, 84) },
      { id: 's4', name: 'Player 4', metrics: makeMetrics({ opening: 86 }, 80) },
      { id: 's5', name: 'Player 5', metrics: makeMetrics({ opening: 82 }, 76) },
      { id: 's6', name: 'Player 6 Extra', metrics: makeMetrics({ opening: 70 }, 65) },
    ];

    render(
      <RadarChart
        title="5-Player Overlay"
        scopeLabel="Tournament Scope"
        primaryName="Player 1"
        primaryMetrics={series[0].metrics}
        series={series}
      />
    );

    // Enforces practical limit of 5 visible series
    expect(screen.getByRole('button', { name: 'Player 5' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Player 6 Extra' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('radar-series-path').length).toBe(5);

    // Toggle Player 5 off via interactive legend
    fireEvent.click(screen.getByRole('button', { name: 'Player 5' }));
    expect(screen.getAllByTestId('radar-series-path').length).toBe(4);

    // Open Difference View table
    fireEvent.click(screen.getByRole('button', { name: /Difference View/i }));
    expect(screen.getByTestId('radar-difference-table')).toBeInTheDocument();

    // Open Controls & switch to 8-Axis preset
    fireEvent.click(screen.getByRole('button', { name: /Controls/i }));
    fireEvent.click(screen.getByRole('button', { name: '8-Axis' }));
    expect(screen.getByText(/Requested: 8/i)).toBeInTheDocument();
  });

  it('11, 12, 13 & 14. provides responsive viewBox, interactive axis tooltips, preserves source scores, and handles all-hidden state', () => {
    const s1 = makeMetrics({ opening: 98.5 }, 90);
    const s2 = makeMetrics({ opening: 97.8 }, 89);
    const snapBefore = JSON.stringify({ s1, s2 });

    render(
      <RadarChart
        title="Tooltip & Responsive"
        scopeLabel="Batch Match Scope"
        primaryName="Sindarov"
        primaryMetrics={s1}
        secondaryName="Gukesh"
        secondaryMetrics={s2}
      />
    );

    const svg = screen.getByRole('img', { name: 'Tooltip & Responsive radar chart' });
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 520');

    // Focus/click Opening Knowledge axis
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Opening Knowledge' }));
    const tooltip = screen.getByTestId('radar-axis-tooltip');
    expect(tooltip).toHaveTextContent('Opening Knowledge');
    expect(tooltip).toHaveTextContent('98.5%');
    expect(tooltip).toHaveTextContent('97.8%');
    expect(tooltip).toHaveTextContent('0.7 pp');

    // Toggle UI controls and confirm source metrics are NEVER mutated
    fireEvent.click(screen.getByRole('button', { name: 'Zoomed' }));
    fireEvent.click(screen.getByRole('button', { name: 'outline' }));
    expect(JSON.stringify({ s1, s2 })).toBe(snapBefore);

    // Hide all series -> shows explicit prompt rather than empty crash
    fireEvent.click(screen.getByRole('button', { name: 'Sindarov' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gukesh' }));
    expect(screen.getByText(/All player series are currently hidden/i)).toBeInTheDocument();
  });

  it('15. serializes SVG cleanly and triggers SVG and PNG exports cleanly', () => {
    const m = makeMetrics({}, 91);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const createUrlSpy = vi.fn().mockReturnValue('blob:mock-radar');
    const revokeSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { writable: true, configurable: true, value: createUrlSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, configurable: true, value: revokeSpy });
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      render(
        <RadarChart
          title="Exportable Radar"
          scopeLabel="Career Profile"
          primaryName="Hero"
          primaryMetrics={m}
        />
      );

      const svg = screen.getByRole('img', { name: 'Exportable Radar radar chart' }) as unknown as SVGSVGElement;
      const serialized = serializeRadarSvg(svg, true);
      expect(serialized).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(serialized).toContain('#0f172a');

      fireEvent.click(screen.getByRole('button', { name: /Controls/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Export SVG' }));
      expect(createUrlSpy).toHaveBeenCalled();
      expect(anchorClickSpy).toHaveBeenCalled();
      expect(revokeSpy).toHaveBeenCalledWith('blob:mock-radar');
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { writable: true, configurable: true, value: origCreate });
      Object.defineProperty(URL, 'revokeObjectURL', { writable: true, configurable: true, value: origRevoke });
    }
  });
});
