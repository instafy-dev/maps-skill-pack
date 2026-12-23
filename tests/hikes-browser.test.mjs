// Run with UW_PLAYWRIGHT=/path/to/playwright. All data and GPS fixes are synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createStaticServer, launchChromium, listen, loadPlaywright } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

const pw = await loadPlaywright().catch(() => null);
const cli = path.resolve(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs');

function makeHikes(dir) {
  function uw(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8',
      env: { ...process.env, UW_NO_CACHE: '1', UW_TURN_BUDGET: '0' } });
    assert.equal(result.status, 0, result.stderr + result.stdout);
  }
  uw('new', 'trails', '--asked', '', '--title', 'Two walks', '--center', '11,47', '--zoom', '14');
  const write = (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  write('meadow.geojson', { type: 'LineString', coordinates: [[11, 47.01], [11.001, 47.01], [11.002, 47.01]] });
  write('ridge.geojson', { type: 'LineString', coordinates: [[11, 47, 710], [11.001, 47, 740], [11.003, 47, 720]] });
  const guide = { source: 'Trail club', start: 'Gate', difficulty: 'easy', duration_min: 5, ascent_m: 0 };
  write('guides.json', [
    { ...guide, title: 'Meadow', track: 'meadow.geojson', source_url: 'https://club.example/meadow' },
    { ...guide, title: 'Ridge', track: 'ridge.geojson', source_url: 'https://club.example/ridge',
      duration_min: 10, ascent_m: 30, weather_url: 'https://club.example/weather', status_url: 'https://club.example/trails' },
  ]);
  uw('hikes', 'trails', '--file', 'guides.json');
}

test('phone hiking shortlist switches tracks, previews and follows the saved path without street rerouting', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 120000,
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-hikes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  makeHikes(dir);
  const server = createStaticServer(path.join(dir, 'trails'));
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const fix = (longitude, latitude) => ({ longitude, latitude, accuracy: 5 });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true,
    permissions: ['geolocation'], geolocation: fix(11, 47), reducedMotion: 'no-preference' });
  const errors = [], reroutes = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/, r => {
    if (r.request().url().includes('routing.openstreetmap.de')) reroutes.push(r.request().url());
    return r.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  const button = name => page.getByRole('button', { name, exact: true });
  // A follow-up removed what used to be the second hike. Discard its old pin and distant camera.
  await page.goto(`http://127.0.0.1:${port}/#s=trailheads:hike-3-start&d=2&card=0&@=9,42,13`);
  await page.waitForFunction(() => window.__uwReady === true, null, { timeout: 60000 });
  const choices = page.getByRole('toolbar', { name: 'Choose hike' }).getByRole('button');
  const profile = page.getByRole('img', { name: /Elevation profile/ });
  assert.equal(await choices.count(), 2);
  assert.equal(await page.evaluate(() => !!uw.map.getSource('uw--reroute')), false,
    'a recorded hiking track must not register the street router or its attribution');
  assert.equal(await page.evaluate(() => uw.state.day), 0);
  assert.ok(await page.evaluate(() => Math.abs(uw.map.getCenter().lat - 47.01) < 0.1));
  assert.equal(await profile.count(), 0, 'a path without elevations has no chart');
  await choices.first().press('ArrowRight');
  assert.equal(await choices.last().getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.evaluate(() => uw.config.plan.days.map(d => uw.getLayer(d.route).visible)), [false, true]);
  assert.match(await profile.getAttribute('aria-label'), /710 m.*740 m/);
  assert.ok(await profile.locator('svg polyline').isVisible());
  assert.equal(await page.getByRole('link', { name: /Trail club/ }).getAttribute('href'), 'https://club.example/ridge');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.uw-item-go').first().tap();
  const pin = await page.evaluate(() => ({
    y: uw.map.project([11, 47]).y, top: document.querySelector('.uw-sheet').getBoundingClientRect().top,
  }));
  assert.ok(pin.y > 10 && pin.y < pin.top - 20, 'the selected trailhead fits above the sheet even with reduced motion');
  assert.match(await page.getByRole('link', { name: /By transit/ }).getAttribute('href'), /travelmode=transit/);
  await button('Back to route').tap();
  await button('Layers').tap();
  const outdoor = page.getByRole('switch', { name: 'Outdoor' });
  const visible = () => page.evaluate(() => ['uw--paths', 'uw--peaks', 'uw--hillshade'].map(id =>
    !!uw.map.getLayer(id) && uw.map.getLayoutProperty(id, 'visibility') !== 'none'));
  assert.equal(await outdoor.getAttribute('aria-checked'), 'true');
  assert.deepEqual(await visible(), [true, true, true]);
  for (const enabled of [false, true]) {
    await outdoor.tap();
    assert.equal(await outdoor.getAttribute('aria-checked'), String(enabled));
    assert.deepEqual(await visible(), [enabled, enabled, enabled]);
  }
  const zoom = await page.evaluate(() => uw.map.getZoom());
  const view = page.getByRole('switch', { name: '3D view' });
  await view.tap();
  assert.equal(await page.evaluate(() => uw.map.getTerrain()?.source), 'uw--dem');
  await view.tap();
  assert.equal(await page.evaluate(() => uw.map.getTerrain()), null);
  assert.ok(await page.evaluate(z => Math.abs(uw.map.getZoom() - z) < 0.01, zoom), 'tilting back restores the overview');
  await button('Close layers').tap();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.uw-body').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await button('Preview hike').tap();
  await button('End preview').tap();
  assert.equal(await page.locator('.uw-me').count(), 0);
  await page.locator('.uw-body').evaluate(el => { el.scrollTop = 0; });
  const heading = page.locator('.uw-grab .uw-title');
  assert.equal(await heading.innerText(), 'Two walks');
  // Chromium timestamps the simulated fix when it is set. Browsing the
  // shortlist and preview can outlast the 30-second freshness window.
  await ctx.setGeolocation(fix(11, 47));
  await button('Follow me').tap();
  const cue = text => page.locator('.uw-gps-hint', { hasText: text }).waitFor({ timeout: 10000 });
  await cue('230 m left');
  assert.equal(await heading.innerText(), 'Ridge');
  await ctx.setGeolocation(fix(11.00075, 47));
  await cue('170 m left');
  await ctx.setGeolocation(fix(11.00075, 47.001));
  await cue('Off route');
  assert.equal(await heading.innerText(), 'Ridge');
  await ctx.setGeolocation(fix(11.002, 47));
  await cue('80 m left');
  await ctx.setGeolocation({ ...fix(11.003, 47), accuracy: 18 });
  await cue('<10 m left');
  await ctx.setGeolocation(fix(11.003, 47));
  await cue('End of track');
  assert.equal(await button('Reroute').count(), 0);
  assert.equal(await page.evaluate(() => location.hash.includes('@=')), false, 'no GPS camera in the shared URL');
  await button('Stop following').tap();
  assert.equal(await heading.innerText(), 'Two walks');
  assert.equal(await page.locator('.uw-me').count(), 0);
  assert.deepEqual(reroutes, []);
  assert.deepEqual(errors, []);

  // A stale link and a missing optional module must not strand the saved map.
  const blocked = [];
  await page.route(/\/engine\/(outdoor|hike-ui)\.mjs$/, route => {
    blocked.push(new URL(route.request().url()).pathname);
    return route.abort();
  });
  await page.goto(`http://127.0.0.1:${port}/?offline#s=__outdoor:removed&d=1`);
  await page.waitForFunction(() => window.__uwReady || document.querySelector('.uw-fatal'), null, { timeout: 30000 });
  assert.deepEqual(blocked.sort(), ['/engine/hike-ui.mjs', '/engine/outdoor.mjs']);
  assert.equal(await choices.count(), 2);
  await choices.first().press('ArrowRight');
  assert.equal(await page.evaluate(() => uw.state.day), 1);
  assert.equal(await button('Preview hike').count(), 1);
  assert.deepEqual(errors, []);
});
