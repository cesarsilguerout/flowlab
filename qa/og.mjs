/** Renders public/og.png (1200x630) from the live scene. Usage: node qa/og.mjs */
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'dark' });
await p.goto('http://localhost:5199/?preset=venturi&tier=high&nocoach');
await p.evaluate(() => window.__flow.set({ probes: [], dock: false }));
await p.waitForTimeout(9000);
await p.addStyleTag({ content: '.panel, header, nav, .num, [role=status], svg { display: none !important } #og { position: fixed; left: 64px; bottom: 52px; z-index: 99; color: #eaf2ff; font: 650 68px/1.05 "Work Sans Variable"; letter-spacing: -0.03em } #og small { display: block; margin-top: 12px; font: 450 25px "Work Sans Variable"; letter-spacing: 0; color: #9fb2cc }' });
await p.evaluate(() => { const d = document.createElement('div'); d.id = 'og'; d.innerHTML = 'Flowlab<small>A live 3D fluid mechanics sandbox</small>'; document.body.append(d); });
await p.waitForTimeout(800);
await p.screenshot({ path: 'public/og.png' });
await b.close();
