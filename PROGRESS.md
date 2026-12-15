# Flowlab progress

Resume line: **"Read PROGRESS.md and continue from Next"**

## Done
- Section A: settings, subagents, scaffold, git.

## Next
- M1: solver and tests (`solver-engineer`), tokens, colormaps.

## Architecture
- `solver.worker.ts` runs `Simulation` at a fixed 1/120 s sub-step and posts a transferable Float32Array frame. Layout is in `src/solver/types.ts`.
- `src/scene/live.ts` keeps the last two frames, interpolates them once per display frame, and writes a station atlas texture (64 wide, 4 RGBA texels per station, one 4-row band per pipe). Shaders, charts and readouts all read that interpolated frame.
- Zustand holds only intent: spec, selection, layers, units. Live numbers never pass through React state.
- Particles advance in the mass coordinate ∫ρA ds, so speed-up in a throat and density spacing follow from continuity.

## Decisions
- Node.js was missing. Official Node 26.15.0 zip (SHA-256 checked) lives in `~/.local/nodejs`, with `node/npm/npx` shims in `~/.local/bin`.
- One station atlas texture (a band per pipe) instead of one texture per pipe, so all particles draw in one call.

## Known issues
- None yet.
