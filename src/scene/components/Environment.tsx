/** The studio: gradient void, soft reflective floor, a grid that shows while building, rim lights, elevation reference. */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, MeshReflectorMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { get, useStore } from '@/ui/store';
import { approach, prefersReduced } from '@/design/easing';
import { SNAP, usesGrid } from '@/learn/build';
import { floorGrid } from '../engine';

const DOME_F = /* glsl */ `
varying vec3 vD; uniform float uTime;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec3 d = normalize(vD);
  vec3 fog = vec3(0.0052, 0.0078, 0.0160), hi = vec3(0.0048, 0.0070, 0.0150);
  vec3 c = mix(fog, hi, smoothstep(0.0, 0.5, d.y));
  float up = smoothstep(0.0, 0.2, d.y);
  // Two slow, wide pools of light stand in for haze.
  float a = exp(-pow(length(d - normalize(vec3(-0.75, 0.16, -0.65))) * 1.7, 2.0));
  float b = exp(-pow(length(d - normalize(vec3(0.85, 0.22, -0.5))) * 1.9, 2.0));
  c += vec3(0.010, 0.026, 0.052) * a * up * (0.9 + 0.1 * sin(uTime * 0.2));
  c += vec3(0.022, 0.010, 0.040) * b * up * (0.9 + 0.1 * cos(uTime * 0.17));
  c += (h(gl_FragCoord.xy) - 0.5) * 0.0016;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;

const GRID_F = /* glsl */ `
varying vec3 vW; uniform vec3 uC; uniform float uCell, uShow;
float line(vec2 p, float w){ vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p); return 1.0 - min(min(g.x, g.y) / w, 1.0); }
void main(){
  float d = length(vW.xz - uC.xz);
  float fade = exp(-pow(d / 8.5, 2.0));
  float g = line(vW.xz / uCell, 1.1) * 0.045 + line(vW.xz / (uCell * 5.0), 1.2) * 0.085;
  vec3 c = vec3(0.30, 0.55, 0.78);
  gl_FragColor = vec4(c, g * fade * uShow + 0.022 * exp(-pow(d / 6.0, 2.0)));
}`;
const W_V = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';

export function Studio({ target }: { target: React.MutableRefObject<THREE.Vector3> }) {
  const tier = useStore((s) => s.tier);
  const S = useStore((s) => s.view.S);
  const scene = useThree((s) => s.scene);
  const dome = useRef<THREE.Mesh>(null), grid = useRef<THREE.Mesh>(null), floor = useRef<THREE.Group>(null), lights = useRef<THREE.Group>(null);
  const domeM = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { uTime: { value: 0 } }, fragmentShader: DOME_F,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  }), []);
  const gridM = useMemo(() => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uC: { value: new THREE.Vector3() }, uCell: { value: 1 }, uShow: { value: 0 } }, vertexShader: W_V, fragmentShader: GRID_F }), []);
  const building = useStore((s) => s.building);
  // Grid cells are a round number of metres at the current scale. While building they match the snap, so parts land on the lines.
  const cell = building ? SNAP * S : S > 10 ? 0.05 * S : S > 4 ? 0.1 * S : S > 1 ? 0.2 * S : 1 * S;
  useEffect(() => { gridM.uniforms.uCell.value = cell; }, [cell, gridM]);
  useEffect(() => { scene.fog = new THREE.FogExp2(new THREE.Color(0.0052, 0.0078, 0.016).getHex(), 0.05); return () => { scene.fog = null; }; }, [scene]);
  useFrame(({ camera, clock }, dt) => {
    floorGrid.shown = approach(floorGrid.shown, get().gridOn || usesGrid() ? 1 : 0, prefersReduced() ? 0.03 : 0.14, Math.min(dt, 0.05));
    gridM.uniforms.uShow.value = floorGrid.shown;
    domeM.uniforms.uTime.value = clock.elapsedTime;
    dome.current?.position.copy(camera.position);
    const t = target.current;
    gridM.uniforms.uC.value.set(t.x, 0, t.z);
    grid.current?.position.set(t.x, 0.004, t.z);
    floor.current?.position.set(t.x, 0, t.z);
    lights.current?.position.set(t.x, 0, t.z);
    // Fog thins as the camera backs off, so a tall screen does not sink the machines into the dark.
    if (scene.fog instanceof THREE.FogExp2) scene.fog.density = 0.6 / Math.max(12, camera.position.distanceTo(t));
  });
  return (
    <>
      <mesh ref={dome} material={domeM} renderOrder={-10} frustumCulled={false} raycast={() => null}><sphereGeometry args={[60, 32, 20]} /></mesh>
      <group ref={floor}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[90, 90]} />
          {tier === 'high' ? (
            <MeshReflectorMaterial resolution={512} blur={[280, 90]} mixBlur={1} mixStrength={5} mirror={0.55} depthScale={0.6} minDepthThreshold={0.3} maxDepthThreshold={1.3} color="#070b15" metalness={0.55} roughness={0.85} />
          ) : (
            <meshStandardMaterial color="#070b15" metalness={0.5} roughness={0.62} />
          )}
        </mesh>
      </group>
      <mesh ref={grid} material={gridM} rotation={[-Math.PI / 2, 0, 0]} renderOrder={0} raycast={() => null}><planeGeometry args={[60, 60]} /></mesh>
      <group ref={lights}>
        <ambientLight intensity={0.5} color="#9fc4ff" />
        <directionalLight position={[4, 9, 6]} intensity={1.6} color="#dbeaff" />
        <directionalLight position={[-8, 4, -6]} intensity={0.7} color="#3aa9ff" />
        <directionalLight position={[8, 5, -6]} intensity={0.6} color="#9a6bff" />
      </group>
      <Environment resolution={128} frames={1}>
        <color attach="background" args={['#223049']} />
        <Lightformer form="rect" intensity={5} color="#e8f4ff" position={[0, 6, 2]} scale={[10, 2.4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={4} color="#7fd4ff" position={[-6, 2.5, -2]} scale={[1.6, 7, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={3} color="#b69cff" position={[6, 2.5, -3]} scale={[1.6, 7, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={2.4} color="#ffffff" position={[3.5, 2.5, 6]} scale={[0.8, 6, 1]} target={[0, 0, 0]} />
      </Environment>
    </>
  );
}
