/**
 * Turns a solved PipeNet into the per-edge summary (E) and 64-station profiles (C)
 * of the frame. H is marched from the from-end so it meets both end heads:
 * friction follows the local slope, K is spread evenly, valve, pump and kAt are
 * short smooth steps, and P = rho·g(H - z) - ½·rho·V².
 */
import { C, CH, E, EDGE_STRIDE, G, STATIONS, type EdgeSpec } from './types';
import { frictionFactor, frictionSlope, smoothstep, turbFrac } from './friction';
import { areaOf, diameterAt, minDiameter, NK, type PipeNet } from './network';

/** Half-width in s of a localised elbow or inlet loss. */
const KAT_W = 0.02;
/** Half-width in s of the valve loss and of the pump rise. */
const VALVE_W = 0.06;
const PUMP_W = 0.1;

const N1 = STATIONS - 1;
const cum = new Float64Array(STATIONS);

/** 0 -> 1 step centred at c, shifted inward so it completes inside the edge. */
const step = (s: number, c: number, w: number) => {
  const m = Math.min(1 - w, Math.max(w, c));
  return smoothstep((s - m + w) / (2 * w));
};

/** Fill dP/dx and dV/dx (per metre of pipe) by central differences, one-sided at the ends. */
export function fillGradients(out: Float32Array | Float64Array, so: number, L: number) {
  const dx = Math.max(L, 1e-9) / N1;
  for (let i = 0; i < STATIONS; i++) {
    const a = so + Math.max(0, i - 1) * CH;
    const b = so + Math.min(N1, i + 1) * CH;
    const d = dx * ((b - a) / CH);
    out[so + i * CH + C.dPdx] = (out[b + C.P] - out[a + C.P]) / d;
    out[so + i * CH + C.dVdx] = (out[b + C.V] - out[a + C.V]) / d;
  }
}

/**
 * Write edge e into out: EDGE_STRIDE values at eo, STATIONS×CH values at so.
 * spec: the edge with the parameters that were given to net.setParams.
 */
export function sampleEdge(
  net: PipeNet, spec: EdgeSpec, e: number, dry: number, vent: number, T: number,
  out: Float32Array | Float64Array, eo: number, so: number,
) {
  const { rho, mu } = net;
  const Q = net.flow(e);
  const aq = Math.abs(Q);
  const sgn = Q < 0 ? -1 : 1;
  const D0 = minDiameter(spec);
  const k2 = 1 / (2 * G * areaOf(D0) ** 2);
  const shut = net.shut[e] === 1;
  const pump = net.isPump[e] === 1;
  const kAt = spec.kAt;

  let hF = 0;
  let hK = 0;
  let hMinor = 0;
  let hValve = 0;
  let hPump = 0;
  let hStarve = 0;
  let h0 = net.headFrom(e);
  let hL = 0;
  /** Signed rise over the middle step that is not a flow loss (static blocks and pumps). */
  let rise = 0;

  if (Q !== 0) {
    hF = Math.abs(net.friction(e, Q));
    hK = Math.max(spec.K, 0) * k2 * Q * Q;
    hValve = net.kValve[e] * Q * Q;
    hMinor = net.kMinor[e] * Q * Q + hValve;
    hStarve = net.starveLoss(e, Q);
    if (pump) hPump = rise = net.hShut[e] - net.aPump[e] * Q * Q;
    if (Q < 0) h0 += net.exF[e] * Q * Q;
    hL = hF + hMinor;
  } else {
    const h1 = net.headTo(e);
    const kf = net.kind[net.from[e]];
    const kt = net.kind[net.to[e]];
    const openF = kf === NK.junction || (kf !== NK.outlet && net.rF[e] > 0);
    const openT = kt === NK.junction || (kt !== NK.outlet && net.rT[e] > 0);
    if (shut) {
      // A closed valve holds the whole head difference: the limit of hL as opening -> 0.
      rise = h1 - h0;
      hMinor = hL = Math.abs(rise);
    } else if (pump) {
      // Check valve closed (or suction dry): the pump shows its shutoff head.
      hPump = net.hShut[e];
      rise = openT ? h1 - h0 : 0;
    } else if (!openF && openT) {
      h0 = h1;
    }
  }

  // Friction distribution over s.
  if (spec.D1 !== spec.D2 || spec.kind === 'cdnozzle') {
    let prev = 0;
    cum[0] = 0;
    for (let i = 0; i < STATIONS; i++) {
      const D = diameterAt(spec, i / N1);
      const g = frictionSlope(Math.max(aq, 1e-12) / areaOf(D), D, spec.eps, rho, mu);
      if (i) cum[i] = cum[i - 1] + prev + g;
      prev = g;
    }
    const tot = cum[N1] || 1;
    for (let i = 0; i < STATIONS; i++) cum[i] /= tot;
  } else for (let i = 0; i < STATIONS; i++) cum[i] = i / N1;

  const wet = 1 - dry;
  let minP = Infinity;
  let minS = 0;
  for (let i = 0; i < STATIONS; i++) {
    const s = i / N1;
    const z = net.z[e * STATIONS + i];
    const D = diameterAt(spec, s);
    const V = Q / areaOf(D);
    let loss = hF * cum[i] + hK * s;
    if (hValve) loss += hValve * step(s, 0.5, VALVE_W);
    if (kAt && aq > 0) for (let k = 0; k < kAt.length; k++) loss += kAt[k].K * k2 * Q * Q * step(s, kAt[k].s, KAT_W);
    if (hStarve) loss += hStarve * (Q > 0 ? step(s, 0, KAT_W) : step(s, 1, KAT_W));
    const H = h0 - sgn * loss + (rise ? rise * step(s, 0.5, pump ? PUMP_W : VALVE_W) : 0);
    let P = rho * G * (H - z) - 0.5 * rho * V * V;
    if (P < 0) P *= 1 - vent;
    P = P * wet + 0; // + 0 turns -0 into 0
    if (P < minP) { minP = P; minS = s; }
    const o = so + i * CH;
    const hp = P / (rho * G);
    const hv = (V * V) / (2 * G);
    const Re = (rho * Math.abs(V) * D) / mu;
    out[o + C.s] = s;
    out[o + C.z] = z;
    out[o + C.P] = P;
    out[o + C.V] = V;
    out[o + C.rho] = rho;
    out[o + C.Re] = Re;
    out[o + C.turb] = turbFrac(Re);
    out[o + C.D] = D;
    out[o + C.hp] = hp;
    out[o + C.hv] = hv;
    out[o + C.H] = z + hp + hv;
    out[o + C.HGL] = z + hp;
    out[o + C.M] = 0;
    out[o + C.T] = T;
  }
  fillGradients(out, so, spec.L);

  const V0 = Q / areaOf(D0);
  const Re0 = (rho * Math.abs(V0) * D0) / mu;
  for (let i = 0; i < EDGE_STRIDE; i++) out[eo + i] = 0;
  out[eo + E.Q] = Q;
  out[eo + E.V] = V0;
  out[eo + E.Re] = Re0;
  out[eo + E.hL] = hL;
  out[eo + E.hPump] = hPump;
  out[eo + E.opening] = spec.opening ?? 1;
  out[eo + E.speed] = spec.speed ?? (pump ? 1 : 0);
  out[eo + E.D1] = spec.D1;
  out[eo + E.D2] = spec.D2;
  out[eo + E.L] = spec.L;
  out[eo + E.dry] = dry;
  out[eo + E.minP] = minP;
  out[eo + E.minS] = minS;
  out[eo + E.f] = Re0 > 1e-3 ? frictionFactor(Re0, spec.eps / D0) : 0;
  out[eo + E.turb] = turbFrac(Re0);
  out[eo + E.Dt] = spec.Dt ?? 0;
  out[eo + E.eps] = spec.eps;
  // Total minor-loss coefficient in force, capped for a shut valve.
  out[eo + E.K] = shut ? 1e9 : Math.min(1e9, (net.kMinor[e] + net.kValve[e]) / k2);
  out[eo + E.hFric] = hF;
  out[eo + E.hMinor] = hMinor;
}
