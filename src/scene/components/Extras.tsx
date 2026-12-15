/** Probe pins, chart scrub cursor, ghost preview, and the few props that give a preset its setting. */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { C, E } from '@/solver/types';
import { darkMetal, metal, revealOf, useStage } from '../ctx';
import { get, setS, useStore, type Probe } from '@/ui/store';
import { useSeries } from '@/design/colormaps';
import { day, themeNow, useTheme, type Theme } from '@/design/theme';
import { approach, smooth } from '@/design/easing';
import { useAnchor } from '../overlay';
import { placeCard } from '@/ui/probeLayout';
import { TubeGeo } from './Pipes';
import { PATHN, edgePath } from '../layout';

const ball = new THREE.SphereGeometry(1, 24, 18);
const ringG = new THREE.TorusGeometry(1, 0.045, 10, 64);
const pick = new THREE.SphereGeometry(1, 12, 10);

function Pin({ p, k }: { p: Probe; k: number }) {
  const { live, stage } = useStage();
  const g = useRef<THREE.Group>(null), ring = useRef<THREE.Mesh>(null);
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const { gl, camera, size } = useThree();
  const series = useSeries(), color = series[k % series.length];
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(day.value > 0.5 ? 1 : 1.5), transparent: true, depthTest: false, toneMapped: false }), [color]);
  const cur = useRef(new THREE.Vector3(1e9, 0, 0)).current;
  const t = useMemo(() => new THREE.Vector3(), []);
  const z = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  useFrame((_, dt) => {
    const i = live.eIdx(p.edge);
    if (!g.current || i < 0 || !live.ready) return;
    live.posAt(i, p.s, t);
    if (cur.x > 1e8) cur.copy(t);
    cur.lerp(t, 1 - Math.exp(-dt / 0.05));
    g.current.position.copy(cur);
    const rv = smooth((live.age - 1.3 - k * 0.12) / 0.5) * (1 - live.out);
    const s = live.rOf(live.at(i, p.s, C.D));
    g.current.scale.setScalar(Math.max(rv, 1e-4));
    if (ring.current) { live.tangentAt(i, p.s, t); ring.current.quaternion.setFromUnitVectors(z, t); ring.current.scale.setScalar(s * 1.12 + 0.035); }
  });
  useAnchor(
    (o) => { if (stage.leaving || !live.ready || live.age < 1.3 || cur.x > 1e8) return false; o.copy(cur); o.x += stage.x; return true; },
    (x, y, v) => placeCard(p.id, x, y, v && !stage.leaving),
  );
  const down = (ev: ThreeEvent<PointerEvent>) => {
    ev.stopPropagation();
    if (controls) controls.enabled = false;
    document.body.style.cursor = 'grabbing';
    const rect = gl.domElement.getBoundingClientRect();
    const v = new THREE.Vector3();
    const move = (m: PointerEvent) => {
      // Snap to the centreline sample nearest the pointer on screen.
      let best = Infinity, be = p.edge, bs = p.s;
      live.spec.edges.forEach((e, i) => {
        for (let s = 0; s <= 1.0001; s += 1 / 80) {
          live.posAt(i, s, v); v.x += stage.x; v.project(camera);
          const d = Math.hypot(((v.x + 1) / 2) * size.width + rect.left - m.clientX, ((1 - v.y) / 2) * size.height + rect.top - m.clientY);
          if (d < best) { best = d; be = e.id; bs = s; }
        }
      });
      setS({ probes: get().probes.map((q) => (q.id === p.id ? { ...q, edge: be, s: Math.min(1, bs) } : q)) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (controls) controls.enabled = true; document.body.style.cursor = ''; };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  return (
    <group ref={g}>
      <mesh geometry={ball} material={mat} scale={0.05} renderOrder={20} raycast={() => null} />
      <mesh ref={ring} geometry={ringG} material={mat} renderOrder={20} raycast={() => null} />
      <mesh geometry={pick} scale={0.24} onPointerDown={down} onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'grab'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
export function Pins() {
  const probes = useStore((s) => s.probes);
  const { live, stage } = useStage();
  if (stage.leaving) return null;
  return <>{probes.filter((p) => live.eIdx(p.edge) >= 0).map((p) => <Pin key={p.id} p={p} k={'ABCD'.indexOf(p.id)} />)}</>;
}

/** Distance fraction along the flow path → pipe and local s. */
export function pathPoint(live: { eIdx(id: string): number; e(i: number, f: number): number }, path: string[], x: number) {
  const ids = path.map((id) => live.eIdx(id)).filter((i) => i >= 0);
  const L = ids.map((i) => Math.max(live.e(i, E.L), 1e-6));
  let d = x * L.reduce((a, b) => a + b, 0);
  for (let k = 0; k < ids.length; k++) { if (d <= L[k] || k === ids.length - 1) return { e: ids[k], s: Math.min(1, d / L[k]) }; d -= L[k]; }
  return null;
}
export function ScrubCursor() {
  const { live, stage } = useStage();
  const g = useRef<THREE.Group>(null);
  const a = useRef(0);
  const t = useMemo(() => ({ p: new THREE.Vector3(), d: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1) }), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.2, 2.6), transparent: true, depthTest: false, toneMapped: false }), []);
  useFrame((_, dt) => {
    const s = get();
    const on = s.scrub !== null && !stage.leaving && live.ready;
    a.current = approach(a.current, on ? 1 : 0, 0.08, dt);
    if (!g.current) return;
    g.current.visible = a.current > 0.02;
    mat.opacity = a.current;
    if (day.value > 0.5) mat.color.setRGB(0, 0.2, 0.36); else mat.color.setRGB(0.7, 2.2, 2.6);
    if (!on) return;
    const q = pathPoint(live, s.preset.flowPath, s.scrub!);
    if (!q) return;
    live.posAt(q.e, q.s, t.p);
    live.tangentAt(q.e, q.s, t.d);
    g.current.position.lerp(t.p, g.current.position.lengthSq() ? 1 - Math.exp(-dt / 0.05) : 1);
    g.current.quaternion.setFromUnitVectors(t.z, t.d);
    g.current.scale.setScalar(live.rOf(live.at(q.e, q.s, C.D)) * 1.42);
  });
  return <group ref={g} visible={false}><mesh geometry={ringG} material={mat} renderOrder={21} raycast={() => null} /></group>;
}

/** Where the part was before this drag (or where it will go, in predict mode). */
export function GhostView() {
  const ghost = useStore((s) => s.ghost);
  const { live, stage } = useStage();
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#5ee1ff', wireframe: true, transparent: true, opacity: 0, depthWrite: false }), []);
  const geos = useMemo(() => {
    if (!ghost || stage.leaving) return [];
    return ghost.spec.edges.map((e, i) => ({ e, i })).filter(({ e, i }) => {
      const now = live.spec.edges[i];
      return e.id === ghost.id || e.from === ghost.id || e.to === ghost.id || (now && (Math.abs(now.D1 - e.D1) > 1e-6 || Math.abs(now.D2 - e.D2) > 1e-6));
    }).map(({ e }) => {
      const g = new TubeGeo(e.via?.length ? 128 : 14);
      const tex = new Float32Array(PATHN * 4 * 4);
      const p = edgePath(ghost.spec, e).pos;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3();
      const at = (k: number, o: THREE.Vector3) => { const q = Math.max(0, Math.min(PATHN - 1, k)); return live.toScene([p[q * 3], p[q * 3 + 1], p[q * 3 + 2]], o); };
      for (let k = 0; k < PATHN; k++) {
        const s = k / (PATHN - 1), w = s * s * (3 - 2 * s);
        at(k - 1, a); at(k + 1, b); T.subVectors(b, a).normalize();
        B.set(-T.z, 0, T.x); if (B.lengthSq() < 0.02) B.set(0, 0, 1); B.normalize(); N.crossVectors(B, T);
        at(k, a);
        tex.set([a.x, a.y, a.z, live.rOf(e.D1 + (e.D2 - e.D1) * w) * 1.04], k * 4);
        tex.set([N.x, N.y, N.z, 0], (PATHN + k) * 4);
        tex.set([B.x, B.y, B.z, 0], (2 * PATHN + k) * 4);
      }
      g.write(tex, 0);
      return g;
    });
  }, [ghost, live, stage.leaving]);
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  useFrame((_, dt) => { mat.color.set(day.value > 0.5 ? '#08769c' : '#5ee1ff'); mat.opacity = approach(mat.opacity, ghost ? (day.value > 0.5 ? 0.35 : 0.22) : 0, 0.08, dt); });
  return <>{geos.map((g, i) => <mesh key={i} geometry={g} material={mat} renderOrder={12} frustumCulled={false} raycast={() => null} />)}</>;
}

// ---------------------------------------------------------------- props
const box = new THREE.BoxGeometry(1, 1, 1);
const cellG = new THREE.CylinderGeometry(1, 1, 1, 28);
const finM = new THREE.MeshBasicMaterial({ color: '#7fb4e6', transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
const plateM = new THREE.MeshPhysicalMaterial({ color: '#51627d', metalness: 0.8, roughness: 0.35, clearcoat: 0.5, transparent: true, opacity: 0.55 });

const PROPS: Record<Theme, () => void> = {
  dark: () => { finM.color.set('#7fb4e6'); finM.opacity = 0.07; plateM.color.set('#51627d'); plateM.metalness = 0.8; plateM.opacity = 0.55; },
  light: () => { finM.color.set('#3f6d96'); finM.opacity = 0.06; plateM.color.set('#93a5ba'); plateM.metalness = 0.35; plateM.opacity = 0.7; },
};
PROPS[themeNow()]();
useTheme.subscribe((s) => PROPS[s.theme]());

function Ridge() {
  const { live, stage } = useStage();
  const ref = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => {
    const W = 120, D = 46;
    const g = new THREE.PlaneGeometry(1, 1, W, D);
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * 2, z = p.getZ(i) * 2;
      // Cosine bells have zero slope at the foot, so the ridge grows out of the floor without an edge.
      const bell = (v: number, k: number) => (Math.abs(v) >= 1 ? 0 : (0.5 + 0.5 * Math.cos(Math.PI * Math.abs(v) ** k)));
      const r = bell(x, 2.1) * bell(z, 1.5);
      const n = Math.sin(x * 11 + z * 4) * 0.03 + Math.sin(x * 5 - z * 9) * 0.045 + Math.sin(z * 17 + x * 3) * 0.018;
      p.setY(i, Math.max(0, r * (0.92 + n * 1.2 * (1 - r * 0.5))) - 0.004);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  // Terrain with survey contours, one per metre of elevation: night rock, or a paper relief map by day.
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, uniforms: { uDay: day, uA: { value: 1 }, uS: { value: live.view.S } },
    vertexShader: 'varying vec3 vW; varying vec3 vN; varying vec3 vV; varying float vH; void main(){ vH = position.y; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec3 vW; varying vec3 vN; varying vec3 vV; varying float vH; uniform float uA, uS, uDay;
      void main(){ float z = vW.y / uS; float w = fwidth(z); float l = 1.0 - smoothstep(0.6, 1.6, abs(fract(z - 0.5) - 0.5) / max(w, 1e-4));
      float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); float lit = 0.5 + 0.5 * normalize(vN).y;
      vec3 c = mix(vec3(0.004, 0.007, 0.014), vec3(0.016, 0.028, 0.052), lit * smoothstep(0.0, 1.0, vH)) + vec3(0.03, 0.09, 0.16) * f * 0.8 + vec3(0.08, 0.24, 0.34) * l * 0.5;
      if (uDay > 0.5) { vec3 n = normalize((vec4(normalize(vN), 0.0) * viewMatrix).xyz); float d = clamp(dot(n, normalize(vec3(-0.5, 0.75, 0.45))), 0.0, 1.0);
        c = mix(vec3(0.36, 0.37, 0.36), vec3(0.83, 0.8, 0.73), 0.25 + 0.75 * d); c = mix(c, vec3(0.8, 0.86, 0.92), (1.0 - smoothstep(0.0, 0.35, vH)) * 0.7); c = mix(c, vec3(0.28, 0.2, 0.12), l * 0.42); }
      gl_FragColor = vec4(c, uA * smoothstep(0.0, 0.03, vH)); }`,
  }), [live]);
  useFrame(() => {
    const i = live.eIdx('siphon');
    if (!ref.current || i < 0) return;
    const top = live.posAt(i, 0.4).y;
    const S = live.view.S, r = live.rOf(live.at(i, 0.4, C.D));
    ref.current.scale.set(9.4 * S, Math.max((top - r * 1.6) * revealOf(stage, 'siphon', 1.2), 0.01), 10 * S);
    const c = live.toScene([-0.6, 0, 0]);
    ref.current.position.set(c.x, 0, 0);
    mat.uniforms.uA.value = (1 - live.out) * 0.97;
  });
  return <mesh ref={ref} castShadow geometry={geo} material={mat} raycast={() => null} />;
}
function BatteryProps() {
  const { live, stage } = useStage();
  const g = useRef<THREE.Group>(null);
  const S = live.view.S;
  const P = (x: number, y: number, z: number): [number, number, number] => { const v = live.toScene([x, y, z]); return [v.x, v.y, v.z]; };
  useFrame(() => { if (g.current) { const k = revealOf(stage, 'plate', 1) * (1 - live.out); g.current.scale.set(1, Math.max(k, 1e-3), 1); g.current.visible = k > 0.01; } });
  return (
    <group ref={g}>
      <mesh castShadow geometry={box} material={plateM} position={P(0, 0.168, 0)} scale={[0.46 * S, 0.022 * S, 0.4 * S]} raycast={() => null} />
      {Array.from({ length: 40 }, (_, k) => {
        const x = -0.196 + (k % 8) * 0.056, z = -0.15 + Math.floor(k / 8) * 0.075;
        return <mesh key={k} castShadow geometry={cellG} material={k % 2 ? darkMetal : metal} position={P(x, 0.088, z)} scale={[0.023 * S, 0.135 * S, 0.023 * S]} raycast={() => null} />;
      })}
      {Array.from({ length: 13 }, (_, k) => (
        <mesh key={'f' + k} geometry={box} material={finM} renderOrder={1} position={P(0.56, 0.355, -0.15 + k * 0.025)} scale={[0.07 * S, 0.37 * S, 0.0022 * S]} raycast={() => null} />
      ))}
      {[-0.165, 0.165].flatMap((z) => [0.525, 0.595].map((x) => <mesh key={`${x}${z}`} castShadow geometry={box} material={metal} position={P(x, 0.275, z)} scale={[0.008 * S, 0.55 * S, 0.008 * S]} raycast={() => null} />))}
      {[-0.165, 0.165].map((z) => <mesh key={'t' + z} geometry={box} material={metal} position={P(0.56, 0.55, z)} scale={[0.078 * S, 0.008 * S, 0.008 * S]} raycast={() => null} />)}
    </group>
  );
}
export function Props() {
  const { stage } = useStage();
  if (stage.presetId === 'siphon') return <Ridge />;
  if (stage.presetId === 'battery') return <BatteryProps />;
  return null;
}
