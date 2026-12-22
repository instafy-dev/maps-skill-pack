import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readTrack } from '../skills/interactive-map/scripts/lib/hike-track.mjs';

const cli = path.resolve(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs');
const trk = '<trkseg>' + [0, 1, 2, 1, 0].map(i =>
  `<trkpt lat="47.0" lon="11.00${i}"><ele>${800 + i * 10}</ele><time>private</time></trkpt>`).join('') + '</trkseg>';
const gpx = '<gpx><wpt lat="47" lon="11.002"><name><![CDATA[hut]]></name></wpt><trk>' + trk + '</trk></gpx>';
const short = { title: 'Forest', start: 'Station', track: 'walk.gpx', duration_min: 10, ascent_m: 20,
  source: 'Trail club', source_url: 'https://club.example/trail', difficulty: 'easy', text: 'Follow the woodland path.' };
const long = { ...short, title: 'Climb', duration_min: 14, difficulty: 'moderate', ascent_m: 40, stops: [{
  name: 'Coffee hut', waypoint: 'hut', kind: 'cafe', note: 'Check opening times.',
  gallery: [{ url: 'https://club.example/hut.jpg', page: 'https://club.example/hut', credit: 'Club', alt: 'Hut', extra: 'private' }],
}] };

async function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'hike-guides-'));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  const file = 'guides/list.json', config = path.join(cwd, 'map/map.config.json');
  fs.mkdirSync(path.join(cwd, 'guides'));
  fs.writeFileSync(path.join(cwd, 'guides/walk.gpx'), gpx);
  const write = data => fs.writeFileSync(path.join(cwd, file), JSON.stringify(data));
  write([short, long]);
  const env = { ...process.env, UW_NO_CACHE: '1' };
  const run = async (...args) => {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [cli, ...args], { cwd, env });
    return stdout + stderr;
  };
  await run('new', 'map', '--title', 'Choose a hike', '--asked', '');
  return { cwd, env, run, write, read: () => JSON.parse(fs.readFileSync(config)), save: cfg => fs.writeFileSync(config, JSON.stringify(cfg)),
    build: (...args) => run('hikes', 'map', '--file', file, ...args) };
}

test('published tracks preserve sequence, handle multiple segments explicitly and omit incomplete elevations', () => {
  const multi = gpx.replace(trk, trk + trk);
  assert.throws(() => readTrack(multi), /2 segments/);
  const { profile, line, waypoints } = readTrack(multi, 2);
  assert.equal(profile.length, line.length);
  assert.deepEqual(line[0], line.at(-1));
  assert.equal(profile[2][1], 820);
  assert.deepEqual(waypoints.get('hut'), line[2]);
  assert.equal(readTrack(gpx.replace('<ele>800</ele>', '')).profile, undefined);
  const geometry = { type: 'LineString', coordinates: line };
  assert.deepEqual(readTrack(JSON.stringify({ type: 'Feature', geometry })).line, line);
  assert.throws(() => readTrack(gpx.replace('11.001', '12.001')), /gap/);
  assert.throws(() => readTrack(gpx.replace('47.0', '97.0')), /invalid position/);
  assert.throws(() => readTrack('<!DOCTYPE gpx>' + gpx), /entities/);
  assert.throws(() => readTrack(JSON.stringify({ ...geometry, type: 'MultiLineString' })), /one GeoJSON/);
});

test('shortlist ranks walking time, keeps guide credit and applies firm limits on follow-up', async t => {
  const { run, read, build } = await fixture(t);
  await build('--minutes', '15');
  const cfg = read();
  assert.equal(cfg.plan.kind, 'hikes');
  assert.deepEqual(cfg.plan.days.map(d => d.title), ['Climb', 'Forest']);
  assert.deepEqual(cfg.layers.slice(0, 2).map(l => l.visible), [true, false]);
  assert.doesNotMatch(JSON.stringify(cfg), /private|walk\.gpx/);
  const stop = cfg.layers.at(-1).data.features[1];
  assert.equal(stop.properties.gallery[0].credit, 'Club');
  assert.equal(stop.properties.source_url, short.source_url);
  assert.doesNotMatch(await run('validate', 'map', '--signal'), /full days|day text with no|Days for the reply/);
  await build('--minutes', '15', '--max-minutes', '10', '--max-ascent', '20', '--difficulty', 'easy');
  const next = read();
  assert.deepEqual(next.plan.days.map(d => d.title), ['Forest']);
  assert.equal(next.layers.length, 2);
  assert.equal(next.layers.at(-1).data.features.length, 1);
  await assert.rejects(build('--max-minutes', '9'), { code: 2, message: /No matching hike/ });
  assert.deepEqual(read(), next);
});

test('a malformed source, disconnected stop, escaped input or unrelated trip cannot replace the map', async t => {
  const { cwd, build, read, write, save } = await fixture(t);
  const start = read();
  fs.symlinkSync('../map/map.config.json', path.join(cwd, 'guides/outside'));
  for (const [attrs, error] of [
    [{ track: 'outside' }, /outside the project/], [{ track: '../other.gpx' }, /relative path/],
    [{ stops: [{ name: 'Unknown', waypoint: 'here' }] }, /matching GPX waypoint/],
    [{ distance_km: 4 }, /track is/], [{ source_url: 'javascript:1' }, /HTTPS/],
    [{ status_url: 'https:\/\/user:password@club.example' }, /HTTPS/],
  ]) {
    write([short, { ...long, ...attrs }]);
    await assert.rejects(build(), error);
    assert.deepEqual(read(), start);
  }
  write([short]);
  start.plan = { days: [{ title: 'Ride' }] };
  save(start);
  await assert.rejects(build(), /existing plan/);
  assert.deepEqual(read(), start);
});

test('validation rejects a hand-edited hiking profile, missing guide or broken track', async t => {
  const { build, run, read, save } = await fixture(t);
  await build();
  const valid = read();
  for (const edit of [
    cfg => cfg.plan.days[0].hike.profile[2][0] = -1,
    cfg => delete cfg.plan.days[0].hike.source_url,
    cfg => cfg.layers[0].data.features[0].geometry.coordinates[1][0] = 15,
    cfg => cfg.plan.days[1].route = cfg.plan.days[0].route,
  ]) {
    const cfg = structuredClone(valid);
    edit(cfg);
    save(cfg);
    await assert.rejects(run('validate', 'map'), error => {
      assert.match(error.stdout, /profile|guide|gap|track/);
      return true;
    });
  }
});

test('nearby discovery returns OSM leads only and leaves the map unchanged', async t => {
  const { run, env, read } = await fixture(t);
  const before = read();
  let query = '';
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    query = decodeURIComponent((req.url + body).replaceAll('+', ' '));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ elements: [{ type: 'relation', id: 32, tags: { name: 'Ridge trail', network: 'lwn' } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  env.UW_OVERPASS = 'http://127.0.0.1:' + server.address().port + '/api/interpreter';
  const results = await run('hikes', 'map', '--near', '11,47', '--radius', '500', '--json');
  assert.match(query, /around:500,47,11/);
  assert.match(results, /openstreetmap.org\/relation\/32/);
  assert.deepEqual(read(), before);
});
