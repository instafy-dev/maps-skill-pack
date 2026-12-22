import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..');
const sync = 'scripts/design-tokens.mjs';
const pin = 'scripts/instafy-tokens.json';
const css = 'skills/interactive-map/starter/engine/engine.css';

test('the default theme matches the Instafy export without needing the Studio checkout', () => {
  execFileSync(process.execPath, [sync, '--check'], { cwd: repo });
});

test('a new export refreshes both dark modes and preserves waymarks, overrides and the neutral preset', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-tokens-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  for (const file of [sync, pin, css]) {
    fs.mkdirSync(path.join(cwd, path.dirname(file)), { recursive: true });
    fs.copyFileSync(path.join(repo, file), path.join(cwd, file));
  }
  const read = file => fs.readFileSync(path.join(cwd, file), 'utf8');
  const data = JSON.parse(read(pin));
  const run = command => spawnSync(process.execPath, [sync, command], { cwd, encoding: 'utf8', input: JSON.stringify(data) });
  const original = read(css);
  const light = data.light.accent.toLowerCase(), dark = data.dark.accent.toLowerCase();
  data.light.accent = '#123456';
  data.dark.accent = '#ABCDEF';
  assert.match(run('--compare').stderr, /export changed/);
  assert.equal(read(css), original);
  assert.equal(run('--sync').status, 0);
  assert.equal(run('--compare').status, 0);
  const updated = read(css);
  assert.equal(updated.match(/--uw-accent-fill: #abcdef;/g).length, 2);
  assert.equal(updated.replaceAll('#abcdef', dark).replaceAll('#123456', light), original);
  data.light.accent = 'red; } body { display:none';
  assert.match(run('--sync').stderr, /invalid Instafy value/);
  assert.equal(read(css), updated);
  fs.writeFileSync(path.join(cwd, css), original);
  assert.match(run('--check').stderr, /styles are stale/);
  fs.writeFileSync(path.join(cwd, css), original.replace('instafy-tokens:light', 'instafy-tokens:dark'));
  assert.match(run('--check').stderr, /Expected light/);
});
