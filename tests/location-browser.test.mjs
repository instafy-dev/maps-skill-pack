// "Show my location" and "Follow me" end to end (Instafy docs/Previews.md "Location"): a cross-origin parent page frames a map
// the way Instafy Studio does (allow without geolocation, ?instafy_host=studio, a layout with caps.location "host") and
// answers the map's location-request; the "me" dot appears, and a "stopped" answer becomes the ▾-menu toast. Standalone,
// the same button uses the browser's geolocation. Needs Playwright (UW_PLAYWRIGHT=/path/to/playwright, or one the pack
// finds); skipped without it. Tiles and other outside requests are blocked: no network.
// Run: UW_PLAYWRIGHT=… node --test tests/location-browser.test.mjs
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(HERE, '..', 'skills', 'interactive-map');
const { loadPlaywright, launchChromium, createStaticServer, listen } = await import(pathToFileURL(path.join(SKILL, 'scripts', 'lib', 'cmd-serve.mjs')).href);

let pw = null;
try { pw = await loadPlaywright(); } catch { pw = null; }

const options = { skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 120000 };
const closers = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });

function site(mode, configure) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-locate-'));
  closers.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  fs.cpSync(path.join(SKILL, 'starter'), dir, { recursive: true });
  const file = path.join(dir, 'map.config.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const write = (id, features) => fs.writeFileSync(path.join(dir, 'data', id + '.geojson'), JSON.stringify({ type: 'FeatureCollection', features }));
  const coords = [[121.533, 25.029], [121.537, 25.032], [121.538, 25.028]];
  cfg.view = { center: coords[0], zoom: 14 };
  cfg.layers = [{ id: 'places', type: 'points', data: 'data/places.geojson', title: 'Places' }];
  write('places', ['base', 'park', 'cafe'].map((id, i) => ({ type: 'Feature', properties: { id, name: id },
    geometry: { type: 'Point', coordinates: coords[i] } })));
  if (mode) {
    const title = mode === 'bike' ? 'Ride' : 'Walk';
    if (mode === 'bike') cfg.title = title;
    cfg.layers.push({ id: 'walk', type: 'route', data: 'data/walk.geojson', title, animate: true });
    write('walk', [{ type: 'Feature', properties: { id: 'loop', mode, distance_km: 1.6, duration_min: 20 },
      geometry: { type: 'LineString', coordinates: [...coords, coords[0]] } }]);
    cfg.plan = { days: [{ title, focus: { layer: 'places', id: 'base' }, route: 'walk',
      items: ['park', 'cafe'].map((id) => ({ ref: { layer: 'places', id }, text: id })) }] };
  }
  configure?.({ cfg, coords, dir });
  fs.writeFileSync(file, JSON.stringify(cfg));
  return dir;
}

// The parent answers one-shot requests immediately. The test drives each fix and the end of a watch.
const PARENT = (src, siteOrigin) => `<!doctype html><meta charset="utf-8"><title>host</title>
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style>
<iframe id="f" src="${src}" allow="fullscreen; clipboard-write"></iframe>
<script>
  const f = document.getElementById('f');
  window.requests = []; window.stops = []; window.reply = 'fix';
  window.send = (type, payload) => f.contentWindow.postMessage({ source: 'instafy-host', v: 1, type, payload }, ${JSON.stringify(siteOrigin)});
  // Keep the mounted cyclist live while checking group layout. A single
  // personal fix expires after eight seconds even if peers keep broadcasting.
  window.ride = coords => {
    const { id } = window.requests[0].msg.payload;
    const fix = () => window.send('location', { id, timestamp: Date.now(), coords });
    fix();
    window.localPulse = setInterval(fix, 2000);
  };
  const layout = { source: 'instafy-host', v: 1, type: 'layout', insets: { top: 0, bottom: 0, left: 0, right: 0 }, chrome: 'host',
    title: 'hidden', caps: { geolocation: true, location: 'host' }, theme: 'light' };
  window.setLayout = changes => f.contentWindow.postMessage({ ...layout, ...changes }, ${JSON.stringify(siteOrigin)});
  window.setTheme = theme => window.setLayout({ theme });
  f.addEventListener('load', () => window.setTheme(layout.theme));
  window.addEventListener('message', (e) => {
    if (e.source !== f.contentWindow || e.origin !== ${JSON.stringify(siteOrigin)}) return;
    const d = e.data;
    if (d?.type === 'location-stop') window.stops.push(d.payload.id);
    if (d?.type !== 'location-request') return;
    window.requests.push({ origin: e.origin, msg: d });
    if (d.payload.watch) return;
    const id = d.payload.id;
    if (window.reply === 'fix') window.send('location', { id, coords: { latitude: 25.0300, longitude: 121.5350, accuracy: 15 }, timestamp: Date.now() });
    else window.send('location-error', { id, code: window.reply });
  });
</script>`;

const offline = async (ctx) => ctx.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/, (r) => r.abort());
async function openHosted(mode, configure, hasTouch = false) {
  const dir = site(mode, configure);
  const siteServer = createStaticServer(dir);
  const sitePort = await listen(siteServer, 0, '127.0.0.1');
  closers.push(() => new Promise((r) => siteServer.close(r)));
  const siteOrigin = `http://127.0.0.1:${sitePort}`;
  const parentServer = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PARENT(`${siteOrigin}/?instafy_host=studio`, siteOrigin)); });
  const parentPort = await listen(parentServer, 0, '127.0.0.1');
  closers.push(() => new Promise((r) => parentServer.close(r)));

  const browser = await launchChromium(pw);
  closers.push(() => browser.close());

  // hosted: the parent is http://localhost, the site http://127.0.0.1 (two origins, like Studio and a viewer host)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch, permissions: [] });
  await offline(ctx);
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${parentPort}/`);
  const fr = await (await page.waitForSelector('#f')).contentFrame();
  const btn = fr.locator('[data-id="uw-locate"]');
  await btn.waitFor({ state: 'visible', timeout: 60000 });
  await fr.waitForFunction(() => window.__uwReady && window.uw.host.layout?.caps?.location === 'host', null, { timeout: 60000 });
  // the frame itself cannot use geolocation (Permissions Policy): only the host path can work
  assert.equal(await fr.evaluate(() => document.featurePolicy?.allowsFeature?.('geolocation') ?? null), false);
  return { page, fr, ctx, browser, siteOrigin, btn };
}

test('in a Studio-like frame the button asks the host once (no geolocation in the frame); standalone it asks the browser', options, async () => {
  const { page, fr, ctx, browser, siteOrigin, btn } = await openHosted();
  await page.evaluate(() => window.setLayout({ caps: { geolocation: false } }));
  await btn.waitFor({ state: 'hidden', timeout: 5000 });
  await page.evaluate(() => window.setLayout({}));
  await btn.waitFor({ state: 'visible', timeout: 5000 });
  await btn.click();
  await expectFix(fr, [121.535, 25.03]);
  const reqs = await page.evaluate(() => window.requests);
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].origin, siteOrigin);
  assert.equal(reqs[0].msg.source, 'instafy-map'); assert.equal(reqs[0].msg.v, 1);
  assert.equal(reqs[0].msg.payload.watch, false); assert.equal(reqs[0].msg.payload.highAccuracy, true);
  assert.equal(reqs[0].msg.payload.keepScreenAwake, undefined);
  assert.equal(reqs[0].msg.payload.navigation, undefined);
  assert.match(reqs[0].msg.payload.id, /^loc_/);
  await expectPrivateCamera(fr);
  await resize(page, fr);
  const watchId = await fr.evaluate(() => window.uw.locate({ watch: true, navigation: true, keepScreenAwake: true }));
  await page.waitForFunction(() => window.requests.length === 2);
  assert.equal(await page.evaluate(() => window.requests[1].msg.payload.keepScreenAwake), undefined);
  assert.equal(await page.evaluate(() => window.requests[1].msg.payload.navigation), undefined);
  await fr.evaluate((id) => window.uw.stopLocating(id), watchId);
  // a stopped site: the toast points at the host's menu (no icon: the phone pill shows ⋯, the bar ▾)
  await page.evaluate(() => { window.reply = 'stopped'; });
  await btn.click();
  await fr.locator('.uw-toast', { hasText: 'Location is off for this site · turn it on in Studio’s menu for this preview' }).waitFor({ timeout: 5000 });
  assert.equal(await fr.locator('.uw-me').count(), 0, 'a refusal clears the previous fix');
  // A hosted viewer address can grant access. Test the actual Share action without touching the device clipboard.
  await fr.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.copied = s; } } });
    window.uw.select('places', 'park', { fly: false });
  });
  const share = fr.getByRole('button', { name: 'Share', exact: true });
  if (!await share.isVisible()) await fr.getByRole('button', { name: 'More actions' }).click();
  await share.click();
  assert.equal(await fr.evaluate(() => window.copied), 'park');
  await ctx.close();

  // standalone: the browser's own geolocation, the same dot
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 780 }, permissions: ['geolocation'], geolocation: { latitude: 25.0335, longitude: 121.5433 } });
  await offline(ctx2);
  const p2 = await ctx2.newPage();
  await p2.goto(`${siteOrigin}/`);
  await p2.locator('[data-id="uw-locate"]').waitFor({ state: 'visible', timeout: 60000 });
  await p2.locator('[data-id="uw-locate"]').click();
  await p2.locator('.uw-me').waitFor({ state: 'attached', timeout: 10000 });
  assert.equal(await p2.evaluate(() => window.uw.host.hosted), false);
  await expectFix(p2, [121.5433, 25.0335]);
  await expectPrivateCamera(p2);
  // The host-specific suppression must not silence browser permission errors.
  await ctx2.clearPermissions();
  await ctx2.grantPermissions([], { origin: siteOrigin });
  assert.equal(await p2.evaluate(async () => (await navigator.permissions.query({ name: 'geolocation' })).state), 'denied');
  await p2.locator('[data-id="uw-locate"]').click();
  await p2.locator('.uw-toast', { hasText: 'Location is blocked for this map' }).waitFor({ timeout: 5000 });
  assert.equal(await p2.locator('.uw-me').count(), 0);
  await ctx2.close();
});

// Check the actual dot against the projected coordinates. On a phone the sheet hides the bottom of the map,
// so a fix at the centre of the entire canvas would leave the walker too close to (or behind) the sheet.
async function expectFix(fr, point, centered = true) {
  await fr.waitForFunction((ll) => {
    const m = window.uw.map, dot = document.querySelector('.uw-me')?.getBoundingClientRect();
    if (!dot || m.isMoving()) return false;
    // The camera targets the final sheet edge. Its transition can outlast the camera move.
    if (document.querySelector('.uw-sheet').getAnimations().some(a => a.transitionProperty === 'transform')) return false;
    const p = m.project(ll);
    return Math.hypot(dot.x + dot.width / 2 - p.x, dot.y + dot.height / 2 - p.y) < 3;
  }, point, { timeout: 10000 });
  const offset = await fr.evaluate((ll) => {
    const p = window.uw.map.project(ll), top = document.querySelector('.uw-sheet').getBoundingClientRect().top;
    return Math.hypot(p.x - innerWidth / 2, p.y - top / 2);
  }, point);
  // Allow for padding around the controls on the right and above the sheet.
  if (centered) assert.ok(offset < 40, `fix was ${offset}px from the visible centre`);
  else assert.ok(offset > 55, `the camera should stay panned (${offset}px from the visible centre)`);
}

async function expectPrivateCamera(fr) {
  // A move writes its URL after a 300 ms debounce.
  await fr.waitForTimeout(450);
  const { hash, cam } = await fr.evaluate(() => ({ hash: location.hash, cam: window.uw.view().cam }));
  assert.doesNotMatch(hash, /@=/);
  assert.equal(cam, null);
}

async function resize(page, fr) {
  await page.setViewportSize({ width: 410, height: 850 });
  await fr.waitForFunction(() => window.uw.map.getCanvas().clientWidth === 410 && !window.uw.map.isMoving());
  await expectPrivateCamera(fr);
}

async function openGuidance(fr) {
  const handle = fr.getByRole('button', { name: 'Expand or collapse panel' });
  assert.equal(await handle.getAttribute('aria-expanded'), 'false');
  await handle.click();
  await fr.locator('.uw-gps-bar').waitFor({ timeout: 5000 });
}

test('Follow me on a walking day tracks the host watch, respects a pan, recenters and ends on either side', options, async () => {
  const { page, fr } = await openHosted('foot');
  const start = fr.getByRole('button', { name: 'Follow me', exact: true });
  const stop = fr.getByRole('button', { name: 'Stop following', exact: true });
  const recenter = fr.getByRole('button', { name: 'Recenter on my location' });
  const dot = fr.locator('.uw-me');
  const begin = async (count) => {
    await start.click({ timeout: 10000 });
    await page.waitForFunction((n) => window.requests.length >= n, count, { timeout: 5000 });
    const requests = await page.evaluate(() => window.requests);
    assert.equal(requests.length, count);
    const { id, watch, highAccuracy, navigation, keepScreenAwake } = requests.at(-1).msg.payload;
    assert.equal(watch, true);
    assert.equal(highAccuracy, true);
    assert.equal(navigation, true);
    assert.equal(keepScreenAwake, true);
    await stop.waitFor({ state: 'visible', timeout: 5000 });
    assert.ok(await recenter.isHidden());
    assert.ok(await fr.locator('.uw-tabs').isHidden());
    return id;
  };
  const fix = (id, point, extra = {}) => page.evaluate(([id, [longitude, latitude], extra]) => {
    window.send('location', { id, coords: { longitude, latitude, accuracy: 10, ...extra }, timestamp: Date.now() });
  }, [id, point, extra]);
  const ended = async (id) => {
    await start.waitFor({ state: 'visible', timeout: 5000 });
    await dot.waitFor({ state: 'detached', timeout: 5000 });
    assert.ok(await stop.isHidden());
    assert.ok(await fr.locator('.uw-tabs').isVisible());
    assert.equal(await fr.evaluate((id) => window.uw.stopLocating(id), id), false, 'watch already ended');
  };

  await start.waitFor({ state: 'visible', timeout: 60000 });
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  const id = await begin(1);
  const a = [121.535, 25.03], b = [121.536, 25.031], c = [121.5362, 25.0311];
  const base = [121.533, 25.029], away = [121.532, 25.029];
  const cue = fr.locator('.uw-gps-hint');
  await fix(id, base, { heading: 90, speed: 1.4 });
  await expectFix(fr, base);
  assert.equal(await cue.innerText(), '520 m');
  assert.ok(await stop.isHidden());
  assert.ok(await fr.locator('.uw-gps-status').isHidden());
  assert.equal(await fr.locator('.uw-guidance-detail').innerText(), 'Stop 1 of 2');
  assert.match(await cue.getAttribute('title'), /Straight-line distance/);
  assert.ok(await fr.locator('.uw-me.has-heading').isVisible());
  await fix(id, away, { heading: 90, speed: 0 });
  await expectFix(fr, away);
  assert.equal(await cue.innerText(), 'Off route');
  assert.equal(await fr.locator('.uw-me.has-heading').count(), 0);
  await fix(id, base, { accuracy: 80, heading: 90 });
  await expectFix(fr, base);
  assert.ok(await cue.isHidden(), 'weak GPS hides the cue and direction');
  assert.equal(await fr.locator('.uw-me.has-heading').count(), 0);
  await fix(id, base);
  await cue.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await cue.innerText(), '520 m');
  await fix(id, a);
  await expectFix(fr, a);
  // Studio's first-use notice sits across the top of a narrow preview.
  await openGuidance(fr);
  const box = await stop.boundingBox();
  assert.ok(box && box.y > 112 && box.height >= 44, 'Stop remains clear of the host notice');
  await fr.locator('.uw-handle').click();
  await fix(id, b);
  await expectFix(fr, b);
  await expectPrivateCamera(fr);
  await resize(page, fr);
  await expectFix(fr, b);

  // Drag the actual canvas. Further fixes update the dot without taking back the camera.
  await page.mouse.move(68, 128);
  await page.mouse.down();
  await page.mouse.move(170, 128, { steps: 10 });
  await page.mouse.up();
  await expectFix(fr, b, false);
  await fix(id, c);
  await expectFix(fr, c, false);
  await expectPrivateCamera(fr);
  assert.ok(await recenter.evaluate(el => !!el.closest('.uw-fabs')), 'Recenter belongs to the map controls');
  assert.ok(await fr.getByRole('button', { name: 'Face north' }).isHidden(), 'already facing north');
  await recenter.click();
  await expectFix(fr, c);
  assert.ok(await recenter.isHidden());
  await fix(id, a);
  await expectFix(fr, a);
  await expectPrivateCamera(fr);
  assert.equal(await page.evaluate(() => window.requests.length), 1, 'recenter reuses the active watch');

  await openGuidance(fr);
  await stop.click();
  await page.waitForFunction(() => window.stops.length > 0, null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.stops), [id]);
  await ended(id);

  for (const [i, type] of ['location-error', 'location-stop'].entries()) {
    const next = await begin(i + 2);
    await fix(next, a);
    await dot.waitFor({ state: 'visible', timeout: 5000 });
    await page.evaluate(([type, id]) => window.send(type, type === 'location-error' ? { id, code: 'denied' } : { id }), [type, next]);
    await ended(next);
    if (type === 'location-error') {
      assert.equal(await fr.locator('.uw-toast', { hasText: /blocked/i }).count(), 0, 'Studio owns the denial notice');
    }
  }
});

test('the 3D compass explains dragging on hover and focus and still points north', options, async () => {
  const { page, fr, siteOrigin } = await openHosted('bike');
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fr.waitForFunction(() => uw.state.side && !uw.map.isMoving());
  await fr.evaluate(() => { uw.select('places', 'cafe', { fly: false }); });
  const button = name => fr.getByRole('button', { name, exact: true });
  await button('Layers').click();
  await fr.getByRole('switch', { name: '3D view' }).click();
  await button('Close layers').click();
  const compass = button('Point north');
  const hint = fr.getByRole('tooltip');
  await compass.hover({ timeout: 5000 });
  await hint.waitFor({ timeout: 5000 });
  const id = await hint.getAttribute('id');
  assert.ok(id && id === await compass.getAttribute('aria-describedby'));
  assert.match(await hint.innerText(), /(?:Control|Ctrl).*drag/is);
  await hint.hover({ timeout: 5000 });
  await compass.hover({ timeout: 5000 });
  assert.ok(await hint.isVisible(), 'moving between the hint and the compass keeps it open');
  await page.keyboard.press('Escape');
  await hint.waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(await fr.evaluate(() => uw.state.selected?.id), 'cafe', 'Escape dismisses only the hint');
  await page.mouse.move(600, 300);
  await button('Overview').press('Tab');
  await hint.waitFor({ timeout: 5000 });
  const pitch = await fr.evaluate(() => uw.map.getPitch());
  await compass.click();
  await fr.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing()) < 1, null, { timeout: 5000 });
  assert.equal(await fr.evaluate(() => uw.map.getPitch()), pitch);
  assert.ok(await hint.isHidden());

  // Reopen a tilted ride from a link, without first using the 3D switch.
  await page.goto(`${siteOrigin}/#d=1&@=121.533,25.029,14,92,49`);
  await page.waitForFunction(() => window.__uwReady && !uw.map.isMoving());
  assert.equal(await page.evaluate(() => uw.state.is3d), true);
  await page.getByRole('button', { name: 'Point north' }).click();
  await page.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing()) < 1, null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => Math.round(uw.map.getPitch())), 49);
});

test('Follow me waits through two slow host permission prompts and still lets the user cancel', options, async () => {
  const { page, fr } = await openHosted('foot');
  const start = fr.getByRole('button', { name: 'Follow me', exact: true });
  const stop = fr.getByRole('button', { name: 'Stop following', exact: true });
  await page.clock.install();
  await start.click();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.clock.fastForward(30_000);
  assert.deepEqual(await page.evaluate(() => window.stops), []);
  await page.evaluate(() => window.send('location', { id: window.requests[0].msg.payload.id,
    coords: { longitude: 121.533, latitude: 25.029, accuracy: 5 }, timestamp: Date.now() }));
  await fr.locator('.uw-me').waitFor();
  await fr.locator('.uw-gps-hint').waitFor();
  await openGuidance(fr);
  await stop.click();
  await start.click();
  await page.waitForFunction(() => window.requests.length === 2);
  await page.clock.fastForward(21_000);
  await stop.click();
  await page.waitForFunction(() => window.stops.length === 2);
  await page.evaluate(() => window.send('location', { id: window.requests[1].msg.payload.id,
    coords: { longitude: 121.533, latitude: 25.029, accuracy: 5 }, timestamp: Date.now() }));
  await page.clock.fastForward(100_000);
  assert.equal(await fr.locator('.uw-me').count(), 0);
  assert.ok(await start.isVisible());
});

test('Follow me survives an immediate restart while guidance is still loading', options, async () => {
  const { page, fr } = await openHosted('bike');
  const gate = Promise.withResolvers();
  closers.push(() => gate.resolve());
  const module = '**/engine/guidance.js';
  await page.route(module, async route => { await gate.promise; await route.continue(); });
  const start = fr.getByRole('button', { name: 'Follow me', exact: true });
  const stop = fr.getByRole('button', { name: 'Stop following', exact: true });
  await Promise.all([page.waitForRequest(module, { timeout: 10000 }), start.click()]);
  await stop.click({ timeout: 5000 });
  await start.click({ timeout: 5000 });
  await page.waitForFunction(() => window.requests.length >= 2, null, { timeout: 5000 });
  const [first, second] = await page.evaluate(() => window.requests.map(r => r.msg.payload));
  assert.ok(first.watch && second.watch && first.id !== second.id);
  assert.deepEqual(await page.evaluate(() => window.stops), [first.id]);
  await page.evaluate(id => {
    window.send('location', { id, coords: { longitude: 121.533, latitude: 25.029, accuracy: 5, speed: 5, heading: 120 }, timestamp: Date.now() });
  }, second.id);
  await expectFix(fr, [121.533, 25.029]);
  assert.ok(await stop.isVisible() && await stop.isEnabled());
  const guides = fr.locator('.uw-guidance');
  assert.equal(await guides.count(), 0);
  gate.resolve();
  await fr.locator('.uw-gps-hint', { hasText: '520 m' }).waitFor({ timeout: 5000 });
  assert.equal(await guides.count(), 1);
  assert.ok(await stop.isHidden());
  await openGuidance(fr);
  await stop.click({ timeout: 5000 });
  await page.waitForFunction(() => window.stops.length >= 2, null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.stops), [first.id, second.id]);
  assert.equal(await page.evaluate(() => window.requests.length), 2);
  assert.equal(await guides.count(), 0);
});

test('Face ahead follows reliable cycling headings and returns north on the same watch', options, async () => {
  const { page, fr } = await openHosted('bike', undefined, true);
  const button = (name) => fr.getByRole('button', { name, exact: true });
  const course = button('Face ahead'), north = button('Face north'), recenter = button('Recenter on my location');
  const base = [121.533, 25.029], east = [121.53325, 25.029], bend = [121.5334, 25.02915];
  await button('Follow me').click();
  await page.waitForFunction(() => window.requests.length === 1);
  const { id, watch } = await page.evaluate(() => window.requests[0].msg.payload);
  assert.equal(watch, true);
  const fix = (point, heading, speed = 4, accuracy = 5) => page.evaluate(([id, [longitude, latitude], heading, speed, accuracy]) => {
    window.send('location', { id, coords: { longitude, latitude, heading, speed, accuracy }, timestamp: Date.now() });
  }, [id, point, heading, speed, accuracy]);
  const expectCourse = async (point, bearing, arrow) => {
    await fr.waitForFunction(([ll, bearing, arrow]) => {
      const m = window.uw.map, dot = document.querySelector('.uw-me');
      if (!dot || m.isMoving() || dot.classList.contains('has-heading') !== arrow) return false;
      const p = m.project(ll), r = dot.getBoundingClientRect();
      return Math.abs(m.getBearing() - bearing) < 1 && Math.hypot(r.x + r.width / 2 - p.x, r.y + r.height / 2 - p.y) < 3;
    }, [point, bearing, arrow], { timeout: 10000 });
    const [x, y, top] = await fr.evaluate((ll) => {
      const p = window.uw.map.project(ll);
      return [p.x - innerWidth / 2, p.y, document.querySelector('.uw-sheet').getBoundingClientRect().top];
    }, point);
    assert.ok(Math.abs(x) < 40 && y > top / 2 + 20 && y < top - 15, 'leave more of the visible map ahead of the rider');
  };
  const expectNorth = async (point) => {
    await expectFix(fr, point);
    assert.ok(await fr.evaluate(() => Math.abs(window.uw.map.getBearing()) < 1 && window.uw.map.getPitch() < 1));
    assert.ok(await course.isVisible());
  };

  await fix(base, 90);
  await fr.locator('.uw-me').waitFor();
  await fix(base, 90);
  await expectNorth(base);
  assert.ok(await fr.evaluate(() => uw.map.getZoom() >= 16.38), 'an interrupted first zoom still reaches street level');
  const handle = button('Expand or collapse panel');
  const tabs = fr.getByRole('tablist');
  const plan = fr.getByRole('tab', { name: 'Plan', exact: true });
  const layers = button('Layers'), closeLayers = button('Close layers');
  const expectPanel = async (open) => {
    const target = await handle.boundingBox();
    assert.ok(target && target.width >= 44 && target.height >= 44, 'panel button is reachable');
    assert.equal(await handle.getAttribute('aria-expanded'), String(open));
    assert.equal(await tabs.isVisible(), open);
    assert.equal(await fr.locator('.uw-body').isVisible(), open);
  };
  const expectActions = async () => {
    const buttons = await fr.locator('.uw-gps-bar button').evaluateAll(nodes => nodes.map(n => {
      const { x, y, width, height } = n.getBoundingClientRect();
      return { x, y, width, height, text: n.innerText, shadow: getComputedStyle(n).boxShadow };
    }));
    assert.deepEqual(buttons.map(b => b.text), ['Reroute', 'Stop following']);
    assert.ok(buttons.every((b, i) => b.width >= 44 && b.height >= 44 && b.y === buttons[0].y &&
      b.shadow === 'none' && (!i || b.x >= buttons[i-1].x + buttons[i-1].width)), 'one row of separate touch targets');
  };
  await expectPanel(false);
  assert.ok(await fr.locator('.uw-gps-bar').isHidden());
  assert.ok(await fr.locator('.uw-gps-status').isHidden());
  await layers.tap();
  assert.ok(await fr.getByRole('dialog', { name: 'Layers' }).isVisible());
  await closeLayers.tap();
  await expectPanel(false);
  await handle.press('Enter');
  await expectPanel(true);
  await expectActions();
  assert.equal(await fr.locator('.uw-gps-status').innerText(), 'Live ±5 m');
  await layers.click();
  const threeD = fr.getByRole('switch', { name: '3D view', exact: true });
  assert.ok(await fr.locator('.uw-fabs [data-id="uw-3d"]').isHidden());
  assert.equal(await threeD.getAttribute('aria-checked'), 'false');
  await closeLayers.click();
  await fix(east, 90);
  await expectNorth(east);
  await expectPanel(true);
  // Changing orientation should respect a zoomed-out rider browsing the expanded panel.
  await fr.evaluate(() => { uw.map.setZoom(15.25); });
  for (const toggle of [course, north]) {
    await toggle.click();
    if (toggle === course) await expectCourse(east, 90, true);
    else await expectNorth(east);
    await expectPanel(true);
    await layers.click();
    assert.equal(await threeD.isDisabled(), toggle === course);
    await closeLayers.click();
    assert.ok(await recenter.isHidden());
    assert.ok(await fr.evaluate(() => Math.abs(uw.map.getZoom() - 15.25) < 0.01));
  }
  await plan.click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Moving the sheet on pointerup can deliver the subsequent touch click to the map underneath.
  await fr.evaluate(() => {
    document.addEventListener('click', e => { window.stopTap = !!e.target.closest('.uw-guidance-info'); }, { capture: true, once: true });
  });
  await fr.locator('.uw-guidance-name').tap();
  await expectPanel(false);
  assert.equal(await fr.evaluate(() => window.stopTap), true, 'the tap stays on the stop');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await fix(base, 90);
  await expectNorth(base);
  const roof = () => fr.evaluate(() => uw.map.getPaintProperty('building-3d', 'fill-extrusion-height'));
  const originalHeight = await roof();
  await course.click();
  await expectCourse(base, 90, true);
  assert.equal(await roof(), 0, 'roofs must not cover the street in the tilted view');
  assert.ok(await north.isVisible());
  await fix(base, 180, 0);
  await expectCourse(base, 90, false);
  await fix(east, 270, 4, 80);
  await expectCourse(east, 90, false);
  await fix(bend, 45);
  await expectCourse(bend, 45, true);

  await page.mouse.move(68, 128);
  await page.mouse.down();
  await page.mouse.move(170, 128, { steps: 10 });
  await page.mouse.up();
  await expectFix(fr, bend, false);
  assert.ok(await fr.evaluate((ll) => Math.abs(window.uw.map.project(ll).x - innerWidth / 2) > 55, bend));
  // A paused rider can straighten a manually rotated map without resuming the camera.
  await handle.click();
  await expectPanel(true);
  await page.keyboard.down('Control');
  await page.mouse.move(68, 128);
  await page.mouse.down();
  await page.mouse.move(140, 128, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await fr.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing() - 45) > 2, null, { timeout: 5000 });
  const pausedZoom = await fr.evaluate(() => uw.map.getZoom());
  await north.click();
  await fr.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing()) < 1, null, { timeout: 5000 });
  await north.waitFor({ state: 'hidden', timeout: 5000 });
  assert.ok(await course.isHidden() && await recenter.isVisible());
  assert.ok(await fr.evaluate(zoom => Math.abs(uw.map.getZoom() - zoom) < 0.01, pausedZoom));
  await expectPanel(true);
  await expectPrivateCamera(fr);
  await handle.click();
  await expectPanel(false);
  await recenter.click();
  await expectCourse(bend, 45, true);
  assert.ok(await recenter.isHidden());
  await expectPrivateCamera(fr);
  await north.click();
  // Another GPS fix can interrupt the camera before its north-up animation settles.
  await fix(east, 90);
  await expectNorth(east);
  assert.deepEqual(await roof(), originalHeight);
  await handle.click();
  await layers.click();
  await threeD.click();
  assert.equal(await threeD.getAttribute('aria-checked'), 'true');
  await closeLayers.click();
  await fr.waitForFunction(() => uw.state.is3d && uw.map.getPitch() > 0 && !uw.map.isMoving(), null, { timeout: 5000 });
  await plan.click();
  await handle.click();

  // A short landscape preview leaves very little height above a bottom sheet.
  await page.setViewportSize({ width: 568, height: 264 });
  await fr.waitForFunction(() => window.uw.state.side && !window.uw.map.isMoving());
  await course.click();
  await fr.waitForFunction(() => window.uw.map.getPitch() > 0 && !window.uw.map.isMoving());
  const marker = await fr.locator('.uw-me > span').boundingBox();
  const panel = await fr.locator('.uw-sheet').boundingBox();
  assert.ok(marker.x > panel.x + panel.width && marker.y + marker.height < 264, 'arrow clears the controls');
  await expectPanel(false);
  assert.ok(await fr.locator('.uw-gps-bar').isHidden());
  await button('Full route').tap();
  await recenter.tap();
  await handle.tap();
  await expectActions();
  await button('Reroute').tap();
  const dialog = fr.getByRole('dialog');
  await dialog.waitFor();
  assert.ok(await dialog.evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'landscape shows the stop, disclosure and both buttons');
  await button('Cancel').tap();
  await dialog.waitFor({ state: 'hidden' });
  await expectPanel(true);
  await layers.tap();
  await closeLayers.tap();
  await plan.click();
  await fix(bend, 45);
  await fr.waitForFunction(() => Math.abs(uw.map.getBearing() - 45) < 1 && !uw.map.isMoving(), null, { timeout: 5000 });
  assert.ok(await recenter.isHidden(), 'browsing keeps the camera following');
  await expectPanel(true);
  await handle.click();
  await expectPanel(false);
  await openGuidance(fr);
  await button('Stop following').click();
  await page.waitForFunction(() => window.stops.length > 0, null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => [window.requests.length, window.stops]), [1, [id]]);
  assert.ok(await course.isHidden() && await north.isHidden());
  assert.deepEqual(await roof(), originalHeight);
  assert.ok(await fr.evaluate(() => !uw.state.is3d && Math.abs(uw.map.getBearing()) < 1 && uw.map.getPitch() < 1),
    'Stop restores the original 2D plan and orientation');
  assert.equal(await fr.locator('.uw-me').count(), 0);
});

test('active route card previews, shares and follows only its own ride', options, async () => {
  const { page, fr } = await openHosted('bike', ({ dir }) => {
    const file = path.join(dir, 'data', 'walk.geojson');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ride = data.features[0];
    Object.assign(ride.properties, { name: 'Two banks', emoji: '🚲' });
    data.features.push({ ...ride, properties: { ...ride.properties, id: 'alternate', name: 'Alternate' } });
    fs.writeFileSync(file, JSON.stringify(data));
  });
  const select = id => fr.evaluate(id => { uw.select('walk', id, { fly: false }); }, id);
  const card = fr.locator('.uw-cardpanel');
  const action = name => card.getByRole('button', { name, exact: true });
  await fr.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.copied = s; } } });
  });
  await select('alternate');
  await action('Preview ride').waitFor();
  assert.ok(await action('Follow me').isHidden(), 'GPS would follow a different line');
  await select('loop');
  await action('Follow me').waitFor();
  assert.equal(await card.locator('.uw-card-sub').innerText(), 'Est. 1.6 km · 20 min');
  assert.doesNotMatch(await card.innerText(), /Pick|Nope|🚲|Open in Maps/);
  assert.ok(await fr.locator('.uw-sheet').evaluate(el => el.getBoundingClientRect().top > innerHeight / 2));
  await page.setViewportSize({ width: 1280, height: 800 });
  await fr.waitForSelector('.uw-root.is-side');
  assert.ok(await fr.locator('.uw-sheet').evaluate(el => el.offsetHeight < innerHeight / 2));
  await page.setViewportSize({ width: 390, height: 780 });
  await fr.waitForSelector('.uw-root:not(.is-side)');
  await action('Share').click();
  assert.equal(await fr.evaluate(() => window.copied), 'Two banks');
  await action('Preview ride').click();
  await fr.getByRole('button', { name: 'End preview' }).click();
  assert.equal(await page.evaluate(() => requests.length), 0);
  await select('loop');
  await page.evaluate(() => setLayout({ caps: { geolocation: false } }));
  await action('Follow me').waitFor({ state: 'hidden', timeout: 5000 });
  await page.evaluate(() => setLayout({}));
  await action('Follow me').click();
  await page.waitForFunction(() => requests.length === 1);
  assert.ok(await page.evaluate(() => requests[0].msg.payload.watch));
  assert.equal(await page.evaluate(() => requests[0].msg.payload.navigation), true);
  assert.equal(await page.evaluate(() => requests[0].msg.payload.keepScreenAwake), true);
  await fr.getByRole('button', { name: 'Stop following', exact: true }).click();
});

test('a bike day offers cycling directions, previews without GPS and follows the ride on request', options, async () => {
  const { page, fr } = await openHosted('bike', ({ cfg, dir }) => {
    Object.assign(cfg.layers.find(l => l.type === 'route'), { style: { color: '{ink}' }, minzoom: 14, maxzoom: 17 });
    const file = path.join(dir, 'data', 'walk.geojson');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    data.features[0].properties.ink = '#b0155c';
    fs.writeFileSync(file, JSON.stringify(data));
  });
  assert.match(await fr.locator('.uw-dayrow-c').innerText(), /By bike · 2 stops/);
  const preview = fr.getByRole('button', { name: 'Preview ride' });
  assert.equal(await fr.locator('.uw-day-title').innerText(), 'Est. 1.6 km · 20 min');
  assert.ok(await fr.locator('.uw-loop-summary').evaluate((el) => el.offsetHeight <= 60), 'one compact heading with the follow action');
  const show = fr.locator('.uw-day-route').getByRole('button', { name: 'Show on map' });
  const expectLoop = () => fr.waitForFunction(() => {
    const top = document.querySelector('.uw-sheet').getBoundingClientRect().top;
    return !uw.map.isMoving() && uw.getFeatures('walk')[0].geometry.coordinates.every(ll => {
      const { x, y } = uw.map.project(ll);
      return x > 10 && x < innerWidth - 10 && y > 10 && y < top - 10;
    });
  }, null, { timeout: 5000 });
  await fr.evaluate(() => { uw.map.jumpTo({ zoom: 18 }); });
  await show.click();
  await expectLoop();
  await preview.click();
  await fr.getByRole('button', { name: 'End preview' }).click();
  await fr.getByRole('button', { name: /cafe/ }).click();
  const go = fr.getByRole('link', { name: /Cycle there/ });
  const url = new URL(await go.getAttribute('href', { timeout: 5000 }));
  assert.equal(url.searchParams.get('travelmode'), 'bicycling');
  assert.equal(url.searchParams.get('destination'), '25.028,121.538');
  assert.equal(url.searchParams.has('origin'), false);
  assert.ok(await fr.getByRole('link', { name: /Street View/ }).isVisible());
  const back = fr.getByRole('button', { name: 'Back to route' });
  assert.ok(await fr.getByRole('button', { name: 'Close', exact: true }).isHidden());
  // The host's own Back and Forward should work too, without adding browser history entries.
  await fr.waitForFunction(() => uw.page().canGoBack && uw.page().title === 'cafe' && !uw.map.isMoving());
  const length = await fr.evaluate(() => history.length);
  assert.ok(await fr.evaluate(() => uw.navigate('back')));
  await expectLoop();
  assert.ok(await back.isHidden());
  assert.ok(await fr.evaluate(() => uw.navigate('forward')));
  assert.equal(await fr.evaluate(() => history.length), length);
  await back.click({ timeout: 5000 });
  await expectLoop();
  assert.ok(await back.isHidden());
  assert.equal(await fr.getByRole('tab', { name: 'Plan' }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  await fr.getByRole('button', { name: 'Follow me' }).click();
  await page.waitForFunction(() => window.requests.length === 1);
  const { id, watch } = await page.evaluate(() => window.requests[0].msg.payload);
  assert.equal(watch, true);
  await page.evaluate((id) => {
    window.send('location', { id, coords: { longitude: 121.533, latitude: 25.029, accuracy: 5, speed: 5, heading: 120 }, timestamp: Date.now() });
  }, id);
  await expectFix(fr, [121.533, 25.029]);
  assert.equal(await fr.locator('.uw-gps-hint').innerText(), '520 m');
  await expectPrivateCamera(fr);
  const flow = fr.locator('canvas.uw-route-flow');
  await flow.waitFor({ state: 'visible', timeout: 5000 });
  await fr.waitForFunction(() => !uw.map.isMoving());
  assert.deepEqual(await flow.evaluate(canvas => {
    const { x, y } = uw.map.project([121.533, 25.029]);
    return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data];
  }), [176, 21, 92, 255], 'the highlighted road uses its feature colour');
  for (const zoom of [17, 13.5]) {
    await fr.evaluate(z => { uw.map.setZoom(z); }, zoom);
    await flow.waitFor({ state: 'hidden', timeout: 5000 });
    await fr.evaluate(() => { uw.map.setZoom(16); });
    await flow.waitFor({ state: 'visible', timeout: 5000 });
  }
  await openGuidance(fr);
  await fr.getByRole('button', { name: 'Stop following' }).click();
  await page.waitForFunction(() => window.stops.length > 0);
  await flow.waitFor({ state: 'hidden', timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.stops), [id]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await preview.click();
  await fr.getByRole('button', { name: 'Play preview' }).waitFor({ timeout: 5000 });
  assert.ok(await fr.locator('.uw-ride-point').isVisible(), 'reduced motion starts paused and overhead');
  await fr.getByRole('button', { name: 'End preview' }).click();
});

async function streetSite(panorama = false) {
  const host = 'https://panoramax.openstreetmap.fr';
  const photo = {
    id: 'park-entrance', author: 'Test Photographer', licence: 'CC BY-SA 4.0',
    captured_at: new Date(Date.now() - 3 * 86400000).toISOString(),
    thumb_url: host + '/thumb.jpg', sd_url: host + '/park.jpg', viewer_url: host + '/#focus=pic&pic=park-entrance',
    is_360: panorama, facing: true, lng: 121.5369, lat: 25.031925, heading: panorama ? 320 : 50, bearing_to_item: 50, distance_m: 13,
    yaw_to_item: panorama ? 90 : 0,
  };
  const { page, fr } = await openHosted('bike', ({ cfg, coords, dir }) => {
    cfg.notes = [{ at: [121.5333, 25.029225], text: 'Passage', street_view: 'Passage' }];
    cfg.notes.push({ at: { layer: 'places', id: 'park' }, text: 'Gate', street_view: 'Park gate' });
    if (panorama) cfg.links = { show: [] };
    cfg.photos = { data: 'data/photos.json', layers: ['places'] };
    fs.writeFileSync(path.join(dir, cfg.photos.data), JSON.stringify({
      attribution: 'Street photos: Panoramax contributors (CC BY-SA 4.0)', radius_m: 40,
      items: { 'places:park': { status: 'found', target: coords[1], photo, searched: { radius_m: 40 } } },
    }));
  });
  const images = [], google = [];
  const thumbnail = Promise.withResolvers();
  closers.push(() => thumbnail.resolve());
  await page.route(host + '/**', async (route) => {
    if (panorama && route.request().url() === photo.thumb_url) await thumbnail.promise;
    images.push(route.request().url());
    return route.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="green"/></svg>' });
  });
  page.on('request', r => { if (/(^|\.)google\.com$/.test(new URL(r.url()).hostname)) google.push(r.url()); });
  const street = fr.locator('.uw-street'), link = street.locator('a.uw-street-open'), open = street.locator('button.uw-street-open');
  const { fix, id } = await beginStreetRide(page, fr);
  return { page, fr, street, link, open, fix, id, photo, images, google, thumbnail };
}

async function beginStreetRide(page, fr) {
  await fr.getByRole('button', { name: 'Follow me' }).click();
  await page.waitForFunction(() => window.requests.length === 1);
  const { id, watch } = await page.evaluate(() => window.requests[0].msg.payload);
  assert.equal(watch, true);
  const fix = async (fraction, accuracy = 5) => {
    const point = [121.533 + 0.004 * fraction, 25.029 + 0.003 * fraction];
    await page.evaluate(([id, [longitude, latitude], accuracy]) => {
      window.send('location', { id, coords: { longitude, latitude, accuracy, heading: 50, speed: 4 }, timestamp: Date.now() });
    }, [id, point, accuracy]);
    await expectFix(fr, point);
  };
  return { fix, id };
}

test('Street View opens only on request, returns to the stop and keeps a single GPS watch', options, async () => {
  const src = 'https://www.google.com/maps/embed?pb=!4v123!6m8!1m7!1sDemo';
  const { page, fr } = await openHosted('bike', ({ cfg }) => {
    cfg.links = { approach: true, streetviewEmbeds: { 'places:park': src } };
  }, true);
  const google = [];
  await page.route('https://www.google.com/**', route => {
    google.push([route.request().url(), route.request().headers().referer]);
    return route.fulfill({ contentType: 'text/html', body: '<p>Test panorama</p>' });
  });
  const button = name => fr.getByRole('button', { name, exact: true });
  const dialog = fr.locator('dialog.uw-street-view');
  const frame = dialog.locator('iframe');
  const loaded = () => dialog.frameLocator('iframe').getByText('Test panorama').waitFor({ timeout: 5000 });
  await fr.locator('.uw-item-go').first().tap();
  await fr.waitForFunction(() => uw.page().title === 'park' && !uw.map.isMoving());
  assert.deepEqual(google, []);
  await button('Street View').tap();
  await loaded();
  assert.deepEqual(google, [[src, undefined]], 'the preview URL stays private');
  assert.equal(await frame.getAttribute('referrerpolicy'), 'no-referrer');
  assert.match(await frame.getAttribute('allow'), /geolocation 'none'/);
  assert.equal(await dialog.getByRole('link', { name: /Open in Google Maps/ }).getAttribute('target'), '_blank');
  assert.ok(await fr.evaluate(() => uw.page().title === 'Street View' && uw.page().canGoBack && uw.navigate('back')));
  assert.equal(await frame.count(), 0);
  assert.deepEqual(await fr.evaluate(() => uw.state.selected), { layer: 'places', id: 'park' });
  await button('Street View').tap();
  await loaded();
  await button('Back to map').press('Escape');
  assert.ok(await dialog.isHidden());
  await button('Back to route').tap();

  const { fix, id } = await beginStreetRide(page, fr);
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8, 0.9]) await fix(fraction);
  const approach = button('Open Street View near park');
  await approach.waitFor({ timeout: 5000 });
  assert.equal(google.length, 2, 'arrival alone does not load an embed');
  await approach.tap();
  await loaded();
  await fix(1);
  assert.deepEqual(google[2], [src, undefined], 'only the saved panorama is requested');
  assert.deepEqual(await page.evaluate(() => [window.requests.length, window.stops]), [1, []]);
  await dialog.getByRole('button', { name: 'Stop following' }).tap();
  await page.waitForFunction(key => window.stops.includes(key), id, { timeout: 5000 });
  assert.equal(await frame.count(), 0);
  assert.ok(await dialog.isHidden());
});

test('street previews use the saved approach and a credited stop photo without interrupting the ride', options, async () => {
  const { page, fr, street, link, open, fix, id, photo, images, google } = await streetSite();
  await fix(0, 80);
  assert.ok(await street.isHidden(), 'weak GPS cannot identify the approach');
  await fix(0);
  await link.waitFor({ timeout: 5000 });
  assert.match(await street.innerText(), /Passage/);
  const url = new URL(await link.getAttribute('href'));
  assert.equal(url.origin, 'https://www.google.com');
  assert.equal(url.searchParams.get('map_action'), 'pano');
  const [lat, lng] = url.searchParams.get('viewpoint').split(',').map(Number);
  assert.ok(Math.abs(lat - 25.029156) < 0.00001 && Math.abs(lng - 121.533208) < 0.00001, '12 m before the saved passage');
  assert.ok(Math.abs(Number(url.searchParams.get('heading')) - 50) <= 1);
  await fix(0.01);
  assert.equal(await link.getAttribute('href'), url.href, 'the viewpoint never follows the GPS fix');
  await street.locator('.uw-street-dismiss').click();
  await fix(0.02);
  assert.ok(await street.isHidden(), 'the next fix must not reopen a dismissed cue');
  assert.deepEqual(images, [photo.thumb_url], 'the saved thumbnail loads independently of movement');

  // Keep each fix within the progress tracker's continuity window.
  for (const fraction of [0.2, 0.4, 0.6, 0.8, 0.9]) await fix(fraction);
  await open.waitFor({ timeout: 5000 });
  assert.match(await street.innerText(), /Park gate/, 'the note supplies the label for the existing visit');
  assert.match(await street.innerText(), /Test Photographer/);
  assert.match(await street.innerText(), /CC BY-SA 4\.0/);
  assert.deepEqual(images, [photo.thumb_url], 'the full photo waits for a tap');
  await fr.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function () {
      if (this.classList.contains('uw-viewer-img')) await new Promise(resolve => { window.finishDecode = resolve; });
      return decode.call(this);
    };
  });
  await open.click();
  await fr.waitForFunction(() => !!window.finishDecode, null, { timeout: 5000 });
  assert.ok(await fr.locator('.uw-viewer-stage canvas').isVisible(), 'keep the preview through decode');
  await fr.evaluate(() => window.finishDecode());
  const viewer = fr.locator('.uw-viewer.is-loaded');
  await viewer.waitFor({ timeout: 5000 });
  assert.equal(await viewer.locator('.uw-viewer-credit a').getAttribute('href'), photo.viewer_url);
  assert.deepEqual(images, [photo.thumb_url, photo.sd_url]);
  await viewer.getByRole('button', { name: 'Close photo' }).click();
  await fr.locator('.uw-viewer').waitFor({ state: 'detached', timeout: 5000 });
  assert.ok(await open.evaluate(el => document.activeElement === el), 'return focus to the photo trigger');
  await expectPrivateCamera(fr);
  assert.deepEqual(await page.evaluate(() => [window.requests.length, window.stops]), [1, []]);

  // A lost connection should leave the small version visible and Stop within reach.
  await page.route(photo.sd_url, route => route.abort());
  await open.click();
  await fr.locator('.uw-viewer-title', { hasText: 'Preview only' }).waitFor({ timeout: 5000 });
  assert.ok(await fr.locator('.uw-viewer-stage canvas').isVisible());
  await fr.getByRole('dialog').getByRole('button', { name: 'Stop following' }).click();
  await page.waitForFunction(() => window.stops.length > 0, null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.stops), [id]);
  assert.ok(await fr.locator('.uw-viewer').isHidden());
  assert.ok(await street.isHidden());
  assert.deepEqual(google, [], 'a Street View link makes no Google requests before the rider opens it');
});

test('street previews open a synthetic 360° in the built-in viewer and survive GPS progress', options, async () => {
  const { page, fr, street, open, fix, id, thumbnail } = await streetSite(true);
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8, 0.9]) await fix(fraction);
  assert.ok(await street.isHidden(), 'no fallback link while waiting when Street View is disabled');
  thumbnail.resolve();
  await open.waitFor({ timeout: 5000 });
  await Promise.all([page.waitForRequest('**/engine/pano.js', { timeout: 8000 }), open.click({ timeout: 5000 })]);
  const pano = fr.locator('.uw-viewer.is-loaded .uw-pano-canvas');
  await pano.waitFor({ timeout: 8000 });
  await pano.press('ArrowRight');
  await fr.getByRole('button', { name: 'Face the landmark' }).click();
  await fix(1);
  assert.ok(await pano.isVisible(), 'GPS updates must not close an explicitly opened photo');
  await page.keyboard.press('Escape');
  await pano.waitFor({ state: 'detached', timeout: 5000 });
  assert.ok(await open.isHidden());
  const stop = fr.getByRole('button', { name: 'Stop following' });
  assert.ok(await fr.locator('.uw-handle').evaluate(el => document.activeElement === el));
  await openGuidance(fr);
  await stop.click();
  await page.waitForFunction(key => window.stops.includes(key), id, { timeout: 5000 });
});

// Inspect the forward leg in screen space, independent of the chevrons' current animation phase.
async function expectRouteFlow(fr, line, { checkJoin = false, layer = 'uw-walk', dark = false } = {}) {
  const flow = fr.locator('canvas.uw-route-flow');
  await flow.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await flow.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  await fr.waitForFunction(async ([[from, to], checkJoin, layer, dark]) => {
    const map = uw.map, canvas = document.querySelector('canvas.uw-route-flow');
    if (map.isMoving() || !canvas?.width || !canvas.height) return false;
    const color = dark ? '#9365ef' : '#7044cc';
    const paint = map.getPaintProperty(layer, 'line-color');
    const opacity = map.getPaintProperty(layer, 'line-opacity');
    const inkColor = paint[0] === 'get' ? (await map.getSource(layer).getData()).features[0]?.properties[paint[1]] : paint.at(-1);
    if (inkColor !== color || opacity[2] !== (dark ? 0.63 : 0.53)) return false;
    const rgb = parseInt(color.slice(1), 16);
    const a = map.project(from), b = map.project(to);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let ink = 0, white = 0, fading = 0;
    for (let d = 20; d < 155; d++) {
      const x = Math.floor((a.x + (b.x - a.x) * d / length) * width / canvas.clientWidth);
      const y = Math.floor((a.y + (b.y - a.y) * d / length) * height / canvas.clientHeight);
      const i = (y * width + x) * 4;
      if (pixels[i + 3] > 30 && pixels[i + 3] < 225) fading++;
      if (pixels[i + 3] < 40) continue;
      if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 220) white++;
      else if ((pixels[i] << 16 | pixels[i + 1] << 8 | pixels[i + 2]) === rgb) ink++;
    }
    // The entire walking highlight fits here. A hard end would have at most
    // one partially transparent pixel on the centreline.
    return ink > 10 && white > 0 && (!checkJoin || fading >= 10);
  }, [line, checkJoin, layer, dark], { timeout: 5000 });
  assert.equal(await fr.locator('.uw-me').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(0, 122, 204)');
}

// Exercise both travel profiles against an offline OSRM response. The rider chooses to skip the park.
for (const mode of ['foot', 'bike']) {
  test('manual reroute (' + mode + ') needs consent, follows remaining visits and leaves the saved loop intact', options, async () => {
    const { page, fr } = await openHosted(mode, ({ cfg }) => {
      cfg.links = { approach: true };
      cfg.layers.find(l => l.type === 'route').style = { color: 'route' };
      // The trip's home view is much wider than today's route.
      cfg.view.bounds = [[121.35, 24.88], [121.72, 25.24]];
    });
    const base = [121.533, 25.029], park = [121.537, 25.032], cafe = [121.538, 25.028], away = [121.532, 25.029];
    const expected = mode === 'bike' ? [away, cafe, base] : [away, park, cafe, base];
    const requests = [];
    let pending = Promise.withResolvers();
    closers.push(() => pending.resolve());
    const provider = 'https://routing.openstreetmap.de/**';
    await page.route(provider, async (route) => {
      const url = new URL(route.request().url());
      const coordinates = decodeURIComponent(url.pathname.split('/').at(-1)).split(';').map((p) => p.split(',').map(Number));
      requests.push(coordinates);
      await pending.promise;
      await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: {
        code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates }, duration: 600, distance: 1500 }],
        waypoints: coordinates.map((location) => ({ location, distance: 0 })),
      } });
    });
    const button = (name) => fr.getByRole('button', { name, exact: true });
    const reroute = button('Reroute');
    const dialog = fr.getByRole('dialog');
    const next = dialog.getByRole('combobox', { name: 'Next stop' });
    const update = async () => {
      const [sent] = await Promise.all([page.waitForRequest(provider, { timeout: 5000 }), button('Update route').click()]);
      assert.ok(await reroute.isDisabled(), 'one request at a time');
      assert.equal(await sent.headerValue('referer'), null, 'the provider must not receive the host link');
      return new URL(sent.url());
    };
    const filters = () => fr.evaluate(() => ['uw-walk', 'uw-walk-casing', 'uw-walk-arrows'].map((id) => window.uw.map.getFilter(id) ?? null));
    const saved = () => fr.evaluate(async () => [
      window.uw.getFeatures('walk')[0].geometry.coordinates,
      (await window.uw.map.getSource('uw-walk').getData()).features[0].geometry.coordinates,
    ]);
    const original = [base, park, cafe, base];
    if (mode === 'foot') await page.emulateMedia({ reducedMotion: 'reduce' });
    const routeStyle = () => fr.evaluate(() => ['uw-walk', 'uw--reroute'].map(id => ({
      color: uw.map.getPaintProperty(id, 'line-color'),
      opacity: uw.map.getPaintProperty(id, 'line-opacity'),
      arrows: uw.map.getLayoutProperty(id + '-arrows', 'visibility') || 'visible',
      arrowOpacity: uw.map.getPaintProperty(id + '-arrows', 'icon-opacity'),
    })));
    const initialStyle = await routeStyle();
    if (mode === 'bike') {
      await button('Preview ride').click();
      assert.equal(await fr.evaluate(() => uw.map.getPaintProperty('uw--walk-trail', 'line-color')), '#7044cc');
      await page.evaluate(() => window.setTheme('dark'));
      await fr.waitForFunction(() => uw.map.getPaintProperty('uw--walk-trail', 'line-color') === '#9365ef');
      await button('End preview').click();
      await page.evaluate(() => window.setTheme('light'));
      await fr.waitForFunction(() => uw.map.getPaintProperty('uw-walk', 'line-color').at(-1) === '#7044cc');
    }
    const expectNormalRoute = async () => {
      await fr.locator('canvas.uw-route-flow').waitFor({ state: 'hidden', timeout: 5000 });
      assert.deepEqual(await routeStyle(), initialStyle, 'restore normal route colors and arrows');
    };
    await button('Follow me').click();
    await page.waitForFunction(() => window.requests.length === 1);
    const { id, watch } = await page.evaluate(() => window.requests[0].msg.payload);
    assert.equal(watch, true);
    const fix = async (point, accuracy) => {
      await page.evaluate(([id, [longitude, latitude], accuracy]) => {
        window.send('location', { id, coords: { longitude, latitude, accuracy }, timestamp: Date.now() });
      }, [id, point, accuracy]);
      // A better fix can replace a weak one at exactly the same point.
      await fr.locator('.uw-gps-status', { hasText: '±' + accuracy + ' m' }).waitFor({ state: 'attached' });
      await expectFix(fr, point);
    };
    assert.ok(await reroute.isDisabled({ timeout: 5000 }), 'waiting for a fix');
    await fix(base, 5);
    const recenter = button('Recenter on my location');
    const checkFullRoute = async (coordinates, layer, viaStop = false) => {
      const full = button('Full route');
      if (viaStop) {
        await button('Expand or collapse panel').click();
        await fr.locator('.uw-item-go').last().click();
        await button('Back to route').click();
      } else await full.click();
      await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getZoom() <= 16, null, { timeout: 5000 });
      assert.ok(await recenter.isVisible() && await full.isHidden());
      await expectNormalRoute();
      assert.ok(await fr.evaluate(line => {
        const top = document.querySelector('.uw-sheet').getBoundingClientRect().top;
        const controls = document.querySelector('.uw-fabs').getBoundingClientRect();
        const points = line.map(ll => uw.map.project(ll));
        const xs = points.map(p => p.x);
        return points.every(p => p.x > 0 && p.x < innerWidth && p.y > controls.bottom && p.y < top) &&
          Math.max(...xs) - Math.min(...xs) > innerWidth * 0.4;
      }, coordinates), 'fit the active line clear of the controls and panel');
      await expectPrivateCamera(fr);
      await recenter.click();
      await expectFix(fr, coordinates[0]);
      // Change the host theme on the same fix, including on the temporary route.
      await expectRouteFlow(fr, coordinates, { layer });
      for (const theme of ['dark', 'light']) {
        await page.evaluate(theme => window.setTheme(theme), theme);
        // The layout arrives by postMessage and the map applies it on the next frame.
        await fr.waitForFunction(t => uw.host.layout.theme === t &&
          document.querySelector('.uw-root').dataset.look === (t === 'dark' ? 'night' : 'day'), theme, { timeout: 5000 });
        await expectRouteFlow(fr, coordinates, { layer, dark: theme === 'dark' });
      }
      assert.deepEqual(await page.evaluate(() => [window.requests.length, window.stops]), [1, []]);
      assert.ok(await recenter.isHidden());
    };
    await expectRouteFlow(fr, original, { checkJoin: mode === 'foot' });
    await checkFullRoute(original, 'uw-walk');
    assert.deepEqual(requests, [], 'Full route and Recenter change only the camera');
    assert.deepEqual(await saved(), [original, original]);
    assert.equal(await page.evaluate(() => window.requests.length), 1);
    await fix(away, 80);
    assert.ok(await reroute.isDisabled(), 'weak GPS');
    await expectNormalRoute();
    await fix(away, 5);
    await fr.locator('.uw-gps-hint', { hasText: 'Off route' }).waitFor({ timeout: 5000 });
    assert.ok(await reroute.evaluate(el => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'),
      'emphasize the manual action without sending a location automatically');
    await expectNormalRoute();
    await reroute.click();
    assert.match(await dialog.innerText(), /location|position/i);
    assert.ok(await dialog.getByRole('heading').evaluate(el => el === document.activeElement),
      'the suggested route is readable before opening the native stop picker');
    await page.keyboard.press('Tab');
    assert.ok(await next.evaluate(el => el === document.activeElement), 'the next stop stays first in tab order');
    assert.match(await dialog.innerText(), /openstreetmap/i);
    assert.equal(await next.inputValue(), '0');
    await button('Cancel').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(requests, [], 'drifting and cancelling must keep the fix local');
    await reroute.click();
    if (mode === 'bike') await next.selectOption('1');
    const url = await update();
    const sentAt = await fr.evaluate(() => performance.now());
    assert.ok(url.pathname.startsWith('/routed-' + mode + '/route/v1/' + mode + '/'));
    assert.equal(url.searchParams.get('overview'), 'full');
    assert.equal(url.searchParams.get('geometries'), 'geojson');
    pending.resolve();

    await fr.waitForFunction(() => window.uw.map.getFilter('uw-walk') && window.uw.map.isSourceLoaded('uw--reroute'), null, { timeout: 5000 });
    const plotted = await fr.evaluate(async () => (await window.uw.map.getSource('uw--reroute').getData()).features[0].geometry);
    assert.deepEqual(requests, [expected]);
    assert.deepEqual(plotted, { type: 'LineString', coordinates: expected });
    await checkFullRoute(expected, 'uw--reroute', mode === 'bike');
    assert.equal(await fr.locator('.uw-guidance-name').innerText(), mode === 'bike' ? 'cafe' : 'park');
    assert.match(await fr.locator('.uw-gps-hint').innerText(), / m$/);
    for (const filter of await filters()) assert.match(JSON.stringify(filter), /loop/);
    assert.deepEqual(await saved(), [original, original]);
    await expectPrivateCamera(fr);
    assert.doesNotMatch(await fr.evaluate(() => decodeURIComponent(location.hash)), /121\.532/);

    // A second update requires consent again. A late reply must not draw the private route after Stop.
    if (mode === 'foot') {
      // An interrupted walk resumes right beside the café. Its approach is too short
      // to infer a visit, but we can still follow the line and warn about a detour.
      const nearby = [121.5381, 25.028];
      await fix(nearby, 5);
      await openGuidance(fr);
      await reroute.click();
      assert.equal(await next.inputValue(), '');
      assert.ok(await button('Update route').isDisabled());
      await next.selectOption('1');
      await fr.waitForFunction((start) => performance.now() - start >= 1000, sentAt);
      pending = Promise.withResolvers();
      await update();
      pending.resolve();
      await fr.locator('.uw-guidance-detail', { hasText: 'New route' }).waitFor({ timeout: 5000 });
      assert.deepEqual(await fr.evaluate(async () => (await window.uw.map.getSource('uw--reroute').getData()).features[0].geometry.coordinates), [nearby, cafe, base]);
      assert.equal(await fr.locator('.uw-guidance-name').innerText(), 'Check next stop');
      assert.deepEqual(requests[1], [nearby, cafe, base]);
      await fix(away, 5);
      await fr.locator('.uw-gps-hint', { hasText: 'Off route' }).waitFor({ timeout: 5000 });
    } else {
      // The new arrival angle depends on a private fix. The only external
      // viewpoint on this replacement leg must be the saved café pin.
      for (let i = 1; i <= 7; i++) await fix(away.map((v, j) => v + (cafe[j] - v) * i / 8), 5);
      const link = new URL(await fr.locator('a.uw-street-open').getAttribute('href', { timeout: 5000 }));
      assert.equal(link.searchParams.get('viewpoint'), '25.028,121.538');
      assert.ok(!link.searchParams.has('heading'));
      await fix(away, 5);
      pending = Promise.withResolvers();
      await openGuidance(fr);
      await reroute.click();
      await next.selectOption('2');
      await fr.waitForFunction((start) => performance.now() - start >= 1000, sentAt); // provider rate limit
      await update();
    }
    await button('Stop following').click();
    await page.waitForFunction(() => window.stops.length > 0, null, { timeout: 5000 });
    pending.resolve();
    // The public plan camera can return after Stop. Wait for the hash debounce and reject the private fix.
    await fr.waitForTimeout(450);
    assert.doesNotMatch(await fr.evaluate(() => decodeURIComponent(location.hash)), /121\.5320*\b/);
    if (mode === 'bike') assert.deepEqual(requests, [expected, [away, base]]);
    assert.deepEqual(await page.evaluate(() => [window.requests.length, window.stops]), [1, [id]]);
    assert.deepEqual(await fr.evaluate(async () => (await window.uw.map.getSource('uw--reroute').getData()).features), []);
    await expectNormalRoute();
    assert.deepEqual(await filters(), [null, null, null]);
    assert.deepEqual(await saved(), [original, original]);
  });
}

function rideWithTurns({ dir }, first = { modifier: 'right', street: 'Bridge' }) {
  const file = path.join(dir, 'data', 'walk.geojson');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.features[0].maneuvers = [
    { index: 1, type: 'turn', ...first },
    { index: 2, type: 'turn', modifier: 'left', street: 'Meadow Street' },
    { index: 3, type: 'arrive', modifier: 'straight' },
  ];
  fs.writeFileSync(file, JSON.stringify(data));
}

test('a running plan previews a runner, shares it and reroutes on foot at the saved pace', options, async () => {
  const { page, fr } = await openHosted('run', ({ cfg, dir }) => {
    cfg.title = cfg.plan.days[0].title = 'Morning run';
    rideWithTurns({ dir });
    const file = path.join(dir, 'data', 'walk.geojson');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    Object.assign(data.features[0].properties, { name: 'Morning run', duration_min: 9, pace_min_km: 5.5 });
    fs.writeFileSync(file, JSON.stringify(data));
  }, true);
  const button = name => fr.getByRole('button', { name, exact: true });
  const runner = fr.locator('canvas.uw-runner');
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://routing.openstreetmap.de/**', async route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    const coordinates = decodeURIComponent(url.pathname.split('/').at(-1)).split(';').map(p => p.split(',').map(Number));
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: {
      code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates }, duration: 1800, distance: 2000 }],
      waypoints: coordinates.map(location => ({ location, distance: 0 })),
    } });
  });
  await page.evaluate(() => {
    window.addEventListener('message', e => {
      if (e.data?.type === 'layout-ack') window.activities = e.data.payload.activities;
    });
    window.setLayout({});
  });
  await page.waitForFunction(() => window.activities?.[0]?.id === 'run');
  assert.equal(await fr.locator('.uw-dayrow-c').innerText(), 'Running · 5:30/km · 2 stops');
  assert.equal(await fr.locator('.uw-day-title').innerText(), 'Est. 1.6 km · 9 min');
  await fr.evaluate(() => { uw.select('places', 'park', { fly: false }); });
  const directions = fr.getByRole('link', { name: /Run there/ });
  assert.equal(new URL(await directions.getAttribute('href')).searchParams.get('travelmode'), 'walking');
  await button('Back to route').tap();
  await fr.evaluate(() => { uw.select('walk', 'loop', { fly: false }); });
  await fr.locator('.uw-cardpanel').getByRole('button', { name: 'Preview run' }).tap();
  await fr.getByRole('group', { name: 'Run preview' }).waitFor();
  await runner.waitFor();
  await button('Pause preview').tap();
  await button('Show overhead view').tap();
  assert.ok(await runner.isHidden());
  await button('Show 3D runner').tap();
  await runner.waitFor();
  await button('End preview').tap();
  assert.equal(await page.evaluate(() => window.requests.length), 0);

  await button('Follow me').tap();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => {
    const coords = { longitude: 121.533, latitude: 25.029, accuracy: 5, heading: 50, speed: 3 };
    window.ride(coords);
    const positions = [
      { ...coords, id: 'me', name: 'Jo', activity: 'run', ageMs: 0 },
      { ...coords, id: 'peer', name: 'Sam', activity: 'run', ageMs: 0, longitude: 121.5333, latitude: 25.029225 },
    ];
    const send = () => window.send('shared-location', { selfId: 'me', positions });
    send();
    window.pulse = setInterval(send, 900);
  });
  await runner.waitFor();
  await fr.locator('.uw-turn').filter({ hasText: 'Bridge' }).waitFor();
  await fr.locator('.uw-member').and(fr.getByRole('button', { name: /Follow Sam · Running/ })).tap();
  await runner.waitFor({ state: 'hidden' });
  await fr.locator('.uw-peer[data-activity="run"]:not([data-self]).has-model').waitFor();
  await button('Back to me').tap();
  await runner.waitFor();
  await openGuidance(fr);
  await button('Reroute').tap();
  await fr.getByRole('heading', { name: 'Reroute this run?' }).waitFor();
  assert.deepEqual(requests, []);
  await button('Update route').tap();
  await fr.locator('.uw-guidance-detail').filter({ hasText: /New route .*11 min/ }).waitFor();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /^\/routed-foot\/route\/v1\/foot\//);
  assert.equal(await fr.evaluate(() => uw.view().cam), null);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await page.evaluate(() => { clearInterval(window.pulse); clearInterval(window.localPulse); });
  assert.deepEqual(errors, []);
});

test('bike preview pauses, jumps between visits and switches cameras without asking for GPS', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  const button = name => fr.getByRole('button', { name, exact: true });
  const rider = fr.locator('canvas.uw-cyclist');
  const cue = fr.locator('.uw-turn');
  const range = fr.locator('.uw-ride-player input[type=range]');
  await button('Preview ride').tap();
  await button('Pause preview').tap();
  await rider.waitFor();
  assert.ok(await button('Play preview').isVisible());
  await button('Change playback speed').tap();
  assert.ok(await button('Playback speed 2×').isVisible());
  assert.match(await cue.innerText(), /Turn right.*Bridge/);
  const start = Number(await range.inputValue());
  await button('Next stop').tap();
  const park = Number(await range.inputValue());
  assert.ok(park > start);
  assert.match(await cue.innerText(), /Turn left.*Meadow Street/);
  await button('Show overhead view').tap();
  assert.ok(await rider.isHidden());
  assert.ok(await fr.locator('.uw-ride-point').isVisible());
  assert.equal(Number(await range.inputValue()), park, 'switching camera keeps the paused position');
  await button('Show 3D cyclist').tap();
  await rider.waitFor();
  await button('Previous stop').tap();
  assert.ok(Number(await range.inputValue()) < park);
  assert.match(await cue.innerText(), /Turn right.*Bridge/);
  await range.press('ArrowRight');
  const seek = Number(await range.inputValue());
  assert.ok(seek > 0);
  await button('Play preview').tap();
  await fr.waitForFunction(value => Number(document.querySelector('.uw-ride-player input').value) > value, seek);
  await button('End preview').tap();
  await button('Preview ride').waitFor();
  assert.equal(await fr.locator('.uw-ride-player, .uw-cyclist, .uw-turn, .uw-turn-status').count(), 0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await button('Preview ride').tap();
  await button('Play preview').waitFor();
  assert.ok(await rider.isHidden() && await fr.locator('.uw-ride-point').isVisible());
  assert.equal(Number(await range.inputValue()), 0);
  await range.press('End');
  assert.match(await cue.innerText(), /Arrived/);
  await button('End preview').tap();
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

function mockSpeech() {
  window.spoken = [];
  window.cancelled = 0;
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {
    constructor(text) { this.text = text; }
  } });
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => [false, true].map(localService => ({ localService, lang: 'en-US' })),
    speak: utterance => spoken.push([utterance.voice?.localService, utterance.text]),
    cancel: () => { window.cancelled++; },
  } });
}

test('live cycling shows turns and a GPS-anchored rider, opts into local speech and releases the screen lock', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  const button = name => fr.getByRole('button', { name, exact: true });
  const rider = fr.locator('canvas.uw-cyclist'), cue = fr.locator('.uw-turn');
  // No real speech synthesis or display power changes. Offer the remote voice first.
  await fr.evaluate(mockSpeech);
  await fr.evaluate(async () => {
    window.locks = [];
    Object.defineProperty(navigator, 'wakeLock', { value: {
      async request(type) {
        locks.push(type);
        return { async release() { locks.push('released'); } };
      },
    } });
    const policy = { allowsFeature: () => false };
    Object.defineProperty(document, 'permissionsPolicy', { value: policy });
    const { keepScreenAwake } = await import('./engine/turn-panel.mjs');
    keepScreenAwake()();
    // Now simulate a host which delegates this capability to the frame.
    policy.allowsFeature = name => name === 'screen-wake-lock';
  });
  assert.deepEqual(await fr.evaluate(() => locks), [], 'no lock request under a restrictive policy');
  await button('Follow me').tap();
  await page.waitForFunction(() => window.requests.length === 1);
  const { id, watch } = await page.evaluate(() => window.requests[0].msg.payload);
  assert.equal(watch, true);
  const fix = (point, accuracy = 5) => page.evaluate(([id, [longitude, latitude], accuracy]) => {
    window.send('location', { id, coords: { longitude, latitude, heading: 50, speed: 5, accuracy }, timestamp: Date.now() });
  }, [id, point, accuracy]);
  // Keep the rider live through GPU startup and voice setup. A single
  // reading can expire before the next tap on a busy test machine.
  await page.evaluate(() => window.ride({ longitude: 121.533, latitude: 25.029, heading: 50, speed: 5, accuracy: 5 }));
  await button('Face north').waitFor();
  await rider.waitFor();
  await cue.waitFor();
  assert.match(await cue.innerText(), /Turn right.*Bridge/);
  const first = await cue.locator('strong').innerText();
  assert.deepEqual(await fr.evaluate(() => [spoken, locks]), [[], ['screen']]);
  await fr.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }
    delete document.hidden;
  });
  assert.deepEqual(await fr.evaluate(() => locks), ['screen', 'released', 'screen']);
  await button('Speak directions').tap();
  const speech = await fr.evaluate(() => spoken);
  assert.equal(speech.length, 1);
  assert.equal(speech[0][0], true, 'uses only a local voice');
  assert.match(speech[0][1], /Turn right.*Bridge/);
  // A bike moving about five metres between GPS fixes used to jump up
  // the screen, then slide backwards as the following camera caught up.
  await page.evaluate(() => clearInterval(window.localPulse));
  await fr.waitForFunction(() => !uw.map.isMoving());
  await rider.evaluate(el => {
    const start = el.getBoundingClientRect();
    window.shifts = [];
    const sample = () => {
      const box = el.getBoundingClientRect();
      window.shifts.push(Math.hypot(box.x - start.x, box.y - start.y));
    };
    uw.map.on('move', sample);
    uw.map.once('moveend', () => uw.map.off('move', sample));
  });
  await fix([121.53304, 25.02903]);
  await fr.waitForFunction(() => window.shifts.length && !uw.map.isMoving());
  assert.ok(await fr.evaluate(() => Math.max(...window.shifts) < 2), 'the rider stays centred during normal GPS steps');
  const moved = [121.5334, 25.0293];
  await fix(moved);
  await fr.waitForFunction(point => {
    const map = uw.map, p = map.project(point), r = document.querySelector('.uw-cyclist')?.getBoundingClientRect();
    // The tyre touches the road 5.25 units above the bottom of the 76-unit canvas.
    return r && !map.isMoving() && map.getPitch() > 0 && Math.hypot(r.left + r.width / 2 - p.x, r.bottom - r.height * 5.25 / 76 - p.y) < 1;
  }, moved, { timeout: 10000 });
  assert.ok(parseInt(await cue.locator('strong').innerText()) < parseInt(first), 'distance counts down to the turn');
  assert.equal(await fr.locator('.uw-me').evaluate(el => getComputedStyle(el).opacity), '0', 'the rider replaces the arrow');
  const before = await cue.innerText();
  await page.evaluate(id => {
    for (const ms of [-5000, 10000]) window.send('location', { id, coords: { longitude: 121.533, latitude: 25.029,
      heading: 120, speed: 5, accuracy: 5 }, timestamp: Date.now() + ms });
    window.ride({ longitude: 121.5334, latitude: 25.0293, heading: 50, speed: 5, accuracy: 6 });
  }, id);
  await fr.locator('.uw-gps-status', { hasText: '±6 m' }).waitFor({ state: 'attached', timeout: 5000 });
  assert.ok(await fr.locator('.uw-gps-status').isHidden());
  assert.equal(await cue.innerText(), before);
  assert.deepEqual(await fr.evaluate(() => spoken), speech, 'no repeat on each GPS update');
  await expectPrivateCamera(fr);
  await page.setViewportSize({ width: 568, height: 264 });
  await fr.waitForFunction(() => {
    const rect = cls => document.querySelector(cls).getBoundingClientRect();
    const turn = rect('.uw-turn'), sheet = rect('.uw-sheet'), rider = rect('.uw-cyclist');
    return !uw.map.isMoving() && turn.top > sheet.bottom && turn.right < rider.left && turn.bottom <= innerHeight;
  }, null, { timeout: 5000 });
  await page.evaluate(() => clearInterval(window.localPulse));
  await fix(moved, 80);
  await fr.locator('.uw-gps-status', { hasText: 'Weak' }).waitFor();
  assert.ok(await rider.isHidden() && await cue.isHidden(), 'no direction suggested on an unreliable fix');
  await button('Stop following').tap();
  await page.waitForFunction(() => window.stops.length === 1);
  assert.deepEqual(await page.evaluate(() => [window.requests.length, window.stops]), [1, [id]]);
  assert.deepEqual(await fr.evaluate(() => locks), ['screen', 'released', 'screen', 'released']);
  assert.equal(await fr.locator('.uw-me, .uw-cyclist, .uw-turn, .uw-turn-status').count(), 0);
  assert.doesNotMatch(await fr.evaluate(() => decodeURIComponent(location.hash)), /121\.5334|25\.0293/);
});

test('shared-location keeps personal turns and opt-in voice through peer, group and overview cameras', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  const button = name => fr.getByRole('button', { name, exact: true });
  const cue = fr.locator('.uw-turn');
  await fr.evaluate(mockSpeech);
  await button('Follow me').tap();
  await page.waitForFunction(() => window.requests.length === 1);
  const fix = (fraction, accuracy = 5) => page.evaluate(([k, accuracy]) => {
    const coords = { longitude: 121.533 + .004 * k, latitude: 25.029 + .003 * k, accuracy, heading: 50, speed: 5 };
    // Keep the personal watch live through camera switches and resizes.
    // Peer snapshots cannot refresh the eight-second voice guidance deadline.
    clearInterval(window.localPulse);
    window.ride(coords);
  }, [fraction, accuracy]);
  await fix(.65); // A mid-ride join needs two forward fixes.
  await fr.locator('.uw-guidance').filter({ hasText: 'Check next stop' }).waitFor();
  await fix(.7);
  await cue.filter({ hasText: 'Bridge' }).waitFor();
  await page.evaluate(() => {
    const positions = [
      { id: 'a', name: 'You', longitude: 121.5358, latitude: 25.0311, activity: 'bike', ageMs: 0, accuracy: 5 },
      { id: 'b', name: 'Leo', longitude: 121.5375, latitude: 25.030, activity: 'bike', ageMs: 0, accuracy: 5, heading: 165 },
    ];
    const send = () => window.send('shared-location', { selfId: 'a', positions });
    send();
    window.pulse = setInterval(send, 900);
  });
  assert.deepEqual(await fr.evaluate(() => spoken), []);
  await button('Speak directions').tap();
  await fr.locator('.uw-member').filter({ hasText: 'Leo' }).tap();
  await button('Back to me').waitFor();
  assert.equal(await cue.locator('small').innerText(), 'You');
  assert.match(await cue.innerText(), /Turn right.*Bridge/);
  assert.deepEqual(await fr.evaluate(() => [spoken.length, cancelled]), [1, 0], 'switching camera does not interrupt or repeat the current instruction');
  assert.ok(await button('Back to me').evaluate(el => {
    const b = el.getBoundingClientRect(), turn = document.querySelector('.uw-turn').getBoundingClientRect();
    const icons = [...el.parentElement.querySelectorAll('button:not([hidden])')].filter(btn => btn !== el);
    return b.width >= 100 && b.height >= 44 && turn.right < b.left && icons.length &&
      parseFloat(getComputedStyle(el).borderBottomLeftRadius) > 0 &&
      icons.every(btn => btn.offsetWidth === 44 && btn.offsetHeight >= 44);
  }), 'the return action is labelled beside the turn and other buttons stay compact');
  const portrait = page.viewportSize();
  for (const [width, height] of [[320, 568], [390, 540]]) {
    await page.setViewportSize({ width, height });
    const back = button('Back to me');
    if (width < 377) assert.ok(await back.evaluate(el =>
      el.offsetWidth === 44 && parseFloat(getComputedStyle(el).borderBottomLeftRadius) === 0
    ), 'the icon-only return action joins the narrow toolbar');
    const north = button('Face north');
    await north.waitFor({ timeout: 5000 });
    const compass = await north.boundingBox(), turn = await cue.boundingBox();
    assert.ok(compass.x >= turn.x + turn.width || compass.y >= turn.y + turn.height,
      'the compass clears the rider’s turn and mute button at ' + width);
  }
  await page.setViewportSize(portrait);
  await fix(.87);
  await fr.waitForFunction(() => spoken.length >= 2);
  assert.match(await fr.evaluate(() => spoken.at(-1)[1]), /In 70 metres, Turn right.*Bridge/);
  await button('Fit group').tap();
  await fix(.97);
  await fr.waitForFunction(() => spoken.length >= 3);
  assert.match(await fr.evaluate(() => spoken.at(-1)[1]), /In 20 metres, Turn right.*Bridge/);
  await button('Full route').tap();
  assert.ok(await cue.isVisible());
  await button('Back to me').tap();
  assert.ok(await cue.locator('small').isHidden());
  assert.equal(await fr.evaluate(() => spoken.length), 3, 'no repeat on overview or recenter');
  await fix(.98, 21);
  await cue.waitFor({ state: 'hidden' });
  await fr.locator('.uw-gps-status', { hasText: 'Weak ±21 m' }).waitFor({ timeout: 5000 });
  assert.equal(await fr.evaluate(() => cancelled), 3, 'a poor fix stops directions');
  await page.evaluate(() => { clearInterval(window.pulse); clearInterval(window.localPulse); });
  assert.equal(await page.evaluate(() => window.requests.length), 1);
});

test('an unavailable rider canvas falls back to overhead and an interrupted setup restores the plan', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  const button = name => fr.getByRole('button', { name, exact: true });
  await fr.evaluate(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...args) {
      return this.classList.contains('uw-cyclist') ? null : get.apply(this, args);
    };
  });
  await button('Preview ride').tap();
  await fr.locator('.uw-ride-point').waitFor();
  assert.ok(await button('Show 3D cyclist').isHidden());
  await page.setViewportSize({ width: 920, height: 480 });
  await fr.waitForFunction(() => document.querySelector('.uw-root').classList.contains('is-side'));
  await button('End preview').tap();
  await button('Preview ride').waitFor();
  assert.ok(await fr.evaluate(() => uw.map.getZoom() < 16.1 && uw.map.getPitch() < 1));
  await fr.evaluate(() => {
    const ease = uw.map.easeTo;
    uw.map.easeTo = function (opts, data) {
      if (data?.uwPreview) {
        this.easeTo = ease;
        throw new Error('test preview failure');
      }
      return ease.call(this, opts, data);
    };
  });
  await button('Preview ride').tap();
  await fr.getByText('Ride preview unavailable.', { exact: false }).waitFor({ timeout: 5000 });
  assert.ok(await button('Preview ride').isVisible());
  assert.equal(await fr.locator('.is-previewing, .uw-ride-player, .uw-ride-point, .uw-turn, .uw-turn-status').count(), 0);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location reveals the phone map once on my first fresh fix, keeping Fit group', options, async () => {
  const { page, fr } = await openHosted('bike', ({ cfg }) => { cfg.layers[0].list = true; }, true);
  const sheet = fr.locator('.uw-sheet');
  const send = ageMs => page.evaluate(ageMs => {
    const peer = { id: 'b', name: 'Leo', latitude: 25.029, longitude: 121.533, accuracy: 5, ageMs: 0, activity: 'bike' };
    const positions = [peer];
    if (ageMs != null) positions.push({ ...peer, id: 'a', longitude: 121.534, ageMs });
    window.send('shared-location', { selfId: 'a', positions });
  }, ageMs);
  await send(null);
  await fr.locator('.uw-member').waitFor();
  assert.equal(await sheet.getAttribute('data-snap'), 'half', 'joining privately leaves the plan open');
  await send(4500);
  await fr.locator('.uw-member.is-stale').waitFor();
  assert.equal(await sheet.getAttribute('data-snap'), 'half', 'a stale fix is not a new share');
  await send(0);
  await fr.waitForFunction(() => uw.state.snap === 'peek' && !uw.map.isMoving());
  assert.equal(await fr.locator('.uw-fit-group').getAttribute('aria-pressed'), 'true');
  assert.equal(await fr.locator('.uw-member[aria-pressed="true"]').count(), 0);
  const portrait = page.viewportSize();
  await page.setViewportSize({ width: 874, height: 357 });
  await fr.waitForFunction(() => uw.state.side);
  assert.ok(await fr.locator('.uw-tabs').isHidden() && await fr.locator('.uw-body').isHidden(), 'the plan stays folded on rotation');
  await fr.locator('.uw-titles').tap();
  await fr.getByRole('tab', { name: 'Plan' }).waitFor();
  await fr.locator('.uw-handle').tap();
  await page.setViewportSize({ width: 1200, height: 480 });
  await fr.locator('.uw-body').waitFor();
  assert.ok(await fr.locator('.uw-handle').isHidden(), 'a wide desktop keeps the full sidebar');
  await page.setViewportSize(portrait);
  await fr.waitForFunction(() => !uw.state.side);
  await fr.getByRole('tab', { name: 'Plan' }).tap();
  await send(null);
  await fr.locator('.uw-peer[data-self]').waitFor({ state: 'detached' });
  await send(0);
  await fr.locator('.uw-peer[data-self]').waitFor({ state: 'attached' });
  assert.equal(await sheet.getAttribute('data-snap'), 'half', 'later fixes respect a reopened plan');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location respects a deliberately expanded plan while waiting for GPS', options, async () => {
  const { page, fr } = await openHosted('bike', undefined, true);
  await fr.locator('.uw-handle').tap();
  await page.evaluate(() => window.send('shared-location', { selfId: 'a', positions: [
    { id: 'a', name: 'Me', latitude: 25.029, longitude: 121.533, accuracy: 5, ageMs: 0, activity: 'bike' },
  ] }));
  await fr.locator('.uw-member').waitFor();
  assert.equal(await fr.evaluate(() => uw.state.snap), 'full');
});

test('shared-location frames and follows a group privately, without starting another watch', options, async () => {
  const { page, fr, siteOrigin } = await openHosted('bike', ({ cfg }) => { cfg.defaultActivity = 'ski'; });
  const errors = [];
  const models = Promise.withResolvers();
  closers.push(() => models.resolve());
  await page.route('**/engine/avatars.mjs', async route => { await models.promise; await route.continue(); });
  page.on('pageerror', e => errors.push(e.message));
  await page.evaluate(() => {
    window.events = [];
    window.addEventListener('message', e => window.events.push(e.data));
    window.setLayout({});
  });
  await page.waitForFunction(() => window.events.some(m => m.type === 'layout-ack' &&
    m.payload.supports.includes('shared-location') && m.payload.activities[0].id === 'bike'));
  const positions = [
    { id: 'a', name: 'Rider', latitude: 25.029, longitude: 121.533, activity: 'bike', heading: 16, accuracy: 5, ageMs: 0 },
    { id: 'b', name: 'Lee', latitude: 25.0301, longitude: 121.5342, activity: 'walk', heading: 45, accuracy: 5, ageMs: 0 },
  ];
  assert.equal(await fr.locator('.uw-party').count(), 0);
  await fr.evaluate(positions => {
    window.dispatchEvent(new MessageEvent('message', { source: parent, origin: new URL(document.referrer).origin,
      data: { source: 'instafy-host', type: 'shared-location', v: 1, payload: { selfId: 'a', positions } } }));
  }, positions);
  assert.equal(await fr.locator('.uw-party').count(), 0);
  assert.equal(await fr.evaluate(() => performance.getEntriesByType('resource').some(r => r.name.endsWith('shared-map.mjs'))), false);
  await page.evaluate(positions => {
    window.people = { selfId: 'a', positions };
    window.broadcast = () => window.send('shared-location', window.people);
    window.broadcast();
    window.pulse = setInterval(window.broadcast, 900);
  }, positions);
  const member = fr.locator('.uw-member').filter({ hasText: 'Lee' });
  await member.waitFor();
  await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getPitch() > 0);
  assert.equal(await fr.locator('.uw-peer').count(), 2);
  assert.equal(await fr.locator('.uw-group-scene').count(), 0, 'controls precede the optional 3D assets');
  assert.equal(await fr.locator('.uw-member-figure .uw-place-icon svg:visible').count(), 2);
  assert.equal(await fr.locator('.uw-peer .uw-course svg:visible').count(), 2);
  assert.match(await member.getAttribute('aria-label'), /Walking · Heading northeast/);
  assert.equal(await member.evaluate(el => el.style.getPropertyValue('--course')), '45deg');
  await page.evaluate(origin => frames[0].postMessage({ source: 'instafy-host', type: 'present', v: 1,
    on: true, share: { location: true } }, origin), siteOrigin);
  await page.waitForFunction(() => window.events.some(m => m.type === 'view'));
  assert.match(await member.innerText(), /m away/);
  assert.equal(await fr.locator('.uw-peer[data-activity="bike"]').count(), 1);
  await member.click();
  await fr.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing() - 45) < 1);
  assert.equal(await member.getAttribute('aria-pressed'), 'true');
  await fr.waitForFunction(() => document.querySelector('.uw-member[aria-pressed="true"]').style.getPropertyValue('--course') === '0deg');
  models.resolve();
  await fr.locator('.uw-peer.has-model[data-activity="walk"]').waitFor();
  const portraits = fr.locator('.uw-member-figure canvas');
  assert.equal(await portraits.count(), 2);
  assert.equal(await fr.locator('.uw-member .uw-place-icon').count(), 0, 'no duplicate activity beside the name');
  assert.equal(await fr.locator('.uw-group-scene').count(), 1);
  assert.ok(await portraits.evaluateAll(nodes => nodes.every(canvas => {
    const ctx = canvas.getContext('2d');
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((channel, i) => i % 4 === 3 && channel > 0) && canvas.closest('[aria-hidden="true"]');
  })), 'the shared renderer supplies visible static thumbnails');
  const original = await member.locator('canvas').elementHandle();
  await page.setViewportSize({ width: 844, height: 390 });
  await fr.waitForFunction(() => uw.state.side);
  assert.equal(await member.getAttribute('aria-pressed'), 'true');
  assert.equal(await original.evaluate(el => el.isConnected), true, 'rotation preserves the portrait');
  await page.evaluate(() => { window.people.positions[1].activity = 'bike'; window.broadcast(); });
  await fr.waitForFunction(old => !old.isConnected, original);
  await member.locator('canvas').waitFor();
  assert.match(await member.getAttribute('aria-label'), /Cycling · Heading northeast/);
  assert.equal(await member.getAttribute('aria-pressed'), 'true');
  await fr.locator('.uw-fit-group').click();
  await fr.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing()) < 1);
  await page.setViewportSize({ width: 320, height: 540 });
  await fr.waitForFunction(() => !uw.state.side && !uw.map.isMoving());
  assert.ok(await fr.locator('.uw-group-members').evaluate(el =>
    el.scrollWidth <= el.clientWidth && [...el.children].every(b => b.offsetHeight >= 44)));
  assert.ok(await fr.evaluate(() => {
    const top = document.querySelector('.uw-sheet').getBoundingClientRect().top;
    return [...document.querySelectorAll('.uw-peer')].every(pin => {
      const box = pin.getBoundingClientRect();
      return !pin.hidden && box.top > 0 && box.bottom < top && box.left > 0 && box.right < innerWidth;
    });
  }));
  assert.equal(await fr.evaluate(() => uw.view().cam), null);
  assert.equal(await fr.evaluate(() => location.hash.includes('@=')), false);
  assert.equal(await fr.evaluate(() => Object.values(sessionStorage).join('').includes('121.5342')), false);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  assert.equal(await page.evaluate(() => window.events.some(m => JSON.stringify(m).includes('121.5342'))), false);
  assert.equal(await page.evaluate(() => window.events.some(m => m.type === 'view' && m.payload.cam)), false);
  await page.evaluate(() => {
    clearInterval(window.pulse);
    window.people.positions = [window.people.positions[1]];
    window.broadcast();
  });
  await fr.locator('.uw-peer[data-self]').waitFor({ state: 'detached' });
  await member.locator('small').filter({ hasText: 'Last seen' }).waitFor();
  const stale = fr.locator('.uw-peer.is-stale.has-model');
  await stale.waitFor();
  assert.equal(await stale.evaluate(el => getComputedStyle(el, '::after').borderTopStyle), 'dashed');
  assert.doesNotMatch(await member.getAttribute('aria-label'), /Heading/);
  await member.locator('.uw-course svg').waitFor({ state: 'hidden' });
  await fr.locator('.uw-party').waitFor({ state: 'detached' });
  assert.equal(await fr.locator('.uw-group-scene,.uw-peer').count(), 0);
  assert.deepEqual(errors, []);
});

async function shareNinePeople(page) {
  await page.evaluate(() => {
    const positions = ['bike', 'ski', 'snowboard', 'walk', 'hike', 'drive', 'ski', 'bike', 'drive'].map((activity, i) => ({
      id: String(i), name: i === 8 ? 'Leo' : 'Rider ' + i, latitude: 25.029, longitude: 121.533,
      accuracy: 5, ageMs: 0, activity,
    }));
    window.people = { selfId: '0', positions };
    window.broadcast = () => window.send('shared-location', window.people);
    window.broadcast();
    window.pulse = setInterval(window.broadcast, 900);
  });
}

test('shared-location keeps activity badges for blank portraits without retrying during motion', options, async () => {
  const { page, fr } = await openHosted('bike', null, true);
  await fr.evaluate(() => {
    const gl = WebGL2RenderingContext.prototype;
    const read = gl.readPixels;
    window.portraitReads = 0;
    gl.readPixels = function (...args) {
      if (this.canvas.classList?.contains('uw-group-scene')) {
        const n = ++window.portraitReads;
        if (n === 6 || n === 9) { args[6].fill(0); return; }
      }
      return read.apply(this, args);
    };
  });
  // The host and frame should stay in one location lifetime through GPU setup.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  await shareNinePeople(page);
  await fr.locator('canvas.uw-group-scene').waitFor({ state: 'attached' });
  await page.clock.runFor(64);
  await fr.getByRole('button', { name: '9 people' }).tap();
  const list = fr.getByRole('dialog', { name: 'Follow someone' });
  const portraits = list.locator('.uw-member-figure canvas');
  await portraits.nth(6).waitFor({ state: 'attached' });
  assert.equal(await portraits.count(), 7);
  assert.equal(await list.locator('.uw-member-figure .uw-place-icon svg').count(), 2);
  await page.evaluate(() => { window.people.positions[1].latitude += .0004; window.broadcast(); });
  await list.locator('.uw-member').filter({ hasText: 'Rider 1' }).getByText(/m away/).waitFor();
  await page.clock.runFor(64);
  assert.equal(await fr.evaluate(() => window.portraitReads), 9, 'one snapshot per member');
  await page.evaluate(() => { window.people.positions[5].activity = 'bike'; window.broadcast(); });
  await list.getByRole('button', { name: /Follow Rider 5 · Cycling/ }).waitFor({ state: 'attached' });
  await page.clock.runFor(64);
  await list.locator('.uw-member').filter({ hasText: 'Rider 5' }).locator('canvas').waitFor({ state: 'attached' });
  assert.equal(await fr.evaluate(() => window.portraitReads), 10, 'an activity change requests a new portrait');
});

test('shared-location keeps the name, age and count readable on stale group pins', options, async () => {
  const { page, fr } = await openHosted('bike', null, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  for (const [name, more] of [['Leo', 8], ['Nora', 2]]) {
    const positions = Array.from({ length: more + 1 }, (_, i) => ({
      id: String(i), name: i ? 'Rider ' + i : name, latitude: 47.2644, longitude: 11.3858,
      accuracy: 5, ageMs: i ? 0 : 6100, activity: 'bike',
    }));
    await page.evaluate(positions => window.send('shared-location', { selfId: 'viewer', positions }), positions);
    await fr.locator('.uw-member.is-stale strong').filter({ hasText: name }).waitFor();
    await page.clock.runFor(64);
    const pin = fr.locator('.uw-peer.is-stale:visible');
    const caption = pin.locator('span[data-more="+' + more + '"]:visible');
    assert.equal(await caption.textContent(), name + ' · 6s ago');
    assert.ok(await caption.evaluate(el => {
      const b = el.querySelector('b');
      return b.scrollWidth <= b.clientWidth && el.scrollWidth <= el.clientWidth &&
        el.getBoundingClientRect().width <= 112 && getComputedStyle(el, '::after').content.includes(el.dataset.more);
    }), name + ' fits with age and count inside the reserved 112 px');
    const label = await pin.getAttribute('aria-label');
    assert.ok(label.includes(name) && label.includes(more + ' more') && label.includes('Last seen 6s ago'));
  }
});

test('shared-location counts nine people at one point and follows any of them from a live list', options, async () => {
  const { page, fr } = await openHosted('bike', undefined, true);
  await page.setViewportSize({ width: 320, height: 640 });
  await shareNinePeople(page);
  const list = fr.getByRole('dialog', { name: 'Follow someone' });
  const count = fr.getByRole('button', { name: '9 people' });
  await count.waitFor();
  await fr.locator('.uw-peer:visible span[data-more="+8"]').waitFor();
  const cluster = fr.locator('.uw-peer:visible');
  assert.equal(await cluster.count(), 1);
  await fr.waitForFunction(() => !uw.map.isMoving());
  const repaint = await cluster.evaluate(async pin => {
    const peers = document.querySelectorAll('.uw-peer[hidden]');
    let changes = 0;
    const observer = new MutationObserver(records => { changes += records.length; });
    for (const peer of peers) observer.observe(peer, { attributeFilter: ['hidden'] });
    const before = pin.style.transform;
    uw.map.panBy([10, 0], { duration: 0 });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    observer.disconnect();
    return { hidden: peers.length, changes, moved: pin.style.transform !== before };
  });
  assert.deepEqual(repaint, { hidden: 8, changes: 0, moved: true }, 'a moving cluster keeps its other pins hidden');
  await cluster.tap();
  await list.waitFor();
  assert.equal(await list.locator('.uw-member').count(), 9);
  const sheet = fr.locator('.uw-sheet');
  assert.equal(await sheet.isVisible(), false, 'the picker replaces the sheet instead of leaving an empty footer');
  assert.ok(await list.evaluate(el => {
    const r = el.getBoundingClientRect();
    return Math.abs(r.bottom - innerHeight) < 1 && r.width === innerWidth &&
      [...el.querySelectorAll('.uw-member')].every(button => button.offsetHeight >= 44);
  }), 'the list docks to the bottom on a narrow phone and keeps full touch targets');
  await page.setViewportSize({ width: 640, height: 320 });
  await fr.waitForFunction(() => uw.state.side);
  assert.ok(await list.evaluate(el => {
    const r = el.getBoundingClientRect(), panel = document.querySelector('.uw-sheet').getBoundingClientRect();
    return r.left === panel.left && r.width === panel.width && r.top >= 0 && r.bottom <= innerHeight;
  }), 'the same list occupies the side panel after rotation');
  assert.ok(await list.locator('.uw-group-members').evaluate(el =>
    el.scrollTop === 0 && el.firstElementChild.getBoundingClientRect().top >= el.getBoundingClientRect().top));
  await list.getByRole('button', { name: /Follow Leo · Driving/ }).tap();
  await list.waitFor({ state: 'detached' });
  assert.equal(await sheet.isVisible(), true);
  await fr.locator('.uw-member[aria-pressed="true"]').filter({ hasText: 'Leo' }).waitFor();
  await fr.locator('.uw-peer:visible span[data-more="+8"]').filter({ hasText: 'Leo' }).waitFor();
  await count.tap();
  await page.evaluate(() => { window.people.positions.pop(); window.broadcast(); });
  await list.locator('.uw-member').filter({ hasText: 'Leo' }).waitFor({ state: 'detached' });
  assert.equal(await list.locator('.uw-member').count(), 8);
  await page.keyboard.press('Escape');
  await list.waitFor({ state: 'detached' });
  assert.equal(await sheet.isVisible(), true);
  await fr.getByRole('button', { name: '8 people' }).tap();
  await page.evaluate(() => {
    clearInterval(window.pulse);
    window.people.positions = [];
    window.broadcast();
  });
  await list.waitFor({ state: 'detached' });
  assert.equal(await fr.locator('.uw-party,.uw-peer,.uw-group-scene').count(), 0);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location keeps the next turn visible while choosing a person during guidance', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  await page.setViewportSize({ width: 320, height: 568 });
  await fr.getByRole('button', { name: 'Follow me', exact: true }).tap();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => window.ride({ longitude: 121.533, latitude: 25.029, accuracy: 5, heading: 50, speed: 5 }));
  const cue = fr.locator('.uw-turn');
  await cue.waitFor();
  await shareNinePeople(page);
  const count = fr.getByRole('button', { name: '9 people' });
  await count.waitFor();
  const actions = fr.locator('.uw-gps-bar button:visible');
  assert.equal(await actions.count(), 0, 'route actions collapse on course');
  await openGuidance(fr);
  assert.ok(await actions.evaluateAll(buttons => {
    const [route, end] = buttons.map(b => b.getBoundingClientRect());
    return route.height >= 44 && route.height === end.height && route.top === end.top &&
      route.right < end.left && Math.abs(route.width - end.width) <= 1;
  }), 'equal route actions stay on one row above the group');
  await fr.locator('.uw-handle').tap();
  await count.tap();
  const list = fr.getByRole('dialog', { name: 'Follow someone' });
  await list.waitFor();
  const turn = await cue.boundingBox();
  assert.ok(turn.y + turn.height <= (await list.boundingBox()).y);
  await page.setViewportSize({ width: 640, height: 320 });
  await fr.waitForFunction(() => uw.state.side);
  const panel = await list.boundingBox();
  assert.ok(panel.x + panel.width <= (await cue.boundingBox()).x);
  await list.getByRole('button', { name: 'Close people' }).tap();
  await count.waitFor();
  assert.equal(await actions.count(), 0);
  await openGuidance(fr);
  assert.equal(await actions.count(), 2);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await page.evaluate(() => { clearInterval(window.pulse); clearInterval(window.localPulse); });
});

test('shared-location moves the street and followed bike together across a one-second GPS interval', options, async () => {
  const { page, fr } = await openHosted('bike', null, true);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  const bike = { activity: 'bike', longitude: 11.3858, ageMs: 0, accuracy: 5 };
  const send = (metres, heading = 0) => page.evaluate(payload => window.send('shared-location', payload), {
    selfId: 'a', positions: [
      { ...bike, heading, id: 'a', name: 'Jo', latitude: 47.2644 + metres / 111320 },
      { ...bike, heading, id: 'b', name: 'Leo', latitude: 47.2644 + (60 + metres) / 111320 },
    ],
  });
  const sample = () => fr.evaluate(() => {
    const pin = document.querySelector('.uw-peer:not([data-self])');
    const anchor = new DOMMatrixReadOnly(getComputedStyle(pin).transform);
    return { street: uw.map.project([11.3858, 47.2644]).y, rider: anchor.m42 };
  });
  await send(0);
  const leo = fr.locator('.uw-member').filter({ hasText: 'Leo' });
  await leo.waitFor({ state: 'attached' });
  await leo.evaluate(button => button.click());
  await page.clock.fastForward(968);
  await page.clock.runFor(32);
  const start = await sample();
  await send(5);
  await fr.waitForFunction(() => uw.map.isMoving(), null, { polling: 50 });
  const samples = [start];
  for (let i = 0; i < 4; i++) {
    await page.clock.fastForward(208);
    await page.clock.runFor(32);
    samples.push(await sample());
  }
  for (let i = 1; i < samples.length; i++) {
    assert.ok(samples[i].street - samples[i - 1].street > 1, 'no late pause before the next fix');
    assert.ok(Math.abs(samples[i].rider - start.rider) < 1, 'the bike stays steady over the moving street');
  }
  await page.clock.fastForward(500);
  await page.clock.runFor(32);
  assert.equal(await fr.evaluate(() => uw.map.isMoving()), false, 'no movement beyond the last point');

  await send(0, 180);
  await fr.waitForFunction(() => uw.map.isMoving(), null, { polling: 50 });
  await page.clock.fastForward(592);
  await page.clock.runFor(32);
  const bearing = await fr.evaluate(() => uw.map.getBearing());
  const course = await leo.evaluate(button => parseFloat(button.style.getPropertyValue('--course')));
  assert.ok(Math.abs(bearing - 90) < 5, 'the camera is halfway through the U-turn');
  assert.ok(Math.abs(course) < 6, 'the rider turns with the camera');
});

// The marker or its callout can travel to a new fix without a camera animation.
async function waitForPeerAt(fr, { longitude, latitude }, self) {
  await fr.waitForFunction(({ longitude, latitude, self }) => {
    const pin = document.querySelector(self ? '.uw-peer[data-self]' : '.uw-peer:not([data-self])');
    if (!pin || pin.hidden || uw.map.isMoving()) return false;
    const fix = uw.map.project([longitude, latitude]);
    const box = pin.getBoundingClientRect(), lead = pin.querySelector('i');
    let x = box.left + box.width / 2;
    if (!lead.hidden) {
      const line = lead.getBoundingClientRect();
      x = x > fix.x ? line.left : line.right;
    }
    return Math.hypot(x - fix.x, box.top + box.height / 2 - fix.y) < .5;
  }, { longitude, latitude, self });
}

// Place the first member beside the person currently being followed.
async function moveBeside(page, fr, member, selected, dx) {
  const position = await fr.evaluate(({ member, selected, dx }) => {
    const p = uw.map.project([selected.longitude, selected.latitude]);
    const { lng, lat } = uw.map.unproject([p.x + dx, p.y]);
    return { ...member, longitude: lng, latitude: lat };
  }, { member, selected, dx });
  await page.evaluate(pos => { Object.assign(window.people.positions[0], pos); window.broadcast(); }, position);
  await waitForPeerAt(fr, position, true);
}

test('shared-location shows a named pin until movement establishes the cyclist’s course', options, async () => {
  const { page, fr } = await openHosted('bike', null, true);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  const pin = fr.locator('.uw-peer');
  const send = metres => page.evaluate(payload => window.send('shared-location', payload), {
    selfId: 'viewer', positions: [{ id: 'b', name: 'Leo', activity: 'bike', longitude: 11.3858,
      latitude: 47.2644 + metres / 111320, accuracy: 5, ageMs: 0 }],
  });
  const advance = async ms => {
    await page.clock.fastForward(ms - 32);
    await page.clock.runFor(32);
  };
  const neutral = async () => {
    assert.equal(await pin.getAttribute('aria-label'), 'Focus on Leo · Cycling');
    assert.equal(await pin.locator('span:visible').textContent(), 'Leo');
    assert.ok(await pin.locator('.uw-course').isVisible() && await pin.locator('.uw-course svg').isHidden());
  };
  await send(0);
  await fr.locator('.uw-group-scene').waitFor({ state: 'attached' });
  await advance(1000);
  await neutral();
  await pin.evaluate(el => el.click());
  await advance(1000);
  await send(4); // Still inside the two 5 m accuracy circles, even while the pin moves.
  await fr.waitForFunction(() => uw.map.isMoving(), null, { polling: 50 });
  await advance(500);
  await neutral();
  await advance(500);
  await send(12);
  await fr.locator('.uw-member[aria-label*="Heading north"]').waitFor();
  await advance(1300);
  assert.ok(await fr.locator('.uw-peer.has-model.has-course').isVisible());
  await advance(3000);
  assert.ok(await fr.locator('.uw-peer.is-stale.has-model:not(.has-course)').isVisible());
  await send(12); // A stationary return after a gap must not revive the old direction.
  await fr.locator('.uw-member:not(.is-stale)').waitFor();
  await advance(1000);
  await neutral();
  await send(0);
  await fr.locator('.uw-member[aria-label*="Heading south"][aria-pressed="true"]').waitFor();
  await advance(1300);
  assert.ok(await fr.locator('.uw-peer.has-model.has-course').isVisible());
  assert.ok(await fr.evaluate(() => Math.abs(Math.abs(uw.map.getBearing()) - 180) < 1));
});

test('shared-location releases a reduced-motion callout once the two pin targets separate', options, async () => {
  const { page, fr } = await openHosted('bike', null, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const me = { id: 'a', name: 'Jo', activity: 'bike', longitude: 11.3858, latitude: 47.2644, ageMs: 0, accuracy: 5 };
  const send = latitude => page.evaluate(positions => window.send('shared-location', { selfId: 'a', positions }),
    [me, { ...me, id: 'b', name: 'Leo', latitude }]);
  await send(me.latitude);
  await fr.getByRole('button', { name: /^Follow my position/ }).tap();
  await fr.locator('.uw-peer.is-callout:not([data-self])').waitFor();

  // 60 px clears the 44 px tap targets but would still overlap two 3D riders.
  const latitude = await fr.evaluate(({ longitude, latitude }) => {
    const { x, y } = uw.map.project([longitude, latitude]);
    return uw.map.unproject([x, y - 60]).lat;
  }, me);
  await send(latitude);
  await fr.waitForFunction(() => {
    const [a, b] = document.querySelectorAll('.uw-peer:not([hidden])');
    return b && Math.abs(a.getBoundingClientRect().y - b.getBoundingClientRect().y) > 59;
  });
  assert.equal(await fr.locator('.uw-peer:not(.has-model):not(.is-callout):visible').count(), 2);
});

test('shared-location keeps both bikes on their fixes and sizes them by camera depth', options, async () => {
  const { page, fr } = await openHosted('bike', null, true);
  // Same street, 70 m apart. Inspect the anchors actually sent to the
  // group renderer, including when a tap changes the selected person.
  await fr.evaluate(() => {
    const gl = WebGL2RenderingContext.prototype;
    const { clear, uniform3f } = gl;
    gl.clear = function (mask) {
      if (this.canvas.classList?.contains('uw-group-scene')) window.poses = [];
      return clear.call(this, mask);
    };
    gl.uniform3f = function (key, x, y, size) {
      if (this.canvas.classList?.contains('uw-group-scene')) window.poses.push({ x, y, size });
      return uniform3f.call(this, key, x, y, size);
    };
  });
  const a = { id: 'a', name: 'Jo', activity: 'bike', longitude: 11.3858, latitude: 47.2644, heading: 0, ageMs: 0, accuracy: 5 };
  const b = { ...a, id: 'b', name: 'Leo', latitude: a.latitude + .00063 };
  await page.evaluate(positions => {
    window.people = { selfId: 'a', positions };
    window.broadcast = () => window.send('shared-location', window.people);
    window.broadcast();
    window.pulse = setInterval(window.broadcast, 900);
  }, [a, b]);
  const check = async (index, points) => {
    await fr.locator('.uw-member').nth(index).tap();
    await fr.waitForFunction(([index, points]) => {
      if (uw.map.isMoving() || uw.map.getPitch() < 50 || window.poses?.length !== 2 ||
        document.querySelectorAll('.uw-member')[index]?.getAttribute('aria-pressed') !== 'true') return false;
      return points.every(({ longitude, latitude }, i) => {
        const p = uw.map.project([longitude, latitude]), model = window.poses[i];
        return Math.hypot(model.x - p.x, model.y - p.y) < 1;
      });
    }, [index, points]);
    const [main, other] = await fr.evaluate(() => window.poses);
    const names = await fr.locator('.uw-peer:visible span:visible').evaluateAll(nodes =>
      nodes.map(n => n.getBoundingClientRect().toJSON()));
    assert.equal(names.length, 2);
    const [one, two] = names;
    assert.ok(one.bottom <= two.top || two.bottom <= one.top || one.right <= two.left || two.right <= one.left);
    return main.size / other.size;
  };
  const behind = await check(0, [a, b]);
  assert.ok(behind > 1 && behind < 1.3, 'nearer rider appears slightly larger');
  const ahead = await check(1, [b, a]);
  assert.ok(ahead < 1 && ahead > .75, 'selecting the rider in front does not enlarge them');
  // On the Innsbruck ride the second bike used to disappear as early
  // as 40 m. Check both cameras on the approach and after a close pass.
  const setGap = async metres => {
    b.latitude = a.latitude + metres / 111320;
    await page.evaluate(b => { window.people.positions[1] = b; window.broadcast(); }, b);
  };
  await setGap(30);
  await check(0, [a, b]);
  const pairZoom = await fr.evaluate(() => uw.map.getZoom());
  await fr.evaluate(() => {
    window.groupStarts = 0;
    uw.map.on('movestart', e => { if (e.uwGroup) window.groupStarts++; });
  });
  for (const gap of [32.5, 30]) {
    await setGap(gap);
    await waitForPeerAt(fr, b, false);
    assert.ok(Math.abs(await fr.evaluate(() => uw.map.getZoom()) - pairZoom) < .001,
      'half a GPS step of separation jitter must not pump the zoom');
  }
  assert.equal(await fr.evaluate(() => window.groupStarts), 0, 'only the other rider moved');
  await check(0, [a, b]);
  assert.ok(await fr.evaluate(() => window.groupStarts > 0), 'an explicit follow still reframes the map');
  await check(1, [b, a]);
  await setGap(5);
  await fr.waitForFunction(() => !uw.map.isMoving() && window.poses.length === 1 &&
    document.querySelector('.uw-peer.is-callout[data-self] span:not([hidden])'));
  const closeZoom = await fr.evaluate(() => uw.map.getZoom());
  await setGap(0);
  await fr.waitForFunction(() => !uw.map.isMoving() &&
    document.querySelector('.uw-peer.is-callout i')?.getBoundingClientRect().width > 0);
  assert.ok(Math.abs(await fr.evaluate(() => uw.map.getZoom()) - closeZoom) < .01,
    'zoom settles before the riders reach the same fix');
  // During the Mariahilf turn the bikes briefly separated by 52px
  // horizontally before crossing the same line again.
  await moveBeside(page, fr, a, b, 52);
  assert.equal(await fr.locator('.uw-peer.is-callout[data-self]').count(), 1, 'a brief swing keeps the label');
  await moveBeside(page, fr, a, b, 65);
  await fr.waitForFunction(() => window.poses.length === 2);
  const beside = await fr.locator('.uw-peer:visible span:visible').evaluateAll(nodes =>
    nodes.map(n => n.getBoundingClientRect().toJSON()));
  assert.equal(beside.length, 2, 'both names stay visible as the bikes ride side by side');
  assert.ok(beside[0].bottom <= beside[1].top || beside[1].bottom <= beside[0].top);
  await page.evaluate(a => { window.people.positions[0] = a; }, a);
  await setGap(30);
  await check(0, [a, b]);
  // Simulate leaving the line to ride alongside the other person.
  Object.assign(b, { latitude: a.latitude, longitude: a.longitude + .0005 });
  await page.evaluate(b => { window.people.positions[1] = b; window.broadcast(); }, b);
  assert.ok(Math.abs(await check(0, [a, b]) - 1) < .001, 'equal depth means equal size');
  await page.evaluate(() => clearInterval(window.pulse));
});

test('shared-location links the overlapping skier or snowboarder to their actual fix', options, async () => {
  const { page, fr } = await openHosted(null, ({ cfg }) => {
    cfg.defaultActivity = 'ski';
    cfg.layers = [];
  }, true);
  // At 30 m separation the bodies overlap when following either person.
  const positions = [
    { id: 'me', name: 'Jo', activity: 'ski', latitude: 47.212475, longitude: 11.336239, heading: 43 },
    { id: 'peer', name: 'Sam', activity: 'snowboard', latitude: 47.212673, longitude: 11.336514, heading: 46 },
  ];
  await page.evaluate(positions => {
    window.people = { selfId: 'me', positions: positions.map(p => ({ ...p, accuracy: 5, ageMs: 0 })) };
    window.broadcast = () => window.send('shared-location', window.people);
    window.broadcast();
    setInterval(window.broadcast, 900);
  }, positions);
  const settleFollow = async (index, bearing) => {
    await fr.waitForFunction(([index, bearing]) =>
      document.querySelectorAll('.uw-member')[index]?.getAttribute('aria-pressed') === 'true' &&
      !uw.map.isMoving() && uw.map.getPitch() > 50 && Math.abs(uw.map.getBearing() - bearing) < 1 &&
      document.querySelectorAll('.uw-peer.has-model:not([hidden])').length === 1 &&
      document.querySelector('.uw-peer.is-callout:not([hidden])'), [index, bearing]);
    // The final camera move schedules the marker transforms for the next frame.
    // Read their geometry after that paint, including when switching people.
    await fr.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  for (const [i, selected] of positions.entries()) {
    if (i === 0) await fr.locator('.uw-member').first().tap();
    else await fr.locator('.uw-peer.is-callout span').tap();
    await settleFollow(i, selected.heading);
    const [main, other] = await fr.evaluate(points => points.map(p => {
      const el = document.querySelector('.uw-peer[data-activity="' + p.activity + '"]');
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const fix = uw.map.project([p.longitude, p.latitude]);
      const line = el.querySelector('i').getBoundingClientRect();
      const endpoint = x > fix.x ? line.left : line.right;
      return { x, offset: Math.abs(x - fix.x), length: line.width, name: !el.querySelector('span').hidden,
        error: Math.hypot(endpoint - fix.x, line.top + line.height / 2 - fix.y), model: el.classList.contains('has-model') };
    }), [selected, positions[1 - i]]);
    assert.ok(main.offset < 1 && main.length === 0, 'followed figure stays on its GPS fix');
    assert.ok(main.model && !other.model && other.length > 0, 'only a name moves aside');
    assert.ok(other.error < 1, 'the line ends at the other GPS fix');
    assert.ok(main.name && other.name, 'both names stay visible');
    if (i === 0) {
      await page.evaluate(() => { window.people.positions[0].heading = 51; window.broadcast(); });
      await settleFollow(i, 51);
      const box = await fr.locator('.uw-peer[data-activity="snowboard"]').evaluate(el => el.getBoundingClientRect().toJSON());
      assert.ok(Math.abs(box.x + box.width / 2 - other.x) < 2, 'a slight turn does not flip the offset to the other side');
    }
  }
  await moveBeside(page, fr, positions[0], positions[1], 48);
  assert.equal(await fr.locator('.uw-peer.is-callout[data-self]').count(), 1, 'a small swing keeps the skier label');
  await moveBeside(page, fr, positions[0], positions[1], 66);
  await fr.waitForFunction(() => document.querySelectorAll('.uw-peer.has-model:not([hidden])').length === 2);
});

test('shared-location skiing shows a lost snowboarder, then resumes without overriding a pan', options, async () => {
  const { page, fr } = await openHosted(null, ({ cfg }) => {
    cfg.defaultActivity = 'ski';
    cfg.layers = [];
  }, true);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const share = (withHeading = false) => page.evaluate(withHeading => {
    const fix = { latitude: 25.029, accuracy: 5, ageMs: 0 };
    window.send('shared-location', { selfId: 'me', positions: [
      { ...fix, id: 'me', name: 'Jo', longitude: 121.533, activity: 'ski' },
      { ...fix, id: 'peer', name: 'Sam', longitude: 121.5342, activity: 'snowboard', heading: withHeading ? 90 : null },
    ] });
  }, withHeading);
  await share(true);
  const sam = fr.locator('.uw-member').filter({ hasText: 'Sam' });
  const pin = fr.locator('.uw-peer[data-activity="snowboard"]');
  await sam.tap();
  assert.match(await pin.getAttribute('aria-label'), /Snowboarding · Heading east/);
  await page.clock.fastForward(4200);
  await sam.getByText('Last seen').waitFor();
  assert.match(await pin.getAttribute('aria-label'), /Last seen/);
  assert.doesNotMatch(await pin.getAttribute('aria-label'), /Heading/);
  await share();
  await sam.getByText(/m away/).waitFor();
  assert.equal(await sam.getAttribute('aria-pressed'), 'true');
  assert.doesNotMatch(await pin.getAttribute('aria-label'), /Heading|Last seen/);
  await fr.evaluate(() => { uw.map.panBy([90, 50], { duration: 0 }); });
  await fr.waitForFunction(() => !uw.map.isMoving() && !document.querySelector('.uw-member[aria-pressed="true"]'));
  const center = await fr.evaluate(() => uw.map.getCenter().toArray());
  await page.clock.fastForward(8100);
  await fr.locator('.uw-party').waitFor({ state: 'detached' });
  assert.equal(await fr.locator('.uw-peer').count(), 0);
  await share();
  await sam.waitFor();
  await fr.waitForFunction(() => !uw.map.isMoving());
  assert.deepEqual(await fr.evaluate(() => uw.map.getCenter().toArray()), center, 'keep my chosen view after signal recovery');
  await fr.getByRole('button', { name: 'Fit group' }).tap();
  assert.notDeepEqual(await fr.evaluate(() => uw.map.getCenter().toArray()), center);
  assert.equal(await fr.evaluate(() => uw.view().cam), null);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location holds the private ride camera until fresh fixes or an explicit stop', options, async () => {
  const { page, fr } = await openHosted('bike', null, true);
  const camera = () => fr.evaluate(() => {
    const m = uw.map;
    return [...m.getCenter().toArray(), m.getZoom(), m.getPitch(), m.getBearing()].map(n => n.toFixed(5));
  });
  const send = async (count, reconnecting = false) => {
    await page.evaluate(({ count, reconnecting }) => {
      const fix = { activity: 'bike', latitude: 25.029, heading: 63, accuracy: 5, ageMs: 0 };
      const positions = [
        { ...fix, id: 'peer', name: 'Leo', longitude: 121.536 },
        { ...fix, id: 'self', name: 'Jo', longitude: 121.534 },
      ].slice(0, count);
      window.send('shared-location', { selfId: 'self', positions, reconnecting });
    }, { count, reconnecting });
    await fr.waitForFunction(count => document.querySelectorAll('.uw-member').length === count && !uw.map.isMoving(), count);
  };
  await fr.waitForFunction(() => !uw.map.isMoving());
  const plan = await camera();
  for (const name of ['You', 'Leo']) {
    await send(2);
    await fr.locator('.uw-member').filter({ hasText: name }).tap();
    await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getPitch() > 50);
    const view = await camera();
    await send(0, true);
    assert.equal(await fr.locator('.uw-peer,.uw-group-scene').count(), 0);
    assert.deepEqual(await camera(), view, 'losing contact must not reset the view to the itinerary');
    await expectPrivateCamera(fr);
    await send(1, true);
    assert.deepEqual(await camera(), view, 'a peer-only recovery must not move the camera');
    await send(0, true);
    await send(0);
    await fr.waitForFunction(() => uw.view().cam !== null);
    assert.deepEqual(await camera(), plan, 'an explicit stop while disconnected restores the public camera');
  }
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

async function openRideRecovery({ sharing = true } = {}) {
  const { page, fr } = await openHosted('bike', null, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  const me = { id: 'person-1', name: 'Nora', latitude: 25.029, longitude: 121.533, accuracy: 5, ageMs: 0, activity: 'bike' };
  const leo = { ...me, id: 'person-2', name: 'Leo', longitude: 121.53587 };
  const moved = { ...leo, longitude: 121.53789 };
  const send = async (positions, reconnecting = false, selfId = me.id) => {
    await page.evaluate(payload => window.send('shared-location', payload), { positions, reconnecting, selfId });
    await fr.waitForFunction(n => document.querySelectorAll('.uw-member').length === n && !uw.map.isMoving(),
      positions.length, { polling: 50 });
  };
  const selected = () => fr.locator('.uw-member[aria-pressed="true"] strong').allTextContents();
  const center = () => fr.evaluate(() => uw.map.getCenter().toArray().map(n => Number(n.toFixed(7))));
  const followLeo = () => fr.getByRole('button', { name: /^Follow Leo / }).tap();
  const gap = async () => {
    await send([], true);
    assert.equal(await fr.locator('.uw-peer,.uw-group-scene').count(), 0);
    assert.equal(await fr.evaluate(() => uw.view().cam), null);
  };

  await send(sharing ? [me, leo] : [leo]);
  await followLeo();
  return { page, fr, me, leo, moved, send, selected, center, followLeo, gap };
}

test('shared-location keeps the followed name and age visible on a mounted phone', options, async () => {
  const { page, fr, me, leo, send } = await openRideRecovery();
  await page.setViewportSize({ width: 874, height: 402 });
  await page.clock.runFor(64);
  await fr.waitForFunction(() => uw.state.side, null, { polling: 50 });
  await page.clock.fastForward(4200);
  const member = fr.locator('.uw-member.is-stale[aria-pressed="true"]');
  for (const name of ['Leo', 'Nora']) {
    await send([me, { ...leo, name, ageMs: 4200 }]);
    await member.locator('strong').filter({ hasText: name }).waitFor();
    assert.equal(await member.locator('small').innerText(), '4s ago');
    assert.ok(await member.evaluate(el => {
      const who = el.querySelector('.uw-member-name'), waiting = el.querySelector('.uw-waiting');
      return who?.offsetWidth && waiting?.offsetWidth && who.getBoundingClientRect().right <= waiting.getBoundingClientRect().left &&
        [who, waiting, el.querySelector('strong'), el.querySelector('small')].every(n => n.scrollWidth <= n.clientWidth);
    }), name + ' appears before the waiting state, without clipping either line');
    const self = fr.locator('.uw-sheet .uw-member:not(.is-stale) small');
    assert.ok(await self.evaluate(el => {
      const saved = el.textContent;
      el.textContent = '330 m to finish';
      const fits = el.scrollWidth <= el.clientWidth;
      el.textContent = saved;
      return fits;
    }), 'the waiting state leaves room for the distance to the finish');
    for (const attr of ['aria-label', 'title'])
      assert.equal(await member.getAttribute(attr), 'Waiting for ' + name + '… · Cycling · Last seen 4s ago');
  }
  await page.evaluate(payload => window.send('shared-location', payload),
    { selfId: me.id, positions: [me], lastSeenIds: [leo.id] });
  await member.and(fr.locator(':disabled')).waitFor();
  await page.clock.fastForward(6000);
  assert.equal(await member.locator('small').innerText(), '10s ago');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.clock.runFor(64);
  await fr.waitForFunction(() => !uw.state.side, null, { polling: 50 });
  assert.match(await member.innerText(), /Waiting for Nora/);
  assert.equal(await member.locator('small').innerText(), 'Last seen 10s ago');
});

test('shared-location keeps the followed rider in the list when local expiry beats the host', options, async () => {
  const { page, fr, me, leo, moved, center, selected } = await openRideRecovery();
  const pin = fr.locator('.uw-peer:not([data-self])');
  const member = fr.locator('.uw-member').filter({ hasText: 'Leo' });
  const before = await center();
  const publish = (positions, lastSeenIds) => page.evaluate(payload => window.send('shared-location', payload),
    { selfId: me.id, positions, lastSeenIds });
  await page.clock.fastForward(3800);
  await publish([me, { ...leo, ageMs: 3800 }], []);
  await page.clock.fastForward(1300);
  assert.match(await pin.textContent(), /Leo · 5s ago/);
  assert.match(await member.innerText(), /Waiting for Leo/);
  assert.match(await member.innerText(), /Last seen 5s ago/);
  await page.clock.fastForward(2200);
  await publish([me, { ...leo, ageMs: 7300 }], []);
  await page.clock.fastForward(1000);
  assert.equal(await pin.count(), 0, 'coordinates expire before the next host message');
  assert.equal(await member.isDisabled(), true);
  await publish([me], [leo.id]);
  assert.match(await member.innerText(), /Waiting for Leo/);
  assert.match(await member.innerText(), /Last seen/);
  assert.deepEqual(await center(), before, 'do not switch to my own position while waiting');
  assert.doesNotMatch(await fr.evaluate(() => JSON.stringify([location.href, uw.view(), localStorage, sessionStorage])),
    /@=|person-2|121\.53587/);
  await page.clock.fastForward(2200);
  await page.setViewportSize({ width: 320, height: 680 });
  assert.equal(await member.locator('.uw-member-name').innerText(), 'Leo');
  assert.equal(await member.locator('.uw-waiting').innerText(), 'Waiting');
  assert.equal(await member.locator('small').innerText(), '10s ago');
  assert.equal(await member.getAttribute('aria-label'), 'Waiting for Leo… · Last seen 10s ago');
  assert.ok(await member.evaluate(el => [...el.querySelectorAll('strong,small')].every(
    text => text.scrollWidth <= text.clientWidth)), 'both lines fit on a narrow phone');
  await publish([me, moved], []);
  await pin.waitFor({ state: 'attached' });
  assert.ok(await pin.evaluate(node => node.hidden || !!node.style.transform),
    'a returning rider must not flash at the map origin before projection');
  await page.clock.runFor(48);
  assert.ok(await pin.evaluate(node => !!node.style.transform && !node.hidden));
  assert.equal(await member.isEnabled(), true);
  assert.doesNotMatch(await member.innerText(), /Waiting|Last seen/);
  assert.deepEqual(await selected(), ['Leo']);
  assert.notDeepEqual(await center(), before);
});

test('shared-location lets a private viewer cancel a missing rider follow by panning or withdrawal', options, async () => {
  const { page, fr, me, leo, moved, send, center, selected, followLeo } = await openRideRecovery({ sharing: false });
  const expire = async () => {
    await page.evaluate(payload => window.send('shared-location', payload),
      { selfId: me.id, positions: [], lastSeenIds: [leo.id] });
    await fr.locator('.uw-peer').waitFor({ state: 'detached' });
    assert.match(await fr.locator('.uw-member').innerText(), /Last seen/);
    assert.equal(await fr.evaluate(() => uw.view().cam), null);
  };
  await expire();
  await fr.evaluate(() => { uw.map.panBy([90, 50], { duration: 0 }); });
  const panned = await center();
  await send([moved]);
  await fr.locator('.uw-peer').waitFor({ state: 'attached' });
  assert.deepEqual(await selected(), []);
  assert.deepEqual(await center(), panned);
  await followLeo();
  await expire();
  await send([]); // Explicit withdrawal must clear the label and pending follow immediately.
  assert.equal(await fr.locator('.uw-party').count(), 0);
  await send([leo]);
  assert.deepEqual(await selected(), []);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location follows the same rider again only after a fresh fix in the same session', options, async () => {
  const { page, fr, me, leo, moved, send, selected, center, gap } = await openRideRecovery();
  const start = await center();
  await gap();
  await send([moved], true);
  assert.deepEqual(await selected(), []);
  assert.deepEqual(await center(), start, 'a reconnecting snapshot must not move the camera');
  await send([me, moved]);
  assert.deepEqual(await selected(), ['Leo']);
  assert.ok(Math.abs((await center())[0] - start[0] - (moved.longitude - leo.longitude)) < .00001,
    'the camera tracks the new position');

  const namesake = { ...leo, id: 'person-3', longitude: 121.531 };
  const last = await center();
  await gap();
  await send([me]);
  await page.clock.fastForward(3000);
  await send([namesake, me]);
  assert.deepEqual(await selected(), [], 'a matching display name cannot substitute for the original rider');
  await page.clock.fastForward(3500);
  await send([namesake, { ...leo, ageMs: 4500 }, me]);
  assert.deepEqual(await selected(), [], 'a stale fix cannot resume the camera');
  assert.deepEqual(await center(), last, 'wait for Leo without jumping to another rider or fitting the group');
  await send([leo, me]);
  assert.deepEqual(await selected(), ['Leo']);
  assert.deepEqual(await center(), start);
  await page.clock.fastForward(500);
  assert.equal(await fr.evaluate(() => uw.view().cam), null);
  assert.doesNotMatch(await fr.evaluate(() => JSON.stringify([location.href, uw.view(), localStorage, sessionStorage])),
    /@=|person-[123]|121\.53587|121\.53789/);

  // The host can report the gap after both local timers have already expired.
  await page.clock.fastForward(8100);
  assert.equal(await fr.locator('.uw-peer').count(), 0);
  await gap();
  await send([moved]);
  assert.deepEqual(await selected(), ['Leo'], 'following Leo does not require my own GPS fix');
  await send([me, moved]);
  assert.deepEqual(await selected(), ['Leo']);

  // A fresh upload starts the eight-second wait. Subsequent uploads must
  // neither extend it nor bring an old follow back after the deadline.
  await gap();
  await send([me]);
  await page.clock.fastForward(3000);
  await send([me, namesake]);
  await page.clock.fastForward(3000);
  await send([me]);
  assert.equal(await fr.locator('.uw-fit-group').getAttribute('aria-pressed'), 'false');
  await page.clock.fastForward(2100);
  assert.equal(await fr.locator('.uw-fit-group').getAttribute('aria-pressed'), 'true');
  await send([me, moved]);
  assert.deepEqual(await selected(), []);
  assert.equal(await fr.locator('.uw-fit-group').getAttribute('aria-pressed'), 'true');

  // If the connection drops again, a late peer-only snapshot must not
  // move the camera before Studio confirms the viewer's return.
  await fr.getByRole('button', { name: /^Follow Leo / }).tap();
  const beforeRetry = await center();
  await gap();
  await send([me]);
  await gap();
  await page.clock.fastForward(8100);
  await send([leo], true);
  assert.deepEqual(await center(), beforeRetry);
  await send([me, leo]);
  assert.deepEqual(await selected(), []);
  assert.equal(await fr.locator('.uw-fit-group').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location keeps the selected rider when the rest of the group returns first', options, async () => {
  const { page, fr, me, leo, moved, gap, selected, center } = await openRideRecovery();
  const ada = { ...leo, id: 'person-3', name: 'Ada', longitude: 121.531 };
  const publish = async (positions, lastSeenIds, reconnecting = false) => {
    await page.evaluate(payload => window.send('shared-location', payload),
      { selfId: me.id, positions, lastSeenIds, reconnecting });
    await fr.waitForFunction(n => document.querySelectorAll('.uw-member').length === n && !uw.map.isMoving(),
      positions.length, { polling: 50 });
  };
  const before = await center();
  await gap();
  await publish([ada], [leo.id], true);
  await publish([me, ada], [leo.id]);
  await fr.locator('.uw-member').filter({ hasText: 'Ada' }).waitFor();
  await page.clock.fastForward(4900);
  assert.equal(await fr.locator('.uw-member').filter({ hasText: 'Leo' }).count(), 0);
  assert.deepEqual(await center(), before);
  await publish([me, ada, moved], []);
  assert.deepEqual(await selected(), ['Leo']);
  await gap();
  await publish([me, ada], []);
  await publish([me, ada, leo], []);
  assert.deepEqual(await selected(), [], 'a withdrawal still cancels the follow');
});

test('shared-location follows a roster-confirmed rider across consecutive outages', options, async () => {
  const { page, fr, me, leo, moved, send, gap, selected, center } = await openRideRecovery();
  const publish = (positions, lastSeenIds) => page.evaluate(payload => window.send('shared-location', payload),
    { selfId: me.id, positions, lastSeenIds });
  const before = await center();
  await publish([me], [leo.id]);
  await fr.locator('.uw-member:disabled').waitFor();
  await page.clock.fastForward(8100);
  assert.equal(await fr.locator('.uw-member,.uw-peer').count(), 0);
  await gap();
  await send([{ ...me, ageMs: 1200 }]);
  // The next host request times out after the frame has aged out my fix.
  await page.clock.fastForward(8200);
  assert.equal(await fr.locator('.uw-member,.uw-peer').count(), 0);
  await gap();
  await page.clock.fastForward(10000);
  await send([me]);
  await page.clock.fastForward(6000);
  assert.deepEqual(await center(), before);
  await publish([me, moved], []);
  await fr.locator('.uw-member').filter({ hasText: 'Leo' }).waitFor();
  assert.deepEqual(await selected(), ['Leo']);
  assert.notDeepEqual(await center(), before);

  // A renewed last-seen entry confirms the alias, never a label or point.
  await gap();
  await publish([], [leo.id]);
  await publish([me], [leo.id]);
  await fr.locator('.uw-member').waitFor();
  assert.equal(await fr.locator('.uw-member,.uw-peer').count(), 2);
  await page.clock.fastForward(5100);
  await publish([me], [leo.id]);
  await page.clock.fastForward(3000);
  await publish([me, leo], []);
  await fr.locator('.uw-member').filter({ hasText: 'Leo' }).waitFor();
  assert.deepEqual(await selected(), ['Leo']);

  await gap();
  await publish([me], [leo.id]);
  await fr.locator('.uw-member').waitFor();
  await publish([me], []);
  await send([me, moved]);
  assert.deepEqual(await selected(), [], 'withdrawal cancels the follow even before the deadline');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location resumes a private viewer’s rider or group without GPS', options, async () => {
  const { page, fr, leo, moved, send, selected, center, gap } = await openRideRecovery({ sharing: false });
  const fit = fr.locator('.uw-fit-group');
  const before = await center();
  await gap();
  await send([moved]);
  assert.deepEqual(await selected(), ['Leo']);
  assert.notDeepEqual(await center(), before);

  const jo = { ...leo, id: 'person-3', name: 'Jo' };
  await gap();
  await send([jo]);
  await page.clock.fastForward(5000);
  await send([jo]);
  await page.clock.fastForward(3100);
  assert.equal(await fit.getAttribute('aria-pressed'), 'true');
  await gap();
  await send([jo, moved]);
  assert.equal(await fit.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location cancels a pending rider follow on pan, retarget, stop or viewer change', options, async () => {
  const { page, fr, me, leo, moved, send, selected, center, followLeo, gap } = await openRideRecovery();
  await gap();
  await fr.evaluate(() => { uw.map.panBy([90, 50], { duration: 0 }); });
  const panned = await center();
  await send([me, moved]);
  assert.deepEqual(await selected(), []);
  assert.deepEqual(await center(), panned, 'panning during the gap cancels the follow');

  await followLeo();
  await gap();
  await send([me]);
  await fr.locator('.uw-member').filter({ hasText: 'You' }).tap();
  await send([me, leo]);
  assert.deepEqual(await selected(), ['You'], 'a manual selection wins when Leo returns');

  await followLeo();
  await send([me]);
  await send([me, leo]);
  assert.deepEqual(await selected(), [], 'a rider leaving while I remain online is a departure');

  await followLeo();
  await gap();
  await send([]); // Stop, leave or replace the session before the next fix.
  await send([me, leo]);
  assert.deepEqual(await selected(), [], 'a new session can reuse the same aliases');

  const replacement = { ...me, id: 'person-4' };
  await followLeo();
  await gap();
  await send([], true, replacement.id);
  await send([me, leo]);
  assert.deepEqual(await selected(), [], 'a different viewer on an empty update cancels the follow');

  await followLeo();
  await gap();
  await send([replacement, leo], false, replacement.id);
  assert.deepEqual(await selected(), [], 'a changed viewer cannot inherit the prior follow');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location skiing restores only an explicit You camera after reconnecting', options, async () => {
  const { page, fr } = await openHosted(null, ({ cfg }) => {
    cfg.defaultActivity = 'ski';
    cfg.layers = [];
  }, true);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const me = fr.locator('.uw-member').filter({ hasText: 'You' });
  const sam = fr.locator('.uw-member').filter({ hasText: 'Sam' });
  const fit = fr.getByRole('button', { name: 'Fit group' });
  const share = async (count, reconnecting = false, ageMs = 0) => {
    await page.evaluate(({ count, reconnecting, ageMs }) => {
      const fix = { latitude: 25.029, accuracy: 5, ageMs: 0 };
      const positions = [
        { ...fix, id: 'peer', name: 'Sam', longitude: 121.536, activity: 'snowboard' },
        { ...fix, id: 'me', name: 'Jo', longitude: 121.533, activity: 'ski', ageMs },
      ].slice(0, count);
      window.send('shared-location', { selfId: 'me', positions, ...(reconnecting && { reconnecting }) });
    }, { count, reconnecting, ageMs });
    await fr.waitForFunction(n => document.querySelectorAll('.uw-member').length === n, count, { polling: 50 });
  };
  const lose = async () => {
    await me.tap();
    assert.equal(await me.getAttribute('aria-pressed'), 'true');
    const zoom = await fr.evaluate(() => uw.map.getZoom());
    await share(0, true);
    assert.equal(await fr.locator('.uw-peer').count(), 0);
    return zoom;
  };
  await share(2);
  const zoom = await lose();
  await page.clock.fastForward(40000);
  await share(0, true);
  await share(1, true);
  assert.equal(await sam.getAttribute('aria-pressed'), 'false');
  await share(2, false, 4500);
  assert.equal(await me.getAttribute('aria-pressed'), 'false', 'a stale upload cannot resume the camera');
  await share(2, false, 500);
  await me.and(fr.locator('[aria-pressed="true"]')).waitFor({ timeout: 5000 });
  assert.equal(await fr.evaluate(() => uw.map.getZoom()), zoom);
  assert.equal(await fr.evaluate(() => uw.view().cam), null);

  // A slow host can report the gap only after the frame has aged out our
  // position and then the peer's. Neither expiry should move the camera.
  const last = await fr.evaluate(() => uw.map.getCenter().toArray());
  await page.clock.fastForward(7600);
  await me.waitFor({ state: 'detached' });
  assert.deepEqual(await fr.evaluate(() => uw.map.getCenter().toArray()), last);
  await page.clock.fastForward(500);
  await sam.waitFor({ state: 'detached' });
  assert.equal(await fr.evaluate(() => uw.map.getZoom()), zoom);
  assert.equal(await fr.evaluate(() => uw.view().cam), null);
  await share(0, true);
  await share(2);
  assert.equal(await me.getAttribute('aria-pressed'), 'true');

  await lose();
  await share(1, true);
  await sam.tap();
  await share(2);
  assert.equal(await sam.getAttribute('aria-pressed'), 'true', 'respect a new camera target');
  await lose();
  await fr.evaluate(() => { uw.map.panBy([90, 50], { duration: 0 }); });
  const center = await fr.evaluate(() => uw.map.getCenter().toArray());
  await share(1, true);
  await share(2);
  assert.deepEqual(await fr.evaluate(() => uw.map.getCenter().toArray()), center, 'do not override a pan while disconnected');
  assert.equal(await me.getAttribute('aria-pressed'), 'false');

  await lose();
  await share(0); // Pause, leave or replace the session while disconnected.
  await share(2);
  assert.equal(await fit.getAttribute('aria-pressed'), 'true');
  await lose();
  await fr.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  await share(2);
  assert.equal(await me.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location hiking recovers after a long signal gap without rerouting or guessing the remaining distance', options, async () => {
  const { page, fr } = await openHosted('foot', ({ cfg }) => {
    cfg.plan.kind = 'hikes';
    cfg.plan.days[0].title = 'Ridge';
  }, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60000));
  await fr.getByRole('button', { name: 'Follow me', exact: true }).tap();
  await page.waitForFunction(() => window.requests.length === 1);
  const fix = async (k, accuracy = 5) => {
    await page.clock.fastForward(250);
    await page.evaluate(([k, accuracy]) => {
      const coords = { longitude: 121.533 + .004 * k, latitude: 25.029 + .003 * k, accuracy };
      window.send('location', { id: window.requests[0].msg.payload.id, timestamp: Date.now(), coords });
      window.send('shared-location', { selfId: 'me', positions: [
        { ...coords, id: 'me', name: 'Jo', activity: 'hike', ageMs: 0 },
        { ...coords, id: 'peer', name: 'Sam', longitude: coords.longitude + .0007, activity: 'hike', ageMs: 0 },
      ] });
    }, [k, accuracy]);
  };
  const cue = fr.locator('.uw-gps-hint'), signal = fr.locator('.uw-gps-status');
  const peer = fr.locator('.uw-member').filter({ hasText: 'Sam' });
  await fix(0);
  await cue.filter({ hasText: 'left' }).waitFor();
  await peer.waitFor();
  await page.clock.fastForward(4200);
  await peer.getByText('Last seen').waitFor();
  await fr.locator('.uw-member').filter({ hasText: 'You' }).getByText('Last shared').waitFor();
  assert.match(await signal.textContent(), /Live/);
  await page.clock.fastForward(4000);
  await signal.filter({ hasText: 'Last fix' }).waitFor();
  assert.ok(await cue.isHidden() && await peer.isHidden());
  await page.clock.fastForward(23000);
  await fix(.42);
  await peer.waitFor();
  await cue.filter({ hasText: 'Matching trail' }).waitFor();
  await fix(.44, 58);
  await signal.filter({ hasText: 'Weak' }).waitFor();
  await fix(.48);
  await signal.filter({ hasText: 'Live' }).waitFor();
  await cue.filter({ hasText: 'Matching trail' }).waitFor();
  await fix(.54);
  await cue.filter({ hasText: '1.2 km left' }).waitFor({ timeout: 5000 });
  assert.equal(await fr.getByRole('button', { name: 'Reroute' }).count(), 0);
  assert.ok(await fr.locator('.uw-turn').isHidden());
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  assert.equal(await fr.evaluate(() => uw.view().cam), null);
});

test('shared-location free roam fits a short landscape phone, preserving details and ordinary empty maps', options, async () => {
  let file, driving, blank;
  const { page, fr, siteOrigin } = await openHosted('car', ({ cfg, dir }) => {
    file = path.join(dir, 'map.config.json');
    cfg.defaultActivity = 'ski';
    cfg.title = cfg.plan.days[0].title = 'Drive together';
    driving = JSON.stringify(cfg);
    cfg.layers = [];
    delete cfg.plan;
    blank = { ...cfg, custom: 'custom.js' };
    delete blank.defaultActivity;
    cfg.title = 'Free skiing';
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 640, height: 320 });
  await fr.waitForFunction(() => uw.state.side);
  const sheet = fr.locator('.uw-sheet'), body = fr.locator('.uw-body');
  const prompt = fr.getByText('A blank map, ready to fill');
  const height = () => sheet.evaluate(el => el.getBoundingClientRect().height);
  const send = activity => page.evaluate(activity => {
    window.send('shared-location', { selfId: 'viewer', positions: activity ? [
      { id: 'viewer', name: 'Jo', longitude: 121.533, latitude: 25.029, accuracy: 5, ageMs: 0, activity },
      { id: 'peer', name: 'Sam', longitude: 121.5342, latitude: 25.03, accuracy: 5, ageMs: 0, activity: 'ski' },
    ] : [] });
  }, activity);
  await page.evaluate(() => {
    window.addEventListener('message', ({ data }) => {
      if (data.type === 'layout-ack') window.activities = data.payload.activities;
    });
    window.setLayout({});
  });
  await page.waitForFunction(() => window.activities?.[0]?.id === 'ski');
  assert.equal(await page.evaluate(() => window.activities.length), 7);
  assert.ok(await prompt.isHidden() && await height() < 90);
  await send('ski');
  await fr.locator('.uw-party').waitFor();
  assert.ok(await height() < 135 && await body.isHidden());
  await send('snowboard');
  await fr.locator('.uw-peer[data-self][data-activity="snowboard"]').waitFor({ state: 'attached' });
  assert.equal(await fr.locator('.uw-member-figure canvas, .uw-group-scene').count(), 0);
  assert.equal(await fr.locator('.uw-member-figure .uw-place-icon svg:visible').count(), 2);
  assert.equal(await fr.locator('.uw-member .uw-course svg:visible').count(), 0, 'no invented heading');
  assert.match(await fr.locator('.uw-member').first().getAttribute('aria-label'), /Snowboarding/);
  await fr.evaluate(() => uw.dropPin([121.533, 25.029]));
  await fr.locator('.uw-cardpanel').waitFor({ state: 'visible' });
  assert.ok(await height() > 200);
  await fr.evaluate(() => uw.clearSelection());
  assert.ok(await height() < 135);
  await page.setViewportSize({ width: 320, height: 540 });
  await fr.waitForFunction(() => !uw.state.side);
  await fr.evaluate(() => uw.ui.snap('full'));
  assert.equal(await sheet.getAttribute('data-snap'), 'peek');
  assert.ok(await fr.locator('.uw-handle').isHidden());
  await page.setViewportSize({ width: 640, height: 320 });
  const reload = async (json, name) => {
    fs.writeFileSync(file, json);
    await fr.goto(siteOrigin + '/?instafy_host=studio&fixture=' + name);
    await fr.waitForFunction(() => window.__uwReady && uw.host.layout && uw.state.side);
  };
  await reload(JSON.stringify(blank), 'blank');
  await prompt.waitFor();
  await send('ski');
  await fr.locator('.uw-party').waitFor();
  assert.ok(await prompt.isHidden() && await height() < 135);
  await send(null);
  await prompt.waitFor();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await reload(driving, 'drive');
  await page.waitForFunction(() => window.activities?.[0].id === 'drive');
  assert.ok(await body.isVisible());
  await send('drive');
  await fr.locator('.uw-party').waitFor();
  const toggle = fr.getByRole('button', { name: 'Expand or collapse panel' });
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.ok(await height() < 135 && await body.isHidden());
  assert.ok(await toggle.evaluate(el => el.offsetWidth >= 44 && el.offsetHeight >= 44));
  assert.ok(await fr.getByRole('button', { name: 'Fit group' }).isVisible());
  await fr.evaluate(() => uw.dropPin([121.533, 25.029]));
  await fr.locator('.uw-cardpanel').waitFor();
  assert.ok(await toggle.isHidden());
  await fr.evaluate(() => uw.clearSelection());
  assert.ok(await body.isHidden(), 'closing details restores the folded plan');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await send('bike');
  await fr.locator('.uw-peer[data-self][data-activity="bike"]').waitFor({ state: 'attached' });
  assert.ok(await body.isVisible(), 'new fixes respect the expanded plan');
  const drive = fr.getByRole('button', { name: 'Drive it', exact: true });
  assert.ok(await drive.evaluate(el => {
    const r = el.getBoundingClientRect(), panel = el.closest('.uw-body').getBoundingClientRect();
    return r.height >= 44 && r.top >= panel.top && r.bottom <= panel.bottom && r.bottom <= innerHeight;
  }), 'the main action fits without scrolling beside the group in landscape');
  assert.match(await body.innerText(), /Est. 1.6 km · 20 min/);
  assert.match(await body.innerText(), /By car · 2 stops/);
  assert.doesNotMatch(await body.innerText(), /Day 1|Show on map/);
  await drive.click();
  await fr.locator('.uw-end-preview').waitFor();
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

test('shared-location named routes switch locally, with a common meeting point and accurate arrival', options, async () => {
  const { page, fr } = await openHosted('foot', ({ cfg, coords, dir }) => {
    cfg.plan.kind = 'routes';
    const day = cfg.plan.days[0];
    day.title = 'Walk';
    day.items = day.items.slice(1);
    cfg.plan.days.push({ ...day, title: 'Bike', route: 'ride' });
    cfg.layers.push({ id: 'ride', type: 'route', data: 'data/ride.geojson', title: 'Bike', visible: false });
    for (const [file, mode, points] of [['walk', 'foot', [coords[0], coords[2]]], ['ride', 'bike', coords]]) {
      const line = { type: 'Feature', properties: { id: file, mode }, geometry: { type: 'LineString', coordinates: points } };
      fs.writeFileSync(path.join(dir, 'data', file + '.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [line] }));
    }
  });
  const switcher = fr.getByRole('toolbar', { name: 'Choose route' });
  assert.equal(await switcher.getByRole('button', { name: 'Walk', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => {
    window.events = [];
    window.addEventListener('message', e => window.events.push(e.data));
    window.people = { selfId: 'viewer', positions: [
      { id: 'peer', name: 'Sam', longitude: 121.538, latitude: 25.028, activity: 'bike', ageMs: 0, accuracy: 18 },
    ] };
    window.broadcast = () => window.send('shared-location', window.people);
    window.broadcast();
    window.pulse = setInterval(window.broadcast, 900);
  });
  const member = fr.locator('.uw-member');
  await member.waitFor();
  assert.doesNotMatch(await member.innerText(), /Arrived/);
  await page.evaluate(() => { window.people.positions[0].accuracy = 4; window.broadcast(); });
  await member.getByText('Arrived').waitFor();
  assert.equal(await fr.evaluate(() => uw.state.day), 0, 'a peer cannot choose my route');
  await page.evaluate(() => {
    window.people.positions.push({ ...window.people.positions[0], id: 'viewer', name: 'Alex', longitude: 121.536 });
    window.broadcast();
  });
  await page.waitForFunction(() => window.events.some(m => m.type === 'layout-ack' && m.payload.activities[0].id === 'bike'));
  assert.equal(await fr.evaluate(() => uw.state.day), 1);
  assert.equal(await fr.evaluate(() => uw.state.snap), 'peek');
  await fr.locator('.uw-handle').click();
  assert.doesNotMatch(await switcher.innerText(), /Day|Hike/i);
  assert.match(await member.filter({ hasText: 'Sam' }).innerText(), /Arrived/);
  await switcher.getByRole('button', { name: 'Walk', exact: true }).click();
  await page.evaluate(() => {
    window.people.positions[1].activity = 'walk';
    window.broadcast();
    window.people.positions[1].activity = 'bike';
    window.people.positions[1].longitude = 121.538;
    window.broadcast();
  });
  await member.filter({ hasText: 'You' }).getByText('Arrived').waitFor();
  assert.equal(await fr.evaluate(() => uw.state.day), 0, 'manual route choice wins over new fixes');
  await fr.locator('.uw-member').filter({ hasText: 'Sam' }).click();
  await fr.waitForFunction(() => !uw.map.isMoving() && document.querySelectorAll('.uw-peer i:not([hidden])').length === 1);
  assert.equal(await fr.locator('.uw-peer:visible').count(), 2);
  await page.evaluate(() => {
    clearInterval(window.pulse);
    window.people.positions = [];
    window.broadcast();
  });
  await fr.locator('.uw-party').waitFor({ state: 'detached' });
  assert.equal(await fr.locator('.uw-group-scene,.uw-peer').count(), 0);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
});

function sharedStreet({ coords: [base, park, cafe], dir }) {
  const file = path.join(dir, 'data', 'walk.geojson');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const line = data.features[0], junction = [121.5345, 25.029];
  line.geometry.coordinates = [base, junction, park, cafe, junction, base];
  line.maneuvers = [
    { index: 1, type: 'turn', modifier: 'left', street: 'Bridge' },
    { index: 5, type: 'arrive', modifier: 'straight' },
  ];
  fs.writeFileSync(file, JSON.stringify(data));
}

test('shared-location offers a local decision at the shared entrance and keeps the same watch', options, async () => {
  const { page, fr } = await openHosted('bike', sharedStreet, true);
  const button = name => fr.getByRole('button', { name, exact: true });
  const legs = fr.getByRole('group', { name: 'Are you leaving or returning?' });
  const fix = (longitude, accuracy = 5) => page.evaluate(([longitude, accuracy]) => {
    const coords = { longitude, latitude: 25.029, accuracy };
    window.send('shared-location', { selfId: 'a', positions: ['a', 'b'].map(id => ({
      ...coords, id, name: id, activity: 'bike', ageMs: 0,
    })) });
    window.send('location', { id: window.requests.at(-1).msg.payload.id, timestamp: Date.now(), coords });
  }, [longitude, accuracy]);
  for (const leg of ['Leaving', 'Returning', 'moving']) {
    if (leg === 'Returning') {
      await page.setViewportSize({ width: 844, height: 390 });
      await fr.evaluate(() => uw.map.jumpTo({ zoom: 19 }));
    }
    await button('Follow me').tap();
    await page.waitForFunction(() => window.requests.length > window.stops.length);
    await fix(121.53308);
    await legs.waitFor();
    await fix(121.53303);
    await fix(121.533);
    await fr.locator('.uw-gps-status').filter({ hasText: '5 m' }).waitFor();
    assert.ok(await legs.evaluate(el => [...el.children].every(child => {
      const box = child.getBoundingClientRect();
      return box.height >= 44 && box.width >= 44 && box.right <= el.nextSibling.getBoundingClientRect().left;
    })));
    assert.ok(await fr.locator('.uw-turn').isHidden());
    if (leg === 'moving') {
      await fix(121.533, 25);
      await legs.waitFor({ state: 'hidden' });
      await fix(121.533);
      await legs.waitFor();
      await fix(121.5332);
    } else await button(leg).tap();
    await legs.waitFor({ state: 'hidden' });
    if (leg === 'Returning') {
      await fr.locator('.uw-guidance-detail').filter({ hasText: 'Arrived' }).waitFor();
      assert.ok(await fr.locator('.uw-turn').isHidden());
      assert.ok(await button('Reroute').isHidden());
      assert.ok(await button('Finish').isVisible());
      await fr.locator('.uw-handle').tap();
      assert.ok(await button('Reroute').isHidden(), 'no rerouting after arrival even when expanded');
      assert.ok(await button('Finish').isVisible());
    } else {
      await fr.locator('.uw-turn').filter({ hasText: 'Bridge' }).waitFor();
      await openGuidance(fr);
    }
    assert.equal(await page.evaluate(() => window.requests.length - window.stops.length), 1);
    assert.ok(await fr.getByRole('dialog').isHidden());
    await button(leg === 'Returning' ? 'Finish' : 'End guidance').tap();
    await page.waitForFunction(() => window.requests.length === window.stops.length);
    if (leg === 'Returning') {
      await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getZoom() <= 16, null, { timeout: 5000 });
      assert.ok(await fr.evaluate(() => {
        const panel = document.querySelector('.uw-sheet').getBoundingClientRect();
        return uw.getFeatures('walk')[0].geometry.coordinates.every(point => {
          const p = uw.map.project(point);
          return p.x > panel.right && p.x < innerWidth && p.y > 0 && p.y < innerHeight;
        });
      }), 'Finish shows the saved loop clear of the plan instead of restoring a close-up');
      await page.setViewportSize({ width: 390, height: 780 });
      await fr.waitForFunction(() => {
        const panel = document.querySelector('.uw-sheet').getBoundingClientRect();
        return uw.getFeatures('walk')[0].geometry.coordinates.every(point => {
          const p = uw.map.project(point);
          return p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < panel.top;
        });
      }, null, { timeout: 5000 });
      // The completed overview only refits until the user moves the map.
      await page.mouse.move(80, 120);
      await page.mouse.down();
      await page.mouse.move(210, 120, { steps: 10 });
      await page.mouse.up();
      await fr.waitForFunction(() => !uw.map.isMoving());
      const center = await fr.evaluate(() => uw.map.getCenter().toArray());
      await page.setViewportSize({ width: 844, height: 390 });
      await fr.waitForFunction(() => uw.map.getContainer().clientWidth === 844);
      await fr.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual(await fr.evaluate(() => uw.map.getCenter().toArray()), center);
    }
  }
});

for (const mode of ['bike', 'foot']) {
  test('confirmed arrival stays stable through jitter and signal loss (' + mode + ')', options, async () => {
    const { page, fr } = await openHosted(mode, rideWithTurns, true);
    const button = name => fr.getByRole('button', { name, exact: true });
    await page.clock.install();
    await fr.evaluate(mockSpeech);
    await button('Follow me').tap();
    await page.waitForFunction(() => window.requests.length === 1);
    const fix = (x, y, accuracy = 5) => page.evaluate(([x, y, accuracy]) => {
      const coords = { longitude: 121.533 + x, latitude: 25.029 + y, accuracy, heading: 50, speed: 3 };
      window.send('location', { id: window.requests[0].msg.payload.id, timestamp: Date.now(), coords });
    }, [x, y, accuracy]);
    // Join the last straight of the loop, moving toward the shared start.
    await fix(.001, -.0002);
    await fr.locator('.uw-guidance-name').filter({ hasText: 'Check next stop' }).waitFor();
    await fix(.0005, -.0001);
    await button('Speak directions').tap();
    await fix(0, 0);
    const finish = button('Finish');
    await finish.waitFor();
    await fix(.00016, .00012);
    await fix(.0005, .0004, 80);
    await fr.locator('.uw-gps-status', { hasText: 'Weak' }).waitFor({ state: 'attached' });
    assert.ok(await finish.isVisible());
    await page.clock.fastForward(31000);
    await fr.locator('.uw-gps-status', { hasText: 'Last fix' }).waitFor({ state: 'attached' });
    assert.ok(await finish.isVisible());
    await fix(0, 0);
    await fix(.0004, .0003);
    await fr.locator('.uw-gps-status', { hasText: 'Live' }).waitFor({ state: 'attached' });
    assert.ok(await finish.isVisible(), 'one jump cannot start the next loop');
    assert.ok(await button('Reroute').isHidden());
    assert.ok(await fr.locator('.uw-turn').isHidden());
    assert.equal(await fr.evaluate(() => spoken.filter(([, words]) => words.includes('Arrived')).length), 1);
    if (mode === 'foot') {
      // At walking speed it can take longer than one fix lifetime to clear
      // the uncertainty of the two GPS readings, even with no gap in fixes.
      for (let second = 1; second <= 12; second++) {
        await page.clock.fastForward(1000);
        await fix(.0004 + second * .000008, .0003 + second * .000006);
      }
    } else await fix(.0006, .00045);
    await finish.waitFor({ state: 'hidden' });
    await fr.locator('.uw-turn').filter({ hasText: 'Bridge' }).waitFor();
    assert.equal(await page.evaluate(() => window.requests.length), 1);
  });
}

test('shared-location resumes a shared street only from my own fresh match', options, async () => {
  const { page, fr } = await openHosted('bike', sharedStreet);
  const button = name => fr.getByRole('button', { name, exact: true });
  const name = fr.locator('.uw-guidance-name');
  for (const phase of ['stale', 'fresh', 'rejoin']) {
    await page.evaluate(phase => {
      const publish = (longitude, ids) => window.send('shared-location', { selfId: 'a', positions: ids.map(id => ({
        id, name: id, longitude, latitude: 25.029, accuracy: 5, activity: 'bike', ageMs: phase === 'stale' ? 4100 : 0,
      })) });
      if (phase === 'rejoin') publish(121.5335, ['b']); // Only the peer retains a match.
      else publish(121.533, ['a', 'b']);
      const share = () => publish(121.5335, ['a', 'b']);
      share();
      window.pulse = setInterval(share, 900);
    }, phase);
    const self = fr.locator('.uw-member').filter({ hasText: 'You' });
    await self.filter({ hasText: phase === 'fresh' ? 'left' : phase === 'stale' ? 'Last seen' : 'Cycling' }).waitFor();
    await button('Follow me').click();
    await page.waitForFunction(() => window.requests.length > window.stops.length);
    await page.evaluate(() => window.send('location', { id: window.requests.at(-1).msg.payload.id, timestamp: Date.now(),
      coords: { longitude: 121.53355, latitude: 25.029, accuracy: 5, heading: 90, speed: 5 } }));
    if (phase === 'fresh') {
      await fr.locator('.uw-turn').filter({ hasText: 'Bridge' }).waitFor();
      assert.equal(await name.innerText(), 'park');
    } else await name.filter({ hasText: 'Check next stop' }).waitFor();
    if (phase === 'rejoin') {
      // My own movement can settle the direction even without a match from the group.
      for (const longitude of [121.5337, 121.53385]) {
        await page.evaluate(longitude => window.send('location', {
          id: window.requests.at(-1).msg.payload.id, timestamp: Date.now(),
          coords: { longitude, latitude: 25.029, accuracy: 5, heading: 90, speed: 5 },
        }), longitude);
      }
      await fr.locator('.uw-turn').filter({ hasText: 'Bridge' }).waitFor();
      assert.equal(await name.innerText(), 'park');
    }
    await openGuidance(fr);
    await button('End guidance').click();
    await page.evaluate(() => clearInterval(window.pulse));
  }
});

test('shared-location keeps a nearby rider and caption clear of the separate GPS cyclist', options, async () => {
  const { page, fr } = await openHosted('bike', site => rideWithTurns(site,
    { modifier: 'sharp left', street: 'Franz-Gschnitzer-Promenade' }), true);
  await fr.evaluate(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ localService: true, lang: 'en-US' }],
    } });
  });
  await fr.getByRole('button', { name: 'Follow me', exact: true }).tap();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => window.ride({ longitude: 121.533, latitude: 25.029, accuracy: 5, heading: 50, speed: 5 }));
  const rider = fr.locator('canvas.uw-cyclist');
  await rider.waitFor();
  await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getPitch() > 0);
  const turn = fr.locator('.uw-turn');
  await turn.locator('.uw-turn-voice').waitFor();
  assert.ok(await turn.evaluate(el => {
    const street = el.querySelector('.uw-turn-copy span');
    const info = document.querySelector('.maplibregl-ctrl-attrib');
    return street.scrollHeight <= street.clientHeight + 1 &&
      el.getBoundingClientRect().bottom < info.getBoundingClientRect().top;
  }), 'the full turn and street fit alongside voice without obscuring map attribution');
  // Place the peer first just ahead (caption conflict), then right on top
  // of the GPS fix (model conflict). Use the actual projected screen bounds.
  const send = async overlap => {
    const location = await rider.evaluate((el, overlap) => {
      const box = el.getBoundingClientRect();
      // Opening the group bar shifts the projection by a few pixels. Leave
      // the bodies clear while the default below-bike caption still collides.
      const ll = uw.map.unproject([box.left + box.width / 2 - 12, overlap ? box.bottom - 8 : box.top - 40]);
      return { longitude: ll.lng, latitude: ll.lat };
    }, overlap);
    await page.evaluate(point => {
      const positions = [
        { id: 'a', name: 'You', longitude: 121.533, latitude: 25.029, activity: 'bike', ageMs: 0, accuracy: 5 },
        { id: 'b', name: 'Leo', ...point, activity: 'bike', ageMs: 0, accuracy: 5, heading: 50 },
      ];
      // The host refreshes stationary fixes too. Keep this a live model
      // test even when the first GPU frame takes several seconds.
      clearInterval(window.pulse);
      const publish = () => window.send('shared-location', { selfId: 'a', positions });
      publish();
      window.pulse = setInterval(publish, 900);
    }, location);
  };
  const peer = fr.locator('.uw-peer:not([data-self])');
  const check = () => peer.evaluate(el => {
    const r = document.querySelector('.uw-cyclist').getBoundingClientRect();
    const clear = b => b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom;
    const label = el.querySelector('span').getBoundingClientRect();
    return clear(el.getBoundingClientRect()) && label.width > 0 && clear(label) &&
      parseFloat(el.style.getPropertyValue('--size')) * 2.4 < r.height;
  });
  await send(false);
  await fr.locator('.uw-peer:not([data-self]).has-model').waitFor();
  assert.ok(await check(), 'a smaller peer with a readable caption above the rider');
  assert.ok(await peer.evaluate(el => el.querySelector('span').getBoundingClientRect().bottom <
    el.getBoundingClientRect().top), 'the caption moves above the peer to clear the GPS cyclist');
  await send(true);
  await peer.locator('i').waitFor();
  assert.ok(await check(), 'coincident riders get a connected offset with space for the local bike');
  assert.ok(await peer.evaluate(el => el.classList.contains('is-callout') && !el.classList.contains('has-model')),
    'offset the name, never move the model onto a different road');
  await page.evaluate(() => { clearInterval(window.pulse); clearInterval(window.localPulse); });
  assert.equal(await page.evaluate(() => window.requests.length), 1);
});

test('shared-location lets a navigator inspect another rider and recenter without a second watch', options, async () => {
  const { page, fr } = await openHosted('bike');
  await fr.getByRole('button', { name: 'Follow me', exact: true }).click();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => {
    window.send('location', { id: window.requests[0].msg.payload.id, timestamp: Date.now(),
      coords: { longitude: 121.533, latitude: 25.029, accuracy: 5, heading: 120, speed: 5 } });
  });
  await expectFix(fr, [121.533, 25.029]);
  await page.evaluate(() => {
    const positions = [
      { id: 'a', name: 'Rider', longitude: 121.533, latitude: 25.029, activity: 'bike', ageMs: 0, accuracy: 5 },
      { id: 'b', name: 'Sam', longitude: 121.5342, latitude: 25.03, activity: 'ski', ageMs: 0, accuracy: 5, heading: 31 },
    ];
    const send = () => window.send('shared-location', { selfId: 'a', positions });
    window.resumeGroup = () => {
      send();
      window.pulse = setInterval(send, 900);
    };
    window.resumeGroup();
  });
  const peer = fr.locator('.uw-member').filter({ hasText: 'Sam' });
  await peer.waitFor();
  const self = fr.locator('.uw-member').filter({ hasText: 'You' });
  const back = fr.getByRole('button', { name: 'Back to me', exact: true });
  assert.ok(await fr.getByRole('button', { name: 'End guidance' }).isHidden());
  assert.equal(await self.getAttribute('aria-pressed'), 'true');
  await fr.locator('.uw-peer[data-activity="bike"]').waitFor({ state: 'hidden' });
  await peer.click();
  await fr.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing() - 31) < 1);
  assert.equal(await self.getAttribute('aria-pressed'), 'false');
  assert.equal(await peer.getAttribute('aria-pressed'), 'true');
  assert.ok(await fr.locator('.uw-peer[data-activity="ski"]').evaluate(el =>
    parseFloat(el.style.getPropertyValue('--size')) * 2.4 < 82), 'the friend fits at the scale of a personal rider');

  // The personal GPS watch is still active, but Sam owns the camera.
  await page.evaluate(() => {
    clearInterval(window.pulse);
    window.send('shared-location', { selfId: 'a', positions: [], reconnecting: true });
  });
  await peer.waitFor({ state: 'detached' });
  await page.evaluate(() => window.resumeGroup());
  await peer.waitFor();
  assert.equal(await peer.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await back.click();
  await expectFix(fr, [121.533, 25.029]);
  assert.equal(await self.getAttribute('aria-pressed'), 'true');
  await peer.click();
  await self.click();
  await expectFix(fr, [121.533, 25.029]);
  await openGuidance(fr);
  await fr.getByRole('button', { name: 'End guidance' }).waitFor();
  await page.evaluate(() => clearInterval(window.pulse));
  await fr.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await fr.locator('.uw-party').waitFor({ state: 'detached' });
  await fr.getByRole('button', { name: 'Stop following' }).waitFor();
  assert.equal(await fr.locator('.uw-group-scene,.uw-peer').count(), 0);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  assert.equal(await fr.evaluate(() => location.hash.includes('@=')), false);
});

test('a late landscape inset recenters a stationary cyclist without another GPS fix', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  await page.setViewportSize({ width: 874, height: 357 });
  await fr.waitForFunction(() => uw.state.side && !uw.map.isMoving());
  await fr.getByRole('button', { name: 'Follow me', exact: true }).tap();
  await page.waitForFunction(() => window.requests.length === 1);
  const point = [121.5334, 25.0293];
  await page.evaluate(([longitude, latitude]) => window.send('location', {
    id: window.requests[0].msg.payload.id, timestamp: Date.now(),
    coords: { longitude, latitude, accuracy: 5, heading: 50, speed: 5 },
  }), point);
  await fr.locator('canvas.uw-cyclist').waitFor();
  await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getPitch() > 0);
  const x = await fr.evaluate(p => uw.map.project(p).x, point);
  // The host covers 60 px on the left without resizing the iframe.
  await page.evaluate(() => window.setLayout({ insets: { left: 60, right: 0, top: 0, bottom: 0 } }));
  await fr.waitForFunction(({ point, x }) => !uw.map.isMoving() &&
    Math.abs(uw.map.project(point).x - (x + 30)) < 2, { point, x });
  assert.equal(await page.evaluate(() => window.requests.length), 1);
});

test('shared-location keeps the bridge rider and name clear of Layers on a mounted phone', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  const rotate = async landscape => {
    await page.setViewportSize(landscape ? { width: 874, height: 357 } : { width: 402, height: 829 });
    await page.evaluate(side => window.setLayout({ insets: { top: 0, bottom: 20, left: side, right: side } }), landscape ? 61 : 0);
    // The host's insets can arrive after the resize and schedule a camera
    // refit on the next frame. Project the test points only after that refit.
    await fr.waitForFunction(side => uw.state.side === side && uw.host.layout.insets.left === (side ? 61 : 0) &&
      uw.host.layout.insets.bottom === 20 && uw.map.getCanvas().clientWidth === innerWidth, landscape);
    await fr.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await fr.waitForFunction(() => !uw.map.isMoving());
  };
  await rotate(true);
  await fr.getByRole('button', { name: 'Follow me', exact: true }).tap();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => {
    const coords = { longitude: 121.5334, latitude: 25.0293, accuracy: 5, heading: 50, speed: 5 };
    window.ride(coords);
    window.me = { id: 'a', name: 'You', ...coords, activity: 'bike', ageMs: 0 };
  });
  await fr.locator('canvas.uw-cyclist').waitFor();
  await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getPitch() > 0);
  const peer = fr.locator('.uw-peer:not([data-self])');
  const toolbar = fr.locator('.uw-fabs');
  const send = async (x, y, name = 'Leo') => {
    const point = await fr.evaluate(screen => uw.map.unproject(screen).toArray(), [x, y]);
    await page.evaluate(([longitude, latitude, name]) => {
      clearInterval(window.pulse);
      const positions = [window.me, { ...window.me, id: 'b', longitude, latitude, name, heading: 140 }];
      const publish = () => window.send('shared-location', { selfId: 'a', positions });
      publish();
      window.pulse = setInterval(publish, 900);
    }, [...point, name]);
    return point;
  };
  const clear = async (point, model) => {
    await fr.waitForFunction(([point, model]) => {
      const pin = document.querySelector('.uw-peer:not([data-self])');
      if (!pin || pin.hidden || pin.classList.contains('has-model') !== model) return false;
      const p = uw.map.project(point), b = pin.getBoundingClientRect();
      return !uw.map.isMoving() && Math.hypot(p.x - b.left - 22, p.y - b.top - 22) < 1;
    }, [point, model]);
    assert.ok(await peer.evaluate(el => {
      const box = document.querySelector('.uw-fabs').getBoundingClientRect();
      const clear = r => r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom;
      const b = el.getBoundingClientRect(), label = el.querySelector('span').getBoundingClientRect();
      const size = parseFloat(el.style.getPropertyValue('--size'));
      const model = { left: b.left + 22 - size, right: b.left + 22 + size,
        top: b.top + 22 - 2 * size, bottom: b.top + 22 + size };
      return label.width > 0 && label.left >= 5 && label.right <= innerWidth - 5 &&
        clear(b) && clear(label) && (!el.classList.contains('has-model') || clear(model));
    }), 'the full name stays on screen and the model, touch target and name clear the toolbar');
  };
  // Project the Innsbruck bridge position where the helmet used to sit under Layers.
  await clear(await send(711, 156), true);
  const bar = await toolbar.boundingBox();
  assert.ok(bar.width >= 44 && bar.width < 60 && bar.height >= 132);
  await clear(await send(bar.x - 34, bar.y + 48, 'Alexandra Longname'), true);
  await clear(await send(bar.x + 22, bar.y + bar.height + 32), false);
  await send(bar.x + 22, bar.y + bar.height - 22);
  await peer.waitFor({ state: 'hidden' });
  assert.ok(await fr.getByRole('button', { name: /Follow Leo/ }).isVisible(), 'a covered rider stays available from the group');
  await rotate(false);
  assert.equal((await toolbar.boundingBox()).width, 44, 'portrait also keeps the camera toolbar clear of riders');
  // The two phones see the other rider at opposite edges on departure.
  await clear(await send(2, 285, 'Leo'), true);
  await clear(await send(390, 490, 'Nora'), true);
  await rotate(true);
  await clear(await send(711, 156), true);
  // With room for text the camera should use the measured toolbar edge.
  await page.setViewportSize({ width: 874, height: 480 });
  await fr.getByRole('button', { name: /Follow Leo/ }).tap();
  await fr.waitForFunction(() => !uw.map.isMoving() && Math.abs(uw.map.getBearing() - 140) < 1);
  assert.ok(await peer.evaluate(el => {
    const b = el.getBoundingClientRect();
    const right = document.querySelector('.uw-fabs').getBoundingClientRect();
    const left = document.querySelector('.uw-sheet').getBoundingClientRect();
    return right.width > 100 && Math.abs(b.left + b.width / 2 - (left.right + right.left) / 2) < 20;
  }), 'a followed rider stays between the panel and labelled controls');
  await page.evaluate(() => { clearInterval(window.pulse); clearInterval(window.localPulse); });
  assert.equal(await page.evaluate(() => window.requests.length), 1);
});

test('shared-location refits after a GPS restart unless guidance or a pan owns the camera', options, async () => {
  const { page, fr } = await openHosted('bike');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const point = [121.533, 25.029];
  const fit = fr.getByRole('button', { name: 'Fit group' });
  const share = async (ids, reconnecting = false) => {
    await page.evaluate(({ ids, reconnecting }) => {
      clearInterval(window.pulse);
      const positions = ids.map(id => ({ id, name: id === 'a' ? 'You' : 'Leo', activity: 'bike',
        longitude: id === 'a' ? 121.533 : 121.53223, latitude: 25.029, accuracy: 5, ageMs: 0 }));
      const send = () => window.send('shared-location', { selfId: 'a', positions, ...(reconnecting && { reconnecting }) });
      send();
      if (ids.length) window.pulse = setInterval(send, 900);
    }, { ids, reconnecting });
    await fr.waitForFunction(count => document.querySelectorAll('.uw-member').length === count, ids.length);
    // Presence changes the sheet height synchronously. The personal camera
    // uses that new height on the next animation frame, even with reduced motion.
    await fr.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const follow = async count => {
    await fr.getByRole('button', { name: 'Follow me', exact: true }).click();
    await page.waitForFunction(n => window.requests.length === n, count);
    await page.evaluate(([longitude, latitude]) => window.send('location', {
      id: window.requests.at(-1).msg.payload.id, timestamp: Date.now(), coords: { longitude, latitude, accuracy: 5 },
    }), point);
    await expectFix(fr, point);
  };
  const stopGPS = async () => {
    await page.evaluate(() => window.send('location-error', { id: window.requests.at(-1).msg.payload.id, code: 'stopped' }));
    await fr.locator('.uw-toast.is-in', { hasText: 'GPS is off for this site. Open Group or the location menu in Studio to allow it again.' }).waitFor({ timeout: 5000 });
    await fr.locator('.uw-me').waitFor({ state: 'detached' });
  };
  await share(['a', 'b']);
  await fr.locator('.uw-member').filter({ hasText: 'You' }).click();
  await share([], true);
  await follow(1);
  await share(['a', 'b']);
  await expectFix(fr, point); // Personal guidance started during the interruption.
  await share([]);
  await share(['a', 'b']);
  assert.equal(await fit.getAttribute('aria-pressed'), 'false', 'personal navigation still owns the camera');
  await expectFix(fr, point);

  // Pause sharing clears the positions. Leo can come back before GPS is re-enabled.
  await share([]);
  await share(['b']);
  await stopGPS();
  await share(['a', 'b']);
  assert.equal(await fit.getAttribute('aria-pressed'), 'true');
  await fr.waitForFunction(() => {
    const sheet = document.querySelector('.uw-sheet').getBoundingClientRect();
    const names = document.querySelectorAll('.uw-peer:not([hidden]) span');
    return !uw.map.isMoving() && names.length === 2 && [...names].every(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 0 && r.bottom < sheet.top;
    });
  });
  assert.equal(await fr.evaluate(() => uw.view().cam), null, 'the previous GPS camera remains private');
  assert.equal(await page.evaluate(() => window.requests.length), 1, 'rejoining the group does not restart guidance');

  await follow(2);
  await share([]);
  await stopGPS();
  await page.mouse.move(80, 110);
  await page.mouse.down();
  await page.mouse.move(210, 110, { steps: 10 });
  await page.mouse.up();
  await fr.waitForFunction(() => !uw.map.isMoving());
  const center = await fr.evaluate(() => uw.map.getCenter().toArray());
  await share(['a', 'b']);
  assert.equal(await fit.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(await fr.evaluate(() => uw.map.getCenter().toArray()), center, 'preserve a pan made before resuming sharing');
  await page.evaluate(() => clearInterval(window.pulse));
});

test('shared-location orders nine riders through a pass, stop, detour and signal loss', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => {
    // All nine start together. Keep refreshing the stationary riders too.
    window.metres = Array(9).fill(0);
    window.broadcast = () => window.send('shared-location', { selfId: '0',
      positions: window.metres.map((m, i) => ({
        id: String(i), name: 'Rider ' + i, accuracy: 5, activity: 'bike',
        longitude: 121.533 + .004 * m / 523, latitude: 25.029 + .003 * m / 523 + (i === 4 && window.detour ? .001 : 0),
        ageMs: i === 8 && window.lost ? performance.now() - window.lost : 0,
      })),
    });
    window.broadcast();
    window.pulse = setInterval(window.broadcast, 900);
  });
  const advance = (metres, detour = false) => page.evaluate(([metres, detour]) => {
    window.metres = metres;
    window.detour = detour;
    window.broadcast();
  }, [metres, detour]);
  await fr.locator('.uw-peer:visible span[data-more="+8"]').tap();
  const list = fr.getByRole('dialog', { name: 'Follow someone' });
  await list.waitFor();
  await advance([50, 20, 35, 40, 85, 40, 90, 90, 110]);
  await list.getByRole('button', { name: /Rider 8 .*60 m ahead/ }).waitFor();
  await advance([110, 30, 65, 110, 140, 70, 120, 160, 110], true);
  await list.getByRole('button', { name: /Rider 1 .*80 m behind/ }).waitFor();
  const hint = id => fr.locator('.uw-member').filter({ hasText: 'Rider ' + id }).locator('small');
  assert.match(await hint(4).innerText(), / m away$/, 'a detour loses the route comparison');
  assert.equal(await hint(8).innerText(), '<10 m away');
  await advance([210, 60, 120, 150, 170, 140, 190, 220, 110]);
  await list.getByRole('button', { name: /Rider 8 .*100 m behind/ }).tap();
  await list.waitFor({ state: 'detached' });
  const leader = fr.locator('.uw-member[aria-pressed="true"]');
  assert.match(await leader.innerText(), /Rider 8/);
  assert.ok(await hint(8).evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 640, height: 320 });
  await fr.waitForFunction(() => uw.state.side);
  assert.ok(await hint(8).evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.evaluate(() => { window.lost = performance.now(); });
  await advance([230, 80, 135, 170, 190, 155, 210, 240, 110]);
  await leader.filter({ hasText: 'Last seen' }).waitFor({ timeout: 8000 });
  assert.doesNotMatch(await leader.getAttribute('aria-label'), /Heading|ahead|behind/);
  await page.evaluate(() => { window.lost = null; window.broadcast(); });
  await leader.filter({ hasText: '120 m away' }).waitFor();
  await advance([250, 90, 150, 200, 220, 180, 230, 260, 140]);
  await leader.filter({ hasText: '110 m behind' }).waitFor();
  await fr.getByRole('button', { name: '9 people' }).tap();
  assert.equal(await hint(4).innerText(), '30 m behind', 'a rejoin recovers direction after movement');
  await page.evaluate(() => {
    clearInterval(window.pulse);
    window.metres.push(10);
    window.broadcast();
  });
  await list.waitFor({ state: 'detached' });
  assert.equal(await fr.locator('.uw-peer,.uw-party').count(), 0, 'reject an oversized snapshot');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  assert.deepEqual(errors, []);
});

test('shared-location switches to straight-line distance on a private reroute', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  const button = name => fr.getByRole('button', { name, exact: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://routing.openstreetmap.de/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const coordinates = decodeURIComponent(path.split('/').at(-1)).split(';').map(p => p.split(',').map(Number));
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: {
      code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates }, duration: 600, distance: 1500 }],
      waypoints: coordinates.map(location => ({ location, distance: 0 })),
    } });
  });
  await button('Follow me').tap();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => {
    const publish = distances => window.send('shared-location', { selfId: '0', positions: distances.map((m, i) => ({
      id: String(i), name: 'Rider ' + i, accuracy: 5, activity: 'bike', ageMs: 0,
      longitude: 121.533 + .004 * m / 523, latitude: 25.029 + .003 * m / 523,
    })) });
    const fix = m => window.send('location', { id: window.requests[0].msg.payload.id, timestamp: Date.now(),
      coords: { longitude: 121.533 + .004 * m / 523, latitude: 25.029 + .003 * m / 523, accuracy: 5 } });
    window.distances = [0, 0];
    window.tick = () => { publish(window.distances); fix(window.distances[0]); };
    window.tick();
    window.pulse = setInterval(window.tick, 900);
  });
  const peer = fr.locator('.uw-member').filter({ hasText: 'Rider 1' });
  await peer.filter({ hasText: '<10 m away' }).waitFor();
  await page.evaluate(() => { window.distances = [30, 90]; window.tick(); });
  await peer.filter({ hasText: '60 m ahead' }).waitFor();
  await openGuidance(fr);
  await button('Reroute').tap();
  await fr.getByRole('combobox', { name: 'Next stop' }).selectOption('2'); // Finish, after park and cafe.
  await button('Update route').tap();
  await fr.locator('.uw-guidance-detail', { hasText: 'New route' }).waitFor({ timeout: 5000 });
  assert.match(await fr.locator('.uw-guidance-stage').innerText(), /^New route · 10 min\s*\d+ m$/,
    'a direct return shows one live distance beside the new duration');
  await fr.waitForFunction(() => uw.map.getFilter('uw-walk') && uw.map.isSourceLoaded('uw--reroute'));
  await peer.filter({ hasText: '60 m away' }).waitFor();
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await page.evaluate(() => clearInterval(window.pulse));
});

test('shared-location protects the followed rider’s label when a crowd closes in', options, async () => {
  const { page, fr } = await openHosted('bike', rideWithTurns, true);
  await page.setViewportSize({ width: 844, height: 390 });
  await fr.getByRole('button', { name: 'Follow me', exact: true }).tap();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => {
    const me = { longitude: 121.533, latitude: 25.029, accuracy: 5, heading: 50, speed: 5 };
    window.ride(me);
    const lead = { longitude: 121.5342, latitude: 25.0299, heading: 0 };
    window.publish = () => window.send('shared-location', { selfId: '0',
      positions: Array.from({ length: 9 }, (_, i) => ({
        id: String(i), name: i === 1 ? 'Alexandra Winter' : 'Sebastian Mayer ' + i,
        activity: 'bike', ageMs: 0, accuracy: 5, ...(i === 0 ? me : i === 1 ? window.front || lead : window.near || lead),
      })),
    });
    window.publish();
    window.pulse = setInterval(window.publish, 900);
  });
  await fr.getByRole('button', { name: '9 people' }).tap();
  await fr.getByRole('button', { name: /Follow Alexandra/ }).tap();
  const tracked = fr.locator('.uw-peer:visible span').filter({ hasText: 'Alexandra' });
  await tracked.locator('b').waitFor();
  await fr.waitForFunction(() => !uw.map.isMoving() && uw.map.getPitch() > 0);
  const position = async (dx, dy) => {
    const point = await fr.evaluate(([dx, dy]) => {
      const p = uw.map.project([121.5342, 25.0299]);
      return uw.map.unproject([p.x + dx, p.y + dy]).toArray();
    }, [dx, dy]);
    await page.evaluate(([longitude, latitude]) => { window.near = { longitude, latitude }; window.publish(); }, point);
  };
  // Two 44px markers clear each other while the long captions would collide.
  await position(90, 12);
  await fr.locator('.uw-peer:visible span[data-more="+6"]').filter({ hasText: 'Sebastian' }).waitFor();
  await fr.waitForFunction(() => !uw.map.isMoving());
  const a = await tracked.boundingBox(), b = await fr.locator('.uw-peer:visible span[data-more="+6"]').boundingBox();
  assert.ok(a.y + a.height < b.y || b.y + b.height < a.y, 'use separate rows for the overlapping names');
  // When the second bike would cover the name, cluster it with the followed rider.
  await position(52, 35);
  await fr.locator('.uw-peer:visible span[data-more="+7"]').filter({ hasText: 'Alexandra' }).waitFor();
  assert.equal(await fr.locator('.uw-peer:visible').count(), 1);
  // Next to our own bike, a callout must stay connected to the fix when
  // another rider blocks the preferred side.
  await fr.getByRole('button', { name: 'Back to me' }).tap();
  await fr.waitForFunction(() => !uw.map.isMoving() && document.querySelector('canvas.uw-cyclist:not([hidden])'));
  const pair = await fr.evaluate(() => {
    const p = uw.map.project([121.533, 25.029]);
    return [145, 8].map(dx => {
      const { lng, lat } = uw.map.unproject([p.x + dx, p.y]);
      return { longitude: lng, latitude: lat };
    });
  });
  await page.evaluate(([front, near]) => { window.front = front; window.near = near; window.publish(); }, pair);
  const callout = fr.locator('.uw-peer.is-callout:visible').filter({ hasText: 'Sebastian' });
  await callout.locator('span[data-more="+6"]').waitFor();
  const label = await callout.locator('span').boundingBox(), line = await callout.locator('i').boundingBox();
  assert.ok(label.y < line.y && label.y + label.height > line.y && label.x < line.x, 'the line starts inside the name');
  await page.evaluate(() => { clearInterval(window.pulse); clearInterval(window.localPulse); });
});
