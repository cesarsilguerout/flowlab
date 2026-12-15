/**
 * Close-ups of the glass controls: at rest, hovered, held, and under the accessibility settings. Also measures text contrast on the glass.
 * Usage: node qa/glass.mjs [--url http://localhost:5198]. Screenshots go to qa/out/glass-*.png.
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const i = process.argv.indexOf('--url'), url = i < 0 ? 'http://localhost:5198' : process.argv[i + 1];
mkdirSync('qa/out', { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const logs = [];
const MODES = { plain: [], clear: [['prefers-reduced-transparency', 'reduce']], contrast: [['prefers-contrast', 'more']], still: [['prefers-reduced-motion', 'reduce']], noblur: [], behind: [] };
for (const theme of ['dark', 'light']) for (const [mode, features] of Object.entries(MODES)) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text().slice(0, 200)));
  p.on('pageerror', (e) => logs.push(e.message));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setEmulatedMedia', { features: [['prefers-color-scheme', theme], ...features].map(([name, value]) => ({ name, value })) });
  await p.goto(`${url}/?preset=drain&tier=mid&nocoach`);
  if (mode === 'noblur') await p.addStyleTag({ content: '.panel, .glass { background: rgb(var(--pop) / 0.92) !important; backdrop-filter: none !important; }' });
  await p.waitForTimeout(5000);
  // Zoomed in, so the brightest parts of the scene pass behind the glass.
  if (mode === 'behind') { await p.mouse.move(420, 420); for (let k = 0; k < 14; k++) { await p.mouse.wheel(0, -240); await p.waitForTimeout(60); } await p.waitForTimeout(1500); }
  const shot = (n, clip) => p.screenshot({ path: `qa/out/glass-${theme}-${mode}-${n}.png`, clip });
  await shot('full');
  const bar = await p.getByRole('toolbar', { name: 'Simulation' }).boundingBox();
  const barClip = { x: bar.x - 12, y: bar.y - 12, width: bar.width + 24, height: bar.height + 24 };
  const s = await p.getByRole('slider', { name: 'Time scale' }).boundingBox();
  await p.mouse.move(s.x + s.width / 2, s.y + s.height / 2); await p.mouse.down(); await p.waitForTimeout(600);
  await shot('slider', barClip);
  const held = await p.evaluate(() => { const k = document.querySelector('.rng[data-held] .knob'); return k && { w: k.offsetWidth, h: k.offsetHeight }; });
  await p.mouse.up();
  const play = await p.getByRole('button', { name: 'Pause' }).boundingBox();
  await p.mouse.move(play.x + 20, play.y + 20); await p.mouse.down(); await p.waitForTimeout(500); await shot('press', barClip);
  await p.mouse.move(700, 600); await p.mouse.up();
  for (const [name, n] of [['Predict mode', 'toggle'], ['Light mode', 'theme']]) {
    const r = await p.getByRole('switch', { name }).last().boundingBox();
    const clip = { x: r.x - 40, y: r.y - 14, width: Math.min(r.width + 60, 1440 - r.x + 40), height: r.height + 28 };
    await p.mouse.move(r.x + r.width - 20, r.y + r.height / 2); await p.mouse.down(); await p.waitForTimeout(600); await shot(n, clip);
    await p.mouse.move(700, 600); await p.mouse.up();
  }
  console.log(theme, mode, JSON.stringify(held), 'released:', await p.evaluate(() => !document.querySelector('[data-held]')));
  // Contrast of each label against the lightest and darkest pixel really behind it: the text is hidden, then the same box is read back.
  const boxes = await p.evaluate(() => [...document.querySelectorAll('.glass *')].filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => { const q = document.createRange(); q.selectNodeContents([...e.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())); const r = q.getBoundingClientRect(); return { t: e.textContent.trim().slice(0, 18), c: getComputedStyle(e).color, x: r.x, y: r.y + r.height * 0.2, w: r.width, h: r.height * 0.6 }; }).filter((r) => r.w > 4 && r.x >= 0));
  await p.addStyleTag({ content: '.glass * { color: transparent !important; transition: none !important }' }); await p.waitForTimeout(300);
  const png = (await p.screenshot()).toString('base64');
  const worst = await p.evaluate(async ({ png, boxes }) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob());
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const lum = (v) => v.map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
    return boxes.map((b) => {
      const [r, gg, bl, a = 1] = b.c.match(/[\d.]+/g).map(Number), d = g.getImageData(b.x * 2, b.y * 2, b.w * 2, b.h * 2).data;
      let m = 99;
      for (let i = 0; i < d.length; i += 4) { const bg = [d[i], d[i + 1], d[i + 2]], l = lum(bg), f = lum([r, gg, bl].map((x, k) => x * a + bg[k] * (1 - a))); m = Math.min(m, (Math.max(l, f) + 0.05) / (Math.min(l, f) + 0.05)); }
      return [b.t, +m.toFixed(1)];
    }).sort((x, y) => x[1] - y[1]).slice(0, 4);
  }, { png, boxes });
  console.log('  lowest contrast', JSON.stringify(worst));
  await ctx.close();
}
console.log('console:', JSON.stringify([...new Set(logs)]));
await b.close();
