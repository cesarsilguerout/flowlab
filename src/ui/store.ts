/** Intent only: what the user asked for. Live solver numbers are in scene/live.ts and never pass through React. */
import { create } from 'zustand';
import type { NetSpec } from '@/solver/types';
import type { LayerId, Preset, PresetId, View } from '@/presets';
import type { Prop } from '@/presets/edit';
import type { UnitSys } from '@/design/units';

export interface Sel { type: 'node' | 'edge'; id: string }
export interface Probe { id: string; edge: string; s: number }
export type Tier = 'high' | 'mid' | 'low';
export interface Toast { key: string; text: string; layer?: LayerId; edge?: string; s?: number; node?: string }
export interface Question {
  ask: string; options: string[]; answer: number; why: string;
  picked: number | null; id: string; prop: Prop; from: number; to: number; probe: string;
}
export interface Ghost { spec: NetSpec; id: string }

export interface State {
  preset: Preset; presetId: PresetId; stageKey: number;
  spec: NetSpec; view: View;
  playing: boolean; timeScale: number; visualSpeed: number;
  layers: Record<LayerId, boolean>;
  sel: Sel | null; hover: Sel | null;
  units: UnitSys; abs: boolean;
  probes: Probe[]; mathProbe: string | null;
  dock: boolean; tier: Tier; particles: number;
  ghost: Ghost | null;
  predict: boolean; question: Question | null;
  toast: Toast | null;
  challenge: string | null;
  coach: number;
  /** Chart hover: distance fraction along the flow path, or null. */
  scrub: number | null;
  building: boolean;
  /** Keep the floor grid on. Otherwise it shows only while a part is placed or moved. */
  gridOn: boolean;
  set: (p: Partial<State>) => void;
}

const NO_LAYERS: Record<LayerId, boolean> = {
  pressure: false, velocity: false, vectors: false, density: false, gradients: false, heads: false, streamlines: false,
};
const GRID_KEY = 'flowlab.grid';
const gridSaved = () => { try { return localStorage.getItem(GRID_KEY) === '1'; } catch { return false; } };
export const setGrid = (gridOn: boolean) => {
  try { localStorage.setItem(GRID_KEY, gridOn ? '1' : '0'); } catch { /* storage blocked: the choice lasts for this visit */ }
  useStore.setState({ gridOn });
};
export const layersOf = (ids: LayerId[]) => ids.reduce((a, k) => ({ ...a, [k]: true }), { ...NO_LAYERS });

export const useStore = create<State>()((set) => ({
  preset: undefined as unknown as Preset, presetId: 'drain', stageKey: 0,
  spec: { nodes: [], edges: [], fluid: 'water', tempC: 20 },
  view: { S: 1, dEx: 1, headScale: 1, origin: [0, 0, 0], dir: [0, 0, 1] },
  playing: true, timeScale: 1, visualSpeed: 1,
  layers: NO_LAYERS, sel: null, hover: null, units: 'SI', abs: false,
  probes: [], mathProbe: null, dock: true, tier: 'high', particles: 20000,
  ghost: null, predict: false, question: null, toast: null, challenge: null,
  coach: -1, scrub: null, building: false, gridOn: gridSaved(),
  set,
}));
export const get = () => useStore.getState();
export const setS = (p: Partial<State>) => useStore.setState(p);
