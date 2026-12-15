import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { C, E, type EdgeSpec } from '@/solver/types';
import { useStage, glassMaterial, revealOf, steel } from '../ctx';
import { FILL_FRAG, SHELL_FRAG, TUBE_VERT } from '../shaders/common';
import { PATHN } from '../layout';
import { get, setS } from '@/ui/store';
import { pick } from '../engine';
import { approach } from '@/design/easing';
import { day } from '@/design/theme';

const R = 22;

/** Grid tube whose vertices are rewritten only when the route or a diameter moves. */
export class TubeGeo extends THREE.BufferGeometry {
  constructor(public rings: number) {
    super();
    const n = rings * (R + 1);
    this.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const s = new Float32Array(n);
    const idx: number[] = [];
    for (let i = 0; i < rings; i++) for (let j = 0; j <= R; j++) {
      s[i * (R + 1) + j] = i / (rings - 1);
      if (i < rings - 1 && j < R) {
        const a = i * (R + 1) + j, b = a + R + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    this.setAttribute('aS', new THREE.BufferAttribute(s, 1));
    this.setIndex(idx);
  }
  /** `tex` is the path atlas, `e` the pipe band. */
  write(tex: Float32Array, e: number) {
    const P = this.getAttribute('position') as THREE.BufferAttribute;
    const N = this.getAttribute('normal') as THREE.BufferAttribute;
    const p = P.array as Float32Array, nn = N.array as Float32Array;
    for (let i = 0; i < this.rings; i++) {
      const k = Math.round((i / (this.rings - 1)) * (PATHN - 1));
      const r0 = (e * 4 * PATHN + k) * 4, r1 = ((e * 4 + 1) * PATHN + k) * 4, r2 = ((e * 4 + 2) * PATHN + k) * 4;
      const r = tex[r0 + 3];
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const o = (i * (R + 1) + j) * 3;
        for (let q = 0; q < 3; q++) {
          const d = tex[r1 + q] * c + tex[r2 + q] * s;
          nn[o + q] = d;
          p[o + q] = tex[r0 + q] + d * r;
        }
      }
    }
    P.needsUpdate = N.needsUpdate = true;
    this.computeBoundingSphere();
    this.computeBoundingBox();
  }
}

function PipeMesh({ e, i }: { e: EdgeSpec; i: number }) {
  const { live, uni, stage } = useStage();
  const geo = useMemo(() => new TubeGeo(e.via?.length ? PATHN : e.kind === 'reducer' || e.kind === 'cdnozzle' ? 64 : 12), [e.via?.length, e.kind]);
  const glass = useMemo(() => glassMaterial(0.05, 0.55), []);
  const fill = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: TUBE_VERT, fragmentShader: FILL_FRAG, transparent: true, depthWrite: false,
    uniforms: { ...uni, uE: { value: i }, uInflate: { value: -0.13 }, uDraw: { value: 0 }, uDry: { value: 0 } },
  }), [uni, i]);
  const shell = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: TUBE_VERT, fragmentShader: SHELL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...uni, uE: { value: i }, uInflate: { value: 0.22 }, uSel: { value: 0 }, uHover: { value: 0 }, uPulse: { value: -1 }, uDraw: { value: 0 }, uDry: { value: 0 } },
  }), [uni, i]);
  const ver = useRef(-1);
  const pulse = useRef(2);
  const wasSel = useRef(false);
  const shellRef = useRef<THREE.Mesh>(null);
  useEffect(() => () => { geo.dispose(); glass.dispose(); fill.dispose(); shell.dispose(); }, [geo, glass, fill, shell]);

  useFrame((_, dt) => {
    if (!live.ready) return;
    if (ver.current !== live.version[i]) { ver.current = live.version[i]; geo.write(live.pathTex.image.data as unknown as Float32Array, i); }
    const d = revealOf(stage, e.id, 0.9);
    const draw = d >= 0.999 ? 2 : d;
    fill.uniforms.uDraw.value = shell.uniforms.uDraw.value = glass.userData.draw.value = draw;
    glass.userData.fade.value = uni.uFade.value;
    const dry = live.e(i, E.dry);
    fill.uniforms.uDry.value = shell.uniforms.uDry.value = dry;
    shell.blending = day.value > 0.5 ? THREE.NormalBlending : THREE.AdditiveBlending;
    const s = get();
    const isSel = s.sel?.id === e.id, isHov = s.hover?.id === e.id;
    if (isSel && !wasSel.current) pulse.current = -0.2;
    wasSel.current = isSel;
    pulse.current += dt * 1.1;
    const u = shell.uniforms;
    u.uSel.value = approach(u.uSel.value, isSel ? 1 : 0, 0.1, dt);
    u.uHover.value = approach(u.uHover.value, isHov ? 1 : 0, 0.07, dt);
    u.uPulse.value = pulse.current;
    if (shellRef.current) shellRef.current.visible = u.uSel.value + u.uHover.value > 0.01 || live.e(i, E.minP) < uni.uPvap.value + 10;
  });

  const on = {
    onPointerOver: (ev: ThreeEvent<PointerEvent>) => { ev.stopPropagation(); if (!stage.leaving) setS({ hover: { type: 'edge', id: e.id } }); document.body.style.cursor = 'pointer'; },
    onPointerOut: () => { if (get().hover?.id === e.id) setS({ hover: null }); document.body.style.cursor = ''; },
    onClick: (ev: ThreeEvent<MouseEvent>) => { if (!stage.leaving) pick(ev, { type: 'edge', id: e.id }); },
  };
  return (
    <group>
      <mesh geometry={geo} material={fill} renderOrder={2} frustumCulled={false} raycast={() => null} />
      <mesh castShadow geometry={geo} material={glass} renderOrder={6} frustumCulled={false} {...on} />
      <mesh ref={shellRef} geometry={geo} material={shell} renderOrder={7} frustumCulled={false} raycast={() => null} />
    </group>
  );
}

/** Thin steel collars where parts meet. */
function Collars() {
  const { live, stage } = useStage();
  const ref = useRef<THREE.InstancedMesh>(null);
  const n = live.nE * 2;
  const geo = useMemo(() => new THREE.TorusGeometry(1, 0.1, 10, 36), []);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), t: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1) }), []);
  useFrame(() => {
    const im = ref.current;
    if (!im || !live.ready) return;
    live.spec.edges.forEach((e, i) => {
      [0, 1].forEach((end) => {
        const rv = revealOf(stage, end ? e.to : e.from, 0.5) * (1 - live.out);
        live.posAt(i, end, tmp.p);
        live.tangentAt(i, end, tmp.t);
        const r = live.rOf(live.at(i, end, C.D)) * 1.05;
        tmp.q.setFromUnitVectors(tmp.z, tmp.t);
        tmp.s.setScalar(Math.max(r * rv, 1e-5));
        im.setMatrixAt(i * 2 + end, tmp.m.compose(tmp.p, tmp.q, tmp.s));
      });
    });
    im.instanceMatrix.needsUpdate = true;
  });
  if (!n) return null;
  return <instancedMesh ref={ref} args={[geo, steel, n]} frustumCulled={false} raycast={() => null} />;
}

export function Pipes() {
  const { live } = useStage();
  return (
    <group>
      {live.spec.edges.map((e, i) => <PipeMesh key={e.id} e={e} i={i} />)}
      <Collars />
    </group>
  );
}
