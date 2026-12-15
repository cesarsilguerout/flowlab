/**
 * Light or dark. Follows the device until the switch says otherwise; choosing the device's own setting again
 * goes back to following it. `day` is the uniform every scene shader reads: 0 dark, 1 light.
 */
import { create } from 'zustand';
import { flushSync } from 'react-dom';

export type Theme = 'dark' | 'light';
const KEY = 'flowlab.theme';
const browser = typeof window !== 'undefined' && typeof matchMedia !== 'undefined';
const light = browser ? matchMedia('(prefers-color-scheme: light)') : null;
const device = (): Theme => (light?.matches ? 'light' : 'dark');
function saved(): Theme | null {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : null; } catch { return null; }
}

export const useTheme = create<{ theme: Theme }>()(() => ({ theme: browser ? saved() ?? device() : 'dark' }));
export const themeNow = () => useTheme.getState().theme;
export const day = { value: themeNow() === 'light' ? 1 : 0 };

/** Page colour behind everything; also in index.html, which paints before this file loads. */
const PAGE = { dark: '#07090f', light: '#e9eff5' };
function paintPage(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAGE[t]);
}
function apply(theme: Theme) {
  if (theme === themeNow()) return;
  const go = () => flushSync(() => { day.value = theme === 'light' ? 1 : 0; paintPage(theme); useTheme.setState({ theme }); });
  // The browser cross-fades the two looks where it can, which also covers the frame where shaders recompile.
  if (document.startViewTransition && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const t = document.startViewTransition(go);
    t.ready.catch(() => {}); t.finished.catch(() => {});
  } else go();
}
export function setTheme(theme: Theme) {
  try { if (theme === device()) localStorage.removeItem(KEY); else localStorage.setItem(KEY, theme); } catch { /* storage blocked: the choice lasts for this visit */ }
  apply(theme);
}
if (browser) {
  paintPage(themeNow());
  light!.addEventListener('change', () => { if (!saved()) apply(device()); });
}
