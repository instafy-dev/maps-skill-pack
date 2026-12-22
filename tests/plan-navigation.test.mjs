// Plan navigation and stop numbering in a short phone preview. Browser cases are offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { placeIcon, placePath } from '../skills/interactive-map/starter/engine/place-icons.mjs';
import { placeMedia } from '../skills/interactive-map/starter/engine/place-media.mjs';
import { dayStopNumbers } from '../skills/interactive-map/starter/engine/ui.js';
import { loadPlaywright, launchChromium, createStaticServer, listen } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

const focus = { layer: 'places', id: 'base' };
const market = { text: 'Market · first visit', ref: { layer: 'places', id: 'market' },
  source: 'City tourist office', url: 'https://city.example/market' };
const park = { text: 'Botanic garden', ref: { layer: 'places', id: 'park' } };
const pause = { text: 'Half an hour for coffee' };
const layers = [{ id: 'places', title: 'Places', type: 'points', data: 'data/places.geojson' },
  { id: 'loop', title: 'Short walk', type: 'route', data: 'data/loop.geojson', animate: true }];

test('pin numbers match visits, skipping the base, stays and pauses, and decline ambiguous or mixed itineraries', () => {
  const numbers = (...items) => [...dayStopNumbers({ focus, items }, layers)];
  assert.deepEqual(numbers({ ref: focus }, market, pause, { ref: { layer: 'stays', id: 'hotel' } }, park),
    [['places:market', 1], ['places:park', 2]]);
  assert.deepEqual(numbers(park, pause, market, park), []);
  assert.deepEqual(numbers(park, { ref: { layer: 'loop', id: 'walk' } }), []);
  assert.deepEqual(numbers(park, { ref: { layer: 'legs', id: 'train' } }), []);
});

function makeSite(dir, { compact = false } = {}) {
  fs.cpSync(path.join(import.meta.dirname, '..', 'skills', 'interactive-map', 'starter'), dir, { recursive: true });
  const file = path.join(dir, 'map.config.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const coords = [[16.37, 48.20], [16.36, 48.20], [16.36, 48.21]];
  const write = (layer, features) => fs.writeFileSync(path.join(dir, layer.data), JSON.stringify({ type: 'FeatureCollection', features }));
  write(layers[0], ['base', 'market', 'park'].map((id, i) => ({ type: 'Feature', properties: { id, name: id },
    geometry: { type: 'Point', coordinates: coords[i] } })));
  const walk = (layer, coordinates) => write(layer, [{ type: 'Feature',
    properties: { id: 'walk', mode: 'foot', distance_km: 1.83, duration_min: 24 }, geometry: { type: 'LineString', coordinates } }]);
  walk(layers[1], [...coords, coords[0]]);
  cfg.layers = [...layers];
  cfg.view = { center: coords[0], zoom: 13 };
  if (compact) {
    cfg.title = 'Vienna at an easy pace';
    cfg.subtitle = '24–25 April 2027 · On foot from Karlsplatz · Room already arranged';
    const back = { ...layers[1], id: 'return', data: 'data/return.geojson' };
    cfg.layers.push(back);
    // Day 2 passes north of both visits. Fitting only the pins would cut off the path.
    const [base, first, last] = coords;
    walk(back, [base, [16.365, 48.216], last, first, base]);
    cfg.plan = { days: [
      { title: 'Sat 24 Apr · Market', focus, route: 'loop', items: [market, park] },
      { title: 'Sun 25 Apr · Gardens', focus, route: 'return', items: [park, market] },
    ] };
  } else cfg.plan = { days: [
    { title: 'Sat 24 Apr · Market', focus, route: 'loop', items: [market, ...Array(6).fill(pause), park, ...Array(7).fill(pause)] },
    { title: 'Gardens', date: '2027-04-25', focus, items: [park, market] },
    ...Array.from({ length: 10 }, () => ({ title: 'Free day', items: [pause] })),
  ] };
  fs.writeFileSync(file, JSON.stringify(cfg));
}

const pw = await loadPlaywright().catch(() => null);
test('day controls stay in view over long plans, support keyboard and touch, and yield to place cards', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 120000,
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-plan-nav-'));
  const server = createStaticServer(dir);
  const browser = await launchChromium(pw);
  try {
    makeSite(dir);
    const port = await listen(server, 0, '127.0.0.1');
    const page = await browser.newPage({ viewport: { width: 390, height: 624 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
    const strip = page.getByRole('toolbar', { name: 'Choose day' });
    const day = (n) => strip.getByRole('button').nth(n - 1);
    const visible = (el) => el.evaluate((b) => {
      const r = b.getBoundingClientRect(), box = b.parentElement.getBoundingClientRect();
      return r.left >= box.left && r.right <= box.right && r.top >= 0 && r.bottom <= innerHeight;
    });
    assert.equal(await strip.getByRole('button').count(), 12);
    assert.match(await day(1).innerText(), /Sat 24 Apr/);
    assert.match(await day(2).innerText(), /Sun 25 Apr/);
    assert.ok(await visible(day(2)));
    assert.deepEqual(await page.locator('.uw-item-n').allTextContents(), ['1', '2']);
    assert.equal(await page.locator('.is-open .uw-dayrow-c').innerText(), '2 stops');
    const source = page.getByRole('link', { name: /City tourist office · city.example/ });
    assert.equal(await source.getAttribute('href'), market.url);
    for (const action of [day(2), page.locator('.uw-item-go').first(), source, page.getByRole('button', { name: 'Preview walk' })]) {
      const { width, height } = await action.boundingBox();
      assert.ok(width >= 44 && height >= 44, `touch target ${width} × ${height}`);
    }
    const panel = page.locator('.uw-body');
    assert.ok(await panel.evaluate((b) => { b.scrollTop = b.scrollHeight; return b.scrollTop > 0; }));
    assert.match(await page.locator('.uw-day-route').innerText(), /1.83 km · 24 min/);
    assert.ok(await visible(day(2)), 'day 2 stays visible at the end of day 1');
    const garden = page.locator('.uw-item-go').last();
    // Scroll only the plan. scrollIntoView can shift the outer chrome before the click.
    await garden.evaluate((b) => {
      const body = b.closest('.uw-body');
      body.scrollTop += b.getBoundingClientRect().top - body.getBoundingClientRect().top - 32;
    });
    const previous = await page.evaluate(() => [document.querySelector('.uw-body').scrollTop, uw.map.getZoom()]);
    assert.ok(previous[0] > 0);
    assert.deepEqual(await page.getByRole('tab').allTextContents(), ['Plan', 'Places']);
    const layers = page.getByRole('button', { name: 'Layers', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Layers', exact: true });
    assert.ok(await layers.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top < 40 && r.right > innerWidth - 40 && r.width >= 44 && r.height >= 44;
    }), 'Layers is a map control in the top right');
    await layers.click();
    assert.ok(await dialog.isVisible());
    assert.match(await page.evaluate(() => JSON.stringify(uw.map.getLayoutProperty('uw-places', 'icon-image'))), /uw:L:1:/);
    const route = dialog.getByRole('switch', { name: /Short walk/ });
    await route.click();
    assert.equal(await route.getAttribute('aria-checked'), 'false');
    assert.ok(await route.evaluate(el => el === document.activeElement));
    await route.press('Space');
    assert.equal(await route.getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Escape');
    assert.ok(await dialog.isHidden());
    assert.ok(await layers.evaluate(el => el === document.activeElement));
    assert.deepEqual(await page.evaluate(() => [document.querySelector('.uw-body').scrollTop, uw.map.getZoom()]), previous);
    await garden.click();
    await layers.tap();
    await page.keyboard.press('Escape');
    assert.ok(await page.getByRole('button', { name: 'Back to route' }).isVisible());
    await page.waitForFunction(() => !uw.map.isMoving());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !uw.map.isMoving());
    assert.deepEqual(await page.evaluate(() => [document.querySelector('.uw-body').scrollTop, uw.map.getZoom()]), previous);
    assert.ok(await garden.evaluate((b) => b === document.activeElement), 'keyboard focus returns to the stop');
    const back = page.getByRole('button', { name: 'Back to route' });
    await garden.click();
    assert.ok(await back.evaluate(b => {
      const r = b.getBoundingClientRect();
      return r.height >= 44 && r.width >= 44 && b.contains(document.elementFromPoint(r.right - 5, r.top + 10));
    }), 'the sheet handle does not intercept the back button');
    await back.tap();
    await page.waitForFunction(() => !uw.map.isMoving());
    assert.equal(await panel.evaluate(b => b.scrollTop), previous[0]);
    assert.ok(await garden.evaluate(b => b === document.activeElement));
    assert.equal(await day(1).getAttribute('aria-pressed'), 'true');
    await day(2).tap();
    assert.equal(await day(2).getAttribute('aria-pressed'), 'true');
    assert.equal(await panel.evaluate((b) => b.scrollTop), 0);
    assert.equal(await page.locator('.uw-item-t').first().innerText(), park.text);
    await day(2).press('End');
    assert.ok(await visible(day(12)));
    assert.equal(await page.locator(':focus').getAttribute('data-day'), '11');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await day(11).getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Home');
    assert.ok(await visible(day(1)));
    await page.keyboard.press('ArrowRight');
    await page.locator('.uw-item-go').first().tap();
    assert.ok(await page.locator('.uw-cardpanel').isVisible());
    assert.ok(await strip.isHidden());
    await page.getByRole('button', { name: 'Back to plan' }).press('Enter');
    assert.equal(await day(2).getAttribute('aria-pressed'), 'true');
    await page.getByRole('tab', { name: 'Places' }).click();
    const parkRow = page.locator('.uw-list [data-id="park"]');
    await parkRow.click();
    assert.ok(await back.isHidden());
    await layers.tap();
    const points = dialog.getByRole('switch', { name: /Places/ });
    await points.tap();
    await points.tap();
    await dialog.getByRole('button', { name: 'Close layers' }).tap();
    await page.getByRole('button', { name: 'Back to places' }).click();
    assert.ok(await parkRow.evaluate(el => el === document.activeElement));
    assert.equal(await page.getByRole('tab', { name: 'Places' }).getAttribute('aria-selected'), 'true');
    await page.evaluate(() => { uw.map.jumpTo({ zoom: 18 }); });
    await page.getByRole('tab', { name: 'Plan' }).tap();
    await page.waitForFunction(() => uw.map.getZoom() <= 16 && !uw.map.isMoving());
    assert.equal(await day(2).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a saved day is in the sheet before WebGL and becomes interactive once the map style arrives', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 90000,
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-plan-preview-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const server = createStaticServer(dir);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    window.graphicsStarts = [];
    HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
      if (type.startsWith('webgl')) window.graphicsStarts.push(document.querySelector('.uw-item-t')?.textContent);
      return getContext.call(this, type, ...rest);
    };
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  t.after(release);
  await page.route('**/style.json', async r => { await gate; await r.continue(); });
  const origin = 'http://127.0.0.1:' + port + '/';
  await page.goto(origin + '#d=2', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.graphicsStarts.length);
  assert.deepEqual(await page.evaluate(() => window.graphicsStarts), [park.text]);
  assert.equal(await page.evaluate(() => window.__uwReady), false);
  const preview = page.locator('.uw-plan-preview');
  assert.deepEqual(await preview.locator('.uw-item-n').allTextContents(), ['1', '2']);
  assert.equal(await preview.locator('a').getAttribute('href'), market.url);
  assert.equal(await preview.locator('button').count(), 0);
  release();
  await page.locator('.uw-item-go').first().waitFor();
  assert.equal(await preview.count(), 0);
  const files = await page.evaluate(() => performance.getEntriesByType('resource').map(e => new URL(e.name).pathname));
  assert.equal(files.filter(path => path === '/map.config.json').length, 1, 'reuse the preloaded configuration');
  for (const file of ['question.js', 'photos.js', 'pano.js', 'guidance.js', 'route-flow.mjs',
    'street-view.mjs', 'outdoor-network.mjs', 'outdoor-card.mjs', 'contours.mjs']) {
    assert.ok(!files.includes('/engine/' + file), 'plain trip should skip ' + file);
  }
  assert.deepEqual(await page.locator('.uw-item-go .uw-item-t').allTextContents(), [park.text, 'Market']);
  await page.locator('.uw-item-go').first().tap();
  await page.getByRole('button', { name: 'Back to route' }).tap();
  assert.deepEqual(errors, []);
});

test('the first walk and a switched day fit above the sheet in a compact phone preview', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 120000,
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-plan-small-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const server = createStaticServer(dir);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 402, height: 566 }, isMobile: true, hasTouch: true });
  // The home indicator takes another 34 px from the short embedded map.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.goto(`http://127.0.0.1:${port}/?instafy_host=studio`);
  await page.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  for (const index of [0, 1]) {
    if (index) {
      await page.setViewportSize({ width: 402, height: 550 });
      await page.getByRole('toolbar', { name: 'Choose day' }).getByRole('button').nth(index).tap();
    }
    await page.waitForFunction((i) => uw.state.day === i && !uw.map.isMoving(), index);
    const result = await page.evaluate(() => {
      const day = uw.config.plan.days[uw.state.day];
      const top = document.querySelector('.uw-sheet').getBoundingClientRect().top;
      const coords = uw.getFeatures(day.route)[0].geometry.coordinates;
      const pins = [day.focus, ...day.items.map((it) => it.ref)].map(({ layer, id }) =>
        uw.getFeatures(layer).find((f) => f.properties.id === id).geometry.coordinates);
      const points = [...pins, ...coords].map((p) => uw.map.project(p));
      const reset = document.querySelector('[data-id="uw-reset"]');
      const r = reset.getBoundingClientRect();
      return { top, points, reset: [r.width, r.height, r.bottom], hit: reset.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 3)) };
    });
    const details = `Day ${index + 1}: ${JSON.stringify(result)}`;
    assert.ok(result.points.every(({ x, y }) => x >= 14 && x <= 402 - 14 && y >= 14 && y <= result.top - 14), details);
    assert.deepEqual(await page.locator('.uw-item-n').allTextContents(), ['1', '2']);
    await page.waitForFunction(() => {
      const drawn = uw.map.queryRenderedFeatures({ layers: ['uw-places'] }).map((f) => f.properties.id);
      return ['base', 'market', 'park'].every((id) => drawn.includes(id));
    }, null, { timeout: 5000 });
    const [w, h, bottom] = result.reset;
    assert.ok(w >= 44 && h >= 44 && bottom <= result.top && result.hit, `Reset covered. ${details}`);
  }
});

test('trip cards fit directions, Street View and More on one phone row and keep configured links', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 90000,
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-trip-actions-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const file = path.join(dir, 'map.config.json'), cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  cfg.links = { lookaround: true };
  fs.writeFileSync(file, JSON.stringify(cfg));
  const places = path.join(dir, layers[0].data), data = JSON.parse(fs.readFileSync(places, 'utf8'));
  Object.assign(data.features[1].properties, { source_url: market.url, website: market.url });
  fs.writeFileSync(places, JSON.stringify(data));
  const server = createStaticServer(dir);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  const visit = async () => {
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => window.__uwReady === true);
    await page.locator('.uw-item-go').first().tap();
  };
  await visit();
  const card = page.locator('.uw-cardpanel');
  const more = card.getByRole('button', { name: 'More actions' });
  const votes = /\b(?:Pick|Picked|Nope)$/;
  assert.equal(await card.getByRole('button', { name: votes }).count(), 0);
  assert.deepEqual(await card.getByRole('link').allTextContents(), ['Walk there ↗', 'Street View ↗']);
  const boxes = await card.locator('.uw-actions > *').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
  assert.equal(boxes.length, 3);
  assert.ok(boxes.every(b => b.top === boxes[0].top && b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= 320));
  await more.click();
  const menu = page.getByRole('dialog', { name: /market/i });
  assert.equal(await menu.getByRole('link', { name: /Source/ }).getAttribute('href'), market.url);
  assert.equal(await menu.getByRole('link', { name: /Website/ }).count(), 0, 'no duplicate URL');
  for (const name of [/Google Maps/, /Look Around/]) {
    assert.equal(await menu.getByRole('link', { name }).getAttribute('target'), '_blank');
  }
  assert.equal(await menu.getByRole('button', { name: votes }).count(), 0);
  assert.ok(await menu.getByRole('button', { name: 'Share' }).isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await menu.isHidden());
  assert.ok(await more.evaluate(el => el === document.activeElement));
  await more.tap();
  await menu.getByRole('button', { name: 'Close' }).tap();
  await more.tap();
  await page.context().route(market.url, r => r.fulfill({ contentType: 'text/plain', body: 'Test source' }));
  const [source] = await Promise.all([
    page.waitForEvent('popup', { timeout: 5000 }),
    menu.getByRole('link', { name: /Source/ }).tap(),
  ]);
  assert.equal(source.url(), market.url);
  await source.close();
  assert.ok(await menu.isHidden());
  await page.getByRole('button', { name: 'Back to route' }).tap();
  assert.equal(await page.getByRole('tab', { name: 'Plan' }).getAttribute('aria-selected'), 'true');

  cfg.layers[0].links = ['apple'];
  fs.writeFileSync(file, JSON.stringify(cfg));
  await visit();
  assert.deepEqual(await card.locator('.uw-links a').allTextContents(), ['Apple Maps ↗']);
  assert.equal(await card.getByRole('link', { name: /Walk there|Street View|Google Maps/ }).count(), 0);
  assert.deepEqual(errors, []);
});

test('plain trips ignore saved votes without losing Share, while opted-in trips and comparisons can vote', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 90000,
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-trip-votes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const file = path.join(dir, 'map.config.json'), cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const server = createStaticServer(dir);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 720 } });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  const card = page.locator('.uw-cardpanel'), row = page.locator('.uw-list .uw-row[data-id="park"]');
  const pinVote = () => page.evaluate(() => uw.map.getFeatureState({ source: uw.map.getLayer('uw-places').source, id: 'park' }).vote);
  const visit = async extra => {
    fs.writeFileSync(file, JSON.stringify({ ...cfg, links: false, ...extra }));
    await page.goto(`http://127.0.0.1:${port}/?case=${Object.keys(extra)[0] || 'plain'}`);
    await page.waitForFunction(() => window.__uwReady === true);
    await page.evaluate(() => uw.select('places', 'park', { fly: false }));
    await card.waitFor();
  };

  await visit({ votes: {} });
  await card.getByRole('button', { name: /Nope$/ }).click();
  assert.equal(await pinVote(), 'down');
  assert.ok(await row.evaluate(el => el.classList.contains('is-dim')));
  assert.equal(await card.locator('.uw-chip-down').count(), 1);

  await visit({});
  assert.equal(await page.evaluate(title => JSON.parse(localStorage.getItem('uw-votes:/:' + title)).park, cfg.title), 'down');
  assert.ok(!await pinVote());
  assert.ok(!await row.evaluate(el => el.classList.contains('is-dim')));
  assert.equal(await row.locator('.uw-chip-down').count(), 0);
  assert.equal(await card.locator('.uw-chip-down').count(), 0);
  assert.equal(await card.getByRole('button', { name: /\b(?:Pick|Picked|Nope)$/ }).count(), 0);
  const share = page.getByRole('button', { name: 'Share', exact: true });
  if (!await share.isVisible()) await card.getByRole('button', { name: 'More actions' }).click();
  assert.ok(await share.isVisible());

  await visit({ compare: { layer: 'places', metrics: [] } });
  assert.equal(await card.getByRole('button', { name: /Nope$/ }).getAttribute('aria-pressed'), 'true');
  await card.getByRole('button', { name: /\bPick$/ }).click();
  assert.equal(await pinVote(), 'up');
  assert.equal(await card.locator('.uw-chip-up').count(), 1);

  // Enabling voting for stops must not replace the walking controls with votes.
  for (const version of [1, 2]) {
    await visit({ version, votes: {} });
    await page.evaluate(() => { uw.select('loop', 'walk', { fly: false }); });
    await card.getByRole('button', { name: 'Preview walk' }).waitFor();
    assert.ok(await card.getByRole('button', { name: 'Follow me' }).isVisible());
    assert.equal(await card.locator('.uw-card-sub').innerText(), 'Est. 1.83 km · 24 min');
    await card.getByRole('button', { name: 'More actions' }).click();
    assert.ok(await page.getByRole('button', { name: /Nope$/ }).isVisible());
    assert.equal(await page.getByRole('link', { name: /Open in Maps/ }).count(), 0);
  }
});

test('the gallery recipe updates a single planned stop without changing the route, source or other stops', t => {
  const skill = path.join(import.meta.dirname, '..', 'skills', 'interactive-map');
  const docs = fs.readFileSync(path.join(skill, 'reference', 'config.md'), 'utf8');
  const example = /uw set <site> <layer>:<id> --props-file - <<'JSON'\n([\s\S]*?)\nJSON/.exec(docs);
  assert.ok(example, 'the playbook includes a copyable, quoted JSON example');
  const input = example[1];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-stop-photos-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const read = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const places = read(layers[0].data), route = read(layers[1].data), plan = read('map.config.json').plan;
  const props = places.features[1].properties;
  Object.assign(props, { source_url: market.url, source: market.source });
  fs.writeFileSync(path.join(dir, layers[0].data), JSON.stringify(places));
  const result = spawnSync(process.execPath, [path.join(skill, 'scripts', 'uw.mjs'), 'set', dir, 'places:market', '--props-file', '-'],
    { input, encoding: 'utf8', env: { ...process.env, UW_CACHE: path.join(dir, '.uwcache') } });
  assert.equal(result.status, 0, result.stderr);
  const updated = read(layers[0].data);
  const { photos, reviews, galleryUrl } = placeMedia(updated.features[1].properties);
  assert.equal(galleryUrl, 'https://example.org/market/photos');
  assert.equal(photos.length, 1);
  assert.equal(reviews.source, 'City Guide');
  Object.assign(props, JSON.parse(input));
  assert.deepEqual(updated.features, places.features);
  assert.deepEqual(read(layers[1].data), route);
  assert.deepEqual(read('map.config.json').plan, plan);
});

test('place media keeps credited images and explicit review destinations', () => {
  const shot = { url: 'assets/plaza/night.webp', alt: 'Town hall', credit: 'Eve', page: 'https://city.example/photos' };
  const wiki = { image: 'https://photos.example/hall.jpg', image_credit: shot.credit, image_page: shot.page, name: shot.alt };
  assert.deepEqual(placeMedia(wiki).photos, [{ ...shot, url: wiki.image }]);
  assert.deepEqual(placeMedia({ gallery: [shot, shot, null, { ...shot, url: 'data/../hidden.jpg' },
    { ...shot, url: 'https://person@photos.example/door.jpg' }] }).photos, [shot]);
  for (const field of ['alt', 'url', 'credit', 'page']) assert.deepEqual(placeMedia({ gallery: [{ ...shot, [field]: '' }] }).photos, []);
  assert.equal(placeMedia({ reviews_url: 'javascript:void(0)', reviews_source: 'Market' }).reviews, null);
  assert.equal(placeMedia({ reviews_url: 'https://city.example/' }).reviews, null);
  const gallery_url = 'https://city.example/town-hall#photos';
  assert.equal(placeMedia({ gallery_url }).galleryUrl, gallery_url);
  for (const url of ['http://venue.example/photos', 'https://person@venue.example/photos', 'javascript:void(0)', '#photos', null])
    assert.equal(placeMedia({ gallery_url: url }).galleryUrl, null);
});

test('uw validate checks optional venue gallery links even when embedded photos are absent', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-venue-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const places = path.join(dir, layers[0].data), data = JSON.parse(fs.readFileSync(places, 'utf8'));
  const check = url => {
    data.features[1].properties.gallery_url = url;
    fs.writeFileSync(places, JSON.stringify(data));
    return spawnSync(process.execPath, [path.join(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs'), 'validate', dir, '--json'],
      { encoding: 'utf8', env: { ...process.env, UW_CACHE: path.join(dir, '.uwcache') } });
  };
  const good = check('https://venue.example/photos');
  assert.equal(good.status, 0, good.stdout + good.stderr);
  const bad = check('http://venue.example/photos');
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /properties\.gallery_url/);
});

test('a stop gallery loads on selection, skips broken photos and returns through the place to the route', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 90000,
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-gallery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const places = path.join(dir, layers[0].data), data = JSON.parse(fs.readFileSync(places, 'utf8'));
  const photo = alt => ({ alt, url: `https://photos.example/${alt}.jpg`, page: `https://photos.example/${alt}`, credit: `${alt} photographer · CC BY 4.0` });
  const first = photo('Market'), last = photo('Stall'), broken = photo('Broken');
  const reviews = 'https://reviews.example/market';
  const gallery_url = 'https://venue.example/market#photos';
  data.features[0].properties.gallery_url = gallery_url;
  Object.assign(data.features[2].properties, {
    gallery: [broken], gallery_url, reviews_url: reviews, reviews_source: 'Local Eats',
  });
  // A bridge is on the day's route but was left out of the numbered itinerary.
  data.features.push({ type: 'Feature', properties: { id: 'bridge', name: 'Bridge', gallery: [first] },
    geometry: { type: 'Point', coordinates: [16.365, 48.20] } });
  Object.assign(data.features[1].properties, {
    gallery: [first, broken, { ...photo('Invalid'), url: 'javascript:void(0)' }, last],
    gallery_url, reviews_url: reviews, reviews_source: 'Local Eats',
  });
  fs.writeFileSync(places, JSON.stringify(data));
  const server = createStaticServer(dir);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  const requests = [], venueRequests = [];
  page.on('request', r => { if (r.url().startsWith('https://venue.example/')) venueRequests.push(r.url()); });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  await page.route('https://photos.example/**', r => {
    const url = r.request().url();
    requests.push([url, r.request().headers().referer]);
    return url === broken.url ? r.abort() : r.fulfill({ contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="green"/></svg>' });
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.__uwReady === true);
  assert.deepEqual(requests, []);
  await page.locator('.uw-item-go').first().tap();
  const gallery = page.locator('.uw-gallery'), thumbs = gallery.locator('.uw-gallery-track .uw-gallery-open');
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('.uw-gallery-open img')];
    return imgs.length === 2 && imgs.every(img => img.naturalWidth);
  });
  const [a, b] = await thumbs.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
  assert.ok(a.top === b.top && a.right <= b.left, 'photos sit side by side');
  assert.deepEqual(await gallery.locator('a').evaluateAll(as => as.map(a => a.href)), [first.page, last.page]);
  const venue = page.getByRole('link', { name: /Venue photos/ });
  assert.equal(await venue.count(), 0, 'a working thumbnail keeps the venue link hidden');
  const review = page.locator('.uw-reviews');
  assert.equal(await review.getAttribute('href'), reviews);
  assert.equal(await review.getAttribute('target'), '_blank');
  assert.match(await review.innerText(), /Local Eats/);

  const view = page.locator('dialog.uw-gallery-view');
  const expectPhoto = async (position, image) => {
    await view.getByText(`${position} / 2`, { exact: true }).waitFor();
    assert.equal(await view.locator("[aria-hidden='false'] img").getAttribute('src'), image.url);
    assert.equal(await view.getByRole('link', { name: image.credit }).getAttribute('href'), image.page);
  };
  await thumbs.first().tap();
  await expectPhoto(1, first);
  await view.getByRole('button', { name: 'Next photo' }).tap();
  await expectPhoto(2, last);
  await view.getByRole('button', { name: 'Previous photo' }).tap();
  await expectPhoto(1, first);
  await page.keyboard.press('ArrowRight');
  await expectPhoto(2, last);
  await page.keyboard.press('ArrowLeft');
  await expectPhoto(1, first);
  await page.keyboard.press('Escape');
  assert.ok(await view.isHidden());
  await thumbs.last().tap();
  await expectPhoto(2, last);
  await view.getByRole('button', { name: 'Back to place' }).tap();
  await thumbs.first().tap();
  assert.ok(await page.evaluate(() => uw.navigate('back')));
  assert.ok(await view.isHidden() && await gallery.isVisible());
  assert.ok(requests.some(([url]) => url === broken.url) && requests.every(([, ref]) => !ref));
  const back = page.getByRole('button', { name: 'Back to route' });
  await back.tap();
  // Every image fails at the second stop. Both links must fit and keep separate targets.
  await page.locator('.uw-item-go').last().tap();
  await venue.waitFor();
  assert.equal(await venue.getAttribute('href'), gallery_url);
  assert.equal(await venue.getAttribute('target'), '_blank');
  assert.match(await venue.getAttribute('rel'), /noreferrer/);
  assert.equal(await gallery.count(), 0);
  assert.equal(await page.locator('.uw-gallery-credit').count(), 0);
  assert.equal(await review.getAttribute('href'), reviews);
  const [v, r] = await page.locator('.uw-gallery-meta a').evaluateAll(as => as.map(a => a.getBoundingClientRect().toJSON()));
  assert.ok(v.height >= 44 && r.height >= 44 && v.right <= r.left && r.right <= 320);
  await back.tap();
  // A verified venue link also works on its own, without a gallery or reviews.
  await page.evaluate(() => { location.hash = 'd=1&s=places:base'; });
  await venue.waitFor();
  assert.equal(await review.count(), 0);
  assert.equal(await gallery.count(), 0);
  assert.deepEqual(venueRequests, []);
  await back.tap();
  await page.evaluate(() => { location.hash = 'd=1&s=places:bridge'; });
  await page.getByRole('button', { name: 'Open photo · Market' }).tap();
  await view.getByRole('button', { name: 'Back to place' }).tap();
  const go = page.getByRole('link', { name: /Walk there/ });
  assert.equal(new URL(await go.getAttribute('href')).searchParams.get('travelmode'), 'walking');
  await back.tap();
  assert.equal(await page.locator('.uw-item-go').count(), 2);
  await page.getByRole('tab', { name: 'Places' }).tap();
  await page.locator('.uw-list [data-id="bridge"]').tap();
  assert.ok(await page.getByRole('link', { name: /By transit/ }).isVisible());
  await page.getByRole('button', { name: 'Back to places' }).tap();
  await page.getByRole('tab', { name: 'Plan' }).tap();
  assert.equal(await page.getByRole('tab', { name: 'Plan' }).getAttribute('aria-selected'), 'true');
});

test('place icons use known outlines and respect layer, theme and custom marker choices', () => {
  const cafe = { kind: 'cafe', emoji: '☕️' };
  const river = { kind: 'primary', emoji: '📍', place_icon: 'bridge' };
  assert.equal(placeIcon('instafy', cafe), 'coffee');
  assert.equal(placeIcon('instafy', { kind: 'station' }), 'train');
  assert.equal(placeIcon('instafy', { kind: 'bridge', emoji: '📍' }), 'bridge');
  assert.equal(placeIcon('instafy', river), 'bridge');
  assert.equal(placeIcon('instafy', { ...river, place_icon: 'constructor' }), 'pin');
  assert.equal(placePath('__proto__'), null);
  assert.equal(placePath('<path/>'), null);
  assert.equal(placeIcon('instafy', river, '☕'), null);
  assert.equal(placeIcon('neutral', cafe), null);
  assert.equal(placeIcon('instafy', { ...cafe, emoji: '🫖' }), null);
  assert.equal(placeIcon('instafy', { emoji: '1️⃣' }), null);
  assert.equal(placeIcon('instafy', {}), null);
  for (const emoji of ['🚶', '🚲', '🚆', '🚗']) assert.ok(placePath(placeIcon('instafy', { emoji })));
});

test('a generated café uses a vector pin, card and Places badge while Plan keeps visit numbers', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 90000,
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-place-icons-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  makeSite(dir, { compact: true });
  const config = path.join(dir, 'map.config.json'), cfg = JSON.parse(fs.readFileSync(config, 'utf8'));
  cfg.notes = [{ at: [16.35974, 48.19986], text: 'Walk your bike' }];
  fs.writeFileSync(config, JSON.stringify(cfg));
  const places = path.join(dir, layers[0].data), data = JSON.parse(fs.readFileSync(places, 'utf8'));
  Object.assign(data.features[1].properties, { name: 'Market Café', kind: 'cafe', emoji: '☕' });
  fs.writeFileSync(places, JSON.stringify(data));
  const server = createStaticServer(dir);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.__uwReady === true);

  const pinLayout = () => page.evaluate(() => uw.map.getLayoutProperty('uw-places', 'icon-image'));
  const checkPlan = async () => {
    assert.deepEqual(await page.locator('.uw-item-n').allTextContents(), ['1', '2']);
    const layout = await pinLayout();
    assert.match(layout[layout.indexOf('market') + 1], /^uw:L:1:/);
  };
  await checkPlan();
  await page.locator('.uw-item-go').first().tap();
  const card = page.locator('.uw-cardpanel');
  assert.ok(await card.locator('.uw-place-icon svg').isVisible());
  assert.doesNotMatch(await card.innerText(), /☕/);
  await page.waitForFunction(() => !uw.map.isMoving());
  const note = page.getByRole('button', { name: 'Walk your bike' });
  await note.waitFor({ state: 'visible' });
  const point = await page.evaluate(() => uw.map.project([16.36, 48.20]));
  const box = await note.boundingBox();
  assert.ok(box.y > point.y + 46 || box.y + box.height < point.y + 24 ||
    box.x > point.x + 54 || box.x + box.width < point.x - 54, 'the note leaves room for the name');
  // Move the marker beside each edge. Only the name should shift inward.
  for (const x of [24, 366, 195]) {
    await page.evaluate(x => { uw.map.panBy([uw.map.project([16.36, 48.20]).x - x, 0], { duration: 0 }); }, x);
    await page.waitForFunction(x => {
      const dx = uw.map.getPaintProperty('uw--sel-icon', 'text-translate')?.[0] || 0;
      return x === 195 ? dx === 0 : x < 195 ? dx > 20 : dx < -20;
    }, x, { timeout: 4000 });
  }
  await page.getByRole('button', { name: 'Back to route' }).tap();
  await page.getByRole('tab', { name: 'Places' }).tap();
  const row = page.locator('.uw-row[data-id="market"]');
  assert.ok(await row.locator('.uw-place-icon svg').isVisible());
  assert.doesNotMatch(await row.innerText(), /☕/);
  assert.deepEqual(await pinLayout(), ['get', '_icon']);
  const pin = await page.evaluate(async () => {
    const { handleMissing } = await import('/engine/layers.js');
    const { _icon: key, _placeIcon: icon } = uw.getFeatures('places').find(f => f.properties.id === 'market').properties;
    // A style change drops the sprite. Recreate it from just its key.
    let restored;
    handleMissing({ hasImage: () => false, addImage(id, image) { if (image.data.some(Boolean)) restored = id; } }, key);
    return { key, icon, registered: uw.map.hasImage(key), restored };
  });
  assert.equal(pin.icon, 'coffee');
  assert.match(pin.key, /^uw:place:coffee:/);
  assert.ok(pin.registered);
  assert.equal(pin.restored, pin.key);
  await page.getByRole('tab', { name: 'Plan' }).tap();
  await checkPlan();
  assert.deepEqual(errors, []);
});
