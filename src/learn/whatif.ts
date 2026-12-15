/** Runs the real solver once on the main thread to answer "what if" questions. Same code as the worker, no shortcuts. */
import { CH, EDGE_STRIDE, STATIONS, edgeOff, frameLength, nodeOff, stationOff, N, type NetSpec } from '@/solver/types';
import { Simulation } from '@/solver/simulation';
import { liveNow } from '@/scene/engine';
import { clamp } from '@/design/easing';

export interface Snap { at(e: number, s: number, c: number): number; edge(e: number, f: number): number; node(i: number, f: number): number }

/** Tank levels frozen at what they are right now. */
export function atCurrentLevels(spec: NetSpec): NetSpec {
  const l = liveNow();
  if (!l?.ready) return spec;
  return { ...spec, nodes: spec.nodes.map((n, i) => (n.kind === 'tank' ? { ...n, level: l.n(i, N.level) } : n)) };
}
export function evaluate(spec: NetSpec): Snap {
  const nN = spec.nodes.length, nE = spec.edges.length;
  const f = new Float32Array(frameLength(nN, nE));
  const sim = new Simulation(spec);
  sim.solve();
  sim.writeFrame(f);
  return {
    at(e, s, c) {
      const x = clamp(s) * (STATIONS - 1), k = Math.min(STATIONS - 2, Math.floor(x));
      const o = stationOff(nN, nE, e) + k * CH + c;
      return f[o] + (f[o + CH] - f[o]) * (x - k);
    },
    edge: (e, k) => f[edgeOff(nN, e) + k],
    node: (i, k) => f[nodeOff(i) + k],
  };
}
export const STRIDE = EDGE_STRIDE;
