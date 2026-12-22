// Exercise the actual CLI with a local OSRM stand-in. The server sees the exact pins and
// can edit the site before replying, so the concurrency checks need no timers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { LISBON } from './fixtures.mjs';

const UW = path.join(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs');
const [castle, cathedral, terrace] = LISBON.places;
const base = LISBON.base;
// Synthetic alternatives in the fixture city. No café lookup is needed to change which pin is used.
const cafe = { id: 'coffee', name: 'Example café', coord: LISBON.centre };
const roaster = { id: 'roaster', name: 'Example roaster', coord: [LISBON.centre[0] + 0.001, LISBON.centre[1]] };
const ref = (p) => ({ layer: 'pins', id: p.id });
const via = (...places) => places.flatMap((p) => ['--via', 'pins:' + p.id]);
const initial = ['--mode', 'bike', '--layer', 'ride', '--from', 'pins:' + base.id, ...via(castle, cathedral)];
const read = (file) => fs.readFileSync(file, 'utf8');
const save = (file, obj) => fs.writeFileSync(file, JSON.stringify(obj));

async function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-route-day-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const requests = [], edit = {};
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    const coordinates = req.url.split('?')[0].split('/').pop().split(';').map((p) => p.split(',').map(Number));
    const result = { code: 'Ok', routes: [{ distance: 6200, duration: 1200, geometry: { type: 'LineString', coordinates } }] };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(edit.reply?.(result) ?? result));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const env = { PATH: process.env.PATH, HOME: tmp, UW_NO_CACHE: '1', UW_OSRM: 'http://127.0.0.1:' + server.address().port };
  const run = async (command, ...args) => {
    const { stdout } = await promisify(execFile)(process.execPath, [UW, command, 'trip', ...args, '--json'], { cwd: tmp, env });
    return JSON.parse(stdout);
  };
  await run('new', '--asked', '', '--title', 'Lisbon by bicycle', '--center', LISBON.centre.join(','), '--zoom', '13');
  const cfg = path.join(tmp, 'trip/map.config.json');
  const data = (layer) => path.join(tmp, 'trip/data', layer + '.geojson');
  const plan = JSON.parse(read(cfg));
  plan.layers.push({ id: 'pins', type: 'points', data: 'data/pins.geojson', title: 'Places' });
  save(cfg, plan);
  save(data('pins'), { type: 'FeatureCollection', features: [base, castle, cathedral, terrace, cafe, roaster].map((p) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: p.coord },
    properties: { id: p.id, name: p.name, ...(p === castle ? { asked: true, source: 'Castle', source_url: 'https://castle.example/' } : {}) },
  })) });
  const route = (...args) => run('route', '--day', '1', ...args);
  return { run, route, cfg, data, requests, edit };
}

test('a routed day preserves compact turn vertices, including with deliberate simplification', async t => {
  const { route, data, requests, edit } = await setup(t);
  const line = [base.coord, terrace.coord, castle.coord, cathedral.coord, base.coord];
  edit.reply = result => {
    const r = result.routes[0];
    r.geometry.coordinates = line;
    r.legs = [{ steps: [
      { maneuver: { type: 'depart', location: line[0] } },
      { maneuver: { type: 'turn', modifier: 'right', location: line[2] }, name: 'Castle lane', intersections: [{}] },
      { maneuver: { type: 'turn', modifier: 'left', location: line[3] }, name: 'Cathedral square' },
      { maneuver: { type: 'arrive', location: line[4] } },
    ] }];
    return result;
  };
  await route(...initial);
  const saved = () => JSON.parse(read(data('ride'))).features[0];
  const ride = saved();
  assert.deepEqual(ride.geometry.coordinates, line);
  assert.equal(ride.properties.maneuvers, undefined, 'do not embed turn arrays in vector tiles');
  assert.deepEqual(ride.maneuvers, [
    { index: 2, type: 'turn', modifier: 'right', street: 'Castle lane' },
    { index: 3, type: 'turn', modifier: 'left', street: 'Cathedral square' },
    { index: 4, type: 'arrive', modifier: 'straight' },
  ]);
  await route('--mode', 'foot', '--simplify', '10000');
  const simplified = saved();
  assert.deepEqual(simplified.geometry.coordinates, [base.coord, castle.coord, cathedral.coord, base.coord]);
  assert.deepEqual(simplified.maneuvers.map(m => m.index), [1, 2, 3]);
  assert.deepEqual(requests.map(url => new URL(url, 'http://localhost').searchParams.get('steps')), ['true', 'true']);
  delete edit.reply;
  await route();
  assert.equal(saved().maneuvers, undefined, 'a route without step data does not inherit old turns');
});

test('a run uses pedestrian paths and pace estimates, preserving its pace on a follow-up', async t => {
  const { run, route, cfg, data, requests } = await setup(t);
  const trip = await route('--from', 'pins:' + base.id, '--mode', 'run', ...via(castle, cafe));
  assert.equal(trip.mode, 'run');
  assert.equal(trip.pace_min_km, 6);
  assert.equal(trip.duration_min, 37, 'use the 6.2 km length instead of the provider’s 20 walking minutes');
  assert.equal(JSON.parse(read(cfg)).plan.days[0].route, trip.layer);
  await route('--pace', '5:30');
  await route(...via(cafe, castle));
  const saved = () => JSON.parse(read(data(trip.layer))).features[0].properties;
  assert.equal(saved().mode, 'run');
  assert.equal(saved().pace_min_km, 5.5);
  assert.equal(saved().duration_min, 34);
  assert.equal((await route('--pace', '5.5')).duration_min, 34);
  const walk = await route('--mode', 'foot');
  assert.equal(walk.duration_min, 20);
  assert.equal(saved().pace_min_km, undefined);
  const pointToPoint = await run('route', '--from', 'pins:' + base.id, '--to', 'pins:' + cafe.id,
    '--layer', 'meeting', '--mode', 'running');
  assert.equal(pointToPoint.mode, 'run');
  assert.equal(requests.length, 6);
  for (const request of requests) {
    assert.match(request, /^\/routed-foot\/route\/v1\/foot\//);
    assert.match(request, /steps=true/);
  }
  for (const value of ['0', '-1', '5:75', 'not-a-pace']) await assert.rejects(route('--mode', 'run', '--pace', value));
  await assert.rejects(route('--mode', 'bike', '--pace', '6'));
  assert.equal(requests.length, 6, 'invalid pace does not send coordinates');
});

test('validate flags a substantial retrace in the saved bike loop without blocking the plan', async t => {
  const { run, route, data, edit } = await setup(t);
  const towardsCastle = fraction => base.coord.map((v, i) => v + fraction * (castle.coord[i] - v));
  const a = towardsCastle(1 / 3), b = towardsCastle(2 / 3);
  // Two short segments in reverse, with the stop repeated where the legs join.
  const line = [base.coord, a, b, castle.coord, castle.coord, b, a, cathedral.coord, base.coord];
  edit.reply = result => { result.routes[0].geometry.coordinates = line; };
  await route(...initial);
  const saved = read(data('ride'));
  const report = await run('validate', '--signal');
  assert.equal(report.ok, true);
  const warnings = report.warnings.filter(w => w.path === '$.plan.days[0].route');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /retraces about 380 m starting 0\.58 km/);
  assert.match(warnings[0].fix, /crossing.*real stop beyond/i);
  assert.equal(read(data('ride')), saved);

  const quiet = async () => assert.ok(!(await run('validate', '--signal')).warnings.some(w => /retraces/.test(w.message)));
  await route('--mode', 'foot');
  await quiet();
  // Two short detours at the same junction must not count as one long retrace.
  line.splice(6, 0, [b[0] + 0.001, b[1]], b);
  await route('--mode', 'bike');
  await quiet();
  delete edit.reply;
  await route(...via(castle)); // A single destination and the same way back.
  await quiet();
});

test('route --day creates a bicycle plan, then reorders only this day and inserts a break without a pin', async (t) => {
  const { run, route, cfg, data, requests } = await setup(t);
  const created = await route(...initial, '--text', 'Castle first.', '--note', 'Bring a lock');
  assert.equal(created.mode, 'bike');
  assert.equal(created.day, 1);
  assert.equal(created.duration_min, 20);
  assert.equal(created.distance_km, 6.2);
  const site = JSON.parse(read(cfg)), day = site.plan.days[0];
  assert.deepEqual(day.focus, ref(base));
  assert.equal(day.route, 'ride');
  assert.deepEqual(day.items.map((it) => it.ref), [ref(castle), ref(cathedral)]);
  assert.equal(day.items[0].asked, true);
  assert.equal(day.items[0].source, 'Castle');
  assert.equal(day.items[0].url, 'https://castle.example/');
  assert.ok(day.items[1].check);
  const ride = site.layers.find(l => l.id === day.route);
  assert.equal(ride.title, 'Lisbon by bicycle');
  ride.title = 'Morning ride'; // Replanning keeps a custom label in Layers.
  assert.equal(ride.style.color, 'route');
  ride.style.color = '#7c3aed'; // Replanning a saved map preserves even the old generated purple.
  day.date = '2027-04-24';
  day.items[0].note = 'Meet here';
  site.plan.days.push({ title: 'Sunday', focus: ref(base), items: [{ text: terrace.name, ref: ref(terrace) }] });
  save(cfg, site);
  await run('route', '--day', '2', '--mode', 'foot', '--layer', 'stroll');
  const before = JSON.parse(read(cfg)), other = read(data('stroll')), pins = read(data('pins'));
  assert.equal(before.layers.find(l => l.id === 'stroll').title, 'Sunday');
  const edited = await route(...via(cathedral, castle), '--text', 'Cathedral first.', '--pause', '1:Coffee, 30 min');
  assert.equal(edited.mode, 'bike');
  assert.equal(edited.layer, 'ride');
  before.plan.days[0].text = 'Cathedral first.';
  before.plan.days[0].items = [day.items[1], { text: 'Coffee, 30 min' }, day.items[0]];
  assert.deepEqual(JSON.parse(read(cfg)), before);
  assert.equal(read(data('stroll')), other);
  assert.equal(read(data('pins')), pins);
  const loop = JSON.parse(read(data('ride'))).features[0];
  assert.equal(loop.properties.mode, 'bike');
  assert.deepEqual(loop.properties.via, [cathedral.id, castle.id]);
  assert.deepEqual(loop.geometry.coordinates, [base.coord, cathedral.coord, castle.coord, base.coord]);
  assert.deepEqual(requests.map((url) => url.split('/')[1]), ['routed-bike', 'routed-foot', 'routed-bike']);
});

test('route --day replaces a café while retaining the bicycle route identity and the other visit', async (t) => {
  const { route, cfg, data } = await setup(t);
  await route('--from', 'pins:' + base.id, '--mode', 'bike', '--name', 'River ride', '--id', 'river', ...via(castle, cafe));
  const before = JSON.parse(read(cfg)), day = before.plan.days[0];
  const file = data(day.route);
  const oldLoop = JSON.parse(read(file)).features[0];
  assert.deepEqual(oldLoop.properties.via, [castle.id, cafe.id]);
  before.plan.sights = ['pins'];
  before.plan.together = [{ title: 'Ride', refs: ['pins:' + castle.id, 'pins:' + cafe.id] }];
  before.plan.unplaced = ['pins:' + roaster.id];
  save(cfg, before);
  await route(...via(castle, roaster));
  const loop = JSON.parse(read(file)).features[0];
  assert.equal(loop.properties.id, 'river');
  assert.equal(loop.properties.name, 'River ride');
  assert.equal(loop.properties.mode, 'bike');
  assert.deepEqual(loop.properties.via, [castle.id, roaster.id]);
  const after = JSON.parse(read(cfg)), updated = after.plan.days[0];
  assert.deepEqual(updated.items.map((it) => it.ref), [ref(castle), ref(roaster)]);
  assert.deepEqual(updated.items[0], day.items[0]);
  assert.equal(updated.items[1].text, roaster.name);
  assert.deepEqual(after.plan.unplaced, ['pins:' + cafe.id]);
  assert.deepEqual(after.plan.together, [{ title: 'Ride', refs: ['pins:' + castle.id, 'pins:' + roaster.id] }]);
});

test('route --day checks requested pins even when a manual edit omitted the mark on the day', async (t) => {
  const { route, cfg, data, requests } = await setup(t);
  await route(...initial);
  const site = JSON.parse(read(cfg));
  delete site.plan.days[0].items[0].asked;
  save(cfg, site);
  const saved = read(data('ride'));
  await assert.rejects(route(...via(cafe, cathedral)));
  assert.equal(read(data('ride')), saved);
  assert.deepEqual(JSON.parse(read(cfg)), site);
  assert.equal(requests.length, 1);
});

test('route --day rejects destructive changes and failed lookups without replacing the existing plan or route', async (t) => {
  const { route, cfg, data, requests, edit } = await setup(t);
  await route(...initial, '--text', 'Castle first.');
  const before = read(cfg), geometry = read(data('ride'));
  const reject = async (...args) => {
    await assert.rejects(route(...args), (e) => Number.isInteger(e.code) && e.code !== 0);
    assert.equal(read(cfg), before);
    assert.equal(read(data('ride')), geometry);
  };
  await reject('--mode', 'car');
  await reject('--layer', 'pins');
  await reject('--append');
  await reject('--pause', '3:Coffee');
  await reject(...via(cathedral, castle));
  await reject(...via(cathedral), '--text', 'Skip the castle.');
  assert.equal(requests.length, 1, 'invalid changes do not need a routing request');
  edit.reply = () => ({ code: 'NoRoute', routes: [] });
  await reject(...via(cathedral, castle), '--text', 'New order.');
  edit.reply = () => ({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: [] } }] });
  await reject('--note', 'This should not be saved');
  assert.equal(requests.length, 3);
});

test('route --day discards a late response if the plan, pins or route changed during lookup', async (t) => {
  const { route, cfg, data, edit } = await setup(t);
  await route(...initial);
  const pins = data('pins'), layer = data('ride');
  for (const [file, change] of [
    [cfg, (site) => { site.plan.days[0].note = 'Newer note'; }],
    [pins, (fc) => { fc.features[1].properties.note = 'Newer stop'; }],
    [layer, (fc) => { fc.features[0].properties.name = 'Newer ride'; }],
  ]) {
    const files = [cfg, pins, layer];
    const expected = new Map(files.map((file) => [file, read(file)]));
    let edited = false;
    edit.reply = () => {
      const current = JSON.parse(read(file));
      change(current);
      save(file, current);
      expected.set(file, read(file));
      edited = true;
    };
    await assert.rejects(route('--note', 'Old note'));
    assert.equal(edited, true);
    for (const f of files) assert.equal(read(f), expected.get(f));
  }
});

test('a pinned stop renamed in place updates the day label and preserves custom visit descriptions', async (t) => {
  const { run, route, cfg } = await setup(t);
  await route('--from', 'pins:' + base.id, '--mode', 'bike', ...via(cafe, terrace));
  const site = JSON.parse(read(cfg)), items = site.plan.days[0].items;
  items[1].text = 'Meet on the terrace at noon';
  save(cfg, site);
  await run('set', 'pins:' + cafe.id, '--name', 'Monday coffee shop');
  await run('set', 'pins:' + terrace.id, '--name', 'Riverside terrace');
  await route();
  const after = JSON.parse(read(cfg)).plan.days[0].items;
  assert.equal(after[0].text, 'Monday coffee shop');
  assert.deepEqual(after[1], items[1]);
});
