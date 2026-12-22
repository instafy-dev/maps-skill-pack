// Run with UW_PLAYWRIGHT=/path/to/playwright. All geography, terrain and clipboard data stay in this fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createStaticServer, launchChromium, listen, loadPlaywright } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

const pw = await loadPlaywright().catch(() => null);
const cli = path.resolve(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs');
const track = [[11, 47], [11.002, 47], [11.004, 47], [11.006, 47], [11.008, 47]];
const ridge = [11.004, 47.0015], overlap = [11.004, 47.00075], river = [11.004, 46.9985];

function buildSite(dir) {
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8',
      env: { ...process.env, UW_NO_CACHE: '1', UW_TURN_BUDGET: '0' } });
    assert.equal(result.status, 0, result.stderr + result.stdout);
  }
  const write = (file, data) => fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  run('new', 'trip', '--title', 'Explore trails', '--asked', '');
  write('path.geojson', { type: 'LineString', coordinates: track });
  write('guide.json', [{ title: 'Meadow walk', source: 'Trail club', source_url: 'https://club.example/meadow',
    start: 'Station', difficulty: 'easy', duration_min: 10, ascent_m: 0, track: 'path.geojson' }]);
  run('hikes', 'trip', '--file', 'guide.json');
  function trail(id, [lon, lat], tags) {
    return { type: 'relation', id, tags: { type: 'route', ...tags },
      members: [{ type: 'way', ref: 100 + id, geometry: [{ lon: lon - 0.003, lat }, { lon: lon + 0.003, lat }] }] };
  }
  write('trails.json', { elements: [
    trail(21, ridge, { route: 'hiking', network: 'iwn', ref: 'W3', name: 'Ridge trail', 'osmc:symbol': 'red:white:red_bar' }),
    trail(24, overlap, { route: 'hiking', network: 'lwn', ref: '17', name: 'Pine loop' }),
    trail(25, overlap, { route: 'hiking', network: 'iwn', ref: 'W5', name: 'Valley traverse' }),
    trail(23, track[2], { route: 'hiking', network: 'nwn', ref: 'W6', name: 'Shared path' }),
    trail(26, [11.0085, 47], { route: 'hiking', network: 'lwn', ref: '18', name: 'Forest path' }),
    trail(22, river, { route: 'bicycle', network: 'lcn', ref: 'C7', name: 'River ride' }),
  ] });
  run('outdoor', 'trip', '--file', 'trails.json');
}

// One metre of ascent per column in a synthetic 256px Terrarium PNG.
async function terrainTile(page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    for (let x = 0; x < 256; x++) {
      ctx.fillStyle = 'rgb(131,' + x + ',0)';
      ctx.fillRect(x, 0, 1, 256);
    }
    return canvas.toDataURL().split(',')[1];
  });
  return Buffer.from(base64, 'base64');
}

async function openOutdoor(t, device) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-outdoor-browser-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  buildSite(dir);
  const server = createStaticServer(path.join(dir, 'trip'));
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const ctx = await browser.newContext({ ...device, reducedMotion: 'reduce' });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const tile = await terrainTile(page);
  let terrain = true;
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/, r => {
    if (terrain && r.request().url().includes('/terrarium/'))
      return r.fulfill({ contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: tile });
    return r.abort();
  });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.copied = text; } },
  }));
  const button = name => page.getByRole('button', { name, exact: true });
  const ready = () => page.waitForFunction(() => window.__uwReady && uw.map.getLayer('uw--hiking') && !uw.map.isMoving(), null, { timeout: 45000 });
  await page.goto(`http://127.0.0.1:${port}/`);
  await ready();
  return { dir, port, page, errors, button, ready, disableTerrain: () => { terrain = false; } };
}

// Read a straight stretch of the fixture, including the red waymark on the ridge.
// Feature states alone cannot tell whether another stroke hides the selection.
async function trailPaint(page, point) {
  const { x, y } = await page.evaluate(async p => {
    // The card and global state update before MapLibre paints the new trail colours.
    // Wait for a complete frame, including any paint transitions, before sampling pixels.
    const map = uw.map;
    await new Promise(resolve => {
      map.once('idle', () => resolve());
      map.triggerRepaint();
    });
    return map.project(p);
  }, point);
  const clip = { x: Math.round(x) - 16, y: Math.round(y) - 8, width: 32, height: 16 };
  const png = await page.screenshot({ clip, scale: 'css' });
  return page.evaluate(async data => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const g = document.createElement('canvas').getContext('2d');
    g.drawImage(img, 0, 0);
    const sample = document.querySelector('.uw-trail-sample');
    const rgb = sample && getComputedStyle(sample).color.match(/\d+/g).map(Number);
    const bytes = g.getImageData(0, 0, img.width, img.height).data;
    let count = 0, chroma = 0, darkest = 255;
    for (let i = 0; i < bytes.length; i += 4) {
      const light = Math.max(bytes[i], bytes[i + 1], bytes[i + 2]);
      chroma = Math.max(chroma, light - Math.min(bytes[i], bytes[i + 1], bytes[i + 2]));
      darkest = Math.min(darkest, light);
      if (rgb?.every((v, j) => Math.abs(bytes[i + j] - v) < 40)) count++;
    }
    return { selectedWidth: count / img.width, chroma, darkest };
  }, png.toString('base64'));
}

test('desktop Outdoor previews one overlapping trail, opens it on click and keeps pan gestures', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 90000,
}, async t => {
  const { page, button, errors } = await openOutdoor(t, { viewport: { width: 1140, height: 850 } });
  const cursor = expected => page.waitForFunction(value => getComputedStyle(uw.map.getCanvas()).cursor === value,
    expected, { timeout: 5000 });
  async function hover(point, layer) {
    await page.waitForFunction(({ point, layer }) => {
      const m = uw.map, p = m.project(point);
      return !m.isMoving() && document.elementFromPoint(p.x, p.y) === m.getCanvas() &&
        (!layer || m.queryRenderedFeatures(p, { layers: [layer] }).length);
    }, { point, layer });
    const { x, y } = await page.evaluate(p => uw.map.project(p), point);
    await page.mouse.move(x, y);
    await cursor(layer ? 'pointer' : 'grab');
    return { x, y };
  }

  const highlighted = state => page.evaluate(state => {
    const m = uw.map, names = new Map(); // A section can span multiple rendered tiles.
    for (const f of m.queryRenderedFeatures({ layers: ['uw--hiking'] })) {
      if (m.getFeatureState({ source: f.source, id: f.id })[state]) names.set(f.id, f.properties.name);
    }
    return [...names.values()];
  }, state);
  const label = page.locator('.uw-trail-hover');
  await hover(river); // Cycling is hidden.
  assert.equal(await label.isVisible(), false);
  await hover(track[2], 'uw--hiking');
  await label.waitFor({ timeout: 5000 });
  assert.match(await label.innerText(), /Meadow walk\s*\+1/, 'the active route wins over a marked trail');
  assert.deepEqual(await highlighted('hovered'), []);
  assert.ok((await trailPaint(page, ridge)).chroma > 70, 'browsing shows the mapped red waymark');
  const trail = await hover(overlap, 'uw--hiking');
  assert.equal(await page.evaluate(p => uw.map.queryRenderedFeatures(p, { layers: ['uw--hiking-label'] }).length,
    [trail.x, trail.y]), 0, 'hit the shared line away from labels');
  await label.waitFor({ timeout: 5000 });
  assert.match(await label.innerText(), /17 · Pine loop\s*\+1/);
  assert.deepEqual(await highlighted('hovered'), ['Pine loop']);
  await page.mouse.click(trail.x, trail.y);
  const selected = page.getByRole('heading', { name: 'Pine loop' });
  await selected.waitFor();
  const focus = () => page.evaluate(() => uw.map.getGlobalState().outdoorTrail);
  assert.equal(await focus(), true, 'opening a trail softens the surrounding network');
  const muted = await trailPaint(page, ridge);
  assert.ok(muted.chroma < 30 && muted.darkest < 225, 'other trails stay visible in a muted neutral ' + JSON.stringify(muted));
  await hover(ridge, 'uw--hiking');
  assert.deepEqual(await highlighted('hovered'), ['Ridge trail']);
  const preview = await trailPaint(page, ridge);
  assert.ok(preview.chroma < 30 && preview.darkest < muted.darkest - 50, 'previews use a stronger neutral');
  await button('Valley traverse').hover();
  assert.deepEqual(await highlighted('hovered'), ['Valley traverse']);
  assert.deepEqual(await highlighted('picked'), ['Pine loop']);
  assert.ok(await selected.isVisible());
  assert.ok((await trailPaint(page, overlap)).selectedWidth >= 0.7, 'selection remains visible beside the preview');
  await button('Back to route').hover();
  await label.waitFor({ state: 'hidden' });
  assert.deepEqual(await highlighted('hovered'), []);
  assert.ok((await trailPaint(page, overlap)).selectedWidth >= 5, 'the selected stroke matches the card after moving away');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => uw.state.look === 'night');
  const night = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--uw-trail-selected-night').trim());
  assert.equal(await page.evaluate(() => uw.map.getPaintProperty('uw--hiking-selected', 'line-color')), night);
  assert.ok((await trailPaint(page, overlap)).selectedWidth >= 5, 'the selected stroke and card stay in sync at night');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => uw.state.look === 'day');
  await button('Back to route').click();
  assert.equal(await focus(), false);
  assert.deepEqual(await highlighted('picked'), []);
  assert.ok((await trailPaint(page, ridge)).chroma > 70, 'Back restores the mapped waymark');
  await button('Layers').click();
  await button('Cycling').click();
  await button('Hiking').click();
  await button('Close layers').click();
  await hover(ridge);
  const bike = await hover(river, 'uw--cycling');
  await page.mouse.down();
  await page.mouse.move(bike.x, bike.y - 60, { steps: 6 });
  await cursor('grabbing');
  assert.equal(await label.isVisible(), false);
  await page.waitForTimeout(250); // Release at rest so inertia doesn't carry the line past the mouse.
  await page.mouse.up();
  await cursor('pointer');
  await hover(overlap);
  assert.deepEqual(errors, []);
});

test('phone trail cards copy and save an idea across reload, preserving the planned route when networks change', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 120000,
}, async t => {
  const { dir, port, page, errors, button, ready, disableTerrain } = await openOutdoor(t, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  });
  const ideas = page.getByRole('heading', { name: 'Saved ideas' });
  const active = () => page.evaluate(() => {
    const id = uw.config.plan.days[uw.state.day].route;
    return { id, visible: uw.getLayer(id).visible, track: uw.getFeatures(id)[0].geometry.coordinates };
  });
  async function tapTrail(point, mode) {
    // Tap the rendered line in the uncovered map area, not the programmatic selection API.
    await page.waitForFunction(({ point, id }) => {
      const m = uw.map, p = m.project(point);
      return !m.isMoving() && p.y < document.querySelector('.uw-sheet').getBoundingClientRect().top &&
        m.queryRenderedFeatures(p, { layers: [id] }).length;
    }, { point, id: 'uw--' + mode });
    const { x, y } = await page.evaluate(p => uw.map.project(p), point);
    await page.touchscreen.tap(x, y);
  }

  const original = await active();
  assert.ok(original.visible);
  assert.deepEqual(original.track, track);
  await tapTrail(ridge, 'hiking');
  await page.getByRole('heading', { name: 'Ridge trail' }).waitFor();
  assert.equal(await page.locator('.uw-trail-hover').isVisible(), false, 'touch does not preview trails');
  assert.match(await page.locator('.uw-card-sub').innerText(), /W3.*International hiking trail/);
  const chart = page.getByRole('img', { name: /Elevation profile/ });
  await chart.waitFor();
  assert.ok(await chart.locator('svg polyline').isVisible());
  assert.equal(await chart.locator('svg polyline').evaluate(el => getComputedStyle(el).stroke),
    await page.locator('.uw-trail-sample').evaluate(el => getComputedStyle(el).color), 'the profile uses the trail colour');
  assert.equal(await page.getByRole('link', { name: /OpenStreetMap/ }).getAttribute('href'), 'https://www.openstreetmap.org/relation/21');
  await button('Copy for chat').tap();
  assert.equal(await page.evaluate(() => window.copied), 'Ridge trail (map · hiking r21 · section 1)');
  await button('Save to plan').tap();
  assert.equal(await button('Remove idea').getAttribute('aria-pressed'), 'true');
  await button('Back to route').tap();
  await ideas.waitFor();
  assert.deepEqual(await active(), original);
  await page.waitForFunction(() => !location.hash.includes('__outdoor'));

  await tapTrail(track[3], 'hiking');
  const others = button('2 other routes here');
  await others.waitFor({ timeout: 5000 });
  assert.equal(await others.getAttribute('aria-expanded'), 'false');
  assert.ok(await button('Shared path').isHidden());
  const actions = page.locator('.uw-cardpanel .uw-actions');
  assert.ok((await actions.boundingBox()).y < (await others.boundingBox()).y);
  await others.tap();
  assert.ok(await button('Forest path').isVisible());
  assert.ok(await button('Shared path').isVisible());
  await others.tap();
  await button('Back to route').tap();
  await tapTrail(track[2], 'hiking');
  await button('Shared path').tap({ timeout: 5000 });
  await page.getByRole('heading', { name: 'Shared path' }).waitFor();
  await page.waitForFunction(() => location.hash.includes('__outdoor:r23-'));
  assert.ok((await trailPaint(page, track[2])).selectedWidth >= 0.7, 'the trip line cannot hide the selected trail');
  await button('Back to route').tap();
  assert.ok(!new URL(page.url()).hash.includes('__outdoor'), 'back clears the card link before an immediate reload');
  assert.deepEqual(await active(), original);

  disableTerrain();
  await page.reload();
  await ready();
  await ideas.waitFor();
  await page.getByRole('button', { name: /Ridge trail/ }).tap();
  await page.getByText('Terrain profile unavailable').waitFor();
  assert.equal(await chart.count(), 0);
  await button('Remove idea').tap();
  await button('Back to route').tap();
  assert.equal(await ideas.count(), 0);
  assert.deepEqual(await active(), original);

  await button('Layers').tap();
  assert.equal(await button('Hiking').getAttribute('aria-pressed'), 'true');
  assert.equal(await button('Cycling').getAttribute('aria-pressed'), 'false');
  await button('Cycling').tap();
  await button('Hiking').tap();
  await button('Contours').tap();
  assert.deepEqual(await page.evaluate(() => ['hiking', 'cycling', 'contours'].map(k =>
    uw.map.getLayoutProperty('uw--' + k, 'visibility'))), ['none', 'visible', 'none']);
  await button('Close layers').tap();
  await tapTrail(river, 'cycling');
  await page.getByRole('heading', { name: 'River ride' }).waitFor();
  assert.match(await page.locator('.uw-card-sub').innerText(), /C7.*cycling route/);
  await button('Back to route').tap();
  assert.deepEqual(await active(), original);
  // A stale section link and a corrupt optional file must not block the rest of the trip.
  const snapshot = path.join(dir, 'trip/data/outdoor.geojson');
  const data = JSON.parse(fs.readFileSync(snapshot));
  delete data.uw.bbox;
  fs.writeFileSync(snapshot, JSON.stringify(data));
  await page.goto('http://127.0.0.1:' + port + '/?broken#s=__outdoor:r23-1-stale&d=1');
  await page.waitForFunction(() => window.__uwReady);
  await button('Layers').tap();
  await page.getByText(/Route data unavailable/).waitFor();
  assert.deepEqual(await active(), original);
  assert.deepEqual(errors, []);
});
