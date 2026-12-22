// The map agent selects the subject. Search supplies evidence without editing a stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { candidates } from '../skills/interactive-map/scripts/lib/cmd-gallery.mjs';

const info = {
  mime: 'image/jpeg',
  thumburl: 'https://thumb.wikimedia.org/example.jpg?size=800',
  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Bridge.jpg',
  extmetadata: {
    Artist: { value: '<a href="/wiki/User:Example">A. Example</a>' },
    LicenseShortName: { value: 'CC BY-SA 4.0' },
    ImageDescription: { value: '<p>Bridge &amp; river</p>' },
  },
};
const file = (fields = {}, meta = {}) => ({ title: 'File:Bridge.jpg', imageinfo: [{
  ...info, ...fields, extmetadata: { ...info.extmetadata, ...meta },
}] });
const search = (...pages) => candidates({ query: { pages } });

test('gallery preserves source URLs, plain-text attribution and subject evidence for the planner', () => {
  assert.deepEqual(search(file(), file()), [{
    title: 'Bridge.jpg', description: 'Bridge & river', credit: 'A. Example · CC BY-SA 4.0',
    url: info.thumburl, page: info.descriptionurl,
  }]);
  assert.equal(search(file({}, { Attribution: { value: 'Specific credit' } }))[0].credit, 'Specific credit · CC BY-SA 4.0');
  assert.equal(search(file({}, { LicenseShortName: { value: 'CC0' } }))[0].credit, 'A. Example · CC0');
  assert.deepEqual(candidates({ batchcomplete: true }), []);
});

test('gallery skips PDFs, restricted or uncredited works, unusable credits and foreign URLs', () => {
  assert.deepEqual(search({}, file({ mime: 'application/pdf' }),
    file({}, { Restrictions: { value: 'personality' } }), file({}, { Artist: null }),
    file({}, { LicenseShortName: null }), file({}, { LicenseShortName: { value: 'Unknown' } }),
    file({}, { Artist: { value: 'a'.repeat(181) } }),
    file({ thumburl: 'https://thumb.wikimedia.org.example.org/t.jpg' }),
    file({ descriptionurl: 'http://commons.wikimedia.org/page' })), []);
});

test('uw gallery sends only the public query, caches success, skips a busy service and leaves the map alone', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-gallery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = JSON.stringify({ title: 'Private itinerary', version: 2 });
  const point = JSON.stringify({ name: 'Private place' });
  fs.writeFileSync(path.join(dir, 'map.config.json'), config);
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data', 'place.geojson'), point);
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async url => {
    const u = new URL(url);
    if (u.origin !== 'https://commons.wikimedia.org' || u.pathname !== '/w/api.php' ||
        u.searchParams.get('gsrsearch') !== 'Bridge & River filetype:bitmap' ||
        !u.searchParams.get('iiextmetadatafilter').includes('Restrictions') ||
        u.href.includes('Private')) throw Error('unexpected search');
    if (!process.env.ANSWER) throw Error('unexpected network request');
    return Response.json(JSON.parse(process.env.ANSWER));
  };`);
  const run = answer => spawnSync(process.execPath, ['--import', mock,
    path.resolve(import.meta.dirname, '../skills/interactive-map/scripts/uw.mjs'),
    'gallery', dir, '--query', 'Bridge & River', '--json'], {
    env: { ...process.env, UW_CACHE: path.join(dir, 'cache'), UW_NO_CACHE: '', ANSWER: JSON.stringify(answer) },
    encoding: 'utf8',
  });
  const busy = run({ error: { code: 'cirrussearch-too-busy-error' } });
  assert.equal(busy.status, 4, busy.stderr);
  const result = run({ query: { pages: [file()] } });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).candidates, search(file()));
  const cached = run(null);
  assert.equal(cached.status, 0, cached.stderr);
  assert.equal(cached.stdout, result.stdout);
  assert.equal(fs.readFileSync(path.join(dir, 'map.config.json'), 'utf8'), config);
  assert.equal(fs.readFileSync(path.join(dir, 'data', 'place.geojson'), 'utf8'), point);
});
