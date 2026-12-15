import { createContext, useContext } from 'react';
import * as THREE from 'three';
import type { Stage } from './engine';
import { STAGGER } from './engine';
import { colormapTexture } from '@/design/colormaps';
import { smooth } from '@/design/easing';
import type { Live } from './live';
import { day, themeNow, useTheme, type Theme } from '@/design/theme';

export interface Uni { [k: string]: THREE.IUniform }
export interface StageCtx { stage: Stage; live: Live; uni: Uni }
export const Ctx = createContext<StageCtx>(null as unknown as StageCtx);
export const useStage = () => useContext(Ctx);

export const makeUni = (live: Live): Uni => ({
  uSt: { value: live.stationTex }, uPath: { value: live.pathTex }, uMap: { value: colormapTexture() },
  uTime: { value: 0 }, uPMin: { value: 0 }, uPMax: { value: 1 }, uVMax: { value: 1 }, uRhoMax: { value: 1 }, uPvap: { value: -1e9 }, uFade: { value: 1 },
  uLP: { value: 0 }, uLV: { value: 0 }, uLVec: { value: 0 }, uLD: { value: 0 }, uLG: { value: 0 }, uLH: { value: 0 }, uLS: { value: 0 },
  uTint: { value: new THREE.Color('#3aa7d8') }, uDay: day,
});

/** 0..1 assembly progress of one component. */
export const revealOf = (st: Stage, id: string, dur = 0.75) => smooth((st.live.age - (st.order[id] ?? 0) * STAGGER) / dur);

/** Physical glass with a Fresnel-driven alpha, so rims read as thick glass while the middle stays clear.
 * In a dark room glass shows by the light on its rim; in a bright one by the dark line refraction draws there. */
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
    s.uniforms.uDay = day;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aS; varying float vGS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGS = aS;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGFade, uDraw, uDay; varying float vGS;')
      .replace('#include <clipping_planes_fragment>', 'if (vGS > uDraw) discard;\n#include <clipping_planes_fragment>')
      .replace('#include <opaque_fragment>', `
        float gf = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.4);
        float gl = dot(outgoingLight, vec3(0.33));
        diffuseColor.a = clamp(${base.toFixed(3)} + ${rim.toFixed(3)} * gf + min(gl, 1.2) * 0.35, 0.0, 0.8) * uGFade;
        if (uDay > 0.5) {
          float hi = smoothstep(0.35, 1.5, max(gl - dot(totalDiffuse, vec3(0.33)), 0.0));
          outgoingLight = mix(mix(vec3(0.5, 0.66, 0.78), vec3(0.06, 0.15, 0.25), gf), vec3(1.0), hi);
          diffuseColor.a = clamp(${base.toFixed(3)} + ${(rim * 1.35).toFixed(3)} * gf + hi * 0.45, 0.0, 0.85) * min(uGFade, 1.35);
        }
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

/** Shared metals. On a bright set they need darker, less mirror-like finishes to keep their shape. */
const FINISH: Record<Theme, () => void> = {
  dark: () => {
    metal.color.set('#8797b5'); metal.metalness = 0.72; metal.roughness = 0.34; metal.envMapIntensity = 2.6;
    darkMetal.color.set('#5b6a86'); darkMetal.metalness = 0.6; darkMetal.roughness = 0.42; darkMetal.envMapIntensity = 2;
    steel.color.set('#d3deee'); steel.metalness = 0.85; steel.roughness = 0.24; steel.envMapIntensity = 2.6;
    accentMat.color.set('#0a3a46'); accentMat.emissive.set('#5ee1ff'); accentMat.emissiveIntensity = 0.9;
  },
  light: () => {
    metal.color.set('#7d8da4'); metal.metalness = 0.7; metal.roughness = 0.36; metal.envMapIntensity = 1;
    darkMetal.color.set('#46556b'); darkMetal.metalness = 0.5; darkMetal.roughness = 0.45; darkMetal.envMapIntensity = 0.9;
    steel.color.set('#aab7c7'); steel.metalness = 0.8; steel.roughness = 0.28; steel.envMapIntensity = 1;
    accentMat.color.set('#0a86ad'); accentMat.emissive.set('#0a86ad'); accentMat.emissiveIntensity = 0.25;
  },
};
FINISH[themeNow()]();
useTheme.subscribe((s) => FINISH[s.theme]());

/** Liquids on a bright background need deeper colours than in a dark room, above all the pale ones. */
const TINT_DAY: Record<string, string> = { water: '#2b93d8', seawater: '#1f86a0', glycol: '#35a86d', oil: '#c9870f', glycerin: '#c8ab63', mercury: '#8791a0', air: '#86b4d6' };
export const tintOf = (fluid: string, tint: string) => (day.value > 0.5 ? TINT_DAY[fluid] ?? tint : tint);
