# Flowlab

A 3D fluid mechanics sandbox (Vite, React, TypeScript, three.js). Read `PROGRESS.md` before changing anything: it covers what is built, the architecture, decisions and known limitations.

## Publishing
- `main` on GitHub deploys to the public Vercel site on every push. **Never push unless the user says so in the current chat.** Commit locally, then ask.
- Commits use the GitHub no-reply address set in this repository's git config. Do not change it: the repository is public.
- Keep secrets and personal details out of the repository.

## Checking a change
1. `npm test`
2. `npm run build`
3. For anything visible or interactive, serve the build with `npx vite preview --port 5198 --strictPort` in the background, then run:
   - `node qa/interact.mjs --url http://localhost:5198` (end-to-end checks)
   - `node qa/shoot.mjs --url http://localhost:5198 --tier mid --presets drain --sizes 1440x900,1280x720` (screenshots in `qa/out`; open them and look)
4. Stop any server you started.

If `node` is missing in Bash: `export PATH="$HOME/.local/nodejs:$PATH"`.

## Rules that keep it honest
- Every number, colour and particle on screen comes from the solver. No faked values or canned animation standing in for physics.
- Any change in `src/solver` needs a test against a closed form or handbook value.
- No calls to other hosts at run time. Fonts and assets stay bundled.
- Keep 60 fps at tier `mid`, zero console errors, keyboard access, and `prefers-reduced-motion` support.
- Short text in the interface: two short sentences at most.

Update `PROGRESS.md` when a change affects what it says.
