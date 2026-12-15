/**
 * Darcy friction. Everything is built on phi(Re) = f·Re, which is finite (64) at
 * Re = 0, so the loss is exactly linear in V as V -> 0 and nothing divides by zero.
 */
import { G } from './types';

export const RE_LAM = 2300;
export const RE_TURB = 4000;
const LN10 = Math.LN10;

/** Smoothstep, clamped to 0..1. */
export function smoothstep(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x * x * (3 - 2 * x);
}

/** 0 = laminar, 1 = turbulent. Same C1 blend that the friction factor uses. */
export const turbFrac = (Re: number) => smoothstep((Re - RE_LAM) / (RE_TURB - RE_LAM));

/** Swamee-Jain Darcy friction factor. rr = eps/D. */
export function swameeJain(Re: number, rr: number): number {
  const l = Math.log10(rr / 3.7 + 5.74 / Re ** 0.9);
  return 0.25 / (l * l);
}

/** Result slot of fRe(): avoids allocation in the solver's inner loop. */
export const phiOut = { phi: 64, dphi: 0 };

/** phi = f·Re and d(phi)/dRe, written to phiOut. */
export function fRe(Re: number, rr: number): void {
  if (Re <= RE_LAM) {
    phiOut.phi = 64;
    phiOut.dphi = 0;
    return;
  }
  const p = 5.74 * Math.exp(-0.9 * Math.log(Re));
  const x = rr / 3.7 + p;
  const l = Math.log(x) / LN10;
  const f = 0.25 / (l * l);
  // Re·df/dRe
  const ReDf = (0.5 / (l * l * l)) * (0.9 * p) / (x * LN10);
  const phiT = f * Re;
  const dphiT = f + ReDf;
  if (Re >= RE_TURB) {
    phiOut.phi = phiT;
    phiOut.dphi = dphiT;
    return;
  }
  const u = (Re - RE_LAM) / (RE_TURB - RE_LAM);
  const w = u * u * (3 - 2 * u);
  const dw = (6 * u * (1 - u)) / (RE_TURB - RE_LAM);
  phiOut.phi = 64 + w * (phiT - 64);
  phiOut.dphi = dw * (phiT - 64) + w * dphiT;
}

/** Darcy friction factor. Re is floored at 1e-6 so f stays finite at rest. */
export function frictionFactor(Re: number, rr: number): number {
  const r = Math.max(Re, 1e-6);
  fRe(r, rr);
  return phiOut.phi / r;
}

/** Signed head loss per metre of pipe (m/m) at mean velocity V: f·V|V|/(2gD). */
export function frictionSlope(V: number, D: number, eps: number, rho: number, mu: number): number {
  const nu = mu / rho;
  fRe((Math.abs(V) * D) / nu, eps / D);
  return (phiOut.phi * nu * V) / (2 * G * D * D);
}
