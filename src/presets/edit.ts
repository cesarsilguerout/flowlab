/** Pure edits on a spec. Every slider, knob, handwheel and build action goes through here. */
import type { EdgeSpec, NetSpec, NodeSpec, Vec3 } from '@/solver/types';
import type { Kind } from '@/design/units';
import { edgePath, endpoints, withLayout } from '@/scene/layout';

export type Prop =
  | 'L' | 'D' | 'eps' | 'K' | 'opening' | 'speed' | 'H0' | 'Dt' | 'D2'
  | 'elev' | 'ridge' | 'area' | 'level' | 'P0' | 'T0' | 'Pb';

export interface Field { prop: Prop; label: string; kind: Kind; min: number; max: number; step: number; log?: boolean; value: number }
export type Ranges = Record<string, [number, number]>;

const node = (s: NetSpec, id: string) => s.nodes.find((n) => n.id === id);
const edge = (s: NetSpec, id: string) => s.edges.find((e) => e.id === id);
const mapEdge = (s: NetSpec, id: string, f: (e: EdgeSpec) => EdgeSpec): NetSpec => ({ ...s, edges: s.edges.map((e) => (e.id === id ? f(e) : e)) });
const mapNode = (s: NetSpec, id: string, f: (n: NodeSpec) => NodeSpec): NetSpec => ({ ...s, nodes: s.nodes.map((n) => (n.id === id ? f(n) : n)) });

/** Nodes on the far side of an edge, or null when the edge is part of a loop. */
function downstream(s: NetSpec, e: EdgeSpec): Set<string> | null {
  const seen = new Set([e.to]);
  const q = [e.to];
  while (q.length) {
    const n = q.pop()!;
    for (const o of s.edges) {
      if (o.id === e.id) continue;
      const m = o.from === n ? o.to : o.to === n ? o.from : null;
      if (m && !seen.has(m)) { if (m === e.from) return null; seen.add(m); q.push(m); }
    }
  }
  return seen.has(e.from) ? null : seen;
}

function setLength(s: NetSpec, e: EdgeSpec, L: number): NetSpec {
  const dL = L - e.L;
  let out = mapEdge(s, e.id, (x) => ({ ...x, L }));
  const far = downstream(s, e);
  const [a, b] = endpoints(s, e);
  const last = e.via?.length ? e.via[e.via.length - 1] : a;
  const d: Vec3 = [b[0] - last[0], b[1] - last[1], b[2] - last[2]];
  const n = Math.hypot(...d);
  // Only straight, horizontal, non-looping runs can stretch on screen. Otherwise L is equivalent length.
  if (!far || n < 1e-6 || Math.abs(d[1]) > 0.05 * n || n + dL < 0.05) return out;
  const shift = (p: Vec3): Vec3 => [p[0] + (d[0] / n) * dL, p[1], p[2] + (d[2] / n) * dL];
  out = {
    ...out,
    nodes: out.nodes.map((m) => (far.has(m.id) ? { ...m, p: shift(m.p) } : m)),
    edges: out.edges.map((o) => (o.id !== e.id && o.via && (far.has(o.from) || far.has(o.to)) ? { ...o, via: o.via.map(shift) } : o)),
  };
  return out;
}

function setDiameter(s: NetSpec, e: EdgeSpec, D: number): NetSpec {
  return {
    ...s,
    edges: s.edges.map((o) => {
      if (o.id === e.id) return { ...o, D1: D, D2: D };
      if (o.kind !== 'reducer') return o;
      let r = o;
      if (o.to === e.from || o.to === e.to) r = { ...r, D2: D };
      if (o.from === e.from || o.from === e.to) r = { ...r, D1: D };
      return r;
    }),
  };
}

/** Keeps physical length in step with the drawing when an elevation change bends the route. */
function relength(before: NetSpec, after: NetSpec): NetSpec {
  return {
    ...after,
    edges: after.edges.map((e, i) => {
      const d = edgePath(after, e).length - edgePath(before, before.edges[i]).length;
      return Math.abs(d) > 1e-6 ? { ...e, L: Math.max(0.02, e.L + d) } : e;
    }),
  };
}

const tops = (e: EdgeSpec) => Math.max(...(e.via ?? []).map((v) => v[1]));

export function applyEdit(s: NetSpec, id: string, prop: Prop, v: number): NetSpec {
  const e = edge(s, id);
  const n = node(s, id);
  let o = s;
  if (e) {
    if (prop === 'L') o = setLength(s, e, v);
    else if (prop === 'D') o = setDiameter(s, e, v);
    else if (prop === 'ridge') {
      const dz = v - tops(e);
      const top = tops(e);
      o = relength(s, mapEdge(s, id, (x) => ({ ...x, via: x.via!.map((p) => (Math.abs(p[1] - top) < 0.02 ? [p[0], p[1] + dz, p[2]] : p) as Vec3) })));
    } else o = mapEdge(s, id, (x) => ({ ...x, [prop]: v }));
  } else if (n) {
    if (prop === 'elev') o = relength(s, mapNode(s, id, (x) => ({ ...x, p: [x.p[0], v, x.p[2]] })));
    else if (prop === 'P0' || prop === 'T0' || prop === 'Pb') o = { ...s, gas: { ...s.gas!, [prop]: v } };
    else o = mapNode(s, id, (x) => ({ ...x, [prop]: v }));
  }
  return withLayout(o);
}

export function readProp(s: NetSpec, id: string, prop: Prop): number {
  const e = edge(s, id);
  const n = node(s, id);
  if (e) return prop === 'D' ? e.D1 : prop === 'ridge' ? tops(e) : ((e as unknown as Record<string, number>)[prop] ?? 0);
  if (n) {
    if (prop === 'elev') return n.p[1];
    if (prop === 'P0' || prop === 'T0' || prop === 'Pb') return s.gas![prop];
    return (n as unknown as Record<string, number>)[prop] ?? 0;
  }
  return 0;
}

/** Inspector rows for a component. `ranges` overrides limits per preset, keyed "id.prop" or "prop". */
export function fieldsFor(s: NetSpec, id: string, ranges: Ranges = {}): Field[] {
  const e = edge(s, id);
  const n = node(s, id);
  const out: Field[] = [];
  const put = (prop: Prop, label: string, kind: Kind, min: number, max: number, step: number, log = false) => {
    const r = ranges[`${id}.${prop}`] ?? ranges[prop] ?? [min, max];
    out.push({ prop, label, kind, min: r[0], max: r[1], step, log, value: readProp(s, id, prop) });
  };
  if (e) {
    if (e.kind === 'valve') put('opening', 'Opening', 'percent', 0, 1, 0.01);
    if (e.kind === 'pump') { put('speed', 'Pump speed', 'percent', 0, 1.3, 0.01); put('H0', 'Shutoff head', 'head', 2, 20, 0.1); }
    if (e.kind === 'cdnozzle') { put('Dt', 'Throat diameter', 'diameter', 0.016, 0.044, 0.0005); put('D2', 'Exit diameter', 'diameter', 0.03, 0.08, 0.0005); }
    if (e.kind === 'pipe' || e.kind === 'bend') {
      put('D', 'Diameter', 'diameter', 0.02, 0.12, 0.001);
      put('L', 'Length', 'length', 0.2, 4, 0.01);
      put('eps', 'Roughness', 'rough', 0.0000015, 0.003, 0.0000001, true);
      if (e.via?.length && ranges[`${id}.ridge`]) put('ridge', 'Ridge elevation', 'length', 0, 10, 0.05);
    }
    if (e.kind === 'reducer') { put('L', 'Length', 'length', 0.08, 0.8, 0.01); put('K', 'Loss coefficient', 'ratio', 0, 1, 0.01); }
  } else if (n) {
    if (n.kind === 'tank') { put('level', 'Level', 'length', 0, n.height ?? 1, 0.01); put('area', 'Tank area', 'area', 0.1, 1, 0.01); put('elev', 'Elevation', 'length', 0.3, 2, 0.01); }
    if (n.kind === 'reservoir') { put('level', 'Surface level', 'length', 0.1, n.height ?? 1, 0.01); put('elev', 'Elevation', 'length', 0, 2, 0.01); }
    if (n.kind === 'plenum') { put('P0', 'Plenum pressure', 'pressure', 101325, 1000000, 1000); put('T0', 'Plenum temperature', 'tempK', 250, 600, 1); }
    if (n.kind === 'outlet' && s.gas) put('Pb', 'Back pressure', 'pressure', 5000, 1000000, 1000);
    if (n.kind === 'outlet' && !s.gas) put('elev', 'Elevation', 'length', 0.05, 2, 0.01);
  }
  return out;
}
