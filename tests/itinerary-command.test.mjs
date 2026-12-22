// The first plan in a single agent step. All location lookups use this local server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { NO_WIKIPEDIA } from './fixtures.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-itinerary-'));
const uw = path.join(import.meta.dirname, '..', 'skills', 'interactive-map', 'scripts', 'uw.mjs');
const names = ['Vienna', 'Karlsplatz', 'Naschmarkt', 'Secession', 'Stephansdom', 'Hofburg', 'Café Central', 'Museum of Edits'];
const seen = [];
const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://mock').searchParams.get('q')?.split(',')[0];
  const i = names.indexOf(name);
  if (name === 'Museum of Edits') {
    const file = path.join(tmp, 'race', 'map.config.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), title: 'Edited during lookup' }));
  }
  if (name) seen.push(name);
  const feature = { type: 'Feature', properties: { name, country: 'Austria', countrycode: 'AT',
    osm_type: 'N', osm_id: 100 + i, osm_key: i ? 'tourism' : 'place', osm_value: i ? 'attraction' : 'city' },
  geometry: { type: 'Point', coordinates: [16.37 + i * 0.003, 48.21] } };
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ type: 'FeatureCollection', features: i >= 0 ? [feature] : [], elements: [] }));
});
before(() => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)));
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
const run = (args, code = 0) => new Promise((resolve, reject) => {
  const url = 'http://127.0.0.1:' + server.address().port;
  const env = { ...process.env, ...NO_WIKIPEDIA, UW_CACHE: path.join(tmp, 'cache'), UW_PHOTON: url,
    UW_OVERPASS: url, INSTAFY_LOOKUP_STATE: path.join(tmp, 'health.json'), TMPDIR: tmp, UW_RETRY_PAUSE_MS: '0' };
  execFile(process.execPath, [uw, ...args, '--json'], { cwd: tmp, env }, (err, stdout, stderr) => {
    try {
      assert.equal(err?.code ?? 0, code, stderr + stdout.slice(0, 1300));
      resolve(JSON.parse(stdout));
    } catch (e) { reject(e); }
  });
});
const read = (dir, rel = 'map.config.json') => JSON.parse(fs.readFileSync(path.join(tmp, dir, rel), 'utf8'));
const fresh = (dir) => run(['new', dir, '--title', 'Vienna', '--center', '16.37,48.21', '--asked', 'Naschmarkt, Hofburg']);
const trip = (dir) => ['itinerary', dir, '--city', 'Vienna', '--country', 'AT', '--start', '2027-04-24'];
const first = ['--day', 'Saturday: Naschmarkt, Secession'];

test('a single invocation uses the real planner, keeps the base, requested visits and two day groups', async () => {
  await fresh('two');
  const result = await run([...trip('two'), '--base', 'Karlsplatz', '--stay-arranged', ...first, '--day', 'Sunday: Hofburg, Stephansdom']);
  assert.ok(result.ok && result.written);
  const cfg = read('two');
  const stop = read('two', 'data/stops.geojson').features[0].properties;
  assert.equal(stop.nights, 2);
  assert.equal(stop.stay_arranged, true);
  assert.deepEqual(cfg.plan.days.map((d) => d.focus), Array(2).fill({ layer: 'base', id: 'karlsplatz' }));
  const items = cfg.plan.days.map((d) => d.items.filter((it) => it.ref?.layer === 'sights'));
  assert.deepEqual(items.map((day) => day.map((it) => it.ref.id).sort()), [['naschmarkt', 'secession'], ['hofburg', 'stephansdom']]);
  assert.deepEqual(items.flat().filter((it) => it.asked).map((it) => it.ref.id), ['naschmarkt', 'hofburg']);
  assert.ok(items.flat().every((it) => it.check && !it.url));
  assert.deepEqual([...new Set(seen)], ['Vienna', 'Karlsplatz', 'Naschmarkt', 'Secession', 'Hofburg', 'Stephansdom']);
  const refused = await run([...trip('two'), ...first], 1);
  assert.match(refused.error, /empty site/);
  assert.deepEqual(read('two'), cfg);
});

test('one day has zero nights and a real unnamed-by-the-user café is not marked asked', async () => {
  await fresh('one');
  await run([...trip('one'), '--base', 'Karlsplatz', '--day', 'Ride: Naschmarkt, Café Central']);
  const cfg = read('one');
  assert.equal(read('one', 'data/stops.geojson').features[0].properties.nights, 0);
  assert.equal(cfg.plan.days.length, 1);
  assert.deepEqual(cfg.plan.days[0].focus, { layer: 'base', id: 'karlsplatz' });
  const coffee = cfg.plan.days[0].items.find((it) => it.ref?.id === 'cafe-central');
  assert.ok(coffee && !coffee.asked && coffee.check);
});

test('invalid input and unlisted data are refused before any lookup', async () => {
  await fresh('empty');
  const count = seen.length;
  const cfg = read('empty');
  for (const flags of [['--day', 'Oops'], ['--day', 'Oops: A, A'], [...first, '--start', '2027-02-29']]) {
    await run([...trip('empty'), ...flags], 2);
  }
  const orphan = path.join(tmp, 'empty/data/sights.geojson');
  fs.mkdirSync(path.dirname(orphan), { recursive: true });
  fs.writeFileSync(orphan, 'preserve');
  await run([...trip('empty'), ...first], 1);
  assert.equal(fs.readFileSync(orphan, 'utf8'), 'preserve');
  assert.equal(seen.length, count);
  assert.deepEqual(read('empty'), cfg);
});

test('a failed match is reported, never substituted, and a short day retains its draft', async () => {
  await fresh('partial');
  const result = await run([...trip('partial'), '--day', 'Ride: Naschmarkt, No Such Tower'], 2);
  assert.equal(result.ok, false);
  assert.equal(result.written, true);
  assert.deepEqual(result.missing.map((p) => p.name), ['No Such Tower']);
  const cfg = read('partial');
  assert.ok(cfg.plan.draft);
  assert.deepEqual(cfg.plan.days[0].items.map((item) => item.ref.id), ['naschmarkt']);
  assert.ok(cfg.missing.some((item) => item.name === 'No Such Tower'));
  assert.ok(fs.readdirSync(path.join(tmp, 'partial')).every((n) => !n.startsWith('.itinerary-')));
});

test('another edit during a lookup wins and no generated layers are published', async () => {
  await fresh('race');
  const result = await run([...trip('race'), '--day', 'Ride: Museum of Edits, Secession'], 1);
  assert.match(result.error, /changed during lookup/);
  assert.equal(read('race').title, 'Edited during lookup');
  assert.equal(read('race').plan, undefined);
  assert.ok(!fs.existsSync(path.join(tmp, 'race/data/sights.geojson')));
});

test('a symlink in place of data is refused before looking up the city', async () => {
  await fresh('linked');
  const file = path.join(tmp, 'linked/data');
  if (fs.existsSync(file)) fs.renameSync(file, file + '.old');
  fs.symlinkSync(tmp, file, 'dir');
  const count = seen.length;
  await run([...trip('linked'), ...first], 1);
  assert.equal(seen.length, count);
  assert.ok(!fs.existsSync(path.join(tmp, 'stops.geojson')));
});
