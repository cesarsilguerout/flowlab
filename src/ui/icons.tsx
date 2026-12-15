/** One 20 px stroke icon set, so every glyph shares weight and corner style. */
const P: Record<string, string> = {
  play: 'M6 4.5v11l9-5.5z', pause: 'M7 4.5v11M13 4.5v11', reset: 'M4 10a6 6 0 1 0 2-4.5M4 3.5V7h3.5',
  pressure: 'M3 14a7 7 0 1 1 14 0M10 14l3.5-5', velocity: 'M3 7h9a2.2 2.2 0 1 0-2-3M3 10.5h12.5a2 2 0 1 1-1.8 3M3 14h6.5', vectors: 'M3 10h12m-4-4 4 4-4 4',
  density: 'M5 5h.01M10 5h.01M15 5h.01M5 10h.01M10 10h.01M15 10h.01M5 15h.01M10 15h.01M15 15h.01', gradients: 'M4 5l4 5-4 5M10 5l4 5-4 5',
  heads: 'M3 6l14 3M3 11l14 4M5 6.5v5M15 9v5', streamlines: 'M3 5c5 0 5 3 7 3s2-3 7-3M3 10h14M3 15c5 0 5-3 7-3s2 3 7 3',
  close: 'M5.5 5.5l9 9M14.5 5.5l-9 9', down: 'M5 8l5 5 5-5', up: 'M5 12l5-5 5 5', fit: 'M4 7V4h3M16 7V4h-3M4 13v3h3M16 13v3h-3',
  sun: 'M10 6.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8zM10 2.2v1.6M10 16.2v1.6M2.2 10h1.6M16.2 10h1.6M4.5 4.5l1.1 1.1M14.4 14.4l1.1 1.1M15.5 4.5l-1.1 1.1M5.6 14.4l-1.1 1.1', moon: 'M16 11.6A6.6 6.6 0 0 1 8.4 4a6.6 6.6 0 1 0 7.6 7.6z',
  grid: 'M4 4h12v12H4zM8 4v12M12 4v12M4 8h12M4 12h12',
  plus: 'M10 4v12M4 10h12', math: 'M5 4h9l-5 6 5 6H5', target: 'M10 3v3M10 14v3M3 10h3M14 10h3M10 10h.01', help: 'M7.5 7.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8M10 14.5h.01',
  undo: 'M4 8h8a4 4 0 0 1 0 8H8M4 8l3-3M4 8l3 3', redo: 'M16 8H8a4 4 0 0 0 0 8h4M16 8l-3-3M16 8l-3 3', trash: 'M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6', save: 'M10 4v8m-3-3 3 3 3-3M4 15h12',
  check: 'M4.5 10.5l3.5 3.5 7.5-8', tank: 'M5 4v12h10V4M5 9h10', valve: 'M4 6v8l6-4zM16 6v8l-6-4zM10 10V4M7 4h6', pump: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM8 7l5 3-5 3z',
  pipe: 'M3 7h14M3 13h14', node: 'M10 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', outlet: 'M3 8h7c3 0 5 3 5 8M3 12h5c2 0 3 1 3 4', move: 'M10 3v14M3 10h14M8 5l2-2 2 2M8 15l2 2 2-2', reservoir: 'M3 5v10h14V5M3 9c2 0 2 1 3.5 1S8 9 10 9s2 1 3.5 1S15 9 17 9',
};
export type IconName = keyof typeof P;
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={name === 'density' ? 2.2 : 1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={P[name]} />
    </svg>
  );
}
