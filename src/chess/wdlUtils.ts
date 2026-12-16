import { WdlProbability } from '../types/chess';

export interface NormalizedWdlDisplay {
  valid: boolean;
  white: number;
  draw: number;
  black: number;
  formattedWhite: string;
  formattedDraw: string;
  formattedBlack: string;
  tripletLabel: string;
}

/**
 * Normalizes non-negative weights or WDL percentages at the requested decimal precision (0 or 1)
 * using Hamilton's largest-remainder allocation so displayed numbers strictly sum to 100 or 100.0.
 */
export function allocateWdlPercentages(
  weights: [number, number, number],
  precision: 0 | 1 = 0
): [number, number, number] | null {
  const safe = weights.map((v) => (Number.isFinite(v) && v > 0 ? v : 0)) as [number, number, number];
  const sum = safe[0] + safe[1] + safe[2];
  if (sum <= 0) return null;

  const scale = precision === 1 ? 10 : 1;
  const targetUnits = 100 * scale;

  const exactUnits = safe.map((v) => (v / sum) * targetUnits);
  const floors = exactUnits.map((v) => Math.floor(v));
  let remainder = targetUnits - (floors[0] + floors[1] + floors[2]);

  const order = exactUnits
    .map((v, idx) => ({ idx, frac: v - floors[idx], raw: safe[idx] }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : b.raw - a.raw));

  let k = 0;
  while (remainder > 0 && k < 3) {
    floors[order[k].idx] += 1;
    remainder -= 1;
    k += 1;
  }

  return [floors[0] / scale, floors[1] / scale, floors[2] / scale];
}

/**
 * Formats a WDLProbability into guaranteed 100%-exact display values without independent rounding drift
 * (prevents e.g. 6.8% + 92.6% + 0.6% -> 7/93/1 = 101%).
 */
export function formatWdlDisplay(
  wdl?: WdlProbability | null,
  precision: 0 | 1 = 0
): NormalizedWdlDisplay {
  if (!wdl || wdl.source === 'unavailable') {
    return {
      valid: false,
      white: 0,
      draw: 0,
      black: 0,
      formattedWhite: '—',
      formattedDraw: '—',
      formattedBlack: '—',
      tripletLabel: 'Unavailable',
    };
  }

  const rawWeights: [number, number, number] = [wdl.white, wdl.draw, wdl.black];
  const allocated = allocateWdlPercentages(rawWeights, precision);
  if (!allocated) {
    return {
      valid: false,
      white: 0,
      draw: 0,
      black: 0,
      formattedWhite: '—',
      formattedDraw: '—',
      formattedBlack: '—',
      tripletLabel: 'Unavailable',
    };
  }

  const fmt = (n: number) => (precision === 1 ? (Number.isInteger(n) ? `${n}` : n.toFixed(1)) : `${n}`);
  const formattedWhite = fmt(allocated[0]);
  const formattedDraw = fmt(allocated[1]);
  const formattedBlack = fmt(allocated[2]);

  return {
    valid: true,
    white: allocated[0],
    draw: allocated[1],
    black: allocated[2],
    formattedWhite,
    formattedDraw,
    formattedBlack,
    tripletLabel: `${formattedWhite}/${formattedDraw}/${formattedBlack}`,
  };
}
