# Flowlab progress

Resume line: **"Read PROGRESS.md and continue from Next"**

## Done
- **Section A** settings, subagents, scaffold, git.
- **M1 Foundation** 1D solver in a worker, tokens, colormaps, units.
- **M2 Hero scene** draining tank, glass pipes, water, jet, handwheel, adaptive quality.
- **M3 Venturi and layers** pressure, velocity, vectors, density, gradients, HGL/EGL, streamlines, cavitation and regime badges.
- **M4 Charts, pins, toasts** synced dock charts with hover scrub, up to four pins, insight toasts.
- **M5 Presets 3 to 6** two tanks, pump and branches, siphon, battery loop, with camera flights between them.
- **M6 Learning** predict mode, live math, three challenges.
- **M7 Nozzle and reach** supersonic nozzle, SI/US, reduced motion, tablet layout, 44 px targets, coach marks.
- **M8 Build mode** snap grid, auto-routed pipes with elbow losses, undo/redo, local save, JSON export.
- **M9 Release** production build, share image, README, final QA.
- **Floor grid and ruler** the grid is hidden until a part is placed or dragged in build mode, or kept on with the toggle next to Fit all (remembered locally). The elevation ruler spans only the parts on screen.
- **Light mode** follows the device until the switch next to Model is used (remembered locally; choosing the device's own setting follows it again). The scene has its own light, floor shadows, glass, water, particles and color scales.
- **Liquid glass controls** clear glass on the control groups, with a lit edge. Buttons have no outline: fill shows hover, press and selection, and a press swells. Slider and switch knobs turn into a lens while held. Number cards, charts and popups keep the calm `.panel`.

## Next
- Look at the glass in real Safari and Firefox. It was only run in Chrome.
- Measure on a MacBook Air M4 (see Known limitations).
- Optional: importing an exported JSON system. Export exists, import does not, and the spec asked only for export.

## How it was verified
- `npm test`: solver against closed forms and handbook values, 5,000 random networks, mass balance, plus all presets and whether the challenges can be won.
- `node qa/interact.mjs --url <server>`: handwheel, pins, scrub, math, pause/reset, predict, seven flights, the 2 L/s challenge, build mode, light and dark, reduced motion, touch, console, outside requests.
- `node qa/load.mjs`: first visit with automatic quality, coach marks, second visit.
- `node qa/shoot.mjs --perf --theme light|dark`: screenshots and frame times.
- `node qa/glass.mjs`: held knobs and pressed buttons, reduced transparency, more contrast, reduced motion, no blur, and label contrast with bright water behind the glass.
- `node qa/widths.mjs`: no bar covers another from 700 to 1440 px wide, with mouse and touch, in a preset, a challenge and build mode.
- `node qa/themes.mjs --theme light|dark`: layers, other fluids, cavitation, inspector, math, menu and build mode.

## Decisions
- Node.js was missing. The official Node 26.15.0 zip (SHA-256 checked) lives in `~/.local/nodejs`, with `node/npm/npx` shims in `~/.local/bin`. No system settings were changed.
- `solver-engineer` and `visual-qa` could not be launched by name in the building session, so general agents with the same model, effort and role file did that work.
- `visual-qa` ran twice (after M5 and at M9), not after every milestone. Features were written ahead and verified in groups, so M2 to M5 and M7 to M8 share commits.
- One station atlas texture (a band per pipe), so all particles draw in one call.
- Particles advance in the mass coordinate ∫ρA ds, so speed-up in a throat follows from continuity.
- Glass is a custom Fresnel material. Real transmission hides transparent water behind it.
- The floor grid uses the 0.25 m snap size while building, so parts land on its lines.
- The ruler (`src/scene/ruler.ts`) is measured from the drawn parts once per display frame and stands left of them, inside the area free of panels.
- Quality tiers: high (20,000 particles, mirror floor, SSAO), mid (20,000, neither), low (5,000).
- Dark adds light in a black room (ACES, bloom). Light is tinted glass and ink on paper (neutral tone mapping, no bloom, normal blending, one shadow-casting light). The `day` uniform in `src/design/theme.ts` picks the branch, so switching never rebuilds the simulation.
- Glass follows Apple's guidance adapted to the web: only the control layer gets it (`.glass`), never glass on glass, with concentric corners. Solid panels replace it for reduced transparency and more contrast.
- The glass hides little (a thin tint and a 7px blur), so labels on it use their own stronger ink, `--glass-mute`.
- Buttons and their groups have squircle corners through `corner-shape`, with radii in `--r-*` in `tokens.css`. Browsers without it get slightly smaller round corners.
- The knob's view of its track (`.lens` in `tokens.css`) is drawn larger and bent with CSS, not with a displacement filter. It works the same in every browser and costs nothing per frame.
- The slider is still a native range input. It is see-through and sits over the drawn track and knob.
- Dark glass dims what is behind it. Without that, labels over bright water fell to 3:1; now the lowest measured is above 4.5:1 in both themes.
- `build.cssTarget` in `vite.config.ts` keeps `-webkit-backdrop-filter` in the build for Safari before 18.
- Color scales brighten with value in the dark and darken with value in the light. `colormaps.test.ts` checks both stay in order.
- Shader info logs are off in production only. N8AO, a third-party pass, logs a harmless X3595 driver note at tier high in development.
- The siphon challenge asks for a 13.5 m ridge: it boils with default settings and is fixed by raising the lake.

## Known limitations
- Quasi-steady 1D: no water hammer or liquid inertia. Siphons start primed and break only when the inlet is uncovered.
- Cavitation is flagged, not fed back into the flow, so pressure can read below absolute zero.
- The last 2 mm in a tank drains slower than Torricelli.
- The nozzle has no wall friction.
- Oil vapor pressure is an order-of-magnitude value.
- The pump impeller is drawn at 1/12 of its real speed so the blades stay readable.
- Performance was measured only on an Intel Iris Xe laptop. There the automatic tier settles on mid. Tier high averaged 18.5 to 21.8 ms there.
- Below 1000 px wide (`src/design/layout.ts`) the layer panel becomes a row without its legends, and the Head chart hides its key. From 1000 to 1219 px the simulation bar sits beside the layer panel instead of centered.
- Below 700 px wide the charts, pins menu and unit switch are hidden. The target sizes are desktop and tablet.

## Architecture
- `solver.worker.ts` runs `Simulation` at a fixed 1/120 s sub-step and posts a transferable Float32Array frame. Layout is in `src/solver/types.ts`.
- `src/scene/live.ts` keeps the last two frames, interpolates them once per display frame, and writes the atlas textures. Shaders, charts and readouts all read that frame.
- Zustand holds only intent: spec, selection, layers, units. Live numbers never pass through React state.
