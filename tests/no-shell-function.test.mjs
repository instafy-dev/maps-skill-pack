// Each model command runs in a fresh shell. Managed and imported skills must each work without a shell function.
// Run: node --test tests/no-shell-function.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(REPO, 'skills', 'interactive-map');
const FUNCTION = /\buw\s*\(\s*\)\s*\{/;

test('SKILL.md, the recipes, the README and uw help define no uw() function', () => {
  const texts = {
    'SKILL.md': fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8'),
    'reference/recipes.md': fs.readFileSync(path.join(SKILL, 'reference', 'recipes.md'), 'utf8'),
    'README.md': fs.readFileSync(path.join(REPO, 'README.md'), 'utf8'),
    'uw help': execFileSync(process.execPath, [path.join(SKILL, 'scripts', 'uw.mjs'), 'help'], { encoding: 'utf8' }),
  };
  for (const [name, text] of Object.entries(texts)) assert.doesNotMatch(text, FUNCTION, `${name} still defines uw()`);
});

test('SKILL.md uses the managed command only when the runtime advertises it', () => {
  const md = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8');
  assert.match(md, /Use `uw <command>` if Instafy's note above lists `uw` on PATH/);
  assert.match(md, /`node <this skill's folder>\/scripts\/uw\.mjs <command>`/);
  const description = md.match(/^description: (.*)$/m)[1];
  assert.match(description, /\(uw new <dir> \.\.\.\)/);
  assert.doesNotMatch(description, /node \.agents/);
});

test('a full import creates, upgrades and validates a map in a CommonJS space with another uw on PATH', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'map space '));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cwd, 'package.json'), '{"type":"commonjs"}');
  const skill = path.join(cwd, '.agents/skills/interactive-map');
  fs.cpSync(SKILL, skill, { recursive: true });
  const md = fs.readFileSync(path.join(skill, 'SKILL.md'), 'utf8');
  const entry = md.match(/full import, run `node (\.agents\/skills\/interactive-map\/scripts\/uw\.mjs) <command>`/)?.[1];
  assert.ok(entry, 'the full import names its own CLI');
  const bin = path.join(cwd, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'uw'), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH };
  const site = 'sites/waterfront';
  const run = (cmd, ...args) => JSON.parse(execFileSync(process.execPath, [entry, cmd, site, ...args, '--json'], { cwd, env, encoding: 'utf8' }));
  const { next } = run('new', '--asked', '', '--title', 'Waterfront');
  assert.match(next[0], /--serve-cmd "uw host \. --port \{port\}"/);
  assert.ok(next[1].includes(`node ${entry}`));
  const dir = path.join(cwd, site);
  const custom = path.join(dir, 'custom.js');
  const behavior = 'export default function waterfront(uw) { uw.setTime(11); }\n';
  fs.writeFileSync(custom, behavior);
  const modules = ['activities.mjs', 'resume.js', 'selection.js'];
  for (const file of modules) fs.unlinkSync(path.join(dir, 'engine', file));
  const preview = run('upgrade', '--dry-run');
  assert.deepEqual(preview.added.sort(), modules);
  for (const file of modules) assert.ok(!fs.existsSync(path.join(dir, 'engine', file)));
  assert.deepEqual(run('upgrade').added.sort(), modules);
  for (const file of modules) {
    assert.deepEqual(fs.readFileSync(path.join(dir, 'engine', file)), fs.readFileSync(path.join(skill, 'starter/engine', file)));
  }
  assert.equal(fs.readFileSync(custom, 'utf8'), behavior);
  assert.equal(run('validate').ok, true);
});
