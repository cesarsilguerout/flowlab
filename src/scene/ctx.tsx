import { createContext, useContext } from 'react';
import * as THREE from 'three';
import type { Stage } from './engine';
import { STAGGER } from './engine';
import { colormapTexture } from '@/design/colormaps';
import { smooth } from '@/design/easing';
import type { Live } from './live';

export interface Uni { [k: string]: THREE.IUniform }
export interface StageCtx { stage: Stage; live: Live; uni: Uni }
export const Ctx = createContext<StageCtx>(null as unknown as StageCtx);
export const useStage = () => useContext(Ctx);

export const makeUni = (live: Live): Uni => ({
  uSt: { value: live.stationTex }, uPath: { value: live.pathTex }, uMap: { value: colormapTexture() },
  uTime: { value: 0 }, uPMin: { value: 0 }, uPMax: { value: 1 }, uVMax: { value: 1 }, uRhoMax: { value: 1 }, uPvap: { value: -1e9 }, uFade: { value: 1 },
  uLP: { value: 0 }, uLV: { value: 0 }, uLVec: { value: 0 }, uLD: { value: 0 }, uLG: { value: 0 }, uLH: { value: 0 }, uLS: { value: 0 },
  uTint: { value: new THREE.Color('#3aa7d8') },
});

/** 0..1 assembly progress of one component. */
export const revealOf = (st: Stage, id: string, dur = 0.75) => smooth((st.live.age - (st.order[id] ?? 0) * STAGGER) / dur);

/** Physical glass with a Fresnel-driven alpha, so rims read as thick glass while the middle stays clear. */
export function glassMaterial(base = 0.07, rim = 0.5, tint = '#bfe6ff') {
  const m = new THREE.MeshPhysicalMaterial({
    color: tint, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.25, specularIntensity: 0.7,
    transparent: true, depthWrite: false, side: THREE.FrontSide,
  });
  m.userData.fade = { value: 1 };
  m.userData.draw = { value: 2 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uGFade = m.userData.fade;
    s.uniforms.uDraw = m.userData.draw;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aS; varying float vGS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGS = aS;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGFade, uDraw; varying float vGS;')
      .replace('#include <clipping_planes_fragment>', 'if (vGS > uDraw) discard;\n#include <clipping_planes_fragment>')
      .replace('#include <opaque_fragment>', `
        float gf = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.4);
        float gl = dot(outgoingLight, vec3(0.33));
        diffuseColor.a = clamp(${base.toFixed(3)} + ${rim.toFixed(3)} * gf + min(gl, 1.2) * 0.35, 0.0, 0.8) * uGFade;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `glass${base}${rim}`;
  return m;
}
/** Plain geometries need an aS attribute for glassMaterial's draw-on clip. */
export function withS<T extends THREE.BufferGeometry>(g: T): T {
  if (!g.getAttribute('aS')) g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
  return g;
}

export const metal = new THREE.MeshStandardMaterial({ color: '#8797b5', metalness: 0.72, roughness: 0.34, envMapIntensity: 2.6 });
export const darkMetal = new THREE.MeshStandardMaterial({ color: '#5b6a86', metalness: 0.6, roughness: 0.42, envMapIntensity: 2 });
export const steel = new THREE.MeshStandardMaterial({ color: '#d3deee', metalness: 0.85, roughness: 0.24, envMapIntensity: 2.6 });
export const accentMat = new THREE.MeshStandardMaterial({ color: '#0a3a46', emissive: '#5ee1ff', emissiveIntensity: 0.9, roughness: 0.4 });
