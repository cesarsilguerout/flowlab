/** Small text that lives in the world: elevation ticks, hover names, head-line tags and state badges. */
import { ROW_BELOW } from '@/design/layout';
import { useRef, useState } from 'react';
import { C, E, GAS_REGIMES, HD, N, PATM } from '@/solver/types';
import { toDisp, unitOf } from '@/design/units';
import { clamp } from '@/design/easing';
import { liveNow, stageNow } from '@/scene/engine';
import { useAnchor, useOverlayFrame } from '@/scene/overlay';
import { measureRuler, RULER_MAX, rulerStep, rulerTicks } from '@/scene/ruler';
import { get, useStore } from './store';
import { useTick } from './Num';
import { Vector3 } from 'three';

const AT = new Vector3();

function Tag({ at, children, className = '', dy = 0, dx = 0 }: { at: (o: Vector3) => boolean; children: React.ReactNode; className?: string; dy?: number; dx?: number }) {
  const el = useRef<HTMLDivElement>(null);
  useAnchor(at, (x, y, v) => {
    const e = el.current;
    if (!e) return;
    e.style.opacity = v ? '1' : '0';
    if (v) e.style.transform = `translate3d(${(x + dx).toFixed(1)}px, ${(y + dy).toFixed(1)}px, 0) translate(-50%, -50%)`;
  });
  return <div ref={el} className={`absolute left-0 top-0 whitespace-nowrap opacity-0 transition-opacity duration-200 ${className}`}>{children}</div>;
}

/** Elevation ticks for the parts on screen. Written straight to the DOM, so moving the camera never re-renders React. */
function Ruler() {
  const u = useStore((s) => s.units);
  const root = useRef<HTMLDivElement>(null);
  const step = useRef({ v: 0, key: -1 });
  useOverlayFrame((camera, w, h) => {
    const els = root.current?.children;
    if (!els) return;
    const s = get(), st = stageNow(), on = new Set<number>();
    const narrow = w < ROW_BELOW, b = h - (w < 700 ? 0 : s.dock ? 224 : 72);
    const R = st?.live.ready && st.live.age >= 1.5
      ? measureRuler(st, camera, w, h, { l: 0, r: w, t: 0, b }, { l: narrow ? 48 : 216, r: w - (s.sel && w >= 700 ? 350 : 48), t: 0, b })
      : null;
    if (st && R) {
      if (step.current.key !== st.live.view.S) step.current = { v: 0, key: st.live.view.S };
      const d = (step.current.v = rulerStep(R.hi - R.lo, R.pxPerM, step.current.v));
      const digits = Math.max(d < 0.1 ? 2 : 1, u === 'SI' ? Math.ceil(-Math.log10(d) - 1e-9) : 0);
      for (const z of rulerTicks(R.lo, R.hi, d)) {
        // A height keeps its own element while the range slides, so labels fade in and out instead of jumping.
        const i = ((Math.round(z / d) % RULER_MAX) + RULER_MAX) % RULER_MAX, e = els[i] as HTMLElement;
        st.live.toScene([0, z, 0], AT);
        AT.x = R.x + st.x;
        AT.project(camera);
        const y = ((1 - AT.y) / 2) * h;
        // Keep clear of the header line at the top centre.
        if (AT.z >= 1 || y < (Math.abs(AT.x) * w < 640 ? 108 : 8) || y > b - 8) continue;
        on.add(i);
        const text = `z ${Number(toDisp(z, 'length', u).toFixed(digits))} ${unitOf('length', u)}`, t = e.lastChild as HTMLElement;
        if (t.textContent !== text) t.textContent = text;
        e.style.transform = `translate3d(${(((AT.x + 1) / 2) * w).toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }
    for (let i = 0; i < els.length; i++) (els[i] as HTMLElement).style.opacity = on.has(i) ? '1' : '0';
  });
  return (
    <div ref={root} data-ruler="">
      {Array.from({ length: RULER_MAX }, (_, i) => (
        <div key={i} className="num absolute left-0 top-0 whitespace-nowrap text-[11px] text-mute opacity-0 transition-opacity [text-shadow:0_0_3px_var(--halo),0_0_6px_var(--halo),0_0_10px_var(--halo)] duration-200">
          <span className="mr-1.5 inline-block h-px w-2.5 bg-current align-middle opacity-70" /><span />
        </div>
      ))}
    </div>
  );
}

function Hover() {
  const h = useStore((s) => s.hover), spec = useStore((s) => s.spec);
  const part = h && [...spec.edges, ...spec.nodes].find((x) => x.id === h.id);
  if (!h || !part) return null;
  return (
    <Tag dy={-30} at={(o) => {
      const st = stageNow();
      if (!st) return false;
      const l = st.live;
      if (h.type === 'edge') { const i = l.eIdx(h.id); if (i < 0) return false; l.posAt(i, 0.5, o); o.y += l.rOf(l.at(i, 0.5, C.D)) * (part.kind === 'valve' || part.kind === 'pump' ? 4.6 : 1.4); }
      else { const i = l.nIdx(h.id); if (i < 0) return false; o.copy(l.nodePos[i]); o.y += ((part as { height?: number }).height ?? 0.1) * l.view.S; }
      o.x += st.x;
      return true;
    }} className="panel !rounded-lg px-2.5 py-1 text-[12px] text-ink">{part.label}</Tag>
  );
}

function HeadTags() {
  const on = useStore((s) => s.layers.heads && !s.spec.gas && s.preset.flowPath.length > 0);
  if (!on) return null;
  const mk = (c: number) => (o: Vector3) => {
    const st = stageNow();
    const path = useStore.getState().preset.flowPath;
    if (!st?.live.ready || st.live.age < 1.6) return false;
    const l = st.live, i = l.eIdx(path[0]);
    if (i < 0) return false;
    l.posAt(i, 0.03, o);
    o.y = (l.at(i, 0.03, C.z) + (l.at(i, 0.03, c) - l.at(i, 0.03, C.z)) * l.view.headScale - l.view.origin[1]) * l.view.S;
    o.x += st.x;
    return true;
  };
  return <><Tag at={mk(C.H)} dy={-11} dx={-16} className="text-[11px] font-semibold text-amber [text-shadow:0_0_6px_var(--halo)]">EGL</Tag><Tag at={mk(C.HGL)} dy={12} dx={-16} className="text-[11px] font-semibold text-accent [text-shadow:0_0_6px_var(--halo)]">HGL</Tag></>;
}

interface Badge { key: string; text: string; warn?: boolean; e: number; s: number }
function Badges() {
  const [list, setList] = useState<Badge[]>([]);
  const t = useRef(0);
  const sig = useRef('');
  useTick((dt) => {
    t.current += dt;
    if (t.current < 0.2) return;
    t.current = 0;
    const l = liveNow();
    if (!l?.ready || l.age < 1.8) { if (sig.current) { sig.current = ''; setList([]); } return; }
    const out: Badge[] = [];
    const pv = l.h(HD.Pvap) - PATM;
    if (l.spec.gas) {
      const r = Math.round(l.h(HD.gasRegime));
      if (r >= 1) out.push({ key: 'gas', text: r >= 2 ? `M = 1 · ${GAS_REGIMES[r]}` : `${GAS_REGIMES[r]}, M ${l.at(0, 0.4, C.M).toFixed(2)} at throat`, e: 0, s: 0.4, warn: false });
    } else l.spec.edges.forEach((e, i) => {
      if (l.e(i, E.dry) > 0.5) return;
      if (l.e(i, E.minP) < pv) out.push({ key: 'c' + e.id, text: 'Cavitation', warn: true, e: i, s: l.e(i, E.minS) });
      else if (e.kind === 'pipe' && l.e(i, E.Re) > 2300 && l.e(i, E.Re) < 4000) out.push({ key: 'r' + e.id, text: 'Transitional', e: i, s: 0.5 });
    });
    l.spec.nodes.forEach((n, i) => { if (n.kind === 'tank' && l.n(i, N.empty) > 0.5 && l.n(i, N.level) < 0.004) { const e = l.spec.edges.findIndex((x) => x.from === n.id); if (e >= 0) out.push({ key: 'e' + n.id, text: `${n.label} empty`, e, s: 0 }); } });
    const k = out.map((b) => b.key + b.text + b.s.toFixed(1)).join('|');
    if (k !== sig.current) { sig.current = k; setList(out.slice(0, 4)); }
  });
  return <>{list.map((b) => (
    <Tag key={b.key} dy={34} at={(o) => { const st = stageNow(); if (!st || b.e >= st.live.nE) return false; st.live.posAt(b.e, clamp(b.s), o); o.y -= st.live.rOf(st.live.at(b.e, clamp(b.s), C.D)); o.x += st.x; return true; }}
      className={`panel !rounded-full px-3 py-1 text-[12px] font-medium ${b.warn ? 'text-warn' : 'text-ink'}`}>{b.text}</Tag>
  ))}</>;
}

export function Labels() {
  return <div className="pointer-events-none fixed inset-0 z-[5] overflow-hidden"><Ruler /><HeadTags /><Badges /><Hover /></div>;
}
