/** Watches the live solution for notable physics and raises at most one toast. Each insight fires once per session until reset. */
import { C, E, HD, N, PATM } from '@/solver/types';
import { fmt, fmtU } from '@/design/units';
import { liveNow, stageNow } from '@/scene/engine';
import { get, setS, type Toast } from '@/ui/store';

const said = new Set<string>();
let key = -1;
let prev: { re: number[]; q: number[]; cav: boolean; empty: boolean[]; reg: number; settled: number; qs: number } | null = null;
window.addEventListener('flowlab:reset', () => { said.clear(); prev = null; });

function say(t: Toast) {
  if (said.has(t.key) || get().toast || get().question) return false;
  said.add(t.key);
  setS({ toast: t });
  return true;
}
export function watch() {
  const live = liveNow(), st = stageNow();
  if (!live?.ready || !st) return;
  if (st.key !== key) { key = st.key; prev = null; }
  if (live.age < 4) return;
  const s = get(), u = s.units, sp = live.spec;
  const re = sp.edges.map((_, i) => live.e(i, E.Re));
  const q = sp.edges.map((_, i) => live.e(i, E.Q));
  const pv = live.h(HD.Pvap) - PATM;
  const cavI = sp.gas ? -1 : sp.edges.findIndex((_, i) => live.e(i, E.minP) < pv && live.e(i, E.dry) < 0.5);
  const empty = sp.nodes.map((n, i) => n.kind === 'tank' && live.n(i, N.level) < 0.004);
  const reg = live.h(HD.gasRegime);
  const p = prev;
  prev = { re, q, cav: cavI >= 0, empty, reg, settled: p?.settled ?? 0, qs: p?.qs ?? NaN };
  if (!p) return;

  if (cavI >= 0) {
    say({ key: 'cav', text: `Pressure fell below vapor pressure (${fmtU(pv + PATM, 'pressure', u)} abs). The liquid is boiling without heat.`, layer: 'pressure', edge: sp.edges[cavI].id, s: live.e(cavI, E.minS) });
    return;
  }
  const em = empty.findIndex((x, i) => x && !p.empty[i]);
  if (em >= 0 && say({ key: 'empty', text: `${sp.nodes[em].label} is empty after ${fmtU(live.h(HD.t), 'time', u)}. The jet slowed all the way down because its drive was depth.`, layer: 'velocity', node: sp.nodes[em].id })) return;
  if (sp.gas) {
    if (reg >= 2) { const i = 0; say({ key: 'choke', text: `The throat reached Mach 1. Lowering back pressure further cannot push more mass through.`, layer: 'velocity', edge: sp.edges[i].id, s: 0.4 }); }
    return;
  }
  const red = sp.edges.findIndex((e, i) => e.kind === 'reducer' && Math.abs(q[i]) > 1e-5 && e.D2 < e.D1 * 0.9 && live.age > 6);
  if (red >= 0) {
    const v0 = Math.abs(live.at(red, 0, C.V)), v1 = Math.abs(live.at(red, 1, C.V)), p0 = live.at(red, 0, C.P), p1 = live.at(red, 1, C.P);
    if (p1 < p0 && say({ key: 'venturi', text: `In the contraction the flow speeds up ${fmt(v0, 'velocity', u)} to ${fmtU(v1, 'velocity', u)}. Pressure drops ${fmtU(p0 - p1, 'pressure', u)} to pay for it.`, layer: 'pressure', edge: sp.edges[red].id, s: 0.8 })) return;
  }
  const x = re.findIndex((r, i) => Math.abs(q[i]) > 1e-7 && live.e(i, E.dry) < 0.5 && (r - 2300) * (p.re[i] - 2300) < 0 && p.re[i] > 50 && r > 50);
  if (x >= 0 && say({ key: re[x] > 2300 ? 'turb' : 'lam', text: re[x] > 2300 ? `Re passed 2300 in ${sp.edges[x].label}. Smooth layers are starting to break up, and friction jumps.` : `Re fell below 2300 in ${sp.edges[x].label}. The profile is turning into a smooth parabola.`, layer: 'velocity', edge: sp.edges[x].id, s: 0.5 })) return;

  const pu = sp.edges.findIndex((e) => e.kind === 'pump');
  if (pu >= 0) {
    const still = Math.abs(q[pu] - p.q[pu]) < 1e-3 * Math.abs(q[pu]) + 1e-9;
    prev.settled = still ? p.settled + 1 : 0;
    if (prev.settled === 8) {
      if (Number.isFinite(p.qs) && Math.abs(q[pu] - p.qs) > 0.06 * Math.abs(p.qs) + 1e-7) say({ key: 'pump', text: `The pump moved to a new balance: ${fmtU(q[pu], 'flow', u)} at ${fmtU(live.e(pu, E.hPump), 'head', u)}. Pump head always equals what the system needs.`, layer: 'pressure', edge: sp.edges[pu].id, s: 0.5 });
      prev.qs = q[pu];
    }
  }
}
