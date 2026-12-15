import { useEffect, useRef } from 'react';
import { digitsOf, fmtNum, toDisp, unitOf, type Kind } from '@/design/units';
import { useStore } from './store';

type Tick = (dt: number) => void;
const ticks = new Set<Tick>();
let last = 0, raf = 0;
function loop(t: number) {
  raf = requestAnimationFrame(loop);
  if (t - last < 30) return;
  const dt = Math.min((t - last) / 1000, 0.2);
  last = t;
  ticks.forEach((f) => f(dt));
}
/** ~30 Hz ticker shared by every readout and chart. */
export function useTick(fn: Tick) {
  const r = useRef(fn);
  r.current = fn;
  useEffect(() => {
    const f: Tick = (dt) => r.current(dt);
    ticks.add(f);
    if (!raf) raf = requestAnimationFrame(loop);
    return () => { ticks.delete(f); };
  }, []);
}

/** A live number that glides to its value. Width is held by tabular figures and a minimum character count. */
export function Num({ get, kind, digits, width, unit = true, className = '' }: { get: () => number; kind: Kind; digits?: number; width?: number; unit?: boolean; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const v = useRef(NaN);
  const u = useStore((s) => s.units);
  useTick((dt) => {
    const t = get();
    if (!Number.isFinite(t)) { v.current = NaN; if (el.current && el.current.textContent !== '–') el.current.textContent = '–'; return; }
    v.current = Number.isFinite(v.current) ? t + (v.current - t) * Math.exp(-dt / 0.09) : t;
    const s = fmtNum(toDisp(v.current, kind, u), digits ?? digitsOf(kind, u));
    if (el.current && el.current.textContent !== s) el.current.textContent = s;
  });
  const un = unitOf(kind, u);
  return (
    <span className={`num whitespace-nowrap ${className}`}>
      <span ref={el} style={width ? { display: 'inline-block', minWidth: `${width}ch`, textAlign: 'right' } : undefined} />
      {unit && un && <span className="unit">{un}</span>}
    </span>
  );
}
