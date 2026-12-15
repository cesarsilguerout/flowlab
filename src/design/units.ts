/** Display units. The solver is SI; US mode uses lbf and lbm with weight-based forms, never slugs. */
import { PATM } from '@/solver/types';

export type UnitSys = 'SI' | 'US';
export type Kind =
  | 'pressure' | 'velocity' | 'length' | 'diameter' | 'flow' | 'head' | 'density' | 'gamma' | 'tempC' | 'tempK'
  | 'area' | 'rough' | 'visc' | 'time' | 'percent' | 'ratio' | 'mach' | 'rpm' | 'massflow' | 'dpdx' | 'dvdx' | 're' | 'power' | 'volume';

type U = [scale: number, unit: string, digits: number, offset?: number];
const T: Record<Kind, Record<UnitSys, U>> = {
  pressure: { SI: [1e-3, 'kPa', 2], US: [1 / 6894.757, 'psi', 2] },
  velocity: { SI: [1, 'm/s', 2], US: [3.28084, 'ft/s', 2] },
  length: { SI: [1, 'm', 2], US: [3.28084, 'ft', 2] },
  head: { SI: [1, 'm', 2], US: [3.28084, 'ft', 2] },
  diameter: { SI: [1000, 'mm', 1], US: [39.3701, 'in', 2] },
  flow: { SI: [1000, 'L/s', 2], US: [15850.32, 'gpm', 1] },
  density: { SI: [1, 'kg/m³', 1], US: [0.06242796, 'lbm/ft³', 2] },
  gamma: { SI: [1e-3, 'kN/m³', 2], US: [0.006365880, 'lbf/ft³', 2] },
  tempC: { SI: [1, '°C', 0], US: [1.8, '°F', 0, 32] },
  tempK: { SI: [1, 'K', 0], US: [1.8, '°R', 0] },
  area: { SI: [1, 'm²', 2], US: [10.76391, 'ft²', 1] },
  rough: { SI: [1000, 'mm', 3], US: [39.3701, 'in', 4] },
  visc: { SI: [1000, 'mPa·s', 2], US: [0.6719690, 'lbm/ft·s', 5] },
  time: { SI: [1, 's', 1], US: [1, 's', 1] },
  percent: { SI: [100, '%', 0], US: [100, '%', 0] },
  ratio: { SI: [1, '', 3], US: [1, '', 3] },
  mach: { SI: [1, '', 2], US: [1, '', 2] },
  rpm: { SI: [1, 'rpm', 0], US: [1, 'rpm', 0] },
  massflow: { SI: [1, 'kg/s', 3], US: [2.204623, 'lbm/s', 3] },
  dpdx: { SI: [1e-3, 'kPa/m', 2], US: [1 / 22620.6, 'psi/ft', 3] },
  dvdx: { SI: [1, '1/s', 2], US: [1, '1/s', 2] },
  re: { SI: [1, '', 0], US: [1, '', 0] },
  power: { SI: [1, 'W', 1], US: [0.7375621, 'ft·lbf/s', 1] },
  volume: { SI: [1000, 'L', 1], US: [264.1721, 'gal', 1] },
};

export const toDisp = (v: number, k: Kind, u: UnitSys) => v * T[k][u][0] + (T[k][u][3] ?? 0);
export const fromDisp = (v: number, k: Kind, u: UnitSys) => (v - (T[k][u][3] ?? 0)) / T[k][u][0];
export const unitOf = (k: Kind, u: UnitSys) => T[k][u][1];
export const digitsOf = (k: Kind, u: UnitSys) => T[k][u][2];

export function fmtNum(v: number, digits: number): string {
  if (!Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  const d = a >= 1000 ? 0 : a >= 100 ? Math.min(digits, 1) : digits;
  const r = Number(v.toFixed(d));
  const s = (Object.is(r, -0) ? 0 : r).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  return s.replace('-', '−');
}
export const fmt = (v: number, k: Kind, u: UnitSys) => fmtNum(toDisp(v, k, u), digitsOf(k, u));
export const fmtU = (v: number, k: Kind, u: UnitSys) => `${fmt(v, k, u)}${unitOf(k, u) ? ' ' + unitOf(k, u) : ''}`;

/** Solver pressures are gauge. */
export const pShown = (gaugePa: number, abs: boolean) => (abs ? gaugePa + PATM : gaugePa);
