import { describe, expect, it } from 'vitest';
import { Simulation } from './simulation';
import { Engine } from './engine';
import { areaOf, RAMP, supplyRamp } from './network';
import { edge, net, node, rng } from './testkit';
import { C, CH, E, G, HD, N, STATIONS, edgeOff, frameLength, nodeOff, stationOff,
  type EdgeSpec, type FluidId, type NetSpec, type NodeSpec } from './types';

const near = (v: number, ref: number, rel: number) => expect(Math.abs(v / ref - 1), `${v} vs ${ref}`).toBeLessThan(rel);
const DT = 1 / 120;

/** Closed networks of tanks at mixed elevations with raised ports, pumps, valves and empty tanks. */
function randomTanks(R: () => number): NetSpec {
  const nodes: NodeSpec[] = [];
  const nj = 1 + Math.floor(R() * 8);
  const nt = 2 + Math.floor(R() * 3);
  for (let i = 0; i < nj; i++) nodes.push(node('j' + i, 'junction', R() * 5));
  for (let i = 0; i < nt; i++) nodes.push(node('t' + i, 'tank', R() * 6, { level: R() < 0.3 ? 0 : R(), height: 1.2, area: 0.02 * 50 ** R() }));
  const edges: EdgeSpec[] = [];
  const ne = nodes.length + Math.floor(R() * 8);
  for (let e = 0; e < ne; e++) {
    const tree = e < nodes.length - 1;
    const a = tree ? e + 1 : Math.floor(R() * nodes.length);
    const b = Math.floor(R() * (tree ? e + 1 : nodes.length));
    if (a === b) continue;
    const port = (n: NodeSpec) => n.p[1] + (n.kind === 'tank' && R() < 0.5 ? R() * 1.2 : 0);
    const za = port(nodes[a]);
    const zb = port(nodes[b]);
    const o: Partial<EdgeSpec> = {
      L: 0.05 + R() * 20, D1: 0.01 * 10 ** R(), eps: R() * 1e-4, K: R() < 0.5 ? 0 : R() * 3,
      z: Array.from({ length: STATIONS }, (_, i) => za + ((zb - za) * i) / (STATIONS - 1)),
    };
    const u = R();
    if (u < 0.15) Object.assign(o, { kind: 'valve', opening: R() < 0.2 ? 0 : R(), Kopen: 0.2 });
    else if (u < 0.3) Object.assign(o, { kind: 'pump', speed: R() < 0.2 ? 0 : R() * 1.5, H0: 5 + R() * 30, a: 10 ** (2 + 3 * R()) });
    edges.push(edge('e' + e, nodes[a].id, nodes[b].id, o));
  }
  return net(nodes, edges, { fluid: (['water', 'oil', 'glycerin', 'mercury'] as FluidId[])[Math.floor(R() * 4)] });
}

describe('tank dynamics', () => {
  const orifice = (K = 0) => net(
    [node('t', 'tank', 0, { level: 1, area: 0.5, height: 1.5 }), node('o', 'outlet', 0)],
    [edge('p', 't', 'o', { L: 0, D1: 0.04, K })]);

  it.each([0, 1.5])('Torricelli: drain time with K = %d', (K) => {
    const sim = new Simulation(orifice(K));
    near(sim.flow('p'), areaOf(0.04) * Math.sqrt((2 * G) / (1 + K)), 1e-5);
    // sqrt(h) falls linearly: t = (A/a)·sqrt(2(1+K)/g)·(1 - sqrt(h)), h0 = 1 m
    const k = (0.5 / areaOf(0.04)) * Math.sqrt((2 * (1 + K)) / G);
    for (const h of [0.5, 0.1, 0.01]) {
      let prev = sim.level('t');
      while (sim.level('t') > h) { prev = sim.level('t'); sim.step(DT); }
      const t = sim.time - DT * ((h - sim.level('t')) / (prev - sim.level('t')));
      near(t, k * (1 - Math.sqrt(h)), 1e-4);
    }
    // In the last 2 mm the port starts to draw air: flow is supplyRamp(h) times Torricelli's.
    // Time from RAMP to 10 µm = k/2 x integral of dh / (ramp sqrt(h)), midpoint rule in h^1/4.
    while (sim.level('t') > 1e-5) sim.step(DT);
    const [y0, y1] = [1e-5 ** 0.25, RAMP ** 0.25];
    let tail = 0;
    for (let i = 0; i < 4000; i++) {
      const y = y0 + ((y1 - y0) * (i + 0.5)) / 4000;
      tail += ((k / 2) * ((4 * y * (y1 - y0)) / 4000)) / supplyRamp(y ** 4);
    }
    near(sim.time, k * (1 - Math.sqrt(RAMP)) + tail, 1e-3);
    while (sim.flow('p') > 0) sim.step(DT);
    near(sim.time, k, 0.05);
    expect(sim.level('t')).toBeLessThan(1e-7);
    expect(sim.frame()[edgeOff(2, 0) + E.dry]).toBe(1);
  });

  it('is second order in time', () => {
    const k = (0.5 / areaOf(0.04)) * Math.sqrt(2 / G);
    const err = (n: number) => {
      const spec = orifice();
      spec.nodes[0].area = 0.005;
      const sim = new Simulation(spec);
      const T = 1.2;
      for (let i = 0; i < n; i++) sim.step(T / n);
      return Math.abs(sim.level('t') - (1 - (T * 100) / k) ** 2);
    };
    expect(err(80) / err(160)).toBeGreaterThan(3.5);
  });

  it('drain: lost volume equals the integrated outflow within 0.01 %', () => {
    const sim = new Simulation(net(
      [node('t', 'tank', 1, { level: 1, area: 0.2, height: 1.5 }), node('j', 'junction', 0.5), node('o', 'outlet', 0)],
      [edge('p', 't', 'j', { L: 2, D1: 0.03, K: 0.5 }), edge('q', 'j', 'o', { L: 3, D1: 0.03, kAt: [{ s: 0.5, K: 0.9 }] })]));
    let out = 0;
    let q = sim.flow('q');
    for (let i = 0; i < 400 * 120; i++) {
      sim.step(DT);
      const q1 = sim.flow('q');
      out += 0.5 * (q + q1) * DT;
      q = q1;
    }
    expect(sim.level('t')).toBe(0);
    expect(q).toBe(0);
    expect(Math.abs(out / 0.2 - 1)).toBeLessThan(1e-4);
  });

  it('two equalizing tanks: volume conserved within 0.01 %, levels meet without chatter', () => {
    const sim = new Simulation(net(
      [node('a', 'tank', 0, { level: 2, area: 0.6, height: 3 }), node('b', 'tank', 0, { level: 0.2, area: 0.3, height: 3 })],
      [edge('p', 'a', 'b', { L: 0.5, D1: 0.15, K: 0.5 })]));
    const v0 = 2 * 0.6 + 0.2 * 0.3;
    let last = sim.flow('p');
    let worst = 0;
    let back = 0;
    for (let i = 0; i < 120 * 300; i++) {
      sim.step(DT);
      worst = Math.max(worst, Math.abs(sim.volume / v0 - 1));
      const q = sim.flow('p');
      expect(Math.abs(q)).toBeLessThanOrEqual(Math.abs(last) + 1e-9);
      if (q < 0) back = Math.max(back, -q);
      last = q;
    }
    // One crossing may overshoot by a hair (< 1 mm/s in the pipe), then it dies out.
    expect(back).toBeLessThan(1e-3 * areaOf(0.15));
    expect(last).toBe(0);
    expect(worst).toBeLessThan(1e-9);
    near(sim.level('a'), v0 / 0.9, 1e-4);
    near(sim.level('b'), v0 / 0.9, 1e-4);
  });

  it('equalizing time matches the closed form for a pure K loss', () => {
    // d(dh)/dt = -a·sqrt(2 g dh/(K+1))·(1/A1 + 1/A2)
    const sim = new Simulation(net(
      [node('a', 'tank', 0, { level: 2, area: 0.6, height: 3 }), node('b', 'tank', 0, { level: 1, area: 0.3, height: 3 })],
      [edge('p', 'a', 'b', { L: 0, D1: 0.05, K: 4 })]));
    const c = areaOf(0.05) * Math.sqrt((2 * G) / 5) * (1 / 0.6 + 1 / 0.3);
    const T = 60;
    for (let i = 0; i < T * 120; i++) sim.step(DT);
    near(sim.level('a') - sim.level('b'), (1 - (c * T) / 2) ** 2, 1e-4);
  });

  it('overflow is capped at the rim and counted', () => {
    const sim = new Simulation(net(
      [node('a', 'reservoir', 2, { level: 1 }), node('t', 'tank', 0, { level: 0.9, area: 0.2, height: 1 })],
      [edge('p', 'a', 't', { L: 2, D1: 0.05 })]));
    let in_ = 0;
    let q = sim.flow('p');
    for (let i = 0; i < 1200; i++) { sim.step(DT); in_ += 0.5 * DT * (q + sim.flow('p')); q = sim.flow('p'); }
    expect(sim.level('t')).toBe(1);
    near(sim.spilled + 0.1 * 0.2, in_, 1e-4);
    near(sim.frame()[HD.spilled], sim.spilled, 1e-6);
  });

  it('a pump refilling the tank it starves settles without creating volume', () => {
    const sim = new Simulation(net(
      [node('lo', 'tank', 0, { level: 0.3, area: 0.05, height: 1 }), node('hi', 'tank', 3, { level: 0.2, area: 0.2, height: 1 }), node('j', 'junction', 0)],
      [edge('u', 'lo', 'j', { kind: 'pump', L: 0.3, H0: 15, a: 2e4 }),
        edge('r', 'j', 'hi', { L: 4, z: Array.from({ length: STATIONS }, (_, i) => (4 * i) / (STATIONS - 1)) }),
        edge('d', 'hi', 'lo', { L: 4, D1: 0.04 })]));
    const v0 = sim.volume;
    for (let i = 0; i < 120 * 120; i++) sim.step(DT);
    near(sim.volume, v0, 1e-9);
    const q = [];
    for (let i = 0; i < 60; i++) { sim.step(DT); q.push(sim.flow('u')); }
    expect(Math.max(...q) - Math.min(...q)).toBeLessThan(0.01 * Math.max(...q));
    near(sim.flow('u'), sim.flow('d'), 0.01);
    expect(sim.frame().every(Number.isFinite)).toBe(true);
  });

  it('random tank networks: every step converges, volume balances, nothing oscillates', () => {
    const R = rng(3);
    for (let c = 0; c < 150; c++) {
      const s = randomTanks(R);
      const sim = new Simulation(s);
      const ids = s.edges.map((e) => e.id);
      const v0 = sim.volume;
      let prev = ids.map((id) => sim.flow(id));
      const dir = ids.map(() => 0);
      let flips = 0;
      for (let i = 0; i < 900; i++) {
        sim.step(DT);
        if (!sim.converged) throw new Error(`case ${c} step ${i} did not converge`);
        const q = ids.map((id) => sim.flow(id));
        const big = Math.max(1e-6, ...q.map(Math.abs));
        q.forEach((x, k) => {
          const d = x - prev[k];
          if (i > 600 && d * dir[k] < 0 && Math.min(Math.abs(d), Math.abs(dir[k])) > 0.02 * big) flips++;
          dir[k] = d;
        });
        prev = q;
      }
      expect(flips, `case ${c}`).toBeLessThan(10);
      expect(Math.abs(sim.volume + sim.spilled - v0)).toBeLessThan(1e-7 * Math.max(v0, 0.01));
      expect(sim.frame().every(Number.isFinite)).toBe(true);
    }
  }, 60000);

  it('resets to the loaded levels but keeps edited parameters', () => {
    const sim = new Simulation(orifice());
    const s = orifice();
    s.edges[0].D1 = s.edges[0].D2 = 0.06;
    sim.update(s);
    for (let i = 0; i < 240; i++) { sim.ease(DT); sim.step(DT); }
    sim.reset();
    expect([sim.time, sim.level('t'), sim.spilled]).toEqual([0, 1, 0]);
    near(sim.flow('p'), areaOf(0.06) * Math.sqrt(2 * G), 1e-5);
  });
});

describe('easing', () => {
  const spec = (o: { D?: number; open?: number; fluid?: NetSpec['fluid']; level?: number } = {}) => net(
    [node('a', 'reservoir', 2, { level: o.level ?? 1 }), node('j', 'junction', 1), node('b', 'reservoir', 0, { level: 1 })],
    [edge('p', 'a', 'j', { L: 5, D1: o.D ?? 0.05, D2: o.D ?? 0.05 }), edge('v', 'j', 'b', { kind: 'valve', opening: o.open ?? 1 })],
    { fluid: o.fluid ?? 'water' });

  it('settles in about 0.4 s of wall time, monotone, and lands exactly', () => {
    const sim = new Simulation(spec());
    sim.update(spec({ D: 0.1 }));
    let last = 0.05;
    for (let i = 0; i < 48; i++) {
      sim.ease(DT);
      const D = sim.spec.edges[0].D1;
      expect(D).toBeGreaterThanOrEqual(last);
      expect(D - last).toBeLessThan(0.05 * 0.06);
      last = D;
    }
    expect(Math.abs(last - 0.1)).toBeLessThan(0.05 * 0.011);
    for (let i = 0; i < 60; i++) sim.ease(DT);
    expect(sim.easing).toBe(false);
    expect(sim.spec.edges[0].D1).toBe(0.1);
  });

  it('does not depend on the tick length', () => {
    const run = (n: number) => {
      const sim = new Simulation(spec());
      sim.update(spec({ D: 0.1 }));
      for (let i = 0; i < n; i++) sim.ease(0.2 / n);
      return sim.spec.edges[0].D1;
    };
    near(run(1), run(50), 1e-12);
  });

  it('is continuous and stays in range when retargeted mid-way', () => {
    const sim = new Simulation(spec());
    sim.update(spec({ D: 0.1, level: 2 }));
    let last = 0.05;
    let vel = 0;
    let q = sim.flow('p');
    for (let i = 0; i < 160; i++) {
      if (i === 12) sim.update(spec({ D: 0.03, level: 0.5 }));
      if (i === 24) sim.update(spec({ D: 0.08, level: 1.5 }));
      sim.ease(DT);
      sim.solve();
      const D = sim.spec.edges[0].D1;
      expect(D).toBeGreaterThan(0.03);
      expect(D).toBeLessThan(0.1);
      expect(Math.abs(D - last - vel)).toBeLessThan(0.07 * 0.025);
      expect(Math.abs(sim.flow('p') - q)).toBeLessThan(0.0025);
      vel = D - last;
      last = D;
      q = sim.flow('p');
    }
    expect(sim.spec.edges[0].D1).toBe(0.08);
    expect(sim.spec.nodes[0].level).toBe(1.5);
  });

  it('a paused simulation follows a closing valve down to exactly zero', () => {
    const sim = new Simulation(spec());
    sim.update(spec({ open: 0 }));
    let q = sim.flow('p');
    for (let i = 0; i < 150; i++) { sim.ease(DT); sim.solve(); expect(sim.flow('p')).toBeLessThanOrEqual(q + 1e-9); q = sim.flow('p'); }
    expect(q).toBe(0);
    expect(sim.time).toBe(0);
  });

  it('changes fluid through positive, monotone properties', () => {
    const sim = new Simulation(spec());
    sim.update(spec({ fluid: 'glycerin' }));
    let mu = sim.fluid.mu;
    for (let i = 0; i < 150; i++) { sim.ease(DT); sim.solve(); expect(sim.fluid.mu).toBeGreaterThanOrEqual(mu); mu = sim.fluid.mu; }
    near(mu, 1.41, 0.02);
    expect(sim.easing).toBe(false);
  });

  it('kAt entries can be added while running', () => {
    const sim = new Simulation(spec());
    const s = spec();
    s.edges[0].kAt = [{ s: 0.5, K: 5 }];
    const q0 = sim.flow('p');
    sim.update(s);
    sim.ease(1e-4);
    sim.solve();
    near(sim.flow('p'), q0, 1e-3);
    for (let i = 0; i < 150; i++) sim.ease(DT);
    sim.solve();
    expect(sim.flow('p')).toBeLessThan(0.95 * q0);
    near(sim.flow('p'), new Simulation(s).flow('p'), 1e-7);
  });

  it('setLevel eases a tank and clamps to its height', () => {
    const sim = new Simulation(net([node('t', 'tank', 0, { level: 1, area: 1, height: 2 }), node('o', 'outlet', 0)], [edge('p', 't', 'o', { D1: 0.02 })]));
    sim.setLevel('t', 5);
    let last = 1;
    for (let i = 0; i < 150; i++) { sim.ease(DT); sim.solve(); const l = sim.level('t'); expect(l).toBeGreaterThanOrEqual(last); last = l; }
    expect(last).toBe(2);
    expect(sim.easing).toBe(false);
  });
});

describe('frames', () => {
  it('fills the documented layout', () => {
    const s = net([node('t', 'tank', 1, { level: 0.8, area: 0.7, height: 1.2 }), node('j', 'junction', 0.5), node('o', 'outlet', 0)],
      [edge('p', 't', 'j', { L: 2, K: 0.5 }), edge('q', 'j', 'o', { L: 2 })]);
    const sim = new Simulation(s);
    sim.playing = true;
    sim.step(DT);
    const f = sim.frame();
    expect(f.length).toBe(frameLength(3, 2));
    near(f[HD.t], DT, 1e-6);
    expect([f[HD.playing], f[HD.seq], f[HD.Patm]]).toEqual([1, 1, 101325]);
    near(f[HD.volume], 0.8 * 0.7 - f[edgeOff(3, 0) + E.Q] * DT, 1e-6);
    const t = nodeOff(0);
    near(f[t + N.H], 1 + f[t + N.level], 1e-6);
    near(f[t + N.p], f[HD.rho] * G * f[t + N.level], 1e-6);
    near(f[t + N.area], 0.7, 1e-6);
    near(f[t + N.height], 1.2, 1e-6);
    // Junction: static pressure of the pipe ends that meet there.
    const st = stationOff(3, 2, 0) + (STATIONS - 1) * CH;
    near(f[nodeOff(1) + N.p], f[st + C.P], 1e-4);
    expect(Math.abs(f[nodeOff(1) + N.qIn])).toBeLessThan(1e-9);
  });
});

describe('engine', () => {
  const spec = () => net([node('t', 'tank', 1, { level: 1, area: 1, height: 2 }), node('o', 'outlet', 0)], [edge('p', 't', 'o')]);
  const make = () => {
    const frames: Float32Array[] = [];
    const en = new Engine((cb, buf) => cb(buf));
    en.load(spec(), (b) => frames.push(new Float32Array(b)));
    let now = 0;
    const run = (sec: number, dt = 0.008) => { for (let i = 0; i < Math.round(sec / dt); i++) en.tick((now += dt)); };
    en.tick(0);
    return { en, frames, run };
  };

  it('runs at wall time x timeScale and posts near 60 Hz', () => {
    const { en, frames, run } = make();
    run(1);
    near(en.sim!.time, 1, 0.02);
    expect(frames.length).toBeGreaterThan(50);
    expect(frames.length).toBeLessThan(70);
    en.control({ timeScale: 10 });
    run(1);
    near(en.sim!.time, 11, 0.02);
  });

  it('paused: time stands still, ~4 Hz idle, 60 Hz while easing', () => {
    const { en, frames, run } = make();
    en.control({ playing: false });
    run(0.1);
    const t = en.sim!.time;
    frames.length = 0;
    run(2);
    expect(en.sim!.time).toBe(t);
    expect(frames.length).toBeGreaterThan(5);
    expect(frames.length).toBeLessThan(11);
    frames.length = 0;
    const s = spec();
    s.edges[0].K = 5;
    en.update(s);
    run(0.4);
    expect(frames.length).toBeGreaterThan(18);
    expect(frames[frames.length - 1][edgeOff(2, 0) + E.Q]).toBeLessThan(frames[0][edgeOff(2, 0) + E.Q]);
  });

  it('caps catch-up after a stall at 0.1 s of wall time', () => {
    const { en, run } = make();
    run(0.08);
    const t = en.sim!.time;
    run(5, 5);
    expect(en.sim!.time - t).toBeLessThan(0.11);
  });
});
