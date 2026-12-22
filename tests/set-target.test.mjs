// The same id on another layer or in an old file must never stand in for the selected feature.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../skills/interactive-map/scripts/uw.mjs', import.meta.url));
const pin = (id, name) => ({ type: 'Feature', properties: { id, name }, geometry: { type: 'Point', coordinates: [-8.619, 41.149] } });
const collection = (...features) => ({ type: 'FeatureCollection', features });
const layer = (data, id = 'stops') => ({ id, type: 'points', data });
const config = 'map.config.json';
const oldFile = 'data/stops.geojson';

function site(t, layers, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-set-target-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'data'));
  const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
  const write = (file, value) => fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
  write(config, { version: 2, layers, ...extra });
  write(oldFile, collection(pin('pin', 'Old copy')));
  const set = (ref, ...args) => spawnSync(process.execPath, [cli, 'set', '.', ref, ...args, '--json'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, INSTAFY_CACHE_DIR: '', UW_NO_CACHE: '1' },
  });
  return { dir, read, write, set };
}

test('set edits the embedded feature and leaves a matching stale file and the other layer untouched', (t) => {
  const stops = collection(pin('pin', 'Pier'), pin('nearby', 'Rail,road'));
  const cafes = collection(pin('pin', 'Bakery'));
  const extra = { attribution: ['Porto,Portugal', 'Water,front'] };
  const { read, set } = site(t, [layer(stops), layer(cafes, 'cafes')], extra);
  const before = read(oldFile);
  const rename = set('stops:pin', '--name', 'Lighthouse');
  assert.equal(rename.status, 0, rename.stderr);
  assert.deepEqual(JSON.parse(rename.stdout).changed, ['name']);
  assert.equal(read(oldFile), before);
  stops.features[0].properties.name = 'Lighthouse';
  assert.deepEqual(JSON.parse(read(config)), { version: 2, layers: [layer(stops), layer(cafes, 'cafes')], ...extra });
  const remove = set('stops:pin', '--remove');
  assert.equal(remove.status, 0, remove.stderr);
  stops.features.shift();
  assert.deepEqual(JSON.parse(read(config)).layers, [layer(stops), layer(cafes, 'cafes')]);
  assert.equal(read(oldFile), before);
});

test('set distinguishes literal string IDs from missing, null and boolean IDs in a declared local file', (t) => {
  const file = 'data/custom.json';
  const { read, write, set } = site(t, [layer('./' + file)]);
  const before = read(config);
  const data = collection(pin(undefined, 'Unnamed'), pin(null, 'Unknown'), pin(false, 'Unlisted'),
    pin('undefined', 'Pier'), pin('null', 'Dock'), pin('false', 'Wharf'), pin(0, 'Station'));
  write(file, data);
  const expected = JSON.parse(read(file));
  for (const id of ['undefined', 'null', 'false', 0]) {
    const result = set('stops:' + id, '--note', 'Selected');
    assert.equal(result.status, 0, result.stderr);
    expected.features.find(f => f.properties.id === id).properties.note = 'Selected';
  }
  assert.equal(read(config), before);
  assert.deepEqual(JSON.parse(read(file)), expected);
});

test('set keeps edits to an inline feature when updating its plan references, including literal "null"', (t) => {
  const items = [null, 'null'].map(id => ({ ref: { layer: 'plan', id } }));
  const { read, set } = site(t, [layer(collection(pin('null', 'Pier')), 'plan')], { plan: { days: [{ items }] } });
  const result = set('plan:null', '--props', '{"asked":true}');
  assert.equal(result.status, 0, result.stderr);
  const updated = JSON.parse(read(config));
  assert.equal(updated.layers[0].data.features[0].properties.asked, true);
  assert.equal(updated.plan.days[0].items[1].asked, true);
  assert.deepEqual(updated.plan.days[0].items[0], items[0]);
});

for (const [description, layers, id] of [
  ['duplicate layer ID', [layer(oldFile), layer(collection(pin('pin', 'Other')))], 'pin'],
  ['remote layer', [layer('https://example.invalid/places.geojson')], 'pin'],
  ['invalid inline layer', [layer({ type: 'Feature' })], 'pin'],
  ['no declared data', [layer(undefined)], 'pin'],
  ['duplicate inline feature', [layer(collection(pin('pin', 'First'), pin('pin', 'Second')))], 'pin'],
  ['duplicate local feature', [layer(oldFile)], '7'],
]) {
  test('set refuses ' + description + ' and preserves both files', (t) => {
    const { read, write, set } = site(t, layers);
    if (id === '7') write(oldFile, collection(pin(7, 'First'), pin('7', 'Second')));
    const before = [read(config), read(oldFile)];
    const result = set('stops:' + id, '--remove');
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual([read(config), read(oldFile)], before);
  });
}

const blob = text => createHash('sha1').update('blob ' + Buffer.byteLength(text) + '\0').update(text).digest('hex');
const picked = (read, file = config) => ['--picked', blob(read(config)) + ':' + blob(read(file))];

for (const [id, ref] of [['day1', 'plan:day1'], ['day-1', 'plan:day-1'], [1, 'plan:1']]) {
  test('a picked ' + ref + ' cannot be mistaken for an itinerary day', (t) => {
    const { read, set } = site(t, [layer(collection(pin(id, 'Pier')), 'plan')], { plan: { days: [{ note: 'Day' }] } });
    const before = read(config);
    const bare = set(ref, '--note', 'Ambiguous');
    assert.equal(bare.status, 2, bare.stderr);
    assert.match(bare.stderr, /--as feature.*--as day/);
    assert.equal(read(config), before);
    const guard = picked(read);
    for (const flags of [guard, ['--as', 'feature'], [...guard, '--as', 'day']]) {
      const route = set(ref, ...flags, '--route', 'walk');
      assert.equal(route.status, 2, route.stderr);
      assert.match(route.stderr, /--route is for a day|without a map selection/);
      assert.equal(read(config), before);
    }
    const result = set(ref, ...guard, '--note', 'Pier access');
    assert.equal(result.status, 0, result.stderr);
    const updated = JSON.parse(read(config));
    assert.equal(updated.layers[0].data.features[0].properties.note, 'Pier access');
    assert.equal(updated.plan.days[0].note, 'Day');
    assert.equal(set(ref, ...guard, '--unset', 'note').status, 2);
    assert.equal(set(ref, '--as', 'day', '--note', 'Day change').status, 0);
    updated.plan.days[0].note = 'Day change';
    assert.deepEqual(JSON.parse(read(config)), updated);
    assert.equal(set(ref, '--as', 'feature', '--name', 'Dock').status, 0);
    updated.layers[0].data.features[0].properties.name = 'Dock';
    assert.deepEqual(JSON.parse(read(config)), updated);
  });
}

test('a stale pick refuses both a changed layer and a different declared source with identical bytes', (t) => {
  const file = 'data/places.json';
  const original = collection(pin('pin', 'Café'));
  const { read, set, write } = site(t, [layer('./' + file)]);
  write(file, original);
  const guard = picked(read, file);
  const files = () => [read(config), read(file), read(oldFile)];
  const reject = () => {
    const before = files();
    const result = set('stops:pin', ...guard, '--remove');
    assert.equal(result.status, 2, result.stderr);
    assert.match(JSON.parse(result.stdout).error, /reselect/i);
    assert.deepEqual(files(), before);
  };
  write(file, collection(pin('pin', 'New pier')));
  reject();
  write(file, original);
  write(oldFile, original);
  write(config, { version: 2, layers: [layer(oldFile)] });
  reject();
  const updated = set('stops:pin', ...picked(read, oldFile), '--name', 'Lighthouse');
  assert.equal(updated.status, 0, updated.stderr);
  assert.equal(JSON.parse(read(oldFile)).features[0].properties.name, 'Lighthouse');
  assert.deepEqual(JSON.parse(read(file)), original);
});

test('a picked edit needs both blob IDs and a declared feature, including for inline data', (t) => {
  const { read, set } = site(t, [layer(collection(pin('pin', 'Pier')), 'plan')], { plan: { days: [{}] } });
  const before = [read(config), read(oldFile)];
  const guard = picked(read);
  for (const [ref, ...args] of [
    ['plan:pin', '--picked', ''], ['plan:pin', '--picked', blob(read(config))],
    ['plan:pin', '--picked', blob(read(config)) + ':' + blob('wrong')], ['plan:pin', ...guard, ...guard],
    ['plan:day1', ...guard], ['plan:day1', ...guard, '--as', 'day'],
    ['stops:pin', ...picked(read, oldFile)], ['plan:pin', '--as', 'unknown'],
    ['plan:day1', '--as', 'feature', '--as', 'day'],
  ]) {
    const result = set(ref, ...args, '--note', 'Wrong');
    assert.notEqual(result.status, 0, JSON.stringify(args));
    assert.deepEqual([read(config), read(oldFile)], before);
  }
  assert.equal(set('plan:day1', '--note', 'Day').status, 0);
  assert.equal(JSON.parse(read(config)).plan.days[0].note, 'Day');
});

test('a refused removal keeps the original pick on its retry command', (t) => {
  const marker = pin('pin', 'Pier');
  marker.properties.asked = true;
  const { read, set, write } = site(t, [layer(collection(marker))]);
  const guard = picked(read);
  const refused = set('stops:pin', ...guard, '--remove');
  assert.equal(refused.status, 2, refused.stderr);
  const next = JSON.parse(refused.stdout).next.split(' ');
  assert.deepEqual(next, ['uw', 'set', '.', 'stops:pin', ...guard, '--unset', 'asked', '--remove']);
  write(config, { version: 2, layers: [layer(collection(pin('pin', 'Replacement')))] });
  const changed = read(config);
  const retry = set(...next.slice(3));
  assert.equal(retry.status, 2);
  assert.match(retry.stderr, /reselect/i);
  assert.equal(read(config), changed);
});

test('set checks raw UTF-8 bytes but accepts a BOM, and leaves other files alone on failure', (t) => {
  const { dir, read, set } = site(t, [layer(oldFile)]);
  for (const file of [config, oldFile]) fs.writeFileSync(path.join(dir, file), '\uFEFF' + read(file) + '\r\n');
  const guard = picked(read, oldFile);
  const changed = set('stops:pin', ...guard, '--name', 'Café');
  assert.equal(changed.status, 0, changed.stderr);
  const current = read(oldFile);
  assert.equal(JSON.parse(current).features[0].properties.name, 'Café');
  const before = read(config);
  const again = picked(read, oldFile);
  fs.writeFileSync(path.join(dir, oldFile), current + '\n');
  const stale = set('stops:pin', ...again, '--remove');
  assert.equal(stale.status, 2, stale.stderr);
  assert.equal(read(config), before);
  assert.equal(read(oldFile), current + '\n');
  assert.equal(fs.existsSync(path.join(dir, '.gitignore')), false);
});

test('a config replaced between opening the site and acquiring the write lock cannot redirect a picked edit', async (t) => {
  const { run } = await import('../skills/interactive-map/scripts/lib/cmd-set.mjs');
  const { dir, read, write } = site(t, [layer(oldFile)]);
  const guard = picked(read, oldFile);
  const file = 'data/redirect.geojson';
  const original = read(oldFile);
  write(file, JSON.parse(original));
  const open = fs.openSync;
  let changed;
  t.mock.method(fs, 'openSync', function (name, flags, ...rest) {
    if (!changed && flags === 'wx' && path.basename(name) === 'write.lock') {
      write(config, { version: 2, layers: [layer(file)] });
      changed = read(config);
    }
    return open(name, flags, ...rest);
  });
  await assert.rejects(run([dir, 'stops:pin', ...guard, '--name', 'Lamp']), /reselect/i);
  assert.ok(changed);
  assert.equal(read(config), changed);
  assert.equal(read(file), original);
  assert.equal(read(oldFile), original);
});
