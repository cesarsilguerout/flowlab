import { ROW_BELOW } from '@/design/layout';
import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { C, HD, PATM } from '@/solver/types';
import { FLUIDS } from '@/solver/fluids';
import { approach, prefersReduced, smooth } from '@/design/easing';
import { get, setS, useStore } from '@/ui/store';
import { stageNow, removeStage, select, useStages, type Stage } from './engine';
import { Ctx, makeUni, tintOf } from './ctx';
import { useTheme } from '@/design/theme';
import { Studio } from './components/Environment';
import { Pipes } from './components/Pipes';
import { Vessels } from './components/Vessels';
import { Machines } from './components/Machines';
import { Bubbles, Gradients, Heads, Particles, Streamlines, Vectors } from './components/Layers';
import { GhostView, Pins, Props, ScrubCursor } from './components/Extras';
import { BuildTools } from './components/BuildTools';
import { CameraRig } from './camera/CameraRig';
import { runOverlay } from './overlay';
import { layoutCards } from '@/ui/probeLayout';
import { perf } from './perf';

function StageView({ stage }: { stage: Stage }) {
  const { live } = stage;
  const uni = useMemo(() => makeUni(live), [live]);
  const ctx = useMemo(() => ({ stage, live, uni }), [stage, live, uni]);
  const g = useRef<THREE.Group>(null);
  const reduced = prefersReduced();
  const t0 = useRef(0);
  useEffect(() => { if (reduced && live.age < 10) { live.age = 20; t0.current = 0; } else t0.current = 1; }, [reduced, live]);
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const s = get();
    live.tick(dt, s.visualSpeed * (reduced ? 0.35 : 1), s.timeScale);
    if (stage.leaving) {
      live.out = Math.min(1, live.out + dt / (reduced ? 0.12 : 0.8));
      if (live.out >= 1) { removeStage(stage.key); return; }
    }
    t0.current = Math.min(1, t0.current + dt / 0.12);
    const u = uni;
    u.uFade.value = (1 - smooth(live.out)) * t0.current;
    if (g.current) g.current.position.set(stage.x, -0.55 * smooth(live.out), 0);
    u.uTime.value = reduced ? clock.elapsedTime * 0.3 : clock.elapsedTime;
    u.uPMin.value = live.pMin; u.uPMax.value = live.pMax; u.uVMax.value = live.vMax; u.uRhoMax.value = live.rhoMax;
    u.uPvap.value = live.spec.gas ? -1e9 : live.h(HD.Pvap) - PATM;
    const L = s.layers;
    const on: [string, boolean][] = [['uLP', L.pressure], ['uLV', L.velocity], ['uLVec', L.vectors], ['uLD', L.density], ['uLG', L.gradients], ['uLH', L.heads], ['uLS', L.streamlines]];
    for (const [k, v] of on) u[k].value = approach(u[k].value, v ? 1 : 0, 0.083, dt);
    const tint = tintOf(live.spec.fluid, FLUIDS[live.spec.fluid].tint);
    (u.uTint.value as THREE.Color).lerp(TMP.set(tint), 1 - Math.exp(-dt / 0.2));
  }, -10);
  return (
    <Ctx.Provider value={ctx}>
      <group ref={g} position-x={stage.x}>
        <Props />
        <Vessels />
        <Pipes />
        <Machines />
        <Particles />
        <Streamlines />
        <Vectors />
        <Gradients />
        <Heads />
        <Bubbles />
        <Pins />
        <ScrubCursor />
        <GhostView />
        {!stage.leaving && <BuildTools />}
      </group>
    </Ctx.Provider>
  );
}
const TMP = new THREE.Color();

const pts: [number, number][] = Array.from({ length: 380 }, () => [-1e4, -1e4]);
/** Screen positions spread evenly along the flow path. */
function pipePoints(camera: THREE.Camera, w: number, h: number) {
  const st = stageNow(), path = get().preset.flowPath;
  let k = 0;
  const put = (dy = 0) => {
    if (k >= pts.length) return;
    PP.project(camera);
    pts[k][0] = ((PP.x + 1) / 2) * w; pts[k++][1] = ((1 - PP.y) / 2) * h + dy;
  };
  const heads = get().layers.heads && !get().spec.gas;
  if (st) for (const id of path) {
    const i = st.live.eIdx(id);
    if (i < 0) continue;
    const per = Math.max(2, Math.floor(96 / path.length));
    for (let j = 0; j < per; j++) {
      const at = (j + 0.5) / per, l = st.live;
      PP.copy(l.posAt(i, at)); PP.x += st.x; put();
      if (heads) for (const c of [C.HGL, C.H]) {
        const z = l.at(i, at, C.z);
        PP.copy(l.posAt(i, at)); PP.x += st.x;
        PP.y = (z + (l.at(i, at, c) - z) * l.view.headScale - l.view.origin[1]) * l.view.S;
        put();
      }
      // The choking badge hangs below the throat.
      if (l.spec.gas && Math.abs(at - 0.4) < 0.06) for (const off of [-60, -20, 20, 60]) { PP.copy(l.posAt(i, at)); PP.y -= l.rOf(l.at(i, at, C.D)); PP.x += st.x; put(34); if (k) pts[k - 1][0] += off; }
    }
  }
  // Vessels and machines count too, so a card does not sit on the part it describes.
  if (st) {
    const l = st.live;
    l.spec.nodes.forEach((n, i) => {
      if (n.kind !== 'tank' && n.kind !== 'reservoir') return;
      const r = Math.sqrt((n.area ?? 0.3) / Math.PI) * l.view.S, H = (n.height ?? 1) * l.view.S;
      for (const y of [0.15, 0.5, 0.85]) for (const x of [-0.7, 0, 0.7]) { PP.copy(l.nodePos[i]); PP.x += st.x + x * r; PP.y += y * H; put(); }
    });
    l.spec.edges.forEach((e, i) => {
      if (e.kind !== 'pump' && e.kind !== 'valve') return;
      const r = l.rOf(l.at(i, 0.5, C.D));
      for (const y of [-2, 0, 2, 4]) { PP.copy(l.posAt(i, 0.5)); PP.x += st.x; PP.y += y * r; put(); }
    });
  }
  while (k < pts.length) { pts[k][0] = -1e4; pts[k++][1] = -1e4; }
  return pts;
}
const PP = new THREE.Vector3();

function Overlay() {
  const { camera, size } = useThree();
  useFrame((_, dt) => {
    camera.updateMatrixWorld();
    runOverlay(camera, size.width, size.height, dt);
    const s = get();
    const narrow = size.width < ROW_BELOW;
    const talk = (s.question ? 190 : s.toast ? 80 : 0);
    layoutCards({ l: narrow ? 12 : 188, r: size.width - (s.sel && size.width >= 700 ? 312 : narrow ? 12 : 20), t: (narrow ? 64 : 0) + (s.building ? 190 : s.challenge ? 182 : 108), b: size.height - (size.width < 700 ? 16 : s.dock ? 240 : 84) - talk }, Math.min(dt, 0.05), s.layers.heads && !s.spec.gas, pipePoints(camera, size.width, size.height));
  }, -1);
  return null;
}

/** Watches frame time for the first two seconds after the scene settles, then picks a tier. Keeps stepping down if needed. */
function Quality() {
  const gl = useThree((s) => s.gl);
  const acc = useRef({ t: 0, n: 0, sum: 0, warm: 0 });
  useFrame((_, dt) => {
    perf.push(dt * 1000);
    const a = acc.current;
    a.warm += dt;
    if (a.warm < 1.2 || document.hidden || dt > 0.4) return;
    a.t += dt; a.n++; a.sum += dt;
    if (a.t < 2) return;
    const ms = (a.sum / a.n) * 1000;
    const s = get();
    const forced = new URLSearchParams(location.search).get('tier');
    if (!forced && ms > 19.5) {
      if (s.tier === 'high') setS({ tier: 'mid', particles: 20000 });
      else if (s.tier === 'mid') setS({ tier: 'low', particles: 5000 });
      else if (gl.getPixelRatio() > 1) gl.setPixelRatio(1);
    }
    a.t = a.n = a.sum = 0;
    a.warm = 0.4;
  });
  return null;
}

function Effects() {
  const tier = useStore((s) => s.tier);
  const ao = tier === 'high';
  const light = useTheme((s) => s.theme === 'light');
  // A bright set has nothing to bloom, and a neutral curve keeps its whites and the colour scales true.
  if (light) return (
    <EffectComposer key={`${tier}-light`} multisampling={tier === 'low' ? 0 : tier === 'mid' ? 2 : 4} enableNormalPass={false}>
      {ao ? <N8AO halfRes aoRadius={0.6} intensity={1.6} distanceFalloff={0.6} color="#2a3f5c" quality="performance" /> : <></>}
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    </EffectComposer>
  );
  return (
    <EffectComposer key={tier} multisampling={tier === 'low' ? 0 : tier === 'mid' ? 2 : 4} enableNormalPass={false}>
      {ao ? <N8AO halfRes aoRadius={0.5} intensity={1.3} distanceFalloff={0.6} color="black" quality="performance" /> : <></>}
      <Bloom mipmapBlur luminanceThreshold={0.62} luminanceSmoothing={0.35} intensity={tier === 'low' ? 0.35 : 0.55} radius={0.62} levels={tier === 'low' ? 4 : 6} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.32} darkness={0.3} />
    </EffectComposer>
  );
}

export function Scene() {
  const stages = useStages((s) => s.stages);
  const target = useRef(new THREE.Vector3());
  const tier = useStore((s) => s.tier);
  return (
    <Canvas
      className="!fixed !inset-0"
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={tier === 'high' ? [1, 1.75] : tier === 'mid' ? [1, 1.35] : 1}
      gl={{ antialias: false, powerPreference: 'high-performance', toneMapping: THREE.NoToneMapping, stencil: false }}
      camera={{ fov: 34, near: 0.1, far: 140, position: [3, 3, 12] }}
      onPointerMissed={(e) => { if (e.type === 'click') select(null); }}
      // Driver notes about third-party shaders are for development only.
      onCreated={({ gl }) => { gl.debug.checkShaderErrors = import.meta.env.DEV; }}
      aria-label="Interactive 3D fluid system"
    >
      <Studio target={target} />
      {stages.map((s) => <StageView key={s.key} stage={s} />)}
      <CameraRig target={target} />
      <Overlay />
      <Quality />
      <Effects />
    </Canvas>
  );
}
