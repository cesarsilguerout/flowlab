import { describe, expect, it } from 'vitest';
import { mapLinear, type MapId } from './colormaps';

const TO_RGB = [0.2126, 0.7152, 0.0722];
/** CIE lightness, 0..100. */
const light = (id: MapId, t: number, theme: 'dark' | 'light') => {
  const Y = mapLinear(id, t, theme).reduce((s, c, i) => s + c * TO_RGB[i], 0);
  return Y > 0.008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y;
};

describe('colour scales', () => {
  for (const theme of ['dark', 'light'] as const) for (const id of ['pressure', 'velocity'] as const) {
    it(`${theme} ${id}: lightness runs one way, so the order is never ambiguous`, () => {
      const dir = theme === 'dark' ? 1 : -1;
      for (let i = 1; i <= 40; i++) expect(dir * (light(id, i / 40, theme) - light(id, (i - 1) / 40, theme)), `at ${i / 40}`).toBeGreaterThan(0.1);
      expect(dir * (light(id, 1, theme) - light(id, 0, theme))).toBeGreaterThan(38);
    });
  }
  it('light diverging: both ends stand out from the middle', () => {
    for (const end of [0, 1]) expect(light('diverging', 0.5, 'light') - light('diverging', end, 'light')).toBeGreaterThan(15);
  });
});
