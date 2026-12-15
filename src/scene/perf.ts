/** Rolling frame-time window, read by the quality tier and by the QA script. */
const buf: number[] = [];
export const perf = {
  push(ms: number) { buf.push(ms); if (buf.length > 600) buf.shift(); },
  stats() {
    const s = [...buf].sort((a, b) => a - b);
    const n = s.length || 1;
    return { n: s.length, avg: s.reduce((a, b) => a + b, 0) / n, p95: s[Math.floor(n * 0.95)] ?? 0 };
  },
  clear() { buf.length = 0; },
};
(window as unknown as { __perf: typeof perf }).__perf = perf;
