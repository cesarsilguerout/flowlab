/** Build mode: place, connect, move and delete parts. Every step is undoable, saved locally, and exportable. */
import { create } from 'zustand';
import type { EdgeSpec, NetSpec, NodeKind, NodeSpec, Vec3 } from '@/solver/types';
import type { Preset, View } from '@/presets';
import { elbowStations, withLayout } from '@/scene/layout';
import { loadAs, remount, select, tools, useStages } from '@/scene/engine';
import { MAXE } from '@/scene/live';
import { get, setS } from '@/ui/store';

export type Tool = 'tank' | 'reservoir' | 'outlet' | 'junction' | 'valve' | 'pump' | 'connect' | 'move' | null;
interface B { tool: Tool; dragging: boolean; from: string | null; past: NetSpec[]; future: NetSpec[]; note: string }
export const useBuild = create<B>()(() => ({ tool: null, dragging: false, from: null, past: [], future: [], note: '' }));
/** True while a part is being placed or dragged: the moments the floor grid is useful. */
export const usesGrid = () => {
  const { tool, dragging } = useBuild.getState();
  return get().building && (dragging || (!!tool && tool !== 'connect' && tool !== 'move'));
};
const KEY = 'flowlab.build.v1';
export const SNAP = 0.25;
const ELBOW_K = 0.3;
const VIEW: View = { S: 2.4, dEx: 1.7, headScale: 1, origin: [0, 0, 0], dir: [0.3, 0.42, 1] };

const snap = (v: number) => Math.round(v / SNAP) * SNAP;
const uid = (s: NetSpec, k: string) => { let i = 1; while ([...s.nodes, ...s.edges].some((x) => x.id === `${k}${i}`)) i++; return `${k}${i}`; };
const same = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-4;

/** Where a pipe meets a part: the wall of a vessel facing its partner, or the node itself. */
function port(n: NodeSpec, toward: NodeSpec): Vec3 {
  if (n.kind !== 'tank' && n.kind !== 'reservoir') return [0, 0, 0];
  const r = n.kind === 'tank' ? Math.sqrt((n.area ?? 0.3) / Math.PI) : Math.sqrt(n.area ?? 0.3) / 2;
  const dx = toward.p[0] - n.p[0], dz = toward.p[2] - n.p[2];
  return Math.abs(dx) >= Math.abs(dz) ? [Math.sign(dx || 1) * r, 0.1, 0] : [0, 0.1, Math.sign(dz) * r];
}
/** Axis-aligned route with a rounded elbow at each corner. */
function route(s: NetSpec, e: EdgeSpec): EdgeSpec {
  if (e.kind !== 'pipe') return e;
  const a = s.nodes.find((n) => n.id === e.from)!, b = s.nodes.find((n) => n.id === e.to)!;
  const portFrom = port(a, b), portTo = port(b, a);
  const A: Vec3 = [a.p[0] + portFrom[0], a.p[1] + portFrom[1], a.p[2] + portFrom[2]];
  const Z: Vec3 = [b.p[0] + portTo[0], b.p[1] + portTo[1], b.p[2] + portTo[2]];
  const vessel = (n: NodeSpec) => n.kind === 'tank' || n.kind === 'reservoir';
  const mid = vessel(b) && Math.abs(portTo[0]) > 0 ? Z[0] + Math.sign(portTo[0]) * 0.25 : Z[0];
  const depthFirst = Math.abs(portFrom[2]) > 0;
  const raw: Vec3[] = depthFirst ? [[A[0], A[1], Z[2]], [mid, A[1], Z[2]], [mid, Z[1], Z[2]]] : [[mid, A[1], A[2]], [mid, A[1], Z[2]], [mid, Z[1], Z[2]]];
  const pts: Vec3[] = [A];
  for (const p of [...raw, Z]) {
    if (same(pts[pts.length - 1], p)) continue;
    // Drop corners that are not corners.
    const q = pts[pts.length - 2], m = pts[pts.length - 1];
    if (q) {
      const u = [m[0] - q[0], m[1] - q[1], m[2] - q[2]], v = [p[0] - m[0], p[1] - m[1], p[2] - m[2]];
      const c = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v));
      if (c > 0.9999) pts.pop();
    }
    pts.push(p);
  }
  return { ...e, portFrom, portTo, via: pts.slice(1, -1), bendR: 0.1, L: 0, kAt: undefined };
}
function tidy(s: NetSpec): NetSpec {
  const r = withLayout({ ...s, edges: s.edges.map((e) => route(s, e)) }, true);
  return { ...r, edges: r.edges.map((e) => ({ ...e, via: e.via?.length ? e.via : undefined, kAt: e.via?.length ? elbowStations(r, e).map((x) => ({ s: x, K: ELBOW_K })) : undefined })) };
}
/** Longest simple walk from a source, for the charts. */
export function autoPath(s: NetSpec): string[] {
  let best: string[] = [];
  let budget = 4000;
  const walk = (n: string, used: Set<string>, seen: Set<string>, path: string[]) => {
    if (budget-- < 0) return;
    if (path.length > best.length) best = path;
    for (const e of s.edges) if (!used.has(e.id) && e.from === n && !seen.has(e.to)) walk(e.to, new Set(used).add(e.id), new Set(seen).add(e.to), [...path, e.id]);
  };
  s.nodes.forEach((n) => walk(n.id, new Set(), new Set([n.id]), []));
  return best;
}

const starter = (): NetSpec => tidy({
  fluid: 'water', tempC: 20,
  nodes: [
    { id: 'tank1', kind: 'tank', label: 'Tank 1', p: [-1.75, 0.75, 0], area: 0.4, height: 1, level: 0.8 },
    { id: 'outlet1', kind: 'outlet', label: 'Outlet 1', p: [1.5, 0.25, 0] },
  ],
  edges: [{ id: 'pipe1', kind: 'pipe', label: 'Pipe 1', from: 'tank1', to: 'outlet1', L: 0, D1: 0.05, D2: 0.05, eps: 0.000045, K: 0.5 }],
});
const valid = (s: unknown): s is NetSpec => {
  const x = s as NetSpec;
  return !!x && Array.isArray(x.nodes) && Array.isArray(x.edges) && x.edges.length <= MAXE && x.edges.every((e) => x.nodes.some((n) => n.id === e.from) && x.nodes.some((n) => n.id === e.to));
};
function saved(): NetSpec | null {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return valid(s) ? s : null; } catch { return null; }
}
const store = (s: NetSpec) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: build still works, it just is not remembered */ } };

export function enterBuild() {
  const spec = saved() ?? starter();
  const p: Preset = {
    id: 'build', name: 'Build your own', hint: 'Pick a part and click the grid. Use Connect to join two glowing ports.', spec, view: VIEW, flowPath: autoPath(spec), probes: [],
    fluids: ['water', 'seawater', 'glycol', 'oil', 'glycerin', 'mercury'], layers: ['pressure', 'velocity'],
    ranges: { D: [0.015, 0.1], L: [0.2, 20], 'elev': [0.25, 2.5] },
  };
  useBuild.setState({ tool: null, dragging: false, from: null, past: [], future: [], note: '' });
  loadAs(p, spec);
}
function apply(next: NetSpec, record = true) {
  const now = get().spec;
  if (record) useBuild.setState((b) => ({ past: [...b.past.slice(-49), now], future: [] }));
  const t = tidy(next);
  store(t);
  remount(t, VIEW, autoPath(t));
  const ids = new Set(t.edges.map((e) => e.id));
  const s = get();
  const alive = s.sel && [...t.edges, ...t.nodes].some((x) => x.id === s.sel!.id);
  setS({ probes: s.probes.filter((p) => ids.has(p.edge)), ...(alive ? {} : { sel: null }) });
}
export function undo() {
  const b = useBuild.getState(), p = b.past[b.past.length - 1];
  if (!p) return;
  useBuild.setState({ past: b.past.slice(0, -1), future: [get().spec, ...b.future], from: null });
  apply(p, false);
}
export function redo() {
  const b = useBuild.getState(), n = b.future[0];
  if (!n) return;
  useBuild.setState({ future: b.future.slice(1), past: [...b.past, get().spec], from: null });
  apply(n, false);
}
export const setTool = (tool: Tool) => { useBuild.setState((b) => ({ tool: b.tool === tool ? null : tool, from: null, note: '' })); select(null); };

export function placeAt(x: number, z: number) {
  const s = get().spec, t = useBuild.getState().tool;
  if (!t || t === 'connect' || t === 'move') return;
  const p: Vec3 = [snap(x), 0.5, snap(z)];
  const clash = s.nodes.some((n) => Math.hypot(n.p[0] - p[0], n.p[2] - p[2]) < 0.2);
  if (clash) { useBuild.setState({ note: 'That spot is taken.' }); return; }
  useBuild.setState({ note: '' });
  const num = (id: string) => id.replace(/\D/g, '');
  if (t === 'valve' || t === 'pump') {
    if (s.edges.length >= MAXE) { useBuild.setState({ note: 'The system is full.' }); return; }
    const id = uid(s, t), a = `${id}in`, b = `${id}out`;
    const base = { id, from: a, to: b, L: 0.25, D1: 0.05, D2: 0.05, eps: 0.000045, K: 0 };
    const e: EdgeSpec = t === 'valve' ? { ...base, kind: 'valve', label: `Valve ${num(id)}`, opening: 0.7, Kopen: 0.2 } : { ...base, kind: 'pump', label: `Pump ${num(id)}`, speed: 1, H0: 5, a: 160000, rpm: 1750 };
    const nodes: NodeSpec[] = [{ id: a, kind: 'junction', label: `${e.label} inlet`, p: [p[0] - 0.125, p[1], p[2]] }, { id: b, kind: 'junction', label: `${e.label} outlet`, p: [p[0] + 0.125, p[1], p[2]] }];
    apply({ ...s, nodes: [...s.nodes, ...nodes], edges: [...s.edges, e] });
    return;
  }
  const id = uid(s, t);
  const name = { tank: 'Tank', reservoir: 'Reservoir', outlet: 'Outlet', junction: 'Junction' }[t];
  const extra: Partial<NodeSpec> = t === 'tank' ? { area: 0.4, height: 1, level: 0.6 } : t === 'reservoir' ? { area: 0.5, height: 1, level: 0.7 } : {};
  apply({ ...s, nodes: [...s.nodes, { id, kind: t as NodeKind, label: `${name} ${num(id)}`, p, ...extra }] });
}
export function clickPort(id: string) {
  const b = useBuild.getState(), s = get().spec;
  if (b.tool !== 'connect') return;
  if (!b.from) { useBuild.setState({ from: id, note: '' }); return; }
  if (b.from === id) { useBuild.setState({ from: null }); return; }
  const a = b.from;
  useBuild.setState({ from: null });
  if (s.edges.some((e) => (e.from === a && e.to === id) || (e.from === id && e.to === a))) { useBuild.setState({ note: 'Those two are already joined.' }); return; }
  if (s.edges.length >= MAXE) { useBuild.setState({ note: 'The system is full.' }); return; }
  const pid = uid(s, 'pipe');
  apply({ ...s, edges: [...s.edges, { id: pid, kind: 'pipe', label: `Pipe ${pid.slice(4)}`, from: a, to: id, L: 0, D1: 0.05, D2: 0.05, eps: 0.000045, K: 0.1 }] });
}
tools.claim = (sel) => {
  const t = useBuild.getState().tool;
  if (!get().building || !t) return false;
  // The whole vessel counts as its port.
  if (t === 'connect' && sel.type === 'node') clickPort(sel.id);
  return true;
};
export function removePart(id: string) {
  const s = get().spec;
  const gone = new Set([id]);
  const e = s.edges.find((x) => x.id === id);
  if (e && (e.kind === 'valve' || e.kind === 'pump')) { gone.add(e.from); gone.add(e.to); }
  const owner = s.edges.find((x) => (x.kind === 'valve' || x.kind === 'pump') && (x.from === id || x.to === id));
  if (owner) { gone.add(owner.id); gone.add(owner.from); gone.add(owner.to); }
  setS({ sel: null });
  apply({ ...s, nodes: s.nodes.filter((n) => !gone.has(n.id)), edges: s.edges.filter((x) => !gone.has(x.id) && !gone.has(x.from) && !gone.has(x.to)) });
}
/** Moves a part on the grid. A valve or pump moves as one piece. */
export function moveTo(id: string, x: number, z: number) {
  const s = get().spec, n = s.nodes.find((k) => k.id === id);
  if (!n) return;
  const owner = s.edges.find((e) => (e.kind === 'valve' || e.kind === 'pump') && (e.from === id || e.to === id));
  const dx = (owner ? snap(x - (n.p[0] - snap(n.p[0]))) : snap(x)) - n.p[0] + (owner ? n.p[0] - snap(n.p[0]) : 0), dz = snap(z) - n.p[2];
  if (Math.abs(dx) + Math.abs(dz) < 1e-6) return;
  const ids = owner ? [owner.from, owner.to] : [id];
  apply({ ...s, nodes: s.nodes.map((k) => (ids.includes(k.id) ? { ...k, p: [k.p[0] + dx, k.p[1], k.p[2] + dz] } : k)) });
}
export function clearAll() { apply({ ...get().spec, nodes: [], edges: [] }); }
export function exportJson() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(get().spec, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'flowlab-system.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Slider edits in build mode are saved too. */
export const saveBuild = () => { if (get().building && useStages.getState().stages.length) store(get().spec); };
