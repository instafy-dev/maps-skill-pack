// One viewer opens before the pins exist, another after, with streets still loading. The first useful day must
// reach both viewers without a manual reload. Later saved edits use the ordinary Instafy bind command.
// Offline. Run: UW_PLAYWRIGHT=… node --test tests/first-plan-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { LISBON, bindCommand } from './fixtures.mjs';
import { loadPlaywright, launchChromium } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

const UW = path.join(import.meta.dirname, '..', 'skills', 'interactive-map', 'scripts', 'uw.mjs');
const pw = await loadPlaywright().catch(() => null);
const sights = [LISBON.places[0], LISBON.places[3]];
const point = (id, name, coordinates, extra) => ({ type: 'Feature', properties: { id, name, ...extra }, geometry: { type: 'Point', coordinates } });
const config = (dir) => path.join(dir, 'map.config.json');
const read = (dir) => JSON.parse(fs.readFileSync(config(dir), 'utf8'));
function addLayer(dir, cfg, id, type, features) {
  const data = `data/${id}.geojson`;
  fs.writeFileSync(path.join(dir, data), JSON.stringify({ type: 'FeatureCollection', features }));
  cfg.layers.push({ id, title: id, type, data });
}

function pinPlaces(dir) {
  const cfg = read(dir);
  addLayer(dir, cfg, 'stops', 'points', [point('lisbon', 'Lisbon', LISBON.centre, { kind: 'city', nights: 2 })]);
  addLayer(dir, cfg, 'sights', 'points', sights.map((s) => point(s.id, s.name, s.coord, { stop: 'lisbon', asked: true })));
  fs.writeFileSync(config(dir), JSON.stringify(cfg));
}

// The initial plan has two real pins, one on each day. The planner writes the draft before all research is done.
function firstPlan(dir, run) {
  const result = run(['plan', dir, '--stops', 'stops', '--ids', 'lisbon', '--nights', '2', '--start', '2027-04-24', '--sights', 'sights', '--json'], 2);
  assert.equal(JSON.parse(result).draft, true);
}

// A later save names the actual base and adds a walk west of the first frame. The old city pin still exists.
function addWalk(dir) {
  const cfg = read(dir);
  const { id, coord, name } = LISBON.base;
  const coordinates = [coord, LISBON.places[6].coord, sights[0].coord, coord];
  addLayer(dir, cfg, 'stays', 'points', [point(id, name, coord, { kind: 'hotel', stop: 'lisbon' })]);
  addLayer(dir, cfg, 'loop', 'route', [{ type: 'Feature', properties: { id: 'walk', mode: 'foot', from: id, to: id, via: [sights[0].id] },
    geometry: { type: 'LineString', coordinates } }]);
  delete cfg.plan.draft;
  cfg.plan.days[0].focus = { layer: 'stays', id };
  cfg.plan.days[0].route = 'loop';
  cfg.title = 'Lisbon with a walk';
  fs.writeFileSync(config(dir), JSON.stringify(cfg));
  return coordinates;
}

async function connected(url, count) {
  for (let i = 0; i < 100; i++) {
    if ((await (await fetch(url + '__uw/health')).json()).viewers === count) return;
    await wait(100);
  }
  assert.fail(`Expected ${count} viewers on ${url}`);
}

const camera = (page) => page.evaluate(() => [...uw.map.getCenter().toArray(), uw.map.getZoom()]);

test('open trip starters receive the first useful plan, then refit a new walk unless the viewer moved', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 180000,
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-first-plan-'));
  const site = path.join(dir, 'sites', 'trip');
  const env = { PATH: process.env.PATH, HOME: dir, UW_CACHE: path.join(dir, 'cache'), UW_TURN_BUDGET: '480' };
  const run = (args, code = 0) => {
    const r = spawnSync(process.execPath, [UW, ...args], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, code, r.stderr + r.stdout);
    return r.stdout;
  };
  let host, browser, releaseTiles;
  const held = new Promise((resolve) => { releaseTiles = resolve; });
  try {
    // A trip with a room already booked can list the requested sights without --expect.
    run(['new', 'sites/trip', '--title', 'Lisbon', '--center', LISBON.centre.join(','), '--zoom', '7',
      '--asked', sights.map((s) => s.name).join(',')]);
    run(['new', 'sites/other', '--title', 'Another trip', '--expect', 'Porto:3', '--asked', 'Ribeira']);
    host = spawn(process.execPath, [UW, 'host', 'sites', '--port', '0', '--no-warm', '--no-save', '--json'],
      { cwd: dir, env, stdio: ['ignore', 'pipe', 'inherit'] });
    const [line] = await once(createInterface({ input: host.stdout }), 'line', { signal: AbortSignal.timeout(15000) });
    const { port } = JSON.parse(line);
    const origin = `http://127.0.0.1:${port}/`, trip = origin + 'trip/', other = origin + 'other/';
    browser = await launchChromium(pw);
    const errors = [];
    const open = async (url, pinned = false) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 800 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await page.route(/^https?:\/\//, async (r) => {
        if (r.request().url().startsWith(origin)) return r.continue();
        if (pinned) await held;
        await r.abort().catch(() => {}); // a reload can cancel the old page's pending tiles
      });
      page.on('pageerror', (err) => errors.push(String(err)));
      await page.goto(url + '?instafy_host=studio');
      if (!pinned) await page.getByText('Requested places', { exact: true }).waitFor();
      return page;
    };
    const [untouched, unrelated] = await Promise.all([open(trip), open(other)]);
    assert.doesNotMatch(await untouched.locator('body').innerText(), /itinerary/i, 'requested names alone do not imply a trip');
    assert.match(await unrelated.locator('body').innerText(), /itinerary/i);
    const before = await camera(untouched);
    pinPlaces(site);
    const moved = await open(trip, true);
    await Promise.all([connected(trip, 2), connected(other, 1)]);
    assert.equal(await moved.evaluate(() => window.__uwReady), false, 'the pinned viewer subscribed before tiles loaded');

    // The automatic update can contain a valid plan even before the model has routed it.
    const staged = path.join(dir, 'staged');
    fs.cpSync(site, staged, { recursive: true, filter: (f) => !['.bind', '.uwcache'].includes(path.basename(f)) });
    firstPlan(staged, run);
    const planFile = read(staged);
    delete planFile.plan.draft;
    fs.writeFileSync(config(site), JSON.stringify(planFile));
    for (const page of [untouched, moved]) {
      await page.locator('.uw-item-t', { hasText: sights[0].name }).waitFor();
      await page.waitForFunction(() => window.uw?.state.day === 0 && !uw.map.isMoving());
      assert.equal(await page.getByRole('tab', { name: 'Plan' }).getAttribute('aria-selected'), 'true');
      assert.match(await page.locator('.uw-dayrow.is-open .uw-dayrow-c').innerText(), /Draft/, 'first view is provisional');
      assert.ok((await camera(page))[2] > before[2] + 2, 'the starter camera yielded to the first visits');
    }
    releaseTiles();
    await connected(trip, 2);
    const initial = await camera(untouched);
    await moved.getByRole('toolbar', { name: 'Choose day' }).getByRole('button').nth(1).click();
    await moved.locator('.uw-item-t', { hasText: sights[1].name }).waitFor();
    await moved.waitForFunction(() => !uw.map.isMoving());
    const dayTwo = await camera(moved);
    await moved.mouse.move(72, 140);
    await moved.mouse.down();
    await moved.mouse.move(160, 140, { steps: 10 });
    await moved.mouse.up();
    await moved.waitForFunction((lng) => !uw.map.isMoving() && Math.abs(uw.map.getCenter().lng - lng) > 0.0001, dayTwo[0]);
    const panned = await camera(moved);

    const walk = addWalk(site);
    const sent = await bindCommand(site, 'reload');
    assert.deepEqual([sent.status, sent.json?.viewers], [202, 2]);
    await Promise.all([untouched, moved].map((page) => page.waitForFunction(() =>
      document.title === 'Lisbon with a walk' && window.uw?.state.day != null && uw.view()?.tab === 'plan' && !uw.map.isMoving())));
    assert.doesNotMatch(await untouched.locator('.uw-dayrow.is-open .uw-dayrow-c').innerText(), /Draft/, 'saved plan is final');
    assert.equal(await untouched.evaluate(() => uw.state.day), 0);
    assert.deepEqual(await untouched.evaluate(() => uw.state.selected), { layer: 'stays', id: LISBON.base.id });
    assert.ok((await camera(untouched))[2] < initial[2] - 1, 'new route extends beyond the first view');
    assert.ok(await untouched.evaluate((coords) => {
      const top = document.querySelector('.uw-sheet').getBoundingClientRect().top;
      return coords.map((c) => uw.map.project(c)).every(({ x, y }) => x > 0 && x < innerWidth && y > 0 && y < top);
    }, walk), 'the new base and entire route sit above the sheet');
    assert.equal(await moved.evaluate(() => uw.state.day), 1);
    const after = await camera(moved);
    // Shared view hashes round to five decimal places and two for zoom.
    assert.ok(after.every((v, i) => Math.abs(v - panned[i]) < (i === 2 ? 0.01 : 0.00001)), JSON.stringify({ after, panned }));
    assert.equal(await unrelated.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'navigate');
    assert.deepEqual(errors, []);
  } finally {
    releaseTiles();
    await browser?.close();
    if (host && host.exitCode === null && host.signalCode === null) {
      const exited = once(host, 'exit');
      host.kill('SIGTERM');
      await exited;
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
