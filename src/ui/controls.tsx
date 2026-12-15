import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Icon } from './icons';
import { uiTransition } from '@/design/easing';
import { setTheme, useTheme } from '@/design/theme';

export function Range({ value, min, max, step, log, label, valueText, onChange, onStart, onEnd }: {
  value: number; min: number; max: number; step: number; log?: boolean; label: string; valueText?: string;
  onChange: (v: number) => void; onStart?: () => void; onEnd?: (v: number) => void;
}) {
  const f = (v: number) => (log ? Math.log(Math.max(v, min)) : v);
  const a = f(min), b = f(max);
  const x = Math.min(b, Math.max(a, f(value)));
  const last = useRef(value);
  const active = useRef(false);
  const box = useRef<HTMLSpanElement>(null);
  const begin = () => { if (!active.current) { active.current = true; box.current?.setAttribute('data-held', ''); onStart?.(); } };
  const end = () => { clearTimeout(idle.current); if (active.current) { active.current = false; box.current?.removeAttribute('data-held'); onEnd?.(last.current); } };
  // A run of key presses counts as one change, committed once the keys go quiet.
  const idle = useRef<ReturnType<typeof setTimeout>>();
  const keyUp = () => { clearTimeout(idle.current); idle.current = setTimeout(end, 650); };
  return (
    <span ref={box} className="rng" style={{ ['--p' as string]: (x - a) / (b - a || 1) }}>
      <input
        type="range" className="rng-in" aria-label={label} aria-valuetext={valueText} min={a} max={b} step={log ? (b - a) / 200 : step} value={x}
        onPointerDown={begin} onPointerUp={end} onPointerCancel={end} onKeyDown={(e) => { if (/Arrow|Page|Home|End/.test(e.key)) { clearTimeout(idle.current); begin(); } }} onKeyUp={keyUp} onBlur={end}
        onChange={(e) => { const v = Number(e.target.value); last.current = log ? Math.exp(v) : v; onChange(last.current); }}
      />
      <span aria-hidden className="rng-track" />
      <span aria-hidden className="rng-at"><span className="knob"><span className="lens" /></span></span>
    </span>
  );
}

export interface Opt<T extends string> { id: T; label: string; sub?: string }
/** Listbox dropdown with full keyboard support. */
export function Select<T extends string>({ value, options, onChange, label, up, wide, lead, align = 'left' }: {
  value: T | null; options: Opt<T>[]; onChange: (v: T) => void; label: string; up?: boolean; wide?: number; lead?: ReactNode; align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  const show = () => { setCur(Math.max(0, options.findIndex((o) => o.id === value))); setOpen(true); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (!open) { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setCur((c) => Math.min(options.length - 1, c + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setCur((c) => Math.max(0, c - 1)); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(options[cur].id); setOpen(false); }
    if (e.key === 'Tab') setOpen(false);
  };
  const sel = options.find((o) => o.id === value);
  return (
    <div ref={root} className="relative" onKeyDown={key}>
      <button type="button" className="ctl w-full !justify-between text-ink" style={{ minWidth: wide }} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}${sel ? `: ${sel.label}` : ''}`} aria-activedescendant={open ? `${id}-${cur}` : undefined} onClick={() => (open ? setOpen(false) : show())}>
        <span className="flex items-center gap-2 truncate">{lead}<span className="truncate">{sel?.label ?? label}</span></span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={uiTransition()}><Icon name="down" size={16} /></motion.span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox" aria-label={label} initial={{ opacity: 0, y: up ? 6 : -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: up ? 4 : -4, scale: 0.98 }} transition={uiTransition()}
            className={`panel scroll absolute z-50 max-h-[60vh] min-w-full overflow-auto p-1.5 ${up ? 'bottom-full mb-2' : 'top-full mt-2'} ${align === 'right' ? 'right-0' : 'left-0'}`} style={{ background: 'rgb(var(--pop) / 0.94)' }}
          >
            {options.map((o, i) => (
              <li key={o.id} id={`${id}-${i}`} role="option" aria-selected={o.id === value} className="ctl w-full cursor-pointer !justify-start" style={i === cur ? { background: 'rgb(var(--tint) / 0.07)', color: 'var(--ink)' } : undefined}
                onPointerEnter={() => setCur(i)} onClick={() => { onChange(o.id); setOpen(false); }}>
                <span>{o.label}</span>{o.sub && <span className="ml-auto pl-5 text-[12px] text-faint">{o.sub}</span>}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, size = 'md' }: { value: T; options: Opt<T>[]; onChange: (v: T) => void; label: string; size?: 'sm' | 'md' }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="relative flex rounded-ctl bg-tint/[0.04] p-[3px]">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)}
          className={`relative flex-1 whitespace-nowrap rounded-[9px] px-2.5 transition-colors ${size === 'sm' ? 'text-[12px]' : ''} ${o.id === value ? 'text-ink' : 'text-mute hover:text-ink'}`} style={{ minHeight: 'calc(var(--hit) - 6px)' }}>
          {o.id === value && <motion.span layoutId={id} transition={uiTransition()} className="absolute inset-0 rounded-[9px] seg" />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
/** Light or dark. The knob carries the icon of the look that is on. */
export function ThemeSwitch({ className = '' }: { className?: string }) {
  const on = useTheme((s) => s.theme === 'light');
  return (
    <button type="button" role="switch" aria-checked={on} aria-label="Light mode" title={on ? 'Switch to dark mode' : 'Switch to light mode'} onClick={() => setTheme(on ? 'dark' : 'light')} className={`ctl shrink-0 !bg-transparent !px-[4px] !shadow-none hover:!bg-tint/[0.06] ${className}`}>
      <span className="relative h-[24px] w-[42px] rounded-full bg-tint/[0.14]" style={{ ['--on-track' as string]: 'rgb(var(--tint) / 0.14)' }}>
        <motion.span className="absolute top-[2px] h-5 w-5" animate={{ left: on ? 20 : 2 }} transition={uiTransition()} initial={false}><span className="knob"><span className="lens" /><Icon name={on ? 'sun' : 'moon'} size={14} /></span></motion.span>
      </span>
    </button>
  );
}
export function Toggle({ on, onChange, children, label }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="ctl !bg-transparent !shadow-none hover:!bg-tint/[0.06]">
      <span>{children}</span>
      <span className="relative h-[20px] w-[34px] rounded-full transition-colors" style={{ background: 'var(--on-track)', ['--on-track' as string]: on ? 'var(--accent)' : 'rgb(var(--tint) / 0.16)' }}>
        <motion.span className="absolute top-[2px] h-4 w-4" animate={{ left: on ? 16 : 2 }} transition={uiTransition()} initial={false}><span className="knob"><span className="lens" /></span></motion.span>
      </span>
    </button>
  );
}
