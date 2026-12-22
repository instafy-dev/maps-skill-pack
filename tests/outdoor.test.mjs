// Real starter style and layer ordering, without a WebGL context or network requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Layers, RANK } from '../skills/interactive-map/starter/engine/layers.js';
import { loadOutdoor, outdoorStyle } from '../skills/interactive-map/starter/engine/outdoor.mjs';

function setup({ kind, basemap, custom = false, snapshot, create = outdoorStyle } = {}) {
  const style = JSON.parse(readFileSync(new URL('../skills/interactive-map/starter/style.json', import.meta.url)));
  if (custom) delete style.sources.openmaptiles;
  const map = {
    getStyle: () => style, getSource: id => style.sources[id],
    getLayer: id => style.layers.find(l => l.id === id),
    addSource(id, src) { assert.ok(!style.sources[id]); style.sources[id] = src; },
    addLayer(layer, before) {
      assert.ok(!this.getLayer(layer.id));
      style.layers.splice(before ? style.layers.findIndex(l => l.id === before) : style.layers.length, 0, layer);
    },
    setLayoutProperty(id, k, v) { (this.getLayer(id).layout ||= {})[k] = v; },
    setPaintProperty(id, k, v) { this.getLayer(id).paint[k] = v; },
    getTerrain() { return this.terrain; },
    setTerrain(t) { this.terrain = t; },
  };
  const ctx = { map, is3d: false, look: { state: { dark: 0 } }, config: { plan: { kind, days: [{}] }, basemap, outdoor: snapshot } };
  ctx.layers = new Layers(ctx);
  const outdoor = create(ctx);
  ctx.layers.addMapLayer({ id: 'uw-route' }, RANK.route);
  const tilt = on => { ctx.is3d = on; outdoor.syncTerrain(); };
  return { map, outdoor, tilt, layers: ctx.layers, ids: () => style.layers.map(l => l.id) };
}

test('only plans with a local snapshot load marked routes, and missing modules leave terrain usable', async t => {
  const plan = { days: [{}] }, outdoor = { data: 'data/outdoor.geojson', mode: 'cycling' };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => { requests.push(url); return { ok: false }; });
  assert.equal(await loadOutdoor({ plan }), null);
  assert.equal(await loadOutdoor({ outdoor }), null);
  assert.deepEqual(requests, []);
  const modules = await loadOutdoor({ plan, outdoor });
  assert.equal(typeof modules.outdoorNetwork, 'function');
  assert.equal(typeof modules.outdoorCards, 'function');
  assert.deepEqual(requests, ['data/outdoor.geojson']);
  const network = modules.outdoorNetwork({ config: { outdoor }, map: {} }, () => {}, modules.snapshot);
  network.apply(true);
  await network.loading;
  assert.equal(requests.length, 1, 'mount reuses the pending download');
  network.apply(false);
  network.apply(true);
  await network.loading;
  assert.equal(requests.length, 2, 'retry fetches a fresh copy');

  // Load the real control module without any of the route, card or contour files.
  const dir = mkdtempSync(join(tmpdir(), 'uw-outdoor-controls-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ['outdoor.mjs', 'util.js', 'look.js']) {
    copyFileSync(new URL('../skills/interactive-map/starter/engine/' + file, import.meta.url), join(dir, file));
  }
  const controls = await import(pathToFileURL(join(dir, 'outdoor.mjs')));
  const missing = await controls.loadOutdoor({ plan, outdoor });
  assert.equal(missing, null);
  const { map, outdoor: fallback } = setup({ snapshot: outdoor, create: ctx => controls.outdoorStyle(ctx, missing) });
  assert.equal(fallback.network, null);
  assert.ok(fallback.enabled && map.getLayer('uw--hillshade'));
});

test('switching Outdoor off during the contour import cancels the initial draw', async () => {
  const { map, outdoor } = setup();
  outdoor.toggle();
  outdoor.toggle();
  // Let both the import and its visibility callback settle.
  await import('../skills/interactive-map/starter/engine/contours.mjs');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(map.getSource('uw--contours'), undefined);
  outdoor.toggle();
  assert.equal(map.getLayer('uw--contours').layout.visibility, 'visible');
  outdoor.toggle();
  assert.equal(map.getLayer('uw--contours').layout.visibility, 'none');
});

test('ordinary trips load no terrain until Outdoor is chosen, and changing the style keeps the route on top', () => {
  const { map, outdoor, tilt, ids } = setup();
  tilt(true);
  assert.ok(outdoor.available && !outdoor.enabled);
  assert.equal(map.getSource('uw--dem'), undefined);
  assert.equal(map.getLayer('uw--paths'), undefined);
  outdoor.toggle();
  assert.ok(ids().indexOf('uw--hillshade') < ids().indexOf('water'));
  assert.ok(ids().indexOf('uw--paths') < ids().indexOf('uw-route'));
  assert.equal(map.getTerrain().source, 'uw--dem');
  outdoor.toggle();
  assert.equal(map.getTerrain(), null);
  for (const id of ['uw--hillshade', 'uw--paths', 'uw--peaks']) assert.equal(map.getLayer(id).layout.visibility, 'none');
  outdoor.toggle();
  assert.equal(map.getLayer('uw--peaks').layout.visibility, 'visible');
});

test('hike maps start with credited relief and mapped trails, keep explicit 3D terrain and adapt to the dark theme', () => {
  const { map, outdoor, tilt, layers } = setup({ kind: 'hikes', basemap: { terrain: true, exaggeration: 1.1 } });
  assert.equal(outdoor.enabled, true);
  assert.equal(map.getLayer('uw--hillshade').layout.visibility, 'visible');
  assert.match(map.getSource('uw--dem-hs').attribution, /Mapzen/);
  assert.equal(map.getSource('uw--dem-hs').tileSize, 512, 'flat shading follows the rounded map zoom');
  assert.equal(map.getSource('uw--dem').tileSize, 256, '3D keeps full resolution');
  assert.equal(map.getSource('uw--dem').maxzoom, 14);
  assert.equal(map.getLayer('uw--paths')['source-layer'], 'transportation');
  assert.equal(map.getLayer('uw--peaks')['source-layer'], 'mountain_peak');
  const day = map.getLayer('uw--paths').paint['line-color'];
  layers.applyTheme(1);
  assert.notEqual(map.getLayer('uw--paths').paint['line-color'], day);
  tilt(true);
  outdoor.toggle();
  assert.deepEqual(map.getTerrain(), { source: 'uw--dem', exaggeration: 1.1 });
  tilt(false);
  assert.equal(map.getLayer('uw--hillshade').layout.visibility, 'none');
});

test('other basemaps retain their configured relief without assuming an OpenMapTiles source', () => {
  const { map, outdoor } = setup({ custom: true, kind: 'hikes', basemap: { relief: true } });
  assert.equal(outdoor.available, false);
  assert.equal(map.getLayer('uw--paths'), undefined);
  assert.equal(map.getLayer('uw--hillshade').layout.visibility, 'visible');
});
