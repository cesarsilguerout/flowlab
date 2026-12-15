/** Turns a spec into sampled centrelines (metres) and fills in what the solver needs from the drawing: elevations and lengths. */
import { STATIONS, type EdgeSpec, type NetSpec, type Vec3 } from '@/solver/types';

/** Centreline resolution for drawing. Finer than the solver stations so tight serpentines stay round. */
export const PATHN = 256;

export interface EdgePath {
  /** PATHN × 3, metres, equally spaced by arc length. */
  pos: Float32Array;
  length: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Control polygon with true circular fillets at every corner. */
function filleted(pts: Vec3[], r: number): Vec3[] {
  if (pts.length < 3) return pts;
  const out: Vec3[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = sub(pts[i - 1], pts[i]);
    const b = sub(pts[i + 1], pts[i]);
    const la = len(a), lb = len(b);
    if (la < 1e-6 || lb < 1e-6) continue;
    const ua = mul(a, 1 / la), ub = mul(b, 1 / lb);
    const half = Math.acos(Math.min(1, Math.max(-1, dot(ua, ub)))) / 2;
    if (half > 1.55 || half < 0.02) { out.push(pts[i]); continue; }
    const cap = Math.min(la * (i === 1 ? 0.95 : 0.5), lb * (i === pts.length - 2 ? 0.95 : 0.5));
    const t = Math.min(r / Math.tan(half), cap);
    const rr = t * Math.tan(half);
    const bis = add(ua, ub);
    const c = add(pts[i], mul(bis, rr / Math.sin(half) / len(bis)));
    const p0 = add(pts[i], mul(ua, t));
    const p1 = add(pts[i], mul(ub, t));
    const v0 = sub(p0, c), v1 = sub(p1, c);
    const ang = Math.acos(Math.min(1, Math.max(-1, dot(v0, v1) / (rr * rr))));
    const n = 14;
    for (let k = 0; k <= n; k++) {
      const w = k / n;
      const s = Math.sin(ang);
      out.push(add(c, add(mul(v0, Math.sin((1 - w) * ang) / s), mul(v1, Math.sin(w * ang) / s))));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function endpoints(spec: NetSpec, e: EdgeSpec): [Vec3, Vec3] {
  const a = spec.nodes.find((n) => n.id === e.from)!;
  const b = spec.nodes.find((n) => n.id === e.to)!;
  return [add(a.p, e.portFrom ?? [0, 0, 0]), add(b.p, e.portTo ?? [0, 0, 0])];
}

export function edgePath(spec: NetSpec, e: EdgeSpec): EdgePath {
  const [a, b] = endpoints(spec, e);
  const poly = filleted([a, ...(e.via ?? []), b], e.bendR ?? 0.12);
  const acc = [0];
  for (let i = 1; i < poly.length; i++) acc.push(acc[i - 1] + len(sub(poly[i], poly[i - 1])));
  const total = acc[acc.length - 1] || 1e-6;
  const pos = new Float32Array(PATHN * 3);
  let j = 0;
  for (let i = 0; i < PATHN; i++) {
    const t = (i / (PATHN - 1)) * total;
    while (j < acc.length - 2 && acc[j + 1] < t) j++;
    const k = (t - acc[j]) / Math.max(acc[j + 1] - acc[j], 1e-9);
    for (let c = 0; c < 3; c++) pos[i * 3 + c] = poly[j][c] + (poly[j + 1][c] - poly[j][c]) * k;
  }
  return { pos, length: total };
}

/** Fillet positions along an edge, used to place elbow losses where the bends are drawn. */
export function elbowStations(spec: NetSpec, e: EdgeSpec): number[] {
  const via = e.via ?? [];
  if (!via.length) return [];
  const { pos } = edgePath(spec, e);
  return via.map((v) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < PATHN; i++) {
      const d = (pos[i * 3] - v[0]) ** 2 + (pos[i * 3 + 1] - v[1]) ** 2 + (pos[i * 3 + 2] - v[2]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best / (PATHN - 1);
  });
}

/** Writes z profiles. Pass `fresh` to also set L from the drawn path (used when a preset or a routed pipe is created). */
export function withLayout(spec: NetSpec, fresh = false): NetSpec {
  return {
    ...spec,
    edges: spec.edges.map((e) => {
      const p = edgePath(spec, e);
      const z = Array.from({ length: STATIONS }, (_, i) => {
        const x = (i / (STATIONS - 1)) * (PATHN - 1);
        const j = Math.min(PATHN - 2, Math.floor(x));
        return p.pos[j * 3 + 1] + (p.pos[j * 3 + 4] - p.pos[j * 3 + 1]) * (x - j);
      });
      return { ...e, z, L: fresh && e.L <= 0 ? p.length : e.L };
    }),
  };
}
