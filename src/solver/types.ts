/**
 * Contract between the solver worker and everything that draws.
 * SI units throughout. World positions are metres: [x, elevation, depth].
 * H always means TOTAL head in metres (z + p/ρg + V²/2g), gauge.
 */
export type Vec3 = [number, number, number];

export type FluidId = 'water' | 'seawater' | 'glycol' | 'oil' | 'glycerin' | 'mercury' | 'air';

export type NodeKind = 'reservoir' | 'tank' | 'junction' | 'outlet' | 'plenum';

export interface NodeSpec {
  id: string;
  kind: NodeKind;
  label: string;
  /** For tanks and reservoirs, elevation is the BASE of the vessel. */
  p: Vec3;
  /** tank: free-surface area m², reservoir: drawn area only. */
  area?: number;
  /** tank/reservoir: vessel height m. */
  height?: number;
  /** tank: initial level; reservoir: fixed level. Metres above base. */
  level?: number;
}

export type EdgeKind = 'pipe' | 'reducer' | 'bend' | 'valve' | 'pump' | 'cdnozzle';

export interface EdgeSpec {
  id: string;
  kind: EdgeKind;
  label: string;
  from: string;
  to: string;
  /** Physical length, m. */
  L: number;
  /** Inner diameter at from-end and to-end, m. Equal except for reducer/cdnozzle. */
  D1: number;
  D2: number;
  /** cdnozzle only: throat diameter. */
  Dt?: number;
  /** Absolute roughness, m. */
  eps: number;
  /** Lumped minor-loss coefficient on the smaller-diameter velocity head, spread over the edge. */
  K: number;
  /** Localised losses (elbows), s in 0..1 along the edge. */
  kAt?: { s: number; K: number }[];
  /** valve: 0..1. */
  opening?: number;
  /** valve: loss coefficient when fully open. */
  Kopen?: number;
  /** pump: relative speed, 1 = rated. */
  speed?: number;
  /** pump: shutoff head at rated speed, m. */
  H0?: number;
  /** pump: H = H0·n² − a·Q² (Q in m³/s). */
  a?: number;
  /** pump: rated RPM, display and impeller animation. */
  rpm?: number;
  /** Elevation at STATIONS equally spaced stations. Filled by the layout code. */
  z?: number[];
  /* ---- drawing only, ignored by the solver ---- */
  via?: Vec3[];
  /** Endpoint offsets from the node position, m (tank ports). */
  portFrom?: Vec3;
  portTo?: Vec3;
  bendR?: number;
}

export interface GasSpec {
  /** Stagnation (plenum) pressure, Pa absolute. */
  P0: number;
  /** Stagnation temperature, K. */
  T0: number;
  /** Back pressure, Pa absolute. */
  Pb: number;
}

export interface NetSpec {
  nodes: NodeSpec[];
  edges: EdgeSpec[];
  fluid: FluidId;
  /** Fluid temperature °C (liquids and incompressible air). */
  tempC: number;
  /** Present ⇒ compressible mode: the single cdnozzle edge is solved isentropically. */
  gas?: GasSpec;
}

export const STATIONS = 64;
export const CH = 16;
/** Station channels. */
export const C = {
  s: 0, z: 1, P: 2, V: 3,
  rho: 4, Re: 5, turb: 6, D: 7,
  hp: 8, hv: 9, H: 10, HGL: 11,
  dPdx: 12, dVdx: 13, M: 14, T: 15,
} as const;

export const HEADER = 16;
/** Header slots. running: 1 when time advances. flags reserved. */
export const HD = { t: 0, rho: 1, mu: 2, Pvap: 3, Patm: 4, T: 5, seq: 6, playing: 7, gasRegime: 8, mdot: 9, spilled: 10, volume: 11 } as const;

export const NODE_STRIDE = 8;
/** qIn = net inflow m³/s; p = gauge pressure at node elevation; empty 0..1. */
export const N = { H: 0, level: 1, qIn: 2, p: 3, z: 4, area: 5, height: 6, empty: 7 } as const;

export const EDGE_STRIDE = 20;
/**
 * Q signed m³/s (+ = from→to). hL total loss m (>=0). hPump head added m.
 * dry 0..1 (1 = no liquid because the upstream tank is empty or the siphon broke).
 * minP gauge Pa and minS its s (0..1). f = Darcy friction factor. turb 0 laminar..1 turbulent.
 */
export const E = {
  Q: 0, V: 1, Re: 2, hL: 3, hPump: 4, opening: 5, speed: 6, D1: 7, D2: 8, L: 9,
  dry: 10, minP: 11, minS: 12, f: 13, turb: 14, Dt: 15, eps: 16, K: 17, hFric: 18, hMinor: 19,
} as const;

export const G = 9.80665;
export const PATM = 101325;

export function frameLength(nNodes: number, nEdges: number) {
  return HEADER + nNodes * NODE_STRIDE + nEdges * (EDGE_STRIDE + STATIONS * CH);
}
export const nodeOff = (i: number) => HEADER + i * NODE_STRIDE;
export const edgeOff = (nNodes: number, i: number) => HEADER + nNodes * NODE_STRIDE + i * EDGE_STRIDE;
export const stationOff = (nNodes: number, nEdges: number, e: number) =>
  HEADER + nNodes * NODE_STRIDE + nEdges * EDGE_STRIDE + e * STATIONS * CH;

/** Gas regimes in HD.gasRegime. */
export const GAS_REGIMES = ['No flow', 'Subsonic', 'Choked, shock in nozzle', 'Overexpanded', 'Perfectly expanded', 'Underexpanded'] as const;

/** Worker API, exposed through Comlink. */
export interface SolverApi {
  /** Replace everything: new topology, initial levels, time = 0. */
  load(spec: NetSpec, onFrame: (buf: ArrayBuffer) => void): void;
  /** Same topology: numeric fields ease to the new values over ~400 ms of wall time. */
  update(spec: NetSpec): void;
  /** Ease a tank level to a value (user dragged the level). */
  setLevel(nodeId: string, level: number): void;
  control(c: { playing?: boolean; timeScale?: number }): void;
  /** Back to the loaded initial levels, t = 0. Parameters stay as edited. */
  reset(): void;
}
