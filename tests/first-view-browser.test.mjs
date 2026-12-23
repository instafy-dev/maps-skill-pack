// The map's first view, as a person sees it before touching anything:
// - a dark page draws a dark map from its first frame. The day/night look waited for every tile ('load'), so a dark
//   page showed the style's light land for as long as the tiles took (a white map for seconds on a reload);
// - a phone shows the places. A map opened in a wide frame kept the camera fitted beside the side panel when the frame
//   turned phone-sized, so the places sat at the right edge or off it;
// - the phone sheet follows a drag from its handle. A mouse (and a browser that sends mouse events for a phone) is not
//   captured by the handle it pressed: the drag left the sheet at once, its moves went to the map, and the sheet
//   never rose;
// - in a host's frame (Studio), what the host says while the tiles load counts at once. Its dark theme came after the
//   style was in, and the map stayed light under the dark page until every tile was in; the frame's size changed, or
//   the host's chrome came over its bottom, while the tiles loaded, and the map stayed fitted to the frame as it was
//   until then;
// - a map that cannot draw says why, and says `ready` to its host at once, never with its ready mark;
// - reloaded in a dark host on a light device (Studio's Reload), the map is dark from its first frame. The page drew
//   its light background until the engine's modules ran, and the map faded from the style's light colours to the dark
//   look over MapLibre's 300 ms transition (over its cached light tiles, on a reload).
// Offline: every request off this machine is held, then refused (no tiles, no sprite, no fonts).
// Needs Playwright (UW_PLAYWRIGHT=/path/to/playwright, optionally UW_BROWSER_CHANNEL=chrome); skipped without it.
// Run: UW_PLAYWRIGHT=… node --test tests/first-view-browser.test.mjs
import { test, after, afterEach } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SKILL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'interactive-map');
const UW = path.join(SKILL, 'scripts', 'uw.mjs');
const { loadPlaywright, launchChromium, createStaticServer, listen } = await import(pathToFileURL(path.join(SKILL, 'scripts', 'lib', 'cmd-serve.mjs')).href);

let pw = null;
try { pw = await loadPlaywright(); } catch { pw = null; }
const skip = pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-first-view-'));
const closers = [];
// Close each test's browsers and servers before the next one samples frames.
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) { try { await close(); } catch {} }
});
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const pt = (id, c, p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { id, ...p } });
// a city break: the map was made on the city's centre (west of the old town), its base and sights are in the old town
const CENTRE = [-8.6291, 41.1579];
const PLACES = { sight: [-8.6148, 41.1469], base: [-8.6085, 41.1478], hotel: [-8.6125, 41.1462], stop: [-8.6109, 41.1496] };

function makeSite(name) {
  const dir = path.join(tmp, name);
  const r = spawnSync(process.execPath, [UW, 'new', dir, '--asked', '', '--title', 'Three days in the old town', '--center', CENTRE.join(','), '--zoom', '13'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const write = (layer, feats) => fs.writeFileSync(path.join(dir, 'data', `${layer}.geojson`), JSON.stringify({ type: 'FeatureCollection', features: feats }));
  write('sights', [pt('sight', PLACES.sight, { name: 'Old bookshop', kind: 'bookshop' })]);
  write('stays', [pt('base', PLACES.base, { name: 'Base hostel', kind: 'hostel' }), pt('hotel', PLACES.hotel, { name: 'Square hotel', kind: 'hotel' })]);
  write('stops', [pt('stop', PLACES.stop, { name: 'Old town', kind: 'city' })]);
  const cfgPath = path.join(dir, 'map.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.layers = [{ id: 'sights', title: 'Sights', type: 'points', data: 'data/sights.geojson' }, { id: 'stays', title: 'Stays', type: 'points', data: 'data/stays.geojson' },
    { id: 'stops', title: 'Stops', type: 'points', data: 'data/stops.geojson' }];
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  const f = spawnSync(process.execPath, [UW, 'fit', dir, '--layers', 'sights,stays,stops'], { encoding: 'utf8' });
  assert.equal(f.status, 0, f.stderr);
  return dir;
}

async function open(dir, ctxOpts, { hold = false } = {}) {
  const site = createStaticServer(dir);
  const port = await listen(site, 0, '127.0.0.1');
  closers.push(() => new Promise((res) => site.close(res)));
  const browser = await launchChromium(pw);
  closers.push(() => browser.close());
  const ctx = await browser.newContext(ctxOpts);
  let release = () => {};
  const held = new Promise((res) => { release = res; });
  closers.push(async () => release());
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => { if (hold) await held; route.abort().catch(() => {}); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/`);
  return { page, errors, release };
}

/** The site in a host's frame, as Studio shows it: from another origin, with `?instafy_host=studio`, `w`×`h` px. The host
 *  says nothing until the test posts its layout (`layout(theme)`); `size(w, h)` resizes the frame; `said()` lists what
 *  the site told its host. Every request off this machine is held until `release()`. */
async function openHosted(dir, ctxOpts, { w, h }) {
  const site = createStaticServer(dir);
  const port = await listen(site, 0, '127.0.0.1');
  closers.push(() => new Promise((res) => site.close(res)));
  const origin = `http://127.0.0.1:${port}`;
  const host = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><style>html,body{margin:0;background:#202020}iframe{border:0;display:block}</style>
<iframe id="f" style="width:${w}px;height:${h}px" src="${origin}/?instafy_host=studio"></iframe>
<script>window.__msgs = []; addEventListener('message', (e) => { if (e.source === document.getElementById('f').contentWindow) window.__msgs.push(e.data); });</script>`);
  });
  const hport = await listen(host, 0, '127.0.0.1');
  closers.push(() => new Promise((res) => host.close(res)));
  const browser = await launchChromium(pw);
  closers.push(() => browser.close());
  const ctx = await browser.newContext(ctxOpts);
  let release = () => {};
  const held = new Promise((res) => { release = res; });
  closers.push(async () => release());
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => { await held; route.abort().catch(() => {}); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${hport}/`);
  const frame = await (await page.waitForSelector('#f')).contentFrame();
  const layout = (theme, extra = {}) => page.evaluate(([t, o, x]) => document.getElementById('f').contentWindow.postMessage({ source: 'instafy-host', v: 1, type: 'layout', caps: { location: 'host' }, theme: t, ...x }, o), [theme, origin, extra]);
  const size = (fw, fh) => page.evaluate(([a, b]) => { const f = document.getElementById('f'); f.style.width = `${a}px`; f.style.height = `${b}px`; }, [fw, fh]);
  const styleIn = () => frame.waitForFunction(() => { try { return window.uw.map.getStyle().layers.length > 0; } catch { return false; } }, null, { timeout: 30000 });
  // what the site said to its host (a host only reads its own frame's messages)
  const said = () => page.evaluate(() => window.__msgs.filter((m) => m && m.source === 'instafy-map' && m.v === 1).map((m) => ({ type: m.type, supports: m.payload?.supports })));
  const post = data => page.evaluate(([origin, data]) => {
    document.getElementById('f').contentWindow.postMessage({ source: 'instafy-host', v: 1, ...data }, origin);
  }, [new URL(frame.url()).origin, data]);
  return { page, frame, errors, release, layout, size, styleIn, said, post };
}

/** The site in a frame of a host that behaves as Studio's preview pane: the frame from another origin with
 *  `?instafy_host=studio`, the layout (dark theme) posted on the frame's load event and again when the site first
 *  speaks; `reload()` replaces the frame with a new one at the same address, as the pane's Reload does. */
async function openStudioLike(dir, ctxOpts, { w, h }) {
  const site = createStaticServer(dir);
  const port = await listen(site, 0, '127.0.0.1');
  closers.push(() => new Promise((res) => site.close(res)));
  const origin = `http://127.0.0.1:${port}`;
  const host = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><style>html,body{margin:0;background:#202020;color-scheme:dark}iframe{border:0;display:block;width:${w}px;height:${h}px}</style>
<div id="pane"></div>
<script>
let frame = null, heard = false;
const layout = () => frame.contentWindow.postMessage({ source: 'instafy-host', v: 1, type: 'layout', caps: { location: 'host' }, theme: 'dark' }, '${origin}');
window.mount = () => { heard = false; const f = document.createElement('iframe'); f.src = '${origin}/?instafy_host=studio'; f.onload = layout; frame = f; document.getElementById('pane').replaceChildren(f); };
addEventListener('message', (e) => { if (frame && e.source === frame.contentWindow && !heard) { heard = true; layout(); } });
window.mount();
</script>`);
  });
  const hport = await listen(host, 0, '127.0.0.1');
  closers.push(() => new Promise((res) => host.close(res)));
  const browser = await launchChromium(pw);
  closers.push(() => browser.close());
  const ctx = await browser.newContext(ctxOpts);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort().catch(() => {}));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${hport}/`);
  const frame = () => page.frames().find((f) => f.url().startsWith(origin));
  const reload = () => page.evaluate(() => window.mount());
  return { page, frame, errors, reload };
}

/** Capture the viewport at (x, y), then decode the PNG in the page itself. */
const capturePixel = (page, x, y) => page.screenshot({ clip: { x, y, width: 2, height: 2 } });

async function decodePixel(page, png) {
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}

async function pixel(page, x, y) {
  return decodePixel(page, await capturePixel(page, x, y));
}
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Tiles may already be available while the marker has yet to reach the next rendered frame.
async function renderedPoint(frame, coordinates, id) {
  const point = await frame.waitForFunction(([ll, id]) => {
    const map = uw.map, { x, y } = map.project(ll);
    if (!map.isMoving() && map.queryRenderedFeatures([x, y]).some(f => f.properties?.id === id)) return { x, y };
  }, [coordinates, id]);
  return point.jsonValue();
}

test('only a real map or list click selects the exact loaded feature for the chat', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('picks');
  const file = path.join(dir, 'data/stops.geojson');
  // Keep the file bytes distinct from a reserialisation, even after the map normalises its feature.
  fs.writeFileSync(file, '\uFEFF' + fs.readFileSync(file, 'utf8') + '\r\n');
  const blob = f => {
    const bytes = fs.readFileSync(f);
    return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  };
  const configBlobOid = blob(path.join(dir, 'map.config.json')), layerBlobOid = blob(file);
  const { page, frame, errors, release, layout } = await openHosted(dir, { reducedMotion: 'reduce' }, { w: 1050, h: 700 });
  release();
  await layout('light');
  await frame.waitForFunction(() => window.__uwReady && !uw.map.isMoving());
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'layout-ack' && m.payload.supports.includes('map-selection')));
  const session = await page.evaluate(() => crypto.randomUUID());
  const reports = () => page.evaluate(() => window.__msgs.filter(m => m.type === 'map-selection'));
  const wait = n => page.waitForFunction(n => window.__msgs.filter(m => m.type === 'map-selection').length >= n, n);
  const row = frame.locator('.uw-row[data-layer="sights"][data-id="sight"]');
  await row.click();
  assert.deepEqual(await reports(), [], 'no opt-in yet');
  await page.evaluate(([origin, session]) => document.getElementById('f').contentWindow.postMessage({
    source: 'instafy-host', type: 'map-resume', v: 1, session, view: null, selection: true,
  }, origin), [new URL(frame.url()).origin, session]);
  await wait(1);
  const message = selection => ({ source: 'instafy-map', type: 'map-selection', v: 1, payload: { session, selection } });
  const sight = message({ layerId: 'sights', featureId: 'sight', configBlobOid, layerBlobOid: blob(path.join(dir, 'data/sights.geojson')) });
  assert.deepEqual(await reports(), [sight]);
  await frame.evaluate(() => uw.select('stays', 'base', { from: 'map', isTrusted: true }));
  await wait(2);
  await frame.evaluate(() => {
    uw.clearSelection();
    document.querySelector('.uw-row[data-layer="sights"]').click();
    uw.clearSelection();
    uw.map.jumpTo({ center: [-8.6109, 41.1496], zoom: 16 });
  });
  // Changing the file on disk after opening cannot give the old rendered point the new file's identity.
  fs.appendFileSync(file, ' ');
  const position = await renderedPoint(frame, PLACES.stop, 'stop');
  await frame.locator('.maplibregl-canvas').click({ position });
  await frame.waitForFunction(() => uw.state.selected?.id === 'stop');
  await wait(3);
  assert.deepEqual(await reports(), [sight, message(null), message({ layerId: 'stops', featureId: 'stop', configBlobOid, layerBlobOid })]);
  await frame.evaluate(() => uw.dropPin([-8.6, 41.15]));
  await wait(4);
  assert.deepEqual((await reports()).at(-1), message(null), 'the pin only clears, without sending coordinates');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a live reload confirms only the open picked card with freshly loaded bytes and a new session', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('live-pick');
  const { page, frame, errors, release, layout } = await openHosted(dir, { reducedMotion: 'reduce' }, { w: 1050, h: 700 });
  release();
  const origin = new URL(frame.url()).origin;
  const messages = () => page.evaluate(() => window.__msgs.filter(m => m.type?.startsWith('map-selection')));
  const wait = n => page.waitForFunction(n => window.__msgs.filter(m => m.type?.startsWith('map-selection')).length >= n, n);
  const start = async confirmSelection => {
    await frame.waitForFunction(() => window.__uwReady && !uw.map.isMoving());
    await layout('light');
    await page.waitForFunction(() => window.__msgs.some(m => m.type === 'layout-ack' && m.payload.supports.includes('map-selection-confirm')));
    const session = crypto.randomUUID();
    await page.evaluate(({ origin, session, confirmSelection }) => document.getElementById('f').contentWindow.postMessage({
      source: 'instafy-host', type: 'map-resume', v: 1, session, view: null, selection: true, confirmSelection,
    }, origin), { origin, session, confirmSelection });
    return session;
  };
  const reload = async () => {
    const previous = await frame.evaluate(() => {
      uw.reload();
      const state = JSON.parse(sessionStorage.getItem('uw:reload:' + location.pathname));
      return { time: performance.timeOrigin, state };
    });
    assert.deepEqual(Object.keys(previous.state).sort(), ['at', 'card', 'note', 'picked', 'snap', 'tab']);
    await frame.waitForFunction(t => performance.timeOrigin !== t && window.__uwReady, previous.time);
    return previous.state;
  };
  let session = await start(false);
  await frame.locator('.uw-row[data-layer="sights"][data-id="sight"]').click();
  await wait(1);
  const initial = (await messages())[0].payload.selection;
  assert.equal(initial.featureId, 'sight');
  for (const [i, layer] of ['stops', 'sights'].entries()) {
    fs.appendFileSync(path.join(dir, 'data', layer + '.geojson'), ' ');
    const state = await reload();
    assert.equal(state.picked, true);
    const announcement = (await messages()).at(-1);
    assert.equal(announcement.type, 'map-selection-reloading');
    assert.deepEqual(announcement.payload, { session });
    session = await start(true);
    await wait(3 + 2 * i);
    const confirmation = (await messages()).at(-1);
    assert.equal(confirmation.type, 'map-selection-confirm');
    assert.equal(confirmation.payload.session, session);
    const bytes = fs.readFileSync(path.join(dir, 'data/sights.geojson'));
    const layerBlobOid = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    assert.deepEqual(confirmation.payload.selection, { ...initial, layerBlobOid });
    assert.equal(layerBlobOid === initial.layerBlobOid, i === 0);
  }
  // A scripted choice invalidates the restored target and cannot renew it on another reload.
  await frame.evaluate(() => uw.select('stays', 'base'));
  await wait(6);
  assert.equal((await messages()).at(-1).payload.selection, null);
  assert.equal((await reload()).picked, false);
  session = await start(true);
  await wait(7);
  const reports = await messages();
  assert.deepEqual(reports.at(-1).payload, { session, selection: null });
  assert.deepEqual(reports.map(m => m.type), ['map-selection', 'map-selection-reloading', 'map-selection-confirm',
    'map-selection-reloading', 'map-selection-confirm', 'map-selection', 'map-selection-confirm']);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a touch pick with duplicate IDs asks for a new selection, then clears on Escape', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('touch-pick');
  const points = [pt('same', PLACES.stop, { name: 'First' }), pt('same', CENTRE, { name: 'Second' })];
  fs.writeFileSync(path.join(dir, 'data/stops.geojson'), JSON.stringify({ type: 'FeatureCollection', features: points }));
  const size = { width: 390, height: 800 };
  const { page, frame, errors, release, layout } = await openHosted(dir,
    { viewport: size, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }, { w: size.width, h: size.height });
  release();
  await layout('light');
  await frame.waitForFunction(() => window.__uwReady);
  await page.evaluate(origin => document.getElementById('f').contentWindow.postMessage({
    source: 'instafy-host', type: 'map-resume', v: 1, session: crypto.randomUUID(), view: null, selection: true,
  }, origin), new URL(frame.url()).origin);
  await frame.evaluate(ll => { uw.map.jumpTo({ center: ll, zoom: 16 }); }, PLACES.stop);
  const position = await renderedPoint(frame, PLACES.stop, 'same');
  await frame.locator('.maplibregl-canvas').tap({ position });
  await frame.waitForFunction(() => uw.state.selected?.id === 'same');
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'map-selection'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'map-selection' && m.payload.selection === null));
  assert.deepEqual(await page.evaluate(() => window.__msgs.filter(m => m.type === 'map-selection').map(m => m.payload.selection)),
    [{ state: 'reselect' }, null]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a fresh viewer resumes the private camera and layer toggles, then stops sending after location or follow', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('resume');
  const { page, frame, errors, release, size, post } = await openHosted(dir, { reducedMotion: 'reduce' }, { w: 1050, h: 700 });
  release();
  // A second server gives the same map a different viewer origin, as a Studio reload does.
  const fresh = async () => {
    const site = createStaticServer(dir);
    const port = await listen(site, 0, '127.0.0.1');
    closers.push(() => new Promise(resolve => site.close(resolve)));
    await frame.goto(`http://127.0.0.1:${port}/?instafy_host=studio`);
  };
  // A layout ack also fences any earlier parent messages.
  const layout = async () => {
    await page.evaluate(() => { window.__msgs = window.__msgs.filter(m => m.type !== 'layout-ack'); });
    await post({ type: 'layout', caps: { location: 'host' } });
    await page.waitForFunction(() => window.__msgs.some(m => m.type === 'layout-ack' && m.payload.supports.includes('map-resume')));
  };
  const resume = async view => {
    await layout();
    await frame.waitForFunction(() => window.__uwReady);
    const session = await page.evaluate(() => crypto.randomUUID());
    await post({ type: 'map-resume', session, view });
    await layout();
    return session;
  };
  const reports = () => page.evaluate(() => window.__msgs.filter(m => m.type === 'map-view'));
  const refit = async () => {
    for (const w of [390, 1050]) {
      await size(w, 700);
      await frame.waitForFunction(width => uw.map.getCanvas().clientWidth === width, w);
      await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        uw.map.fire('moveend'); resolve();
      }))));
    }
    await layout();
    assert.ok(await page.evaluate(() => window.__msgs.some(m => m.type === 'layout-ack' && m.payload.drawn === true)));
  };
  const first = await resume(null);
  await refit();
  assert.deepEqual(await reports(), [], 'consecutive resizes never freeze a default view');
  await frame.evaluate(() => {
    uw.map.jumpTo({ center: [-8.615, 41.148], zoom: 14.5, bearing: 24, pitch: 32 });
    uw.setLayerVisible('sights', false);
  });
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'map-view' && m.payload.view.off.length === 1));
  const sent = await reports(), { session, view } = sent.at(-1).payload;
  assert.equal(session, first);
  assert.deepEqual(Object.keys(view).sort(), ['camera', 'off', 'on']);
  assert.ok(view.camera.every((x, i) => Math.abs(x - [-8.615, 41.148, 14.5, 24, 32][i]) < 1e-6));
  assert.ok(Number.isInteger(view.off[0]));
  await fresh();
  await frame.waitForFunction(() => window.__uwReady);
  await refit();
  const second = await resume(view);
  await frame.waitForFunction(() => location.hash.includes('off=sights') && location.hash.includes('@=-8.61500,41.14800,14.50,24,32'));
  assert.deepEqual(await reports(), sent, 'no echo on restore');
  await frame.evaluate(() => uw.setLayerVisible('sights', true));
  await layout();
  const after = await reports();
  assert.equal(after.at(-1).payload.session, second);
  assert.deepEqual(after.at(-1).payload.view.off, []);
  assert.deepEqual(await page.evaluate(() => window.__msgs.filter(m => ['view', 'tap', 'interact'].includes(m.type))), []);
  await frame.locator('[data-id="uw-locate"]').click();
  const id = await page.waitForFunction(() => window.__msgs.find(m => m.type === 'location-request')?.payload.id);
  await post({ type: 'location', payload: { id: await id.jsonValue(), coords: { latitude: 42, longitude: 10, accuracy: 10 }, timestamp: Date.now() } });
  await frame.locator('.uw-me').waitFor({ state: 'attached' });
  await frame.evaluate(() => uw.map.jumpTo({ zoom: 16 }));
  await layout();
  assert.deepEqual(await reports(), after, 'no location or subsequent movements');
  await fresh();
  await layout();
  await frame.waitForFunction(() => window.__uwReady);
  await frame.evaluate(() => {
    uw.map.jumpTo({ zoom: 16 });
    uw.setLayerVisible('stays', false);
  });
  assert.deepEqual(await reports(), after, 'no update before the handshake');
  const third = await resume(view);
  const early = await reports();
  assert.equal(early.length, after.length + 1);
  assert.equal(early.at(-1).payload.session, third);
  assert.equal(early.at(-1).payload.view.camera[2], 16);
  assert.notDeepEqual(early.at(-1).payload.view.off, view.off);
  assert.match(await frame.evaluate(() => uw.view().s), /off=stays/);
  await post({ type: 'apply-view', payload: await frame.evaluate(() => uw.view()), smooth: false });
  await frame.waitForFunction(() => uw.follow.following);
  await frame.evaluate(() => uw.map.jumpTo({ zoom: 15 }));
  await layout();
  assert.deepEqual(await reports(), early, 'the presenter’s view is private');
  assert.deepEqual(errors, []);
});

test('a private viewer stops saving and clears a chat pick before the first group frame, including after reload', { skip, timeout: 120000 }, async () => {
  const { page, frame, errors, release, layout, post } = await openHosted(makeSite('view-group'),
    { reducedMotion: 'reduce' }, { w: 1050, h: 700 });
  release();
  const handshake = async () => {
    await frame.waitForFunction(() => window.__uwReady && !uw.map.isMoving());
    await layout('light');
    await post({ type: 'map-resume', selection: true, session: crypto.randomUUID(), view: null });
    await page.waitForFunction(() => window.__msgs.some(m => m.type === 'layout-ack' &&
      ['shared-location', 'map-selection', 'map-resume'].every(cap => m.payload.supports.includes(cap))));
  };
  await handshake();
  await frame.locator('.uw-row[data-layer="sights"][data-id="sight"]').click();
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'map-selection' && m.payload.selection?.featureId === 'sight'));
  const overlay = Promise.withResolvers();
  closers.push(() => overlay.resolve());
  await page.route('**/engine/shared-map.mjs', async route => { await overlay.promise; await route.continue(); });
  const peer = { id: 'walk', name: 'Walkmate', latitude: 47.266, longitude: 11.392, activity: 'walk', accuracy: 3, ageMs: 0 };
  const group = (positions, reconnecting = false) => post({ type: 'shared-location', payload: { selfId: 'viewer', positions, reconnecting } });
  await group([peer]);
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'map-selection' && m.payload.selection === null));
  await page.evaluate(() => { window.__msgs = []; });
  await frame.evaluate(() => { uw.clearSelection(); uw.map.jumpTo({ zoom: 14 }); });
  overlay.resolve();
  await frame.locator('.uw-peer').waitFor();
  await frame.waitForFunction(() => !uw.map.isMoving());
  assert.equal(await frame.evaluate(() => uw.view().cam), null);
  await group([], true);
  await group([peer]);
  await frame.locator('.uw-peer').waitFor();
  await group([]);
  await frame.locator('.uw-peer').waitFor({ state: 'detached' });
  await frame.evaluate(() => uw.map.jumpTo({ zoom: 15 }));
  const time = await frame.evaluate(() => { uw.reload(); return performance.timeOrigin; });
  await frame.waitForFunction(t => performance.timeOrigin !== t && window.__uwReady, time);
  await handshake();
  await frame.evaluate(() => uw.map.jumpTo({ zoom: 16 }));
  await frame.locator('.uw-row[data-layer="sights"][data-id="sight"]').click();
  await page.evaluate(() => { window.__msgs = window.__msgs.filter(m => m.type !== 'layout-ack'); });
  await layout('light');
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'layout-ack'));
  const reports = await page.evaluate(() => window.__msgs.filter(m => m.type === 'map-view' ||
    m.type?.startsWith('map-selection') || m.type === 'location-request' || m.type === 'draft'));
  assert.deepEqual(reports, []);
  assert.deepEqual(errors, []);
});

test('flat maps skip trail and hike controls while unplanned relief retains the 3D toggle', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('optional-terrain');
  const { page, errors } = await open(dir, { viewport: { width: 390, height: 780 } });
  const ready = () => page.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  const modules = () => page.evaluate(() => performance.getEntriesByType('resource')
    .map(r => new URL(r.name).pathname).filter(p => /^\/engine\/(outdoor|hike-ui)\.mjs$/.test(p)));
  await ready();
  assert.equal(await page.evaluate(() => uw.select('__outdoor', 'removed')), false);
  assert.deepEqual(await modules(), []);

  const file = path.join(dir, 'map.config.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  cfg.basemap.relief = true;
  cfg.layers.push({ id: 'walk', type: 'route', data: { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { id: 'park' }, geometry: { type: 'LineString', coordinates: [PLACES.sight, PLACES.base] } },
  ] } });
  fs.writeFileSync(file, JSON.stringify(cfg));
  await page.reload();
  await ready();
  assert.deepEqual(await modules(), []);
  assert.ok(await page.evaluate(() => uw.getLayer('walk').byFid.has('park')));
  assert.equal(await page.evaluate(() => { uw.set3d(true); return uw.map.getTerrain()?.source; }), 'uw--dem');
  assert.deepEqual(errors, []);
});

test('a dark page draws a dark map from its first frame, while the tiles are still on their way; a light page a light one', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('paint');
  for (const scheme of ['dark', 'light']) {
    const { page, errors, release } = await open(dir, { viewport: { width: 1024, height: 768 }, colorScheme: scheme }, { hold: true });
    // the style is in and drawing; the tiles, sprite and fonts are held, so the map has not loaded
    await page.waitForFunction(() => { try { return window.uw.map.getStyle().layers.length > 0; } catch { return false; } }, null, { timeout: 30000 });
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => window.__uwReady), false, 'still waiting for its tiles');
    assert.equal(await page.evaluate(() => window.uw.map.loaded()), false);
    // the map area, right of the side panel
    const c = await pixel(page, 760, 420);
    release();
    if (scheme === 'dark') assert.ok(lum(c) < 70, `a dark page shows dark land before its tiles, not the style's light land: rgb(${c})`);
    else assert.ok(lum(c) > 200, `a light page shows the style's light land: rgb(${c})`);
    assert.deepEqual(errors, []);
  }
});

/** Every place's position in the frame, and the part of the frame the sheet leaves for the map. */
const placesIn = (page) => page.evaluate((places) => {
  const m = window.uw.map, sheet = document.querySelector('.uw-sheet');
  const pts = Object.fromEntries(Object.entries(places).map(([k, c]) => { const p = m.project(c); return [k, [Math.round(p.x), Math.round(p.y)]]; }));
  return { W: innerWidth, H: innerHeight, top: Math.round(sheet.getBoundingClientRect().top), pts, center: m.getCenter().toArray(), zoom: m.getZoom() };
}, PLACES);

test('a map opened wide shows every place when its frame turns phone-sized; once someone moves it, a new size leaves it alone', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('narrow');
  const { page, errors } = await open(dir, { viewport: { width: 1024, height: 768 } });
  await page.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  const wide = await placesIn(page);
  for (const [k, [x, y]] of Object.entries(wide.pts)) assert.ok(x > 400 && x < wide.W && y > 0 && y < 768, `${k} beside the side panel: ${JSON.stringify(wide)}`);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(800);
  const phone = await placesIn(page);
  for (const [k, [x, y]] of Object.entries(phone.pts)) {
    assert.ok(x >= 8 && x <= phone.W - 8, `${k} across the phone, not at or past its edge (x ${x} of ${phone.W}): ${JSON.stringify(phone)}`);
    assert.ok(y >= 8 && y <= phone.top - 8, `${k} above the sheet (y ${y}, sheet at ${phone.top}): ${JSON.stringify(phone)}`);
  }
  // the person moves the map: from then on the camera is theirs
  await page.mouse.move(190, 300); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(190 - i * 10, 300 + i * 4);
  await page.mouse.up();
  // the drag's inertia runs on after the release (0.2 to 0.5 s here, longer after a fast flick): the camera is the
  // person's once it has come to rest, sampled twice in a row
  await page.waitForFunction(() => {
    const m = window.uw.map, k = JSON.stringify([m.getCenter(), m.getZoom()]);
    const still = !m.isMoving() && window.__restCam === k;
    window.__restCam = k;
    return still;
  }, null, { polling: 200, timeout: 15000 });
  const moved = await placesIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  const after = await placesIn(page);
  assert.ok(Math.abs(after.center[0] - moved.center[0]) < 1e-7 && Math.abs(after.center[1] - moved.center[1]) < 1e-7 && Math.abs(after.zoom - moved.zoom) < 1e-6,
    `a moved map keeps its camera: ${JSON.stringify({ moved, after })}`);
  assert.deepEqual(errors, []);
});

test('phone: dragging the sheet by its handle raises it, and dragging it back down lowers it (mouse events, as a desktop browser at phone size sends)', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('drag');
  const { page, errors } = await open(dir, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await page.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  const snap = () => page.evaluate(() => document.querySelector('.uw-sheet').dataset.snap);
  const handle = () => page.evaluate(() => { const r = document.querySelector('.uw-handle').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  const drag = async (dy) => {
    const [x, y] = await handle();
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x, y + (dy * i) / 10);
    await page.mouse.up();
    await page.waitForTimeout(700);
  };
  assert.equal(await snap(), 'peek');
  await drag(-320);
  assert.notEqual(await snap(), 'peek', 'dragged up, the sheet rose');
  const up = await snap();
  await drag(500);
  assert.equal(await snap(), 'peek', `dragged down from ${up}, it is lowered again`);
  // a press on the handle without a drag still steps it
  const [x, y] = await handle();
  await page.mouse.click(x, y);
  await page.waitForTimeout(600);
  assert.equal(await snap(), 'half');
  assert.deepEqual(errors, []);
});

// Studio on a light device in its dark theme: the frame knows the theme only from the host's message, which can come
// after the style is in. The map then stayed light under the dark page for as long as the tiles took (2 to 3 s on a
// reload).
test('in a host\'s frame, the host\'s dark theme turns the map dark as soon as it comes, while the tiles are still on their way', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('host-theme');
  const { page, frame, errors, release, layout, styleIn } = await openHosted(dir, { viewport: { width: 640, height: 700 }, colorScheme: 'light' }, { w: 600, h: 650 });
  await styleIn();
  await page.waitForTimeout(300);
  const before = await pixel(page, 300, 120);
  assert.ok(lum(before) > 200, `light before the host says anything (a light device): rgb(${before})`);
  await layout('dark');
  await frame.waitForFunction(() => document.documentElement.dataset.uwHostTheme === 'dark', null, { timeout: 5000 });
  await page.waitForTimeout(500);
  assert.equal(await frame.evaluate(() => window.__uwReady), false, 'still waiting for its tiles');
  assert.equal(await frame.evaluate(() => window.uw.map.loaded()), false);
  const after = await pixel(page, 300, 120);
  release();
  assert.ok(lum(after) < 70, `dark as soon as the host says so, not once every tile is in: rgb(${after})`);
  assert.deepEqual(errors, []);
});

// A host still laying out its pane: the frame starts short and gets its height while the tiles load. The camera stayed
// fitted to the short frame (zoomed out) until every tile was in, then zoomed to the places.
test('in a host\'s frame resized while the tiles load, the first view fits the places in the new size at once and stays when the tiles come', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('host-size');
  const { page, frame, errors, release, layout, size, styleIn } = await openHosted(dir, { viewport: { width: 400, height: 700 }, colorScheme: 'dark' }, { w: 375, h: 200 });
  await styleIn();
  await layout('dark');
  await size(375, 650);
  await page.waitForTimeout(800);
  assert.equal(await frame.evaluate(() => window.__uwReady), false, 'still waiting for its tiles');
  const loading = await placesIn(frame);
  assert.equal(loading.H, 650);
  for (const [k, [x, y]] of Object.entries(loading.pts)) {
    assert.ok(x >= 8 && x <= loading.W - 8 && y >= 8 && y <= loading.top - 8, `${k} above the sheet while the tiles load: ${JSON.stringify(loading)}`);
  }
  release();
  await frame.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  await page.waitForTimeout(300);
  const ready = await placesIn(frame);
  assert.ok(Math.abs(ready.zoom - loading.zoom) < 0.01 && Math.abs(ready.center[0] - loading.center[0]) < 1e-5 && Math.abs(ready.center[1] - loading.center[1]) < 1e-5,
    `the first view does not move when the tiles come in: ${JSON.stringify({ loading, ready })}`);
  assert.deepEqual(errors, []);
});

// After a press on a map's card the pane said "Opening <title>…" only until the frame loaded, then showed a dark, empty
// pane for 2 to 5 s while the map drew itself. A host keeps its line for a page that lists "ready" in its layout-ack,
// until that page says `ready`.
test('in a host\'s frame, the map says it draws itself after it loads and says `ready` once drawn', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('host-ready');
  const { frame, errors, release, layout, styleIn, said } = await openHosted(dir, { viewport: { width: 640, height: 700 }, colorScheme: 'dark' }, { w: 600, h: 650 });
  await styleIn();
  await layout('dark');
  await frame.waitForTimeout(500);
  const early = await said();
  const ack = early.find((m) => m.type === 'layout-ack');
  assert.ok(ack?.supports?.includes('ready'), `the layout-ack lists "ready": ${JSON.stringify(early)}`);
  assert.equal(early.filter((m) => m.type === 'ready').length, 0, 'not drawn while its tiles are on their way');
  release();
  await frame.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  await frame.waitForTimeout(300);
  assert.equal((await said()).filter((m) => m.type === 'ready').length, 1, 'says ready once, when its first view is drawn');
  assert.deepEqual(errors, []);

});

// A map that cannot draw shows why, and says `ready` at once, so a host never holds "Opening …" over its message for
// 15 s. Its ready mark stays "false": the card keeps its picture instead of taking one of the message, and a page check
// still says the page never drew. A style that does not load (one that does not parse) and settings that break the
// start (not an object, a list that is not one) left the map empty with no reason and no `ready`.
test('in a host\'s frame, a map that cannot draw (settings or style that do not load, a start that breaks) shows why and says `ready` at once; its ready mark stays "false"', { skip, timeout: 180000 }, async () => {
  const cases = {
    'host-broken-settings': (dir) => fs.writeFileSync(path.join(dir, 'map.config.json'), '{ "title": '),
    'host-broken-style': (dir) => fs.writeFileSync(path.join(dir, 'style.json'), '{ "version": 8, '),
    'host-null-settings': (dir) => fs.writeFileSync(path.join(dir, 'map.config.json'), 'null'),
    'host-missing-comparison': (dir) => {
      const file = path.join(dir, 'map.config.json');
      const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.writeFileSync(file, JSON.stringify({ ...cfg, question: { ask: 'Which stay?' } }));
      fs.unlinkSync(path.join(dir, 'engine', 'question.js'));
    },
    'host-broken-start': (dir) => {
      const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'map.config.json'), 'utf8'));
      fs.writeFileSync(path.join(dir, 'map.config.json'), JSON.stringify({ ...cfg, layers: 5 }));
    },
  };
  for (const [name, breakIt] of Object.entries(cases)) {
    const dir = makeSite(name);
    breakIt(dir);
    const b = await openHosted(dir, { viewport: { width: 640, height: 700 }, colorScheme: 'dark' }, { w: 600, h: 650 });
    await b.frame.waitForSelector('.uw-fatal', { timeout: 30000 }).catch(() => assert.fail(`${name}: no message says why the map cannot draw`));
    await b.layout('dark');
    await b.frame.waitForTimeout(500);
    const said = await b.said();
    assert.ok(said.find((m) => m.type === 'layout-ack')?.supports?.includes('ready'), `${name}: ${JSON.stringify(said)}`);
    assert.equal(said.filter((m) => m.type === 'ready').length, 1, `${name}: says ready once, at once: ${JSON.stringify(said)}`);
    assert.equal(await b.frame.evaluate(() => document.querySelectorAll('.uw-fatal').length), 1, `${name}: one message`);
    assert.equal(await b.frame.evaluate(() => document.documentElement.getAttribute('data-instafy-ready')), 'false', `${name}: never pictured as drawn`);
    assert.equal(await b.frame.evaluate(() => window.__uwReady), false, name);
    b.release();
  }
});

// A host whose chrome covers part of the frame (its composer, a chat sheet over the pane) says so in a layout that can
// come while the tiles load. The first view stayed fitted to the whole frame, with places under the host's chrome,
// until every tile was in.
test('in a host\'s frame, a layout whose chrome covers the bottom of the frame while the tiles load fits the places above it at once', { skip, timeout: 120000 }, async () => {
  const dir = makeSite('host-insets');
  const H = 650, COVER = 380;
  const { page, frame, errors, release, layout, styleIn } = await openHosted(dir, { viewport: { width: 960, height: 700 }, colorScheme: 'dark' }, { w: 900, h: H });
  await styleIn();
  await page.waitForTimeout(500);
  const first = await placesIn(frame);
  assert.ok(Object.values(first.pts).some(([, y]) => y > H - COVER), `a place sits where the host's chrome will be: ${JSON.stringify(first)}`);
  await layout('dark', { insets: { top: 0, bottom: COVER, left: 0, right: 0 } });
  await page.waitForTimeout(800);
  assert.equal(await frame.evaluate(() => window.__uwReady), false, 'still waiting for its tiles');
  const loading = await placesIn(frame);
  assert.equal(loading.H, H, 'the frame kept its size: only the host\'s chrome changed');
  for (const [k, [x, y]] of Object.entries(loading.pts)) {
    assert.ok(x >= 8 && x <= loading.W - 8 && y >= 8 && y <= H - COVER - 8, `${k} above the host's chrome while the tiles load: ${JSON.stringify(loading)}`);
  }
  release();
  await frame.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  await page.waitForTimeout(300);
  const ready = await placesIn(frame);
  assert.ok(Math.abs(ready.zoom - loading.zoom) < 0.01 && Math.abs(ready.center[0] - loading.center[0]) < 1e-5 && Math.abs(ready.center[1] - loading.center[1]) < 1e-5,
    `the first view does not move when the tiles come in: ${JSON.stringify({ loading, ready })}`);
  assert.deepEqual(errors, []);
});

// Studio's Reload in its dark theme on a light device showed the map light for under a second: the page's light
// background until the engine's modules ran (they run after the first frames; the host's theme from its last layout
// is now on the page before it draws), then the style's light land fading to the dark look over MapLibre's 300 ms
// transition (the first look now goes in without a fade, until the map is drawn).
test('in a dark host on a light device, a Reload is dark from its first frame: no light page before the engine runs, no fade from the style\'s light land', { skip, timeout: 180000 }, async () => {
  const dir = makeSite('host-reload');
  const { page, frame, errors, reload } = await openStudioLike(dir, { viewport: { width: 640, height: 680 }, colorScheme: 'light' }, { w: 600, h: 640 });
  for (let i = 0; i < 300 && !frame(); i++) await page.waitForTimeout(100);
  await frame().waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  // Sample the compositor directly. Waiting for page layout before every
  // screenshot can miss the first frames while the map and itinerary load.
  const cdp = await page.context().newCDPSession(page);
  const sample = async () => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true,
      clip: { x: 450, y: 150, width: 2, height: 2, scale: 1 } });
    return Buffer.from(data, 'base64');
  };
  for (let i = 1; i <= 3; i++) {
    await reload();
    // Sample immediately after mounting. Decoding the previous PNG in the page
    // between screenshots can hide the next frame during a slow reload.
    const t0 = Date.now(), frames = [];
    while (Date.now() - t0 < 1500) frames.push([Date.now() - t0, await sample()]);
    const seen = await Promise.all(frames.map(async ([ms, png]) => [ms, lum(await decodePixel(page, png))]));
    const light = seen.filter(([, L]) => L > 70);
    assert.ok(seen.length >= 15, `sampled often enough: ${seen.length}`);
    assert.deepEqual(light, [], `reload ${i}: frames lighter than the dark host (ms, luminance): ${JSON.stringify(seen)}`);
    for (let k = 0; k < 300 && !frame(); k++) await page.waitForTimeout(100);
    await frame().waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
    assert.equal(await frame().evaluate(() => document.documentElement.dataset.uwHostTheme), 'dark');
  }
  assert.deepEqual(errors, []);
});

test('a hosted trip can change days, navigate and draft before streets load, without opening the base after reload', { skip, timeout: 90000 }, async () => {
  const dir = makeSite('host-trip');
  const file = path.join(dir, 'map.config.json'), cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const focus = { layer: 'stays', id: 'base' };
  const sights = cfg.layers[0];
  const visits = ['sight', 'park'];
  const coords = [PLACES.sight, PLACES.hotel];
  const data = (layer, features) => fs.writeFileSync(path.join(dir, layer.data), JSON.stringify({ type: 'FeatureCollection', features }));
  data(sights, visits.map((id, i) => pt(id, coords[i], { name: i ? 'Park' : 'Bookshop' })));
  const routes = ['sat', 'sun'];
  cfg.version = 2;
  cfg.plan = { days: routes.map((id, i) => {
    const layer = { type: 'route', id, data: 'data/' + id + '.geojson' };
    data(layer, [{ type: 'Feature', properties: { id, mode: 'foot', from: 'base', to: 'base', via: [visits[i]], duration_min: 18 },
      geometry: { type: 'LineString', coordinates: [PLACES.base, coords[i], PLACES.base] } }]);
    cfg.layers.push(layer);
    return { title: id, focus, items: [{ ref: { layer: 'sights', id: visits[i] } }] };
  }) };
  fs.writeFileSync(file, JSON.stringify(cfg));
  const { page, frame, errors, release, layout, said } = await openHosted(dir, { viewport: { width: 390, height: 624 }, hasTouch: true }, { w: 390, h: 624 });
  await layout('light', { caps: { draft: true } });
  await page.waitForFunction(() => window.__msgs.some((m) => m.type === 'ready'), null, { timeout: 12000 });
  assert.equal(await frame.evaluate(() => window.__uwReady), false, 'capture still waits for tiles');
  assert.deepEqual(await frame.evaluate(() => uw.config.plan.days.map((d) => d.route)), routes);
  assert.equal(await frame.evaluate(() => uw.map.getLayoutProperty('uw-sun', 'visibility')), 'none');
  await frame.locator('.uw-dayrow-h[data-day="1"]').tap();
  assert.equal(await frame.evaluate(() => uw.map.getLayoutProperty('uw-sat', 'visibility')), 'none');
  assert.equal(await frame.evaluate(() => uw.map.getLayoutProperty('uw-sun', 'visibility')), 'visible');
  assert.match(await frame.evaluate(() => JSON.stringify(uw.map.getFilter('uw-sights'))), /"sight"/);
  assert.match(await frame.evaluate(() => JSON.stringify(uw.map.getLayoutProperty('uw-sights', 'icon-image'))), /"park","uw:L:1:/);
  await frame.locator('[data-tab="places"]').tap();
  assert.ok(await frame.evaluate(() => !uw.map.getFilter('uw-sights')));
  await frame.locator('[data-tab="plan"]').tap();
  await frame.locator('.uw-item-go').tap();
  const go = frame.getByRole('link', { name: /Walk there/ });
  const dirLink = new URL(await go.getAttribute('href', { timeout: 5000 }));
  assert.equal(dirLink.searchParams.get('travelmode'), 'walking');
  assert.equal(dirLink.searchParams.get('origin'), null);
  const target = [...PLACES.hotel].reverse().join(',');
  assert.equal(dirLink.searchParams.get('destination'), target);
  const pano = new URL(await frame.getByRole('link', { name: /Street View/ }).getAttribute('href'));
  assert.equal(pano.searchParams.get('viewpoint'), target);
  assert.equal(pano.searchParams.get('map_action'), 'pano');
  await frame.getByRole('button', { name: 'More actions' }).tap();
  await frame.getByRole('button', { name: 'Add to chat' }).tap();
  const receipt = async (count, state) => {
    await page.waitForFunction((n) => window.__msgs.filter((m) => m.type === 'draft').length === n, count);
    return page.evaluate(([n, state]) => {
      const payload = window.__msgs.filter((m) => m.type === 'draft')[n - 1].payload;
      const frame = document.getElementById('f');
      frame.contentWindow.postMessage({ source: 'instafy-host', type: 'draft-status', v: 1, payload: { id: payload.id, state } }, new URL(frame.src).origin);
      return payload;
    }, [count, state]);
  };
  const payload = await receipt(1, 'added');
  assert.deepEqual(payload, { id: payload.id, text: 'Park (map · Day 2 · stop 1)' });
  await frame.getByText('Added to your draft.', { exact: false }).waitFor();
  await frame.getByRole('button', { name: 'More actions' }).tap();
  await frame.getByRole('button', { name: 'Add to chat' }).tap();
  await receipt(2, 'declined');
  assert.equal(await frame.getByLabel('Place for chat').inputValue(), 'Park (map · Day 2 · stop 1)');
  assert.ok(!(await said()).some((m) => m.type === 'ask' || m.type === 'intent'));
  release();
  await frame.waitForFunction(() => window.__uwReady);
  assert.equal((await said()).filter((m) => m.type === 'ready').length, 1);
  await frame.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
  await frame.evaluate(() => uw.clearSelection());
  await frame.locator('.uw-dayrow-h[data-day="1"]').tap();
  const preview = frame.getByRole('button', { name: 'Preview walk' });
  await preview.tap();
  await frame.getByRole('button', { name: 'End preview' }).tap();
  assert.equal(await frame.evaluate(() => uw.state.snap), 'half');
  await preview.tap();
  await frame.getByRole('button', { name: 'End preview' }).waitFor();
  await page.touchscreen.tap(155, 110);
  assert.ok(await frame.getByRole('button', { name: 'End preview' }).isHidden());
  assert.deepEqual(await frame.evaluate(() => uw.state.selected), { layer: 'stays', id: 'base' }, 'stopping did not clear or change the selection');
  await frame.waitForFunction(() => /card=0/.test(location.hash));
  await Promise.all([frame.waitForNavigation(), frame.evaluate(() => location.reload())]);
  await frame.waitForFunction(() => window.uw?.state.day === 1);
  assert.ok(await frame.locator('.uw-dayrow-h[data-day="1"]').isVisible());

  // A host without draft support and a blocked clipboard must still leave usable, selectable text.
  await layout('light', { caps: {} });
  await frame.waitForFunction(() => window.uw.host.layout?.caps.draft === false);
  await frame.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await frame.locator('.uw-item-go').tap();
  await frame.getByRole('button', { name: 'More actions' }).tap();
  await frame.getByRole('button', { name: 'Copy for chat' }).tap();
  assert.equal(await frame.getByLabel('Place for chat').inputValue(), 'Park (map · Day 2 · stop 1)');
  assert.equal((await said()).filter((m) => m.type === 'draft').length, 2);
  assert.deepEqual(await frame.evaluate(() => window.__uwErrors), []);
  assert.deepEqual(errors, []);
});

test('chat references match numbered pins, keep the day for the base and leave other places plain', { skip, timeout: 45000 }, async () => {
  const dir = makeSite('host-place');
  const file = path.join(dir, 'map.config.json'), cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const focus = { layer: 'stays', id: 'base' };
  const items = [{ ref: focus }, { ref: { layer: 'stops', id: 'stop' } }, { ref: { layer: 'sights', id: 'sight' } }];
  cfg.plan = { days: [{ title: 'Sunday', focus, items }] };
  fs.writeFileSync(file, JSON.stringify(cfg));
  const prefix = 'A'.repeat(169); // truncation must not split an emoji or lose the stop number
  fs.writeFileSync(path.join(dir, 'data/sights.geojson'), JSON.stringify({ type: 'FeatureCollection',
    features: [pt('sight', PLACES.sight, { name: prefix + '📚'.repeat(50) })] }));
  const { page, frame, errors, release, layout, said } = await openHosted(dir, {}, { w: 1050, h: 700 });
  await layout('light', { caps: {} });
  release();
  await frame.waitForFunction(() => window.__uwReady && uw.host.layout?.caps.draft === false);
  await frame.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.__copied = s; } } }));
  const expected = prefix + ' (map · Day 1 · stop 2)';
  for (const [layer, id, label] of [
    ['stays', 'hotel', 'Square hotel'],
    ['stays', 'base', 'Base hostel (map · Day 1)'],
    ['sights', 'sight', expected],
  ]) {
    await frame.evaluate(([layer, id]) => uw.select(layer, id, { fly: false }), [layer, id]);
    await frame.getByRole('button', { name: 'More actions' }).click();
    await frame.getByRole('button', { name: 'Copy for chat' }).click();
    assert.equal(await frame.evaluate(() => window.__copied), label);
  }
  assert.ok(!(await said()).some((m) => m.type === 'draft'));
  await layout('light', { caps: { draft: true } });
  await frame.waitForFunction(() => uw.host.layout.caps.draft);
  await frame.evaluate(() => uw.select('sights', 'sight', { fly: false }));
  await frame.getByRole('button', { name: 'More actions' }).click();
  await frame.getByRole('button', { name: 'Add to chat' }).click();
  await page.waitForFunction(() => window.__msgs.some((m) => m.type === 'draft'));
  const text = await page.evaluate(() => window.__msgs.find((m) => m.type === 'draft').payload.text);
  assert.ok(text.length <= 200);
  assert.equal(text, expected);
  assert.ok(!(await said()).some((m) => m.type === 'ask' || m.type === 'intent'));
  assert.deepEqual(errors, []);
});

test('a requested trip lists the requested places while the first plan is being made', { skip, timeout: 45000 }, async () => {
  const dir = makeSite('requested');
  const file = path.join(dir, 'map.config.json'), cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  cfg.layers = [];
  cfg.asked = [{ name: 'Old bookshop' }, { name: 'Park' }];
  fs.writeFileSync(file, JSON.stringify(cfg));
  const { frame, release } = await openHosted(dir, { viewport: { width: 390, height: 624 } }, { w: 390, h: 624 });
  await frame.getByText('Old bookshop · Park').waitFor({ timeout: 12000 });
  assert.doesNotMatch(await frame.locator('body').innerText(), /A blank map/);
  release();
  await frame.waitForFunction(() => window.__uwReady);
  await frame.waitForTimeout(400); // let the normal debounced camera write run
  assert.ok(!new URL(frame.url()).hash.includes('@='), 'the empty camera must not override a future plan');
});
