// The card comes first: a map turn posts its preview card right after `uw new` writes the site, before any lookup, so
// a slow lookup can cost the map content but never its card (a "3 days in Lisbon" turn ended while `uw stay` still ran,
// before the step that posted the card, and told the person to open a map no card showed). The last step only
// refreshes what the card shows. Offline: nothing here reaches the network.
// Run: node --test tests/card-first.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(HERE, '..', 'skills', 'interactive-map');
const UW = path.join(SKILL, 'scripts', 'uw.mjs');
const { cardCommand } = await import(pathToFileURL(path.join(SKILL, 'scripts', 'lib', 'cmd-site.mjs')).href);
const { unplacedSightsAdvice } = await import(pathToFileURL(path.join(SKILL, 'scripts', 'lib', 'cmd-handoff.mjs')).href);
const flat = (f) => fs.readFileSync(path.join(SKILL, f), 'utf8').replace(/\s+/g, ' ');
const OPEN = '(cd <site> && instafy preview open --title "<title>" --serve-cmd "uw host . --port {port}" --shared-location --start --json)';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-card-'));
const servers = [];
after(() => {
  for (const p of servers) if (p.exitCode === null) p.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('SKILL.md: the card right after `uw new`, before any lookup; step 9 only refreshes it', () => {
  const md = flat('SKILL.md');
  const step3 = md.indexOf('3. `uw new sites/<slug>');
  const open = md.indexOf(OPEN);
  const step4 = md.indexOf('4. `uw add-point <site>');
  assert.ok(step3 > 0 && open > step3 && open < step4, `the card command is in step 3 (${step3} < ${open} < ${step4})`);
  assert.equal(md.indexOf(OPEN, open + 1), -1, 'one card command');
  assert.match(md.slice(open, step4), /If `--shared-location` is unknown, retry without that flag only/);
  // every lookup comes after it (step 2's geocode gives the centre `uw new` needs)
  for (const cmd of ['uw add-point <site>', 'uw places <site>', 'uw enrich <site>', 'uw question <site>']) {
    assert.ok(md.indexOf(cmd) > open, `${cmd} after the card`);
  }
  assert.match(md.slice(step3, step4), /before any lookup \(a slow one costs content, never the card\)/);
  // step 9: the check refreshes the card's picture (open views follow the saved change by themselves: no reload step).
  // The check pictures only its desktop size, so a phone-only check (--phone) leaves the card on the empty map step 3
  // posted
  const step9 = md.indexOf('9. `instafy preview check --port <port>` (the JSON');
  assert.ok(step9 > step4, 'step 9 checks the page');
  assert.match(md.slice(step9, step9 + 260), /refreshes the card's picture\): fix every error it lists; open the PNGs it names/);
  assert.doesNotMatch(md, /instafy preview check[^.]*--phone/);
  assert.doesNotMatch(md, /Open it from the card|open it from the card/);
});

test('itinerary.md: a trip posts its card right after `uw new` too, before the stations, stays and the team job', () => {
  const md = flat('reference/itinerary.md');
  const created = md.indexOf('`uw new sites/<slug> --title "<Country> by train"');
  const card = md.indexOf('Then its card at once (SKILL.md step 3), before any lookup');
  // the stations and stays of several stops come after it, in their own file
  assert.ok(created > 0 && card > created && card < md.indexOf('Next, two or more places: steps 2-6 in `reference/several-stops.md`'), 'the card is step 1');
  assert.ok(flat('reference/several-stops.md').indexOf('**2. One station per stop**') > 0);
  assert.ok(md.indexOf('the card (step 3), step 9 and the turn clock stay') > 0);
  // step 6 and the team job refresh it, they never post it
  assert.match(flat('reference/several-stops.md'), /Then SKILL\.md step 9 \(the card's picture is refreshed\), before Phase B/);
  assert.doesNotMatch(md, /Then preview \(SKILL\.md step 9\)|Open the preview while it runs/);
  // a later change to a trip refreshes the card too
  assert.match(md, /## Later changes to a trip [^#]*?then `uw validate`, SKILL\.md step 9, the reply\./);
});

// A trip turn replied after three minutes with one sight in three days and "I'm sending the browser to gather two more
// sights", and no browser step followed. Phase B's sights are this turn's own: read with `uw cite`, never handed on.
test('itinerary.md Phase B: sights come from `uw cite` in this turn, never from a browser card', () => {
  const md = flat('reference/itinerary.md');
  const phaseB = md.slice(md.indexOf('## Phase B'), md.indexOf('1. **Sights with sources'));
  assert.match(phaseB, /add sights rather than reply\. Sights come from `uw cite` in this turn, never from a browser card\./);
});

// A "3 days in Seville" turn put three sight lookups and `uw plan` in one command, twice. A slow lookup outlasted the
// command, so the sights after it and the plan never ran: one sight, no Plan tab, and a reply with minutes left. Its
// command tool answered a lookup still running with a session and no exit code, which is an answer but not the end:
// the plan waits for each lookup's exit code, and a lookup still running is waited on, never started again.
test('itinerary.md Phase B: one `uw add-point` per command, then the plan once each has finished, with the sights that landed', () => {
  const md = flat('reference/itinerary.md');
  const step1 = md.slice(md.indexOf('1. **Sights with sources'), md.indexOf('2. **Train times**'));
  assert.match(step1, /Then each sight in a command of its own, one `uw add-point` per command \(chained, one slow lookup held back the sights after it and the plan\):/);
  assert.match(step1, /Once each has finished \(an exit code, not still running: wait on one that is, never start it again; `uw plan` and `uw validate` name any still running\), `uw plan … --sights sights,food,daytrips` with the sights that landed \(the layers that exist; one not found stays out, in the reply's unverified line\)/);
  assert.doesNotMatch(step1, /has answered/);
  // the example is one lookup: no second one and no plan in its block
  const open = step1.indexOf('```'), block = step1.slice(open, step1.indexOf('```', open + 3));
  assert.equal((block.match(/uw add-point/g) || []).length, 1, block);
  assert.doesNotMatch(block, /uw plan|&&|;\s*uw /);
  // a team's unplaced sights are run the same way, in the guide and in the report the model acts on
  assert.match(md, /come with their exact commands: run them, one per command \(then, once each has finished, `uw plan …` again\), before the reply/);
  const advice = unplacedSightsAdvice(2);
  assert.match(advice, /^2 sourced sight\(s\) are not on the map because the place lookup was unavailable\. Wait a minute, then run each in a command of its own, and once each has finished \(an exit code, not still running\) uw plan … again, before replying when the turn clock allows/);
  assert.doesNotMatch(advice, /run these/);
});

test('uw new names the card command as the next step, served from the site\'s own folder, before the trip or option steps', () => {
  const r = spawnSync(process.execPath, [UW, 'new', 'lx', '--asked', '', '--title', 'Lisbon in 3 days', '--center', '-9.1393,38.7107', '--zoom', '13', '--expect', 'Lisbon:3'],
    { cwd: tmp, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  const card = lines.findIndex((l) => l === 'Next, at once: its card: (cd lx && instafy preview open --title "Lisbon in 3 days" --serve-cmd "uw host . --port {port}" --shared-location --start --json)');
  const trip = lines.findIndex((l) => l.startsWith('Then: a trip (Lisbon (3 nights))'));
  assert.ok(card > 0 && trip > card, r.stdout);
  assert.match(r.stdout, /--shared-location as unknown, retry the card command without that flag only/);
  const plain = spawnSync(process.execPath, [UW, 'new', 'cafes', '--asked', '', '--title', 'Cafés', '--center', '-9.1393,38.7107'], { cwd: tmp, encoding: 'utf8' });
  assert.match(plain.stdout, /Next, at once: its card: \(cd cafes && instafy preview open --title "Cafés" --serve-cmd "uw host \. --port \{port\}" .*\)\nThen \(SKILL\.md procedure step 4\): uw add-point cafes/);
});

test('cardCommand: the title and the site\'s path stay one word each for the shell', () => {
  assert.equal(cardCommand("Lisbon's best", 'sites/lisbon'), `(cd sites/lisbon && instafy preview open --title "Lisbon's best" --serve-cmd "uw host . --port {port}" --shared-location --start --json)`);
  assert.equal(cardCommand('Under $600 "deals"', 'sites/deals'), `(cd sites/deals && instafy preview open --title 'Under $600 "deals"' --serve-cmd "uw host . --port {port}" --shared-location --start --json)`);
  // a site made in the folder the command runs in is served from there
  assert.equal(cardCommand("It's $5"), `instafy preview open --title 'It'\\''s $5' --serve-cmd "uw host . --port {port}" --shared-location --start --json`);
  assert.equal(cardCommand('Cafés', 'sites/my cafés'), `(cd 'sites/my cafés' && instafy preview open --title "Cafés" --serve-cmd "uw host . --port {port}" --shared-location --start --json)`);
});

// A "3 days in Seville" turn ran `uw new sites/seville-3-days … && instafy preview open … --serve-cmd "uw host . --port
// {port}"` as one command from the space's folder (step 3 said "from the site's folder"): `.` was the whole space, and
// its card opened a list of the space's files (sites/, AGENTS.md, CLAUDE.md …), which the check passed as the page.
// `instafy preview open` takes the folder it runs in for the card's site: where the site starts again after a sleep,
// and whose changes take the card's picture again (with the space's folder, a page another chat built retook the map's
// picture). The card's command goes into the site's folder and serves it from there, so the same chained command, run
// from the space's folder, gives the card the map's own folder; and a folder with no index.html answers 404 (which
// `instafy preview check` reports as a problem), never a list of its files.
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
/** `--serve-cmd` as argv, split the way `instafy preview open` splits it (words; '…' kept whole) */
const words = (cmd) => [...cmd.matchAll(/'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2]);
/** run a serve command (with `uw` this pack's) from `cwd` on a free port, as `instafy preview open --start` does;
 *  resolves once it answers */
async function serve(cmd, cwd) {
  const port = await freePort();
  const [prog, ...args] = words(cmd.replace('{port}', String(port)));
  assert.equal(prog, 'uw');
  const env = { ...process.env, UW_NO_CACHE: '1' };
  for (const k of ['INSTAFY_CACHE_DIR', 'INSTAFY_WORKSPACE_DIR', 'WORKSPACE_DIR']) delete env[k];
  const p = spawn(process.execPath, [UW, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  servers.push(p);
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${port}/`, { method: 'HEAD' }); return { port, stop: () => p.kill('SIGTERM'), log: () => log }; } catch { /* not up yet */ }
    if (p.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${cmd} did not answer: ${log}`);
}
const get = async (port, p) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { redirect: 'manual' }); return { status: r.status, type: r.headers.get('content-type') || '', body: await r.text() }; };
/** a PATH with this pack's `uw`, and an `instafy` whose `preview open` only writes down the folder it ran in and its
 *  --serve-cmd (to $CARD_LOG), as the real one records them for the card */
function fakeTools() {
  const bin = fs.mkdtempSync(path.join(tmp, 'bin-'));
  fs.writeFileSync(path.join(bin, 'uw'), `#!/bin/sh\nexec '${process.execPath}' '${UW}' "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'instafy'), `#!${process.execPath}
const a = process.argv.slice(2);
if (a[0] !== 'preview' || a[1] !== 'open') process.exit(64);
require('node:fs').writeFileSync(process.env.CARD_LOG, JSON.stringify({ cwd: process.cwd(), serveCmd: a[a.indexOf('--serve-cmd') + 1], start: a.includes('--start'), sharedLocation: a.includes('--shared-location') }));
`, { mode: 0o755 });
  return bin;
}

test('the card\'s command, chained after `uw new` from the space\'s folder, serves the map from its own folder; the space\'s folder answers 404, never a list of its files', async () => {
  const space = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'space-')));
  for (const f of ['AGENTS.md', 'AGENTS.py', 'CLAUDE.md', 'INSTAFY.md']) fs.writeFileSync(path.join(space, f), `${f}\n`);
  fs.mkdirSync(path.join(space, 'sites', 'other-page'), { recursive: true });
  fs.writeFileSync(path.join(space, 'sites', 'other-page', 'notes.txt'), 'another chat\'s page\n');
  // what `uw new` names as the next step
  const made = spawnSync(process.execPath, [UW, 'new', 'sites/seville', '--asked', '', '--title', 'Three days in Seville', '--center', '-5.99534,37.38863', '--zoom', '13', '--expect', 'Seville:3'],
    { cwd: space, encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const next = made.stdout.split('\n').find((l) => l.startsWith('Next, at once: its card: '))?.slice('Next, at once: its card: '.length);
  assert.equal(next, '(cd sites/seville && instafy preview open --title "Three days in Seville" --serve-cmd "uw host . --port {port}" --shared-location --start --json)', made.stdout);

  // the turn's own chained command, from the space's folder, through a shell: the card's folder is the map's
  const bin = fakeTools(), log = path.join(tmp, 'card.json');
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, CARD_LOG: log, UW_NO_CACHE: '1' };
  const chained = `uw new sites/lisbon --title "Lisbon in 3 days" --center -9.1393,38.7107 --zoom 13 --expect Lisbon:3 --asked "" && ${cardCommand('Lisbon in 3 days', 'sites/lisbon')}`;
  const ran = spawnSync('/bin/sh', ['-c', chained], { cwd: space, env, encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stdout + ran.stderr);
  const card = JSON.parse(fs.readFileSync(log, 'utf8'));
  assert.equal(path.relative(space, card.cwd), path.join('sites', 'lisbon'), 'the card\'s site is the map\'s own folder, not the space');
  assert.equal(card.serveCmd, 'uw host . --port {port}');
  assert.equal(card.start, true);
  assert.equal(card.sharedLocation, true);

  // the serve command, from the folder the card ran in: the map, and nothing outside its folder
  const map = await serve(card.serveCmd, card.cwd);
  const page = await get(map.port, '/');
  assert.equal(page.status, 200);
  assert.match(page.type, /^text\/html/);
  assert.equal(page.body, fs.readFileSync(path.join(space, 'sites', 'lisbon', 'index.html'), 'utf8'));
  assert.equal(JSON.parse((await get(map.port, '/map.config.json')).body).title, 'Lisbon in 3 days');
  for (const p of ['/AGENTS.md', '/sites/other-page/notes.txt', '/..%2FAGENTS.md', '/../AGENTS.md']) assert.ok([403, 404].includes((await get(map.port, p)).status), p);
  map.stop();

  // the same serve command from the space's folder is refused: it would put every file of the space on the web
  // (AGENTS.md, every chat's files), under a card nobody sees. The refusal names the maps' own folders, and nothing
  // answers on its port, with --detach too
  for (const extra of [[], ['--detach']]) {
    const port = await freePort();
    const whole = spawnSync(process.execPath, [UW, 'host', '.', '--port', String(port), ...extra], { cwd: space, encoding: 'utf8', timeout: 20000, env: { ...process.env, UW_NO_CACHE: '1' } });
    assert.equal(whole.status, 2, `${extra}: ${whole.stdout}${whole.stderr}`);
    // two maps (another chat's too): which one the card is for is the turn's own folder, never the first one listed
    assert.equal(whole.stderr.trim(), 'error: . holds no map (map.config.json) or bound site (bound.json), so uw host would put every file in it on the web. '
      + 'The maps\' own folders: sites/lisbon, sites/seville. Serve the one the card is for (the folder uw new made), from its folder: (cd <its folder> && instafy preview open --title "<title>" --serve-cmd "uw host . --port {port}" --shared-location --start --json), or uw host <its folder> --detach.');
    assert.equal(await fetch(`http://127.0.0.1:${port}/AGENTS.md`).then(() => true, () => false), false, 'nothing answers');
  }
  // one map below: its own command
  const one = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'space-one-')));
  fs.writeFileSync(path.join(one, 'AGENTS.md'), 'AGENTS.md\n');
  assert.equal(spawnSync(process.execPath, [UW, 'new', 'sites/porto', '--asked', '', '--title', 'Porto', '--center', '-8.6291,41.1579', '--zoom', '13'], { cwd: one, encoding: 'utf8' }).status, 0);
  const single = spawnSync(process.execPath, [UW, 'host', '.', '--port', String(await freePort())], { cwd: one, encoding: 'utf8', timeout: 20000, env: { ...process.env, UW_NO_CACHE: '1' } });
  assert.equal(single.status, 2, single.stdout + single.stderr);
  assert.match(single.stderr, /The map's own folder: sites\/porto\. Serve that one, from its folder: \(cd sites\/porto && instafy preview open --title "<title>" --serve-cmd "uw host \. --port \{port\}" --shared-location --start --json\), or uw host sites\/porto --detach\.$/m);
  // a folder of sites serves its sites and nothing else of it: each site at its own folder; the folder itself, its
  // files and its other folders (another chat's page) are no page
  const gallery = await serve('uw host . --port {port}', path.join(space, 'sites'));
  assert.equal((await get(gallery.port, '/seville/')).status, 200);
  assert.equal(JSON.parse((await get(gallery.port, '/lisbon/map.config.json')).body).title, 'Lisbon in 3 days');
  for (const p of ['/', '/other-page/notes.txt', '/other-page/', '/sites/seville/', '/%2E%2E/AGENTS.md', '/seville%2F..%2F..%2FAGENTS.md']) assert.equal((await get(gallery.port, p)).status, 404, p);
  assert.match(gallery.log(), /a folder of sites: only its sites are served \(\/lisbon\/, \/seville\/\), nothing else of the folder/);
  gallery.stop();
  // the same for a space's top folder with a map right inside it: the map, never AGENTS.md or another chat's files
  fs.renameSync(path.join(space, 'sites', 'seville'), path.join(space, 'seville'));
  const top = await serve('uw host . --port {port}', space);
  assert.equal((await get(top.port, '/seville/')).status, 200);
  for (const p of ['/AGENTS.md', '/CLAUDE.md', '/sites/other-page/notes.txt', '/sites/lisbon/', '/']) assert.equal((await get(top.port, p)).status, 404, p);
  top.stop();
  fs.renameSync(path.join(space, 'seville'), path.join(space, 'sites', 'seville'));

  // `uw serve` is the same server: a folder is its index.html or a 404, and it says so when it starts on one
  const plain = await serve('uw serve . --port {port}', space);
  assert.equal((await get(plain.port, '/')).status, 404);
  assert.equal((await get(plain.port, '/sites/seville/')).status, 200);
  assert.match(plain.log(), /warning: \. has no index\.html: its address answers 404/);
  assert.doesNotMatch(plain.log(), /listing/);
  plain.stop();
});

// A trip's map sat right in the space's own folder, among the person's files, where no other page is: the skill's steps
// said `uw new <site>` and nothing said where, so one turn put it under sites/ and the next at the space's top. The
// steps now name sites/<slug>, and in a space `uw new` refuses a new map right in the space's own folder.
test('a new map\'s folder goes under sites/, like every page: the steps say so, and uw new in a space refuses its top folder', () => {
  assert.match(flat('SKILL.md'), /3\. `uw new sites\/<slug> --title "…" --ask "<ask>" --asked "<places named, not the city>" --center <lng,lat> --zoom 13` \(`<site>` below\), then its card at once/);
  assert.match(flat('reference/itinerary.md'), /`uw new sites\/<slug> --title "<Country> by train" [^`]*` \(its folder under `sites\/`, as every page's, is `<site>` below;/);
  for (const f of ['SKILL.md', 'reference/itinerary.md', 'reference/several-stops.md', 'reference/recipes.md']) assert.doesNotMatch(flat(f), /uw new <site>/, f);

  const space = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'space-top-')));
  fs.mkdirSync(path.join(space, '.instafy', '.git'), { recursive: true });
  fs.writeFileSync(path.join(space, '.instafy', '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(space, 'AGENTS.md'), 'AGENTS.md\n');
  const uw = (args, cwd = space) => spawnSync(process.execPath, [UW, ...args], { cwd, encoding: 'utf8', env: { ...process.env, UW_NO_CACHE: '1' } });
  const opts = ['--title', '3 days in Seville', '--center', '-5.99534,37.38863', '--zoom', '13', '--expect', 'Seville:3'];
  // right in the space's own folder, as the turn ran it (chained with its card): refused, naming where it goes, and
  // nothing is made, so the card's `cd` stops too
  const top = uw(['new', 'seville-3-days', '--asked', '', ...opts]);
  assert.equal(top.status, 2, top.stdout + top.stderr);
  assert.equal(top.stderr.trim(), 'error: "seville-3-days" would put the map right in the space\'s own folder, among its other files: a map\'s folder goes under sites/, as every page\'s does. Make it there: uw new sites/seville-3-days (the same options), then its card from that folder.');
  assert.equal(fs.existsSync(path.join(space, 'seville-3-days')), false);
  // the space's own folder as the map: refused the same way, and none of the person's files is touched
  const here = uw(['new', '.', '--asked', '', ...opts, '--force']);
  assert.equal(here.status, 2, here.stdout + here.stderr);
  assert.match(here.stderr, /Make it there: uw new sites\/<slug> \(the same options\)/);
  assert.deepEqual(fs.readdirSync(space).sort(), ['.instafy', 'AGENTS.md']);
  // under sites/: made, and its card runs from its own folder
  const made = uw(['new', 'sites/seville-3-days', '--asked', '', ...opts, '--json']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  const json = JSON.parse(made.stdout);
  assert.equal(json.dir, path.join(space, 'sites', 'seville-3-days'));
  assert.match(json.next[0], /^Next, at once: its card: \(cd sites\/seville-3-days && instafy preview open /);
  // a map made before right in the space's own folder stays where it is: it can still be started over there
  fs.cpSync(path.join(space, 'sites', 'seville-3-days'), path.join(space, 'old-map'), { recursive: true });
  const old = uw(['new', 'old-map', '--asked', '', ...opts, '--force']);
  assert.equal(old.status, 0, old.stdout + old.stderr);
  // outside a space nothing changes: a map's folder can be anywhere
  const elsewhere = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'plain-')));
  assert.equal(uw(['new', 'trip', '--asked', '', ...opts], elsewhere).status, 0);
});

// A trip's reply ended "The plan is available in the Studio preview.": a pointer to the card, which shows right under
// the reply, in words the person never uses. The pack's reply rules leave it out.
test('the reply never points to the card ("available in the Studio preview")', () => {
  assert.match(flat('SKILL.md'), /\*\*Phase C: reply\*\* [^#]*; never where the map is \("in the Studio preview": its card is under the reply\)\./);
  assert.match(flat('reference/itinerary.md'), /Never in the reply: [^#]*where the map is \("available in the Studio preview": its card shows under the reply\)\./);
});
