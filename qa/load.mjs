/** First-visit load without forced quality: which tier is chosen, coach marks, adapted frame time, outside requests. Usage: node qa/load.mjs [url] [dark|light] */
import { chromium } from 'playwright-core';
const url = process.argv[2] ?? 'http://localhost:5198';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: process.argv[3] ?? 'dark' });
const logs = [], out = [];
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text()));
p.on('pageerror', (e) => logs.push(e.message));
p.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) out.push(r.url()); });
await p.goto(url); await p.waitForTimeout(14000);
const tier = () => p.evaluate(() => { const s = window.__flow.store(); return [s.tier, s.particles]; });
console.log('tier', await tier());
for (let i = 0; i < 4; i++) { const t = await p.getByRole('dialog').innerText(); console.log('tip', i + 1, JSON.stringify(t.split('\n')[0])); await p.screenshot({ path: `qa/out/coach-${i + 1}.png` }); await p.getByRole('dialog').getByRole('button').last().click(); await p.waitForTimeout(600); }
await p.evaluate(() => window.__perf.clear()); await p.waitForTimeout(4000);
console.log('perf', await p.evaluate(() => window.__perf.stats()), 'tier', await tier());
await p.reload(); await p.waitForTimeout(6000);
console.log('tips on second visit', await p.getByRole('dialog').count(), 'console', logs, 'outside', out);
await b.close();
