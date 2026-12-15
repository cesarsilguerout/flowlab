/**
 * Every look has two versions, chosen by uDay (0 dark, 1 light). The dark one adds light to a black room.
 * The light one works like ink and tinted glass on paper: edges darken, high values deepen, nothing glows.
 */
export const COMMON = /* glsl */ `
uniform float uDay;
uniform sampler2D uSt;
uniform sampler2D uPath;
uniform sampler2D uMap;
uniform float uTime, uPMin, uPMax, uVMax, uRhoMax, uPvap, uFade;
uniform float uLP, uLV, uLVec, uLD, uLG, uLH, uLS;
uniform vec3 uTint;
/** The liquid in a thin layer against white: lighter, with its hue kept. */
vec3 pale(){ return mix(pow(uTint, vec3(0.55)), vec3(1.0), 0.22); }
vec4 stn(float e, float r, float s){
  float x = clamp(s, 0.0, 1.0) * 63.0; float k = min(62.0, floor(x));
  ivec2 p = ivec2(int(k), int(e * 4.0 + r + 0.5));
  return mix(texelFetch(uSt, p, 0), texelFetch(uSt, p + ivec2(1, 0), 0), x - k);
}
vec4 pth(float e, float r, float s){
  float x = clamp(s, 0.0, 1.0) * 255.0; float k = min(254.0, floor(x));
  ivec2 p = ivec2(int(k), int(e * 4.0 + r + 0.5));
  return mix(texelFetch(uPath, p, 0), texelFetch(uPath, p + ivec2(1, 0), 0), x - k);
}
vec3 cmap(float row, float t){ return texture(uMap, vec2(clamp(t, 0.002, 0.998), (row + 0.5) / 3.0)).rgb; }
float pNorm(float p){ return clamp((p - uPMin) / max(uPMax - uPMin, 1.0), 0.0, 1.0); }
float hash(float n){ return fract(sin(n) * 43758.5453123); }
float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
`;

export const TUBE_VERT = /* glsl */ `
${COMMON}
attribute float aS;
uniform float uE, uInflate;
varying float vS; varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main(){
  vS = aS;
  float r = pth(uE, 0.0, aS).w;
  vec3 p = position + normal * r * uInflate;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vW = p;
  gl_Position = projectionMatrix * mv;
}`;

/** The fluid inside a pipe, coloured by the selected scalar field. */
export const FILL_FRAG = /* glsl */ `
${COMMON}
uniform float uE, uDraw, uDry;
varying float vS; varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main(){
  if (vS > uDraw) discard;
  vec4 a = stn(uE, 0.0, vS);
  float rho = stn(uE, 1.0, vS).x;
  float t = pNorm(a.z);
  float face = abs(dot(normalize(vN), normalize(vV)));
  vec3 plain = uTint * (0.20 + 0.16 * face);
  vec3 press = cmap(0.0, t) * (0.95 + 0.35 * t) * (0.72 + 0.4 * face);
  float dens = clamp(rho / uRhoMax, 0.0, 1.0);
  vec3 densC = mix(vec3(0.05, 0.08, 0.14), uTint * 1.15, dens) * (0.5 + 0.5 * face);
  if (uDay > 0.5) {
    plain = mix(uTint * 0.42, mix(uTint, pale(), 0.55), face);
    press = cmap(0.0, t) * (0.84 + 0.24 * face);
    densC = mix(vec3(0.86, 0.9, 0.94), uTint * 0.55, dens) * (0.7 + 0.32 * face);
  }
  vec3 col = mix(plain, densC, uLD);
  // By day both layers together keep the pressure hue and let thin gas fade toward the paper.
  col = mix(col, uDay > 0.5 ? mix(press, vec3(0.9, 0.93, 0.96), 0.4 * uLD * (1.0 - dens)) : press, uLP * (1.0 - 0.35 * uLD * (1.0 - uDay)));
  float alpha = mix(mix(0.42, 0.62, uDay), 0.9, max(uLP, uLD * dens)) + 0.07 * uDay * uLP;
  alpha = mix(alpha, alpha * 0.6, uLV * 0.7 * (1.0 - uLP));
  col = mix(col * (1.0 - 0.45 * uLVec), mix(col, vec3(0.9, 0.94, 0.97), 0.4 * uLVec), uDay);
  float tip = smoothstep(0.05, 0.0, uDraw - vS) * step(uDraw, 0.999);
  col = mix(col + vec3(0.37, 0.88, 1.0) * tip * 1.6, mix(col, vec3(0.0, 0.2, 0.36), tip), uDay);
  if (a.z < uPvap) {
    float pulse = 0.5 + 0.5 * sin(uTime * 5.0);
    float foam = noise(vec2(vS * 160.0 - uTime * 5.0, atan(vN.y, vN.x) * 4.0));
    col = mix(col, mix(vec3(1.0, 0.16, 0.66) * (0.8 + 0.6 * pulse), mix(vec3(0.62, 0.02, 0.3), vec3(0.95, 0.5, 0.76), 0.2 * pulse + 0.35 * foam), uDay), 0.55 + 0.3 * foam);
  }
  alpha *= (1.0 - uDry) * uFade;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

/** Soft shell used for hover, selection and the cavitation halo. */
export const SHELL_FRAG = /* glsl */ `
${COMMON}
uniform float uE, uSel, uHover, uPulse, uDraw, uDry;
varying float vS; varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main(){
  if (vS > uDraw) discard;
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6);
  float P = stn(uE, 0.0, vS).z;
  float cav = smoothstep(0.0, 1500.0, uPvap - P) * (1.0 - uDry);
  float ring = exp(-pow((vS - uPulse) * 9.0, 2.0)) * uSel;
  vec3 col = vec3(0.37, 0.88, 1.0) * (rim * (uHover * 0.5 + uSel * 0.75) + ring * 0.8);
  float a = rim * (uHover * 0.4 + uSel * 0.6) + ring * 0.35;
  float pulse = 0.65 + 0.35 * sin(uTime * 5.0);
  col += vec3(1.0, 0.18, 0.68) * cav * pulse * 1.3;
  a += cav * pulse * (0.16 + rim * 0.4);
  if (uDay > 0.5) {
    // Blended normally here, so colour and strength are separate.
    a = clamp(rim * (uHover * 0.6 + uSel * 1.1) + ring * 0.6, 0.0, 0.9);
    float c = cav * pulse * (0.12 + rim * 0.6);
    col = mix(vec3(0.0, 0.2, 0.36), vec3(0.62, 0.02, 0.3), c / max(a + c, 1e-3));
    a = min(a + c, 0.9);
  }
  a *= uFade;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}`;

/** Tracers. Phase is a mass fraction, so spacing and speed obey continuity without any per-particle CPU work. */
export const PARTICLE_VERT = /* glsl */ `
${COMMON}
attribute vec4 aData;  // pipe, phase, angle, bin
attribute vec2 aRand;
uniform float uSize, uReveal, uDen;
varying vec2 vUv; varying vec3 vC; varying float vA;
void main(){
  float e = aData.x;
  float ph = fract(aData.y + texelFetch(uPath, ivec2(int(aData.w + 0.5), int(e * 4.0 + 3.5)), 0).r);
  float s = pth(e, 1.0, ph).w;
  vec4 c = pth(e, 0.0, s);
  vec3 N = pth(e, 1.0, s).xyz, B = pth(e, 2.0, s).xyz;
  vec4 a = stn(e, 0.0, s);
  vec4 b = stn(e, 1.0, s);
  float r = sqrt((aData.w + aRand.x) / 16.0);
  float prof = mix(2.0 * (1.0 - r * r), 1.2245 * pow(max(1.0 - r, 0.0), 1.0 / 7.0), clamp(b.z, 0.0, 1.0));
  float ang = aData.z;
  vec3 p = c.xyz + (N * cos(ang) + B * sin(ang)) * c.w * 0.8 * r;
  vec3 ahead = pth(e, 0.0, s + 0.008).xyz, behind = pth(e, 0.0, s - 0.008).xyz;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec3 td = (modelViewMatrix * vec4(normalize(ahead - behind + 1e-5), 0.0)).xyz;
  float sp = abs(a.w) * prof;
  float q = clamp(sp / uVMax, 0.0, 1.0);
  vec2 dir = normalize(td.xy + vec2(1e-5, 0.0));
  float fore = length(td.xy);
  float w = uSize * (0.75 + 0.5 * aRand.y);
  float l = w * (1.0 + 5.0 * q * fore);
  vec2 corner = position.xy;
  mv.xy += dir * corner.x * l + vec2(-dir.y, dir.x) * corner.y * w;
  mv.z += 0.004;
  vUv = corner;
  vC = cmap(1.0, 0.1 + 0.9 * q) * mix(0.8 + 0.9 * q, 1.0, uDay);
  float moving = smoothstep(0.0, 0.01, q);
  vA = (0.4 + 0.5 * q) * mix(0.35, 1.0, moving) * uFade * uReveal * uDen * (0.35 + 1.3 * aRand.y * aRand.y);
  vA *= smoothstep(0.0, 0.012, s) * smoothstep(1.0, 0.988, s) * 0.5 + 0.5;
  float show = max(uLV, uLD * 0.75) * (1.0 - 0.5 * uLP);
  vA *= show;
  // Dark ink covers where light would add up, so it needs more strength to read the same.
  vA = mix(vA, min(vA * 1.35, 0.85), uDay);
  if (a.w == 0.0) vA *= 0.6;
  gl_Position = projectionMatrix * mv;
  if (vA < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const PARTICLE_FRAG = /* glsl */ `
varying vec2 vUv; varying vec3 vC; varying float vA;
void main(){
  float d = length(vUv * 2.0);
  float a = smoothstep(1.0, 0.25, d) * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vC, a);
}`;

/** Water volume seen through a vessel wall. Pressure grows with depth, straight from hydrostatics. */
export const WATER_VERT = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec3 vV;
uniform vec3 uScale;
void main(){
  vP = position * uScale;
  vec4 mv = modelViewMatrix * vec4(vP, 1.0);
  vN = normalize(normalMatrix * normalize(normal / uScale)); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
export const WATER_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uScale; uniform float uRhoG, uS, uAct;
varying vec3 vP; varying vec3 vN; varying vec3 vV;
void main(){
  float depth = max(uScale.y * 0.5 - vP.y, 0.0);
  float P = uRhoG * depth / uS;
  float face = abs(dot(normalize(vN), normalize(vV)));
  float k = clamp(depth / max(uScale.y, 0.2), 0.0, 1.0);
  vec3 water = mix(uTint * 0.55, uTint * 0.12, k);
  float t = pNorm(P);
  vec3 press = cmap(0.0, t) * (0.34 + 0.4 * t);
  vec3 col = mix(water, press, uLP * 0.88);
  float c = noise(vP.xz * 3.0 + vec2(uTime * 0.25, vP.y * 1.6 - uTime * (0.2 + uAct)));
  col *= 0.92 + 0.16 * c;
  float fres = pow(1.0 - face, 2.6);
  col += mix(uTint, vec3(0.7, 0.9, 1.0), 0.5) * fres * 0.28;
  float line = exp(-depth * 30.0);
  col += vec3(0.65, 0.92, 1.0) * line * 0.5;
  float alpha = 0.6 + 0.25 * fres;
  if (uDay > 0.5) {
    water = mix(pale(), uTint * 0.75, k);
    press = cmap(0.0, t) * (0.9 + 0.1 * face);
    col = mix(water, press, uLP * 0.94) * (0.98 + 0.08 * c);
    col = mix(col, uTint * 0.3, fres * 0.5);
    col = mix(col, vec3(1.0), line * 0.4);
    alpha = mix(0.58 + 0.2 * k, 0.93, uLP) + 0.15 * fres;
  }
  gl_FragColor = vec4(col, alpha * uFade);
}`;
export const SURFACE_VERT = /* glsl */ `
${COMMON}
uniform vec3 uScale; uniform float uAct, uVortex, uBox; uniform vec2 uHole, uHit;
varying vec3 vP; varying vec3 vV; varying float vH; varying vec2 vQ;
float wave(vec2 p, float edge){
  float w = sin(p.x * 5.1 + uTime * 1.7) * 0.5 + sin(p.y * 6.3 - uTime * 1.35 + p.x * 2.0) * 0.35 + sin((p.x + p.y) * 10.0 + uTime * 2.6) * 0.16;
  float h = w * (0.008 + 0.028 * uAct);
  float d = length(p - uHit);
  h += sin(d * 16.0 - uTime * 11.0) * exp(-d * 2.2) * 0.05 * uAct;
  h *= edge;
  float r = length(p - uHole);
  h -= uVortex * 0.55 / (1.0 + pow(r / 0.12, 2.0));
  return h;
}
void main(){
  vec2 q = position.xz; vQ = q;
  vec2 p = q * uScale.xz;
  float rr = mix(length(q), max(abs(q.x), abs(q.y)), uBox);
  float edge = 1.0 - smoothstep(0.8, 1.0, rr);
  float h = max(wave(p, edge), -uScale.y + 0.01);
  vP = vec3(p.x, h, p.y); vH = h;
  vec4 mv = modelViewMatrix * vec4(vP, 1.0);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
export const SURFACE_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uScale; uniform float uAct, uVortex; uniform vec2 uHole;
varying vec3 vP; varying vec3 vV; varying float vH; varying vec2 vQ;
void main(){
  vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
  if (n.z < 0.0) n = -n;
  vec3 v = normalize(vV);
  float f = pow(1.0 - abs(dot(n, v)), 3.0);
  vec2 d = vP.xz - uHole; float r = length(d); float a = atan(d.y, d.x);
  float swirl = sin(a * 3.0 + 9.0 * log(r + 0.04) + uTime * 6.0) * exp(-r * 3.0) * uVortex;
  vec3 base = mix(uTint * 0.5, cmap(0.0, pNorm(0.0)) * 0.6, uLP * 0.6);
  vec3 sky = vec3(0.62, 0.85, 1.0);
  vec3 col = mix(base, sky, 0.12 + 0.6 * f);
  float spec = pow(max(dot(reflect(-v, n), normalize(vec3(0.3, 0.8, 0.5))), 0.0), 60.0);
  col += sky * spec * 0.9 + sky * swirl * 0.22;
  float alpha = 0.5 + 0.35 * f;
  if (uDay > 0.5) {
    base = mix(pale(), cmap(0.0, pNorm(0.0)), uLP * 0.6);
    col = mix(base, vec3(0.93, 0.97, 1.0), 0.15 + 0.6 * f) * (0.9 + 1.6 * vH);
    col += vec3(1.0) * spec * 0.5 - uTint * max(-swirl, 0.0) * 0.5 + swirl * 0.1;
    alpha = 0.72 + 0.2 * f;
  }
  gl_FragColor = vec4(col, alpha * uFade);
}`;

export const JET_FRAG = /* glsl */ `
${COMMON}
uniform float uOn;
varying vec2 vU; varying vec3 vN; varying vec3 vV;
void main(){
  float face = abs(dot(normalize(vN), normalize(vV)));
  float n = noise(vec2(vU.x * 14.0 - uTime * 9.0, vU.y * 6.0));
  vec3 c = mix(uTint * 0.5, vec3(0.75, 0.94, 1.0), pow(1.0 - face, 1.6) * 0.8 + n * 0.22);
  float a = (0.42 + 0.35 * (1.0 - face) + 0.15 * n) * uOn * uFade;
  if (uDay > 0.5) {
    c = mix(pale(), uTint * 0.4, pow(1.0 - face, 1.5) * 0.85);
    c = mix(c, vec3(1.0), smoothstep(0.62, 0.95, n) * 0.6);
    a = (0.55 + 0.35 * (1.0 - face)) * uOn * uFade;
  }
  a *= 1.0 - smoothstep(0.8, 1.0, vU.x) * 0.35;
  gl_FragColor = vec4(c, a);
}`;
export const JET_VERT = /* glsl */ `
attribute vec2 aU; varying vec2 vU; varying vec3 vN; varying vec3 vV;
void main(){ vU = aU; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;

export const RIPPLE_FRAG = /* glsl */ `
${COMMON}
uniform float uOn; varying vec2 vQ;
void main(){
  float r = length(vQ);
  float w = sin(r * 26.0 - uTime * 9.0) * 0.5 + 0.5;
  float a = pow(w, 3.0) * smoothstep(1.0, 0.15, r) * 0.42 + smoothstep(0.3, 0.0, r) * 0.4;
  gl_FragColor = vec4(mix(mix(uTint, vec3(0.8, 0.95, 1.0), 0.55), uTint * 0.42, uDay), a * mix(1.0, 1.3, uDay) * uOn * uFade);
}`;
export const RIPPLE_VERT = /* glsl */ `varying vec2 vQ; void main(){ vQ = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Head ribbons, curtain and drop lines, all placed from the solved EGL and HGL. */
export const HEAD_VERT = /* glsl */ `
${COMMON}
attribute vec4 aK; // pipe, s, side, kind (0 HGL, 1 EGL, 2 curtain, 3 drop)
attribute float aV;
uniform float uS, uHS, uOy, uReveal;
varying float vKind; varying float vS; varying float vT;
void main(){
  float e = aK.x, s = aK.y;
  vec4 c = pth(e, 0.0, s); vec3 B = pth(e, 2.0, s).xyz;
  float z = stn(e, 0.0, s).y; vec4 h = stn(e, 2.0, s);
  float egl = (z + (h.z - z) * uHS - uOy) * uS, hgl = (z + (h.w - z) * uHS - uOy) * uS;
  vec3 p = c.xyz;
  if (aK.w < 0.5) { p.y = hgl; p += B * aK.z * 0.075 * mix(0.35, 1.0, smoothstep(0.0, 0.4, uHS)); }
  else if (aK.w < 1.5) { p.y = egl; p += B * aK.z * 0.075 * mix(0.35, 1.0, smoothstep(0.0, 0.4, uHS)); }
  else if (aK.w < 2.5) p.y = mix(hgl, egl, aV);
  else p.y = mix(c.y + c.w, hgl, aV);
  p.y = mix(c.y, p.y, uReveal);
  vKind = aK.w; vS = s; vT = aV;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const HEAD_FRAG = /* glsl */ `
${COMMON}
uniform float uHS;
varying float vKind; varying float vS; varying float vT;
void main(){
  vec3 hg = mix(vec3(0.37, 0.88, 1.0), vec3(0.002, 0.18, 0.33), uDay), eg = mix(vec3(1.0, 0.72, 0.34), vec3(0.4, 0.1, 0.0), uDay);
  vec3 c = vKind < 0.5 ? hg : vKind < 1.5 ? eg : mix(hg, eg, vT);
  float a = vKind < 1.5 ? 0.85 : vKind < 2.5 ? mix(0.14, 0.2, uDay) : mix(0.2, 0.5, uDay) * (0.3 + 0.7 * step(0.5, fract(vT * 14.0)));
  gl_FragColor = vec4(uDay > 0.5 ? c : c * (vKind < 1.5 ? mix(0.6, 1.15, smoothstep(0.0, 0.4, uHS)) : 0.8), a * uLH * uFade);
}`;

export const STREAM_VERT = /* glsl */ `
${COMMON}
attribute vec4 aK; // pipe, s, angle, radius fraction
uniform float uDr[32];
varying float vS; varying float vR; varying float vE; varying float vDr;
void main(){
  vDr = uDr[int(aK.x + 0.5)];
  vec4 c = pth(aK.x, 0.0, aK.y); vec3 N = pth(aK.x, 1.0, aK.y).xyz, B = pth(aK.x, 2.0, aK.y).xyz;
  vec3 p = c.xyz + (N * cos(aK.z) + B * sin(aK.z)) * c.w * 0.82 * aK.w;
  vS = aK.y; vR = aK.w; vE = aK.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const STREAM_FRAG = /* glsl */ `
${COMMON}
varying float vS; varying float vR; varying float vE; varying float vDr;
void main(){
  if (vS > vDr) discard;
  float v = abs(stn(vE, 0.0, vS).w) / uVMax;
  gl_FragColor = vec4(cmap(1.0, 0.35 + 0.65 * v), mix(0.3 + 0.5 * v, 0.4 + 0.5 * v, uDay) * uLS * uFade * smoothstep(0.0, 0.004, v));
}`;
