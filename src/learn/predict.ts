/** Change pipeline for every control: ghost preview, and in predict mode a question before the change is applied. */
import { C, G, HD } from '@/solver/types';
import { applyEdit, fieldsFor, type Prop } from '@/presets/edit';
import { fmt, fmtU, pShown, unitOf } from '@/design/units';
import { get, setS, type Question } from '@/ui/store';
import { current, edit, liveNow } from '@/scene/engine';
import { atCurrentLevels, evaluate } from './whatif';

let start: { id: string; prop: Prop; from: number } | null = null;
let clear: ReturnType<typeof setTimeout> | undefined;

const asks = (prop: Prop) => get().predict && prop !== 'level' && get().probes.length > 0;

export function beginChange(id: string, prop: Prop) {
  clearTimeout(clear);
  start = { id, prop, from: current(id, prop) };
  setS({ ghost: { spec: get().spec, id } });
}
export function change(id: string, prop: Prop, v: number) {
  if (!start || start.id !== id || start.prop !== prop) beginChange(id, prop);
  if (asks(prop)) setS({ ghost: { spec: applyEdit(get().spec, id, prop, v), id } });
  else edit(id, prop, v);
}
export function endChange(id: string, prop: Prop, v: number) {
  const s0 = start;
  start = null;
  if (asks(prop) && s0 && Math.abs(v - s0.from) > 1e-9) {
    const q = ask(id, prop, s0.from, v);
    if (q) { setS({ question: q }); return; }
    edit(id, prop, v);
  }
  clear = setTimeout(() => setS({ ghost: null }), 450);
}

let turn = 0;
function ask(id: string, prop: Prop, from: number, to: number): Question | null {
  const s = get(), live = liveNow();
  if (!live) return null;
  const pins = s.probes.filter((p) => live.eIdx(p.edge) >= 0);
  if (!pins.length) return null;
  const pin = pins[turn++ % pins.length];
  const useV = turn % 3 === 0;
  const base = atCurrentLevels(s.spec);
  const a = evaluate(base), b = evaluate(applyEdit(base, id, prop, to));
  const e = live.eIdx(pin.edge);
  const g = (x: typeof a, c: number) => x.at(e, pin.s, c);
  const P0 = g(a, C.P), P1 = g(b, C.P), V0 = Math.abs(g(a, C.V)), V1 = Math.abs(g(b, C.V));
  const d = useV ? V1 - V0 : P1 - P0;
  const tol = useV ? Math.max(0.01 * V0, 0.003) : Math.max(0.004 * (live.pMax - live.pMin), 15);
  const answer = Math.abs(d) < tol ? 2 : d > 0 ? 0 : 1;
  const sel = fieldsFor(s.spec, id, s.preset.ranges).find((f) => f.prop === prop);
  const comp = [...s.spec.edges, ...s.spec.nodes].find((x) => x.id === id)!;
  const k = sel?.kind ?? 'ratio';
  const what = useV ? 'velocity' : 'pressure';
  const nums = useV
    ? `${fmt(V0, 'velocity', s.units)} to ${fmtU(V1, 'velocity', s.units)}`
    : `${fmt(pShown(P0, s.abs), 'pressure', s.units)} to ${fmtU(pShown(P1, s.abs), 'pressure', s.units)}`;
  let why: string;
  const dir = V1 > V0 * 1.005 ? 'faster' : V1 < V0 * 0.995 ? 'slower' : 'same';
  if (s.spec.gas) why = `Mach at Pin ${pin.id} goes ${g(a, C.M).toFixed(2)} to ${g(b, C.M).toFixed(2)}.`;
  else if (useV) why = dir === 'same' ? 'The flow through this pipe hardly notices.' : `The network re-balanced, so this pipe carries ${dir === 'faster' ? 'more' : 'less'} flow per area.`;
  else {
    const rho = live.h(HD.rho);
    const terms = [
      { v: rho * G * (g(b, C.H) - g(a, C.H)), up: 'more total head reaches the pin', dn: 'less total head reaches the pin' },
      { v: -0.5 * rho * (V1 * V1 - V0 * V0), up: 'slower flow keeps less energy as speed', dn: 'faster flow takes energy from pressure' },
      { v: -rho * G * (g(b, C.z) - g(a, C.z)), up: 'the pin sits lower', dn: 'the pin sits higher' },
    ].sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
    why = answer === 2 ? 'The gains and losses nearly cancel here.' : `Mostly because ${terms[0].v > 0 ? terms[0].up : terms[0].dn}.`;
  }
  return {
    ask: `${comp.label}: ${sel?.label.toLowerCase() ?? prop} ${fmt(from, k, s.units)} → ${fmtU(to, k, s.units)}. What happens to ${what} at Pin ${pin.id}?`,
    options: ['Rises', 'Falls', 'Barely changes'], answer, why: `It goes ${nums}. ${why}`, picked: null, id, prop, from, to, probe: pin.id,
  };
}
export function answer(k: number) {
  const q = get().question;
  if (!q || q.picked !== null) return;
  edit(q.id, q.prop, q.to);
  setS({ question: { ...q, picked: k } });
  clear = setTimeout(() => setS({ ghost: null }), 900);
}
export function dismissQuestion() {
  setS({ question: null, ghost: null });
}
export { unitOf };
