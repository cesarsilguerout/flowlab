/** Owns the solver worker and the stages, and turns UI intent into solver calls. */
import * as Comlink from 'comlink';
import { create } from 'zustand';
import type { NetSpec, SolverApi } from '@/solver/types';
import { PRESETS, presetById, type Preset, type PresetId, type View } from '@/presets';
import { applyEdit, readProp, type Prop } from '@/presets/edit';
import { get, layersOf, setS, useStore, type Sel } from '@/ui/store';
import { Live } from './live';
import { prefersReduced } from '@/design/easing';

export interface Stage { key: number; live: Live; x: number; presetId: PresetId; order: Record<string, number>; leaving: boolean }
export const useStages = create<{ stages: Stage[] }>()(() => ({ stages: [] }));
export const stageNow = () => useStages.getState().stages.find((s) => !s.leaving);
export const liveNow = () => stageNow()?.live;

/** Filled in by CameraRig. */
export const cam = {
  fitAll: (_ms?: number) => {},
  focus: (_sel: Sel, _s?: number) => {},
  /** Screen position of a point on a pipe, for QA scripts. */
  screen: (_edge: string, _s: number): [number, number] => [0, 0],
  pose: () => ({ dist: 0, turn: 0 }),
  node: (_id: string): [number, number] => [0, 0],
  ready: false,
};

/** Current strength of the floor grid, 0..1. Written by the studio, read by QA scripts. */
export const floorGrid = { shown: 0 };

const worker = new Worker(new URL('../solver/solver.worker.ts', import.meta.url), { type: 'module' });
const api = Comlink.wrap<SolverApi>(worker);

let nextX = 0;

/** Assembly order follows the flow path, so the system builds itself the way fluid moves through it. */
function orderOf(spec: NetSpec, path: string[]) {
  const o: Record<string, number> = {};
  let k = 0;
  const ids = [...path, ...spec.edges.map((e) => e.id).filter((id) => !path.includes(id))];
  for (const id of ids) {
    const e = spec.edges.find((x) => x.id === id);
    if (!e) continue;
    if (o[e.from] === undefined) o[e.from] = k++;
    if (o[id] === undefined) o[id] = k++;
    if (o[e.to] === undefined) o[e.to] = k++;
  }
  spec.nodes.forEach((n) => { if (o[n.id] === undefined) o[n.id] = k++; });
  return o;
}

function mount(spec: NetSpec, view: View, presetId: PresetId, path: string[], fly: boolean) {
  const prev = stageNow();
  const key = (prev?.key ?? 0) + 1;
  const live = new Live(spec, view);
  if (prev && fly) nextX = nextX === 0 ? 30 : 0;
  const order = fly ? orderOf(spec, path) : {};
  if (!fly && prev) {
    // Same place, new topology (build mode): only new parts animate in.
    const known = new Set([...prev.live.spec.nodes, ...prev.live.spec.edges].map((c) => c.id));
    live.age = 20;
    [...spec.nodes, ...spec.edges].forEach((c) => { order[c.id] = known.has(c.id) ? 0 : 20 / STAGGER; });
  }
  const stage: Stage = { key, live, x: nextX, presetId, order, leaving: false };
  const keep = fly ? useStages.getState().stages.filter((s) => s.key === prev?.key).map((s) => ({ ...s, leaving: true })) : [];
  if (!fly) prev?.live.dispose();
  useStages.setState({ stages: [...keep, stage] });
  setS({ stageKey: key });
  void api.load(spec, Comlink.proxy((b: ArrayBuffer) => live.push(b)));
  const s = get();
  void api.control({ playing: s.playing, timeScale: s.timeScale });
}
/** Seconds between components as a stage assembles. */
export const STAGGER = 0.085;

export function removeStage(key: number) {
  const s = useStages.getState().stages;
  s.find((x) => x.key === key)?.live.dispose();
  useStages.setState({ stages: s.filter((x) => x.key !== key) });
}

export function loadPreset(id: PresetId) {
  const p = presetById(id);
  loadAs(p, p.spec);
}
export function loadAs(p: Preset, spec: NetSpec) {
  const first = !stageNow();
  setS({
    preset: p, presetId: p.id, spec, view: p.view, sel: null, hover: null, ghost: null, question: null, toast: null,
    challenge: null, scrub: null, mathProbe: null, playing: true, building: p.id === 'build',
    layers: layersOf(p.layers),
    probes: p.probes.map((x, i) => ({ id: 'ABCD'[i], ...x })),
  });
  mount(spec, p.view, p.id, p.flowPath, true);
  if (cam.ready) cam.fitAll(first || prefersReduced() ? 0 : 1400);
}
/** Build mode: swap the topology in place. */
export function remount(spec: NetSpec, view: View, path: string[]) {
  const s = get();
  setS({ spec, view, preset: { ...s.preset, spec, view, flowPath: path } });
  mount(spec, view, 'build', path, false);
}

export function pushSpec(spec: NetSpec) {
  setS({ spec });
  liveNow()?.setSpec(spec);
  void api.update(spec);
}

/** Live edit from a slider, knob or handle. */
export function edit(id: string, prop: Prop, v: number) {
  const s = get();
  if (prop === 'level' && s.spec.nodes.find((n) => n.id === id)?.kind === 'tank') {
    void api.setLevel(id, v);
    return;
  }
  const spec = applyEdit(s.spec, id, prop, v);
  pushSpec(spec);
}
/** The current value as the user would see it; a tank's level is live. */
export function current(id: string, prop: Prop) {
  const s = get();
  const n = s.spec.nodes.find((x) => x.id === id);
  const l = liveNow();
  if (prop === 'level' && n?.kind === 'tank' && l?.ready) return l.n(l.nIdx(id), 1);
  return readProp(s.spec, id, prop);
}

export function setPlaying(playing: boolean) { setS({ playing }); void api.control({ playing }); }
export function setTimeScale(timeScale: number) { setS({ timeScale }); void api.control({ timeScale }); }
export function reset() {
  const s = get();
  const p = s.preset;
  setS({ spec: p.spec, ghost: null, question: null, toast: null, challenge: null });
  liveNow()?.setSpec(p.spec);
  void api.update(p.spec);
  void api.reset();
  liveNow()?.clearHistory();
  window.dispatchEvent(new CustomEvent('flowlab:reset'));
}
export const resetLevels = () => { void api.reset(); liveNow()?.clearHistory(); };

/** Build mode claims clicks while a tool is active, so parts under the pointer are not selected by accident. */
export const tools = { claim: (_sel: Sel): boolean => false };
/** Click on a part in the scene. */
export function pick(ev: { stopPropagation(): void; delta: number }, sel: Sel) {
  if (tools.claim(sel)) return;
  ev.stopPropagation();
  if (ev.delta < 6) select(sel);
}
export function select(sel: Sel | null) {
  const s = get();
  if (s.sel?.id === sel?.id) return;
  setS({ sel });
  if (sel) cam.focus(sel);
}
export { PRESETS, useStore };
/** Used by qa/shoot.mjs to drive the app and read solver values. */
(window as unknown as { __flow: unknown }).__flow = { select, edit, loadPreset, live: liveNow, store: get, set: setS, cam, floorGrid, push: pushSpec };
