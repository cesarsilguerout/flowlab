import type { EdgeKind, EdgeSpec, FluidId, NetSpec, NodeSpec, Vec3 } from '@/solver/types';
import type { Ranges } from './edit';
import { elbowStations, withLayout } from '@/scene/layout';

export type LayerId = 'pressure' | 'velocity' | 'vectors' | 'density' | 'gradients' | 'heads' | 'streamlines';
export type PresetId = 'drain' | 'venturi' | 'twotanks' | 'pump' | 'siphon' | 'battery' | 'nozzle' | 'build';

export interface View {
  /** Scene units per metre. */
  S: number;
  /** Drawn diameter exaggeration. Diameter ratios stay true. */
  dEx: number;
  /** Vertical scale of the head ribbons relative to elevation. */
  headScale: number;
  /** Point in metres placed at the stage origin. */
  origin: Vec3;
  /** Direction from target to camera. */
  dir: Vec3;
}
export interface Preset {
  id: PresetId;
  name: string;
  hint: string;
  spec: NetSpec;
  view: View;
  flowPath: string[];
  probes: { edge: string; s: number }[];
  fluids: FluidId[];
  layers: LayerId[];
  ranges: Ranges;
}

const STEEL = 0.000045, SMOOTH = 0.0000015;
const ELBOW_K = 0.3;
const n = (id: string, kind: NodeSpec['kind'], label: string, p: Vec3, o: Partial<NodeSpec> = {}): NodeSpec => ({ id, kind, label, p, ...o });
const e = (id: string, kind: EdgeKind, label: string, from: string, to: string, D: number, o: Partial<EdgeSpec> = {}): EdgeSpec => ({
  id, kind, label, from, to, L: 0, D1: D, D2: D, eps: STEEL, K: 0, ...o,
});
const LIQUIDS: FluidId[] = ['water', 'seawater', 'glycol', 'oil', 'glycerin', 'mercury'];

function finish(spec: NetSpec): NetSpec {
  const s = withLayout(spec, true);
  return { ...s, edges: s.edges.map((x) => (x.via?.length && !x.kAt ? { ...x, kAt: elbowStations(s, x).map((k) => ({ s: k, K: ELBOW_K })) } : x)) };
}

const drain: Preset = {
  id: 'drain', name: 'Draining tank', hint: 'Turn the handwheel and watch the jet follow the water level.',
  spec: finish({
    fluid: 'water', tempC: 20,
    nodes: [
      n('tank', 'tank', 'Tank', [0, 0.72, 0], { area: 0.36, height: 1.1, level: 0.95 }),
      n('a', 'junction', 'Valve inlet', [0.86, 0.34, 0]),
      n('b', 'junction', 'Valve outlet', [1.1, 0.34, 0]),
      n('out', 'outlet', 'Outlet', [1.72, 0.34, 0]),
    ],
    edges: [
      e('drop', 'pipe', 'Drain pipe', 'tank', 'a', 0.06, { via: [[0, 0.34, 0]], bendR: 0.15, K: 0.04 }),
      e('valve', 'valve', 'Valve', 'a', 'b', 0.06, { opening: 0.6, Kopen: 0.2 }),
      e('tail', 'pipe', 'Outlet pipe', 'b', 'out', 0.06),
    ],
  }),
  view: { S: 3, dEx: 1.25, headScale: 1, origin: [0.75, 0, 0], dir: [0.34, 0.2, 1] },
  flowPath: ['drop', 'valve', 'tail'], probes: [{ edge: 'tail', s: 0.45 }], fluids: LIQUIDS,
  layers: ['pressure', 'velocity'],
  ranges: { D: [0.02, 0.1], 'tail.L': [0.3, 2.5], 'drop.L': [0.9, 2.5], 'tank.elev': [0.6, 1.6], 'out.elev': [0.1, 0.34] },
};

const venturi: Preset = {
  id: 'venturi', name: 'Venturi meter', hint: 'Squeeze the throat. The fluid speeds up and its pressure drops.',
  spec: finish({
    fluid: 'water', tempC: 20,
    nodes: [
      n('head', 'reservoir', 'Supply reservoir', [-1.5, 0.3, 0], { area: 0.42, height: 1.5, level: 1.25 }),
      n('a', 'junction', 'Contraction inlet', [-0.1, 0.5, 0]),
      n('b', 'junction', 'Throat inlet', [0.25, 0.5, 0]),
      n('c', 'junction', 'Throat outlet', [0.6, 0.5, 0]),
      n('d', 'junction', 'Diffuser outlet', [1.2, 0.5, 0]),
      n('v1', 'junction', 'Valve inlet', [1.75, 0.5, 0]),
      n('v2', 'junction', 'Valve outlet', [2.03, 0.5, 0]),
      n('out', 'outlet', 'Outlet', [2.5, 0.5, 0]),
    ],
    edges: [
      e('inlet', 'pipe', 'Inlet pipe', 'head', 'a', 0.1, { portFrom: [0.325, 0.2, 0], K: 0.05 }),
      e('contract', 'reducer', 'Contraction', 'a', 'b', 0.1, { D2: 0.055, K: 0.04 }),
      e('throat', 'pipe', 'Throat', 'b', 'c', 0.055, { eps: SMOOTH }),
      e('diffuse', 'reducer', 'Diffuser', 'c', 'd', 0.055, { D2: 0.1, K: 0.1 }),
      e('recover', 'pipe', 'Recovery pipe', 'd', 'v1', 0.1),
      e('valve', 'valve', 'Valve', 'v1', 'v2', 0.1, { opening: 0.3, Kopen: 0.2 }),
      e('tail', 'pipe', 'Outlet pipe', 'v2', 'out', 0.1),
    ],
  }),
  view: { S: 2.6, dEx: 1.5, headScale: 1, origin: [0.5, 0, 0], dir: [0.16, 0.2, 1] },
  flowPath: ['inlet', 'contract', 'throat', 'diffuse', 'recover', 'valve', 'tail'],
  probes: [{ edge: 'inlet', s: 0.6 }, { edge: 'throat', s: 0.5 }], fluids: [...LIQUIDS, 'air'],
  layers: ['pressure', 'velocity', 'streamlines'],
  ranges: { D: [0.06, 0.13], 'throat.D': [0.03, 0.1], 'throat.L': [0.1, 1], 'inlet.L': [0.5, 2.5], 'recover.L': [0.2, 2], 'tail.L': [0.2, 1.5], 'head.elev': [0.05, 0.3], 'out.elev': [0.1, 0.5] },
};

const twotanks: Preset = {
  id: 'twotanks', name: 'Two tanks, one valve', hint: 'Open the valve. The levels meet, and the flow dies out with the difference.',
  spec: finish({
    fluid: 'water', tempC: 20,
    nodes: [
      n('A', 'tank', 'Tank A', [-1.15, 0.25, 0], { area: 0.4, height: 1.5, level: 1.3 }),
      n('B', 'tank', 'Tank B', [1.25, 0.25, 0], { area: 0.62, height: 1.5, level: 0.3 }),
      n('v1', 'junction', 'Valve inlet', [-0.12, 0.36, 0]),
      n('v2', 'junction', 'Valve outlet', [0.14, 0.36, 0]),
    ],
    edges: [
      e('left', 'pipe', 'Pipe A', 'A', 'v1', 0.055, { portFrom: [0.34, 0.11, 0], K: 0.5 }),
      e('valve', 'valve', 'Valve', 'v1', 'v2', 0.055, { opening: 0.45, Kopen: 0.2 }),
      e('right', 'pipe', 'Pipe B', 'v2', 'B', 0.055, { portTo: [-0.43, 0.11, 0] }),
    ],
  }),
  view: { S: 2.9, dEx: 1.5, headScale: 1, origin: [0.05, 0, 0], dir: [0.2, 0.2, 1] },
  flowPath: ['left', 'valve', 'right'], probes: [{ edge: 'left', s: 0.5 }, { edge: 'right', s: 0.5 }], fluids: LIQUIDS,
  layers: ['pressure', 'velocity', 'heads'],
  ranges: { D: [0.02, 0.1], L: [0.3, 2], 'A.elev': [0.1, 0.9], 'B.elev': [0.1, 0.9], area: [0.2, 0.9] },
};

const pump: Preset = {
  id: 'pump', name: 'Pump and branches', hint: 'Turn the pump knob. The branches share the flow, the pump finds its balance.',
  spec: finish({
    fluid: 'water', tempC: 20,
    nodes: [
      n('sump', 'reservoir', 'Sump', [-2.25, 0.12, 0], { area: 0.55, height: 0.9, level: 0.7 }),
      n('p1', 'junction', 'Pump inlet', [-1.2, 0.34, 0]),
      n('p2', 'junction', 'Pump outlet', [-0.78, 0.34, 0]),
      n('s', 'junction', 'Split', [-0.3, 0.34, 0]),
      n('a1', 'junction', 'Valve A inlet', [0.35, 0.34, 0.55]),
      n('a2', 'junction', 'Valve A outlet', [0.6, 0.34, 0.55]),
      n('b1', 'junction', 'Valve B inlet', [0.35, 0.34, -0.55]),
      n('b2', 'junction', 'Valve B outlet', [0.6, 0.34, -0.55]),
      n('m', 'junction', 'Merge', [1.25, 0.34, 0]),
      n('top', 'reservoir', 'Header tank', [2.45, 1.0, 0], { area: 0.5, height: 0.8, level: 0.5 }),
    ],
    edges: [
      e('suction', 'pipe', 'Suction pipe', 'sump', 'p1', 0.045, { portFrom: [0.37, 0.22, 0], K: 0.5 }),
      e('pump', 'pump', 'Pump', 'p1', 'p2', 0.045, { speed: 1, H0: 4.5, a: 160000, rpm: 1750 }),
      e('riser', 'pipe', 'Discharge pipe', 'p2', 's', 0.045),
      e('branchA', 'pipe', 'Branch A', 's', 'a1', 0.035, { via: [[-0.3, 0.34, 0.55]], bendR: 0.16 }),
      e('valveA', 'valve', 'Valve A', 'a1', 'a2', 0.035, { opening: 0.8, Kopen: 0.2 }),
      e('joinA', 'pipe', 'Branch A return', 'a2', 'm', 0.035, { via: [[1.25, 0.34, 0.55]], bendR: 0.16 }),
      e('branchB', 'pipe', 'Branch B', 's', 'b1', 0.026, { via: [[-0.3, 0.34, -0.55]], bendR: 0.16 }),
      e('valveB', 'valve', 'Valve B', 'b1', 'b2', 0.026, { opening: 0.8, Kopen: 0.2 }),
      e('joinB', 'pipe', 'Branch B return', 'b2', 'm', 0.026, { via: [[1.25, 0.34, -0.55]], bendR: 0.16 }),
      e('lift', 'pipe', 'Lift pipe', 'm', 'top', 0.045, { via: [[1.75, 0.34, 0], [1.75, 1.14, 0]], bendR: 0.14, portTo: [-0.355, 0.14, 0] }),
    ],
  }),
  view: { S: 2.1, dEx: 2, headScale: 0.6, origin: [0.1, 0, 0], dir: [0.14, 0.42, 1] },
  flowPath: ['suction', 'pump', 'riser', 'branchA', 'valveA', 'joinA', 'lift'],
  probes: [{ edge: 'suction', s: 0.6 }, { edge: 'riser', s: 0.5 }], fluids: LIQUIDS,
  layers: ['pressure', 'velocity'],
  ranges: { D: [0.015, 0.07], L: [0.2, 12], H0: [2, 12], 'sump.elev': [0.02, 0.12], 'top.elev': [0.8, 2.2] },
};

const siphon: Preset = {
  id: 'siphon', name: 'Siphon over a ridge', hint: 'Raise the ridge. The crest pressure falls toward the boiling limit.',
  spec: finish({
    fluid: 'water', tempC: 20,
    nodes: [
      n('lake', 'reservoir', 'Upper reservoir', [-6.2, 2.2, 0], { area: 16, height: 4, level: 3.2 }),
      n('out', 'outlet', 'Outlet', [9.2, 1.2, 0]),
    ],
    edges: [
      e('siphon', 'pipe', 'Siphon pipe', 'lake', 'out', 0.1, {
        portFrom: [0.6, 1.2, 0], via: [[-5.6, 9, 0], [4.4, 9, 0], [4.4, 1.2, 0]], bendR: 1.5, K: 0.5,
      }),
    ],
  }),
  view: { S: 0.52, dEx: 4.5, headScale: 1, origin: [1, 0, 0], dir: [0.2, 0.14, 1] },
  flowPath: ['siphon'], probes: [{ edge: 'siphon', s: 0.42 }, { edge: 'siphon', s: 0.93 }], fluids: LIQUIDS,
  layers: ['pressure', 'velocity', 'heads'],
  ranges: { 'siphon.ridge': [6.4, 14], 'siphon.D': [0.05, 0.16], 'siphon.L': [20, 60], 'lake.elev': [1, 4], 'out.elev': [0.3, 1.2] },
};

const coldVia = (): Vec3[] => {
  const out: Vec3[] = [];
  for (let i = 0; i < 8; i++) {
    const x = -0.19 + i * 0.054;
    const near = i % 2 === 0;
    out.push([x, 0.2, near ? 0.15 : -0.15], [x, 0.2, near ? -0.15 : 0.15]);
  }
  return out.slice(1);
};
const radVia = (): Vec3[] => {
  const out: Vec3[] = [];
  for (let i = 0; i < 6; i++) {
    const y = 0.2 + i * 0.062;
    const near = i % 2 === 0;
    if (i) out.push([0.56, y, near ? 0.15 : -0.15]);
    out.push([0.56, y, near ? -0.15 : 0.15]);
  }
  return out;
};
const battery: Preset = {
  id: 'battery', name: 'Battery cooling loop', hint: 'Small bends add up. See which part eats the pump head.',
  spec: finish({
    fluid: 'glycol', tempC: 30,
    nodes: [
      n('res', 'reservoir', 'Reservoir', [-0.72, 0.1, 0.15], { area: 0.02, height: 0.36, level: 0.26 }),
      n('p1', 'junction', 'Pump inlet', [-0.47, 0.2, 0.15]),
      n('p2', 'junction', 'Pump outlet', [-0.34, 0.2, 0.15]),
      n('c1', 'junction', 'Cold plate inlet', [-0.19, 0.2, 0.15]),
      n('c2', 'junction', 'Cold plate outlet', [0.31, 0.2, 0.15]),
      n('r1', 'junction', 'Radiator inlet', [0.56, 0.2, 0.15]),
      n('r2', 'junction', 'Radiator outlet', [0.56, 0.51, 0.15]),
    ],
    edges: [
      e('suction', 'pipe', 'Suction line', 'res', 'p1', 0.014, { portFrom: [0.07, 0.1, 0], K: 0.5, eps: SMOOTH }),
      e('pump', 'pump', 'Pump', 'p1', 'p2', 0.014, { speed: 1, H0: 11, a: 2.2e8, rpm: 4200 }),
      e('feed', 'pipe', 'Feed line', 'p2', 'c1', 0.012, { eps: SMOOTH }),
      e('plate', 'pipe', 'Cold plate', 'c1', 'c2', 0.008, { via: coldVia(), bendR: 0.026, eps: SMOOTH }),
      e('hot', 'pipe', 'Hot line', 'c2', 'r1', 0.012, { eps: SMOOTH }),
      e('radiator', 'pipe', 'Radiator', 'r1', 'r2', 0.01, { via: radVia().slice(0, -1), bendR: 0.03, eps: SMOOTH }),
      e('back', 'pipe', 'Return line', 'r2', 'res', 0.012, { via: [[0.56, 0.62, 0.15], [0.56, 0.62, -0.28], [-0.72, 0.62, -0.28], [-0.72, 0.62, 0.15]], portTo: [0, 0.4, 0], bendR: 0.05, eps: SMOOTH }),
    ],
  }),
  view: { S: 6.2, dEx: 1.7, headScale: 0.055, origin: [-0.06, 0, 0], dir: [0.22, 0.62, 1] },
  flowPath: ['suction', 'pump', 'feed', 'plate', 'hot', 'radiator', 'back'],
  probes: [{ edge: 'feed', s: 0.5 }, { edge: 'hot', s: 0.5 }], fluids: ['glycol', 'water'],
  layers: ['pressure', 'velocity'],
  ranges: { D: [0.005, 0.02], L: [0.1, 8], H0: [3, 25], 'res.elev': [0.02, 0.1] },
};

const nozzle: Preset = {
  id: 'nozzle', name: 'Supersonic nozzle', hint: 'Raise plenum pressure until the throat chokes at Mach 1.',
  spec: finish({
    fluid: 'air', tempC: 20, gas: { P0: 500000, T0: 300, Pb: 101325 },
    nodes: [
      n('plenum', 'plenum', 'Plenum', [-0.17, 0.14, 0], { area: 0.02, height: 0.16 }),
      n('exit', 'outlet', 'Exit', [0.2, 0.14, 0]),
    ],
    edges: [e('nozzle', 'cdnozzle', 'Nozzle', 'plenum', 'exit', 0.08, { Dt: 0.03, D2: 0.045, eps: SMOOTH })],
  }),
  view: { S: 15, dEx: 1.15, headScale: 1, origin: [0.03, 0, 0], dir: [0.3, 0.2, 1] },
  flowPath: ['nozzle'], probes: [{ edge: 'nozzle', s: 0.4 }, { edge: 'nozzle', s: 0.96 }], fluids: ['air'],
  layers: ['velocity', 'pressure', 'density'],
  ranges: {},
};

export const PRESETS: Preset[] = [drain, venturi, twotanks, pump, siphon, battery, nozzle];
export const presetById = (id: PresetId) => PRESETS.find((p) => p.id === id) ?? drain;
