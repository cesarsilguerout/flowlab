import { describe, expect, it } from 'vitest';
import { FLUIDS, fluidProps } from './fluids';
import { fRe, frictionFactor, frictionSlope, phiOut, swameeJain, turbFrac } from './friction';
import { G, type FluidId } from './types';

const near = (v: number, ref: number, rel: number) => expect(Math.abs(v / ref - 1), `${v} vs ${ref}`).toBeLessThan(rel);

describe('fluid properties against handbook values', () => {
  it.each<[FluidId, number, number, number, number]>([
    // id, °C, rho, mu, relative tolerance on mu
    ['water', 0, 999.84, 1.792e-3, 0.01],
    ['water', 20, 998.21, 1.0016e-3, 0.01],
    ['water', 60, 983.2, 0.466e-3, 0.01],
    ['water', 90, 965.3, 0.3145e-3, 0.01],
    ['seawater', 20, 1024.8, 1.077e-3, 0.01],
    ['glycol', 20, 1073.4, 3.94e-3, 0.03],
    ['oil', 40, 878.4, 878.4 * 100e-6, 0.01],
    ['oil', 100, 840.6, 840.6 * 11.2e-6, 0.01],
    ['oil', 20, 891, 0.29, 0.15],
    ['glycerin', 20, 1263.9, 1.41, 0.02],
    ['mercury', 20, 13546, 1.55e-3, 0.02],
    ['air', 20, 1.204, 1.82e-5, 0.01],
  ])('%s at %d °C', (id, t, rho, mu, tol) => {
    const p = fluidProps(id, t);
    near(p.rho, rho, 0.002);
    near(p.mu, mu, tol);
  });

  it('water vapour pressure', () => {
    near(fluidProps('water', 20).Pvap, 2339, 0.002);
    near(fluidProps('water', 60).Pvap, 19946, 0.002);
    near(fluidProps('water', 90).Pvap, 70182, 0.002);
    expect(fluidProps('air', 20).Pvap).toBe(0);
  });

  it('is finite and monotone over each range, and clamps outside it', () => {
    for (const id of Object.keys(FLUIDS) as FluidId[]) {
      const { tMin, tMax, tint } = FLUIDS[id];
      expect(tint).toMatch(/^#[0-9a-f]{6}$/);
      let last = fluidProps(id, tMin);
      for (let t = tMin + 1; t <= tMax; t++) {
        const p = fluidProps(id, t);
        expect(p.rho).toBeGreaterThan(0);
        expect(p.mu > last.mu, `${id} ${t}`).toBe(id === 'air');
        expect(p.Pvap).toBeGreaterThanOrEqual(last.Pvap);
        last = p;
      }
      expect(fluidProps(id, tMax + 50)).toEqual(fluidProps(id, tMax));
    }
  });
});

describe('friction factor', () => {
  it('is 64/Re when laminar', () => {
    for (const Re of [1e-3, 1, 500, 2299]) near(frictionFactor(Re, 0.01), 64 / Re, 1e-12);
  });

  it('matches a hand-evaluated Swamee-Jain point', () => {
    // Re 1e5, eps/D 1e-4: 2.7027e-5 + 5.74/31622.8 = 2.08542e-4, log10 = -3.68081, f = 0.25/13.5484
    near(frictionFactor(1e5, 1e-4), 0.018452, 1e-4);
  });

  it('stays within 3 % of Colebrook-White', () => {
    for (const Re of [5e3, 1e4, 1e5, 1e6, 1e8]) {
      for (const rr of [1e-6, 1e-4, 1e-2]) {
        let x = 7;
        for (let i = 0; i < 60; i++) x = -2 * Math.log10(rr / 3.7 + (2.51 * x) / Re);
        near(swameeJain(Re, rr), 1 / (x * x), 0.03);
      }
    }
  });

  it('is C1 through the transition and the analytic slope is right', () => {
    const phi = (Re: number) => { fRe(Re, 1e-3); return phiOut.phi; };
    for (const Re of [2300, 2301, 2700, 3400, 3999, 4000, 4001, 2e4, 1e6]) {
      const d = Re * 1e-6;
      const left = (phi(Re) - phi(Re - d)) / d;
      const right = (phi(Re + d) - phi(Re)) / d;
      fRe(Re, 1e-3);
      const s = phiOut.dphi;
      expect(Math.abs(left - right)).toBeLessThan(1e-3);
      expect(Math.abs(s - (left + right) / 2)).toBeLessThan(1e-4);
    }
    expect([turbFrac(2300), turbFrac(3150), turbFrac(4000)]).toEqual([0, 0.5, 1]);
  });

  it('gives a loss linear in V near zero, odd in V, and monotone', () => {
    const s = (V: number) => frictionSlope(V, 0.1, 1e-4, 998, 1e-3);
    expect(s(0)).toBe(0);
    near(s(1e-8) / 1e-8, (32 * 1e-3) / (998 * G * 0.01), 1e-9);
    expect(s(-0.7)).toBe(-s(0.7));
    let last = 0;
    for (let V = 1e-4; V < 1; V *= 1.01) { const x = s(V); expect(x).toBeGreaterThan(last); last = x; }
  });
});
