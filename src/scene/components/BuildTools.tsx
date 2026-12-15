import { useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '@/ui/store';
import { clickPort, moveTo, placeAt, SNAP, useBuild } from '@/learn/build';
import { useTheme } from '@/design/theme';
import { useStage } from '../ctx';

const portG = new THREE.SphereGeometry(1, 20, 14);
const cursorG = new THREE.RingGeometry(0.16, 0.2, 40);

/** Grid click target, snap cursor and connection ports. Present only while building. */
export function BuildTools() {
  const on = useStore((s) => s.building);
  const tool = useBuild((b) => b.tool);
  const from = useBuild((b) => b.from);
  const { live, stage } = useStage();
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const { camera, gl } = useThree();
  const cur = useRef<THREE.Mesh>(null);
  const ports = useRef<THREE.Group>(null);
  const mats = useMemo(() => ({
    idle: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.3, 1.6), transparent: true, opacity: 0.85, depthTest: false, toneMapped: false }),
    hot: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.4, 0.5), transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }),
  }), []);
  const light = useTheme((s) => s.theme === 'light');
  if (light) { mats.idle.color.setRGB(0.01, 0.26, 0.42); mats.hot.color.setRGB(0.72, 0.2, 0.01); } else { mats.idle.color.setRGB(0.5, 1.3, 1.6); mats.hot.color.setRGB(2.2, 1.4, 0.5); }
  const { S, origin } = live.view;
  const placing = !!tool && tool !== 'connect' && tool !== 'move';
  const toM = (p: THREE.Vector3): [number, number] => [(p.x - stage.x) / S + origin[0], p.z / S + origin[2]];
  useFrame(({ clock }) => {
    ports.current?.children.forEach((c, i) => {
      const n = live.nodePos[i];
      if (!n) return;
      c.position.copy(n);
      c.scale.setScalar(0.1 * (1 + 0.12 * Math.sin(clock.elapsedTime * 4 + i)));
    });
  });
  if (!on || stage.leaving) return null;
  const showPorts = tool === 'connect' || tool === 'move';
  const grab = (id: string) => (ev: ThreeEvent<PointerEvent>) => {
    ev.stopPropagation();
    if (tool === 'connect') { clickPort(id); return; }
    if (controls) controls.enabled = false;
    useBuild.setState({ dragging: true });
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -live.nodePos[live.nIdx(id)].y);
    const ray = new THREE.Raycaster(), hit = new THREE.Vector3();
    const rect = gl.domElement.getBoundingClientRect();
    let at: [number, number] | null = null;
    const move = (m: PointerEvent) => {
      ray.setFromCamera(new THREE.Vector2(((m.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((m.clientY - rect.top) / rect.height) * 2), camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        at = toM(hit);
        if (cur.current) { cur.current.visible = true; cur.current.position.set((Math.round(at[0] / SNAP) * SNAP - origin[0]) * S, 0.02, (Math.round(at[1] / SNAP) * SNAP - origin[2]) * S); }
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (controls) controls.enabled = true;
      useBuild.setState({ dragging: false });
      if (cur.current) cur.current.visible = false;
      if (at) moveTo(id, at[0], at[1]);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  return (
    <group>
      {placing && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}
          onPointerMove={(e) => { if (cur.current) { cur.current.visible = true; const [x, z] = toM(e.point); cur.current.position.set((Math.round(x / SNAP) * SNAP - origin[0]) * S, 0.02, (Math.round(z / SNAP) * SNAP - origin[2]) * S); } }}
          onPointerOut={() => { if (cur.current) cur.current.visible = false; }}
          onClick={(e) => { if (e.delta > 6) return; e.stopPropagation(); placeAt(...toM(e.point)); }}>
          <planeGeometry args={[24, 16]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      <mesh ref={cur} geometry={cursorG} material={mats.idle} rotation={[-Math.PI / 2, 0, 0]} visible={false} scale={1.4} raycast={() => null} renderOrder={22} />
      {showPorts && (
        <group ref={ports}>
          {live.spec.nodes.map((n) => (
            <mesh key={n.id} geometry={portG} material={from === n.id ? mats.hot : mats.idle} renderOrder={22} onPointerDown={grab(n.id)}
              onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = tool === 'move' ? 'grab' : 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
              <mesh geometry={portG} scale={2.4}><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}
