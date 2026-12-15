/** Pins DOM elements to points in the 3D world. One loop, no React state. */
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

type Get = (out: THREE.Vector3) => boolean;
type Put = (x: number, y: number, visible: boolean, dt: number) => void;
const items = new Set<{ get: Get; put: Put }>();
type Frame = (camera: THREE.Camera, w: number, h: number) => void;
const frames = new Set<Frame>();

/** For overlays that place several elements from one measurement. Runs once per display frame. */
export function useOverlayFrame(f: Frame) {
  const r = useRef(f);
  r.current = f;
  useEffect(() => {
    const g: Frame = (c, w, h) => r.current(c, w, h);
    frames.add(g);
    return () => { frames.delete(g); };
  }, []);
}

export function useAnchor(get: Get, put: Put) {
  const r = useRef({ get, put });
  r.current.get = get;
  r.current.put = put;
  useEffect(() => {
    const it = { get: (o: THREE.Vector3) => r.current.get(o), put: (x: number, y: number, v: boolean, dt: number) => r.current.put(x, y, v, dt) };
    items.add(it);
    return () => { items.delete(it); };
  }, []);
}
const v = new THREE.Vector3();
export function runOverlay(camera: THREE.Camera, w: number, h: number, dt: number) {
  for (const f of frames) f(camera, w, h);
  for (const it of items) {
    const ok = it.get(v);
    if (!ok) { it.put(0, 0, false, dt); continue; }
    v.project(camera);
    it.put(((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h, v.z < 1, dt);
  }
}
