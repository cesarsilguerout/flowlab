import { describe, expect, it } from 'vitest';
import { RULER_MAX, rulerStep, rulerTicks } from './ruler';

describe('elevation ruler', () => {
  it('stays inside the range of the parts', () => {
    expect(rulerTicks(0.34, 1.82, 0.5)).toEqual([0.5, 1, 1.5]);
    expect(rulerTicks(0.5, 1.5, 0.5)).toEqual([0.5, 1, 1.5]);
    expect(rulerTicks(-0.4, 0.4, 0.2).map((z) => +z.toFixed(6) + 0)).toEqual([-0.4, -0.2, 0, 0.2, 0.4]);
  });
  it('shows the height of a flat system', () => {
    expect(rulerTicks(0.98, 0.99, 0.5)[0]).toBeCloseTo(0.985, 9);
  });
  it('uses round, readable steps at any scale', () => {
    for (const span of [0.02, 0.16, 1.5, 13.5]) for (const px of [10, 80, 400, 3000]) {
      const s = rulerStep(span, px), m = s / 10 ** Math.floor(Math.log10(s) + 1e-9);
      expect([1, 2, 5].some((k) => Math.abs(k - m) < 1e-6)).toBe(true);
      expect(s * px).toBeGreaterThanOrEqual(29.9);
      expect(rulerTicks(0, span, s).length).toBeLessThanOrEqual(RULER_MAX);
    }
  });
  it('keeps its step through a small camera drift', () => {
    const s = rulerStep(1.5, 100);
    expect(rulerStep(1.5, 100 * 0.98, s)).toBe(s);
  });
});
