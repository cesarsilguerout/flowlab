import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { uiTransition } from '@/design/easing';
import { cam, liveNow, loadPreset, resetLevels, setPlaying } from '@/scene/engine';
import { answer, dismissQuestion } from '@/learn/predict';
import { CHALLENGES, type Status } from '@/learn/challenges';
import { watch } from '@/learn/insights';
import { clearAll, exportJson, redo, setTool, undo, useBuild, type Tool } from '@/learn/build';
import { get, setS, useStore } from './store';
import { Select, Toggle } from './controls';
import { useTick } from './Num';
import { addPin } from './ProbeCards';
import { Icon } from './icons';

export function LearnBar() {
  const predict = useStore((s) => s.predict), ch = useStore((s) => s.challenge), n = useStore((s) => s.probes.length);
  return (
    <motion.div initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} transition={{ ...uiTransition(), delay: 0.2 }} className="panel fixed right-4 top-4 z-30 flex items-center gap-0.5 p-1.5 max-[899px]:right-3 max-[899px]:top-3 max-[699px]:hidden">
      <button type="button" className="ctl !px-2.5" disabled={n >= 4} onClick={addPin} aria-label="Add a probe pin"><Icon name="plus" size={16} />Pin</button>
      <Toggle label="Predict mode" on={predict} onChange={(v) => { setS({ predict: v }); if (!v) dismissQuestion(); }}>Predict</Toggle>
      <Select label="Challenge" align="right" value={ch} options={[...CHALLENGES.map((c) => ({ id: c.id, label: c.name })), ...(ch ? [{ id: 'off', label: 'Stop challenge' }] : [])]} onChange={startChallenge} />
    </motion.div>
  );
}
function startChallenge(id: string) {
  if (id === 'off') { setS({ challenge: null }); return; }
  const c = CHALLENGES.find((x) => x.id === id)!;
  if (get().presetId !== c.preset) loadPreset(c.preset); else resetLevels();
  setPlaying(true);
  setS({ challenge: id, toast: null });
}

function ChallengeCard({ id }: { id: string }) {
  const c = CHALLENGES.find((x) => x.id === id)!;
  const [st, setSt] = useState<Status>({ progress: 0, line: '', state: 'run' });
  const [run, setRun] = useState(0);
  const check = useRef(c.make());
  useEffect(() => { check.current = c.make(); setSt({ progress: 0, line: '', state: 'run' }); }, [c, run]);
  const acc = useRef(0);
  useTick((dt) => {
    acc.current += dt;
    if (acc.current < 0.1 || st.state !== 'run') return;
    const l = liveNow();
    if (l?.ready && l.age > 0.6) setSt(check.current(l, get().playing ? acc.current : 0));
    acc.current = 0;
  });
  const R = 17, len = 2 * Math.PI * R;
  const col = st.state === 'win' ? 'var(--good)' : st.state === 'miss' ? 'var(--amber)' : 'var(--accent)';
  return (
    <motion.section initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={uiTransition()} aria-label="Challenge" aria-live="polite"
      className="panel fixed left-1/2 top-[80px] z-20 flex w-[min(440px,calc(100vw-24px))] -translate-x-1/2 items-center gap-3 p-3" style={{ x: '-50%' }}>
      <svg width="42" height="42" viewBox="0 0 42 42" className="shrink-0 -rotate-90" aria-hidden="true">
        <circle cx="21" cy="21" r={R} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="4" />
        <motion.circle cx="21" cy="21" r={R} fill="none" stroke={col} strokeWidth="4" strokeLinecap="round" strokeDasharray={len} initial={{ strokeDashoffset: len }} animate={{ strokeDashoffset: len * (1 - st.progress) }} transition={uiTransition()} />
      </svg>
      <div className="min-w-0 flex-1"><div className="text-ink">{c.goal}</div><div className="num text-[12px]" style={{ color: st.state === 'run' ? 'var(--mute)' : col }}>{st.state === 'win' ? `Done. ${st.line}` : st.line || ' '}</div></div>
      {st.state === 'miss' && <button type="button" className="ctl ctl-solid" onClick={() => { resetLevels(); setRun(run + 1); }}>Retry</button>}
      <button type="button" className="ctl !px-[9px]" aria-label="Close challenge" onClick={() => setS({ challenge: null })}><Icon name="close" size={16} /></button>
    </motion.section>
  );
}

const KEYS = ['1', '2', '3'];
export function LearnLayer() {
  const toast = useStore((s) => s.toast), q = useStore((s) => s.question), ch = useStore((s) => s.challenge), dock = useStore((s) => s.dock), math = useStore((s) => !!s.mathProbe);
  const t = useRef(0);
  useTick((dt) => { t.current += dt; if (t.current > 0.1) { t.current = 0; watch(); } });
  useEffect(() => { if (!toast) return; const h = setTimeout(() => setS({ toast: null }), 14000); return () => clearTimeout(h); }, [toast]);
  useEffect(() => {
    if (!q) return;
    const k = (e: KeyboardEvent) => { const i = KEYS.indexOf(e.key); if (i >= 0) answer(i); if (e.key === 'Escape') dismissQuestion(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [q]);
  const bottom = dock ? 232 : 76;
  return (
    <>
      <AnimatePresence>{ch && <ChallengeCard key={ch} id={ch} />}</AnimatePresence>
      <div className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3 max-[699px]:!bottom-4" style={{ bottom }}>
        <AnimatePresence mode="wait">
          {q ? (
            <motion.section key="q" role="dialog" aria-label="Predict" initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.98 }} transition={uiTransition()} className="panel pointer-events-auto w-[min(480px,100%)] p-4" style={{ background: 'rgba(10,14,24,0.86)' }}>
              <p className="m-0 mb-3 text-[14px] text-ink">{q.ask}</p>
              <div className="grid grid-cols-3 gap-2">
                {q.options.map((o, i) => {
                  const done = q.picked !== null, right = done && i === q.answer, wrong = done && i === q.picked && i !== q.answer;
                  return (
                    <motion.button key={o} type="button" disabled={done} onClick={() => answer(i)} className="ctl !opacity-100 border-0 bg-white/[0.06] text-ink" animate={{ scale: right ? [1, 1.05, 1] : 1, opacity: done && !right && !wrong ? 0.4 : 1 }} transition={{ duration: 0.4 }}
                      style={right ? { background: 'rgba(125,240,184,0.18)', boxShadow: 'inset 0 0 0 1.5px var(--good)' } : wrong ? { background: 'rgba(255,192,105,0.12)', boxShadow: 'inset 0 0 0 1px var(--amber)' } : undefined}>
                      {right && <Icon name="check" size={16} />}{o}
                    </motion.button>
                  );
                })}
              </div>
              <AnimatePresence>
                {q.picked !== null && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} transition={uiTransition()} className="flex items-center gap-3 overflow-hidden">
                    <p className="m-0 flex-1 pt-3 text-mute">{q.why}</p>
                    <button type="button" autoFocus className="ctl ctl-solid mt-3" onClick={dismissQuestion}>Got it</button>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.section>
          ) : toast && !math ? (
            <motion.section key={toast.key} role="status" initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.98 }} transition={uiTransition()} className="panel pointer-events-auto flex w-[min(520px,100%)] items-center gap-2 py-2 pl-4 pr-2" style={{ background: 'rgba(10,14,24,0.8)' }}>
              <p className="m-0 flex-1 text-ink">{toast.text}</p>
              <button type="button" className="ctl ctl-solid" onClick={() => {
                if (toast.layer) setS({ layers: { ...get().layers, [toast.layer]: true } });
                if (toast.edge) cam.focus({ type: 'edge', id: toast.edge }, toast.s); else if (toast.node) cam.focus({ type: 'node', id: toast.node });
                setS({ toast: null });
              }}>Show me</button>
              <button type="button" className="ctl !px-[9px]" aria-label="Dismiss" onClick={() => setS({ toast: null })}><Icon name="close" size={16} /></button>
            </motion.section>
          ) : null}
        </AnimatePresence>
      </div>
    </>
  );
}

const STEPS: { text: string; style: React.CSSProperties }[] = [
  { text: 'Grab the handwheel on the valve and turn it. Drag empty space to orbit.', style: { left: 188, top: '34%' } },
  { text: 'Switch layers here to color pressure, trace speed, or draw the energy lines.', style: { left: 188, top: 24 } },
  { text: 'Drag a pin along any pipe to read it. The Σ button shows the math.', style: { right: 16, top: 76 } },
  { text: 'Hover a chart to light up the matching spot in the scene.', style: { left: '30%', bottom: 232 } },
];
export function Coach() {
  const i = useStore((s) => s.coach);
  useEffect(() => {
    let seen = false;
    try { seen = !!localStorage.getItem('flowlab.coach'); } catch { /* storage blocked: show the marks */ }
    if (new URLSearchParams(location.search).has('nocoach')) seen = true;
    const t = setTimeout(() => { if (!seen && innerWidth >= 900) setS({ coach: 0 }); }, 3800);
    return () => clearTimeout(t);
  }, []);
  const end = () => { try { localStorage.setItem('flowlab.coach', '1'); } catch { /* fine */ } setS({ coach: -1 }); };
  const st = STEPS[i];
  return (
    <AnimatePresence mode="wait">
      {st && (
        <div key={i} className="fixed z-40" style={st.style}>
          <motion.div role="dialog" aria-label={`Tip ${i + 1} of 4`} initial={{ opacity: 0, scale: 0.94, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={uiTransition()} className="panel w-[300px] p-4" style={{ background: 'rgba(10,14,24,0.9)', boxShadow: 'inset 0 0 0 1px rgba(94,225,255,0.35), 0 18px 48px rgba(0,0,0,.45)' }}>
            <p className="m-0 mb-3 text-[14px]">{st.text}</p>
            <div className="flex items-center gap-1">
              <span className="flex gap-1.5">{STEPS.map((_, k) => <i key={k} className="h-1.5 w-1.5 rounded-full" style={{ background: k === i ? 'var(--accent)' : 'rgba(255,255,255,.2)' }} />)}</span>
              <button type="button" className="ctl ml-auto" onClick={end}>Skip</button>
              <button type="button" autoFocus className="ctl ctl-solid" onClick={() => (i === 3 ? end() : setS({ coach: i + 1 }))}>{i === 3 ? 'Start' : 'Next'}</button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

const PARTS: [Exclude<Tool, null>, string, string][] = [
  ['tank', 'Tank', 'tank'], ['reservoir', 'Reservoir', 'reservoir'], ['outlet', 'Outlet', 'outlet'], ['junction', 'Junction', 'node'], ['valve', 'Valve', 'valve'], ['pump', 'Pump', 'pump'],
];
export function BuildBar() {
  const on = useStore((s) => s.building);
  const b = useBuild();
  const sel = useStore((s) => !!s.sel);
  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      if (e.key === 'Escape') useBuild.setState({ tool: null, from: null });
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [on]);
  const status = b.note || (b.tool === 'connect' ? (b.from ? 'Now pick the second port.' : 'Pick the first port.') : b.tool === 'move' ? 'Drag a port to move its part.' : b.tool ? 'Click the grid to place it.' : '');
  return (
    <AnimatePresence>
      {on && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={uiTransition()} className={`pointer-events-none fixed top-[112px] z-20 flex flex-col items-center gap-2 max-[899px]:inset-x-0 ${sel ? 'left-[186px] right-[312px]' : 'inset-x-0'}`}>
          <div role="toolbar" aria-label="Build" className="panel scroll pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto p-1.5">
            {PARTS.map(([t, n, ic]) => <button key={t} type="button" aria-pressed={b.tool === t} className="ctl !px-2.5" onClick={() => setTool(t)}><Icon name={ic} size={18} /><span className={sel ? 'sr-only' : 'max-[1279px]:sr-only'}>{n}</span></button>)}
            <span className="mx-1 h-6 w-px shrink-0 bg-line" />
            <button type="button" aria-pressed={b.tool === 'connect'} className="ctl !px-2.5" onClick={() => setTool('connect')}><Icon name="pipe" size={18} />Connect</button>
            <button type="button" aria-pressed={b.tool === 'move'} className="ctl !px-2.5" onClick={() => setTool('move')}><Icon name="move" size={18} />Move</button>
            <span className="mx-1 h-6 w-px shrink-0 bg-line" />
            <button type="button" className="ctl !px-[10px]" aria-label="Undo" disabled={!b.past.length} onClick={undo}><Icon name="undo" size={18} /></button>
            <button type="button" className="ctl !px-[10px]" aria-label="Redo" disabled={!b.future.length} onClick={redo}><Icon name="redo" size={18} /></button>
            <button type="button" className="ctl !px-[10px]" aria-label="Clear all" onClick={clearAll}><Icon name="trash" size={18} /></button>
            <button type="button" className="ctl !px-[10px]" aria-label="Export JSON" onClick={exportJson}><Icon name="save" size={18} /></button>
          </div>
          <span role="status" className="min-h-[20px] text-mute [text-shadow:0_1px_8px_#07090f]">{status}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
