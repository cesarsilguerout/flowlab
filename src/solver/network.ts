/**
 * Steady pipe-network solver.
 *
 * Unknowns are the total heads of the junctions. Every edge has a law
 *     H_from - H_to = h(Q)
 * with h monotone in Q. Newton-Raphson on node continuity with the edge laws
 * linearised about the current Q (the "global gradient" form) keeps the matrix
 * well conditioned down to Q = 0, where laminar friction makes h linear.
 * Because every h is monotone the problem is convex, so a one-dimensional
 * search along the Newton step makes it converge from any start.
 *
 * Boundary rules
 * - Liquid entering a tank/reservoir, or leaving at an outlet: total head at
 *   that edge end = fixed head + V²/2g (the kinetic energy is lost / kept by the jet).
 * - Tank end: zEnd = edge z there, surface = base + level. Discharge acts against
 *   max(surface, zEnd). Outflow needs surface > zEnd and is scaled by supplyRamp().
 * - An outlet never supplies liquid (air cannot push back in).
 * - Valve: K = Kopen/opening² on the smaller-diameter velocity head; opening
 *   below 1e-4 is shut.
 * - Pump: head n²H0 - aQ² for Q >= 0, check valve against backflow. At n = 0 it
 *   passes forward flow with loss aQ².
 *
 * The same equations accept tanks as unknowns with storage (kappa > 0), which is
 * how simulation.ts takes implicit time steps.
 */
import { G, STATIONS, type EdgeSpec, type NetSpec } from './types';
import { fRe, phiOut, smoothstep } from './friction';
import type { FluidProps } from './fluids';

/** s of the cdnozzle throat. */
export const THROAT_S = 0.4;
/** Depth above a tank port over which outflow ramps from 0 to full, m. */
export const RAMP = 0.002;
/** Below this supply fraction a tank port counts as dry. */
export const R_MIN = 1e-7;
/** Linear resistance of a blocked path, m per m³/s. Leaks ~1e-11 m³/s at 10 m. */
const R_BLOCK = 1e12;
/** Linear resistance in every open edge; bounds the Jacobian. 1e-8 m at 10 L/s. */
const R_FLOOR = 1e-6;
/** Flows below this are reported as zero, m³/s. */
export const Q_STATIC = 1e-9;
const OPEN_MIN = 1e-4;
const MAX_IT = 80;

export const enum NK { junction, tank, reservoir, outlet }

/** Offset (fraction of RAMP, 2 nm) that keeps the slope of the ramp finite at 0. */
const X0 = 1e-6;
const R0 = (X0 * (2 - X0)) ** 0.25;

/**
 * Supply fraction 0..1 of a tank port covered by `depth` m: about (x(2-x))^1/4 with
 * x = depth/RAMP. Smooth at the top, and steep enough at 0 that a tank empties in
 * finite time instead of trickling forever.
 */
export function supplyRamp(depth: number): number {
  if (depth <= 0) return 0;
  if (depth >= RAMP) return 1;
  const y = X0 + (depth / RAMP) * (1 - X0);
  return (Math.sqrt(Math.sqrt(y * (2 - y))) - R0) / (1 - R0);
}

/** d(ln r)/d(depth), 1/m. */
function rampSlope(depth: number): number {
  if (depth <= 0 || depth >= RAMP) return 0;
  const y = X0 + (depth / RAMP) * (1 - X0);
  const u = y * (2 - y);
  const q = Math.sqrt(Math.sqrt(u));
  return ((q * (1 - y)) / (2 * u)) * ((1 - X0) / RAMP) / (q - R0);
}

/** Inner diameter at s (0..1). */
export function diameterAt(e: Pick<EdgeSpec, 'kind' | 'D1' | 'D2' | 'Dt'>, s: number): number {
  if (e.kind === 'reducer') return e.D1 + (e.D2 - e.D1) * smoothstep(s);
  if (e.kind === 'cdnozzle') {
    const Dt = e.Dt ?? Math.min(e.D1, e.D2);
    return s <= THROAT_S
      ? e.D1 + (Dt - e.D1) * smoothstep(s / THROAT_S)
      : Dt + (e.D2 - Dt) * smoothstep((s - THROAT_S) / (1 - THROAT_S));
  }
  return e.D1;
}

export const areaOf = (D: number) => (Math.PI / 4) * D * D;

/** Smallest diameter of an edge: the reference section for K, E.V, E.Re and E.f. */
export const minDiameter = (e: Pick<EdgeSpec, 'kind' | 'D1' | 'D2' | 'Dt'>) =>
  e.kind === 'cdnozzle' ? Math.min(e.D1, e.D2, e.Dt ?? Infinity)
    : e.kind === 'reducer' ? Math.min(e.D1, e.D2) : e.D1;

const GX = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363];
const GW = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
const QP = 16;

const f64 = (n: number) => new Float64Array(n);

/** Compiled network. All arrays are allocated once; solve() allocates nothing. */
export class PipeNet {
  readonly nN: number;
  readonly nE: number;
  readonly kind: Uint8Array;
  readonly from: Int32Array;
  readonly to: Int32Array;
  readonly isValve: Uint8Array;
  readonly isPump: Uint8Array;

  /** Node elevation (vessel base), m. */
  readonly base: Float64Array;
  readonly level: Float64Array;
  readonly area: Float64Array;
  /** Station elevations, STATIONS per edge. */
  readonly z: Float64Array;

  /** Solution: total head per node, signed flow per edge. */
  readonly H: Float64Array;
  Q: Float64Array;

  rho = 998;
  mu = 1e-3;

  /* per-edge law */
  readonly aMin: Float64Array;
  readonly a1: Float64Array;
  readonly a2: Float64Array;
  /** Minor loss without the valve, m per (m³/s)². */
  readonly kMinor: Float64Array;
  readonly kValve: Float64Array;
  readonly shut: Uint8Array;
  readonly aPump: Float64Array;
  /** Pump shutoff head at the current speed, m. */
  readonly hShut: Float64Array;
  private readonly nq: Uint8Array;
  private readonly qa: Float64Array;
  private readonly qb: Float64Array;
  private readonly qr: Float64Array;

  /* per-end boundary state, refreshed by prepareEnds() */
  readonly rF: Float64Array;
  readonly rT: Float64Array;
  private readonly hF: Float64Array;
  private readonly hT: Float64Array;
  private readonly cF: Uint8Array;
  private readonly cT: Uint8Array;
  /** Port elevation at tanks whose head is an unknown of this solve, else NaN. */
  private readonly zF: Float64Array;
  private readonly zT: Float64Array;
  readonly exF: Float64Array;
  readonly exT: Float64Array;

  private readonly pinned: Uint8Array;
  private readonly unk: Int32Array;
  private nU = 0;
  /** gamma·dt/area for tanks in an implicit step, 0 = fixed head. */
  readonly kappa: Float64Array;
  private readonly hStar: Float64Array;

  private h: Float64Array;
  private dh: Float64Array;
  private h2: Float64Array;
  private dh2: Float64Array;
  private Q2: Float64Array;
  private readonly dQ: Float64Array;
  private readonly dH: Float64Array;
  private readonly m: Float64Array;
  private readonly exc: Float64Array;
  private readonly rhs: Float64Array;
  private readonly x: Float64Array;
  private feasible = false;
  private oh = 0;
  private odh = 0;

  iterations = 0;
  converged = false;

  constructor(spec: NetSpec) {
    const nN = (this.nN = spec.nodes.length);
    const nE = (this.nE = spec.edges.length);
    const index = new Map(spec.nodes.map((n, i) => [n.id, i]));
    this.kind = Uint8Array.from(spec.nodes, (n) =>
      n.kind === 'junction' ? NK.junction : n.kind === 'outlet' ? NK.outlet : n.kind === 'tank' ? NK.tank : NK.reservoir);
    const idx = (id: string, e: EdgeSpec) => {
      const i = index.get(id);
      if (i === undefined) throw new Error(`Edge "${e.id}" refers to unknown node "${id}"`);
      return i;
    };
    this.from = Int32Array.from(spec.edges, (e) => idx(e.from, e));
    this.to = Int32Array.from(spec.edges, (e) => idx(e.to, e));
    this.isValve = Uint8Array.from(spec.edges, (e) => +(e.kind === 'valve'));
    this.isPump = Uint8Array.from(spec.edges, (e) => +(e.kind === 'pump'));
    this.base = f64(nN); this.level = f64(nN); this.area = f64(nN); this.H = f64(nN);
    this.kappa = f64(nN); this.hStar = f64(nN); this.dH = f64(nN);
    this.unk = new Int32Array(nN); this.pinned = new Uint8Array(nN);
    this.z = f64(nE * STATIONS);
    this.Q = f64(nE); this.Q2 = f64(nE); this.dQ = f64(nE);
    this.h = f64(nE); this.dh = f64(nE); this.h2 = f64(nE); this.dh2 = f64(nE);
    this.aMin = f64(nE); this.a1 = f64(nE); this.a2 = f64(nE);
    this.kMinor = f64(nE); this.kValve = f64(nE); this.shut = new Uint8Array(nE);
    this.aPump = f64(nE); this.hShut = f64(nE);
    this.nq = new Uint8Array(nE);
    this.qa = f64(nE * QP); this.qb = f64(nE * QP); this.qr = f64(nE * QP);
    this.rF = f64(nE); this.rT = f64(nE); this.hF = f64(nE); this.hT = f64(nE);
    this.cF = new Uint8Array(nE); this.cT = new Uint8Array(nE);
    this.zF = f64(nE); this.zT = f64(nE);
    this.exF = f64(nE); this.exT = f64(nE);
    this.m = f64(nN * nN); this.exc = f64(nN); this.rhs = f64(nN); this.x = f64(nN);
    this.findPinned();
    spec.nodes.forEach((n, i) => { this.level[i] = n.level ?? 0; });
  }

  /** One junction per group that has no tank, reservoir or outlet is held at P = 0. */
  private findPinned() {
    const root = Int32Array.from({ length: this.nN }, (_, i) => i);
    const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
    for (let e = 0; e < this.nE; e++) root[find(this.from[e])] = find(this.to[e]);
    const fixed = new Set<number>();
    for (let i = 0; i < this.nN; i++) if (this.kind[i] !== NK.junction) fixed.add(find(i));
    for (let i = 0; i < this.nN; i++) {
      if (fixed.has(find(i))) continue;
      fixed.add(find(i));
      this.pinned[i] = 1;
    }
  }

  /** Copy all numeric parameters of a spec with the same topology. Levels are not touched. */
  setParams(spec: NetSpec, props: FluidProps) {
    this.rho = props.rho;
    this.mu = props.mu;
    const nu = props.mu / props.rho;
    for (let i = 0; i < this.nN; i++) {
      const n = spec.nodes[i];
      this.base[i] = n.p[1];
      this.area[i] = Math.max(n.area ?? 1, 1e-6);
    }
    for (let e = 0; e < this.nE; e++) {
      const s = spec.edges[e];
      const L = Math.max(s.L, 0);
      const aMin = (this.aMin[e] = areaOf(minDiameter(s)));
      this.a1[e] = areaOf(diameterAt(s, 0));
      this.a2[e] = areaOf(diameterAt(s, 1));
      const k2 = 1 / (2 * G * aMin * aMin);
      let K = Math.max(s.K, 0);
      if (s.kAt) for (let k = 0; k < s.kAt.length; k++) K += s.kAt[k].K;
      this.kMinor[e] = K * k2;
      if (this.isValve[e]) {
        const o = Math.min(1, Math.max(0, s.opening ?? 1));
        this.shut[e] = +(o < OPEN_MIN);
        this.kValve[e] = this.shut[e] ? 0 : (Math.max(s.Kopen ?? 0.2, 0.01) / (o * o)) * k2;
      }
      if (this.isPump[e]) {
        const n = Math.max(0, s.speed ?? 1);
        this.hShut[e] = n * n * (s.H0 ?? 0);
        this.aPump[e] = Math.max(0, s.a ?? 0);
      }
      const varies = s.kind === 'cdnozzle' || (s.kind === 'reducer' && s.D1 !== s.D2);
      const pieces = s.kind === 'cdnozzle' ? 2 : 1;
      const nq = (this.nq[e] = varies ? 8 * pieces : 1);
      for (let q = 0; q < nq; q++) {
        let at = 0.5;
        let w = 1;
        if (varies) {
          const i = (q % 8) >> 1;
          const x = 0.5 + (q & 1 ? 0.5 : -0.5) * GX[i];
          const lo = q >= 8 ? THROAT_S : 0;
          const hi = pieces === 2 && q < 8 ? THROAT_S : 1;
          at = lo + x * (hi - lo);
          w = 0.5 * GW[i] * (hi - lo);
        }
        const D = diameterAt(s, at);
        const A = areaOf(D);
        this.qa[e * QP + q] = (w * L * nu) / (2 * G * D * D * A);
        this.qb[e * QP + q] = D / (A * nu);
        this.qr[e * QP + q] = s.eps / D;
      }
      const za = this.base[this.from[e]];
      const zb = this.base[this.to[e]];
      const full = s.z && s.z.length === STATIONS;
      for (let i = 0; i < STATIONS; i++) {
        this.z[e * STATIONS + i] = full ? s.z![i] : za + ((zb - za) * i) / (STATIONS - 1);
      }
      this.exF[e] = this.kind[this.from[e]] === NK.junction ? 0 : 1 / (2 * G * this.a1[e] ** 2);
      this.exT[e] = this.kind[this.to[e]] === NK.junction ? 0 : 1 / (2 * G * this.a2[e] ** 2);
    }
  }

  /** Friction loss of edge e at flow Q, signed, m. */
  friction(e: number, Q: number): number {
    const q = Math.abs(Q);
    let h = 0;
    let d = 0;
    for (let i = e * QP, end = i + this.nq[e]; i < end; i++) {
      const Re = this.qb[i] * q;
      fRe(Re, this.qr[i]);
      h += this.qa[i] * phiOut.phi;
      d += this.qa[i] * (phiOut.phi + Re * phiOut.dphi);
    }
    this.odh = d;
    return h * Q;
  }

  /** True when no liquid can move through edge e in the direction of Q's sign. */
  blocked(e: number, forward: boolean): boolean {
    return this.shut[e] === 1 || (forward ? this.rF[e] : this.rT[e]) < R_MIN || (!forward && this.isPump[e] === 1);
  }

  /**
   * Edge law H_from - H_to = h(Q), result in oh/odh. A partly uncovered port
   * (r < 1) gives exactly r times the flow the same head difference would drive.
   */
  private evalEdge(e: number, Q: number) {
    const fwd = Q >= 0;
    if (this.blocked(e, fwd)) {
      this.oh = R_BLOCK * Q - this.hShut[e];
      this.odh = R_BLOCK;
      return;
    }
    const r = fwd ? this.rF[e] : this.rT[e];
    const q = Q / r;
    const hf = this.friction(e, q);
    const k = this.kMinor[e] + this.kValve[e] + this.aPump[e] + (fwd ? this.exT[e] : this.exF[e]);
    const aq = Math.abs(q);
    this.oh = hf + (R_FLOOR + k * aq) * q - this.hShut[e];
    this.odh = (this.odh + R_FLOOR + 2 * k * aq) / r;
  }

  /** Passive + exit + pump-droop loss at Q/r minus the same at Q: the extra loss of a starving inlet, m >= 0. */
  starveLoss(e: number, Q: number): number {
    const fwd = Q >= 0;
    const r = fwd ? this.rF[e] : this.rT[e];
    if (r >= 1 || this.blocked(e, fwd)) return 0;
    const k = this.kMinor[e] + this.kValve[e] + this.aPump[e] + (fwd ? this.exT[e] : this.exF[e]);
    const q = Math.abs(Q);
    return this.friction(e, q / r) - this.friction(e, q) + k * q * q * (1 / (r * r) - 1);
  }

  /** Surface elevation of a vessel, m. */
  surface(i: number): number {
    return this.base[i] + Math.max(0, this.level[i]);
  }

  private prepareEnds() {
    for (let e = 0; e < this.nE; e++) {
      for (let side = 0; side < 2; side++) {
        const n = side ? this.to[e] : this.from[e];
        const zEnd = this.z[e * STATIONS + (side ? STATIONS - 1 : 0)];
        let r = 1;
        let head = 0;
        let c = 1;
        let port = NaN;
        const k = this.kind[n];
        if (k === NK.outlet) {
          r = 0; head = zEnd; c = 0;
        } else if (k === NK.junction) {
          if (this.pinned[n]) { head = this.base[n]; c = 0; }
        } else {
          const surf = this.surface(n);
          r = supplyRamp(surf - zEnd);
          head = zEnd > surf ? zEnd : surf;
          c = 0;
          // Implicit tank: ramps() follows the iterated surface.
          if (k === NK.tank && this.kappa[n] > 0) { port = zEnd; head = zEnd; }
        }
        (side ? this.rT : this.rF)[e] = r;
        (side ? this.hT : this.hF)[e] = head;
        (side ? this.cT : this.cF)[e] = c;
        (side ? this.zT : this.zF)[e] = port;
      }
    }
    this.nU = 0;
    for (let i = 0; i < this.nN; i++) {
      const k = this.kind[i];
      this.unk[i] = (k === NK.junction && !this.pinned[i]) || (k === NK.tank && this.kappa[i] > 0) ? this.nU++ : -1;
      if (k === NK.outlet || this.pinned[i]) this.H[i] = this.base[i];
      else if (k !== NK.junction) this.H[i] = this.surface(i);
    }
  }

  headFrom(e: number) { return this.cF[e] ? this.H[this.from[e]] : this.hF[e]; }
  headTo(e: number) { return this.cT[e] ? this.H[this.to[e]] : this.hT[e]; }

  /** Net inflow to node i, m³/s. */
  inflow(i: number): number {
    let s = 0;
    for (let e = 0; e < this.nE; e++) {
      if (this.to[e] === i) s += this.Q[e];
      if (this.from[e] === i) s -= this.Q[e];
    }
    return s;
  }

  /** Start from a uniform ~1 m/s instead of the previous solution. */
  coldStart() {
    for (let e = 0; e < this.nE; e++) this.Q[e] = this.aMin[e];
    for (let i = 0; i < this.nN; i++) this.H[i] = this.base[i];
    this.feasible = false;
  }

  /** Use given flows as the first guess. They need not satisfy continuity. */
  guess(Q: ArrayLike<number>) {
    for (let e = 0; e < this.nE; e++) this.Q[e] = Number.isFinite(Q[e]) ? Q[e] : 0;
    this.feasible = false;
  }

  /**
   * Solve at the current levels and parameters, starting from this.Q / this.H.
   * Tanks with kappa > 0 also satisfy H = base + level + kappa·(net inflow).
   */
  solve(relTol = 1e-7, headTol = 1e-4): boolean {
    const { nE, nN, from, to, cF, cT, dQ, dH, unk } = this;
    this.prepareEnds();
    for (let i = 0; i < nN; i++) {
      dH[i] = 0;
      if (unk[i] >= 0 && this.kind[i] === NK.tank) {
        this.hStar[i] = this.base[i] + this.level[i];
        this.H[i] = this.hStar[i] + this.kappa[i] * this.inflow(i);
      }
    }
    // Do not start below a port that was covered.
    for (let e = 0; e < nE; e++) {
      for (let side = 0; side < 2; side++) {
        const zEnd = (side ? this.zT : this.zF)[e];
        const n = side ? to[e] : from[e];
        if (zEnd === zEnd && this.hStar[n] > zEnd && this.H[n] - zEnd < 0.1 * (this.hStar[n] - zEnd)) {
          this.H[n] = zEnd + 0.1 * (this.hStar[n] - zEnd);
          this.feasible = false;
        }
      }
    }
    for (let e = 0; e < nE; e++) {
      this.ramps(e, 0);
      this.evalEdge(e, this.Q[e]);
      this.h[e] = this.oh;
      this.dh[e] = this.odh;
    }
    this.converged = false;
    let it = 0;
    while (it < MAX_IT) {
      it++;
      this.assemble();
      this.eliminate();
      for (let i = 0; i < nN; i++) dH[i] = unk[i] >= 0 ? this.x[unk[i]] : 0;
      let maxD = 0;
      let settled = true;
      let maxQ = 0;
      let g0 = 0;
      for (let e = 0; e < nE; e++) {
        const res = this.headFrom(e) - this.headTo(e) - this.h[e];
        const d = (res + (cF[e] ? this.coefF(e) * dH[from[e]] : 0) - (cT[e] ? this.coefT(e) * dH[to[e]] : 0)) / this.dh[e];
        dQ[e] = d;
        g0 -= d * res;
        // A change below 1e-11 m of head is rounding, whatever flow it maps to.
        const s = Math.abs(d) * this.dh[e];
        if (s > 1e-11) {
          maxD = Math.max(maxD, Math.abs(d));
          // Rounding in Q times the huge blocked resistance is worth ~1e-5 m there.
          if (s > (this.dh[e] < R_BLOCK ? headTol : 1e-3)) settled = false;
        }
        maxQ = Math.max(maxQ, Math.abs(this.Q[e] + d));
      }
      // The supply ramp is steep near an uncovered port: let its depth shrink at most tenfold per step.
      let cap = 1;
      for (let e = 0; e < nE; e++) {
        for (let side = 0; side < 2; side++) {
          const zEnd = (side ? this.zT : this.zF)[e];
          if (zEnd !== zEnd || (side ? this.rT : this.rF)[e] < R_MIN) continue;
          const n = side ? to[e] : from[e];
          const depth = this.H[n] - zEnd;
          if (depth + dH[n] < 0.1 * depth) cap = Math.min(cap, (-0.9 * depth) / dH[n]);
        }
      }
      if (cap === 1 && maxD <= relTol * maxQ && settled) {
        for (let e = 0; e < nE; e++) this.Q[e] += dQ[e];
        for (let i = 0; i < nN; i++) this.H[i] += dH[i];
        this.feasible = true;
        this.converged = true;
        break;
      }
      let t = cap;
      let g = this.trial(t);
      if (this.feasible && g0 < 0 && g > 0.5 * Math.abs(g0)) {
        // The energy gradient along the step changed sign: find its root.
        // (g0 >= 0 only happens while a supply ramp is active; then take the Newton step.)
        const goal = 0.5 * Math.abs(g0);
        let lo = 0, glo = g0, hi = t, ghi = g;
        for (let k = 0; k < 40 && Math.abs(g) > goal; k++) {
          // Regula falsi while it makes sense, bisection every other time.
          t = k & 1 || !(glo < 0) ? 0.5 * (lo + hi) : lo + ((hi - lo) * -glo) / (ghi - glo);
          t = Math.min(hi - 1e-3 * (hi - lo), Math.max(lo + 1e-3 * (hi - lo), t));
          g = this.trial(t);
          if (g > 0) { hi = t; ghi = g; } else { lo = t; glo = g; }
        }
      }
      for (let i = 0; i < nN; i++) this.H[i] += t * dH[i];
      let a = this.Q; this.Q = this.Q2; this.Q2 = a;
      a = this.h; this.h = this.h2; this.h2 = a;
      a = this.dh; this.dh = this.dh2; this.dh2 = a;
      if (t === 1) this.feasible = true;
      // Rare: a group hanging on a blocked port dithers at rounding level around Q = 0.
      if (it >= 15 && this.feasible && this.residual() < (it < 40 ? 1e-10 : 1e-6)) {
        this.converged = true;
        break;
      }
    }
    this.iterations = it;
    return this.converged;
  }

  /** Supply fraction and head coupling of implicit ports at tank heads H + t·dH. */
  private ramps(e: number, t: number) {
    const a = this.zF[e];
    if (a === a) {
      const n = this.from[e];
      const depth = this.H[n] + t * this.dH[n] - a;
      this.rF[e] = supplyRamp(depth);
      this.cF[e] = depth > 0 ? 1 : 0;
    }
    const b = this.zT[e];
    if (b === b) {
      const n = this.to[e];
      const depth = this.H[n] + t * this.dH[n] - b;
      this.rT[e] = supplyRamp(depth);
      this.cT[e] = depth > 0 ? 1 : 0;
    }
  }

  /**
   * Sensitivity of the edge balance to its end heads: 1, plus |Q|·dh/dQ·d(ln r)/dH
   * at the supplying end, because a lower surface also throttles the port.
   */
  private coefF(e: number): number {
    const z = this.zF[e];
    if (z !== z || this.Q[e] <= 0 || this.blocked(e, true)) return 1;
    return 1 + this.Q[e] * this.dh[e] * rampSlope(this.H[this.from[e]] - z);
  }
  private coefT(e: number): number {
    const z = this.zT[e];
    if (z !== z || this.Q[e] >= 0 || this.blocked(e, false)) return 1;
    return 1 - this.Q[e] * this.dh[e] * rampSlope(this.H[this.to[e]] - z);
  }

  /** Evaluate all edges at Q + t·dQ and return the directional energy gradient there. */
  private trial(t: number): number {
    let g = 0;
    for (let e = 0; e < this.nE; e++) {
      const Q = this.Q[e] + t * this.dQ[e];
      this.Q2[e] = Q;
      this.ramps(e, t);
      this.evalEdge(e, Q);
      this.h2[e] = this.oh;
      this.dh2[e] = this.odh;
      const a = this.headFrom(e) + (this.cF[e] ? t * this.dH[this.from[e]] : 0);
      const b = this.headTo(e) + (this.cT[e] ? t * this.dH[this.to[e]] : 0);
      g += this.dQ[e] * (this.oh - a + b);
    }
    return g;
  }

  /** Column-diagonally-dominant M-matrix: off-diagonal magnitudes in m, column excess in exc. */
  private assemble() {
    const n = this.nU;
    const { m, exc, rhs, unk } = this;
    for (let i = 0; i < n * n; i++) m[i] = 0;
    for (let i = 0; i < n; i++) { exc[i] = 0; rhs[i] = 0; }
    for (let e = 0; e < this.nE; e++) {
      const uf = unk[this.from[e]];
      const ut = unk[this.to[e]];
      if (uf < 0 && ut < 0) continue;
      const g = 1 / this.dh[e];
      const q = this.Q[e] + g * (this.headFrom(e) - this.headTo(e) - this.h[e]);
      if (uf >= 0) rhs[uf] -= q;
      if (ut >= 0) rhs[ut] += q;
      if (uf === ut) continue;
      if (uf >= 0 && this.cF[e]) {
        const w = g * this.coefF(e);
        if (ut >= 0) m[ut * n + uf] += w; else exc[uf] += w;
      }
      if (ut >= 0 && this.cT[e]) {
        const w = g * this.coefT(e);
        if (uf >= 0) m[uf * n + ut] += w; else exc[ut] += w;
      }
    }
    for (let i = 0; i < this.nN; i++) {
      const u = unk[i];
      if (u >= 0 && this.kind[i] === NK.tank) {
        exc[u] += 1 / this.kappa[i];
        rhs[u] -= (this.H[i] - this.hStar[i]) / this.kappa[i];
      }
    }
  }

  /**
   * Gaussian elimination without subtractions (Grassmann-Taksar-Heyman): pivots are
   * rebuilt from column sums, so groups joined to the rest only by a shut valve
   * (1e-12 next to 1e6) still solve accurately.
   */
  private eliminate() {
    const n = this.nU;
    const { m, exc, rhs, x } = this;
    for (let k = 0; k < n; k++) {
      let d = exc[k];
      for (let i = k + 1; i < n; i++) d += m[i * n + k];
      m[k * n + k] = d;
      if (d <= 0) continue;
      const bk = rhs[k] / d;
      for (let i = k + 1; i < n; i++) if (m[i * n + k] > 0) rhs[i] += m[i * n + k] * bk;
      for (let j = k + 1; j < n; j++) {
        const u = m[k * n + j];
        if (u === 0) continue;
        const w = u / d;
        exc[j] += w * exc[k];
        for (let i = k + 1; i < n; i++) if (i !== j) m[i * n + j] += m[i * n + k] * w;
      }
    }
    for (let k = n - 1; k >= 0; k--) {
      const d = m[k * n + k];
      if (d <= 0) { x[k] = 0; continue; }
      let s = rhs[k];
      for (let j = k + 1; j < n; j++) s += m[k * n + j] * x[j];
      x[k] = s / d;
    }
  }

  /** Largest energy error over open edges, m. */
  residual(): number {
    let r = 0;
    for (let e = 0; e < this.nE; e++) {
      if (this.blocked(e, this.Q[e] >= 0)) continue;
      this.evalEdge(e, this.Q[e]);
      r = Math.max(r, Math.abs(this.headFrom(e) - this.headTo(e) - this.oh));
    }
    return r;
  }

  /** Reported flow: exactly 0 when nothing but the blocked-path leak is left. */
  flow(e: number): number {
    const Q = this.Q[e];
    return Math.abs(Q) < Q_STATIC ? 0 : Q;
  }
}

/* ------------------------------------------------------------------ */
/* Which edges still hold liquid                                        */
/* ------------------------------------------------------------------ */

/**
 * dry[e] 0..1 and vent[e] 0..1 for a solved network.
 * - Flowing edges take the wetness of their upstream end (flow-weighted at junctions).
 * - Still edges connected to a starved tank port are dry unless another supply
 *   stands higher than the whole edge.
 * - vent = 1 marks still liquid open to air at an outlet above the supply level:
 *   no suction can exist there, so the sampler clamps P at 0.
 */
export class SupplyMap {
  readonly dry: Float64Array;
  readonly vent: Float64Array;
  private readonly wet: Float64Array;
  private readonly root: Int32Array;
  private readonly rMin: Float64Array;
  private readonly ventC: Float64Array;

  constructor(private readonly net: PipeNet) {
    this.dry = f64(net.nE); this.vent = f64(net.nE);
    this.wet = f64(net.nN); this.ventC = f64(net.nN); this.rMin = f64(net.nN);
    this.root = new Int32Array(net.nN);
  }

  private find(i: number): number {
    while (this.root[i] !== i) i = this.root[i] = this.root[this.root[i]];
    return i;
  }

  update() {
    const { net, dry, vent, wet, root, rMin, ventC } = this;
    const { nE, nN, from, to, kind } = net;
    const vessel = (i: number) => kind[i] === NK.tank || kind[i] === NK.reservoir;
    dry.fill(0);
    vent.fill(0);
    wet.fill(1);
    // Flowing edges: fixed point of the upstream wetness.
    for (let pass = 0; pass < 2 * nE + 2; pass++) {
      let change = 0;
      for (let e = 0; e < nE; e++) {
        const Q = net.flow(e);
        if (Q === 0) continue;
        const up = Q > 0 ? from[e] : to[e];
        const w = kind[up] === NK.junction ? wet[up] : Q > 0 ? net.rF[e] : net.rT[e];
        change = Math.max(change, Math.abs(1 - w - dry[e]));
        dry[e] = 1 - w;
      }
      for (let i = 0; i < nN; i++) {
        if (kind[i] !== NK.junction) continue;
        let q = 0;
        let qw = 0;
        for (let e = 0; e < nE; e++) {
          const Q = net.flow(e);
          if ((Q > 0 && to[e] === i) || (Q < 0 && from[e] === i)) {
            q += Math.abs(Q);
            qw += Math.abs(Q) * (1 - dry[e]);
          }
        }
        if (q > 0) wet[i] = qw / q;
      }
      if (change < 1e-6) break;
    }
    // Still edges: clusters joined at junctions. Vessel ends belong to their own edge.
    for (let i = 0; i < nN; i++) { root[i] = i; rMin[i] = 1; ventC[i] = 0; }
    for (let e = 0; e < nE; e++) {
      if (net.flow(e) === 0 && kind[from[e]] === NK.junction && kind[to[e]] === NK.junction) {
        root[this.find(from[e])] = this.find(to[e]);
      }
    }
    const home = (e: number) =>
      kind[from[e]] === NK.junction ? this.find(from[e]) : kind[to[e]] === NK.junction ? this.find(to[e]) : -1;
    // A still port under a film of nanometres is empty.
    const wetEnd = (r: number) => (r < 0.05 ? 0 : r);
    const endR = (e: number) =>
      Math.min(vessel(from[e]) ? wetEnd(net.rF[e]) : 1, vessel(to[e]) ? wetEnd(net.rT[e]) : 1);
    const endVent = (e: number) => {
      // Head on the far side of an outlet edge against the outlet elevation.
      let v = 0;
      if (kind[to[e]] === NK.outlet) v = smoothstep((net.headTo(e) - net.headFrom(e)) / 0.01);
      if (kind[from[e]] === NK.outlet) v = Math.max(v, smoothstep((net.headFrom(e) - net.headTo(e)) / 0.01));
      return v;
    };
    for (let e = 0; e < nE; e++) {
      const c = home(e);
      if (net.flow(e) !== 0 || c < 0) continue;
      rMin[c] = Math.min(rMin[c], endR(e));
      ventC[c] = Math.max(ventC[c], endVent(e));
    }
    for (let e = 0; e < nE; e++) {
      if (net.flow(e) !== 0) continue;
      const c = home(e);
      const r = c < 0 ? endR(e) : rMin[c];
      vent[e] = Math.max(c < 0 ? endVent(e) : ventC[c], 1 - r);
      if (r >= 1) continue;
      let zMax = -Infinity;
      for (let i = 0; i < STATIONS; i++) zMax = Math.max(zMax, net.z[e * STATIONS + i]);
      let w = r;
      for (let k = 0; k < nE; k++) {
        const still = net.flow(k) === 0;
        if (k !== e && (c < 0 || (still && home(k) !== c))) continue;
        for (let side = 0; side < 2; side++) {
          const n = side ? to[k] : from[k];
          if (vessel(n) && still) {
            if (net.surface(n) > zMax) w = Math.max(w, wetEnd(side ? net.rT[k] : net.rF[k]));
          } else if (kind[n] === NK.junction && !still && this.find(n) === c && net.H[n] > zMax) {
            w = Math.max(w, wet[n]);
          }
        }
      }
      dry[e] = 1 - w;
    }
  }
}

/* ------------------------------------------------------------------ */

export interface SteadyResult {
  /** Total head per node, m. Tanks: surface elevation. Outlets: their elevation. */
  H: Float64Array;
  /** Signed flow per edge, m³/s, + = from -> to. */
  Q: Float64Array;
  /** 0..1 per edge, 1 = no liquid. */
  dry: Float64Array;
  converged: boolean;
  iterations: number;
  /** Largest head error of any open edge, m. */
  residual: number;
}

/**
 * Steady solution with every tank level held.
 * levels: metres above base, by node index; missing entries use the spec's level.
 * guess: flows of an earlier result for the same topology (warm start).
 */
export function solveSteady(
  spec: NetSpec,
  levels: ArrayLike<number | undefined> | null | undefined,
  props: FluidProps,
  guess?: { Q: ArrayLike<number> },
): SteadyResult {
  const net = new PipeNet(spec);
  net.setParams(spec, props);
  if (levels) for (let i = 0; i < net.nN; i++) net.level[i] = levels[i] ?? spec.nodes[i].level ?? 0;
  net.coldStart();
  if (guess && guess.Q.length === net.nE) net.guess(guess.Q);
  net.solve(1e-9, 1e-8);
  const map = new SupplyMap(net);
  map.update();
  return {
    H: net.H,
    Q: Float64Array.from({ length: net.nE }, (_, e) => net.flow(e)),
    dry: map.dry,
    converged: net.converged,
    iterations: net.iterations,
    residual: net.residual(),
  };
}
