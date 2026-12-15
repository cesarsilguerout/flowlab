/** The worker's logic without the worker, so it can be tested with a fake clock. */
import type { NetSpec, SolverApi } from './types';
import { Simulation } from './simulation';

const SUB = 1 / 120;
const MAX_WALL = 0.1;
const FAST = 1 / 60;
const SLOW = 0.25;

export class Engine implements SolverApi {
  sim: Simulation | null = null;
  private onFrame: ((buf: ArrayBuffer) => unknown) | null = null;
  private playing = true;
  private timeScale = 1;
  private last = NaN;
  private acc = 0;
  private sinceFrame = Infinity;
  private inFlight = 0;

  /** send: hands a finished frame to the callback (the worker transfers it). */
  constructor(private readonly send: (cb: (buf: ArrayBuffer) => unknown, buf: ArrayBuffer) => unknown) {}

  load(spec: NetSpec, onFrame: (buf: ArrayBuffer) => void) {
    this.sim = new Simulation(spec);
    this.sim.playing = this.playing;
    this.onFrame = onFrame;
    this.acc = 0;
    this.inFlight = 0;
    this.sinceFrame = Infinity;
  }

  update(spec: NetSpec) {
    this.sim?.update(spec);
  }

  setLevel(nodeId: string, level: number) {
    this.sim?.setLevel(nodeId, level);
  }

  control(c: { playing?: boolean; timeScale?: number }) {
    if (c.playing !== undefined) this.playing = c.playing;
    if (c.timeScale !== undefined && Number.isFinite(c.timeScale)) {
      this.timeScale = Math.min(10, Math.max(0.1, c.timeScale));
    }
    if (this.sim) this.sim.playing = this.playing;
    this.sinceFrame = Infinity;
  }

  reset() {
    this.sim?.reset();
    this.acc = 0;
    this.sinceFrame = Infinity;
  }

  /** Call often with a monotonic clock in seconds. */
  tick(now: number) {
    const raw = Number.isNaN(this.last) ? 0 : Math.max(0, now - this.last);
    this.last = now;
    const { sim } = this;
    if (!sim) return;
    const wall = Math.min(raw, MAX_WALL);
    const wasEasing = sim.easing;
    if (wasEasing) sim.ease(wall);
    if (this.playing) {
      this.acc += wall * this.timeScale;
      const n = Math.floor(this.acc / SUB + 1e-9);
      for (let i = 0; i < n; i++) sim.step(SUB);
      this.acc = Math.max(0, this.acc - n * SUB);
    }
    this.sinceFrame += raw;
    const every = this.playing || wasEasing ? FAST : SLOW;
    // Half a tick of slack keeps the average at the requested rate.
    if (this.sinceFrame >= every - 0.004) this.post();
  }

  private post() {
    const { sim, onFrame } = this;
    // Skip frames while the receiver is far behind instead of queueing them.
    if (!sim || !onFrame || this.inFlight > 8) return;
    this.sinceFrame = 0;
    const f = new Float32Array(sim.frameLength);
    sim.writeFrame(f);
    const r = this.send(onFrame, f.buffer as ArrayBuffer);
    if (r instanceof Promise) {
      this.inFlight++;
      const done = () => { if (this.onFrame === onFrame) this.inFlight = Math.max(0, this.inFlight - 1); };
      r.then(done, done);
    }
  }
}
