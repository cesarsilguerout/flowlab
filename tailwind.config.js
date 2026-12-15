/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'var(--ink)', mute: 'var(--mute)', faint: 'var(--faint)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)', tint: 'rgb(var(--tint) / <alpha-value>)', pop: 'rgb(var(--pop) / <alpha-value>)', line: 'var(--line)', glass: 'var(--glass)',
        warn: 'var(--warn)', good: 'var(--good)', amber: 'var(--amber)',
      },
      borderRadius: { panel: '16px', ctl: '12px' },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
