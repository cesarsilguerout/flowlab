/** Drives every interactive feature and checks the result. Usage: node qa/interact.mjs [--url http://localhost:5199] */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
mkdirSync('qa/out', { recursive: true });
const k = process.argv.indexOf('--url');
const url = k > 0 ? process.argv[k + 1] : 'http://localhost:5199';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, colorScheme: 'dark' });
const logs = [], outside = [];
let bad = 0, page;
const watch = (p) => {
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/Reduced Motion enabled on your device/.test(m.text()) && logs.push(`${m.type()}: ${m.text().slice(0, 240)}`));
  p.on('pageerror', (e) => logs.push('pageerror: ' + e.message.slice(0, 240)));
  p.on('request', (r) => { const u = r.url(); if (!u.startsWith(url) && !/^(blob|data):/.test(u)) outside.push(u); });
};
const open = async (q, c = ctx) => { page = await c.newPage(); watch(page); await page.goto(`${url}/?tier=low&nocoach&${q}`); await page.waitForTimeout(5500); };
const S = (f) => page.evaluate(`(() => { const s = window.__flow.store(), f = window.__flow, l = f.live(); return (${f}); })()`);
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`); };
const step = async (name, f) => { try { await f(); } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); } };
const at = (e, s) => page.evaluate(([a, b]) => window.__flow.cam.screen(a, b), [e, s]);
const drag = async (x, y, pts) => { await page.mouse.move(x, y); await page.waitForTimeout(150); await page.mouse.down(); for (const [a, b] of pts) { await page.mouse.move(a, b, { steps: 6 }); await page.waitForTimeout(40); } await page.mouse.up(); await page.waitForTimeout(500); };
const shot = (n) => page.screenshot({ path: `qa/out/i-${n}.png` });

const grid = () => S('f.floorGrid.shown');
const ruler = () => page.evaluate(() => [...document.querySelector('[data-ruler]').children].filter((e) => e.style.opacity === '1').map((e) => { const b = e.getBoundingClientRect(); return { z: parseFloat(e.textContent.slice(2)), x: b.x, r: b.right, y: b.y }; }).sort((a, b) => a.z - b.z));

await open('preset=drain');
await step('grid', async () => {
  check('grid hidden by default', (await grid()) < 0.01);
  const r = await ruler();
  check('ruler covers the parts only', r.length >= 2 && r[0].z >= 0.3 && r.at(-1).z <= 1.82, JSON.stringify(r.map((t) => t.z)));
  const b = page.getByRole('button', { name: 'Always show the floor grid' });
  await b.click(); await page.waitForTimeout(1000);
  check('toggle keeps the grid on', (await grid()) > 0.99); await shot('grid-on');
  await page.reload(); await page.waitForTimeout(4500);
  check('toggle is remembered', (await grid()) > 0.99 && (await b.getAttribute('aria-pressed')) === 'true');
  await b.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
  check('toggle hides it again, by keyboard', (await grid()) < 0.01); await shot('grid-off');
});
await step('handwheel', async () => {
  const [x, y] = await at('valve', 0.5), before = await S('s.spec.edges[1].opening');
  let hit = 0;
  for (const dy of [28, 36, 44, 20]) { await drag(x, y - dy, [[x + 40, y - dy], [x + 90, y - dy + 10]]); if ((await S('s.spec.edges[1].opening')) !== before) { hit = dy; break; } }
  check('handwheel drag turns the valve', hit > 0, `${before} -> ${await S('s.spec.edges[1].opening')}`);
});
await step('pin', async () => {
  const a = await S('s.probes[0].edge + s.probes[0].s'), [x, y] = await at('tail', 0.45), [u, v] = await at('drop', 0.75);
  await drag(x, y, [[(x + u) / 2, (y + v) / 2], [u, v]]);
  check('pin drags along pipes', a !== (await S('s.probes[0].edge + s.probes[0].s')), await S('s.probes[0].edge + " " + s.probes[0].s.toFixed(2)'));
});
await step('pins', async () => {
  for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: 'Add a probe pin' }).click(); await page.waitForTimeout(250); }
  check('four pins', (await S('s.probes.length')) === 4);
  await page.waitForTimeout(700); await shot('pins');
});
await step('scrub', async () => {
  const c = page.locator('.u-over').first(), b = await c.boundingBox();
  await page.mouse.move(b.x + b.width * 0.5, b.y + 30); await page.waitForTimeout(500);
  const v = await S('s.scrub');
  check('chart hover drives the 3D cursor', v > 0.4 && v < 0.6, v); await shot('scrub');
  await page.mouse.move(700, 300); await page.waitForTimeout(200);
  check('cursor leaves with the pointer', (await S('s.scrub')) === null);
});
await step('math', async () => {
  await page.getByRole('button', { name: /Show the math at pin A/i }).click(); await page.waitForTimeout(600);
  check('math card', (await page.locator('.katex').count()) > 3);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check('Escape closes the math', (await S('s.mathProbe')) === null);
});
await step('time', async () => {
  await page.getByRole('button', { name: 'Pause' }).click(); await page.waitForTimeout(300);
  const a = await S('l.n(0, 1)'); await page.waitForTimeout(500);
  check('pause holds the level', Math.abs((await S('l.n(0, 1)')) - a) < 1e-6);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click(); await page.waitForTimeout(500);
  check('reset refills', (await S('l.n(0, 1)')) > 0.93, await S('l.n(0, 1)'));
});
await step('predict', async () => {
  await page.getByRole('switch', { name: 'Predict mode' }).click();
  await page.evaluate(() => window.__flow.select({ type: 'edge', id: 'valve' })); await page.waitForTimeout(1300);
  const s = page.getByRole('slider', { name: 'Opening' }), b = await s.boundingBox();
  await drag(b.x + b.width * 0.6, b.y + b.height / 2, [[b.x + b.width * 0.4, b.y + b.height / 2], [b.x + b.width * 0.2, b.y + b.height / 2]]);
  check('predict asks before applying', !!(await S('s.question'))); await shot('predict');
  await page.keyboard.press('2'); await page.waitForTimeout(1500);
  check('answer applies the change', (await S('s.spec.edges[1].opening')) < 0.4, await S('s.spec.edges[1].opening')); await shot('answer');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('switch', { name: 'Predict mode' }).click();
});
await step('presets', async () => {
  const names = ['Venturi meter', 'Two tanks, one valve', 'Pump and branches', 'Siphon over a ridge', 'Battery cooling loop', 'Supersonic nozzle', 'Draining tank'];
  for (const n of names) { await page.getByRole('button', { name: /^Preset/ }).click(); await page.getByRole('option', { name: n }).click(); await page.waitForTimeout(2600); }
  check('seven flights, one stage left', (await S('s.presetId')) === 'drain');
});
await page.close();

await open('preset=pump');
await step('pump', async () => {
  await page.getByRole('button', { name: /Challenge/ }).click(); await page.waitForTimeout(250);
  await page.getByRole('option', { name: /2 L/ }).click(); await page.waitForTimeout(5000);
  let lo = 0.5, hi = 1.3;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; await page.evaluate((v) => window.__flow.edit('pump', 'speed', v), m); await page.waitForTimeout(650); if ((await S('l.e(1, 0)')) > 0.002) hi = m; else lo = m; }
  await page.waitForTimeout(3500);
  check('2 L/s challenge can be won', (await page.getByText(/^Done\./).count()) === 1, `speed ${((lo + hi) / 2).toFixed(3)}`); await shot('challenge');
});
await page.close();

await open('preset=venturi');
await step('build', async () => {
  await page.getByRole('button', { name: /^Preset/ }).click(); await page.getByRole('option', { name: 'Build your own' }).click(); await page.waitForTimeout(3500);
  const ta = await page.evaluate(() => window.__flow.cam.node('tank1')), ou = await page.evaluate(() => window.__flow.cam.node('outlet1'));
  const mx = (ta[0] + ou[0]) / 2, my = Math.max(ta[1], ou[1]);
  const n0 = await S('s.spec.nodes.length');
  check('build: grid hidden until a part is in hand', (await grid()) < 0.01);
  const bar = page.getByRole('toolbar', { name: 'Build' });
  await bar.getByRole('button', { name: 'Reservoir' }).click(); await page.waitForTimeout(300); await page.mouse.move(700, 500); await page.waitForTimeout(900); check('build: grid shows while placing', (await grid()) > 0.95); await shot('placing'); await page.mouse.click(mx + 120, my + 60); await page.waitForTimeout(700);
  check('place a part', (await S('s.spec.nodes.length')) === n0 + 1);
  await bar.getByRole('button', { name: 'Pump' }).click(); await page.waitForTimeout(300); await page.mouse.click(mx - 120, my + 70); await page.waitForTimeout(700);
  check('place a pump', (await S('s.spec.edges.length')) === 2, await S('s.spec.nodes.map(n=>n.id).join()'));
  await bar.getByRole('button', { name: 'Connect' }).click(); await page.waitForTimeout(400);
  const port = (id) => page.evaluate((i) => { const f = window.__flow, l = f.live(); const e = l.spec.edges.find((x) => x.from === i || x.to === i); return e ? f.cam.screen(e.id, e.from === i ? 0 : 1) : null; }, id);
  const node = (id) => page.evaluate((i) => window.__flow.cam.node(i), id);
  const c1 = await node('reservoir1'), c2 = await port('pump1out');
  await page.mouse.click(...c2); await page.waitForTimeout(250); await page.mouse.click(...c1); await page.waitForTimeout(900);
  check('connect two ports', (await S('s.spec.edges.length')) === 3, JSON.stringify([c1, c2, await S('s.spec.edges.length')])); await shot('build');
  check('build: grid fades out for Connect', (await grid()) < 0.02);
  const key = await page.evaluate(() => JSON.stringify(window.__flow.store().spec.nodes.map((n) => n.id)));
  await bar.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(500);
  check('undo', (await S('s.spec.edges.length')) === 2);
  await bar.getByRole('button', { name: 'Redo' }).click(); await page.waitForTimeout(500);
  check('redo', (await S('s.spec.edges.length')) === 3);
  await bar.getByRole('button', { name: 'Move' }).click(); await page.waitForTimeout(400);
  check('build: grid waits for the drag', (await grid()) < 0.02);
  const spot = () => S("s.spec.nodes.find((n) => n.id === 'reservoir1').p.join()"), p0 = await spot(), g = await node('reservoir1');
  await page.mouse.move(...g); await page.waitForTimeout(150); await page.mouse.down(); await page.mouse.move(g[0] + 90, g[1] + 20, { steps: 8 }); await page.waitForTimeout(900);
  check('build: grid shows while moving', (await grid()) > 0.95); await shot('moving');
  await page.mouse.up(); await page.waitForTimeout(1200);
  check('build: part moved, grid gone', (await spot()) !== p0 && (await grid()) < 0.02, `${p0} -> ${await spot()}`);
  await bar.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(500);
  await bar.getByRole('button', { name: 'Move' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), bar.getByRole('button', { name: 'Export JSON' }).click()]);
  check('export', dl.suggestedFilename() === 'flowlab-system.json');
  await page.reload(); await page.waitForTimeout(4500);
  await page.getByRole('button', { name: /^Preset/ }).click(); await page.getByRole('option', { name: 'Build your own' }).click(); await page.waitForTimeout(3000);
  check('saved between visits', (await page.evaluate(() => JSON.stringify(window.__flow.store().spec.nodes.map((n) => n.id)))) === key);
  await bar.getByRole('button', { name: 'Clear all' }).click(); await page.waitForTimeout(900);
  check('empty grid survives', (await S('s.spec.nodes.length')) === 0); await shot('empty');
  await bar.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(900);
  check('undo a clear', (await S('s.spec.nodes.length')) > 0);
});
await page.close();

const day = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'light' });
await open('preset=drain', day);
await step('theme', async () => {
  const look = () => page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, document.querySelector('meta[name="theme-color"]').content].join());
  const LIGHT = 'light,rgb(233, 239, 245),#e9eff5', DARK = 'dark,rgb(7, 9, 15),#07090f';
  const sw = page.getByRole('switch', { name: 'Light mode' }).last();
  check('follows a light device', (await look()) === LIGHT && (await sw.getAttribute('aria-checked')) === 'true', await look());
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(900);
  check('follows the device when it changes', (await look()) === DARK, await look());
  const t = await S('[s.presetId, s.probes.length, l.n(0, 1) > 0.5].join()');
  await sw.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
  check('switch works by keyboard', (await look()) === LIGHT); await shot('light');
  check('switching keeps the simulation', (await S('[s.presetId, s.probes.length, l.n(0, 1) > 0.5].join()')) === t, t);
  await page.reload(); await page.waitForTimeout(4500);
  check('choice is remembered', (await look()) === LIGHT);
  await sw.click(); await page.waitForTimeout(900); await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(900);
  check('back on the device setting it follows again', (await look()) === LIGHT, await look());
  for (let i = 0; i < 6; i++) { await sw.click(); await page.waitForTimeout(60); }
  await page.waitForTimeout(900);
  check('fast switching settles', (await look()) === LIGHT, await look());
});
await page.close();

const red = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce', colorScheme: 'dark' });
await open('preset=drain', red);
await step('reduced', async () => {
  const a = await at('tail', 0); await page.waitForTimeout(5000); const b = await at('tail', 0);
  check('reduced motion: camera holds still', Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5);
  await page.getByRole('button', { name: /^Preset/ }).click(); await page.getByRole('option', { name: 'Venturi meter' }).click(); await page.waitForTimeout(500); await shot('reduced');
  const c = await at('throat', 0.5);
  check('reduced motion: new scene is there at once', c[0] > 200 && c[0] < 1100);
});
await page.close();

const pad = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: 'light' });
await open('preset=venturi', pad);
await step('touch', async () => {
  const small = await page.evaluate(() => [...document.querySelectorAll('button, input[type=range], [role=switch]')].filter((e) => e.offsetParent !== null).map((e) => { const b = e.getBoundingClientRect(), p = getComputedStyle(e, '::before'); const ex = p.content !== 'none' && p.position === 'absolute' ? -2 * parseFloat(p.top || '0') : 0; return [e.getAttribute('aria-label') || e.textContent, Math.round(b.width + ex), Math.round(b.height + ex)]; }).filter(([, , h]) => h < 44));
  check('touch targets at least 44 px', small.length === 0, JSON.stringify(small.slice(0, 12)));
  for (const id of 'AB') await page.getByRole('button', { name: `Remove pin ${id}` }).click();
  await page.waitForTimeout(700);
  const cdp = await pad.newCDPSession(page), pose = () => page.evaluate(() => window.__flow.cam.pose()), a = await pose();
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await T('touchStart', [[500, 140], [640, 140]]);
  for (let i = 1; i <= 10; i++) { await T('touchMove', [[500 - i * 12, 140], [640 + i * 12, 140]]); await page.waitForTimeout(16); }
  await T('touchEnd', []); await page.waitForTimeout(900);
  const b = await pose();
  check('pinch zooms in', b.dist < a.dist * 0.9, `${a.dist.toFixed(2)} -> ${b.dist.toFixed(2)}`);
  await T('touchStart', [[560, 140]]);
  for (let i = 1; i <= 10; i++) { await T('touchMove', [[560 + i * 14, 140]]); await page.waitForTimeout(16); }
  await T('touchEnd', []); await page.waitForTimeout(900);
  check('one finger orbits', Math.abs((await pose()).turn - b.turn) > 0.15); await shot('touch');
});
check('no console errors or warnings', logs.length === 0, JSON.stringify([...new Set(logs)]));
check('no outside requests', outside.length === 0, JSON.stringify([...new Set(outside)].slice(0, 5)));
await browser.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
