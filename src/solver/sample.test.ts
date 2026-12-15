import { describe, expect, it } from 'vitest';
import { Simulation } from './simulation';
import { areaOf, diameterAt } from './network';
import { fluidProps } from './fluids';
import { swameeJain } from './friction';
import { edge, net, node } from './testkit';
import { C, CH, E, G, N, STATIONS, edgeOff, nodeOff, stationOff, type EdgeSpec, type NetSpec } from './types';

const near = (v: number, ref: number, rel: number) => expect(Math.abs(v / ref - 1), `${v} vs ${ref}`).toBeLessThan(rel);
const water = fluidProps('water', 20);
const LAST = STATIONS - 1;

function frameOf(spec: NetSpec) {
  const f = new Simulation(spec).frame();
  expect(f.every(Number.isFinite)).toBe(true);
  const nN = spec.nodes.length;
  const nE = spec.edges.length;
  return {
    st: (e: number, i: number, ch: number) => f[stationOff(nN, nE, e) + i * CH + ch],
    ed: (e: number, k: number) => f[edgeOff(nN, e) + k],
    nd: (n: number, k: number) => f[nodeOff(n) + k],
  };
}
const poly = (pts: [number, number][]) => Array.from({ length: STATIONS }, (_, i) => {
  const s = i / LAST;
  const k = Math.max(1, pts.findIndex((p) => p[0] >= s));
  const [a, b] = [pts[k - 1], pts[k]];
  return a[1] + ((b[1] - a[1]) * (s - a[0])) / (b[0] - a[0]);
});

describe('station profiles', () => {
  it('Hagen-Poiseuille gradient: dP/dx = -128 mu Q / (pi D^4) along a level pipe', () => {
    const s = net([node('a', 'reservoir', 0, { level: 2 }), node('b', 'reservoir', 0, { level: 1 })],
      [edge('p', 'a', 'b', { L: 6, D1: 0.02 })], { fluid: 'oil' });
    const f = frameOf(s);
    const mu = fluidProps('oil', 20).mu;
    const g = (-128 * mu * f.ed(0, E.Q)) / (Math.PI * 0.02 ** 4);
    for (const i of [0, 10, 63]) near(f.st(0, i, C.dPdx), g, 1e-3);
    near(f.st(0, LAST, C.P) - f.st(0, 0, C.P), g * 6, 1e-4);
    near(f.ed(0, E.f), 64 / f.ed(0, E.Re), 1e-5);
  });

  it('Venturi: throat pressure drop equals Bernoulli', () => {
    // Short and smooth, so friction is about 1 % of the drop; add it back from the reported heads.
    const v = edge('v', 'j', 'k', { kind: 'cdnozzle', L: 0.4, D1: 0.1, Dt: 0.05, D2: 0.1 });
    const s = net(
      [node('a', 'reservoir', 0, { level: 4 }), node('j', 'junction', 0), node('k', 'junction', 0), node('o', 'outlet', 0)],
      [edge('in', 'a', 'j', { D1: 0.1, K: 4 }), v, edge('out', 'k', 'o', { D1: 0.1 })]);
    const f = frameOf(s);
    const Q = f.ed(1, E.Q);
    let m = 0;
    for (let i = 0; i < STATIONS; i++) if (f.st(1, i, C.P) < f.st(1, m, C.P)) m = i;
    expect(Math.abs(m / LAST - 0.4)).toBeLessThan(0.02);
    const ideal = 0.5 * water.rho * Q * Q * (1 / areaOf(diameterAt(v, m / LAST)) ** 2 - 1 / areaOf(0.1) ** 2);
    const dP = f.st(1, 0, C.P) - f.st(1, m, C.P);
    near(dP, ideal, 0.03);
    near(dP - water.rho * G * (f.st(1, 0, C.H) - f.st(1, m, C.H)), ideal, 1e-4);
    near(f.ed(1, E.V), Q / areaOf(0.05), 1e-5);
  });

  it('meets the node heads, and H - hL + hPump closes on every edge, either direction', () => {
    for (const flip of [false, true]) {
      const e: EdgeSpec[] = [
        edge('p', 'a', 'j', { L: 8, eps: 1e-5, K: 0.5, kAt: [{ s: 0.25, K: 0.9 }, { s: 1, K: 0.3 }] }),
        edge('r', 'j', 'k', { kind: 'reducer', L: 0.5, D1: 0.05, D2: 0.03, K: 0.1 }),
        edge('v', 'k', 'm', { kind: 'valve', L: 0.3, D1: 0.03, opening: 0.5, Kopen: 0.2 }),
        edge('u', 'm', 'n', { kind: 'pump', L: 0.3, D1: 0.03, H0: 12, a: 1e5 }),
        edge('q', 'n', 'b', { L: 4, D1: 0.03 }),
      ];
      const lv = flip ? [1, 9] : [5, 1];
      if (flip) e.forEach((x) => { if (x.kind === 'pump') { x.kind = 'pipe'; x.K = 2; } });
      const s = net([node('a', 'reservoir', 0, { level: lv[0] }), node('b', 'reservoir', 0, { level: lv[1] }),
        ...['j', 'k', 'm', 'n'].map((i) => node(i, 'junction', 0.3))], e);
      const f = frameOf(s);
      expect(Math.sign(f.ed(0, E.Q))).toBe(flip ? -1 : 1);
      const at: Record<string, number> = { a: 0, b: 1, j: 2, k: 3, m: 4, n: 5 };
      e.forEach((x, i) => {
        const Q = f.ed(i, E.Q);
        let h0 = f.nd(at[x.from], N.H);
        let h1 = f.nd(at[x.to], N.H);
        if (flip && x.from === 'a') h0 += Q ** 2 / (2 * G * areaOf(x.D1) ** 2);
        if (!flip && x.to === 'b') h1 += Q ** 2 / (2 * G * areaOf(x.D2) ** 2);
        expect(Math.abs(f.st(i, 0, C.H) - h0)).toBeLessThan(2e-5);
        expect(Math.abs(f.st(i, LAST, C.H) - h1)).toBeLessThan(2e-5);
        const sg = flip ? -1 : 1;
        expect(Math.abs(f.st(i, 0, C.H) - sg * f.ed(i, E.hL) + f.ed(i, E.hPump) - f.st(i, LAST, C.H))).toBeLessThan(2e-5);
        near(f.ed(i, E.hFric) + f.ed(i, E.hMinor), f.ed(i, E.hL), 1e-5);
        for (let k = 0; k < STATIONS; k++) {
          const V = f.st(i, k, C.V);
          near(V, Q / areaOf(f.st(i, k, C.D)), 1e-5);
          const H = f.st(i, k, C.z) + f.st(i, k, C.P) / (water.rho * G) + V ** 2 / (2 * G);
          expect(Math.abs(H - f.st(i, k, C.H))).toBeLessThan(1e-5);
        }
      });
    }
  });

  it('outlet jets leave at P = 0 and keep their velocity', () => {
    const f = frameOf(net([node('a', 'reservoir', 2, { level: 1 }), node('o', 'outlet', 0.5)], [edge('p', 'a', 'o', { L: 3 })]));
    expect(Math.abs(f.st(0, LAST, C.P))).toBeLessThan(0.05);
    near(f.st(0, LAST, C.H) - 0.5, f.st(0, LAST, C.V) ** 2 / (2 * G), 1e-4);
    near(f.nd(1, N.qIn), f.ed(0, E.Q), 1e-9);
    near(f.nd(0, N.qIn), -f.ed(0, E.Q), 1e-9);
  });

  it('hydrostatic pressure at rest, each side of a shut valve', () => {
    const s = net([node('a', 'reservoir', 0, { level: 6 }), node('b', 'reservoir', 0, { level: 1 })],
      [edge('v', 'a', 'b', { kind: 'valve', opening: 0, z: new Array(STATIONS).fill(0.2) })]);
    const f = frameOf(s);
    expect(f.ed(0, E.Q)).toBe(0);
    near(f.st(0, 0, C.P), water.rho * G * 5.8, 1e-5);
    near(f.st(0, LAST, C.P), water.rho * G * 0.8, 1e-5);
    near(f.ed(0, E.hL), 5, 1e-6);
  });

  it('water standing below a raised open end has no suction above it', () => {
    const f = frameOf(net([node('a', 'reservoir', 0, { level: 1 }), node('o', 'outlet', 3)], [edge('p', 'a', 'o', { L: 3 })]));
    near(f.st(0, 0, C.P), water.rho * G, 1e-5);
    expect(f.st(0, 40, C.P)).toBe(0);
    expect(f.ed(0, E.minP)).toBeGreaterThanOrEqual(0);
  });
});

describe('siphon', () => {
  const D = 0.04;
  const L = 8;
  // Inlet 0.5 m above the tank floor, apex 3.5 m, outlet at -1 m.
  const z = poly([[0, 0.5], [0.4, 3.5], [1, -1]]);
  const siphon = (level: number) => net(
    [node('t', 'tank', 0, { level, area: 1, height: 3 }), node('o', 'outlet', -1)],
    [edge('p', 't', 'o', { L, D1: D, eps: 1e-5, K: 0.5, z })]);

  it('apex pressure follows the energy equation', () => {
    const f = frameOf(siphon(2));
    let V = 1;
    let fr = 0.02;
    for (let i = 0; i < 100; i++) {
      fr = swameeJain((water.rho * V * D) / water.mu, 1e-5 / D);
      V = Math.sqrt((2 * G * 3) / (1 + 0.5 + (fr * L) / D));
    }
    near(f.ed(0, E.Q), V * areaOf(D), 1e-5);
    const i = Math.round(0.4 * LAST);
    const s = i / LAST;
    const p = water.rho * G * (2 - z[i] - ((1 + s * (0.5 + (fr * L) / D)) * V * V) / (2 * G));
    expect(p).toBeLessThan(-1.5e4);
    near(f.st(0, i, C.P), p, 1e-4);
    near(f.ed(0, E.minP), f.st(0, i, C.P), 0.01);
    expect(Math.abs(f.ed(0, E.minS) - 0.4)).toBeLessThan(0.02);
  });

  it('breaks when the surface reaches the inlet and stays broken', () => {
    const sim = new Simulation(siphon(0.6));
    let q = sim.flow('p');
    expect(q).toBeGreaterThan(0);
    for (let i = 0; i < 120 * 120; i++) {
      sim.step(1 / 120);
      expect(sim.flow('p')).toBeLessThanOrEqual(q + 1e-9);
      q = sim.flow('p');
    }
    const f = sim.frame();
    const e = edgeOff(2, 0);
    expect([f[e + E.Q], f[e + E.V], f[e + E.dry], f[e + E.minP]]).toEqual([0, 0, 1, 0]);
    expect(f[stationOff(2, 1, 0) + 20 * CH + C.P]).toBe(0);
    expect(Math.abs(sim.level('t') - 0.5)).toBeLessThan(1e-4);
  });
});
