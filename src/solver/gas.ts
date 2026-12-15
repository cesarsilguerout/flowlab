/**
 * Quasi-1D flow of air through a converging-diverging nozzle fed by a plenum:
 * isentropic except across a single normal shock. No wall friction, adiabatic.
 */
import { C, CH, E, EDGE_STRIDE, G, GAS_REGIMES, PATM, STATIONS, type EdgeSpec, type GasSpec } from './types';
import { turbFrac } from './friction';
import { muAir, R_AIR } from './fluids';
import { areaOf, diameterAt, minDiameter, THROAT_S } from './network';
import { fillGradients } from './sample';

export const GAMMA = 1.4;
const g1 = GAMMA - 1;
const gp = GAMMA + 1;
/** |Pb/Pdesign - 1| below this counts as perfectly expanded. */
export const PERFECT_BAND = 0.02;
export type GasRegime = 0 | 1 | 2 | 3 | 4 | 5;
export const regimeName = (r: number) => GAS_REGIMES[r];

/** T/T0 at Mach M. */
export const tRatio = (M: number) => 1 / (1 + (g1 / 2) * M * M);
/** p/p0 at Mach M. */
export const pRatio = (M: number) => tRatio(M) ** (GAMMA / g1);
/** A/A* at Mach M. */
export const areaRatio = (M: number) => ((2 / gp) * (1 + (g1 / 2) * M * M)) ** (gp / (2 * g1)) / M;

/** Mach number from p/p0 (subsonic or supersonic). */
export const machFromP = (pr: number) => Math.sqrt(Math.max(0, (2 / g1) * (pr ** (-g1 / GAMMA) - 1)));

/** Invert A/A* on the chosen branch. Safeguarded Newton on ln(A/A*). */
export function machFromArea(ar: number, supersonic: boolean): number {
  if (!(ar > 1)) return 1;
  if (ar === Infinity) return supersonic ? Infinity : 0;
  const target = Math.log(ar);
  let lo = supersonic ? 1 : 0;
  let hi = supersonic ? 1 + Math.max(4, 6 * ar) : 1;
  // Near the throat ln(A/A*) ≈ (M-1)²·2/(γ+1); far away use the asymptotes.
  const near = Math.sqrt((target * gp) / 2);
  let M = supersonic ? 1 + near : Math.max(1 - near, 0.5 / ar);
  for (let i = 0; i < 60; i++) {
    const f = Math.log(areaRatio(M)) - target;
    if (f > 0 === supersonic) hi = M; else lo = M;
    const df = (M * M - 1) / (M * (1 + (g1 / 2) * M * M));
    let next = M - f / df;
    if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
    if (Math.abs(next - M) < 1e-14 * M) return next;
    M = next;
  }
  return M;
}

/** Static pressure ratio p2/p1 across a normal shock. */
export const shockP = (M1: number) => 1 + ((2 * GAMMA) / gp) * (M1 * M1 - 1);
/** Mach number behind a normal shock. */
export const shockM2 = (M1: number) => Math.sqrt((1 + (g1 / 2) * M1 * M1) / (GAMMA * M1 * M1 - g1 / 2));
/** Stagnation pressure ratio p02/p01 across a normal shock. */
export const shockP0 = (M1: number) =>
  ((gp * M1 * M1) / (g1 * M1 * M1 + 2)) ** (GAMMA / g1) * (gp / (2 * GAMMA * M1 * M1 - g1)) ** (1 / g1);

/** Choked mass flow, kg/s. */
export const chokedMassFlow = (P0: number, T0: number, At: number) =>
  At * P0 * Math.sqrt(GAMMA / (R_AIR * T0)) * (2 / gp) ** (gp / (2 * g1));

/** Back pressures (as Pb/P0) that separate the regimes, for exit area ratio Ae/At. */
export function criticalRatios(AeAt: number) {
  const Msup = machFromArea(AeAt, true);
  const design = pRatio(Msup);
  return {
    /** Above: subsonic everywhere. Below: choked. */
    choke: pRatio(machFromArea(AeAt, false)),
    /** Normal shock standing in the exit plane. */
    exitShock: design * shockP(Msup),
    /** Isentropic supersonic exit pressure. */
    design,
    Mdesign: Msup,
  };
}

export interface NozzleSolution {
  regime: GasRegime;
  /** kg/s */
  mdot: number;
  /** Exit-plane Mach number and static pressure (Pa abs). */
  Me: number;
  pe: number;
  /** Stagnation pressure after the shock (= P0 without one), Pa. */
  P02: number;
  /** Mach number just before the shock, 0 without one. */
  Ms: number;
  /** Station s of the shock (2 = none). */
  sShock: number;
  /** Sonic area up- and downstream of the shock, m². */
  Astar: number;
  Astar2: number;
}

export function solveNozzle(e: EdgeSpec, gas: GasSpec): NozzleSolution {
  const { P0, T0, Pb } = gas;
  const At = areaOf(minDiameter(e));
  const Ae = areaOf(e.D2);
  const none = { P02: P0, Ms: 0, sShock: 2 };
  if (!(Pb < P0)) return { regime: 0, mdot: 0, Me: 0, pe: Math.max(Pb, 0), Astar: 0, Astar2: 0, ...none };
  const ar = Ae / At;
  const cr = criticalRatios(ar);
  const b = Pb / P0;
  if (b > cr.choke) {
    const Me = machFromP(b);
    const Astar = Ae / areaRatio(Me);
    return { regime: 1, mdot: chokedMassFlow(P0, T0, Astar), Me, pe: Pb, Astar, Astar2: Astar, ...none };
  }
  const mdot = chokedMassFlow(P0, T0, At);
  if (b > cr.exitShock) {
    // Conservation of p0·A* gives the exit Mach number directly.
    const k = (At / (b * Ae)) ** 2 * (2 / g1) * (2 / gp) ** (gp / g1);
    const Me = Math.sqrt(-1 / g1 + Math.sqrt(1 / (g1 * g1) + k));
    const P02 = Pb / pRatio(Me);
    const loss = P02 / P0;
    let lo = 1;
    let hi = cr.Mdesign;
    for (let i = 0; i < 60; i++) {
      const m = 0.5 * (lo + hi);
      if (shockP0(m) > loss) lo = m; else hi = m;
    }
    const Ms = 0.5 * (lo + hi);
    const As = At * areaRatio(Ms);
    let a = THROAT_S;
    let c = 1;
    for (let i = 0; i < 50; i++) {
      const m = 0.5 * (a + c);
      if (areaOf(diameterAt(e, m)) < As) a = m; else c = m;
    }
    return { regime: 2, mdot, Me, pe: Pb, P02, Ms, sShock: 0.5 * (a + c), Astar: At, Astar2: (At * P0) / P02 };
  }
  const off = b / cr.design - 1;
  return {
    regime: Math.abs(off) < PERFECT_BAND ? 4 : off > 0 ? 3 : 5,
    mdot, Me: cr.Mdesign, pe: cr.design * P0, Astar: At, Astar2: At, ...none,
  };
}

/** Local Mach number at station s. */
export function nozzleMach(e: EdgeSpec, n: NozzleSolution, s: number): number {
  if (n.regime === 0) return 0;
  const A = areaOf(diameterAt(e, s));
  if (s > n.sShock) return machFromArea(A / n.Astar2, false);
  return machFromArea(A / n.Astar, n.regime > 1 && s > THROAT_S);
}

/** Write the nozzle edge into a frame. z: station elevations from zo. Same layout as sampleEdge. */
export function sampleNozzle(
  e: EdgeSpec, gas: GasSpec, n: NozzleSolution, z: Float64Array, zo: number,
  out: Float32Array | Float64Array, eo: number, so: number,
) {
  const { P0, T0 } = gas;
  let minP = Infinity;
  let minS = 0;
  for (let i = 0; i < STATIONS; i++) {
    const s = i / (STATIONS - 1);
    const D = diameterAt(e, s);
    const M = nozzleMach(e, n, s);
    const p0 = s > n.sShock ? n.P02 : P0;
    const p = p0 * pRatio(M);
    const T = T0 * tRatio(M);
    const rho = p / (R_AIR * T);
    const V = M * Math.sqrt(GAMMA * R_AIR * T);
    const P = p - PATM;
    const hp = P / (rho * G);
    const hv = (V * V) / (2 * G);
    const Re = (rho * V * D) / muAir(T);
    const zi = z[zo + i];
    const o = so + i * CH;
    if (P < minP) { minP = P; minS = s; }
    out[o + C.s] = s;
    out[o + C.z] = zi;
    out[o + C.P] = P;
    out[o + C.V] = V;
    out[o + C.rho] = rho;
    out[o + C.Re] = Re;
    out[o + C.turb] = turbFrac(Re);
    out[o + C.D] = D;
    out[o + C.hp] = hp;
    out[o + C.hv] = hv;
    out[o + C.HGL] = zi + hp;
    out[o + C.H] = zi + hp + hv;
    out[o + C.M] = M;
    out[o + C.T] = T;
  }
  fillGradients(out, so, e.L);

  const Mt = nozzleMach(e, n, THROAT_S);
  const Tt = T0 * tRatio(Mt);
  const rt = (P0 * pRatio(Mt)) / (R_AIR * Tt);
  const Dt = minDiameter(e);
  const Vt = n.mdot / (rt * areaOf(Dt));
  const Re = (rt * Vt * Dt) / muAir(Tt);
  for (let i = 0; i < EDGE_STRIDE; i++) out[eo + i] = 0;
  out[eo + E.Q] = n.mdot / rt;
  out[eo + E.V] = Vt;
  out[eo + E.Re] = Re;
  // Stagnation-pressure loss of the shock as head of plenum air.
  out[eo + E.hL] = out[eo + E.hMinor] = ((P0 - n.P02) * R_AIR * T0) / (P0 * G);
  out[eo + E.opening] = 1;
  out[eo + E.D1] = e.D1;
  out[eo + E.D2] = e.D2;
  out[eo + E.L] = e.L;
  out[eo + E.minP] = minP;
  out[eo + E.minS] = minS;
  out[eo + E.turb] = turbFrac(Re);
  out[eo + E.Dt] = e.Dt ?? Dt;
  out[eo + E.eps] = e.eps;
}
