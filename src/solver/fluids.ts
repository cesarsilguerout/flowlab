/**
 * Fluid properties at atmospheric pressure. SI units, temperature in °C.
 * Temperatures outside a fluid's tMin..tMax are clamped to that range.
 */
import { PATM, type FluidId } from './types';

export interface FluidProps {
  /** Density, kg/m³. */
  rho: number;
  /** Dynamic viscosity, Pa·s. */
  mu: number;
  /** Vapour pressure, Pa absolute (0 for air). */
  Pvap: number;
}

export interface FluidInfo {
  label: string;
  /** °C */
  tMin: number;
  /** °C */
  tMax: number;
  /** '#rrggbb' */
  tint: string;
}

export const FLUIDS: Record<FluidId, FluidInfo> = {
  water: { label: 'Water', tMin: 0, tMax: 95, tint: '#4aa8e0' },
  seawater: { label: 'Seawater', tMin: 0, tMax: 95, tint: '#2f8fa8' },
  glycol: { label: 'Glycol-water 50/50', tMin: -20, tMax: 100, tint: '#5fc48a' },
  oil: { label: 'SAE 30 oil', tMin: 0, tMax: 100, tint: '#d19a2e' },
  glycerin: { label: 'Glycerin', tMin: 0, tMax: 100, tint: '#e6d9b8' },
  mercury: { label: 'Mercury', tMin: 0, tMax: 100, tint: '#b9bec6' },
  air: { label: 'Air', tMin: -20, tMax: 100, tint: '#cfe3f2' },
};

const K0 = 273.15;
export const R_AIR = 287.05;

/** Kell (1975), air-free water at 1 atm. */
const rhoWater = (t: number) =>
  (999.83952 + t * (16.945176 + t * (-7.9870401e-3 + t * (-46.170461e-6 + t * (105.56302e-9 - t * 280.54253e-12))))) /
  (1 + 16.87985e-3 * t);

/** IAPWS (2008) correlation for liquid water at 0.1 MPa, about 1 %. */
const muWater = (t: number) => {
  const x = (t + K0) / 300;
  return 1e-6 * (280.68 * x ** -1.9 + 511.45 * x ** -7.7 + 61.131 * x ** -19.6 + 0.45903 * x ** -40);
};

/** Wagner & Pruss saturation line. */
const pvWater = (t: number) => {
  const T = t + K0;
  const q = 1 - T / 647.096;
  return 22.064e6 * Math.exp((647.096 / T) * (
    -7.85951783 * q + 1.84408259 * q ** 1.5 - 11.7866497 * q ** 3 +
    22.6807411 * q ** 3.5 - 15.9618719 * q ** 4 + 1.80122502 * q ** 7.5));
};

/** Sutherland's law for air, T in K. */
export const muAir = (T: number) => 1.716e-5 * (T / K0) ** 1.5 * (K0 + 110.4) / (T + 110.4);

/** Seawater salinity, kg/kg. */
const SAL = 0.035;

/** SAE 30: Walther (ASTM D341) line through 100 cSt at 40 °C and 11.2 cSt at 100 °C. */
const walther = (cSt: number) => Math.log10(Math.log10(cSt + 0.7));
const OIL_B = (walther(100) - walther(11.2)) / (Math.log10(100 + K0) - Math.log10(40 + K0));
const OIL_A = walther(100) + OIL_B * Math.log10(40 + K0);

export function fluidProps(id: FluidId, tempC: number): FluidProps {
  const info = FLUIDS[id];
  const t = Math.min(info.tMax, Math.max(info.tMin, tempC));
  const T = t + K0;
  switch (id) {
    case 'water':
      return { rho: rhoWater(t), mu: muWater(t), Pvap: pvWater(t) };
    case 'seawater': {
      // Sharqawy, Lienhard & Zubair (2010), S = 35 g/kg.
      const rho = rhoWater(t) + SAL * (802 - 2.001 * t + 1.677e-2 * t * t - 3.06e-5 * t ** 3 - 1.613e-5 * SAL * t * t);
      const a = 1.541 + 1.998e-2 * t - 9.52e-5 * t * t;
      const b = 7.974 - 7.561e-2 * t + 4.724e-4 * t * t;
      return { rho, mu: muWater(t) * (1 + a * SAL + b * SAL * SAL), Pvap: pvWater(t) / (1 + 0.57357 * SAL / (1 - SAL)) };
    }
    case 'glycol':
      // 50 % ethylene glycol by volume: fits to ASHRAE tables. Raoult's law, water mole fraction 0.756.
      return {
        rho: 1081.08 - 0.338 * t - 0.00244 * t * t,
        mu: 1e-3 * Math.exp(-4.1724 + 991.2 / (t + 158.8)),
        Pvap: 0.756 * pvWater(t),
      };
    case 'oil': {
      const rho = 891 - 0.63 * (t - 20);
      const nu = 1e-6 * (10 ** (10 ** (OIL_A - OIL_B * Math.log10(T))) - 0.7);
      // Vapour pressure is an order-of-magnitude value; it never matters for cavitation.
      return { rho, mu: rho * nu, Pvap: 1e-3 * Math.exp(10825 * (1 / 293.15 - 1 / T)) };
    }
    case 'glycerin':
      // Cheng (2008), pure glycerol.
      return {
        rho: 1277 - 0.654 * t,
        mu: 12.1 * Math.exp(((t - 1233) * t) / (9900 + 70 * t)),
        Pvap: 133.3 * Math.exp(9900 * (1 / 398.65 - 1 / T)),
      };
    case 'mercury':
      return {
        rho: 13595.1 / (1 + 1.8182e-4 * t),
        mu: 0.5367e-3 * Math.exp(312.5 / T),
        Pvap: 10 ** (10.122 - 3190 / T),
      };
    case 'air':
      return { rho: PATM / (R_AIR * T), mu: muAir(T), Pvap: 0 };
  }
}
