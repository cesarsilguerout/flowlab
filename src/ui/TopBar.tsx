import { motion } from 'framer-motion';
import { PRESETS, type PresetId } from '@/presets';
import { loadPreset, reset, setPlaying, setTimeScale } from '@/scene/engine';
import { enterBuild } from '@/learn/build';
import { uiTransition } from '@/design/easing';
import { useStore } from './store';
import { Range, Select, ThemeSwitch } from './controls';
import { Icon } from './icons';

const enter = (delay: number, x = 0, y = 0) => ({ initial: { opacity: 0, x, y }, animate: { opacity: 1, x: 0, y: 0 }, transition: { ...uiTransition(), delay } });

export function TopBar() {
  const id = useStore((s) => s.presetId);
  const playing = useStore((s) => s.playing);
  const ts = useStore((s) => s.timeScale);
  const hint = useStore((s) => s.preset.hint);
  const busy = useStore((s) => !!s.challenge);
  // Centered when there is room. From 1000 to 1219 px it starts beside the layer panel, so it stays clear of the bar on the right.
  return (
    <motion.header {...enter(0.1, 0, -18)} className="pointer-events-none fixed inset-x-0 top-4 z-30 flex flex-col items-center gap-2 px-3 max-[999px]:top-3 max-[1219px]:min-[700px]:items-start min-[1000px]:max-[1219px]:left-[186px] min-[1000px]:max-[1219px]:px-0">
      <div className="glass pointer-events-auto flex items-center gap-1 p-1.5" role="toolbar" aria-label="Simulation">
        <Select<PresetId> label="Preset" value={id} wide={196} options={[...PRESETS.map((p) => ({ id: p.id, label: p.name })), { id: 'build', label: 'Build your own' }]} onChange={(v) => (v === 'build' ? enterBuild() : v !== id && loadPreset(v))} />
        <span className="mx-1 h-6 w-px bg-line" />
        <button type="button" className="ctl !px-[10px] text-ink" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(!playing)}><Icon name={playing ? 'pause' : 'play'} /></button>
        <button type="button" className="ctl !px-[10px]" aria-label="Reset" onClick={reset}><Icon name="reset" /></button>
        <span className="mx-1 h-6 w-px bg-line max-[799px]:hidden" />
        <label className="flex items-center gap-3.5 pl-1.5 pr-3 max-[799px]:hidden">
          <span className="text-mute max-[1219px]:hidden">Time</span>
          <span className="w-[104px] max-[1219px]:w-[60px] max-[849px]:w-[46px]"><Range label="Time scale" value={ts} min={0.1} max={10} step={0.1} log onChange={(v) => setTimeScale(Math.abs(v - 1) < 0.06 ? 1 : v)} valueText={`${ts.toFixed(1)} times`} /></span>
          <span className="num w-[5ch] text-right text-ink">{ts.toFixed(1)}×</span>
        </label>
        {/* Phones hide the corner panel, so the switch lives here. */}
        <ThemeSwitch className="min-[700px]:hidden" />
      </div>
      <motion.p key={id} aria-hidden={busy} initial={{ opacity: 0 }} animate={{ opacity: busy ? 0 : 1 }} transition={{ duration: 0.25, delay: busy ? 0 : 0.4 }} className="m-0 max-w-[min(90vw,560px)] self-center text-center text-[13px] text-mute min-[1000px]:max-[1219px]:self-start min-[1000px]:max-[1219px]:pl-[18px] [text-shadow:0_1px_8px_var(--halo)]">{hint}</motion.p>
    </motion.header>
  );
}
