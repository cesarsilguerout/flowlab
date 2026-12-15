import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { C } from '@/solver/types';
import { pShown } from '@/design/units';
import { useSeries } from '@/design/colormaps';
import { liveNow, select } from '@/scene/engine';
import { uiTransition } from '@/design/easing';
import { setS, useStore, type Probe } from './store';
import { bindCard, bindLine } from './probeLayout';
import { Num, useTick } from './Num';
import { Icon } from './icons';
import { MathCard } from './MathCard';

export const regime = (re: number) => (re < 2300 ? 'Laminar' : re < 4000 ? 'Transitional' : 'Turbulent');

function Spark({ id, color }: { id: string; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const t = useRef(0);
  useTick((dt) => {
    t.current += dt;
    const l = liveNow(), cv = ref.current;
    if (t.current < 0.1 || !l || !cv) return;
    t.current = 0;
    const g = cv.getContext('2d')!;
    const W = cv.width, H = cv.height;
    const y = l.series(l.nN + l.nE + 'ABCD'.indexOf(id) * 2).slice(-240);
    g.clearRect(0, 0, W, H);
    if (y.length < 3) return;
    let lo = Infinity, hi = -Infinity;
    for (const v of y) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!Number.isFinite(lo)) return;
    if (hi - lo < 50) { const m = (hi + lo) / 2; lo = m - 25; hi = m + 25; }
    g.strokeStyle = color; g.lineWidth = 2.4; g.lineJoin = 'round'; g.beginPath();
    let pen = false;
    for (let i = 0; i < y.length; i++) { if (!Number.isFinite(y[i])) { pen = false; continue; } const X = (i / (y.length - 1)) * W, Y = H - 4 - ((y[i] - lo) / (hi - lo)) * (H - 8); if (pen) g.lineTo(X, Y); else g.moveTo(X, Y); pen = true; }
    g.stroke();
  });
  return <canvas ref={ref} width={288} height={44} className="block h-[22px] w-full" aria-hidden="true" />;
}

function Card({ p, compact }: { p: Probe; compact: boolean }) {
  const abs = useStore((s) => s.abs);
  const gas = useStore((s) => !!s.spec.gas);
  const math = useStore((s) => s.mathProbe === p.id);
  const color = useSeries()['ABCD'.indexOf(p.id)];
  const rg = useRef<HTMLSpanElement>(null);
  const at = (c: number) => () => { const l = liveNow(); const i = l?.eIdx(p.edge) ?? -1; return l?.ready && i >= 0 ? l.at(i, p.s, c) : NaN; };
  useTick(() => { const r = at(C.Re)(); const t = !Number.isFinite(r) || r < 1 ? 'Still' : regime(r); if (rg.current && rg.current.textContent !== t) rg.current.textContent = t; });
  const R = ({ k, children }: { k: string; children: React.ReactNode }) => <div className="flex items-baseline justify-between gap-2"><span className="text-faint">{k}</span>{children}</div>;
  return (
    <div ref={(el) => bindCard(p.id, el)} className="absolute left-0 top-0 z-10 opacity-0 transition-opacity duration-200">
      <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={uiTransition()} className="panel w-[178px] overflow-hidden px-3 pb-2 pt-1">
        <div className="-mr-2 flex items-center">
          <span className="mr-2 h-2.5 w-2.5 rounded-full" style={{ background: color }} />
          <span className="font-semibold">Pin {p.id}</span>
          <button type="button" aria-label={`Show the math at pin ${p.id}`} aria-pressed={math} className="ctl ml-auto !px-[9px]" onClick={() => { if (!math) select(null); setS({ mathProbe: math ? null : p.id }); }}><Icon name="math" size={16} /></button>
          <button type="button" aria-label={`Remove pin ${p.id}`} className="ctl !px-[9px]" onClick={() => setS({ probes: useStore.getState().probes.filter((q) => q.id !== p.id), ...(math ? { mathProbe: null } : {}) })}><Icon name="close" size={14} /></button>
        </div>
        <div className="grid gap-[3px] text-[12px]">
          <R k={abs ? 'P abs' : 'P gauge'}><Num kind="pressure" get={() => pShown(at(C.P)(), abs)} className="text-[13px] text-ink" /></R>
          <R k="V"><Num kind="velocity" get={() => Math.abs(at(C.V)())} /></R>
          {gas ? <R k="Mach"><Num kind="mach" get={at(C.M)} /></R> : <R k="Total head"><Num kind="head" get={at(C.H)} /></R>}
        </div>
        <div className={`more grid ${compact ? 'is-compact' : ''}`}><div className="grid min-h-0 gap-[3px] overflow-hidden pt-[3px] text-[12px]">
          <R k="ρ"><Num kind="density" get={at(C.rho)} /></R>
          <R k="Re"><span className="flex items-baseline gap-1.5"><span ref={rg} className="text-[11px] text-mute" /><Num kind="re" get={at(C.Re)} /></span></R>
        </div></div>
        <div className="mt-1"><Spark id={p.id} color={color} /></div>
      </motion.div>
    </div>
  );
}

export function ProbeCards() {
  const probes = useStore((s) => s.probes);
  const spec = useStore((s) => s.spec);
  const [h, setH] = useState(innerHeight);
  useEffect(() => { const f = () => setH(innerHeight); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  const ok = probes.filter((p) => spec.edges.some((e) => e.id === p.edge));
  // While the math is open, only the pin it explains keeps its card.
  const math = useStore((s) => s.mathProbe);
  const shown = math ? ok.filter((p) => p.id === math) : ok;
  return (
    <div className="pointer-events-none fixed inset-0 z-10">
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        {shown.map((p) => <path key={p.id} ref={(el) => bindLine(p.id, el)} fill="none" strokeWidth={1.2} strokeDasharray="2 4" strokeLinecap="round" style={{ opacity: 0, transition: 'opacity 200ms' }} />)}
      </svg>
      <AnimatePresence>{shown.map((p) => <Card key={p.id} p={p} compact={h < 800 || ok.length > 2} />)}</AnimatePresence>
      <MathCard />
    </div>
  );
}
/** Next free pin on the pipe currently selected, or the middle of the flow path. */
export function addPin() {
  const s = useStore.getState();
  const id = [...'ABCD'].find((c) => !s.probes.some((p) => p.id === c));
  if (!id || !s.spec.edges.length) return;
  const path = s.preset.flowPath.filter((e) => s.spec.edges.some((x) => x.id === e));
  const used = s.probes.map((p) => p.edge);
  const edge = s.sel?.type === 'edge' ? s.sel.id : path.find((e) => !used.includes(e) && s.spec.edges.find((x) => x.id === e)?.kind === 'pipe') ?? path[0] ?? s.spec.edges[0].id;
  const spots = [0.5, 0.2, 0.8, 0.35, 0.65];
  setS({ probes: [...s.probes, { id, edge, s: spots.find((x) => !s.probes.some((p) => p.edge === edge && Math.abs(p.s - x) < 0.1)) ?? 0.5 }] });
}
