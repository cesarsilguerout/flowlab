import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { useTheme } from '@/design/theme';
import { useTick } from '@/ui/Num';

export interface Line { color: string; width?: number; fill?: string; dash?: number[] }
export interface Frame { x: Float64Array | number[]; ys: (Float64Array | number[] | (number | null)[])[]; y: [number, number]; xr?: [number, number]; marks?: { x: number; y: number; color: string }[] }

const AXIS = { dark: 'rgba(214,228,245,0.6)', light: 'rgba(24,42,62,0.74)' };
const GRID = { dark: 'rgba(255,255,255,0.05)', light: 'rgba(22,54,90,0.09)' };
const FONT = '11px "Instrument Sans Variable", "Instrument Sans", system-ui, sans-serif';
const tick = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(Math.abs(v) >= 10000 ? 0 : 1)}k` : Number(v.toPrecision(3)).toString()).replace('-', '−');

/** Thin uPlot wrapper, fed at 30 Hz by `data`. `hover` reports the cursor as a 0..1 fraction of the x range. */
export function Plot({ lines, data, height, hover, label }: { lines: Line[]; data: () => Frame | null; height: number; hover?: (f: number | null) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const u = useRef<uPlot | null>(null);
  const range = useRef<{ x: [number, number]; y: [number, number]; marks: Frame['marks'] }>({ x: [0, 1], y: [0, 1], marks: [] });
  const theme = useTheme((s) => s.theme);
  const key = JSON.stringify(lines);
  const hov = useRef(hover);
  hov.current = hover;
  useEffect(() => {
    const el = box.current!, AX = AXIS[theme], GR = GRID[theme];
    const p = new uPlot({
      width: Math.max(80, el.clientWidth), height, padding: [8, 10, 0, 0], legend: { show: false },
      cursor: { x: !!hov.current, y: false, points: { size: 6, fill: (_, i) => lines[i - 1]?.color ?? '#fff', stroke: () => 'transparent' }, drag: { x: false, y: false, setScale: false } },
      scales: { x: { time: false, range: () => range.current.x }, y: { range: () => range.current.y } },
      axes: [
        { stroke: AX, font: FONT, size: 22, gap: 3, space: 52, ticks: { show: false }, grid: { stroke: GR, width: 1 }, values: (_, v) => v.map(tick) },
        { stroke: AX, font: FONT, size: 44, gap: 5, space: 26, ticks: { show: false }, grid: { stroke: GR, width: 1 }, values: (_, v) => v.map(tick) },
      ],
      series: [{}, ...lines.map((l) => ({ stroke: l.color, width: l.width ?? 1.8, fill: l.fill, dash: l.dash, points: { show: false } }))],
      hooks: {
        setCursor: [(q) => { const x = q.cursor.left ?? -1; hov.current?.(x < 0 ? null : x / (q.bbox.width / devicePixelRatio)); }],
        draw: [(q) => {
          const g = q.ctx;
          for (const m of range.current.marks ?? []) {
            const X = q.valToPos(m.x, 'x', true), Y = q.valToPos(m.y, 'y', true);
            g.save(); g.fillStyle = m.color; g.shadowColor = m.color; g.shadowBlur = (theme === 'dark' ? 8 : 0) * devicePixelRatio;
            g.beginPath(); g.arc(X, Y, 3.6 * devicePixelRatio, 0, 7); g.fill(); g.restore();
          }
        }],
      },
    }, [[0, 1], ...lines.map(() => [null, null])] as uPlot.AlignedData, el);
    u.current = p;
    const ro = new ResizeObserver(() => p.setSize({ width: Math.max(80, el.clientWidth), height }));
    ro.observe(el);
    return () => { ro.disconnect(); p.destroy(); u.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, height, theme]);
  useTick(() => {
    const p = u.current;
    const f = p && data();
    if (!p || !f || f.x.length < 2 || f.ys.length !== lines.length) return;
    const x = f.xr ?? [f.x[0], f.x[f.x.length - 1]];
    range.current = { x: x[1] > x[0] ? [x[0], x[1]] : [x[0], x[0] + 1], y: f.y, marks: f.marks };
    p.setData([f.x, ...f.ys] as uPlot.AlignedData);
  });
  return <div ref={box} role="img" aria-label={label} style={{ height }} className="min-w-0" onPointerLeave={() => hover?.(null)} />;
}
