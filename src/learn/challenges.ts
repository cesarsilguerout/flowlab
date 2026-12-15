import { C, E, HD, N, PATM } from '@/solver/types';
import { fmtU } from '@/design/units';
import type { PresetId } from '@/presets';
import type { Live } from '@/scene/live';
import { get } from '@/ui/store';

export interface Status { progress: number; line: string; state: 'run' | 'win' | 'miss' }
export interface Challenge { id: string; name: string; preset: PresetId; goal: string; make: () => (l: Live, dt: number) => Status }

/** Progress fills only while the condition holds, and drains when it does not. */
const hold = (need: number) => { let t = 0; return (ok: boolean, dt: number) => { t = Math.max(0, Math.min(need, t + (ok ? dt : -dt * 2))); return t / need; }; };

export const CHALLENGES: Challenge[] = [
  {
    id: 'drain60', name: 'Drain in 60 s', preset: 'drain', goal: 'Empty the full tank in exactly 60 s, give or take 2.',
    make: () => {
      let end = -1;
      return (l) => {
        const t = l.h(HD.t), i = l.spec.nodes.findIndex((n) => n.kind === 'tank');
        const h = l.n(i, N.level), u = get().units;
        if (end < 0 && h < 0.004 && t > 1) end = t;
        if (end >= 0) { const ok = Math.abs(end - 60) <= 2; return { progress: ok ? 1 : Math.min(1, end / 60), state: ok ? 'win' : 'miss', line: ok ? `Empty at ${end.toFixed(1)} s.` : `Empty at ${end.toFixed(1)} s, ${end < 60 ? 'too fast' : 'too slow'}.` }; }
        if (t > 62) return { progress: 1, state: 'miss', line: `Still ${fmtU(h, 'length', u)} left at 62 s.` };
        return { progress: t / 60, state: 'run', line: `${t.toFixed(0)} s, ${fmtU(h, 'length', u)} left` };
      };
    },
  },
  {
    id: 'nocav', name: 'Beat the boil', preset: 'siphon', goal: 'Raise the ridge to 13.5 m and keep Pin B above vapor pressure for 6 s.',
    make: () => {
      const h = hold(6);
      return (l, dt) => {
        const s = get(), pin = s.probes.find((p) => p.id === 'B');
        const i = pin ? l.eIdx(pin.edge) : 0;
        const pv = l.h(HD.Pvap) - PATM, P = pin ? Math.min(l.at(i, pin.s, C.P), l.e(i, E.minP)) : l.e(i, E.minP), top = Math.max(...Array.from({ length: 21 }, (_, k) => l.at(i, k / 20, C.z)));
        const flow = l.e(i, E.Q);
        const ok = top >= 13.49 && P > pv && flow > 0.002;
        const g = h(ok, dt);
        return { progress: g, state: g >= 1 ? 'win' : 'run', line: top < 13.49 ? `Ridge at ${fmtU(top, 'length', s.units)}` : flow <= 0.002 ? 'Keep it flowing' : `Margin ${fmtU(P - pv, 'pressure', s.units)}` };
      };
    },
  },
  {
    id: 'pump2', name: 'Deliver 2 L/s', preset: 'pump', goal: 'Find the pump speed that delivers 2 L/s. Hold it for 3 s.',
    make: () => {
      const h = hold(3);
      return (l, dt) => {
        const i = l.spec.edges.findIndex((e) => e.kind === 'pump'), q = l.e(i, E.Q);
        const g = h(Math.abs(q - 0.002) < 0.00004, dt);
        return { progress: g, state: g >= 1 ? 'win' : 'run', line: `Now ${fmtU(q, 'flow', get().units)}` };
      };
    },
  },
];
