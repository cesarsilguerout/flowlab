/** Solver worker. Wrap with Comlink on the main thread and pass onFrame through Comlink.proxy. */
import * as Comlink from 'comlink';
import type { SolverApi } from './types';
import { Engine } from './engine';

const engine = new Engine((cb, buf) => cb(Comlink.transfer(buf, [buf])));

const api: SolverApi = {
  load: (spec, onFrame) => engine.load(spec, onFrame),
  update: (spec) => engine.update(spec),
  setLevel: (id, level) => engine.setLevel(id, level),
  control: (c) => engine.control(c),
  reset: () => engine.reset(),
};

Comlink.expose(api);
setInterval(() => engine.tick(performance.now() / 1000), 8);
