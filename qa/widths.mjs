/**
 * Checks that no bar covers another, or leaves the window, at any width. Runs with a mouse and with touch, in a preset, a challenge and build mode with a part selected.
 * Usage: node qa/widths.mjs [--url http://localhost:5198] [--from 700] [--to 1440] [--step 20]
 */
import { chromium } from 'playwright-core';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const url = arg('url', 'http://localhost:5198'), from = +arg('from', 700), to = +arg('to', 1440), step = +arg('step', 20);
const b = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const widths = [...new Set([...Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step), 799, 800, 899, 900, 1024, 1180, 1199, 1200, 1279, 1280])].filter((w) => w >= from && w <= to).sort((x, y) => x - y);
let bad = 0;
for (const touch of [false, true]) {
  const ctx = await b.newContext({ viewport: { width: to, height: 800 }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce', colorScheme: 'dark' });
  const p = await ctx.newPage();
  for (const mode of ['preset', 'challenge', 'build']) {
    await p.setViewportSize({ width: to, height: 800 });
    await p.goto(`${url}/?preset=drain&tier=low&nocoach`); await p.waitForTimeout(2500);
    if (mode === 'challenge') { await p.getByRole('button', { name: /^Challenge/ }).click(); await p.getByRole('option').first().click(); }
    if (mode === 'build') { await p.getByRole('button', { name: /^Preset/ }).click(); await p.getByRole('option', { name: 'Build your own' }).click(); }
    await p.waitForTimeout(1200);
    if (mode === 'build') { await p.evaluate(() => window.__flow.select({ type: 'node', id: 'tank1' })); await p.locator('aside[aria-label$=" settings"]').waitFor(); await p.waitForTimeout(600); }
    const found = {};
    for (const w of widths) {
      await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(250);
      for (const hit of await p.evaluate(() => {
        const up = (e) => e?.closest('.glass, .panel'), q = (s) => document.querySelector(s);
        const el = {
          top: q('[aria-label="Simulation"]'), learn: up(q('[aria-label="Add a probe pin"]')), layers: q('nav[aria-label="Layers"]'), corner: up(q('[aria-label="Units"]')),
          legend: [...document.querySelectorAll('span')].find((e) => e.textContent === 'HGLEGLz'), tabs: [...document.querySelectorAll('button')].find((e) => e.textContent === 'Level'),
          hint: q('header > p[aria-hidden="false"]'), charts: up(q('.uplot')), challenge: q('section[aria-label="Challenge"]'), build: q('[aria-label="Build"]'), settings: q('aside[aria-label$=" settings"]'),
        };
        const box = Object.entries(el).filter(([, e]) => e && e.offsetWidth).map(([n, e]) => {
          let r = e.getBoundingClientRect();
          if (n === 'hint') { const g = document.createRange(); g.selectNodeContents(e); r = g.getBoundingClientRect(); }
          return { n, e, l: r.left, r: r.right, t: r.top, b: r.bottom };
        });
        const out = [];
        for (const a of box) if (a.l < -0.5 || a.r > innerWidth + 0.5) out.push([`${a.n} leaves the window`, Math.round(Math.max(-a.l, a.r - innerWidth))]);
        box.forEach((a, i) => box.slice(i + 1).forEach((c) => {
          if (a.e.contains(c.e) || c.e.contains(a.e)) return;
          const x = Math.min(a.r, c.r) - Math.max(a.l, c.l), y = Math.min(a.b, c.b) - Math.max(a.t, c.t);
          if (x > 0.5 && y > 0.5) out.push([`${a.n} over ${c.n}`, Math.round(Math.min(x, y))]);
        }));
        return out;
      })) (found[hit[0]] ??= []).push([w, hit[1]]);
    }
    const lines = Object.entries(found);
    bad += lines.length;
    console.log(`${lines.length ? 'FAIL' : 'ok  '} ${touch ? 'touch' : 'mouse'} ${mode}`);
    for (const [n, hits] of lines) console.log(`       ${n}: ${hits.length} widths, ${hits[0][0]} to ${hits.at(-1)[0]} px, worst ${Math.max(...hits.map((h) => h[1]))} px`);
  }
  await ctx.close();
}
console.log(bad ? `${bad} overlaps` : `no overlaps from ${from} to ${to} px`);
await b.close();
process.exit(bad ? 1 : 0);
