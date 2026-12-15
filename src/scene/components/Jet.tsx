import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { C, N } from '@/solver/types';
import { revealOf, useStage } from '../ctx';
import { JET_FRAG, JET_VERT, RIPPLE_FRAG, RIPPLE_VERT } from '../shaders/common';
import { approach, clamp } from '@/design/easing';

const G = 9.80665;
const JN = 30, JR = 14;
const disc = new THREE.CircleGeometry(1, 48);

/** A free jet leaving a pipe end. Its path is projectile motion from the solved exit velocity. */
export function Jet({ i, nodeId }: { i: number; nodeId: string }) {
  const { live, uni, stage } = useStage();
  const ni = live.nIdx(nodeId);
  const isTank = live.spec.nodes[ni].kind !== 'outlet';
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const n = JN * (JR + 1);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const u = new Float32Array(n * 2), idx: number[] = [];
    for (let a = 0; a < JN; a++) for (let b = 0; b <= JR; b++) {
      u.set([a / (JN - 1), b / JR], (a * (JR + 1) + b) * 2);
      if (a < JN - 1 && b < JR) { const q = a * (JR + 1) + b, w = q + JR + 1; idx.push(q, q + 1, w, w, q + 1, w + 1); }
    }
    g.setAttribute('aU', new THREE.BufferAttribute(u, 2));
    g.setIndex(idx);
    return g;
  }, []);
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: JET_VERT, fragmentShader: JET_FRAG, transparent: true, depthWrite: false, uniforms: { ...uni, uOn: { value: 0 } } }), [uni]);
  const rip = useMemo(() => new THREE.ShaderMaterial({ vertexShader: RIPPLE_VERT, fragmentShader: RIPPLE_FRAG, transparent: true, depthWrite: false, uniforms: { ...uni, uOn: mat.uniforms.uOn } }), [uni, mat]);
  useEffect(() => () => { geo.dispose(); mat.dispose(); rip.dispose(); }, [geo, mat, rip]);
  const jet = useRef<THREE.Mesh>(null);
  const ripple = useRef<THREE.Mesh>(null);
  const t = useMemo(() => ({ p: new THREE.Vector3(), d: new THREE.Vector3(), q: new THREE.Vector3(), tan: new THREE.Vector3(), b: new THREE.Vector3(), n: new THREE.Vector3() }), []);

  useFrame((_, dt) => {
    if (!live.ready || !jet.current || !ripple.current) return;
    const S = live.view.S;
    const e = live.spec.edges[i];
    const end = e.to === nodeId ? 1 : 0;
    const v = Math.max(live.at(i, end, C.V) * (end ? 1 : -1), 0);
    live.posAt(i, end, t.p);
    live.tangentAt(i, end, t.d).multiplyScalar(end ? 1 : -1);
    const y1 = isTank ? live.nodePos[ni].y + live.n(ni, N.level) * S : 0.01;
    const drop = t.p.y - y1;
    const want = v > 0.02 && drop > 0.02 ? clamp(v / 0.25) * revealOf(stage, e.id, 1.4) : 0;
    const on = approach(mat.uniforms.uOn.value, want, 0.15, dt);
    mat.uniforms.uOn.value = on;
    jet.current.visible = on > 0.004;
    ripple.current.visible = jet.current.visible && !isTank;
    if (!jet.current.visible) return;
    const vx = t.d.x * v, vy = t.d.y * v, vz = t.d.z * v;
    const T = (vy + Math.sqrt(vy * vy + (2 * G * Math.max(drop, 0.001)) / S)) / G;
    const r0 = live.rOf(live.at(i, end, C.D)) * 0.86;
    const P = geo.getAttribute('position') as THREE.BufferAttribute, Nn = geo.getAttribute('normal') as THREE.BufferAttribute;
    const pos = P.array as Float32Array, nor = Nn.array as Float32Array;
    for (let a = 0; a < JN; a++) {
      const x = (a / (JN - 1)) * T;
      t.q.set(t.p.x + vx * x * S, t.p.y + (vy * x - 0.5 * G * x * x) * S, t.p.z + vz * x * S);
      t.tan.set(vx, vy - G * x, vz);
      const sp = t.tan.length() || 1;
      t.tan.divideScalar(sp);
      t.b.set(-t.tan.z, 0, t.tan.x);
      if (t.b.lengthSq() < 1e-4) t.b.set(0, 0, 1);
      t.b.normalize();
      t.n.crossVectors(t.b, t.tan);
      // Continuity: the stream necks down as gravity speeds it up.
      const r = r0 * Math.sqrt(v / Math.max(sp, v));
      for (let b = 0; b <= JR; b++) {
        const an = (b / JR) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an), o = (a * (JR + 1) + b) * 3;
        nor[o] = t.n.x * c + t.b.x * s;
        nor[o + 1] = t.n.y * c + t.b.y * s;
        nor[o + 2] = t.n.z * c + t.b.z * s;
        pos[o] = t.q.x + nor[o] * r; pos[o + 1] = t.q.y + nor[o + 1] * r; pos[o + 2] = t.q.z + nor[o + 2] * r;
      }
    }
    P.needsUpdate = Nn.needsUpdate = true;
    ripple.current.position.set(t.q.x, 0.012, t.q.z);
    ripple.current.scale.setScalar(0.35 + r0 * 3 + Math.min(v, 6) * 0.06);
  });
  return (
    <group>
      <mesh ref={jet} geometry={geo} material={mat} frustumCulled={false} renderOrder={4} raycast={() => null} />
      <mesh ref={ripple} geometry={disc} material={rip} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} raycast={() => null} />
    </group>
  );
}
