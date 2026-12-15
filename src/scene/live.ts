/** Live solver state for one stage: last two frames, the interpolated frame, GPU atlases, geometry easing, and history. */
import * as THREE from 'three';
import { C, CH, E, HD, N, STATIONS, edgeOff, frameLength, nodeOff, stationOff, type NetSpec, type Vec3 } from '@/solver/types';
import type { View } from '@/presets';
import { PATHN, edgePath } from './layout';
import { approach, clamp } from '@/design/easing';
import { get } from '@/ui/store';

export const MAXE = 32;
export const BINS = 16;
const HIST = 1800;

export class Live {
  spec: NetSpec;
  view: View;
  nN: number;
  nE: number;
  /** Interpolated frame, laid out per solver/types.ts. */
  cur: Float32Array;
  ready = false;
  private a: Float32Array;
  private b: Float32Array;
  private ta = 0;
  private tb = 0;

  /** 64 × 4·MAXE RGBA32F. Band e, row r holds channels 4r..4r+3. */
  stationTex: THREE.DataTexture;
  /** 256 × 4·MAXE RGBA32F. Row 0: xyz, radius. Row 1: N, s(mass fraction). Row 2: B. Row 3: phase per radial bin. */
  pathTex: THREE.DataTexture;
  private st: Float32Array<ArrayBuffer>;
  private pt: Float32Array<ArrayBuffer>;
  private phase = new Float64Array(MAXE * BINS);

  /** Eased centreline positions in stage units, per edge. */
  pos: Float32Array[] = [];
  private target: Float32Array[] = [];
  /** Bumped whenever the geometry of an edge moved. */
  version: number[] = [];
  nodePos: THREE.Vector3[] = [];
  private nodeTarget: THREE.Vector3[] = [];
  private lastD: Float32Array[] = [];

  /** Smoothed colour ranges shared by scene, legend and charts. */
  pMin = 0; pMax = 1; vMax = 1; rhoMax = 1; machMax = 1;
  /** Seconds since the stage appeared, and dissolve progress 0..1. */
  age = 0; out = 0;

  hist = { n: 0, head: 0, t: new Float64Array(HIST), cols: [] as Float64Array[] };
  private lastHist = -1;

  constructor(spec: NetSpec, view: View) {
    this.spec = spec;
    this.view = view;
    this.nN = spec.nodes.length;
    this.nE = spec.edges.length;
    const len = frameLength(this.nN, this.nE);
    this.cur = new Float32Array(len);
    this.a = new Float32Array(len);
    this.b = new Float32Array(len);
    this.st = new Float32Array(STATIONS * 4 * MAXE * 4);
    this.pt = new Float32Array(PATHN * 4 * MAXE * 4);
    const tex = (d: Float32Array<ArrayBuffer>, w: number) => {
      const t = new THREE.DataTexture(d, w, 4 * MAXE, THREE.RGBAFormat, THREE.FloatType);
      t.needsUpdate = true;
      return t;
    };
    this.stationTex = tex(this.st, STATIONS);
    this.pathTex = tex(this.pt, PATHN);
    this.setSpec(spec, true);
    for (let i = 0; i < this.phase.length; i++) this.phase[i] = 0;
    this.hist.cols = Array.from({ length: this.nN + this.nE + 8 }, () => new Float64Array(HIST));
  }

  toScene(p: Vec3 | [number, number, number], o = new THREE.Vector3()) {
    const { S, origin } = this.view;
    return o.set((p[0] - origin[0]) * S, (p[1] - origin[1]) * S, (p[2] - origin[2]) * S);
  }
  /** Total or piezometric head in metres → stage height. Elevation is true scale; head above the pipe uses headScale. */
  headY(z: number, head: number) { return (z + (head - z) * this.view.headScale) * this.view.S; }
  rOf(D: number) { return (D / 2) * this.view.S * this.view.dEx; }

  setSpec(spec: NetSpec, snap = false) {
    this.spec = spec;
    const v = new THREE.Vector3();
    spec.edges.forEach((e, i) => {
      const p = edgePath(spec, e).pos;
      const t = new Float32Array(p.length);
      for (let k = 0; k < PATHN; k++) { this.toScene([p[k * 3], p[k * 3 + 1], p[k * 3 + 2]], v); v.toArray(t, k * 3); }
      this.target[i] = t;
      if (snap) { this.pos[i] = t.slice(); this.version[i] = 1; this.lastD[i] = new Float32Array(STATIONS); }
    });
    spec.nodes.forEach((n, i) => {
      this.nodeTarget[i] = this.toScene(n.p);
      if (snap) this.nodePos[i] = this.nodeTarget[i].clone();
    });
  }

  push(buf: ArrayBuffer) {
    const f = new Float32Array(buf);
    if (f.length !== this.cur.length) return;
    const now = performance.now();
    if (!this.ready) { this.a.set(f); this.b.set(f); this.cur.set(f); this.ta = now - 16; this.tb = now; this.ready = true; return; }
    [this.a, this.b] = [this.b, this.a];
    this.b.set(f);
    this.ta = this.tb;
    this.tb = now;
  }

  // ---- readers on the interpolated frame ----
  h(slot: number) { return this.cur[slot]; }
  n(i: number, f: number) { return this.cur[nodeOff(i) + f]; }
  e(i: number, f: number) { return this.cur[edgeOff(this.nN, i) + f]; }
  eIdx(id: string) { return this.spec.edges.findIndex((x) => x.id === id); }
  nIdx(id: string) { return this.spec.nodes.findIndex((x) => x.id === id); }
  /** Channel c at fraction s of edge i, linearly interpolated. */
  at(i: number, s: number, c: number) {
    const x = clamp(s) * (STATIONS - 1);
    const k = Math.min(STATIONS - 2, Math.floor(x));
    const o = stationOff(this.nN, this.nE, i) + k * CH + c;
    return this.cur[o] + (this.cur[o + CH] - this.cur[o]) * (x - k);
  }
  posAt(i: number, s: number, o = new THREE.Vector3()) {
    const p = this.pos[i];
    const x = clamp(s) * (PATHN - 1);
    const k = Math.min(PATHN - 2, Math.floor(x));
    const f = x - k;
    return o.set(p[k * 3] + (p[k * 3 + 3] - p[k * 3]) * f, p[k * 3 + 1] + (p[k * 3 + 4] - p[k * 3 + 1]) * f, p[k * 3 + 2] + (p[k * 3 + 5] - p[k * 3 + 2]) * f);
  }
  tangentAt(i: number, s: number, o = new THREE.Vector3()) {
    const a = this.posAt(i, s - 0.006);
    return this.posAt(i, s + 0.006, o).sub(a).normalize();
  }

  /** Once per display frame. `visual` scales tracer speed only. */
  tick(dt: number, visual: number, timeScale: number) {
    this.age += dt;
    if (!this.ready) return;
    const now = performance.now();
    const gap = Math.max(1, this.tb - this.ta);
    const w = clamp((now - this.tb) / gap);
    const { a, b, cur } = this;
    for (let i = 0; i < cur.length; i++) cur[i] = a[i] + (b[i] - a[i]) * w;

    // Geometry eases toward the drawn target with the same feel as the solver's actuators.
    for (let i = 0; i < this.nE; i++) {
      const p = this.pos[i], t = this.target[i];
      let moved = 0;
      const k = 1 - Math.exp(-dt / 0.09);
      for (let j = 0; j < p.length; j++) { const d = t[j] - p[j]; if (d > 1e-5 || d < -1e-5) { p[j] += d * k; moved = 1; } }
      const ld = this.lastD[i];
      const o = stationOff(this.nN, this.nE, i);
      for (let j = 0; j < STATIONS; j++) { const D = cur[o + j * CH + C.D]; if (Math.abs(D - ld[j]) > 1e-6) { ld[j] = D; moved = 1; } }
      if (moved) this.version[i]++;
    }
    for (let i = 0; i < this.nN; i++) {
      this.nodePos[i].lerp(this.nodeTarget[i], 1 - Math.exp(-dt / 0.09));
    }

    this.ranges(dt);
    this.upload(dt, visual, timeScale);
    this.record();
  }

  private first = true;
  private ranges(dt: number) {
    let lo = Infinity, hi = -Infinity, v = 0.05, r = 0.01, m = 0.1;
    for (let e = 0; e < this.nE; e++) {
      const o = stationOff(this.nN, this.nE, e);
      if (this.e(e, E.dry) > 0.5) continue;
      for (let k = 0; k < STATIONS; k++) {
        const q = o + k * CH;
        const p = this.cur[q + C.P];
        if (p < lo) lo = p;
        if (p > hi) hi = p;
        v = Math.max(v, Math.abs(this.cur[q + C.V]));
        r = Math.max(r, this.cur[q + C.rho]);
        m = Math.max(m, this.cur[q + C.M]);
      }
    }
    if (!this.spec.gas) {
      const rho = this.h(HD.rho);
      this.spec.nodes.forEach((n, i) => {
        if (n.kind === 'tank' || n.kind === 'reservoir') { lo = Math.min(lo, 0); hi = Math.max(hi, rho * 9.80665 * this.n(i, N.level)); }
      });
    }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < 200) { const c = (hi + lo) / 2; lo = c - 100; hi = c + 100; }
    const tau = this.first ? 1e-6 : 0.25;
    this.first = false;
    this.pMin = approach(this.pMin, lo, tau, dt);
    this.pMax = approach(this.pMax, hi, tau, dt);
    this.vMax = approach(this.vMax, v, tau, dt);
    this.rhoMax = approach(this.rhoMax, r, tau, dt);
    this.machMax = approach(this.machMax, m, tau, dt);
  }

  private cum = new Float32Array(STATIONS);
  private upload(dt: number, visual: number, timeScale: number) {
    const { st, pt, cur } = this;
    const playing = this.h(HD.playing);
    const T = new THREE.Vector3(), B = new THREE.Vector3(), Nn = new THREE.Vector3(), prevB = new THREE.Vector3();
    for (let e = 0; e < this.nE; e++) {
      const o = stationOff(this.nN, this.nE, e);
      for (let k = 0; k < STATIONS; k++) {
        for (let r = 0; r < 4; r++) {
          const d = ((e * 4 + r) * STATIONS + k) * 4;
          const q = o + k * CH + r * 4;
          st[d] = cur[q]; st[d + 1] = cur[q + 1]; st[d + 2] = cur[q + 2]; st[d + 3] = cur[q + 3];
        }
      }
      // Mass coordinate: m(s) = ∫ρA ds. Its inverse turns a particle's phase into a position.
      const L = Math.max(this.e(e, E.L), 1e-3);
      const ds = L / (STATIONS - 1);
      const cum = this.cum;
      cum[0] = 0;
      for (let k = 1; k < STATIONS; k++) {
        const q0 = o + (k - 1) * CH, q1 = o + k * CH;
        const g = (cur[q0 + C.rho] * cur[q0 + C.D] ** 2 + cur[q1 + C.rho] * cur[q1 + C.D] ** 2) * 0.5 * (Math.PI / 4);
        cum[k] = cum[k - 1] + Math.max(g, 1e-9) * ds;
      }
      const M = cum[STATIONS - 1];
      const p = this.pos[e];
      const row = (r: number, k: number) => ((e * 4 + r) * PATHN + k) * 4;
      prevB.set(0, 0, 1);
      let j = 0;
      for (let k = 0; k < PATHN; k++) {
        const s = k / (PATHN - 1);
        const k0 = Math.max(0, k - 1), k1 = Math.min(PATHN - 1, k + 1);
        T.set(p[k1 * 3] - p[k0 * 3], p[k1 * 3 + 1] - p[k0 * 3 + 1], p[k1 * 3 + 2] - p[k0 * 3 + 2]).normalize();
        B.set(-T.z, 0, T.x);
        if (B.lengthSq() < 0.02) B.copy(prevB).addScaledVector(T, -prevB.dot(T));
        B.normalize();
        if (B.dot(prevB) < 0) B.negate();
        prevB.copy(B);
        Nn.crossVectors(B, T);
        let w = row(0, k);
        pt[w] = p[k * 3]; pt[w + 1] = p[k * 3 + 1]; pt[w + 2] = p[k * 3 + 2]; pt[w + 3] = this.rOf(this.at(e, s, C.D));
        while (j < STATIONS - 2 && cum[j + 1] < s * M) j++;
        const inv = (j + (s * M - cum[j]) / Math.max(cum[j + 1] - cum[j], 1e-12)) / (STATIONS - 1);
        w = row(1, k);
        pt[w] = Nn.x; pt[w + 1] = Nn.y; pt[w + 2] = Nn.z; pt[w + 3] = inv;
        w = row(2, k);
        pt[w] = B.x; pt[w + 1] = B.y; pt[w + 2] = B.z; pt[w + 3] = 0;
      }
      const rhoT = this.spec.gas ? this.h(HD.mdot) : this.e(e, E.Q) * cur[o + C.rho];
      const tb = this.e(e, E.turb);
      const adv = playing > 0.5 ? (rhoT / Math.max(M, 1e-12)) * dt * visual * Math.min(timeScale, 2) * this.tracerScale : 0;
      for (let q = 0; q < BINS; q++) {
        const r = Math.sqrt((q + 0.5) / BINS);
        const prof = 2 * (1 - r * r) * (1 - tb) + 1.2245 * Math.pow(1 - r, 1 / 7) * tb;
        const id = e * BINS + q;
        let ph = this.phase[id] + clamp(adv * prof, -0.45, 0.45);
        ph -= Math.floor(ph);
        this.phase[id] = ph;
        pt[row(3, q)] = ph;
      }
    }
    this.stationTex.needsUpdate = true;
    this.pathTex.needsUpdate = true;
  }
  /** Fixed slow-down so tracers are followable. Shown to the user as part of the "visual speed" label. */
  get tracerScale() { return this.spec.gas ? 0.0035 : 0.35; }

  /** Columns: node levels, edge flows, then P and |V| for pins A to D. 30 Hz. */
  private record() {
    const t = this.h(HD.t);
    const H = this.hist;
    if (t < this.lastHist - 1e-3) { H.n = 0; H.head = 0; this.lastHist = -1; }
    if (performance.now() - this.histWall < 33 || t <= this.lastHist + 1e-4) return;
    this.histWall = performance.now();
    this.lastHist = t;
    const i = H.head;
    H.t[i] = t;
    for (let k = 0; k < this.nN; k++) H.cols[k][i] = this.n(k, N.level);
    for (let k = 0; k < this.nE; k++) H.cols[this.nN + k][i] = this.e(k, E.Q);
    const pr = get().probes;
    for (let k = 0; k < 4; k++) {
      const q = pr.find((x) => x.id === 'ABCD'[k]);
      const e = q ? this.eIdx(q.edge) : -1;
      H.cols[this.nN + this.nE + k * 2][i] = e < 0 ? NaN : this.at(e, q!.s, C.P);
      H.cols[this.nN + this.nE + k * 2 + 1][i] = e < 0 ? NaN : Math.abs(this.at(e, q!.s, C.V));
    }
    H.head = (i + 1) % HIST;
    H.n = Math.min(HIST, H.n + 1);
  }
  private histWall = 0;
  clearHistory() { this.hist.n = 0; this.hist.head = 0; this.lastHist = -1; }
  /** Ordered copy of a history column (or time when c < 0). */
  series(c: number) {
    const { n, head, t, cols } = this.hist;
    const src = c < 0 ? t : cols[c];
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = src[(head - n + i + HIST) % HIST];
    return out;
  }

  dispose() { this.stationTex.dispose(); this.pathTex.dispose(); }
}
