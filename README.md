# Flowlab

A 3D sandbox for learning fluid mechanics. Turn valves, spin pumps, raise ridges, and watch pressure, velocity and head respond live.

It runs entirely in the browser. The physics is a quasi-steady 1D pipe-network solver (Darcy-Weisbach, Colebrook, minor losses, tank dynamics) and a quasi-1D nozzle model, not CFD. Velocity profiles across a pipe are analytic.

## Run

```
npm install
npm run dev        # development server
npm test           # solver and preset tests
npm run build      # static site in dist
npm run preview    # serve dist locally
```

## Deploy

Deploy: import the repo in Vercel, framework preset Vite, build `npm run build`, output `dist`.

The output is plain static files. There is no server code and nothing is fetched from other hosts at run time.

## Useful URL options

| Option | Effect |
| --- | --- |
| `?preset=siphon` | Open a preset: `drain`, `venturi`, `twotanks`, `pump`, `siphon`, `battery`, `nozzle` |
| `?tier=high` | Force a quality tier: `high`, `mid`, `low`. Otherwise it is chosen from measured frame time |
| `?nocoach` | Skip the first-visit tips |

## Layout

- `src/solver`: physics, worker and tests. The frame format is defined in `types.ts`.
- `src/scene`: the 3D world, shaders and camera.
- `src/ui`, `src/charts`, `src/learn`: panels, live charts, and the learning features.
- `src/presets`: the seven systems.
- `qa`: `shoot.mjs` (screenshots, frame times) and `interact.mjs` (end-to-end checks). Both need Google Chrome and a running server.
