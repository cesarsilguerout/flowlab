/**
 * Visual QA. Usage: node qa/shoot.mjs [--url http://localhost:5199] [--presets drain,venturi] [--sizes 1440x900,1280x720]
 *   [--tier high] [--wait 5000] [--reduced] [--transition] [--perf] [--do "js expression"] [--tag name] [--layers a,b] [--theme dark|light]
 * Screenshots go to qa/out. Prints console problems and frame times as JSON.
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const url = arg('url', 'http://localhost:5199');
const presets = String(arg('presets', 'drain,venturi,twotanks,pump,siphon,battery,nozzle')).split(',');
const sizes = String(arg('sizes', '1440x900,1280x720')).split(',').map((s) => s.split('x').map(Number));
const wait = Number(arg('wait', 5000));
const tag = arg('tag', '');
mkdirSync('qa/out', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: !arg('headed', false), args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const report = [];
for (const [w, h] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: arg('reduced', false) ? 'reduce' : 'no-preference', hasTouch: !!arg('touch', false), colorScheme: String(arg('theme', 'dark')) });
  for (const p of presets) {
    const page = await ctx.newPage();
    const logs = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => logs.push('pageerror: ' + e.message.slice(0, 300)));
    const tier = arg('tier', 'high');
    await page.goto(`${url}/?preset=${p}&tier=${tier}${arg('coach', false) ? '' : '&nocoach'}`);
    await page.waitForTimeout(wait);
    const layers = arg('layers', '');
    if (layers) { for (const l of String(layers).split(',')) await page.getByRole('navigation', { name: 'Layers' }).getByText(l, { exact: true }).click(); await page.waitForTimeout(900); }
    const act = arg('do', '');
    if (act) { await (new Function('page', `return (async () => { ${act} })()`))(page); }
    const name = `qa/out/${tag ? tag + '-' : ''}${p}-${w}x${h}.png`;
    await page.screenshot({ path: name });
    const r = { preset: p, size: `${w}x${h}`, file: name, logs: [...new Set(logs)] };
    if (arg('perf', false)) { await page.evaluate(() => window.__perf.clear()); await page.waitForTimeout(4000); r.perf = await page.evaluate(() => window.__perf.stats()); }
    report.push(r);
    await page.close();
  }
  if (arg('transition', false)) {
    const page = await ctx.newPage();
    await page.goto(`${url}/?preset=${presets[0]}&tier=mid&nocoach`);
    await page.waitForTimeout(4500);
    await page.getByRole('button', { name: /^Preset/ }).click();
    await page.getByRole('option').nth(1).click();
    for (let i = 0; i < 10; i++) { await page.screenshot({ path: `qa/out/transition-${w}x${h}-${String(i).padStart(2, '0')}.png` }); await page.waitForTimeout(120); }
    await page.close();
  }
  await ctx.close();
}
console.log(JSON.stringify(report, null, 1));
await browser.close();
