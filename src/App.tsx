import { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { Scene } from '@/scene/Scene';
import { loadPreset, select, setPlaying } from '@/scene/engine';
import { PRESETS, type PresetId } from '@/presets';
import { saveBuild } from '@/learn/build';
import { prefersReduced } from '@/design/easing';
import { get, setS, useStore, type Tier } from '@/ui/store';
import { TopBar } from '@/ui/TopBar';
import { LayerChips } from '@/ui/Layers';
import { Inspector } from '@/ui/Inspector';
import { ProbeCards } from '@/ui/ProbeCards';
import { Corner } from '@/ui/Corner';
import { BuildBar, Coach, LearnBar, LearnLayer } from '@/ui/Learn';
import { Labels } from '@/ui/Labels';
import { Dock } from '@/charts/Dock';

export function App() {
  const ready = useStore((s) => s.stageKey > 0);
  useEffect(() => {
    if (get().stageKey) return;
    const q = new URLSearchParams(location.search);
    const tier = q.get('tier') as Tier | null;
    const coarse = matchMedia('(pointer: coarse)').matches;
    if (tier) setS({ tier, particles: tier === 'high' ? 20000 : tier === 'mid' ? 12000 : 5000 });
    else if (coarse) setS({ tier: 'mid', particles: 12000 });
    const p = q.get('preset');
    loadPreset(PRESETS.some((x) => x.id === p) ? (p as PresetId) : 'drain');
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.code === 'Space' && !/BUTTON|INPUT|LI/.test(t.tagName)) { e.preventDefault(); setPlaying(!get().playing); }
      if (e.key === 'Escape') { if (get().mathProbe) setS({ mathProbe: null }); else select(null); }
    };
    window.addEventListener('keydown', k);
    const off = useStore.subscribe((a, b) => { if (a.spec !== b.spec) saveBuild(); });
    return () => { window.removeEventListener('keydown', k); off(); };
  }, []);
  return (
    <MotionConfig reducedMotion={prefersReduced() ? 'always' : 'never'}>
      <h1 className="sr-only">Flowlab, a live fluid mechanics sandbox</h1>
      {ready && <>
        <Scene />
        <Labels />
        <ProbeCards />
        <TopBar />
        <LayerChips />
        <LearnBar />
        <BuildBar />
        <Inspector />
        <Dock />
        <Corner />
        <LearnLayer />
        <Coach />
      </>}
    </MotionConfig>
  );
}
