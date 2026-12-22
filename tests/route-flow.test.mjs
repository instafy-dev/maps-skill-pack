import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createStaticServer, launchChromium, listen, loadPlaywright } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

const pw = await loadPlaywright().catch(() => null);

test('the navigation ribbon clears visible stop numbers at the rendered size after a tilted camera jump', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 60000,
}, async t => {
  const root = path.resolve(import.meta.dirname, '../skills/interactive-map/starter');
  const server = createStaticServer(root);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const center = [11, 47], ref = { layer: 'sights', id: 'bridge' };
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'map.config.json'), 'utf8'));
  cfg.view = { center, zoom: 16 };
  cfg.layers = [{ id: 'sights', type: 'points', data: 'data/sights.geojson', title: 'Places' },
    { id: 'loop', type: 'route', data: 'data/loop.geojson', title: 'Ride' }];
  cfg.plan = { days: [{ title: 'Ride', route: 'loop', items: [{ ref, text: 'Bridge' }] }] };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  await page.route('**/map.config.json', r => r.fulfill({ json: cfg }));
  const feature = (id, properties, geometry) => page.route('**/data/' + id + '.geojson', r => r.fulfill({
    json: { type: 'FeatureCollection', features: [{ type: 'Feature', properties, geometry }] },
  }));
  await feature('sights', { id: ref.id, name: 'Bridge' }, { type: 'Point', coordinates: center });
  await feature('loop', { id: 'ride', mode: 'bike' }, { type: 'LineString', coordinates: [[10.998, 47], center, [11.002, 47]] });
  await page.goto('http://127.0.0.1:' + port);
  await page.waitForFunction(() => window.__uwReady && !uw.map.isMoving());

  const samples = await page.evaluate(async ({ center, ref }) => {
    const { routeFlow } = await import('/engine/route-flow.mjs');
    const map = uw.map;
    const flow = routeFlow(map, 'loop', 'ride', '#6125ff', () => false, [null, { point: center, item: ref }]);
    async function sample() {
      const { x, y } = map.project(center);
      const points = [-90, 90].map(dx => map.unproject([x + dx, y]).toArray());
      flow.show({ points }, false);
      await new Promise(resolve => map.once('idle', () => resolve()));
      const ctx = document.querySelector('.uw-route-flow').getContext('2d');
      return [-90, 0, 12, 17, 25].map(dx => ctx.getImageData(Math.round((x + dx) * 2), Math.round(y * 2), 1, 1).data[3]);
    }
    map.jumpTo({ center, zoom: 16.5, pitch: 49 });
    const large = await sample();
    map.jumpTo({ zoom: 13 });
    const small = await sample();
    map.setLayoutProperty('uw-sights', 'visibility', 'none');
    const hidden = await sample();
    map.setLayoutProperty('uw-sights', 'visibility', 'visible');
    map.setLayoutProperty('uw-sights', 'icon-image', ['get', '_icon']);
    const ordinary = await sample();
    flow.stop();
    return { large, small, hidden, ordinary, removed: !document.querySelector('.uw-route-flow') };
  }, { center, ref });
  assert.deepEqual(samples.large, [255, 0, 0, 0, 255]);
  assert.deepEqual(samples.small, [255, 0, 0, 255, 255]);
  assert.deepEqual(samples.hidden, [255, 255, 255, 255, 255]);
  assert.deepEqual(samples.ordinary, samples.hidden);
  assert.ok(samples.removed);
});
