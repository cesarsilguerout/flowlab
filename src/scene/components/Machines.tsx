/** Valves and pumps: the parts you can grab. */
import { useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { C, E, type EdgeSpec } from '@/solver/types';
import { accentMat, darkMetal, glassMaterial, metal, revealOf, steel, useStage, withS } from '../ctx';
import { current, select, pick, tools } from '../engine';
import { get, setS } from '@/ui/store';
import { clamp } from '@/design/easing';
import type { Prop } from '@/presets/edit';
import { beginChange, change, endChange } from '@/learn/predict';

/** Drag to turn. One full turn of the pointer around the hub equals `perTurn` of the value. */
function useTurn(id: string, prop: Prop, min: number, max: number, perTurn: number) {
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  return (ev: ThreeEvent<PointerEvent>) => {
    ev.stopPropagation();
    if (controls) controls.enabled = false;
    const h3 = ev.eventObject.getWorldPosition(new THREE.Vector3()).project(camera);
    const r = gl.domElement.getBoundingClientRect();
    const hub = { x: r.left + ((h3.x + 1) / 2) * r.width, y: r.top + ((1 - h3.y) / 2) * r.height };
    const ang = (x: number, y: number) => Math.atan2(y - hub.y, x - hub.x);
    let a = ang(ev.clientX, ev.clientY), v = current(id, prop), moved = false, lx = ev.clientX;
    beginChange(id, prop);
    document.body.style.cursor = 'grabbing';
    const move = (m: PointerEvent) => {
      const near = Math.hypot(m.clientX - hub.x, m.clientY - hub.y) < 14;
      const b = ang(m.clientX, m.clientY);
      let da = b - a;
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      a = b;
      // Right at the hub the angle is meaningless, so horizontal travel takes over.
      const turn = near ? (m.clientX - lx) / 160 : da / (2 * Math.PI);
      lx = m.clientX;
      if (Math.abs(turn) > 1e-4) moved = true;
      v = clamp(v + turn * perTurn, min, max);
      change(id, prop, v);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (controls) controls.enabled = true;
      document.body.style.cursor = '';
      if (moved) endChange(id, prop, v); else if (!tools.claim({ type: 'edge', id })) select({ type: 'edge', id });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
}
const hoverProps = (id: string) => ({
  onPointerOver: (ev: ThreeEvent<PointerEvent>) => { ev.stopPropagation(); setS({ hover: { type: 'edge', id } }); document.body.style.cursor = 'grab'; },
  onPointerOut: () => { if (get().hover?.id === id) setS({ hover: null }); document.body.style.cursor = ''; },
});

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
/** Places a group at the middle of an edge with local +X along the flow and +Y up. Local unit = pipe radius. */
function usePlaced(i: number, id: string) {
  const { live, stage } = useStage();
  const ref = useRef<THREE.Group>(null);
  const t = useMemo(() => ({ p: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4() }), []);
  useFrame(() => {
    const g = ref.current;
    if (!g || !live.ready) return;
    live.posAt(i, 0.5, t.p);
    live.tangentAt(i, 0.5, t.x);
    t.z.crossVectors(t.x, Math.abs(t.x.y) > 0.95 ? FWD : UP).normalize();
    t.y.crossVectors(t.z, t.x);
    g.quaternion.setFromRotationMatrix(t.m.makeBasis(t.x, t.y, t.z));
    g.position.copy(t.p);
    const hov = get().hover?.id === id ? 1.05 : 1;
    const r = live.rOf(live.at(i, 0.5, C.D)) * revealOf(stage, id, 0.6) * (1 - live.out);
    const s = Math.max(r * hov * 1.22, 1e-4);
    g.scale.setScalar(g.scale.x === 1 ? s : g.scale.x + (s - g.scale.x) * 0.3);
  });
  return ref;
}

const wheelRim = new THREE.TorusGeometry(1.95, 0.2, 14, 56);
const spoke = new THREE.CylinderGeometry(0.12, 0.12, 3.8, 10);
const stem = new THREE.CylinderGeometry(0.16, 0.16, 1, 14);
const hubG = new THREE.CylinderGeometry(0.34, 0.4, 0.3, 24);
const body = withS(new THREE.SphereGeometry(1.28, 40, 28));
const bonnet = new THREE.CylinderGeometry(0.62, 0.85, 0.7, 32);
const gate = new THREE.CylinderGeometry(0.98, 0.98, 0.14, 40);
const pickWheel = new THREE.CylinderGeometry(2.3, 2.3, 1.3, 20);
const dot = new THREE.SphereGeometry(0.2, 16, 12);

function Valve({ e, i }: { e: EdgeSpec; i: number }) {
  const { live, uni } = useStage();
  const g = usePlaced(i, e.id);
  const wheel = useRef<THREE.Group>(null);
  const disc = useRef<THREE.Mesh>(null);
  const stemRef = useRef<THREE.Mesh>(null);
  const glass = useMemo(() => glassMaterial(0.08, 0.6), []);
  const down = useTurn(e.id, 'opening', 0, 1, 0.5);
  useFrame(() => {
    if (!live.ready) return;
    const o = live.e(i, E.opening);
    const lift = 0.55 + o * 0.75;
    if (wheel.current) { wheel.current.rotation.y = -o * Math.PI * 4; wheel.current.position.y = 2.35 + lift; }
    if (stemRef.current) { stemRef.current.scale.y = 1.5 + lift; stemRef.current.position.y = 1.2 + (1.2 + lift) / 2; }
    // The gate lifts clear of the bore as the valve opens.
    if (disc.current) disc.current.position.y = o * 1.85;
    glass.userData.fade.value = uni.uFade.value;
  });
  return (
    <group ref={g}>
      <mesh castShadow geometry={body} material={glass} scale={[0.92, 1, 1]} renderOrder={6} {...hoverProps(e.id)} onClick={(ev) => pick(ev, { type: 'edge', id: e.id })} />
      <mesh ref={disc} geometry={gate} material={steel} rotation={[0, 0, Math.PI / 2]} raycast={() => null} />
      <mesh castShadow geometry={bonnet} material={metal} position={[0, 1.4, 0]} raycast={() => null} />
      <mesh ref={stemRef} castShadow geometry={stem} material={steel} raycast={() => null} />
      <group ref={wheel}>
        <mesh castShadow geometry={wheelRim} material={metal} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} />
        <mesh geometry={spoke} material={steel} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} />
        <mesh geometry={spoke} material={steel} rotation={[0, 0, Math.PI / 2]} raycast={() => null} />
        <mesh geometry={hubG} material={metal} raycast={() => null} />
        <mesh geometry={dot} material={accentMat} position={[1.95, 0.14, 0]} raycast={() => null} />
        <mesh geometry={pickWheel} onPointerDown={down} {...hoverProps(e.id)}><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
      </group>
    </group>
  );
}

const volute = withS(new THREE.CylinderGeometry(2.5, 2.5, 1.7, 56));
const voluteRing = new THREE.TorusGeometry(2.5, 0.13, 14, 64);
const blade = new THREE.BoxGeometry(1.7, 0.95, 0.1);
const motor = new THREE.CylinderGeometry(1.25, 1.25, 2.4, 40);
const knobG = new THREE.CylinderGeometry(0.95, 1.05, 0.5, 48);
const tick = new THREE.BoxGeometry(0.1, 0.08, 0.62);
const arcG = new THREE.TorusGeometry(1.35, 0.06, 10, 64, Math.PI * 1.5);
const foot = new THREE.BoxGeometry(3.2, 0.3, 2);
const hubCore = new THREE.CylinderGeometry(0.42, 0.42, 1.2, 24);

function Pump({ e, i }: { e: EdgeSpec; i: number }) {
  const { live, uni } = useStage();
  const g = usePlaced(i, e.id);
  const imp = useRef<THREE.Group>(null);
  const knob = useRef<THREE.Group>(null);
  const glass = useMemo(() => glassMaterial(0.09, 0.55), []);
  const down = useTurn(e.id, 'speed', 0, 1.3, 1.3 / 0.75);
  useFrame((_, dt) => {
    if (!live.ready) return;
    const n = live.e(i, E.speed);
    const s = get();
    // Drawn at 1/12 of real RPM so the blades stay readable instead of strobing.
    if (imp.current && s.playing) imp.current.rotation.z -= (((n * (e.rpm ?? 1750)) / 60) * 2 * Math.PI * Math.min(dt, 0.05) * Math.min(s.timeScale, 2)) / 12;
    if (knob.current) knob.current.rotation.y = -(n / 1.3 - 0.5) * Math.PI * 1.5;
    glass.userData.fade.value = uni.uFade.value;
  });
  return (
    <group ref={g}>
      <mesh castShadow geometry={volute} material={glass} rotation={[Math.PI / 2, 0, 0]} renderOrder={6} {...hoverProps(e.id)} onClick={(ev) => pick(ev, { type: 'edge', id: e.id })} />
      <mesh geometry={voluteRing} material={metal} position={[0, 0, 0.85]} raycast={() => null} />
      <mesh geometry={voluteRing} material={metal} position={[0, 0, -0.85]} raycast={() => null} />
      <group ref={imp}>
        {Array.from({ length: 6 }, (_, k) => (
          <group key={k} rotation={[0, 0, (k / 6) * Math.PI * 2]}>
            <mesh geometry={blade} material={steel} position={[1.15, 0, 0]} rotation={[Math.PI / 2, 0.42, 0]} raycast={() => null} />
          </group>
        ))}
        <mesh geometry={hubCore} material={accentMat} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} />
      </group>
      <mesh castShadow geometry={motor} material={darkMetal} position={[0, 0, -2.1]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} />
      <mesh castShadow geometry={foot} material={darkMetal} position={[0, -2.55, -0.5]} raycast={() => null} />
      <group position={[0, 2.95, 0]}>
        <mesh geometry={arcG} material={accentMat} rotation={[-Math.PI / 2, 0, -Math.PI / 4]} position={[0, -0.12, 0]} raycast={() => null} />
        <group ref={knob}>
          <mesh castShadow geometry={knobG} material={metal} onPointerDown={down} {...hoverProps(e.id)} />
          <mesh geometry={tick} material={accentMat} position={[0, 0.27, -0.5]} raycast={() => null} />
        </group>
      </group>
    </group>
  );
}

export function Machines() {
  const { live } = useStage();
  return (
    <group>
      {live.spec.edges.map((e, i) => (e.kind === 'valve' ? <Valve key={e.id} e={e} i={i} /> : e.kind === 'pump' ? <Pump key={e.id} e={e} i={i} /> : null))}
    </group>
  );
}
