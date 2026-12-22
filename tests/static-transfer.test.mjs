import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createStaticServer, listen } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

test('static maps compress text, revalidate edited files and keep range offsets intact', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-transfer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const data = Buffer.from('Hello map!'.repeat(500));
  for (const ext of ['geojson', 'js', 'mjs', 'css', 'json', 'webp']) fs.writeFileSync(path.join(dir, 'site.' + ext), data);
  fs.writeFileSync(path.join(dir, 'small.js'), 'hello');
  const server = createStaticServer(dir);
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  // http exposes the bytes on the wire, while fetch automatically decompresses them.
  const get = (headers = {}, file = 'site.geojson', method = 'GET') => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: '/' + file, method, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk)).on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject).end();
  });
  const gzip = { 'accept-encoding': 'br, gzip;q=0.8' };
  for (const ext of ['geojson', 'js', 'mjs', 'css', 'json']) {
    const r = await get(gzip, 'site.' + ext);
    assert.equal(r.headers['content-encoding'], 'gzip');
    assert.equal(r.headers.vary, 'Accept-Encoding');
    assert.ok(r.body.length < data.length);
    assert.deepEqual(gunzipSync(r.body), data);
  }
  const head = await get(gzip, 'site.js', 'HEAD');
  assert.equal(head.headers['content-encoding'], 'gzip');
  assert.equal(head.body.length, 0);
  assert.deepEqual((await get(gzip, 'site.webp')).body, data);
  assert.equal((await get(gzip, 'small.js')).headers['content-encoding'], undefined);
  const raw = await get({ 'accept-encoding': 'gzip;q=0, *' });
  assert.equal(raw.headers.vary, 'Accept-Encoding');
  assert.deepEqual(raw.body, data);
  const part = await get({ ...gzip, range: 'bytes=6-8' });
  assert.equal(part.status, 206);
  assert.equal(part.headers['content-encoding'], undefined);
  assert.equal(part.headers['content-length'], '3');
  assert.equal(part.headers['content-range'], 'bytes 6-8/' + data.length);
  assert.equal(part.body.toString(), 'map');
  assert.equal((await get({ ...gzip, range: 'bytes=9000-' })).status, 416);

  const cached = { ...gzip, 'if-none-match': raw.headers.etag };
  const reused = await get(cached);
  assert.equal(reused.status, 304);
  assert.equal(reused.body.length, 0);
  const file = path.join(dir, 'site.geojson');
  fs.writeFileSync(file, Buffer.alloc(data.length, 42));
  fs.utimesSync(file, 100, 100);
  const fresh = await get(cached);
  assert.equal(fresh.status, 200);
  assert.notEqual(fresh.headers.etag, raw.headers.etag);
  assert.deepEqual(gunzipSync(fresh.body), fs.readFileSync(file));
});
