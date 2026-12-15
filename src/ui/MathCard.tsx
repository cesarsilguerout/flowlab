import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { C, E, G, HD, PATM } from '@/solver/types';
import { fmtNum, toDisp, unitOf, type Kind, type UnitSys } from '@/design/units';
import { uiTransition } from '@/design/easing';
import { liveNow } from '@/scene/engine';
import { setS, useStore } from './store';
import { useTick } from './Num';
import { Icon } from './icons';

const R_AIR = 287.05;
const UTEX: Record<string, string> = {
  'kPa': '\\text{kPa}', 'psi': '\\text{psi}', 'm/s': '\\text{m/s}', 'ft/s': '\\text{ft/s}', 'm': '\\text{m}', 'ft': '\\text{ft}', 'kg/m³': '\\text{kg/m}^3', 'lbm/ft³': '\\text{lbm/ft}^3',
  'kN/m³': '\\text{kN/m}^3', 'lbf/ft³': '\\text{lbf/ft}^3', 'K': '\\text{K}', '°R': '^\\circ\\text{R}',
};
const num = (v: number, d: number) => fmtNum(v, d).replace('−', '-').replace(/,/g, '{,}');
const q = (v: number, k: Kind, u: UnitSys, d?: number) => `${num(toDisp(v, k, u), d ?? 2)}\\,${UTEX[unitOf(k, u)] ?? `\\text{${unitOf(k, u)}}`}`;

/** Equations for the pin, with live numbers. SI goes through ρg, US through specific weight γ, so no slugs appear. */
function steps(id: string): string[] | null {
  const l = liveNow(), s = useStore.getState();
  const p = s.probes.find((x) => x.id === id);
  const i = p && l ? l.eIdx(p.edge) : -1;
  if (!l?.ready || !p || i < 0) return null;
  const u = s.units, at = (c: number) => l.at(i, p.s, c);
  const V = Math.abs(at(C.V)), P = at(C.P), rho = at(C.rho), D = at(C.D), z = at(C.z), H = at(C.H), Re = at(C.Re);
  if (s.spec.gas) {
    const T = at(C.T), M = at(C.M), a = Math.sqrt(1.4 * R_AIR * T), Pa = P + PATM;
    const Rt = u === 'SI' ? `287\\,\\tfrac{\\text{J}}{\\text{kg·K}}` : `53.35\\,\\tfrac{\\text{ft·lbf}}{\\text{lbm·°R}}`;
    return [
      `a=\\sqrt{\\gamma R T}=\\sqrt{1.4\\cdot ${Rt}\\cdot ${q(T, 'tempK', u, 1)}}=${q(a, 'velocity', u, 1)}`,
      `M=\\dfrac{V}{a}=\\dfrac{${q(V, 'velocity', u, 1)}}{${q(a, 'velocity', u, 1)}}=${num(M, 3)}`,
      `\\rho=\\dfrac{P_{abs}}{RT}=\\dfrac{${q(Pa, 'pressure', u)}}{R\\cdot ${q(T, 'tempK', u, 1)}}=\\boxed{${q(rho, 'density', u, 4)}}`,
    ];
  }
  const Q = Math.abs(l.e(i, E.Q)), g = u === 'SI' ? '9.81\\,\\text{m/s}^2' : '32.17\\,\\text{ft/s}^2';
  const gam = rho * G, mu = l.h(HD.mu);
  const Qt = u === 'SI' ? `${num(Q * 1000, 3)}\\times10^{-3}\\,\\text{m}^3\\!/\\text{s}` : `${num(Q * 35.31467, 4)}\\,\\text{ft}^3\\!/\\text{s}`;
  const Dt = q(D, 'length', u, 4);
  const mt = u === 'SI' ? `${num(mu * 1000, 3)}\\times10^{-3}\\,\\text{Pa·s}` : `${num(mu * 0.671969 * 1000, 3)}\\times10^{-3}\\,\\tfrac{\\text{lbm}}{\\text{ft·s}}`;
  const hv = (V * V) / (2 * G);
  return [
    `V=\\dfrac{4Q}{\\pi D^2}=\\dfrac{4\\,(${Qt})}{\\pi\\,(${Dt})^2}=${q(V, 'velocity', u, 3)}`,
    `Re=\\dfrac{\\rho V D}{\\mu}=\\dfrac{(${q(rho, 'density', u)})(${q(V, 'velocity', u, 3)})(${Dt})}{${mt}}=${num(Re, 0)}`,
    `\\dfrac{V^2}{2g}=\\dfrac{(${q(V, 'velocity', u, 3)})^2}{2\\,(${g})}=${q(hv, 'head', u, 3)}`,
    `P=\\gamma\\Big(H-z-\\dfrac{V^2}{2g}\\Big)=${q(gam, 'gamma', u, 3)}\\,(${num(toDisp(H, 'head', u), 3)}-${num(toDisp(z, 'head', u), 3)}-${num(toDisp(hv, 'head', u), 3)})\\,${UTEX[unitOf('head', u)]}`,
    ...(u === 'US' ? [`P=${num(P / 47.88026, 1)}\\,\\tfrac{\\text{lbf}}{\\text{ft}^2}\\div 144\\,\\tfrac{\\text{in}^2}{\\text{ft}^2}`] : []),
    `P=\\boxed{${q(P, 'pressure', u, 2)}\\ \\text{gauge}}${s.abs ? `\\;=\\;${q(P + PATM, 'pressure', u, 2)}\\ \\text{abs}` : ''}`,
  ];
}

function Eq({ tex }: { tex: string }) {
  const html = useMemo(() => katex.renderToString(tex, { throwOnError: false, strict: false, trust: false }), [tex]);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

export function MathCard() {
  const id = useStore((s) => s.mathProbe);
  const dock = useStore((s) => s.dock);
  const [lines, setLines] = useState<string[] | null>(null);
  const t = useRef(1);
  const shown = useRef('');
  useTick((dt) => {
    t.current += dt;
    if (!id) { if (shown.current) { shown.current = ''; setLines(null); } return; }
    if (t.current < 0.25 && shown.current === id) return;
    t.current = 0;
    shown.current = id;
    setLines(steps(id));
  });
  return (
    <AnimatePresence>
      {id && lines && (
        <motion.section key="math" aria-label={`Math at pin ${id}`} initial={{ opacity: 0, scaleY: 0.6, y: 16 }} animate={{ opacity: 1, scaleY: 1, y: 0 }} exit={{ opacity: 0, scaleY: 0.7, y: 10 }} transition={uiTransition()}
          className="panel scroll pointer-events-auto absolute right-4 z-20 max-h-[calc(100dvh-340px)] w-[min(560px,calc(100vw-32px))] origin-bottom overflow-auto px-4 pb-4 pt-2" style={{ bottom: dock ? 232 : 76 }}>
          <div className="-mr-2 flex items-center justify-between">
            <h2 className="m-0 text-[14px] font-semibold">The math at Pin {id}, live</h2>
            <button type="button" className="ctl !px-[10px]" aria-label="Close math" onClick={() => setS({ mathProbe: null })}><Icon name="close" size={16} /></button>
          </div>
          <div className="grid gap-3 text-[13.5px]">
            {lines.map((l, i) => <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...uiTransition(), delay: 0.06 * i }}><Eq tex={l} /></motion.div>)}
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
