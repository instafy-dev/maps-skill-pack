// Exercise the packaged CLI with a real hike, synthetic OpenStreetMap objects and a local Overpass stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { writeJSON, writeGeoJSON } from '../skills/interactive-map/scripts/lib/util.mjs';
import { snapshotProblem } from '../skills/interactive-map/starter/engine/outdoor-snapshot.mjs';

const cli = path.resolve(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs');
const file = 'extract.json', config = 'site/map.config.json', snapshot = 'site/data/outdoor.geojson';
const extract = {
  osm3s: { timestamp_osm_base: '2026-03-15T12:30:00Z' },
  elements: [
    { type: 'relation', id: 21, tags: { type: 'route', route: 'hiking', name: 'Ridge', network: 'iwn', ref: 'W3', 'osmc:symbol': 'red:white:red_bar' },
      members: [{ type: 'way', ref: 9 }, { type: 'way', ref: 10 }, { type: 'way', ref: 11 }] },
    { type: 'way', id: 9, geometry: [{ lon: 11, lat: 47 }, { lon: 11, lat: 47.001 }] },
    { type: 'way', id: 10, tags: { foot: 'private' }, geometry: [{ lon: 11, lat: 47.001 }, { lon: 11, lat: 47.003 }] },
    { type: 'way', id: 11, geometry: [{ lon: 11, lat: 47.003 }, { lon: 11, lat: 47.004 }] },
    { type: 'relation', id: 22, tags: { type: 'route', route: 'bicycle', name: 'River' },
      members: [{ type: 'way', ref: 12, geometry: [{ lon: 11, lat: 47 }, { lon: 11.002, lat: 47 }] }] },
    { type: 'way', id: 23, center: { lon: 11, lat: 47.001 }, tags: { tourism: 'alpine_hut', ele: '860 m', name: 'Hut' } },
    { type: 'node', id: 24, lon: 11.001, lat: 47, tags: { natural: 'spring' }, user: 'omit contributor metadata' },
  ],
};

async function fixture(t) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-outdoor-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const cwd = path.join(parent, 'project');
  fs.mkdirSync(cwd);
  const local = name => path.join(cwd, name);
  const env = { ...process.env, UW_NO_CACHE: '1', UW_CACHE: local('cache'), UW_TURN_BUDGET: '0' };
  const write = (name, value) => fs.writeFileSync(local(name), JSON.stringify(value));
  const read = name => JSON.parse(fs.readFileSync(local(name)));
  const run = async (...args) => (await promisify(execFile)(process.execPath, [cli, ...args], { cwd, env })).stdout;
  const outdoor = async (...args) => JSON.parse(await run('outdoor', 'site', ...args, '--json'));
  await run('new', 'site', '--title', 'Choose a walk', '--asked', '');
  write('path.geojson', { type: 'LineString', coordinates: [[11, 47], [11.001, 47], [11.002, 47]] });
  write('guides.json', [{ source: 'Club', source_url: 'https://club.example/path', title: 'Lane', start: 'Gate',
    track: 'path.geojson', difficulty: 'easy', duration_min: 5, ascent_m: 0 }]);
  await run('hikes', 'site', '--file', 'guides.json');
  write(file, extract);
  return { local, env, run, outdoor, write, read };
}

test('outdoor keeps the plan and stores a separate credited snapshot for section-by-section follow-ups', async t => {
  const { local, run, outdoor, read, write } = await fixture(t);
  const before = read(config);
  before.plan.days[0].title = 'Morning,evening';
  write(config, before);
  const result = await outdoor('--file', file);
  assert.deepEqual(result.counts, { hiking: 1, cycling: 1, hut: 1, spring: 1 });
  assert.equal(result.mode, 'hiking');
  assert.deepEqual(read(config), { ...before, outdoor: { data: 'data/outdoor.geojson', mode: 'hiking' } });
  const fc = read(snapshot);
  assert.deepEqual(fc.uw.bbox, result.bbox);
  assert.match(fc.uw.source, /OpenStreetMap/);
  assert.equal(fc.uw.license, 'https://www.openstreetmap.org/copyright');
  assert.doesNotMatch(JSON.stringify(fc), /omit contributor metadata/);
  fs.unlinkSync(local(file)); // Inspect and validate must work from the saved site alone.
  const trail = await outdoor('--inspect', 'r21');
  assert.equal(trail.ref, 'W3');
  assert.equal(trail.date, '2026-03-15');
  assert.equal(trail.source_url, 'https://www.openstreetmap.org/relation/21');
  assert.equal(trail.partial, true);
  assert.deepEqual(trail.sections, [
    { section: 1, metres: 111, start: [11, 47], end: [11, 47.001] },
    { section: 2, metres: 111, start: [11, 47.003], end: [11, 47.004] },
  ]);
  assert.match(trail.note, /section ends.*clipped.*unverified/);
  assert.equal(trail.coordinates, undefined);
  const hut = await outdoor('--inspect', 'w23');
  assert.equal(hut.ele, 860);
  assert.deepEqual(hut.sections, []);
  assert.deepEqual(hut.coordinates, [11, 47.001]);
  assert.match(hut.note, /longitude, latitude/);
  await assert.rejects(outdoor('--inspect', 'n999'), { code: 2 });
  await assert.rejects(outdoor('--inspect', 'r21', '--mode', 'cycling'), { code: 2 });
  await run('hikes', 'site', '--file', 'guides.json', '--max-minutes', '10');
  const review = JSON.parse(await run('validate', 'site', '--signal', '--strict', '--json'));
  assert.match(review.sources_for_the_reply, /OpenStreetMap/);
  assert.deepEqual(read(snapshot), fc);
});

test('inspect reports the mapped ends of a clipped line without extending it past the snapshot', async t => {
  const { outdoor } = await fixture(t);
  await outdoor('--file', file, '--bbox', '11.0005,46.999,11.0015,47.001');
  const ride = await outdoor('--inspect', 'r22');
  assert.equal(ride.partial, true);
  assert.deepEqual(ride.sections, [{ section: 1, metres: 76, start: [11.0005, 47], end: [11.0015, 47] }]);
  assert.deepEqual((await outdoor('--inspect', 'n24')).coordinates, [11.001, 47]);
});

test('the browser and CLI reject corrupt metadata, malformed sections and points outside the saved area', async t => {
  const { outdoor, write, read } = await fixture(t);
  await outdoor('--file', file);
  const good = read(snapshot);
  assert.equal(snapshotProblem(good), null);
  for (const corrupt of [
    fc => delete fc.uw.bbox,
    fc => { fc.uw.bbox = [10, 46, 9, 47]; },
    fc => { fc.uw.bbox = [10, 46, 12, null]; },
    fc => { fc.features[0].properties.id = ['r21']; },
    fc => { fc.features[0].properties.source_url = 'https://club.example/'; },
    fc => { fc.features[0].geometry.coordinates[1][0] = null; },
    fc => { fc.features[1].geometry.coordinates = [[11, 47], [11, 47]]; },
    fc => { fc.features.at(-1).geometry.coordinates = [15, 50]; },
  ]) {
    const fc = structuredClone(good);
    corrupt(fc);
    assert.match(snapshotProblem(fc), /Outdoor/);
    write(snapshot, fc);
    await assert.rejects(outdoor('--inspect', 'r21'), /Outdoor/);
  }
});

test('outdoor respects implicit and normalized existing layer paths', async t => {
  const { local, outdoor, write, read } = await fixture(t);
  const before = read(config);
  for (const layer of [{ id: 'outdoor' }, { id: 'signs', data: './data/outdoor.geojson' }]) {
    const userMap = { ...before, layers: [...before.layers, { type: 'lines', ...layer }] };
    write(config, userMap);
    await assert.rejects(outdoor('--file', file), /already in use/);
    assert.deepEqual(read(config), userMap);
    assert.equal(fs.existsSync(local(snapshot)), false);
  }
});

test('rejected projects and linked clock paths cannot create or change files outside the project', async t => {
  const { local, env, run, outdoor, write, read } = await fixture(t);
  env.INSTAFY_CACHE_DIR = ''; // Force the CLI to use its local clock.
  fs.mkdirSync(local('../another'));
  write('../another/map.config.json', read(config));
  await assert.rejects(run('outdoor', '../another', '--file', file), /project/);
  assert.equal(fs.existsSync(local('../another/.uwcache')), false);
  const cache = local('site/.uwcache'), clock = local('site/.uwcache/turn.json');
  fs.mkdirSync(cache, { recursive: true });
  fs.rmSync(clock, { force: true });
  write('../original.json', { keep: 'intact' });
  fs.symlinkSync(local('../original.json'), clock);
  await assert.rejects(outdoor('--file', file), /symlink/);
  assert.deepEqual(read('../original.json'), { keep: 'intact' });
  fs.renameSync(cache, local('old-cache'));
  fs.symlinkSync(local('../another'), cache, 'dir');
  await assert.rejects(outdoor('--file', file), /symlink/);
  assert.deepEqual(fs.readdirSync(local('../another')), ['map.config.json']);
});

test('JSON writers do not follow pre-existing temporary links', async t => {
  const { local, write, read } = await fixture(t);
  const short = { coordinates: ['11,47', '12,48'], url: 'https://club.example/A,B' };
  writeJSON(local('short.json'), short, { pretty: true });
  assert.deepEqual(read('short.json'), short);
  writeJSON(local('nested.json'), [short.coordinates, ['A,B', 'C,D']], { pretty: true });
  assert.deepEqual(read('nested.json'), [short.coordinates, ['A,B', 'C,D']]);
  const fc = { type: 'FeatureCollection', features: [] };
  write('../original.json', { keep: 'intact' });
  for (const [name, save] of [['config.json', writeJSON], ['data.geojson', writeGeoJSON]]) {
    const link = local(name + '.tmp-' + process.pid);
    fs.symlinkSync(local('../original.json'), link);
    save(local(name), fc);
    assert.deepEqual(read(name), fc);
    assert.deepEqual(read('../original.json'), { keep: 'intact' });
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  }
});

test('outdoor rejects invalid, empty or partial extracts and oversized areas without replacing the last good data', async t => {
  const { outdoor, write, read, run } = await fixture(t);
  await outdoor('--file', file, '--mode', 'cycling');
  const before = read(config), fc = read(snapshot);
  for (const data of [{ type: 'FeatureCollection', features: [] }, { elements: [] }, { ...extract, remark: 'runtime error' }]) {
    write(file, data);
    await assert.rejects(outdoor('--file', file, '--mode', 'hiking'), /Incomplete Overpass|No outdoor data/);
  }
  write(file, extract);
  await assert.rejects(outdoor('--file', file, '--bbox', '10,46,12,48'), /smaller local map area/);
  assert.deepEqual(read(config), before);
  assert.deepEqual(read(snapshot), fc);
  fc.features.push(fc.features[0]);
  write(snapshot, fc);
  await assert.rejects(run('validate', 'site'), error => /Outdoor feature/.test(error.stdout));
});

test('outdoor refuses collisions, input inside the served site and escaped or symlinked files', async t => {
  const { local, outdoor, write, read, run } = await fixture(t);
  const before = read(config);
  write('site/copy.json', extract);
  write('../outside.json', extract);
  fs.symlinkSync('../outside.json', local('link.json'));
  for (const input of ['../outside.json', 'link.json', 'site/copy.json'])
    await assert.rejects(outdoor('--file', input), /project/);
  fs.symlinkSync('site', local('alias'), 'dir');
  await assert.rejects(run('outdoor', 'alias', '--file', 'site/copy.json'), /project|symlink/);
  write(snapshot, { type: 'FeatureCollection', features: [] });
  await assert.rejects(outdoor('--file', file), /already in use/);
  assert.deepEqual(read(snapshot), { type: 'FeatureCollection', features: [] });
  fs.unlinkSync(local(snapshot));
  fs.symlinkSync('../../../outside.json', local(snapshot));
  await assert.rejects(outdoor('--file', file), /symlink/);
  assert.deepEqual(read('../outside.json'), extract);
  assert.deepEqual(read(config), before);
});

test('outdoor queries a bounded public area for both networks and places, then inspects locally', async t => {
  const { env, outdoor, read } = await fixture(t);
  const queries = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    queries.push(new URLSearchParams(body || req.url.split('?')[1]).get('data'));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(extract));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  env.UW_OVERPASS = 'http://127.0.0.1:' + server.address().port + '/api/interpreter';
  const result = await outdoor('--bbox', '10.99,46.99,11.02,47.02', '--mode', 'cycling');
  assert.equal(read(config).outdoor.mode, 'cycling');
  assert.equal(result.counts.cycling, 1);
  assert.equal((await outdoor('--inspect', 'r22')).kind, 'cycling');
  assert.equal(queries.length, 1);
  assert.match(queries[0], /46\.99,10\.99,47\.02,11\.02/);
  for (const term of ['hiking', 'bicycle', 'mtb', 'superroute', 'geom', 'spring', 'alpine_hut', 'shelter', 'viewpoint'])
    assert.ok(queries[0].includes(term), term);
  assert.doesNotMatch(queries[0], /club\.example|Choose a walk/);
});
