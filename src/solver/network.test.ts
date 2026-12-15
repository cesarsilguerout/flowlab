import { describe, expect, it } from 'vitest';
import { areaOf, diameterAt, PipeNet, solveSteady } from './network';
import { fluidProps } from './fluids';
import { swameeJain } from './friction';
import { edge, net, node, rng } from './testkit';
import { G, type EdgeSpec, type FluidId, type NetSpec, type NodeSpec } from './types';

const near = (v: number, ref: number, rel: number) => expect(Math.abs(v / ref - 1), `${v} vs ${ref}`).toBeLessThan(rel);
const water = fluidProps('water', 20);
const run = (s: NetSpec, guess?: { Q: ArrayLike<number> }) => {
  const r = solveSteady(s, null, fluidProps(s.fluid, s.tempC), guess);
  expect(r.converged).toBe(true);
  expect(r.residual).toBeLessThan(1e-6);
  return r;
};
/** Two reservoirs with surfaces at h1 and h2 above z = 0. */
const twoRes = (h1: number, h2: number, ...edges: EdgeSpec[]) =>
  net([node('a', 'reservoir', 0, { level: h1 }), node('b', 'reservoir', 0, { level: h2 })], edges);

describe('single pipes between fixed heads', () => {
  it('Hagen-Poiseuille: laminar oil, dP = 128 mu L Q / (pi D^4)', () => {
    const s = twoRes(3, 1, edge('p', 'a', 'b', { L: 12, D1: 0.02 }));
    s.fluid = 'oil';
    const p = fluidProps('oil', 20);
    const r = run(s);
    const V = r.Q[0] / areaOf(0.02);
    expect((p.rho * V * 0.02) / p.mu).toBeLessThan(2300);
    // The receiving tank also takes the velocity head.
    const dP = p.rho * G * 2 - 0.5 * p.rho * V * V;
    near((128 * p.mu * 12 * r.Q[0]) / (Math.PI * 0.02 ** 4), dP, 1e-5);
  });

  it('turbulent flow satisfies a hand Darcy-Weisbach balance with K and exit loss', () => {
    const r = run(twoRes(8, 2, edge('p', 'a', 'b', { L: 30, D1: 0.08, eps: 4.5e-5, K: 0.5, kAt: [{ s: 0.3, K: 0.9 }] })));
    let V = 1;
    for (let i = 0; i < 100; i++) {
      const f = swameeJain((water.rho * V * 0.08) / water.mu, 4.5e-5 / 0.08);
      V = Math.sqrt((2 * G * 6) / ((f * 30) / 0.08 + 0.5 + 0.9 + 1));
    }
    near(r.Q[0], V * areaOf(0.08), 1e-6);
  });

  it('reverses exactly when the levels swap', () => {
    const o = { L: 5, D1: 0.05, eps: 1e-5, K: 1 };
    const a = run(twoRes(4, 1, edge('p', 'a', 'b', o)));
    const b = run(twoRes(1, 4, edge('p', 'a', 'b', o)));
    expect(a.Q[0]).toBeGreaterThan(0);
    near(-b.Q[0], a.Q[0], 1e-12);
    const red: Partial<EdgeSpec> = { kind: 'reducer', L: 2, D1: 0.1, D2: 0.05 };
    const c = run(twoRes(4, 1, edge('p', 'a', 'b', red)));
    const d = run(twoRes(1, 4, edge('p', 'b', 'a', { ...red })));
    near(d.Q[0], c.Q[0], 1e-12);
  });

  it('gives zero flow for equal heads and for no head at all', () => {
    expect(run(twoRes(2, 2, edge('p', 'a', 'b'))).Q[0]).toBe(0);
    const e = run(twoRes(0, 0, edge('p', 'a', 'b')));
    expect(e.Q[0]).toBe(0);
    expect(e.dry[0]).toBe(1);
  });

  it('near-zero flow stays laminar and linear', () => {
    const q = (d: number) => run(twoRes(2 + d, 2, edge('p', 'a', 'b', { L: 10, D1: 0.05 }))).Q[0];
    near(q(2e-7) / q(1e-7), 2, 1e-3);
    near(q(1e-7), (Math.PI * water.rho * G * 1e-7 * 0.05 ** 4) / (128 * water.mu * 10), 1e-3);
  });

  it('integrates friction along a reducer', () => {
    // Laminar loss ~ integral of D^-4 ds: compare with a fine midpoint sum.
    const e = edge('p', 'a', 'b', { kind: 'reducer', L: 4, D1: 0.04, D2: 0.015 });
    const s = twoRes(2, 1, e);
    s.fluid = 'glycerin';
    const p = fluidProps('glycerin', 20);
    const Q = run(s).Q[0];
    let I = 0;
    for (let i = 0; i < 20000; i++) I += diameterAt(e, (i + 0.5) / 20000) ** -4 / 20000;
    const h = (128 * p.mu * 4 * Q * I) / (Math.PI * p.rho * G) + Q ** 2 / (2 * G * areaOf(0.015) ** 2);
    near(h, 1, 1e-3);
  });
});

describe('equivalent networks', () => {
  const D = 0.05;
  it('series: two halves equal one pipe', () => {
    const one = run(twoRes(5, 1, edge('p', 'a', 'b', { L: 20, eps: 2e-5 })));
    const s = twoRes(5, 1, edge('p', 'a', 'j', { L: 8, eps: 2e-5 }), edge('q', 'j', 'b', { L: 12, eps: 2e-5 }));
    s.nodes.push(node('j', 'junction', 0));
    const two = run(s);
    near(two.Q[0], one.Q[0], 1e-8);
    near(two.Q[1], one.Q[0], 1e-8);
    const hf = 4 - (one.Q[0] / areaOf(D)) ** 2 / (2 * G);
    near(5 - two.H[2], hf * 0.4, 1e-6);
  });

  it('parallel: two identical branches carry twice the flow, unequal ones share the head', () => {
    const one = run(twoRes(5, 1, edge('p', 'a', 'b', { L: 20 })));
    const two = run(twoRes(5, 1, edge('p', 'a', 'b', { L: 20 }), edge('q', 'b', 'a', { L: 20 })));
    near(two.Q[0], one.Q[0], 1e-9);
    near(-two.Q[1], one.Q[0], 1e-9);

    const s = twoRes(5, 1, edge('in', 'a', 'j', { L: 3 }), edge('p', 'j', 'k', { L: 20 }), edge('q', 'j', 'k', { L: 5, D1: 0.03 }), edge('out', 'k', 'b', { L: 3 }));
    s.nodes.push(node('j', 'junction', 0), node('k', 'junction', 0));
    const r = run(s);
    const loss = (Q: number, L: number, d: number) => {
      const V = Q / areaOf(d);
      return (swameeJain((water.rho * V * d) / water.mu, 0) * L * V * V) / (2 * G * d);
    };
    near(r.Q[0], r.Q[1] + r.Q[2], 1e-9);
    near(loss(r.Q[1], 20, 0.05), loss(r.Q[2], 5, 0.03), 1e-6);
    near(loss(r.Q[1], 20, 0.05), r.H[2] - r.H[3], 1e-6);
  });
});

describe('pumps', () => {
  const H0 = 20;
  const a = 4e4;
  const K = 30;
  const D = 0.05;
  const lift = (speed: number, dz: number) => {
    const s = twoRes(1, 1 + dz, edge('pu', 'a', 'j', { kind: 'pump', L: 0, D1: D, H0, a, speed }), edge('p', 'j', 'b', { L: 0, D1: D, K }));
    s.nodes.push(node('j', 'junction', 0));
    return run(s);
  };
  const k = (K + 1) / (2 * G * areaOf(D) ** 2);

  it('operating point solves n²H0 - aQ² = dz + kQ²', () => {
    for (const n of [1, 0.8, 1.3]) near(lift(n, 5).Q[0], Math.sqrt((n * n * H0 - 5) / (a + k)), 1e-5);
  });

  it('affinity: without lift Q ~ n and H ~ n²', () => {
    const full = lift(1, 0);
    const half = lift(0.5, 0);
    near(half.Q[0] / full.Q[0], 0.5, 1e-4);
    near((half.H[2] - 1) / (full.H[2] - 1), 0.25, 1e-4);
  });

  it('check valve holds when the pump cannot reach the lift', () => {
    expect(lift(0.4, 5).Q[0]).toBe(0);
    expect(lift(0, 5).Q[0]).toBe(0);
  });

  it('a stopped pump lets gravity flow through with loss aQ²', () => {
    near(lift(0, -0.9).Q[0], Math.sqrt(0.9 / (a + k)), 1e-4);
  });

  it('closed loop circulates and takes its reference from the tank', () => {
    const s = net(
      [node('t', 'reservoir', 2, { level: 1 }), node('j', 'junction', 0), node('k', 'junction', 0)],
      [edge('tie', 't', 'j', { L: 2 }), edge('pu', 'j', 'k', { kind: 'pump', L: 0, H0, a }), edge('p', 'k', 'j', { L: 0, K })]);
    const r = run(s);
    const k1 = K / (2 * G * areaOf(D) ** 2);
    expect(r.Q[0]).toBe(0);
    near(r.H[1], 3, 1e-9);
    near(r.Q[1], Math.sqrt(H0 / (a + k1)), 1e-5);
    near(r.H[2] - r.H[1], k1 * r.Q[1] ** 2, 1e-5);
  });
});

describe('valves and isolated parts', () => {
  const valve = (opening: number, guess?: { Q: ArrayLike<number> }) => {
    const s = twoRes(6, 1, edge('p', 'a', 'j', { L: 4 }), edge('v', 'j', 'k', { kind: 'valve', L: 0.2, opening, Kopen: 0.2 }), edge('q', 'k', 'b', { L: 4 }));
    s.nodes.push(node('j', 'junction', 0.2), node('k', 'junction', 0.2));
    return run(s, guess);
  };

  it('closed: no flow, each side at its own static head', () => {
    const r = valve(0);
    expect(Array.from(r.Q)).toEqual([0, 0, 0]);
    near(r.H[2], 6, 1e-9);
    near(r.H[3], 1, 1e-9);
    expect(Array.from(r.dry)).toEqual([0, 0, 0]);
  });

  it('throttles monotonically and continuously to zero, from warm or cold starts', () => {
    let last = valve(1);
    for (const o of [0.5, 0.2, 0.05, 0.01, 1e-3, 1.1e-4, 0]) {
      const r = valve(o, last);
      expect(r.Q[0]).toBeLessThan(last.Q[0]);
      expect(Math.abs(r.Q[0] - valve(o).Q[0])).toBeLessThan(1e-10);
      last = r;
    }
    // Nearly shut: the valve takes all the head, V = sqrt(2 g dh / K).
    near(valve(0.005).Q[0], areaOf(0.05) * Math.sqrt((2 * G * 5) / (0.2 / 0.005 ** 2)), 1e-2);
  });

  it('a junction group with no fixed head does not crash', () => {
    const s = twoRes(3, 1, edge('p', 'a', 'b'), edge('x', 'i', 'k'), edge('y', 'k', 'i', { kind: 'pump', H0: 5, a: 1e4 }));
    s.nodes.push(node('i', 'junction', 1), node('k', 'junction', 1), node('lone', 'junction', 2));
    const r = run(s);
    expect(r.Q[0]).toBeGreaterThan(0);
    expect(r.Q[1]).toBeGreaterThan(0);
    expect(r.H.every(Number.isFinite)).toBe(true);
  });

  it('rejects an edge to a missing node', () => {
    expect(() => new PipeNet(twoRes(1, 1, edge('p', 'a', 'nope')))).toThrow(/nope/);
  });
});

describe('tank ports and outlets', () => {
  it('discharge into a raised port acts against the port, not the surface', () => {
    const mk = (zPort: number) => net(
      [node('a', 'reservoir', 5, { level: 1 }), node('b', 'tank', 0, { level: 0.5, area: 1, height: 4 })],
      [edge('p', 'a', 'b', { L: 10, z: Array.from({ length: 64 }, (_, i) => 5 + ((zPort - 5) * i) / 63) })]);
    const V = (dh: number) => {
      let v = 1;
      for (let i = 0; i < 100; i++) v = Math.sqrt((2 * G * dh) / ((swameeJain((water.rho * v * 0.05) / water.mu, 0) * 10) / 0.05 + 1));
      return v * areaOf(0.05);
    };
    near(run(mk(3)).Q[0], V(3), 1e-6);
    near(run(mk(0.1)).Q[0], V(5.5), 1e-6);
  });

  it('an outlet never sucks liquid in', () => {
    const r = run(net([node('a', 'reservoir', 0, { level: 1 }), node('o', 'outlet', 2)], [edge('p', 'a', 'o')]));
    expect(r.Q[0]).toBe(0);
  });

  it('a starved tank dries its branch; a second supply keeps the rest wet', () => {
    const r = run(net(
      [node('a', 'tank', 5, { level: 0 }), node('c', 'tank', 4, { level: 2 }), node('j', 'junction', 1), node('o', 'outlet', 0)],
      [edge('p', 'a', 'j', { L: 4 }), edge('q', 'c', 'j', { L: 3 }), edge('r', 'j', 'o')]));
    expect(r.Q[0]).toBe(0);
    expect(r.Q[1]).toBeGreaterThan(0);
    expect(Array.from(r.dry)).toEqual([1, 0, 0]);
    const alone = run(net(
      [node('a', 'tank', 5, { level: 0 }), node('j', 'junction', 1), node('o', 'outlet', 0)],
      [edge('p', 'a', 'j', { L: 4 }), edge('r', 'j', 'o')]));
    expect(Array.from(alone.Q)).toEqual([0, 0]);
    expect(Array.from(alone.dry)).toEqual([1, 1]);
  });
});

/** Random connected networks with loops, pumps, valves, empty tanks and outlets. */
function randomNet(R: () => number): NetSpec {
  const nodes: NodeSpec[] = [];
  const nj = 1 + Math.floor(R() * 14);
  const nf = 1 + Math.floor(R() * 4);
  for (let i = 0; i < nj; i++) nodes.push(node('j' + i, 'junction', R() * 5));
  for (let i = 0; i < nf; i++) {
    const u = R();
    nodes.push(u < 0.35 ? node('f' + i, 'outlet', R() * 5)
      : node('f' + i, u < 0.7 ? 'tank' : 'reservoir', R() * 6, { level: R() < 0.3 ? 0 : R() * 3, height: 4 }));
  }
  const edges: EdgeSpec[] = [];
  const ne = Math.min(30, nodes.length + Math.floor(R() * 14));
  for (let e = 0; e < ne; e++) {
    const tree = e < nodes.length - 1;
    const a = tree ? e + 1 : Math.floor(R() * nodes.length);
    const b = Math.floor(R() * (tree ? e + 1 : nodes.length));
    if (a === b) continue;
    const D = 0.01 * 20 ** R();
    const u = R();
    const o: Partial<EdgeSpec> = { L: 0.05 + R() * 20, D1: D, eps: R() * 1e-4, K: R() < 0.5 ? 0 : R() * 3 };
    if (u < 0.15) Object.assign(o, { kind: 'valve', opening: R() < 0.4 ? 0 : R(), Kopen: 0.2 });
    else if (u < 0.3) Object.assign(o, { kind: 'pump', speed: R() < 0.2 ? 0 : R() * 1.5, H0: 5 + R() * 30, a: 10 ** (2 + 3 * R()) });
    else if (u < 0.4) Object.assign(o, { kind: 'reducer', D2: D * (0.4 + R()) });
    edges.push(edge('e' + e, nodes[a].id, nodes[b].id, o));
  }
  return net(nodes, edges, { fluid: (['water', 'oil', 'glycerin', 'air', 'mercury'] as FluidId[])[Math.floor(R() * 5)] });
}

describe('robustness', () => {
  it('5000 random networks converge with energy and continuity satisfied', () => {
    const R = rng(1);
    let its = 0;
    for (let c = 0; c < 5000; c++) {
      const s = randomNet(R);
      const r = solveSteady(s, null, fluidProps(s.fluid, 20));
      its += r.iterations;
      if (!r.converged || r.residual > 1e-5) throw new Error(`case ${c}: ${r.converged} ${r.residual}`);
      s.nodes.forEach((n) => {
        if (n.kind !== 'junction') return;
        let q = 0;
        s.edges.forEach((e, k) => { if (e.to === n.id) q += r.Q[k]; if (e.from === n.id) q -= r.Q[k]; });
        if (Math.abs(q) > 1e-8) throw new Error(`case ${c}: continuity ${q} at ${n.id}`);
      });
    }
    expect(its / 5000).toBeLessThan(10);
  }, 30000);

  it('warm starts reach the cold solution after a large parameter change', () => {
    const R = rng(7);
    for (let c = 0; c < 500; c++) {
      const s = randomNet(R);
      const p = fluidProps(s.fluid, 20);
      const before = solveSteady(s, null, p);
      s.edges.forEach((e) => { if (e.kind === 'valve') e.opening = R() < 0.5 ? 0 : 1; if (e.kind === 'pump') e.speed = R() < 0.5 ? 0 : 1.2; });
      const warm = solveSteady(s, null, p, before);
      const cold = solveSteady(s, null, p);
      expect(warm.converged && cold.converged).toBe(true);
      const scale = Math.max(1e-6, ...Array.from(cold.Q, Math.abs));
      warm.Q.forEach((q, i) => {
        if (Math.abs(q - cold.Q[i]) > 1e-4 * scale) throw new Error(`case ${c} edge ${i}: ${q} vs ${cold.Q[i]} (${s.fluid})`);
      });
    }
  }, 30000);
});
