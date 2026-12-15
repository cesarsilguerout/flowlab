import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { UnitSys } from '@/design/units';
import { uiTransition } from '@/design/easing';
import { cam, select } from '@/scene/engine';
import { setGrid, setS, useStore } from './store';
import { Segmented, ThemeSwitch } from './controls';
import { Icon } from './icons';

export function Corner() {
  const u = useStore((s) => s.units), abs = useStore((s) => s.abs), grid = useStore((s) => s.gridOn);
  return (
    <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ ...uiTransition(), delay: 0.35 }} className="panel fixed bottom-4 right-4 z-20 flex h-[200px] w-[148px] flex-col justify-between p-2 max-[699px]:hidden">
      <div className="flex gap-1">
        <button type="button" className="ctl min-w-0 flex-1 !px-1" onClick={() => { select(null); cam.fitAll(1100); }}><Icon name="fit" size={18} />Fit all</button>
        <button type="button" className="ctl shrink-0 !px-[11px]" aria-label="Always show the floor grid" title="Always show the floor grid" aria-pressed={grid} onClick={() => setGrid(!grid)}><Icon name="grid" size={18} /></button>
      </div>
      <Segmented<UnitSys> label="Units" value={u} options={[{ id: 'SI', label: 'SI' }, { id: 'US', label: 'US' }]} onChange={(units) => setS({ units })} />
      <Segmented label="Pressure reference" size="sm" value={abs ? 'abs' : 'gauge'} options={[{ id: 'gauge', label: 'Gauge' }, { id: 'abs', label: 'Abs' }]} onChange={(v) => setS({ abs: v === 'abs' })} />
      <div className="flex gap-1"><ModelChip /><ThemeSwitch /></div>
    </motion.div>
  );
}
function ModelChip() {
  const [open, setOpen] = useState(false);
  const gas = useStore((s) => !!s.spec.gas);
  return (
    <div className="relative min-w-0 flex-1">
      <button type="button" className="ctl w-full !px-1" aria-expanded={open} onClick={() => setOpen(!open)} onBlur={() => setOpen(false)}><Icon name="help" size={16} />Model</button>
      <AnimatePresence>
        {open && (
          <motion.p role="status" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={uiTransition()} className="panel absolute bottom-full right-0 m-0 mb-3 w-[260px] p-3 text-[12.5px] text-mute" style={{ background: 'rgb(var(--pop) / 0.95)' }}>
            {gas ? 'Quasi-1D isentropic gas flow with a normal shock where needed. Profiles across the bore are analytic, not CFD.' : '1D pipe-network model, solved live. Profiles across the bore are analytic, not CFD.'}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
