/** Motion constants used by every spring, camera move and 3D value. */
export const SPRING = { type: 'spring', stiffness: 260, damping: 30 } as const;
export const FADE = { duration: 0.12, ease: 'linear' } as const;

export const prefersReduced = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const uiTransition = () => (prefersReduced() ? FADE : SPRING);

/** cubic-bezier(0.22, 1, 0.36, 1), solved for x with Newton steps. */
export function flyEase(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const [x1, y1, x2, y2] = [0.22, 1, 0.36, 1];
  const b = (t: number, a: number, c: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * c + t ** 3;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const e = b(t, x1, x2) - x;
    const d = 3 * (1 - t) ** 2 * x1 + 6 * (1 - t) * t * (x2 - x1) + 3 * t * t * (1 - x2);
    t -= e / Math.max(d, 1e-4);
    t = Math.min(1, Math.max(0, t));
  }
  return b(t, y1, y2);
}

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { const x = clamp(t); return x * x * (3 - 2 * x); };
/** Frame-rate independent approach. `tau` is the time constant in seconds. */
export const approach = (cur: number, to: number, tau: number, dt: number) => to + (cur - to) * Math.exp(-dt / tau);
