/** Places probe cards near their pins without covering each other or the panels. Pure DOM, driven from the render loop. */
import { SERIES } from '@/design/colormaps';

interface Slot { el: HTMLElement | null; line: SVGPathElement | null; x: number; y: number; cx: number; cy: number; vis: boolean; seen: number }
const slots = new Map<string, Slot>();
const slot = (id: string) => { let s = slots.get(id); if (!s) { s = { el: null, line: null, x: 0, y: 0, cx: NaN, cy: NaN, vis: false, seen: 0 }; slots.set(id, s); } return s; };
export const bindCard = (id: string, el: HTMLElement | null) => { slot(id).el = el; if (!el) slot(id).cx = NaN; };
export const bindLine = (id: string, el: SVGPathElement | null) => { slot(id).line = el; };

export function placeCard(id: string, x: number, y: number, vis: boolean) {
  const s = slot(id);
  s.x = x; s.y = y; s.vis = vis; s.seen = performance.now();
}
export interface Bounds { l: number; r: number; t: number; b: number }
/** `below` prefers spots under the pipe, so cards leave the head lines clear. `avoid` holds screen points along the pipes. */
export function layoutCards(b: Bounds, dt: number, below = false, avoid: [number, number][] = []) {
  const now = performance.now();
  const live = [...slots.entries()].filter(([, s]) => s.el);
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  live.sort((p, q) => p[1].x - q[1].x);
  for (const [id, s] of live) {
    const el = s.el!;
    const show = s.vis && now - s.seen < 120;
    el.style.opacity = show ? '1' : '0';
    el.style.pointerEvents = show ? 'auto' : 'none';
    if (s.line) s.line.style.opacity = show ? '0.75' : '0';
    if (!show) { s.cx = NaN; continue; }
    const w = el.offsetWidth, h = el.offsetHeight;
    const held = !Number.isNaN(s.cx) && el.matches(':hover');
    const maxX = Math.max(b.l, b.r - w), maxY = Math.max(b.t, b.b - h);
    // Candidate spots around the pin; the first free one wins, above is preferred.
    const cand = [[-w / 2, -h - 74], [26, -h - 48], [-w - 26, -h - 48], [-w / 2, 64], [44, 34], [-w - 44, 34], [60, -h / 2], [-w - 60, -h / 2], [-w / 2, -h - 190], [-w * 1.2, -h - 150], [w * 0.2, -h - 150], [-w - 110, 40], [110, 40], [-w - 150, -h - 40], [150, -h - 40]];
    if (below) cand.unshift(...cand.splice(3, 3));
    let best = { x: 0, y: 0, c: Infinity };
    cand.forEach(([dx, dy], k) => {
      const tx = Math.min(maxX, Math.max(b.l, s.x + dx)), ty = Math.min(maxY, Math.max(b.t, s.y + dy));
      let c = k * 14 + Math.hypot(tx - s.x - dx, ty - s.y - dy);
      for (const p of placed) {
        const ox = Math.min(tx + w, p.x + p.w) - Math.max(tx, p.x) + 10, oy = Math.min(ty + h, p.y + p.h) - Math.max(ty, p.y) + 10;
        if (ox > 0 && oy > 0) c += 900 + ox * oy * 0.05;
      }
      // Pipes should stay visible; covering a stretch of one costs as much as a worse spot.
      for (const [ax, ay] of avoid) if (ax > tx - 6 && ax < tx + w + 6 && ay > ty - 8 && ay < ty + h + 8) c += 42;
      if (s.x > tx - 14 && s.x < tx + w + 14 && s.y > ty - 14 && s.y < ty + h + 14) c += 500;
      if (!Number.isNaN(s.cx)) c += Math.min(60, Math.hypot(tx - s.cx, ty - s.cy) * 0.12);
      // Cards keep the left-to-right order of their pins, so leader lines do not cross.
      for (const p of placed) if (tx < p.x - 4 && Math.abs(tx - p.x) > 8) c += 160;
      if (c < best.c) best = { x: tx, y: ty, c };
    });
    if (held) best = { x: s.cx, y: Math.min(s.cy, maxY), c: 0 };
    const k = Number.isNaN(s.cx) ? 1 : 1 - Math.exp(-dt / 0.12);
    s.cx = Number.isNaN(s.cx) ? best.x : s.cx + (best.x - s.cx) * k;
    s.cy = Number.isNaN(s.cy) || k === 1 ? best.y : s.cy + (best.y - s.cy) * k;
    el.style.transform = `translate3d(${s.cx.toFixed(1)}px, ${s.cy.toFixed(1)}px, 0)`;
    placed.push({ x: best.x, y: best.y, w, h });
    if (s.line) {
      const ax = Math.min(s.cx + w - 18, Math.max(s.cx + 18, s.x)), ay = s.y < s.cy ? s.cy : s.y > s.cy + h ? s.cy + h : s.cy + h / 2;
      const px = ay === s.cy + h / 2 ? (s.x < s.cx ? s.cx : s.cx + w) : ax;
      s.line.setAttribute('d', `M${s.x.toFixed(1)} ${s.y.toFixed(1)} L${px.toFixed(1)} ${ay.toFixed(1)}`);
      s.line.setAttribute('stroke', SERIES['ABCD'.indexOf(id) % SERIES.length]);
    }
  }
}
