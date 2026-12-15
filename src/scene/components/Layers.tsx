/** Particle tracers, vectors, gradient chevrons, head ribbons, streamlines, cavitation bubbles. */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { C, E } from '@/solver/types';
import { useStage, revealOf } from '../ctx';
import { BINS } from '../live';
import { HEAD_FRAG, HEAD_VERT, PARTICLE_FRAG, PARTICLE_VERT, STREAM_FRAG, STREAM_VERT } from '../shaders/common';
import { mapLinear } from '@/design/colormaps';
import { clamp, smooth } from '@/design/easing';
import { useStore } from '@/ui/store';
import { day } from '@/design/theme';

export function Particles() {
  const { live, uni } = useStage();
  const count = useStore((s) => s.particles);
  const geo = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    // Shared out by drawn volume, so tracer density is even through the system.
    const vol = live.spec.edges.map((e) => Math.max(e.L * ((e.D1 + e.D2) / 2) ** 2, 1e-9));
    const sum = vol.reduce((a, b) => a + b, 0) || 1;
    const data = new Float32Array(count * 4), rnd = new Float32Array(count * 2);
    let k = 0;
    live.spec.edges.forEach((_, i) => {
      const n = i === vol.length - 1 ? count - k : Math.min(count - k, Math.round(((vol[i] / sum) * 0.75 + 0.25 / vol.length) * count));
      for (let j = 0; j < n; j++, k++) {
        data.set([i, Math.random(), Math.random() * Math.PI * 2, j % BINS], k * 4);
        rnd.set([Math.random(), Math.random()], k * 2);
      }
    });
    g.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4));
    g.setAttribute('aRand', new THREE.InstancedBufferAttribute(rnd, 2));
    g.instanceCount = count;
    return g;
  }, [live, count]);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...uni, uSize: { value: 0.02 }, uReveal: { value: 0 }, uDen: { value: 1 } },
  }), [uni]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    mat.blending = day.value > 0.5 ? THREE.NormalBlending : THREE.AdditiveBlending;
    mat.uniforms.uReveal.value = smooth((live.age - 1.1) / 0.9);
    const r = Math.min(...live.spec.edges.map((e) => live.rOf(Math.min(e.D1, e.D2, e.Dt ?? 1))));
    const size = clamp(r * 0.1, 0.006, 0.02) * Math.pow(20000 / count, 0.2);
    mat.uniforms.uSize.value = size;
    // Keep optical density constant: the same haze whether a system has 2 m or 60 m of pipe.
    let area = 0;
    live.spec.edges.forEach((e, i) => {
      const p = live.pos[i];
      let L = 0;
      for (let k = 24; k < p.length; k += 24) L += Math.hypot(p[k] - p[k - 24], p[k + 1] - p[k - 23], p[k + 2] - p[k - 22]);
      area += L * 2 * live.rOf((e.D1 + e.D2) / 2);
    });
    mat.uniforms.uDen.value = clamp((1.1 * area) / (count * size * size * 2.6), 0.1, 1);
  });
  if (!live.nE) return null;
  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={5} raycast={() => null} />;
}

const arrowG = (() => {
  // Unit arrow along +Z: shaft plus cone, merged by hand.
  const s = new THREE.CylinderGeometry(0.045, 0.045, 0.7, 10).translate(0, 0.35, 0).toNonIndexed();
  const c = new THREE.ConeGeometry(0.13, 0.3, 14).translate(0, 0.85, 0).toNonIndexed();
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal'] as const) {
    const a = s.getAttribute(k).array, b = c.getAttribute(k).array;
    const o = new Float32Array(a.length + b.length);
    o.set(a); o.set(b, a.length);
    g.setAttribute(k, new THREE.BufferAttribute(o, 3));
  }
  return g.rotateX(Math.PI / 2);
})();
const chevG = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(-0.5, 0.5); sh.lineTo(-0.1, 0.5); sh.lineTo(0.5, 0); sh.lineTo(-0.1, -0.5); sh.lineTo(-0.5, -0.5); sh.lineTo(0.06, 0);
  sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false }).translate(0, 0, -0.07).rotateY(-Math.PI / 2);
})();

/** Evenly spaced glyph stations across every pipe, by drawn length. */
function useGlyphs(per: number, cap: number) {
  const { live } = useStage();
  return useMemo(() => {
    const out: { e: number; s: number }[] = [];
    live.spec.edges.forEach((e, i) => {
      if (e.kind === 'valve' || e.kind === 'pump') return;
      const a = live.pos[i];
      let L = 0;
      for (let k = 3; k < a.length; k += 3) L += Math.hypot(a[k] - a[k - 3], a[k + 1] - a[k - 2], a[k + 2] - a[k - 1]);
      const n = clamp(Math.round(L / per), 1, cap);
      for (let k = 0; k < n; k++) out.push({ e: i, s: (k + 0.5) / n });
    });
    return out;
  }, [live, per, cap]);
}

const Z = new THREE.Vector3(0, 0, 1);
export function Vectors() {
  const { live, uni } = useStage();
  const g = useGlyphs(0.75, 18);
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, toneMapped: false }), []);
  const t = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), d: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), c: new THREE.Color() }), []);
  useFrame(() => {
    const im = ref.current;
    if (!im) return;
    const on = uni.uLVec.value as number;
    im.visible = on > 0.005 && live.ready;
    if (!im.visible) return;
    mat.opacity = on * (day.value > 0.5 ? 0.92 : 0.72) * (uni.uFade.value as number);
    g.forEach(({ e, s }, k) => {
      const v = live.at(e, s, C.V);
      const len = (0.06 + 0.82 * Math.min(1, Math.abs(v) / live.vMax)) * on * (Math.abs(v) > 0.002 ? 1 : 0);
      live.posAt(e, s, t.p);
      live.tangentAt(e, s, t.d).multiplyScalar(v < 0 ? -1 : 1);
      t.q.setFromUnitVectors(Z, t.d);
      t.p.addScaledVector(t.d, -len / 2);
      const w = 0.35 + 0.45 * (len / 0.9);
      im.setMatrixAt(k, t.m.compose(t.p, t.q, t.s.set(w, w, Math.max(len, 1e-5))));
      const [r, gg, b] = mapLinear('velocity', 0.62 + 0.38 * Math.min(1, Math.abs(v) / live.vMax));
      im.setColorAt(k, t.c.setRGB(r, gg, b));
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });
  if (!g.length) return null;
  return <instancedMesh ref={ref} args={[arrowG, mat, g.length]} renderOrder={9} frustumCulled={false} raycast={() => null} />;
}

/** Upper row: dP/dx. Lower row: dV/dx. Chevrons point the way the quantity rises; amber up along the flow, cyan down. */
export function Gradients() {
  const { live, uni } = useStage();
  const g = useGlyphs(0.34, 30);
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false }), []);
  const t = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), d: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3(), s: new THREE.Vector3(), c: new THREE.Color(), q: new THREE.Quaternion(), m2: new THREE.Matrix4() }), []);
  useFrame(() => {
    const im = ref.current;
    if (!im) return;
    const on = uni.uLG.value as number;
    im.visible = on > 0.005 && live.ready;
    if (!im.visible) return;
    mat.opacity = on * 0.95 * (uni.uFade.value as number);
    let mp = 100, mv = 0.5;
    g.forEach(({ e, s }) => { mp = Math.max(mp, Math.abs(live.at(e, s, C.dPdx))); mv = Math.max(mv, Math.abs(live.at(e, s, C.dVdx))); });
    g.forEach(({ e, s }, k) => {
      live.posAt(e, s, t.p);
      live.tangentAt(e, s, t.d);
      t.n.set(0, 1, 0).addScaledVector(t.d, -t.d.y);
      if (t.n.lengthSq() < 0.02) t.n.set(1, 0, 0);
      t.n.normalize();
      const r = live.rOf(live.at(e, s, C.D));
      [live.at(e, s, C.dPdx) / mp, live.at(e, s, C.dVdx) / mv].forEach((q, row) => {
        const a = Math.sign(q) * Math.sqrt(Math.abs(q));
        const size = (Math.abs(a) < 0.03 ? 0 : 0.05 + 0.15 * Math.abs(a)) * on + 1e-5;
        const sign = q < 0 ? -1 : 1;
        t.b.copy(t.d).multiplyScalar(sign);
        const side = row ? -1 : 1;
        t.s.crossVectors(t.n, t.b);
        t.m2.makeBasis(t.s, t.n, t.b);
        t.q.setFromRotationMatrix(t.m2);
        t.b.copy(t.p).addScaledVector(t.n, side * (r * 1.12 + 0.13));
        im.setMatrixAt(k * 2 + row, t.m.compose(t.b, t.q, t.s.set(size, size, size)));
        const [x, y, z] = mapLinear('diverging', 0.5 + 0.5 * a);
        im.setColorAt(k * 2 + row, t.c.setRGB(x, y, z));
      });
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });
  if (!g.length) return null;
  return <instancedMesh ref={ref} args={[chevG, mat, g.length * 2]} renderOrder={9} frustumCulled={false} raycast={() => null} />;
}

export function Heads() {
  const { live, uni } = useStage();
  const geo = useMemo(() => {
    const k: number[] = [], v: number[] = [], idx: number[] = [];
    live.spec.edges.forEach((_, e) => {
      const M = 96;
      for (let kind = 0; kind < 3; kind++) {
        const o = v.length;
        for (let i = 0; i < M; i++) for (const side of [0, 1]) { k.push(e, i / (M - 1), side * 2 - 1, kind); v.push(side); }
        for (let i = 0; i < M - 1; i++) { const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v.length * 3), 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 4));
    g.setAttribute('aV', new THREE.Float32BufferAttribute(v, 1));
    g.setIndex(idx);
    return g;
  }, [live]);
  const drops = useMemo(() => {
    const k: number[] = [], v: number[] = [];
    live.spec.edges.forEach((_, e) => { for (const s of [0.02, 0.35, 0.68, 0.98]) for (let j = 0; j < 14; j++) { k.push(e, s, 0, 3, e, s, 0, 3); v.push(j / 14, (j + 1) / 14); } });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v.length * 3), 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 4));
    g.setAttribute('aV', new THREE.Float32BufferAttribute(v, 1));
    return g;
  }, [live]);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: HEAD_VERT, fragmentShader: HEAD_FRAG, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    uniforms: { ...uni, uS: { value: live.view.S }, uHS: { value: live.view.headScale }, uOy: { value: live.view.origin[1] }, uReveal: { value: 1 } },
  }), [uni, live]);
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.visible = (uni.uLH.value as number) > 0.005 && !live.spec.gas;
    mat.uniforms.uReveal.value = smooth(uni.uLH.value as number);
  });
  if (!live.nE) return null;
  return (
    <group ref={ref}>
      <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={10} raycast={() => null} />
      <lineSegments geometry={drops} material={mat} frustumCulled={false} renderOrder={10} raycast={() => null} />
    </group>
  );
}

export function Streamlines() {
  const { live, uni, stage } = useStage();
  const geo = useMemo(() => {
    const k: number[] = [];
    live.spec.edges.forEach((ed, e) => {
      const M = ed.via?.length ? 120 : ed.kind === 'reducer' || ed.kind === 'cdnozzle' ? 40 : 10;
      for (const [rf, n, off] of [[0.35, 6, 0], [0.68, 10, 0.2], [0.96, 14, 0]] as const) for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2 + off;
        for (let i = 0; i < M; i++) k.push(e, i / M, a, rf, e, (i + 1) / M, a, rf);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((k.length / 4) * 3), 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 4));
    return g;
  }, [live]);
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: STREAM_VERT, fragmentShader: STREAM_FRAG, transparent: true, depthWrite: false, uniforms: { ...uni, uDr: { value: new Array<number>(32).fill(0) } } }), [uni]);
  const ref = useRef<THREE.LineSegments>(null);
  useFrame(() => {
    // Lines grow with their pipe while the system assembles.
    live.spec.edges.forEach((e, i) => { mat.uniforms.uDr.value[i] = revealOf(stage, e.id, 0.9); });
    if (ref.current) ref.current.visible = (uni.uLS.value as number) > 0.005 && live.age > 0.2;
  });
  if (!live.nE) return null;
  return <lineSegments ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={5} raycast={() => null} />;
}

const NB = 260;
/** Vapour bubbles. They exist only at stations where absolute pressure is below vapour pressure. */
export function Bubbles() {
  const { live, uni, stage } = useStage();
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 0.5, 0.9), transparent: true, depthWrite: false, toneMapped: false }), []);
  const geo = useMemo(() => new THREE.SphereGeometry(1, 10, 8), []);
  const b = useMemo(() => Array.from({ length: NB }, () => ({ e: 0, s: 0, a: Math.random() * 6.28, r: Math.sqrt(Math.random()), life: Math.random() * 2, max: 0 })), []);
  const t = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), d: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() }), []);
  useFrame((_, dt) => {
    const im = ref.current;
    if (!im || !live.ready) return;
    const pv = uni.uPvap.value as number;
    const spots: [number, number][] = [];
    for (let e = 0; e < live.nE; e++) if (live.e(e, E.minP) < pv && live.e(e, E.dry) < 0.5) for (let k = 0; k < 48; k++) if (live.at(e, k / 47, C.P) < pv) spots.push([e, k / 47]);
    let alive = false;
    mat.opacity = 0.7 * (uni.uFade.value as number);
    if (day.value > 0.5) mat.color.setRGB(0.95, 0.72, 0.86); else mat.color.setRGB(1.1, 0.5, 0.9);
    b.forEach((o, k) => {
      o.life += dt;
      if (o.life > o.max) {
        if (spots.length) { [o.e, o.s] = spots[Math.floor(Math.random() * spots.length)]; o.s += (Math.random() - 0.5) / 47; o.life = 0; o.max = 0.5 + Math.random() * 0.8; } else o.max = 0;
      }
      let size = 0;
      if (o.max > 0) {
        alive = true;
        const v = live.at(o.e, o.s, C.V);
        o.s = clamp(o.s + (v * dt * 0.1) / Math.max(live.e(o.e, E.L), 0.1));
        const R = live.rOf(live.at(o.e, o.s, C.D));
        live.posAt(o.e, o.s, t.p);
        live.tangentAt(o.e, o.s, t.d);
        t.x.set(0, 1, 0).addScaledVector(t.d, -t.d.y);
        if (t.x.lengthSq() < 0.02) t.x.set(1, 0, 0);
        t.x.normalize();
        t.y.crossVectors(t.d, t.x);
        t.p.addScaledVector(t.x, Math.cos(o.a) * o.r * R * 0.8).addScaledVector(t.y, Math.sin(o.a) * o.r * R * 0.8);
        size = R * 0.15 * Math.sin((Math.PI * o.life) / o.max) * (0.5 + o.r);
      }
      im.setMatrixAt(k, t.m.compose(t.p, t.q, t.s.setScalar(Math.max(size, 1e-6))));
    });
    im.visible = alive && revealOf(stage, live.spec.edges[0]?.id ?? '') > 0.5;
    im.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, NB]} frustumCulled={false} renderOrder={6} raycast={() => null} />;
}
