import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { C, E, G, HD, N, type FluidId } from '@/solver/types';
import { FLUIDS } from '@/solver/fluids';
import { fmt, fmtU, unitOf } from '@/design/units';
import { fieldsFor, type Field } from '@/presets/edit';
import { current, liveNow, pushSpec, select } from '@/scene/engine';
import { beginChange, change, endChange } from '@/learn/predict';
import { removePart } from '@/learn/build';
import { uiTransition } from '@/design/easing';
import { get, useStore } from './store';
import { Range, Select } from './controls';
import { Icon } from './icons';
import { Num, useTick } from './Num';

function Row({ id, f }: { id: string; f: Field }) {
  const u = useStore((s) => s.units);
  const live = f.prop === 'level';
  const [v, setV] = useState(f.value);
  const [drag, setDrag] = useState(false);
  // Outside a drag, follow the spec; a tank level follows the solver.
  useEffect(() => { if (!drag) setV(live ? current(id, f.prop) : f.value); }, [f.value, drag, id, f.prop, live]);
  useTick(() => { if (live && !drag) setV((o) => { const n = current(id, 'level'); return Math.abs(n - o) > 0.002 ? n : o; }); });
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-mute">{f.label}</span>
        <span className="num text-ink">{fmt(v, f.kind, u)}<span className="unit">{unitOf(f.kind, u)}</span></span>
      </div>
      <div className="-mt-2 -mb-1">
        <Range label={f.label} value={v} min={f.min} max={f.max} step={f.step} log={f.log} valueText={fmtU(v, f.kind, u)}
          onStart={() => { setDrag(true); beginChange(id, f.prop); }}
          onChange={(x) => { setV(x); change(id, f.prop, x); }}
          onEnd={(x) => { endChange(id, f.prop, x); setTimeout(() => setDrag(false), live ? 500 : 0); }} />
      </div>
    </div>
  );
}
const Stat = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-2"><span className="text-faint">{k}</span><span className="text-ink">{children}</span></div>
);

function Readouts({ id, type }: { id: string; type: 'edge' | 'node' }) {
  const gas = useStore((s) => !!s.spec.gas);
  const kind = useStore((s) => (type === 'edge' ? s.spec.edges.find((e) => e.id === id)?.kind : s.spec.nodes.find((n) => n.id === id)?.kind));
  const e = (f: number) => () => { const l = liveNow(); const i = l?.eIdx(id) ?? -1; return l && i >= 0 && l.ready ? l.e(i, f) : NaN; };
  const n = (f: number) => () => { const l = liveNow(); const i = l?.nIdx(id) ?? -1; return l && i >= 0 && l.ready ? l.n(i, f) : NaN; };
  return (
    <div className="grid gap-1.5 rounded-ctl bg-[var(--well)] px-3 py-2.5">
      {type === 'edge' && gas && <>
        <Stat k="Mass flow"><Num kind="massflow" get={() => liveNow()?.h(HD.mdot) ?? NaN} /></Stat>
        <Stat k="Exit Mach"><Num kind="mach" get={() => liveNow()?.at(0, 1, C.M) ?? NaN} /></Stat>
      </>}
      {type === 'edge' && !gas && <>
        <Stat k="Flow"><Num kind="flow" get={e(E.Q)} /></Stat>
        <Stat k="Velocity"><Num kind="velocity" get={() => Math.abs(e(E.V)())} /></Stat>
        {kind === 'pump'
          ? <><Stat k="Head added"><Num kind="head" get={e(E.hPump)} /></Stat><Stat k="Power to fluid"><Num kind="power" get={() => { const l = liveNow(); return l ? l.h(HD.rho) * G * e(E.Q)() * e(E.hPump)() : NaN; }} /></Stat></>
          : <><Stat k="Head loss"><Num kind="head" digits={3} get={e(E.hL)} /></Stat><Stat k="Friction factor"><Num kind="ratio" digits={4} get={e(E.f)} /></Stat></>}
      </>}
      {type === 'node' && (kind === 'tank' || kind === 'reservoir') && <>
        <Stat k="Net inflow"><Num kind="flow" get={n(N.qIn)} /></Stat>
        <Stat k="Base pressure"><Num kind="pressure" get={n(N.p)} /></Stat>
      </>}
      {type === 'node' && kind === 'plenum' && <Stat k="Mass flow"><Num kind="massflow" get={() => liveNow()?.h(HD.mdot) ?? NaN} /></Stat>}
      {type === 'node' && kind === 'outlet' && (gas
        ? <Stat k="Exit Mach"><Num kind="mach" get={() => liveNow()?.at(0, 1, C.M) ?? NaN} /></Stat>
        : <Stat k="Discharge"><Num kind="flow" get={n(N.qIn)} /></Stat>)}
      {type === 'node' && kind === 'junction' && <Stat k="Total head"><Num kind="head" get={n(N.H)} /></Stat>}
    </div>
  );
}

function FluidBox() {
  const fluids = useStore((s) => s.preset.fluids);
  const fluid = useStore((s) => s.spec.fluid);
  const t = useStore((s) => s.spec.tempC);
  const u = useStore((s) => s.units);
  const gas = useStore((s) => !!s.spec.gas);
  if (gas) return null;
  const F = FLUIDS[fluid];
  return (
    <div className="grid gap-2">
      <Select<FluidId> label="Fluid" up value={fluid} options={fluids.map((id) => ({ id, label: FLUIDS[id].label }))}
        onChange={(id) => { const s = get().spec; pushSpec({ ...s, fluid: id, tempC: Math.min(FLUIDS[id].tMax, Math.max(FLUIDS[id].tMin, s.tempC)) }); }}
        lead={<span className="h-2.5 w-2.5 rounded-full" style={{ background: F.tint }} />} />
      <div>
        <div className="flex items-baseline justify-between"><span className="text-mute">Temperature</span><span className="num text-ink">{fmt(t, 'tempC', u)}<span className="unit">{unitOf('tempC', u)}</span></span></div>
        <div className="-mt-2 -mb-1"><Range label="Temperature" value={t} min={F.tMin} max={F.tMax} step={1} valueText={fmtU(t, 'tempC', u)} onChange={(v) => pushSpec({ ...get().spec, tempC: v })} /></div>
      </div>
      <div className="grid gap-1.5 rounded-ctl bg-[var(--well)] px-3 py-2.5">
        <Stat k="Density ρ"><Num kind="density" get={() => liveNow()?.h(HD.rho) ?? NaN} /></Stat>
        <Stat k="Specific weight γ"><Num kind="gamma" get={() => (liveNow()?.h(HD.rho) ?? NaN) * G} /></Stat>
        <Stat k="Viscosity μ"><Num kind="visc" get={() => liveNow()?.h(HD.mu) ?? NaN} /></Stat>
      </div>
    </div>
  );
}

export function Inspector() {
  const sel = useStore((s) => s.sel);
  const spec = useStore((s) => s.spec);
  const ranges = useStore((s) => s.preset.ranges);
  const dock = useStore((s) => s.dock);
  const building = useStore((s) => s.building);
  const part = sel && (sel.type === 'edge' ? spec.edges.find((e) => e.id === sel.id) : spec.nodes.find((n) => n.id === sel.id));
  return (
    <AnimatePresence>
      {sel && part && (
        <motion.aside key="insp" aria-label={`${part.label} settings`} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={uiTransition()}
          className={`panel scroll fixed right-4 top-[--top] [--top:72px] ${building ? 'max-[999px]:[--top:236px]' : 'max-[999px]:[--top:172px]'} z-20 w-[280px] overflow-y-auto px-4 pt-4 max-[699px]:left-3 max-[699px]:right-3 max-[699px]:top-auto max-[699px]:w-auto`} style={{ maxHeight: `calc(100dvh - var(--top) - ${dock ? 240 : 84}px)`, bottom: typeof innerWidth !== 'undefined' && innerWidth < 700 ? 12 : undefined }}>
          <div className="mb-3 flex items-center justify-between">
            <motion.h2 key={part.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="m-0 text-[15px] font-semibold">{part.label}</motion.h2>
            <div className="-mr-2 flex">
              {building && <button type="button" className="ctl !px-[10px]" aria-label="Delete part" onClick={() => removePart(part.id)}><Icon name="trash" size={18} /></button>}
              <button type="button" className="ctl !px-[10px]" aria-label="Close" onClick={() => select(null)}><Icon name="close" size={18} /></button>
            </div>
          </div>
          <motion.div key={part.id + 'b'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={uiTransition()} className="grid gap-3">
            {fieldsFor(spec, part.id, ranges).map((f) => <Row key={part.id + f.prop} id={part.id} f={f} />)}
            <Readouts id={part.id} type={sel.type} />
            <div className="h-px bg-line" />
            <FluidBox />
          </motion.div>
          <div className="pointer-events-none sticky bottom-0 -mx-4 h-5 rounded-b-panel bg-gradient-to-t from-pop to-transparent" />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
