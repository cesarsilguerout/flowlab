/** Small spec builders for the unit tests. Not imported by the app. */
import type { EdgeSpec, NetSpec, NodeSpec } from './types';

export const node = (id: string, kind: NodeSpec['kind'], z: number, o: Partial<NodeSpec> = {}): NodeSpec =>
  ({ id, kind, label: id, p: [0, z, 0], ...o });

export const edge = (id: string, from: string, to: string, o: Partial<EdgeSpec> = {}): EdgeSpec =>
  ({ id, kind: 'pipe', label: id, from, to, L: 1, D1: 0.05, D2: o.D1 ?? 0.05, eps: 0, K: 0, ...o });

export const net = (nodes: NodeSpec[], edges: EdgeSpec[], o: Partial<NetSpec> = {}): NetSpec =>
  ({ nodes, edges, fluid: 'water', tempC: 20, ...o });

/** Deterministic pseudo-random numbers (mulberry32). */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
