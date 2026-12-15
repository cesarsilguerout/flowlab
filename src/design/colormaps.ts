/**
 * The only place colormaps are defined. Scene shaders sample the GPU strip, charts and legends use the CSS helpers.
 * Stops are interpolated in OKLab with monotonically rising lightness, so order survives colour-vision deficiency.
 */
import * as THREE from 'three';

export type MapId = 'pressure' | 'velocity' | 'diverging';

const STOPS: Record<MapId, [number, string][]> = {
  pressure: [[0, '#2b2190'], [0.28, '#6a35d4'], [0.54, '#dc3f9f'], [0.78, '#ffb04a'], [1, '#fff3de']],
  velocity: [[0, '#0d4a57'], [0.5, '#18b4cf'], [0.78, '#7fe9ff'], [1, '#ffffff']],
  diverging: [[0, '#3fd3ff'], [0.5, '#5a6478'], [1, '#ffb04a']],
};

type V3 = [number, number, number];
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055);
const hexLin = (h: string): V3 => [1, 3, 5].map((i) => toLin(parseInt(h.slice(i, i + 2), 16) / 255)) as V3;

function linToLab([r, g, b]: V3): V3 {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function labToLin([L, a, b]: V3): V3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

const LAB = Object.fromEntries(
  Object.entries(STOPS).map(([k, v]) => [k, v.map(([t, h]) => [t, linToLab(hexLin(h))])]),
) as Record<MapId, [number, V3][]>;

/** Linear-light RGB at t in 0..1. */
export function mapLinear(id: MapId, t: number): V3 {
  const st = LAB[id];
  const x = Math.min(1, Math.max(0, t));
  let i = 0;
  while (i < st.length - 2 && x > st[i + 1][0]) i++;
  const [t0, a] = st[i];
  const [t1, b] = st[i + 1];
  const k = (x - t0) / (t1 - t0);
  return labToLin([0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * k) as V3).map((c) => Math.min(1, Math.max(0, c))) as V3;
}
export function mapCss(id: MapId, t: number) {
  return `rgb(${mapLinear(id, t).map((c) => Math.round(toSrgb(c) * 255)).join(' ')})`;
}
export const mapGradient = (id: MapId, dir = '90deg') =>
  `linear-gradient(${dir}, ${Array.from({ length: 13 }, (_, i) => mapCss(id, i / 12)).join(', ')})`;

const ROWS: MapId[] = ['pressure', 'velocity', 'diverging'];
let strip: THREE.DataTexture | null = null;
/** 256×3 linear texture. Row centres: pressure 1/6, velocity 3/6, diverging 5/6. */
export function colormapTexture() {
  if (strip) return strip;
  const data = new Uint16Array(256 * ROWS.length * 4);
  ROWS.forEach((id, r) => {
    for (let i = 0; i < 256; i++) {
      const c = mapLinear(id, i / 255);
      const o = (r * 256 + i) * 4;
      for (let j = 0; j < 3; j++) data[o + j] = THREE.DataUtils.toHalfFloat(c[j]);
      data[o + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  });
  strip = new THREE.DataTexture(data, 256, ROWS.length, THREE.RGBAFormat, THREE.HalfFloatType);
  strip.minFilter = strip.magFilter = THREE.LinearFilter;
  strip.needsUpdate = true;
  return strip;
}

/** Categorical series colours for charts and pins. */
export const SERIES = ['#5ee1ff', '#ffc069', '#c79bff', '#7df0b8'] as const;
