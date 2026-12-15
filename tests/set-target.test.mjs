// The same id on another layer or in an old file must never stand in for the selected feature.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  return { read, write, set };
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
