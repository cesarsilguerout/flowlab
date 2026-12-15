/** Which heights the elevation ruler shows, and where it stands: only the parts on screen, always inside the free area. */
import * as THREE from 'three';
import { C } from '@/solver/types';
import type { Stage } from './engine';

export interface Rect { l: number; r: number; t: number; b: number }
export const RULER_MAX = 12;
/** Pixels between two ticks: closer than this is unreadable. */
const MIN_GAP = 30;
const MAX_STEPS = 5;

/** A round step (1, 2 or 5 × 10ⁿ) that covers `span` in a few ticks and keeps them at least MIN_GAP apart. */
export function rulerStep(span: number, pxPerM: number, prev = 0) {
  const need = Math.max(span / MAX_STEPS, MIN_GAP / Math.max(pxPerM, 1e-6), 1e-6);
  // Keep the last step while it still fits, so the idle camera drift cannot make the labels flicker.
  if (prev >= need * 0.9 && prev <= need * 2.8) return prev;
  const p = 10 ** Math.floor(Math.log10(need));
  return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= need * 0.999) ?? need;
}
/** Round heights inside [lo, hi]. A flat system has none, so it gets its own height. */
export function rulerTicks(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-6); k <= Math.floor(hi / step + 1e-6) && out.length < RULER_MAX; k++) out.push(k * step);
  return out.length ? out : [(lo + hi) / 2];
}

const P = new THREE.Vector3(), Q = new THREE.Vector3();
export interface Ruler { x: number; lo: number; hi: number; pxPerM: number }

/** Heights (m) and stand position (scene x) of the ruler, or null when no part is on screen. */
export function measureRuler(stage: Stage, camera: THREE.Camera, w: number, h: number, view: Rect, free: Rect): Ruler | null {
  const l = stage.live, { S, origin } = l.view;
  let lo = Infinity, hi = -Infinity, x0 = Infinity, x1 = -Infinity;
  const see = (x: number, y: number, z: number) => {
    Q.set(x + stage.x, y, z).project(camera);
    const sx = ((Q.x + 1) / 2) * w, sy = ((1 - Q.y) / 2) * h;
    if (Q.z >= 1 || sx < view.l || sx > view.r || sy < view.t || sy > view.b) return;
    lo = Math.min(lo, y); hi = Math.max(hi, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x);
  };
  l.spec.edges.forEach((_, i) => {
    for (let k = 0; k <= 24; k++) {
      const s = k / 24, r = l.rOf(l.at(i, s, C.D));
      l.posAt(i, s, P);
      see(P.x, P.y - r, P.z); see(P.x, P.y + r, P.z);
    }
  });
  l.spec.nodes.forEach((n, i) => {
    const p = l.nodePos[i];
    if (n.kind === 'plenum') {
      // Same size and place as the drawn plenum in Vessels.tsx.
      const e = l.spec.edges.findIndex((x) => x.from === n.id), r = e >= 0 ? l.rOf(l.at(e, 0, C.D)) * 1.28 : 0.6;
      for (let k = -4; k <= 4; k++) for (const a of [-r, 0, r]) see(p.x - 1.1 * r + (k / 4) * 1.5 * r, p.y + a, p.z);
      return;
    }
    if (n.kind !== 'tank' && n.kind !== 'reservoir') { see(p.x, p.y, p.z); return; }
    const r = (n.kind === 'tank' ? Math.sqrt((n.area ?? 0.3) / Math.PI) : Math.sqrt(n.area ?? 0.3) / 2) * S, H = (n.height ?? 1) * S;
    for (let k = 0; k <= 10; k++) for (const a of [-r, 0, r]) see(p.x + a, p.y + (H * k) / 10, p.z);
  });
  if (lo > hi) return null;
  const mid = (lo + hi) / 2;
  const px = (x: number, y: number) => { Q.set(x + stage.x, y, 0).project(camera); return [((Q.x + 1) / 2) * w, ((1 - Q.y) / 2) * h, Q.z]; };
  const inside = (x: number) => [lo, mid, hi].every((y) => { const [a, , z] = px(x, y); return z < 1 && a >= free.l && a <= free.r; });
  // Stand just left of the parts. If that is off screen or behind a panel, slide toward them until it shows.
  let x = x0 - 0.95;
  if (!inside(x)) {
    const end = x1 + 0.95, N = 24;
    let k = 1;
    while (k <= N && !inside(x + ((end - x) * k) / N)) k++;
    if (k <= N) {
      let a = x + ((end - x) * (k - 1)) / N, b = x + ((end - x) * k) / N;
      for (let j = 0; j < 8; j++) { const m = (a + b) / 2; if (inside(m)) b = m; else a = m; }
      x = b;
    }
  }
  const pxPerM = Math.abs(px(x, mid + 0.05)[1] - px(x, mid - 0.05)[1]) * 10 * S;
  return { x, lo: lo / S + origin[1], hi: hi / S + origin[1], pxPerM };
}
