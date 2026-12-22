import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createStaticServer, launchChromium, listen, loadPlaywright } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

const pw = await loadPlaywright().catch(() => null);
test('only the disposable thumbnail gets a route cover, including on first load with a day focus', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 90000,
}, async t => {
  const root = path.resolve(import.meta.dirname, '../skills/interactive-map/starter');
  const server = createStaticServer(root);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', colorScheme: 'dark' });
  const a = [11.38, 47.26], b = [11.382, 47.261], ref = id => ({ layer: 'stops', id });
  const data = features => ({ type: 'FeatureCollection', features });
  const stop = (id, coordinates, kind) => ({ type: 'Feature', properties: { id, name: id, kind }, geometry: { type: 'Point', coordinates } });
  const ride = { type: 'Feature', properties: { id: 'cycling', mode: 'bike', from: 'bridge', to: 'cafe', distance_km: 1.02, duration_min: 3 },
    geometry: { type: 'MultiLineString', coordinates: [[a, [11.381, 47.26]], [[11.381, 47.2603], b]] } };
  const cfg = { version: 2, theme: 'instafy', title: 'Coffee ride', view: { center: a, zoom: 15 },
    basemap: { style: 'style.json' }, attribution: ['© OpenStreetMap contributors'],
    layers: [{ id: 'stops', title: 'Stops', type: 'points', data: data([stop('bridge', a, 'bridge'), stop('cafe', b, 'cafe')]) },
      { id: 'ride', title: 'Ride', type: 'route', data: data([ride]), style: { color: 'route' } }],
    plan: { days: [{ title: 'Ride', route: 'ride', focus: ref('bridge'), items: [{ text: 'Coffee', ref: ref('cafe') }] }] } };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  await page.route('**/map.config.json', r => r.fulfill({ json: cfg }));
  await page.route('**/style.json', r => r.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background' }] } }));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const open = async () => {
    await page.goto('http://127.0.0.1:' + port);
    await page.waitForFunction(() => document.documentElement.dataset.instafyReady === 'true');
    assert.equal(await page.locator('.uw-cover').count(), 0);
    assert.ok(await page.locator('.uw-sheet').isVisible());
    await page.evaluate(() => { window.dispatchEvent(new Event('instafy:thumbnail')); });
  };
  await open();
  assert.equal(await page.locator('.uw-cover-badge').innerText(), '1.02 km · 3 min');
  assert.equal(await page.locator('.uw-cover > svg > path[stroke="currentColor"]').count(), 2, 'no invented connector');
  assert.equal(await page.locator('.uw-cover-pin svg').count(), 1, 'a café icon for the stop');
  assert.equal(await page.locator('.uw-cover.is-schematic').count(), 0, 'leave a working basemap visible');
  assert.equal((await page.locator('.uw-cover-credit').innerText()).match(/OpenStreetMap/g)?.length, 1);
  assert.ok(!(await page.locator('.uw-sheet').isVisible()));
  assert.ok(await page.locator('.maplibregl-canvas').isVisible());
  ride.properties.mode = 'run';
  ride.properties.pace_min_km = 5.5;
  delete ride.properties.duration_min;
  await open();
  assert.equal(await page.locator('.uw-cover-badge').innerText(), '1.02 km · 6 min');
  assert.ok(await page.locator('.uw-cover-badge svg path').evaluate(async el =>
    el.getAttribute('d') === (await import('/engine/place-icons.mjs')).placePath('run')));
  delete cfg.plan;
  cfg.layers = [];
  cfg.defaultActivity = 'ski';
  await open();
  assert.equal(await page.locator('.uw-cover-badge svg').count(), 1);
  assert.equal(await page.locator('.uw-cover > svg, .uw-cover-pin').count(), 0, 'a free-roaming activity has no route');
  const mirrored = await page.evaluate(async () => {
    const { drawCover } = await import('/engine/route-cover.mjs');
    const root = document.querySelector('.uw-root'), container = window.uw.map.getContainer();
    root.querySelector('.uw-cover').remove();
    drawCover({ root, activity: 'bike', stats: '1.02 km · 3 min',
      visits: [[540, 360], [545, 365], [120, 70]].map(coordinates => ({
        geometry: { type: 'Point', coordinates }, properties: { kind: 'cafe' },
      })),
      map: { getContainer: () => container, project: ([x, y]) => ({ x, y }) },
      geometry: { type: 'LineString', coordinates: [[120, 70], [1080, 730]] } });
    const badge = root.querySelector('.uw-cover-badge').getBoundingClientRect();
    return { left: badge.left, right: badge.right, top: badge.top };
  });
  assert.ok(mirrored.left > 160 && mirrored.right <= 1280 && mirrored.top < 80, 'the stats move away from the start');
  assert.equal(await page.locator('.uw-cover-visit svg').count(), 1, 'nearby stops share space and never cover the start');
  const offline = await page.evaluate(async () => {
    const { drawCover } = await import('/engine/route-cover.mjs');
    const root = document.querySelector('.uw-root'), container = window.uw.map.getContainer();
    const capture = name => {
      root.querySelector('.uw-cover').remove();
      drawCover({ root, activity: 'bike', stats: '1.02 km · 3 min', noStreets: true, stop: { name, kind: 'cafe' },
        map: { getContainer: () => container, project: ([x, y]) => ({ x, y }) },
        geometry: { type: 'LineString', coordinates: [[160, 670], [510, 480], [660, 350]] } });
      return root.querySelector('.uw-cover.is-schematic .uw-cover-label')?.textContent ?? null;
    };
    return [capture('Meet at the café'), capture('An unusually long place name '.repeat(5))];
  });
  assert.deepEqual(offline, ['Meet at the café', null], 'add a name only where it fits');
  assert.deepEqual(errors, []);
});
