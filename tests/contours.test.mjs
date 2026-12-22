import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { addContours, contourView, decodeTerrarium, isolines, sampleElevations } from '../skills/interactive-map/starter/engine/contours.mjs';
import { Layers, RANK } from '../skills/interactive-map/starter/engine/layers.js';

const xy = (x, y) => [x, y];

test('flat ride contours share hillshade zoom only when the snapped grid covers the whole view', () => {
  const view = (width, height, zoom = 12.12, pitch = 0) => contourView({
    getZoom: () => zoom, getPitch: () => pitch, getCenter: () => ({ lng: 11.427, lat: 47.249 }),
    getBounds: () => ({ getWest: () => 11.427 - width / 2, getEast: () => 11.427 + width / 2,
      getNorth: () => 47.249 + height / 2, getSouth: () => 47.249 - height / 2 }),
  });
  const phone = view(0.063, 0.092);
  assert.equal(phone.z, 12);
  assert.equal(phone.step, 50);
  assert.equal(view(0.03, 0.025, 12.75).z, 13, 'match the nearest zoom even between integer zooms');
  const wide = view(0.204, 0.092);
  assert.equal(wide.z, 11, 'wide views retain their previous coverage');
  assert.equal(wide.step, phone.step);
  assert.equal(view(0.063, 0.092, 12.12, 45).z, 11);
  const close = view(0.02, 0.09, 15.2, 60);
  assert.equal(close.step, 10);
  assert.equal(close.z, 13);
  for (const area of [phone, wide, close, view(0.9, 0.8, 17.1, 60)]) {
    assert.ok(area.x1 - area.x0 <= 512 && area.y1 - area.y0 <= 512);
  }
});

test('Terrarium elevations decode signed metres and ignore voids, transparency and invalid heights', () => {
  const values = decodeTerrarium([131, 32, 128, 255, 127, 255, 0, 255, 0, 0, 0, 255, 128, 25, 0, 0, 255, 255, 0, 255]);
  assert.deepEqual([...values], [800.5, -1, NaN, NaN, NaN]);
});

test('one continuous labelled line traverses adjacent cells, and a summit is a ring', async () => {
  const lines = await isolines([90, 90, 90, 90, 110, 110, 110, 110], 4, 20, xy);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].properties, { ele: 100, major: true });
  assert.deepEqual(lines[0].geometry.coordinates, [[0, 0.5], [1, 0.5], [2, 0.5], [3, 0.5]]);
  const [loop] = await isolines([90, 90, 90, 90, 120, 90, 90, 90, 90], 3, 25, xy);
  const coords = loop.geometry.coordinates;
  assert.equal(coords.length, 5);
  assert.deepEqual(coords.at(-1), coords[0]);
  assert.equal((await isolines([90, 90, 90, 90, 100, 90, 90, 90, 90], 3, 25, xy)).length, 0);
});

test('saddles do not cross, gaps stay empty and several levels can cross the same edge', async () => {
  const saddle = await isolines([110, 95, 95, 110], 2, 25, xy);
  assert.equal(saddle.length, 2);
  for (const f of saddle) {
    const [[x, y], [u, v]] = f.geometry.coordinates;
    assert.ok(Math.hypot(u - x, v - y) < 0.5);
  }
  assert.deepEqual(await isolines([90, 90, NaN, 110], 2, 25, xy), []);
  assert.deepEqual(await isolines([-90, -10, -50, -20], 2, 25, xy), []);
  const lines = await isolines([50, 130, 50, 130], 2, 25, xy);
  assert.deepEqual(lines.map(f => f.properties.ele), [75, 100, 125]);
  assert.deepEqual(lines.map(f => f.properties.major), [false, true, false]);
});

// Use a synthetic 1 m per row gradient for network and image decoding tests.
function fakeTiles(t, fetch) {
  t.mock.method(globalThis, 'fetch', fetch);
  const pixels = new Uint8ClampedArray(256 * 256 * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([131, i >> 10, 0, 255], i);
  const canvas = { getContext: () => ({ drawImage() {}, getImageData: () => ({ data: pixels }) }) };
  globalThis.document = { createElement: () => canvas };
  globalThis.createImageBitmap = async () => ({ width: 256, height: 256, close() {} });
  t.after(() => { delete globalThis.createImageBitmap; delete globalThis.document; });
}

test('four terrain neighbours can load together while further requests wait', async t => {
  const gate = Promise.withResolvers();
  const requests = [];
  fakeTiles(t, async url => {
    requests.push(url);
    await gate.promise;
    return new Response('png');
  });
  const lookup = sampleElevations([[-1, -1], [1, -1], [-1, 1], [1, 1], [2, 1]]);
  assert.equal(requests.length, 4);
  gate.resolve();
  assert.ok((await lookup).every(Number.isFinite));
  assert.equal(requests.length, 5);
});

test('elevation profiles fetch public tile indices once, share decoded heights and allow cancellation', async t => {
  const requests = [], pending = new EventEmitter();
  fakeTiles(t, async (url, opts) => {
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.referrerPolicy, 'no-referrer');
    requests.push(url);
    if (requests.length === 1) return new Response('png');
    pending.emit('fetch');
    return new Promise((resolve, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)));
  });
  const point = [11.41, 47.22];
  const values = await sampleElevations([point, point, null, [0, 91]]);
  assert.ok(values[0] >= 768 && values[0] < 1024);
  assert.deepEqual(values, [values[0], values[0], null, null]);
  assert.deepEqual(await sampleElevations([point]), [values[0]]);
  assert.equal(requests.length, 1);
  assert.match(requests[0], /\/terrarium\/12\/\d+\/\d+\.png$/);
  const ctl = new AbortController();
  const started = once(pending, 'fetch');
  const lookup = sampleElevations([[10, 47]], ctl.signal);
  await started;
  ctl.abort();
  await assert.rejects(lookup, { name: 'AbortError' });
});

test('contours are lazy, credited, theme-aware and rendered below the active route, with missing tile gaps', async t => {
  const requests = [], events = new EventEmitter();
  fakeTiles(t, async url => {
    requests.push(url);
    return new Response('png', { status: requests.length === 2 ? 503 : 200 });
  });
  const style = { sources: {}, layers: [{ type: 'fill', id: 'water' }, { type: 'symbol', id: 'base-labels' }] };
  let zoom = 10;
  const map = Object.assign(new EventEmitter(), {
    getStyle: () => style, getSource: id => style.sources[id], getLayer: id => style.layers.find(l => l.id === id),
    addSource(id, spec) { style.sources[id] = { ...spec, setData(data) { this.data = data; } }; },
    addLayer(layer, before) { style.layers.splice(style.layers.findIndex(l => l.id === before), 0, layer); },
    setLayoutProperty(id, k, v) { (this.getLayer(id).layout ||= {})[k] = v; },
    setPaintProperty(id, k, v) { this.getLayer(id).paint[k] = v; },
    getZoom: () => zoom, getCenter: () => ({ lng: 0, lat: 47 }),
    getBounds: () => ({ getWest: () => -0.02, getEast: () => 0.02, getNorth: () => 47.01, getSouth: () => 46.99 }),
  });
  const ctx = { map, look: { state: { dark: 0 } } };
  ctx.layers = new Layers(ctx);
  ctx.layers.addMapLayer({ id: 'route' }, RANK.route);
  const overlay = addContours(ctx, state => events.emit(state));
  overlay.setVisible(false);
  assert.equal(map.getSource('uw--contours'), undefined);
  const low = once(events, 'zoom-in');
  overlay.setVisible(true);
  await low;
  assert.equal(requests.length, 0);
  assert.match(map.getSource('uw--contours').attribution, /Mapzen/);
  const ids = style.layers.map(l => l.id);
  assert.ok(ids.indexOf('uw--contours') < ids.indexOf('water'));
  assert.ok(ids.indexOf('uw--contour-labels') < ids.indexOf('route'));
  const line = map.getLayer('uw--contours'), color = line.paint['line-color'];
  ctx.layers.applyTheme(1);
  assert.notEqual(line.paint['line-color'], color);
  zoom = 13;
  const done = once(events, 'partial');
  map.emit('moveend');
  await done;
  const features = map.getSource('uw--contours').data.features;
  assert.ok(features.length > 0 && features.every(f => f.properties.ele % 25 === 0));
  let retries = 0;
  events.on('loading', () => retries++);
  map.emit('moveend');
  map.emit('moveend');
  assert.equal(retries, 0, 'GPS fixes on the same grid do not retry failed tiles immediately');
  const before = requests.length;
  const recovered = once(events, 'ready');
  overlay.setVisible(false);
  overlay.setVisible(true);
  await recovered;
  assert.equal(retries, 1, 'a deliberate toggle retries immediately');
  assert.deepEqual(requests.slice(before), [requests[1]], 'the retry reuses every successful tile');
  overlay.setVisible(false);
  assert.equal(line.layout.visibility, 'none');
  assert.equal(map.getLayer('uw--contour-labels').layout.visibility, 'none');
});
