import { describe, expect, it } from 'vitest';
import {
  areaRatio, chokedMassFlow, criticalRatios, machFromArea, machFromP, pRatio, shockM2, shockP, shockP0, solveNozzle, tRatio,
} from './gas';
import { Simulation } from './simulation';
import { areaOf, diameterAt } from './network';
import { R_AIR } from './fluids';
import { edge, net, node } from './testkit';
import { C, CH, E, G, HD, N, PATM, STATIONS, edgeOff, nodeOff, stationOff } from './types';

const near = (v: number, ref: number, rel: number) => expect(Math.abs(v / ref - 1), `${v} vs ${ref}`).toBeLessThan(rel);
const At = areaOf(0.02);
const De = 0.02 * Math.SQRT2; // Ae/At = 2
const noz = edge('n', 'a', 'b', { kind: 'cdnozzle', L: 0.2, D1: 0.05, Dt: 0.02, D2: De });
const P0 = 5e5;
const T0 = 300;
const at = (ratio: number) => solveNozzle(noz, { P0, T0, Pb: ratio * P0 });

describe('compressible relations against NACA 1135 tables', () => {
  it('isentropic and area-Mach', () => {
    near(pRatio(1), 0.5283, 1e-4);
    near(tRatio(2), 0.5556, 1e-4);
    near(pRatio(2), 0.1278, 1e-3);
    near(areaRatio(2), 1.6875, 1e-5);
    near(machFromArea(2, false), 0.3059, 2e-4);
    near(machFromArea(2, true), 2.197, 2e-4);
  });

  it('inverts A/A* on both branches, including next to the throat', () => {
    for (const M of [1e-3, 0.05, 0.5, 0.99, 0.99999]) near(machFromArea(areaRatio(M), false), M, 1e-6);
    for (const M of [1.00001, 1.01, 1.5, 3, 8]) near(machFromArea(areaRatio(M), true), M, 1e-6);
    expect(machFromArea(1, true)).toBe(1);
  });

  it('normal shock', () => {
    near(shockP(2), 4.5, 1e-12);
    near(shockM2(2), 0.5774, 1e-4);
    near(shockP0(2), 0.7209, 1e-4);
    near(shockP0(1), 1, 1e-12);
  });
});

describe('nozzle regimes', () => {
  const cr = criticalRatios(2);

  it('critical back pressures for Ae/At = 2', () => {
    near(cr.choke, 0.9372, 2e-4);
    near(cr.exitShock, 0.5134, 1e-3);
    near(cr.design, 0.0939, 1e-3);
  });

  it('classifies every regime', () => {
    expect([1.1, 1, 0.97, 0.75, 0.3, cr.design, 0.05].map((r) => at(r).regime)).toEqual([0, 0, 1, 2, 3, 4, 5]);
    expect(at(1).mdot).toBe(0);
  });

  it('choked mass flow is constant and equals 0.0404 P0 At / sqrt(T0)', () => {
    const ref = at(0.9).mdot;
    near(ref, (0.040418 * P0 * At) / Math.sqrt(T0), 1e-4);
    for (const r of [0.93, 0.7, 0.52, 0.3, cr.design, 0.01]) expect(at(r).mdot).toBe(ref);
    expect(at(0.95).mdot).toBeLessThan(ref);
    near(at(cr.choke * 1.000001).mdot, ref, 1e-4);
    expect(chokedMassFlow(P0, T0, At)).toBe(ref);
  });

  it('subsonic exit conserves mass', () => {
    const n = at(0.96);
    const Me = machFromP(0.96);
    const T = T0 * tRatio(Me);
    near(n.mdot, ((0.96 * P0) / (R_AIR * T)) * Me * Math.sqrt(1.4 * R_AIR * T) * 2 * At, 1e-9);
  });

  it('shock position closes the mass balance and meets Pb, between the two limits', () => {
    for (const r of [0.93, 0.8, 0.65, 0.52]) {
      const n = at(r);
      const As = areaOf(diameterAt(noz, n.sShock));
      near(As / At, areaRatio(n.Ms), 1e-6);
      near(n.P02, P0 * shockP0(n.Ms), 1e-6);
      // Downstream: subsonic from M2 to the exit with the new sonic area.
      const Astar2 = As / areaRatio(shockM2(n.Ms));
      near(n.P02 * pRatio(machFromArea((2 * At) / Astar2, false)), r * P0, 1e-6);
    }
    expect(at(cr.exitShock * 1.0001).sShock).toBeGreaterThan(0.98);
    expect(at(cr.choke * 0.9999).sShock).toBeLessThan(0.45);
  });
});

describe('gas frames', () => {
  const spec = (Pb: number) => net(
    [node('a', 'plenum', 1), node('b', 'outlet', 1)], [noz], { fluid: 'air', gas: { P0, T0, Pb } });

  it.each([0.96, 0.7, 0.3, 0.0939, 0.05])('Pb/P0 = %d: mass flow is the same at every station', (r) => {
    const f = new Simulation(spec(r * P0)).frame();
    const so = stationOff(2, 1, 0);
    const mdot = f[HD.mdot];
    for (let i = 0; i < STATIONS; i++) {
      const c = (k: number) => f[so + i * CH + k];
      near(c(C.rho) * c(C.V) * areaOf(c(C.D)), mdot, 2e-5);
      near(c(C.P) + PATM, c(C.rho) * R_AIR * c(C.T), 1e-5);
      near(c(C.T) * (1 + 0.2 * c(C.M) ** 2), T0, 1e-5);
      near(c(C.HGL), c(C.z) + c(C.P) / (c(C.rho) * G), 1e-4);
      near(c(C.H) - c(C.HGL), c(C.V) ** 2 / (2 * G), 2e-3);
    }
    const eo = edgeOff(2, 0);
    near(f[eo + E.V], f[eo + E.Q] / At, 1e-5);
    if (r < 0.9) near(f[eo + E.V], Math.sqrt(1.4 * R_AIR * (T0 / 1.2)), 1e-5);
    near(f[nodeOff(0) + N.p], P0 - PATM, 1e-5);
    near(f[so + (STATIONS - 1) * CH + C.P] + PATM, r > 0.6 ? r * P0 : criticalRatios(2).design * P0, 1e-4);
  });

  it('no flow when Pb >= P0, and back pressure eases through the regimes', () => {
    const sim = new Simulation(spec(P0));
    let f = sim.frame();
    expect([f[HD.gasRegime], f[HD.mdot], f[edgeOff(2, 0) + E.Q]]).toEqual([0, 0, 0]);
    expect(f.every(Number.isFinite)).toBe(true);
    sim.update(spec(0.05 * P0));
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) { sim.ease(1 / 120); sim.step(1 / 120); f = sim.frame(); seen.add(f[HD.gasRegime]); }
    expect([...seen]).toEqual([1, 2, 3, 4, 5]);
    expect(sim.easing).toBe(false);
  });
});
