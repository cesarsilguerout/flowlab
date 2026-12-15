import { useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { C, E, STATIONS, type NetSpec } from '@/solver/types';
import { seriesNow, useSeries } from '@/design/colormaps';
import { useTheme } from '@/design/theme';
import { pShown, toDisp, unitOf, type Kind } from '@/design/units';
import { approach, uiTransition } from '@/design/easing';
import { liveNow } from '@/scene/engine';
import { setS, useStore } from '@/ui/store';
import { Icon } from '@/ui/icons';
import { useTick } from '@/ui/Num';
import { atCurrentLevels, evaluate } from '@/learn/whatif';
import { Plot, type Frame, type Line } from './Plot';

const PH = 152;
const hold = (f: number | null) => { if (useStore.getState().scrub !== f) setS({ scrub: f }); };

/** Eases axis limits while a system changes, and starts fresh for a new system. */
function useSpan() {
  const r = useRef<[number, number] | null>(null);
  const owner = useRef<unknown>(null);
  return (lo: number, hi: number, pad = 0.08): [number, number] => {
    const l = liveNow();
    if (owner.current !== l) { owner.current = l; r.current = null; }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return r.current ?? [0, 1];
    let a = lo, b = hi;
    if (b - a < 1e-9 + Math.abs(b) * 1e-3) { const m = Math.max(Math.abs(b) * 0.05, 1e-3); a -= m; b += m; }
    const d = (b - a) * pad;
    a -= d; b += d;
    r.current = r.current ? [approach(r.current[0], a, 0.15, 0.033), approach(r.current[1], b, 0.15, 0.033)] : [a, b];
    return r.current;
  };
}
const ext = (ys: ArrayLike<number | null>[]) => { let lo = Infinity, hi = -Infinity; for (const y of ys) for (let i = 0; i < y.length; i++) { const v = y[i]; if (v !== null && Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } } return [lo, hi] as const; };

type Src = { kind: Kind; get: (o: { e: number; s: number }) => number };
function PathPlot({ title, lines, src, zero }: { title: string; lines: (Line & { name?: string })[]; src: Src[]; zero?: boolean }) {
  const u = useStore((s) => s.units);
  const span = useSpan();
  const data = (): Frame | null => {
    const l = liveNow(), s = useStore.getState();
    if (!l?.ready) return null;
    const ids = s.preset.flowPath.map((id) => l.eIdx(id)).filter((i) => i >= 0);
    if (!ids.length) return null;
    const per = Math.max(10, Math.min(STATIONS, Math.floor(260 / ids.length)));
    const x: number[] = [], ys: number[][] = src.map(() => []);
    let d = 0;
    const marks: NonNullable<Frame['marks']> = [];
    for (const i of ids) {
      const L = l.e(i, E.L);
      for (let k = 0; k < per; k++) {
        const t = k / (per - 1);
        x.push(toDisp(d + t * L, 'length', u) + k * 1e-9);
        src.forEach((q, j) => ys[j].push(toDisp(q.get({ e: i, s: t }), q.kind, u)));
      }
      s.probes.forEach((p) => { if (l.eIdx(p.edge) === i) marks.push({ x: toDisp(d + p.s * L, 'length', u), y: toDisp(src[0].get({ e: i, s: p.s }), src[0].kind, u), color: seriesNow()['ABCD'.indexOf(p.id)] }); });
      d += L;
    }
    const [lo, hi] = ext(ys);
    return { x, ys, y: span(zero ? Math.min(0, lo) : lo, hi), marks };
  };
  return (
    <Cell title={title} unit={unitOf(src[0].kind, u)} legend={lines.filter((l) => l.name).map((l) => ({ c: l.color, n: l.name! }))}>
      <Plot label={`${title} along the flow path`} lines={lines} data={data} height={PH} hover={hold} />
    </Cell>
  );
}
function Cell({ title, unit, legend, children, extra }: { title: string; unit?: string; legend?: { c: string; n: string }[]; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex h-7 items-center gap-2 pl-2 pr-1 text-[12px]">
        <span className="whitespace-nowrap text-ink">{title}</span>{unit && <span className="text-faint">{unit}</span>}
        <span className="ml-auto flex gap-2.5 max-[999px]:hidden">{legend?.map((l) => <span key={l.n} className="flex items-center gap-1 whitespace-nowrap text-mute"><i className="h-[3px] w-3 rounded" style={{ background: l.c }} />{l.n}</span>)}</span>
        {extra}
      </div>
      {children}
    </div>
  );
}

type Tab = 'level' | 'flow' | 'pins' | 'pump' | 'budget';
const TL: Record<Tab, string> = { level: 'Level', flow: 'Flow', pins: 'Pins', pump: 'Pump', budget: 'Losses' };

function TimePlot({ tab }: { tab: 'level' | 'flow' | 'pins' }) {
  const u = useStore((s) => s.units);
  const abs = useStore((s) => s.abs);
  const spec = useStore((s) => s.spec);
  const probes = useStore((s) => s.probes);
  const path = useStore((s) => s.preset.flowPath);
  const span = useSpan();
  const SERIES = useSeries();
  const cols = useMemo(() => {
    const nN = spec.nodes.length, nE = spec.edges.length;
    if (tab === 'level') return spec.nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.kind === 'tank').map(({ i }, k) => ({ c: i, color: SERIES[k % 4], kind: 'length' as Kind }));
    if (tab === 'flow') {
      const pick = spec.edges.map((e, i) => ({ e, i })).filter(({ e }) => (spec.edges.some((x) => x.kind === 'valve') ? e.kind === 'valve' || e.kind === 'pump' : e.id === path[0])).slice(0, 4);
      return pick.map(({ i }, k) => ({ c: nN + i, color: SERIES[k % 4], kind: 'flow' as Kind }));
    }
    return probes.map((p) => { const k = 'ABCD'.indexOf(p.id); return { c: nN + nE + k * 2, color: SERIES[k], kind: 'pressure' as Kind }; });
  }, [tab, spec.nodes.length, spec.edges.length, probes.map((p) => p.id).join(), path, SERIES]);
  const data = (): Frame | null => {
    const l = liveNow();
    if (!l?.ready || l.hist.n < 2) return null;
    const t = l.series(-1);
    const step = Math.max(1, Math.ceil(t.length / 320));
    const take = (a: Float64Array) => { const o: number[] = []; for (let i = (a.length - 1) % step; i < a.length; i += step) o.push(a[i]); return o; };
    const ys = cols.map((c) => take(l.series(c.c)).map((v) => (Number.isFinite(v) ? toDisp(c.kind === 'pressure' ? pShown(v, abs) : v, c.kind, u) : null)));
    const [lo, hi] = ext(ys);
    const x = take(t);
    const end = x[x.length - 1];
    return { x, ys, y: span(tab === 'pins' ? lo : Math.min(0, lo), hi), xr: [Math.max(0, Math.min(x[0], end - 10)), Math.max(end, 10)] };
  };
  if (!cols.length) return <div className="grid place-items-center text-[12px] text-faint" style={{ height: PH }}>{tab === 'pins' ? 'Add a pin to record it here.' : ''}</div>;
  return <Plot key={tab} label={`${TL[tab]} over time`} lines={cols.map((c) => ({ color: c.color }))} data={data} height={PH} />;
}

/** Pump curve against the system curve. The system curve is traced by sweeping pump speed through the real solver. */
function PumpPlot() {
  const u = useStore((s) => s.units);
  const spec = useStore((s) => s.spec);
  const span = useSpan();
  const SERIES = useSeries(), light = useTheme((s) => s.theme === 'light');
  const curve = useRef<{ q: number[]; h: number[] }>({ q: [], h: [] });
  const job = useRef<{ spec: NetSpec; n: number; q: number[]; h: number[] } | null>(null);
  const i = spec.edges.findIndex((e) => e.kind === 'pump');
  useMemo(() => { job.current = { spec: atCurrentLevels(spec), n: 0, q: [], h: [] }; }, [spec]);
  useTick(() => {
    // One operating point per tick keeps the main thread free.
    const j = job.current;
    if (!j || i < 0) return;
    const n = 0.15 + j.n * 0.11;
    const r = evaluate({ ...j.spec, edges: j.spec.edges.map((e, k) => (k === i ? { ...e, speed: n } : e)) });
    const Q = r.edge(i, E.Q), H = r.edge(i, E.hPump);
    if (Q > 1e-7) { j.q.push(Q); j.h.push(H); }
    j.n++;
    if (j.n > 12) { curve.current = { q: j.q, h: j.h }; job.current = null; }
  });
  const data = (): Frame | null => {
    const l = liveNow();
    if (!l?.ready || i < 0) return null;
    const e = l.spec.edges[i], n = l.e(i, E.speed), H0 = (e.H0 ?? 0) * n * n, a = e.a ?? 1;
    const Qm = Math.sqrt((e.H0 ?? 1) / a) * 1.32;
    const x: number[] = [], p: (number | null)[] = [], s: (number | null)[] = [];
    const c = curve.current;
    for (let k = 0; k <= 90; k++) {
      const Q = (k / 90) * Qm, h = H0 - a * Q * Q;
      x.push(toDisp(Q, 'flow', u));
      p.push(h >= 0 ? toDisp(h, 'head', u) : null);
      let sv: number | null = null;
      for (let m = 1; m < c.q.length; m++) if (Q >= c.q[m - 1] && Q <= c.q[m]) { const t = (Q - c.q[m - 1]) / (c.q[m] - c.q[m - 1] || 1); sv = c.h[m - 1] + (c.h[m] - c.h[m - 1]) * t; }
      s.push(sv === null ? null : toDisp(sv, 'head', u));
    }
    return { x, ys: [p, s], y: span(0, toDisp((e.H0 ?? 1) * Math.max(1, n * n) * 1.05, 'head', u), 0), marks: [{ x: toDisp(l.e(i, E.Q), 'flow', u), y: toDisp(l.e(i, E.hPump), 'head', u), color: light ? '#12202f' : '#ffffff' }] };
  };
  return <Plot label="Pump curve and system curve" lines={[{ color: SERIES[0] }, { color: SERIES[1], dash: [5, 4] }]} data={data} height={PH} />;
}

/** Where the pump's head goes, part by part. */
function Budget() {
  const u = useStore((s) => s.units);
  const ids = useStore((s) => s.preset.flowPath);
  const spec = useStore((s) => s.spec);
  const rows = ids.map((id) => spec.edges.find((e) => e.id === id)!).filter((e) => e && e.kind !== 'pump');
  const SERIES = useSeries();
  const bars = useRef<(HTMLDivElement | null)[]>([]);
  const nums = useRef<(HTMLSpanElement | null)[]>([]);
  useTick(() => {
    const l = liveNow();
    if (!l?.ready) return;
    const h = rows.map((e) => l.e(l.eIdx(e.id), E.hL));
    const m = Math.max(...h, 1e-6), sum = h.reduce((a, b) => a + b, 0) || 1;
    h.forEach((v, k) => {
      const b = bars.current[k], n = nums.current[k];
      if (b) b.style.transform = `scaleX(${Math.max(0.004, v / m)})`;
      if (n) { const t = `${toDisp(v, 'head', u).toFixed(2)} ${unitOf('head', u)}  ${Math.round((v / sum) * 100)}%`; if (n.textContent !== t) n.textContent = t; }
    });
  });
  return (
    <div className="scroll grid content-start gap-[5px] overflow-y-auto px-2 pt-1 text-[12px]" style={{ height: PH }}>
      {rows.map((e, k) => (
        <div key={e.id} className="grid grid-cols-[84px_1fr_92px] items-center gap-2">
          <span className="truncate text-mute">{e.label}</span>
          <span className="h-[7px] overflow-hidden rounded bg-tint/[0.06]"><div ref={(x) => { bars.current[k] = x; }} className="h-full origin-left rounded transition-transform duration-150" style={{ background: SERIES[1] }} /></span>
          <span ref={(x) => { nums.current[k] = x; }} className="num whitespace-pre text-right text-[11px]" />
        </div>
      ))}
    </div>
  );
}

export function Dock() {
  const SERIES = useSeries(), light = useTheme((s) => s.theme === 'light');
  const open = useStore((s) => s.dock);
  const gas = useStore((s) => !!s.spec.gas);
  const abs = useStore((s) => s.abs);
  const hasPump = useStore((s) => s.spec.edges.some((e) => e.kind === 'pump'));
  const hasTank = useStore((s) => s.spec.nodes.some((n) => n.kind === 'tank'));
  const hasPath = useStore((s) => s.preset.flowPath.length > 0 && s.spec.edges.length > 0);
  const tabs: Tab[] = [...(hasPump ? (['pump', 'budget'] as Tab[]) : []), ...(hasTank ? (['level'] as Tab[]) : []), ...(gas ? [] : (['flow'] as Tab[])), 'pins'];
  const [want, setWant] = useState<Tab>('level');
  const tab = tabs.includes(want) ? want : tabs[0];
  const L = (c: number) => ({ e, s }: { e: number; s: number }) => liveNow()!.at(e, s, c);
  return (
    <div className="pointer-events-none fixed bottom-4 left-4 right-[172px] z-20 max-[699px]:hidden">
      <AnimatePresence initial={false} mode="popLayout">
        {open ? (
          <motion.section key="dock" aria-label="Charts" initial={{ opacity: 0, y: 60 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 60 }} transition={uiTransition()} className="panel pointer-events-auto relative flex h-[200px] gap-1 p-2 pt-1.5">
            {hasPath ? <>
              <PathPlot key={gas ? 'pg' : 'p'} title="Pressure" lines={[{ color: light ? '#b32f7c' : '#dc5fb0' }]} src={[{ kind: 'pressure', get: (o) => pShown(L(C.P)(o), abs) }]} />
              <PathPlot key={gas ? 'vg' : 'v'} title="Velocity" zero lines={[{ color: SERIES[0] }]} src={[{ kind: 'velocity', get: (o) => Math.abs(L(C.V)(o)) }]} />
              {gas
                ? <PathPlot key="m" title="Mach" zero lines={[{ color: SERIES[1] }]} src={[{ kind: 'mach', get: L(C.M) }]} />
                : <PathPlot key="h" title="Head" lines={[{ color: SERIES[0], name: 'HGL' }, { color: SERIES[1], name: 'EGL' }, { color: light ? 'rgba(24,42,62,0.55)' : 'rgba(214,228,245,0.45)', name: 'z', dash: [4, 4] }]} src={[{ kind: 'head', get: L(C.HGL) }, { kind: 'head', get: L(C.H) }, { kind: 'head', get: L(C.z) }]} />}
            </> : <div className="grid flex-[3] place-items-center text-mute">Connect two parts to see the flow path here.</div>}
            <div className="min-w-0 flex-[1.15] max-[899px]:flex-[2]">
              <div className="flex h-7 items-center pl-2">
                <div role="tablist" aria-label="Time series" className="flex gap-0.5">
                  {tabs.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setWant(t)} className={`tiny relative h-7 rounded-tab px-2 text-[12px] before:absolute before:-inset-y-[7px] before:inset-x-0 ${t === tab ? 'bg-accent/[0.14] text-ink' : 'text-mute hover:text-ink'}`}>{TL[t]}</button>)}
                </div>
                <button type="button" aria-label="Hide charts" className="tiny relative ml-auto grid h-7 w-8 place-items-center rounded-tab text-mute before:absolute before:-inset-[6px] hover:text-ink" onClick={() => setS({ dock: false, scrub: null })}><Icon name="down" size={16} /></button>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
                  {tab === 'pump' ? <PumpPlot /> : tab === 'budget' ? <Budget /> : <TimePlot tab={tab} />}
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.section>
        ) : (
          <motion.button key="tab" type="button" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} transition={uiTransition()} className="glass ctl pointer-events-auto !rounded-ctl" onClick={() => setS({ dock: true })}><Icon name="up" size={16} />Charts</motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
