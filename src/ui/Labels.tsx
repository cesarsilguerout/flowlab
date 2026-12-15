/** Small text that lives in the world: elevation ticks, hover names, head-line tags and state badges. */
import { useRef, useState } from 'react';
import { C, E, GAS_REGIMES, HD, N, PATM } from '@/solver/types';
import { toDisp, unitOf } from '@/design/units';
import { clamp } from '@/design/easing';
import { liveNow, stageNow } from '@/scene/engine';
import { useAnchor } from '@/scene/overlay';
import { useStore } from './store';
import { useTick } from './Num';
import type { Vector3 } from 'three';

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

function Ruler() {
  const u = useStore((s) => s.units), key = useStore((s) => s.stageKey), spec = useStore((s) => s.spec), S = useStore((s) => s.view.S);
  const tops = spec.nodes.map((n) => n.p[1] + (n.height ?? 0)).concat(spec.edges.flatMap((e) => (e.via ?? []).map((v) => v[1])));
  const top = Math.max(...tops, 0.1);
  const raw = top / 4, p10 = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * p10).find((k) => k >= raw) ?? raw;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const x0 = Math.min(0, ...spec.nodes.map((n) => n.p[0] - (n.kind === 'reservoir' ? Math.sqrt(n.area ?? 0) / 2 : Math.sqrt((n.area ?? 0) / Math.PI)))) - 0.95 / S;
  if (!spec.nodes.length) return null;
  return <>{ticks.map((z) => (
    <Tag key={`${key}-${z}`} at={(o) => { const st = stageNow(); if (!st || st.live.age < 1.5) return false; st.live.toScene([x0, z, 0], o); o.x += st.x; return true; }} className="num text-[11px] text-faint">
      <span className="mr-1.5 inline-block h-px w-2.5 bg-current align-middle opacity-70" />{`z ${Number(toDisp(z, 'length', u).toFixed(step < 0.1 ? 2 : 1))} ${unitOf('length', u)}`}
    </Tag>
  ))}</>;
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
  return <><Tag at={mk(C.H)} dy={-11} dx={-16} className="text-[11px] font-semibold text-amber [text-shadow:0_0_6px_#07090f]">EGL</Tag><Tag at={mk(C.HGL)} dy={12} dx={-16} className="text-[11px] font-semibold text-accent [text-shadow:0_0_6px_#07090f]">HGL</Tag></>;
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
