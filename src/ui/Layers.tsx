/** Layer chips. An active chip unfolds its own legend, so a scale is always next to the thing it explains. */
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { LayerId } from '@/presets';
import { mapGradient } from '@/design/colormaps';
import { useTheme } from '@/design/theme';
import { pShown } from '@/design/units';
import { uiTransition } from '@/design/easing';
import { liveNow } from '@/scene/engine';
import { setS, useStore } from './store';
import { Range } from './controls';
import { Num } from './Num';
import { Icon } from './icons';

const LAYERS: [LayerId, string][] = [
  ['pressure', 'Pressure'], ['velocity', 'Velocity'], ['vectors', 'Vectors'], ['density', 'Density'], ['gradients', 'Gradients'], ['heads', 'HGL / EGL'], ['streamlines', 'Streamlines'],
];
const Strip = ({ map }: { map: 'pressure' | 'velocity' }) => <div className="h-[5px] rounded-full" style={{ background: mapGradient(map, useTheme((s) => s.theme)) }} />;
const Bar = ({ map, lo, hi }: { map: 'pressure' | 'velocity'; lo: ReactNode; hi: ReactNode }) => (
  <>
    <Strip map={map} />
    <div className="flex justify-between text-[11px] text-ink">{lo}{hi}</div>
  </>
);

function LegendFor({ id }: { id: LayerId }) {
  const abs = useStore((s) => s.abs), vs = useStore((s) => s.visualSpeed), hs = useStore((s) => s.view.headScale);
  const gas = useStore((s) => !!s.spec.gas);
  if (id === 'pressure') return <Bar map="pressure" lo={<Num unit={false} digits={1} kind="pressure" get={() => pShown(liveNow()?.pMin ?? NaN, abs)} />} hi={<Num digits={1} kind="pressure" get={() => pShown(liveNow()?.pMax ?? NaN, abs)} />} />;
  if (id === 'velocity') {
    const f = (gas ? 0.0035 : 0.35) * vs;
    return (
      <>
        <Bar map="velocity" lo={<span className="num">0</span>} hi={<Num digits={1} kind="velocity" get={() => liveNow()?.vMax ?? NaN} />} />
        <div className="mt-0.5 flex justify-between text-[11px]"><span className="text-mute">Visual speed</span><span className="num">{f < 0.02 ? `1/${Math.round(1 / f)}×` : `${f.toFixed(2)}×`}</span></div>
        <div className="-mb-2 -mt-3"><Range label="Visual speed, display only" log min={0.2} max={4} step={0.1} value={vs} onChange={(x) => setS({ visualSpeed: x })} /></div>
      </>
    );
  }
  if (id === 'density') return <div className="flex justify-between text-[11px]"><span className="text-mute">ρ max</span><Num kind="density" get={() => liveNow()?.rhoMax ?? NaN} digits={gas ? 2 : 0} /></div>;
  if (id === 'gradients') return <div className="text-[11px] text-mute">Top dP, bottom dV<br /><span className="text-amber">rising</span> · <span className="text-accent">falling</span></div>;
  if (id === 'heads') return <div className="text-[11px] text-mute"><span className="text-accent">HGL</span> <span className="text-amber">EGL</span> gap V²/2g{hs !== 1 && <><br />Drawn at ×{hs} height</>}</div>;
  return null;
}

export function LayerChips() {
  const layers = useStore((s) => s.layers);
  const gas = useStore((s) => !!s.spec.gas);
  const dock = useStore((s) => s.dock);
  return (
    <motion.nav initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ ...uiTransition(), delay: 0.25 }} aria-label="Layers"
      className="glass scroll fixed left-4 top-4 z-20 flex w-[158px] flex-col gap-0.5 overflow-y-auto p-1.5 max-[899px]:left-3 max-[899px]:right-3 max-[899px]:top-[98px] max-[899px]:w-auto max-[899px]:flex-row max-[899px]:overflow-x-auto"
      style={{ maxHeight: `calc(100dvh - ${dock ? 240 : 90}px)` }}>
      {LAYERS.filter(([k]) => !(gas && k === 'heads')).map(([k, name]) => (
        <div key={k} className="shrink-0">
          <button type="button" aria-pressed={layers[k]} className="ctl w-full !justify-start !pl-2.5 !pr-3" onClick={() => setS({ layers: { ...layers, [k]: !layers[k] } })}>
            <Icon name={k} size={18} />{name}
          </button>
          <AnimatePresence initial={false}>
            {layers[k] && k !== 'vectors' && k !== 'streamlines' && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={uiTransition()} className="overflow-hidden max-[899px]:hidden">
                <div className="px-2.5 pb-1.5 pt-1.5"><LegendFor id={k} /></div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </motion.nav>
  );
}
