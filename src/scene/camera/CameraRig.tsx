import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CameraControls } from '@react-three/drei';
import * as THREE from 'three';
import { cam, liveNow, stageNow } from '../engine';
import { get, useStore } from '@/ui/store';
import { approach, flyEase, prefersReduced } from '@/design/easing';
import { C } from '@/solver/types';

interface Fly { t: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; hop: number }

/** Typical outlet speed, m/s. Only used to leave room for the jet when framing. */
const JET_V = 2.8;

/** Screen area left free by the floating panels, in px. */
function safeRect(w: number, h: number) {
  const s = get();
  const narrow = w < 900;
  return { l: narrow ? 24 : 200, r: w >= 700 && s.sel ? 316 : narrow ? 24 : 120, t: narrow ? 150 : s.building || s.challenge ? 168 : 108, b: w < 700 ? 40 : s.dock ? 262 : 92 };
}

export function CameraRig({ target }: { target: React.MutableRefObject<THREE.Vector3> }) {
  const controls = useRef<CameraControls>(null);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const fly = useRef<Fly | null>(null);
  const idle = useRef(0);
  const off = useRef({ x: 0, y: 0 });
  /** Last automatic framing and the size of the system it was made for. Cleared once the user takes the camera. */
  const auto = useRef<{ run: () => void; sig: number[] } | null>(null);
  const settle = useRef(0);
  const measure = useRef<() => number[]>(() => []);
  const V = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3() }), []);

  useEffect(() => {
    const go = (p1: THREE.Vector3, t1: THREE.Vector3, ms: number) => {
      const c = controls.current;
      if (!c) return;
      const p0 = c.getPosition(new THREE.Vector3()), t0 = c.getTarget(new THREE.Vector3());
      if (ms <= 0 || prefersReduced()) { fly.current = null; void c.setLookAt(p1.x, p1.y, p1.z, t1.x, t1.y, t1.z, false); return; }
      const far = t0.distanceTo(t1);
      fly.current = { t: 0, dur: ms / 1000, p0, p1, t0, t1, hop: far > 12 ? 2.6 : 0 };
    };
    /** Closest distance at which every point fits inside the free part of the screen. */
    const fit = (pts: THREE.Vector3[], dir: THREE.Vector3, pad: number, minD: number) => {
      const { width: w, height: h } = size;
      const sr = safeRect(w, h);
      const box = new THREE.Box3().setFromPoints(pts);
      const ctr = box.getCenter(new THREE.Vector3());
      const z = dir.clone().normalize();
      const x = new THREE.Vector3(0, 1, 0).cross(z).normalize();
      const y = z.clone().cross(x);
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      const hx = tan * (w / h) * ((w - sr.l - sr.r) / w), hy = tan * ((h - sr.t - sr.b) / h);
      let d = minD;
      for (const p of pts) {
        const q = p.clone().sub(ctr);
        const depth = q.dot(z);
        d = Math.max(d, depth + (Math.abs(q.dot(x)) * pad) / hx, depth + (Math.abs(q.dot(y)) * pad) / hy);
      }
      return { pos: ctr.clone().addScaledVector(z, d), tgt: ctr };
    };
    const extent = () => {
      const st = stageNow();
      const pts: THREE.Vector3[] = [];
      if (!st) return pts;
      const { live, x } = st;
      const S = live.view.S;
      live.spec.edges.forEach((_, i) => { for (let s = 0; s <= 1; s += 0.05) pts.push(live.posAt(i, s).clone().add(V.a.set(x, 0, 0))); });
      live.spec.nodes.forEach((n) => {
        const p = live.toScene(n.p);
        p.x += x;
        pts.push(p.clone().setY(0));
        if (n.kind === 'tank' || n.kind === 'reservoir') {
          const r = (n.kind === 'tank' ? Math.sqrt((n.area ?? 0.3) / Math.PI) : Math.sqrt(n.area ?? 0.3) / 2) * S;
          for (const [a, b] of [[r, r], [-r, r], [r, -r], [-r, -r]]) pts.push(new THREE.Vector3(p.x + a, p.y + (n.height ?? 1) * S, p.z + b));
        }
        if (n.kind === 'plenum') for (const s of [1, -1]) pts.push(new THREE.Vector3(p.x - 2.4, p.y + s * 0.6 * (n.height ?? 0.16) * S, p.z));
        // Leave room for the jet.
        if (n.kind === 'outlet' && !live.spec.gas) pts.push(new THREE.Vector3(p.x + JET_V * Math.sqrt((2 * n.p[1]) / 9.81) * S, 0, p.z));
      });
      if (!pts.length) pts.push(new THREE.Vector3(x - 3, 0, 0), new THREE.Vector3(x + 3, 2.5, 0));
      return pts;
    };
    measure.current = () => {
      const b = new THREE.Box3().setFromPoints(extent());
      return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z];
    };
    cam.fitAll = (ms = 1100) => {
      const st = stageNow();
      if (!st) return;
      const f = fit(extent(), new THREE.Vector3(...st.live.view.dir), 1.06, 4);
      go(f.pos, f.tgt, ms);
      auto.current = { run: () => cam.fitAll(1000), sig: measure.current() };
    };
    cam.focus = (sel, s = 0.5) => {
      const st = stageNow(), live = liveNow();
      const c = controls.current;
      if (!st || !live || !c) return;
      const pts: THREE.Vector3[] = [];
      if (sel.type === 'edge') {
        const i = live.eIdx(sel.id);
        if (i < 0) return;
        const r = live.rOf(live.at(i, s, C.D));
        for (let k = 0; k <= 1; k += 0.1) pts.push(live.posAt(i, k).clone());
        pts.push(live.posAt(i, s).clone().add(new THREE.Vector3(0, r * 4, 0)));
      } else {
        const i = live.nIdx(sel.id);
        if (i < 0) return;
        const n = live.spec.nodes[i], p = live.nodePos[i];
        const r = Math.sqrt(n.area ?? 0.05) * 0.6 * live.view.S;
        pts.push(p.clone().add(new THREE.Vector3(-r, 0, 0)), p.clone().add(new THREE.Vector3(r, (n.height ?? 0.3) * live.view.S, 0)));
      }
      pts.forEach((p) => (p.x += st.x));
      const dir = c.getPosition(new THREE.Vector3()).sub(c.getTarget(new THREE.Vector3())).normalize();
      dir.y = Math.max(dir.y, 0.16);
      const all = fit(extent(), dir, 1.06, 4);
      const f = fit(pts, dir, 1.25, 4.6);
      // Never closer than a comfortable framing, never farther than the whole system.
      const dAll = all.pos.distanceTo(all.tgt);
      const d = Math.min(Math.max(f.pos.distanceTo(f.tgt), dAll * (st.live.spec.gas ? 1 : 0.72)), dAll);
      // Keep the neighbours in view: look between the part and the middle of the system.
      const tgt = f.tgt.clone().lerp(all.tgt, Math.min(1, Math.max(0, (d / dAll - 0.55) * 1.6)));
      go(tgt.clone().addScaledVector(dir, d), tgt, 1100);
      auto.current = { run: () => cam.focus(sel, s), sig: measure.current() };
    };
    const px = (q: THREE.Vector3, x: number): [number, number] => {
      const p = q.clone();
      p.x += x;
      p.project(camera);
      return [((p.x + 1) / 2) * size.width, ((1 - p.y) / 2) * size.height];
    };
    cam.screen = (edge, s) => {
      const st = stageNow();
      if (!st) return [0, 0];
      return px(st.live.posAt(st.live.eIdx(edge), s), st.x);
    };
    cam.pose = () => ({ dist: controls.current?.distance ?? 0, turn: controls.current?.azimuthAngle ?? 0 });
    cam.node = (id) => {
      const st = stageNow();
      return st ? px(st.live.nodePos[st.live.nIdx(id)], st.x) : [0, 0];
    };
    const first = !cam.ready;
    cam.ready = true;
    if (first) cam.fitAll(0);
  }, [camera, size, V]);

  const dock = useStore((s) => s.dock);
  const busy = useStore((s) => !!s.challenge);
  useEffect(() => { if (cam.ready && !get().sel) cam.fitAll(900); }, [dock, busy, size.width, size.height]);

  useFrame((_, dtRaw) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(dtRaw, 0.05);
    const f = fly.current;
    if (f) {
      f.t += dt;
      const k = flyEase(f.t / f.dur);
      V.a.lerpVectors(f.p0, f.p1, k);
      V.b.lerpVectors(f.t0, f.t1, k);
      V.a.y += Math.sin(Math.PI * k) * f.hop;
      void c.setLookAt(V.a.x, V.a.y, V.a.z, V.b.x, V.b.y, V.b.z, false);
      if (f.t >= f.dur) fly.current = null;
      idle.current = 0;
    } else {
      idle.current += dt;
      // When an edit moves or stretches the system, reframe it once the edit has settled.
      settle.current += dt;
      if (settle.current > 0.5 && auto.current && !get().ghost && !get().building) {
        settle.current = 0;
        const now = measure.current(), was = auto.current.sig;
        const span = Math.max(now[3] - now[0], now[4] - now[1], 1);
        if (now.some((v, i) => Math.abs(v - was[i]) > span * 0.04)) auto.current.run();
      }
      if (idle.current > 3 && !prefersReduced() && c.enabled) {
        const ramp = Math.min(1, (idle.current - 3) / 3);
        void c.rotate(Math.cos(performance.now() / 9000) * 0.006 * dt * ramp, Math.sin(performance.now() / 7000) * 0.002 * dt * ramp, false);
      }
    }
    // Shift the optical centre into the free part of the screen instead of hiding the scene behind panels.
    const { width: w, height: h } = size;
    const sr = safeRect(w, h);
    off.current.x = approach(off.current.x, (sr.r - sr.l) / 2, 0.22, dt);
    off.current.y = approach(off.current.y, (sr.b - sr.t) / 2, 0.22, dt);
    camera.setViewOffset(w, h, off.current.x, off.current.y, w, h);
    c.getTarget(target.current);
  });

  const stop = () => { fly.current = null; auto.current = null; idle.current = 0; };
  return (
    <CameraControls
      ref={controls} makeDefault smoothTime={0.22} draggingSmoothTime={0.1} minDistance={2.4} maxDistance={40}
      minPolarAngle={0.2} maxPolarAngle={1.53} dollySpeed={0.6} onStart={stop}
    />
  );
}
