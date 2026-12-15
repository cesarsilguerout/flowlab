/** The presets behave as their hints promise, and each challenge can be won with the controls on screen. */
import { describe, expect, it } from 'vitest';
import { C, CH, E, HD, PATM, STATIONS, edgeOff, frameLength, stationOff, type NetSpec } from '@/solver/types';
import { Simulation } from '@/solver/simulation';
import { PRESETS, presetById } from './index';
import { applyEdit } from './edit';

function run(spec: NetSpec) {
  const nN = spec.nodes.length, nE = spec.edges.length;
  const sim = new Simulation(spec);
  sim.solve();
  const f = new Float32Array(frameLength(nN, nE));
  sim.writeFrame(f);
  const i = (id: string) => spec.edges.findIndex((e) => e.id === id);
  return { f, sim, edge: (id: string, k: number) => f[edgeOff(nN, i(id)) + k], st: (id: string, k: number, c: number) => f[stationOff(nN, nE, i(id)) + k * CH + c] };
}
/** Seconds until the tank is empty (4 mm left, as the challenge counts it). */
function drainTime(opening: number) {
  const sim = new Simulation(applyEdit(presetById('drain').spec, 'valve', 'opening', opening));
  let t = 0;
  while (sim.level('tank') > 0.004 && t < 900) { sim.step(1 / 60); t += 1 / 60; }
  return t;
}
function bisect(f: (x: number) => number, lo: number, hi: number) {
  const up = f(hi) > f(lo);
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (f(m) > 0 === up) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
const margin = (s: NetSpec) => { const r = run(s); return r.edge('siphon', E.minP) - (r.f[HD.Pvap] - PATM); };

describe('presets', () => {
  it.each(PRESETS.map((p) => [p.id, p] as const))('%s solves and shows only finite numbers', (_, p) => {
    const { f } = run(p.spec);
    expect([...f].every(Number.isFinite)).toBe(true);
    expect(p.spec.edges.some((e) => run(p.spec).edge(e.id, E.V) > 0.05)).toBe(true);
  });
  it('every probe sits on an existing pipe', () => {
    for (const p of PRESETS) for (const pr of p.probes) expect(p.spec.edges.some((e) => e.id === pr.edge)).toBe(true);
  });
});

describe('challenges are winnable', () => {
  it('drain in 60 s: one valve opening does it, and the starting one does not', () => {
    const x = bisect((o) => drainTime(o) - 60, 0.1, 1);
    expect(drainTime(x)).toBeCloseTo(60, 0);
    expect(x).toBeGreaterThan(0.15);
    expect(x).toBeLessThan(0.95);
    expect(Math.abs(drainTime(0.6) - 60)).toBeGreaterThan(3);
  });
  it('siphon: raising the ridge to 13.5 m boils by default, a higher lake saves it', () => {
    const s = applyEdit(presetById('siphon').spec, 'siphon', 'ridge', 13.6);
    const opts = { base: margin(s), lake: margin(applyEdit(s, 'lake', 'elev', 3.5)) };
    // Pin B starts where the pressure is lowest.
    const r = run(s);
    let k = 0;
    for (let j = 1; j < STATIONS; j++) if (r.st('siphon', j, C.P) < r.st('siphon', k, C.P)) k = j;
    expect(Math.abs(presetById('siphon').probes[1].s - k / (STATIONS - 1))).toBeLessThan(0.06);
    expect(opts.base).toBeLessThan(0);
    expect(opts.lake).toBeGreaterThan(500);
  });
  it('pump: 2 L/s is inside the speed range and not the starting point', () => {
    const q = (v: number) => run(applyEdit(presetById('pump').spec, 'pump', 'speed', v)).edge('pump', E.Q) - 0.002;
    const x = bisect(q, 0.6, 1.3);
    expect(Math.abs(q(x))).toBeLessThan(1e-5);
    expect(Math.abs(q(1))).toBeGreaterThan(1e-4);
  });
});
