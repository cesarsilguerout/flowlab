import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { C, E, HD, N, type NodeSpec } from '@/solver/types';
import { darkMetal, glassMaterial, metal, revealOf, useStage, withS } from '../ctx';
import { WATER_FRAG, WATER_VERT, SURFACE_FRAG, SURFACE_VERT } from '../shaders/common';
import { get, setS } from '@/ui/store';
import { pick } from '../engine';
import { approach, clamp } from '@/design/easing';
import { Jet } from './Jet';

const G = 9.80665;
const cylG = withS(new THREE.CylinderGeometry(1, 1, 1, 72, 1, true));
const boxG = withS(new THREE.BoxGeometry(2, 1, 2));
const waterCyl = new THREE.CylinderGeometry(1, 1, 1, 72, 1, true);
// Box without its top face; the animated surface closes it.
const waterBox = (() => { const b = new THREE.BoxGeometry(2, 1, 2); b.setIndex(Array.from(b.index!.array).filter((_, k) => Math.floor(k / 6) !== 2)); return b; })();
const discG = (() => {
  // Polar grid, fine toward the centre where the vortex forms.
  const g = new THREE.BufferGeometry();
  const p: number[] = [], idx: number[] = [], A = 72, Rr = 34;
  for (let i = 0; i <= Rr; i++) for (let j = 0; j <= A; j++) { const r = Math.pow(i / Rr, 1.4), a = (j / A) * Math.PI * 2; p.push(r * Math.cos(a), 0, r * Math.sin(a)); }
  for (let i = 0; i < Rr; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  return g;
})();
const planeG = (() => { const g = new THREE.PlaneGeometry(2, 2, 60, 60); g.rotateX(-Math.PI / 2); return g; })();
const rim = new THREE.TorusGeometry(1, 0.014, 10, 96);
const baseG = new THREE.CylinderGeometry(1, 1, 1, 72);
const legG = new THREE.CylinderGeometry(0.028, 0.028, 1, 12);
const unitBox = new THREE.BoxGeometry(1, 1, 1);

type Handlers = Record<string, unknown>;
function useHandlers(n: NodeSpec): Handlers {
  const { stage } = useStage();
  return {
    onPointerOver: (ev: ThreeEvent<PointerEvent>) => { ev.stopPropagation(); if (!stage.leaving) setS({ hover: { type: 'node', id: n.id } }); document.body.style.cursor = 'pointer'; },
    onPointerOut: () => { if (get().hover?.id === n.id) setS({ hover: null }); document.body.style.cursor = ''; },
    onClick: (ev: ThreeEvent<MouseEvent>) => { if (!stage.leaving) pick(ev, { type: 'node', id: n.id }); },
  };
}

function Vessel({ n, i }: { n: NodeSpec; i: number }) {
  const { live, uni, stage } = useStage();
  const round = n.kind !== 'reservoir';
  const root = useRef<THREE.Group>(null);
  const glassM = useRef<THREE.Mesh>(null), water = useRef<THREE.Mesh>(null), surf = useRef<THREE.Mesh>(null);
  const rimT = useRef<THREE.Group>(null), base = useRef<THREE.Mesh>(null), legs = useRef<THREE.Group>(null);
  const glass = useMemo(() => glassMaterial(0.045, 0.5), []);
  const back = useMemo(() => { const m = glassMaterial(0.03, 0.3); m.side = THREE.BackSide; return m; }, []);
  const u = useMemo(() => ({
    uScale: { value: new THREE.Vector3(1, 1, 1) }, uRhoG: { value: 9800 }, uS: { value: 1 }, uAct: { value: 0 }, uVortex: { value: 0 },
    uBox: { value: round ? 0 : 1 }, uHole: { value: new THREE.Vector2() }, uHit: { value: new THREE.Vector2(50, 50) },
  }), [round]);
  const wm = useMemo(() => new THREE.ShaderMaterial({ vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, uniforms: { ...uni, ...u }, transparent: true, depthWrite: false }), [uni, u]);
  const sm = useMemo(() => new THREE.ShaderMaterial({ vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG, uniforms: { ...uni, ...u }, transparent: true, depthWrite: false, side: THREE.DoubleSide }), [uni, u]);
  useEffect(() => () => { glass.dispose(); back.dispose(); wm.dispose(); sm.dispose(); }, [glass, back, wm, sm]);
  const st = useRef({ hov: 0, act: 0, vx: 0 }).current;

  useFrame((_, dt) => {
    if (!live.ready || !root.current) return;
    const S = live.view.S;
    const rv = revealOf(stage, n.id, 0.9);
    const area = live.n(i, N.area) || n.area || 0.2;
    const r = (round ? Math.sqrt(area / Math.PI) : Math.sqrt(area) / 2) * S;
    const H = (n.height ?? 1) * S;
    st.hov = approach(st.hov, get().hover?.id === n.id || get().sel?.id === n.id ? 1 : 0, 0.1, dt);
    // Tanks fill as they assemble, then track the solver exactly.
    const h = live.n(i, N.level) * S * revealOf(stage, n.id, 1.5);
    root.current.position.copy(live.nodePos[i]);
    root.current.position.y += (1 - rv) * -0.5;
    root.current.visible = rv > 0.001;
    const fade = rv * uni.uFade.value;
    glass.userData.fade.value = fade * (1 + st.hov * 0.5);
    back.userData.fade.value = fade;
    if (glassM.current) { glassM.current.scale.set(r, H, r); glassM.current.position.y = H / 2; }
    if (rimT.current) { rimT.current.scale.setScalar(Math.max(r * rv, 1e-4)); rimT.current.position.y = H; }
    const w = (round ? r * 1.03 : r * 2.04) * rv + 1e-4;
    if (base.current) { base.current.scale.set(w, 0.07, w); base.current.position.y = -0.047; }
    if (legs.current) {
      const y = Math.max(live.nodePos[i].y - 0.07, 0.001);
      legs.current.visible = y > 0.15;
      legs.current.scale.set(r * 0.86, y * rv + 1e-4, r * 0.86);
      legs.current.position.y = -0.07 - y / 2;
    }
    const wet = h > 0.004;
    if (water.current) { water.current.visible = wet; water.current.position.y = h / 2; }
    if (surf.current) { surf.current.visible = wet; surf.current.position.y = h; }
    u.uScale.value.set(r * 0.985, Math.max(h, 1e-3), r * 0.985);
    u.uRhoG.value = live.h(HD.rho) * G;
    u.uS.value = S;
    // Motion comes from flow: inflow stirs the surface, outflow from a shallow tank pulls a vortex.
    let inQ = 0, outQ = 0;
    live.spec.edges.forEach((e, k) => {
      const end = e.to === n.id ? 1 : e.from === n.id ? 0 : -1;
      if (end < 0) return;
      const into = live.e(k, E.Q) * (end ? 1 : -1);
      if (Math.abs(into) < 1e-7) return;
      const p = live.posAt(k, end);
      const x = clamp(p.x - live.nodePos[i].x, -r * 0.8, r * 0.8), z = clamp(p.z - live.nodePos[i].z, -r * 0.8, r * 0.8);
      if (into > 0) { inQ += into; u.uHit.value.set(x, z); } else { outQ -= into; u.uHole.value.set(x, z); }
    });
    const play = live.h(HD.playing);
    st.act = approach(st.act, clamp(0.18 + (inQ * 60) / Math.sqrt(area) + outQ * 8, 0, 1) * (0.3 + 0.7 * play), 0.6, dt);
    const shallow = Math.exp(-(((h / S) / 0.42) ** 2));
    st.vx = approach(st.vx, n.kind === 'tank' ? clamp(outQ * 260) * (0.1 + 0.9 * shallow) * clamp(h * 2) : 0, 0.5, dt);
    u.uAct.value = st.act;
    u.uVortex.value = Math.min(st.vx, (h / 0.55) * 0.95);
  });

  const on = useHandlers(n);
  const sideG = round ? cylG : boxG;
  return (
    <group ref={root}>
      <mesh ref={base} castShadow geometry={round ? baseG : unitBox} material={metal} raycast={() => null} />
      <group ref={legs}>
        {[0, 1, 2, 3].map((k) => {
          const a = Math.PI / 4 + (k * Math.PI) / 2, f = round ? 1 : 1.3;
          return <mesh key={k} castShadow geometry={legG} material={darkMetal} position={[Math.cos(a) * f, 0, Math.sin(a) * f]} raycast={() => null} />;
        })}
      </group>
      <mesh ref={water} geometry={round ? waterCyl : waterBox} material={wm} renderOrder={1} frustumCulled={false} raycast={() => null} />
      <mesh ref={surf} geometry={round ? discG : planeG} material={sm} renderOrder={3} frustumCulled={false} raycast={() => null} />
      <mesh ref={glassM} castShadow geometry={sideG} material={glass} renderOrder={8} {...on}>
        <mesh geometry={sideG} material={back} renderOrder={0} raycast={() => null} />
      </mesh>
      <group ref={rimT}>
        {round ? <mesh geometry={rim} material={metal} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} /> : (
          ([[0, 1], [0, -1], [1, 0], [-1, 0]] as const).map(([x, z], k) => (
            <mesh key={k} geometry={unitBox} material={metal} position={[x, 0, z]} scale={x ? [0.024, 0.024, 2.02] : [2.02, 0.024, 0.024]} raycast={() => null} />
          ))
        )}
      </group>
    </group>
  );
}

const capsule = withS(new THREE.CapsuleGeometry(1, 1.1, 18, 48));
const bandG = new THREE.TorusGeometry(1.01, 0.035, 10, 64);
function Plenum({ n, i }: { n: NodeSpec; i: number }) {
  const { live, uni, stage } = useStage();
  const g = useRef<THREE.Group>(null);
  const glass = useMemo(() => glassMaterial(0.08, 0.6), []);
  const core = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { ...uni, uP: { value: 0 } }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: `uniform sampler2D uMap; uniform float uLP, uFade, uP, uDay; uniform vec3 uTint; varying vec3 vN; varying vec3 vV;
      void main(){ float f = abs(dot(normalize(vN), normalize(vV))); vec3 c = mix(uTint*0.3, texture(uMap, vec2(clamp(uP,0.01,0.99), 0.1667)).rgb*0.8, uLP); if (uDay > 0.5) { c = mix(mix(pow(uTint, vec3(0.55)), vec3(1.0), 0.22), texture(uMap, vec2(clamp(uP,0.01,0.99), 0.1667)).rgb, uLP); gl_FragColor = vec4(c*(0.84+0.2*f), mix(0.62+0.25*f, 0.95, uLP)*uFade); }
        else gl_FragColor = vec4(c*(0.5+0.6*f), (0.2+0.5*f)*uFade); }`,
  }), [uni]);
  const on = useHandlers(n);
  useFrame(() => {
    if (!live.ready || !g.current) return;
    const rv = revealOf(stage, n.id, 0.8);
    const e = live.spec.edges.findIndex((x) => x.from === n.id);
    const r = e >= 0 ? live.rOf(live.at(e, 0, C.D)) * 1.28 : 0.6;
    g.current.scale.setScalar(Math.max(r * rv, 1e-4));
    g.current.position.copy(live.nodePos[i]);
    g.current.position.x -= r * 1.1;
    glass.userData.fade.value = rv * uni.uFade.value;
    core.uniforms.uP.value = clamp((live.n(i, N.p) - live.pMin) / (live.pMax - live.pMin));
  });
  return (
    <group ref={g}>
      <mesh geometry={capsule} material={core} rotation={[0, 0, Math.PI / 2]} scale={0.9} renderOrder={1} raycast={() => null} />
      <mesh castShadow geometry={capsule} material={glass} rotation={[0, 0, Math.PI / 2]} renderOrder={8} {...on} />
      {[-0.55, 0.55].map((x) => <mesh key={x} geometry={bandG} material={metal} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]} raycast={() => null} />)}
    </group>
  );
}

export function Vessels() {
  const { live } = useStage();
  const { nodes, edges, gas } = live.spec;
  const kind = (id: string) => nodes.find((n) => n.id === id)?.kind;
  return (
    <group>
      {nodes.map((n, i) => (n.kind === 'tank' || n.kind === 'reservoir' ? <Vessel key={n.id} n={n} i={i} /> : n.kind === 'plenum' ? <Plenum key={n.id} n={n} i={i} /> : null))}
      {!gas && edges.flatMap((e, i) => [e.to, e.from].filter((id) => kind(id) !== 'junction').map((id) => <Jet key={e.id + id} i={i} nodeId={id} />))}
    </group>
  );
}
