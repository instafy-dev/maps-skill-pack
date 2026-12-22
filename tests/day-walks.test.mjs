// A Vienna weekend had two walks from the same base. Neither day named its route, so the two
// lines stayed on the map together. Exercise saved maps and the CLI offline with Lisbon fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dayStops, dayWalks, loopIds } from '../skills/interactive-map/starter/engine/day-walk.mjs';
import { LISBON } from './fixtures.mjs';

const focus = { layer: 'stops', id: 'lisbon' };
const point = (id, coordinates, name) => ({ type: 'Feature', properties: { id, name }, geometry: { type: 'Point', coordinates } });
const day = (...ids) => ({ focus, items: ids.map((id) => ({ ref: { layer: 'sights', id } })) });
const walk = (...via) => ({ geometry: { type: 'LineString', coordinates: [LISBON.centre, LISBON.base.coord, LISBON.centre] },
  properties: { mode: 'foot', from: 'lisbon', to: 'lisbon', via } });
function links(days, routes, extra = {}) {
  const data = { stops: [point('lisbon')], sights: ['a', 'b', 'c', '4'].map((id) => point(id)), ...routes, ...extra };
  const layers = Object.keys(data).map((id) => ({ id, type: id in routes ? 'route' : 'points' }));
  return [...dayWalks(days, layers, (id) => data[id])];
}

test('match whole ordered loops by point ids, ignoring layer order, prose breaks and the base item', () => {
  const days = [day('a', 'b'), day('c', 4)];
  days[0].items.unshift({ ref: focus });
  days[1].items.splice(1, 0, { text: 'Pause for coffee' });
  assert.deepEqual(dayStops(days[1]).map((r) => r.id), ['c', 4]);
  assert.deepEqual(links(days, { first: [walk('c', '4')], second: [walk('a', 'b')] }), [[0, 'second'], [1, 'first']]);
  assert.equal(days[0].route, undefined, 'pure lookup');
});

test('a single bike loop matches, while a walk and a ride on the same day need an explicit choice', () => {
  const d = day('a', 'b'), bike = walk('a', 'b');
  bike.properties.mode = 'bike';
  assert.deepEqual(links([d], { ride: [bike] }), [[0, 'ride']]);
  assert.deepEqual(links([d], { ride: [bike], stroll: [walk('a', 'b')] }), []);
  assert.deepEqual(links([d], { ride: [bike], alternative: [bike] }), []);
  assert.deepEqual(links([day('b', 'a')], { ride: [bike] }), []);
  assert.equal(loopIds(walk(LISBON.base.coord.join(','))), null, 'a route through bare coordinates has no visit ids');
});

test('never guess among repeat days, duplicate ids, multiple routes or partial and conflicting walks', () => {
  const d = day('a', 'b'), route = walk('a', 'b'), one = { loop: [route] };
  assert.deepEqual(links([d, d], one), []);
  const split = day('a', 'b');
  split.items.splice(1, 0, { ref: focus });
  assert.deepEqual(links([split], one), [], 'a return to base between visits cannot be skipped');
  assert.deepEqual(links([d], { ...one, other: [route] }), []);
  assert.deepEqual(links([d], { loop: [route, walk('a')] }), []);
  assert.deepEqual(links([d], one, { other: [point('a')] }), []);
  assert.deepEqual(links([d], one, { other: undefined }), []);
  for (const props of [{ mode: 'car' }, { mode: undefined }, { via: ['a'] }, { via: ['b', 'a'] }, { via: ['a', 'b', 'c'] }, { to: 'c' }, { from: 'a', to: 'a' }]) {
    const f = { ...route, properties: { ...route.properties, ...props } };
    assert.deepEqual(links([d], { loop: [f] }), [], JSON.stringify(props));
  }
  for (const other of [{ ...d, depart: true }, { ...d, title: 'Sunday: depart' }, { ...d, route: 'mine' }, day('a', 'b', 'b')])
    assert.deepEqual(links([other], one), []);
  assert.deepEqual(links([d, { ...day('c'), route: 'loop' }], one), []);
  assert.deepEqual(dayStops(day('a', 'a')).map((r) => r.id), ['a', 'a']);
});

for (const mode of ['foot', 'bike']) {
  test(mode + ': validate suggests a repair, set only links the route and replan keeps a matching choice', async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-day-walks-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const requests = [];
    const server = http.createServer((req, res) => {
      requests.push(req.url);
      const coordinates = req.url.split('?')[0].split('/').pop().split(';').map((p) => p.split(',').map(Number));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ code: 'Ok', routes: [{ distance: 1830, duration: 1440, geometry: { type: 'LineString', coordinates } }] }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const env = { PATH: process.env.PATH, HOME: tmp, UW_NO_CACHE: '1', UW_TURN_BUDGET: '100', UW_OSRM: 'http://127.0.0.1:' + server.address().port };
    const run = async (...args) => {
      const { stdout } = await promisify(execFile)(process.execPath, [path.join(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs'),
        args[0], 'trip', ...args.slice(1), '--json'], { cwd: tmp, env });
      return JSON.parse(stdout);
    };
    await run('new', '--asked', '', '--title', 'Lisbon loop', '--center', LISBON.centre.join(','), '--zoom', '13');
    const dir = path.join(tmp, 'trip'), file = path.join(dir, 'map.config.json');
    const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    const save = (cfg) => fs.writeFileSync(file, JSON.stringify(cfg));
    const cfg = read();
    for (const [id, features] of [['stops', [point('lisbon', LISBON.centre, 'Lisbon')]],
      ['sights', LISBON.places.slice(0, 2).map((p) => point(p.id, p.coord, p.name))]]) {
      const data = 'data/' + id + '.geojson';
      fs.writeFileSync(path.join(dir, data), JSON.stringify({ type: 'FeatureCollection', features }));
      cfg.layers.push({ id, type: 'points', data, title: id });
    }
    save(cfg);
    const plan = () => run('plan', '--stops', 'stops', '--ids', 'lisbon', '--nights', '1', '--start', '2027-04-24', '--sights', 'sights');
    await plan();
    const stops = dayStops(read().plan.days[0]);
    assert.equal(stops.length, 2);
    const result = await run('route', '--layer', 'loop', ...(mode === 'bike' ? ['--mode', 'bike'] : []),
      '--from', 'stops:lisbon', ...stops.flatMap((r) => ['--via', r.layer + ':' + r.id]), '--to', 'stops:lisbon');
    assert.equal(result.mode, mode);
    assert.equal(read().layers.find(l => l.id === 'loop').style.color, 'route');
    assert.ok(requests[0].startsWith(`/routed-${mode}/route/v1/${mode}/`), requests[0]);
    const routeFile = path.join(dir, 'data', 'loop.geojson');
    const routed = fs.readFileSync(routeFile, 'utf8');
    assert.equal(JSON.parse(routed).features[0].properties.mode, mode);
    await run('set', 'plan:day1', '--note', 'Bring a picnic');
    const before = read();
    const fixes = async () => (await run('validate', '--signal')).warnings.filter((w) => w.path === '$.plan.days[0].route').map((w) => w.fix);
    assert.deepEqual(await fixes(), ['uw set trip plan:day1 --route loop']);
    assert.deepEqual(read(), before);
    const link = () => run('set', 'plan:day1', '--route', 'loop');
    await assert.rejects(run('set', 'plan:day1', '--route', 'sights'), /no route layer/);
    await assert.rejects(run('set', 'sights:se', '--route', 'loop'), /for a day/);
    const reversed = structuredClone(before);
    reversed.plan.days[0].items.reverse();
    save(reversed);
    await assert.rejects(link(), /does not match day 1/);
    assert.deepEqual(read(), reversed);
    save(before);
    assert.deepEqual((await link()).changed, ['route']);
    before.plan.days[0].route = 'loop';
    assert.deepEqual(read(), before);
    assert.deepEqual((await link()).changed, []);
    await assert.rejects(run('set', 'plan:day1', '--route', 'other'), /already has a route/);
    assert.deepEqual(await fixes(), []);
    await plan();
    assert.equal(read().plan.days[0].route, 'loop');
    const changed = read();
    changed.plan.days[0].items.reverse();
    save(changed);
    assert.deepEqual(await fixes(), [`uw route trip --day 1 --mode ${mode}`], 'a stale loop needs fresh geometry, not a relink');
    const custom = JSON.parse(routed);
    delete custom.uw;
    fs.writeFileSync(routeFile, JSON.stringify(custom));
    assert.deepEqual(await fixes(), [], 'leave free-form paths alone');
    const oneWay = JSON.parse(routed);
    oneWay.features[0].properties.to = stops[0].id;
    fs.writeFileSync(routeFile, JSON.stringify(oneWay));
    assert.deepEqual(await fixes(), [], 'a one-way route cannot be inferred as a stale loop');
    fs.writeFileSync(routeFile, routed);
    assert.equal(requests.length, 1, 'linking, validating and replanning did not require a second lookup');
    const refreshed = await run('route', '--day', '1', '--mode', mode);
    assert.equal(refreshed.layer, 'loop', 'repair updates the linked layer');
    assert.equal(refreshed.mode, mode);
    assert.ok(requests[1].startsWith(`/routed-${mode}/route/v1/${mode}/`));
    const repaired = fs.readFileSync(routeFile, 'utf8');
    assert.deepEqual(JSON.parse(repaired).features[0].properties.via, stops.map((s) => s.id).reverse());
    assert.deepEqual(await fixes(), [], 'the suggested command repaired the stale route');
    await plan();
    assert.equal(read().plan.days[0].route, undefined, 'a replan never carries a changed path forward');
    assert.equal(fs.readFileSync(routeFile, 'utf8'), repaired, 'replanning preserves the routed mode and geometry');
    assert.equal(requests.length, 2, 'only the route commands used the local lookup');
  });
}
