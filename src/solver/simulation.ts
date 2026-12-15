/**
 * Time-dependent model: tank levels driven by the steady network ("quasi-steady":
 * the liquid columns have no inertia), eased parameters, and the frame writer.
 *
 * Tanks use SDIRK2 (gamma = 1 - 1/√2): second order, L-stable, two network solves
 * per step with the tank heads as implicit unknowns. Level changes are sums of edge
 * flows, so volume is conserved to rounding whatever the step size.
 */
import {
  C, CH, E, G, HD, N, PATM, STATIONS, edgeOff, frameLength, nodeOff, stationOff,
  type EdgeSpec, type NetSpec,
} from './types';
import { fluidProps, muAir, R_AIR, type FluidProps } from './fluids';
import { NK, PipeNet, RAMP, SupplyMap } from './network';
import { sampleEdge } from './sample';
import { sampleNozzle, solveNozzle, type NozzleSolution } from './gas';

const GAM = 1 - Math.SQRT1_2;
/** Longest integration step; step(dt) splits longer ones. */
const MAX_DT = 1 / 60;
/** Two cascaded first-order lags with this time constant: 99 % there in 0.4 s. */
export const EASE_TAU = 0.06;
/** An eased value lands on its target when this fraction of the change is left. */
const SNAP = 1e-4;

/* ---------------- flat view of the numeric fields of a spec --------------- */

const EDGE_KEYS = ['L', 'D1', 'D2', 'Dt', 'eps', 'K', 'opening', 'Kopen', 'speed', 'H0', 'a', 'rpm'] as const;

function minOf(e: EdgeSpec) {
  return Math.min(e.D1, e.D2);
}

/** Deep copy with every optional numeric field present and z filled in. */
function normalise(spec: NetSpec): NetSpec {
  const elev = new Map(spec.nodes.map((n) => [n.id, n.p[1]]));
  return {
    ...spec,
    gas: spec.gas && { ...spec.gas },
    nodes: spec.nodes.map((n) => ({
      ...n, p: [...n.p], area: n.area ?? 1, height: n.height ?? 0, level: n.level ?? 0,
    })),
    edges: spec.edges.map((e) => {
      const za = elev.get(e.from) ?? 0;
      const zb = elev.get(e.to) ?? 0;
      return {
        ...e,
        Dt: e.Dt ?? minOf(e),
        opening: e.opening ?? 1,
        Kopen: e.Kopen ?? 0.2,
        speed: e.speed ?? (e.kind === 'pump' ? 1 : 0),
        H0: e.H0 ?? 0,
        a: e.a ?? 0,
        rpm: e.rpm ?? 0,
        kAt: (e.kAt ?? []).map((k) => ({ ...k })),
        z: e.z && e.z.length === STATIONS
          ? [...e.z]
          : Array.from({ length: STATIONS }, (_, i) => za + ((zb - za) * i) / (STATIONS - 1)),
      };
    }),
  };
}

/** Give two specs the same number of kAt entries per edge (extra ones have K = 0). */
function matchKAt(a: NetSpec, b: NetSpec) {
  a.edges.forEach((ea, i) => {
    const ka = ea.kAt!;
    const kb = b.edges[i].kAt!;
    for (let k = ka.length; k < kb.length; k++) ka.push({ s: kb[k].s, K: 0 });
    for (let k = kb.length; k < ka.length; k++) kb.push({ s: ka[k].s, K: 0 });
  });
}

/** Copy between a normalised spec and a flat vector. dir: 0 = read into v, 1 = write back. Returns the length. */
function flat(spec: NetSpec, v: number[] | Float64Array, dir: 0 | 1): number {
  let i = 0;
  const f = <K extends string>(o: { [k in K]?: number }, k: K) => {
    if (dir) (o as Record<string, number>)[k] = v[i]; else v[i] = o[k] as number;
    i++;
  };
  for (const n of spec.nodes) {
    for (let c = 0; c < 3; c++) { if (dir) n.p[c] = v[i]; else v[i] = n.p[c]; i++; }
    f(n, 'area'); f(n, 'height'); f(n, 'level');
  }
  for (const e of spec.edges) {
    for (const k of EDGE_KEYS) f(e, k);
    for (const k of e.kAt!) { f(k, 's'); f(k, 'K'); }
    const z = e.z!;
    for (let c = 0; c < STATIONS; c++) { if (dir) z[c] = v[i]; else v[i] = z[c]; i++; }
  }
  if (spec.gas) { f(spec.gas, 'P0'); f(spec.gas, 'T0'); f(spec.gas, 'Pb'); }
  f(spec, 'tempC');
  return i;
}

const sameTopology = (a: NetSpec, b: NetSpec) =>
  a.nodes.length === b.nodes.length && a.edges.length === b.edges.length && !a.gas === !b.gas &&
  a.nodes.every((n, i) => n.id === b.nodes[i].id && n.kind === b.nodes[i].kind) &&
  a.edges.every((e, i) => {
    const o = b.edges[i];
    return e.id === o.id && e.kind === o.kind && e.from === o.from && e.to === o.to;
  });

interface LevelEase { on: boolean; y1: number; y2: number; target: number; span: number }

/* -------------------------------------------------------------------------- */

export class Simulation {
  /** Simulated time, s. */
  time = 0;
  /** Shown in HD.playing; the owner sets it. */
  playing = false;
  /** Liquid lost over tank rims, m³. */
  spilled = 0;

  private live!: NetSpec;
  private net!: PipeNet;
  private map!: SupplyMap;
  private props!: FluidProps;
  private initial!: Float64Array;
  private tanks: number[] = [];
  private k1!: Float64Array;
  private lvl0!: Float64Array;
  private gasEdge = -1;
  private nozzle: NozzleSolution | null = null;
  private dirty = true;
  private seq = 0;

  /* easing state: y1 -> y2 cascade toward target; last 3 entries are ln rho, ln mu, ln(Pvap + 1) */
  private target!: Float64Array;
  private y1!: Float64Array;
  private y2!: Float64Array;
  private span!: Float64Array;
  private moving = false;
  private levelEase: LevelEase[] = [];

  constructor(spec: NetSpec) {
    this.load(spec);
  }

  private load(spec: NetSpec) {
    this.live = normalise(spec);
    this.net = new PipeNet(this.live);
    this.map = new SupplyMap(this.net);
    this.props = fluidProps(spec.fluid, spec.tempC);
    this.initial = Float64Array.from(this.live.nodes, (n) => n.level!);
    this.k1 = new Float64Array(this.net.nN);
    this.lvl0 = new Float64Array(this.net.nN);
    this.tanks = [];
    this.live.nodes.forEach((n, i) => { if (n.kind === 'tank') this.tanks.push(i); });
    this.levelEase = this.live.nodes.map(() => ({ on: false, y1: 0, y2: 0, target: 0, span: 0 }));
    this.gasEdge = spec.gas ? spec.edges.findIndex((e) => e.kind === 'cdnozzle') : -1;
    this.y2 = this.vector(this.live, this.props);
    this.y1 = this.y2.slice();
    this.target = this.y2.slice();
    this.span = new Float64Array(this.y2.length);
    this.moving = false;
    this.time = 0;
    this.spilled = 0;
    this.applyParams();
    this.net.coldStart();
    this.solve();
  }

  private vector(spec: NetSpec, p: FluidProps): Float64Array {
    const v: number[] = [];
    flat(spec, v, 0);
    v.push(Math.log(p.rho), Math.log(p.mu), Math.log(p.Pvap + 1));
    return Float64Array.from(v);
  }

  private applyParams() {
    this.net.setParams(this.live, this.props);
    // Vessels with a prescribed level follow the spec; tanks keep their own state.
    this.live.nodes.forEach((n, i) => {
      if (n.kind !== 'tank') this.net.level[i] = n.level!;
    });
    this.nozzle = this.live.gas && this.gasEdge >= 0
      ? solveNozzle(this.live.edges[this.gasEdge], this.live.gas) : null;
    this.dirty = true;
  }

  /** Set new targets. Same topology eases; a different one reloads (levels and time restart). */
  update(spec: NetSpec) {
    if (!sameTopology(spec, this.live)) {
      this.load(spec);
      return;
    }
    const next = normalise(spec);
    matchKAt(this.live, next);
    // A tank's spec level is only its initial level; setLevel() changes the live one.
    this.tanks.forEach((i) => { next.nodes[i].level = this.live.nodes[i].level; });
    const target = this.vector(next, fluidProps(spec.fluid, spec.tempC));
    if (target.length !== this.y2.length) {
      // kAt entries were added: they start at K = 0, so nothing jumps.
      this.y2 = this.vector(this.live, this.props);
      this.y1 = this.y2.slice();
      this.span = new Float64Array(target.length);
    }
    this.target = target;
    for (let i = 0; i < target.length; i++) {
      this.span[i] = Math.abs(target[i] - this.y1[i]) + Math.abs(target[i] - this.y2[i]);
    }
    this.live.fluid = spec.fluid;
    this.moving = true;
  }

  /** Ease a vessel to a level (m above base). Overrides the tank dynamics until it arrives. */
  setLevel(nodeId: string, level: number) {
    const i = this.live.nodes.findIndex((n) => n.id === nodeId);
    if (i < 0) return;
    const k = this.net.kind[i];
    if (k !== NK.tank && k !== NK.reservoir) return;
    const top = this.live.nodes[i].height! || Infinity;
    const l = this.levelEase[i];
    if (!l.on) l.y1 = l.y2 = Math.max(0, this.net.level[i]);
    l.on = true;
    l.target = Math.min(top, Math.max(0, level));
    l.span = Math.abs(l.target - l.y1) + Math.abs(l.target - l.y2);
  }

  get easing(): boolean {
    return this.moving || this.levelEase.some((l) => l.on);
  }

  /** Advance all easing by wall-clock seconds. Exact for any dt, so frame rate does not matter. */
  ease(wallDt: number) {
    if (!(wallDt > 0)) return;
    const q = wallDt / EASE_TAU;
    const x = Math.exp(-q);
    if (this.moving) {
      const { target, y1, y2, span } = this;
      let busy = false;
      for (let i = 0; i < target.length; i++) {
        const a = y1[i] - target[i];
        const b = y2[i] - target[i];
        if (a === 0 && b === 0) continue;
        const na = a * x;
        const nb = (b + a * q) * x;
        if (Math.abs(na) + Math.abs(nb) <= SNAP * span[i]) {
          y1[i] = y2[i] = target[i];
        } else {
          y1[i] = target[i] + na;
          y2[i] = target[i] + nb;
          busy = true;
        }
      }
      this.moving = busy;
      const n = flat(this.live, y2, 1);
      this.props = { rho: Math.exp(y2[n]), mu: Math.exp(y2[n + 1]), Pvap: Math.max(0, Math.exp(y2[n + 2]) - 1) };
      this.applyParams();
    }
    this.levelEase.forEach((l, i) => {
      if (!l.on) return;
      const a = (l.y1 - l.target) * x;
      const b = (l.y2 - l.target + (l.y1 - l.target) * q) * x;
      l.y1 = l.target + a;
      l.y2 = l.target + b;
      if (Math.abs(a) + Math.abs(b) <= SNAP * l.span) { l.y2 = l.target; l.on = false; }
      this.net.level[i] = l.y2;
      if (this.net.kind[i] === NK.reservoir) {
        // Keep the spec and its easing state on the dragged value.
        this.live.nodes[i].level = l.y2;
        const k = i * 6 + 5;
        this.y1[k] = this.y2[k] = this.target[k] = l.y2;
      }
      this.dirty = true;
    });
  }

  /** Back to the loaded levels at t = 0. Parameters stay. */
  reset() {
    this.time = 0;
    this.spilled = 0;
    for (const i of this.tanks) {
      this.net.level[i] = this.initial[i];
      this.levelEase[i].on = false;
    }
    this.net.coldStart();
    this.dirty = true;
    this.solve();
  }

  /** Solve the network with the levels as they are. Cheap when nothing changed. */
  solve() {
    if (!this.dirty) return;
    this.dirty = false;
    if (this.nozzle) return;
    this.net.kappa.fill(0);
    if (!this.net.solve(1e-9, 1e-7)) {
      this.net.coldStart();
      this.net.solve(1e-9, 1e-7);
    }
  }

  /** Advance simulated time by dt seconds. */
  step(dt: number) {
    if (!(dt > 0)) return;
    if (this.nozzle || this.tanks.length === 0) {
      this.solve();
      this.time += dt;
      return;
    }
    const n = Math.max(1, Math.ceil(dt / MAX_DT - 1e-9));
    for (let i = 0; i < n; i++) this.substep(dt / n);
    this.time += dt;
  }

  private substep(dt: number) {
    const { net, tanks, k1, lvl0 } = this;
    for (let t = 0; t < tanks.length; t++) {
      const i = tanks[t];
      net.kappa[i] = (GAM * dt) / net.area[i];
      lvl0[i] = net.level[i];
    }
    this.solveStage();
    for (let t = 0; t < tanks.length; t++) {
      const i = tanks[t];
      k1[i] = net.inflow(i) / net.area[i];
      net.level[i] = lvl0[i] + (1 - GAM) * dt * k1[i];
    }
    this.solveStage();
    for (let t = 0; t < tanks.length; t++) {
      const i = tanks[t];
      // The level may end a few µm below empty. It is kept, so no volume is created:
      // outflow stays blocked until inflow has paid it back. Getters clamp at 0.
      let l = lvl0[i] + dt * ((1 - GAM) * k1[i] + (GAM * net.inflow(i)) / net.area[i]);
      const top = this.live.nodes[i].height!;
      if (top > 0 && l > top) {
        this.spilled += (l - top) * net.area[i];
        l = top;
      }
      net.level[i] = l;
      net.H[i] = net.base[i] + l;
    }
    this.dirty = true;
  }

  private solveStage() {
    if (this.net.solve()) return;
    this.net.coldStart();
    this.net.solve();
  }

  /* ------------------------------- output ------------------------------- */

  get nodeCount() { return this.net.nN; }
  get edgeCount() { return this.net.nE; }
  get frameLength() { return frameLength(this.net.nN, this.net.nE); }
  /** Current (eased) parameters. Do not modify. */
  get spec(): NetSpec { return this.live; }
  get fluid(): FluidProps { return this.props; }
  get converged() { return this.net.converged; }
  get iterations() { return this.net.iterations; }
  private node(id: string) { return this.live.nodes.findIndex((n) => n.id === id); }
  private edge(id: string) { return this.live.edges.findIndex((e) => e.id === id); }
  /** Level above base, m, never negative. */
  level(id: string) { return Math.max(0, this.net.level[this.node(id)]); }
  /** Total head of a node, m. */
  head(id: string) { return this.net.H[this.node(id)]; }
  /** Signed flow, m³/s. */
  flow(id: string) { return this.net.flow(this.edge(id)); }
  /** Total tank volume including the µm-scale overdraft of empty tanks, m³. */
  get volume() {
    let v = 0;
    for (const i of this.tanks) v += this.net.level[i] * this.net.area[i];
    return v;
  }

  /** Write a complete frame (layout in types.ts). */
  writeFrame(out: Float32Array) {
    this.solve();
    const { net, live, props } = this;
    const { nN, nE } = net;
    out.fill(0);
    out[HD.t] = this.time;
    out[HD.rho] = props.rho;
    out[HD.mu] = props.mu;
    out[HD.Pvap] = props.Pvap;
    out[HD.Patm] = PATM;
    out[HD.T] = live.tempC + 273.15;
    out[HD.seq] = this.seq = (this.seq + 1) % 16777216;
    out[HD.playing] = this.playing ? 1 : 0;
    out[HD.spilled] = this.spilled;
    out[HD.volume] = this.volume;
    if (this.nozzle) {
      this.writeGas(out, this.nozzle);
      return;
    }
    this.map.update();
    for (let e = 0; e < nE; e++) {
      sampleEdge(net, live.edges[e], e, this.map.dry[e], this.map.vent[e], out[HD.T], out, edgeOff(nN, e), stationOff(nN, nE, e));
    }
    for (let i = 0; i < nN; i++) {
      const o = nodeOff(i);
      const k = net.kind[i];
      const n = live.nodes[i];
      let q = 0;
      let p = 0;
      let cnt = 0;
      let dry = 1;
      for (let e = 0; e < nE; e++) {
        for (let side = 0; side < 2; side++) {
          if ((side ? net.to[e] : net.from[e]) !== i) continue;
          q += side ? net.flow(e) : -net.flow(e);
          const d = this.map.dry[e];
          dry = Math.min(dry, d);
          // Static pressure at the pipe ends meeting here, moved to the node elevation.
          const s = stationOff(nN, nE, e) + (side ? STATIONS - 1 : 0) * CH;
          p += out[s + C.P] + (1 - d) * props.rho * G * (out[s + C.z] - net.base[i]);
          cnt++;
        }
      }
      out[o + N.qIn] = q;
      out[o + N.z] = net.base[i];
      if (k === NK.junction) {
        out[o + N.empty] = cnt ? dry : 0;
        out[o + N.H] = net.base[i] + (1 - out[o + N.empty]) * (net.H[i] - net.base[i]);
        out[o + N.p] = cnt ? p / cnt : 0;
      } else if (k === NK.outlet) {
        out[o + N.empty] = cnt ? dry : 0;
        out[o + N.H] = net.base[i];
      } else {
        const level = Math.max(0, net.level[i]);
        out[o + N.H] = net.base[i] + level;
        out[o + N.level] = level;
        out[o + N.p] = props.rho * G * level;
        out[o + N.area] = n.area!;
        out[o + N.height] = n.height!;
        out[o + N.empty] = 1 - Math.min(1, level / RAMP);
      }
    }
  }

  private writeGas(out: Float32Array, s: NozzleSolution) {
    const { net, live } = this;
    const { nN, nE } = net;
    const gas = live.gas!;
    const rho0 = gas.P0 / (R_AIR * gas.T0);
    out[HD.rho] = rho0;
    out[HD.mu] = muAir(gas.T0);
    out[HD.Pvap] = 0;
    out[HD.T] = gas.T0;
    out[HD.gasRegime] = s.regime;
    out[HD.mdot] = s.mdot;
    for (let e = 0; e < nE; e++) {
      const eo = edgeOff(nN, e);
      const so = stationOff(nN, nE, e);
      if (e === this.gasEdge) {
        sampleNozzle(live.edges[e], gas, s, net.z, e * STATIONS, out, eo, so);
      } else {
        // Anything else in a gas spec carries no flow.
        net.Q[e] = 0;
        sampleEdge(net, live.edges[e], e, 1, 1, gas.T0, out, eo, so);
      }
    }
    const ed = this.gasEdge;
    const Q = out[edgeOff(nN, ed) + E.Q];
    for (let i = 0; i < nN; i++) {
      const o = nodeOff(i);
      const up = i === net.from[ed];
      const down = i === net.to[ed];
      const p = (up ? gas.P0 : down ? gas.Pb : PATM) - PATM;
      out[o + N.p] = p;
      out[o + N.z] = net.base[i];
      out[o + N.H] = net.base[i] + p / (rho0 * G);
      out[o + N.qIn] = up ? -Q : down ? Q : 0;
      out[o + N.area] = live.nodes[i].area!;
      out[o + N.height] = live.nodes[i].height!;
      out[o + N.level] = live.nodes[i].level!;
    }
  }

  /** Allocate and write a frame. */
  frame(): Float32Array {
    const f = new Float32Array(this.frameLength);
    this.writeFrame(f);
    return f;
  }
}

