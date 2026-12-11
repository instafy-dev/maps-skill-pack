// What the person named got lost, and maps to share said wrong things. A trip map was made with no list of the places
// its message named, so the castle it named had no mark, and the day it described ("one day around the old town and
// the castle") was split over the first day and the last; the reply's days were not the Plan tab's. Another map kept its
// own city as a place the person named, its check never took the stop of that name for it, and an English name without
// the city's accent failed the compare. A slow lookup was started again under its id while the first ran. A hotel pin
// carried another hotel's English name and an id made from it, a cathedral pin the district of its address's street,
// and a two-city trip gave the second city's first day to an estimated ride of one pace for every line. Now:
//  - uw new always takes --asked (--asked "" when the message names none); a name that is one of the trip's stops is
//    dropped from it, and said; names compare with case and accents folded everywhere; a stop of that name counts as
//    that place, and pinning the stop drops it;
//  - uw plan --day keeps on one day the places the person described together, its text in their words; uw validate
//    warns while they sit on different days, and ends, pass or fail, with the plan's days as they stand;
//  - a second uw add-point for an id still being looked up is refused at once;
//  - a stay's English name, and the id made from it, come only from its own object;
//  - a pin's area is the district its point lies in;
//  - a ride with no timetable is an estimate given as a range from the rail distance; one that leaves the afternoon free
//    keeps the next city's day and says when it arrives; a leg links a timetable only from its stations' tags; each
//    base line gives its station's distance.
// Offline: the place search, Overpass and the walking router are a local mock in this file; every cache is off (no
// page is read).
// Run: node --test tests/named-days-and-pins.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NO_WIKIPEDIA } from './fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(HERE, '..', 'skills', 'interactive-map');
const UW = path.join(SKILL, 'scripts', 'uw.mjs');
const lib = (name) => import(pathToFileURL(path.join(SKILL, 'scripts', 'lib', name)).href);
const { haversine, foldName, slugify } = await lib('util.mjs');
const { sameName, sameNamed } = await lib('names.mjs');
const { daysAsTheyStand, buildPlan, legEstimate, describedDays, describedWhere, stopDaysReport } = await lib('cmd-plan.mjs');
const { pickDistrict } = await lib('district.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-named-days-'));

// ---------------------------------------------------------------------------
// The places, as OpenStreetMap has them (names, kinds and positions; the search's answer shape)
const PRAGUE = [14.421254, 50.087465], ARIA = [14.402666, 50.087143];
const SIGHTS = [
  { id: 'prague-castle', name: 'Prague Castle', at: [14.400523, 50.090811], page: 'https://www.hrad.cz/en/prague-castle-for-visitors', asked: true },
  { id: 'st-vitus', name: 'Saint Vitus Cathedral', at: [14.400571, 50.090864], page: 'https://www.katedralasvatehovita.cz/en/' },
  { id: 'old-town-square', name: 'Old Town Square', at: [14.420971, 50.087445], page: 'https://en.wikipedia.org/wiki/Old_Town_Square_(Prague)' },
  { id: 'charles-bridge', name: 'Charles Bridge', at: [14.413757, 50.086153], page: 'https://en.wikipedia.org/wiki/Charles_Bridge' },
  { id: 'national-theatre', name: 'National Theatre', at: [14.41357, 50.080864] },
  { id: 'petrin-tower', name: 'Petřín Lookout Tower', at: [14.39518, 50.08353], page: 'https://www.prague.example/petrin-tower' },
  { id: 'wallenstein-garden', name: 'Wallenstein Garden', at: [14.40528, 50.08934], page: 'https://www.prague.example/wallenstein-garden' },
  { id: 'wenceslas-square', name: 'Wenceslas Square', at: [14.42702, 50.08115], page: 'https://en.wikipedia.org/wiki/Wenceslas_Square' },
];
const GDANSK = [18.646638, 54.352025];
const SALZBURG = [13.044, 47.7995];
const BORDEAUX = [-0.580036, 44.841225], BORDEAUX_STATION = [-0.55565, 44.825523], BORDEAUX_STAY = [-0.579648, 44.841957];
const TOULOUSE = [1.444243, 43.604464], TOULOUSE_STATION = [1.45421, 43.611431], TOULOUSE_STAY = [1.444014, 43.603531];
const feat = (c, [osm_type, osm_id, osm_key, osm_value], name, more = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c },
  properties: { osm_type, osm_id, osm_key, osm_value, name, ...more } });
const inPrague = (en, district) => ({ city: en ? 'Prague' : 'Praha', district, country: en ? 'Czechia' : 'Česko', countrycode: 'CZ' });
// a query the search holds until the test lets it answer (a lookup that hangs): it then finds nothing
const HELD = 'Held Tower, Prague';
let heldSeen, letGo, askedHeld, heldAsked = 0;

/** What the place search answers: `q` the query, `en` an English-names search, `tags` its kind filter. */
function answer(q, en, tags) {
  const lodging = tags.includes('tourism:hotel');
  // two hotels a few steps apart in an old town; the English search for the first lists the second first
  if (lodging && q === 'Hotel Goldgasse') return en ? [feat([13.0453, 47.7999], ['N', 268243716, 'tourism', 'hotel'], 'Hotel am Dom', { city: 'Salzburg', country: 'Austria' })] : [];
  if (lodging && q === 'Hotel am Dom') return [feat([13.0453, 47.7999], ['N', 268243716, 'tourism', 'hotel'], en ? 'Cathedral Square Hotel' : 'Hotel am Dom', { city: 'Salzburg', country: 'Austria' })];
  if (tags.length) return [];
  return {
    // a cathedral inside a castle: its address is filed under a street of the district next to it
    'Saint Vitus Cathedral, Prague': [feat([14.400571, 50.090864], ['W', 1568419039, 'amenity', 'place_of_worship'], en ? 'St. Vitus Cathedral' : 'Katedrála svatého Víta',
      inPrague(en, en ? 'Lesser Town' : 'Malá Strana'))],
    'Old Town Square, Prague': [feat([14.420971, 50.087445], ['R', 2362716, 'place', 'square'], en ? 'Old Town Square' : 'Staroměstské náměstí', inPrague(en, 'Josefov'))],
    'Charles Bridge, Prague': [feat([14.413757, 50.086153], ['W', 93480389, 'highway', 'pedestrian'], en ? 'Charles Bridge' : 'Karlův most', inPrague(en, en ? 'Old Town' : 'Staré Město'))],
    'Long Market, Gdańsk': [feat([18.653, 54.3485], ['W', 4400001, 'place', 'square'], en ? 'Long Market' : 'Długi Targ', { city: 'Gdańsk', country: en ? 'Poland' : 'Polska', countrycode: 'PL' })],
    // a museum whose point no district-like area is mapped around (only the city's)
    'National Museum, Prague': [feat([14.43125, 50.07913], ['W', 4400002, 'tourism', 'museum'], en ? 'National Museum' : 'Národní muzeum', inPrague(en, en ? 'New Town' : 'Nové Město'))],
  }[q] || [];
}
// the districts OpenStreetMap maps around a point (an Overpass is_in lookup), by the point
function areasAt(lat, lon) {
  const city = { tags: { name: 'Praha', 'name:en': 'Prague', boundary: 'administrative', admin_level: '8' } };
  const one = { tags: { name: 'Praha 1', boundary: 'administrative', admin_level: '9' } };
  const near = (c) => haversine([lon, lat], c) < 30;
  if (near([14.400571, 50.090864])) return [city, one, { tags: { name: 'Hradčany', boundary: 'administrative', admin_level: '10', place: 'quarter' } }];
  if (near([14.420971, 50.087445])) return [city, one, { tags: { name: 'Staré Město', 'name:en': 'Old Town', boundary: 'administrative', admin_level: '10', place: 'quarter' } }];
  if (near([14.413757, 50.086153])) return [city, one, { tags: { name: 'Staré Město', boundary: 'administrative', admin_level: '10', place: 'quarter' } }];
  if (near([14.43125, 50.07913])) return [city];
  return [];
}
// the stations' tags OpenStreetMap keeps (an Overpass lookup by id): the first one's operator and its site
const OSM_TAGS = { 'node/5615156624': { railway: 'station', name: 'Bordeaux-Saint-Jean', operator: 'Rail Operator', 'operator:website': 'https://rail.example/timetables' },
  'node/6132514816': { railway: 'station', name: 'Toulouse-Matabiau' } };
// a station whose tags a test sets (its website tag in OpenStreetMap's forms)
const SOME_STATION = {};
// named hotels around a point, for the reverse search that stands in while Overpass is busy
const REVERSE_HOTELS = [
  { type: 'W', id: 64205015, c: [13.0449, 47.7996], name: 'Hotel Goldgasse' },
  { type: 'N', id: 268243716, c: [13.0453, 47.7999], name: 'Hotel am Dom' },
];
let mock;
before(async () => {
  heldSeen = new Promise((r) => { askedHeld = r; });
  const held = new Promise((r) => { letGo = r; });
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    // Overpass busy
    if (u.pathname.startsWith('/busy/')) { req.on('data', () => {}); req.on('end', () => { res.statusCode = 504; res.end('<html>504 Gateway Timeout</html>'); }); return; }
    if (u.pathname === '/api/' || u.pathname === '/api') {
      const q = u.searchParams.get('q') || '';
      const send = () => res.end(JSON.stringify({ type: 'FeatureCollection', features: answer(q, u.searchParams.get('lang') === 'en', u.searchParams.getAll('osm_tag')) }));
      if (q === HELD) { heldAsked++; askedHeld(); held.then(send); } else send();
      return;
    }
    if (u.pathname === '/reverse') {
      const lon = Number(u.searchParams.get('lon')), lat = Number(u.searchParams.get('lat')), rKm = Number(u.searchParams.get('radius'));
      const tag = u.searchParams.get('osm_tag');
      const rows = tag === 'tourism:hotel' ? REVERSE_HOTELS.filter((h) => haversine([lon, lat], h.c) <= rKm * 1000) : [];
      res.end(JSON.stringify({ type: 'FeatureCollection', features: rows.map((h) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: h.c },
        properties: { osm_type: h.type, osm_id: h.id, osm_key: 'tourism', osm_value: 'hotel', name: h.name } })) }));
      return;
    }
    if (u.pathname.includes('/table/v1/')) {
      const pts = u.pathname.split('/').pop().split(';').map((p) => p.split(',').map(Number));
      const d = pts.map((p) => haversine(pts[0], p) * 1.2);
      res.end(JSON.stringify({ code: 'Ok', durations: [d.map((m) => m / 1.25)], distances: [d] }));
      return;
    }
    if (u.pathname.includes('interpreter')) {
      let body = ''; req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const q = decodeURIComponent(body.replace(/^data=/, '').replace(/\+/g, ' ')) + decodeURIComponent(u.searchParams.get('data') || '');
        const at = q.match(/is_in\((-?[\d.]+),(-?[\d.]+)\)/);
        let elements = [];
        if (at) elements = areasAt(Number(at[1]), Number(at[2])).map((a, i) => ({ type: 'area', id: 3600000000 + i, ...a }));
        else for (const m of q.matchAll(/\b(node|way|relation)\((\d+)\)/g)) {
          const tags = m[2] === '7000001' ? SOME_STATION : OSM_TAGS[`${m[1]}/${m[2]}`];
          if (tags) elements.push({ type: m[1], id: Number(m[2]), tags });
        }
        res.end(JSON.stringify({ elements }));
      });
      return;
    }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  mock = { server, url: `http://127.0.0.1:${server.address().port}` };
});
after(() => {
  letGo?.();
  mock?.server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A uw command; `env`: more of the environment (a busy Overpass). */
const uw = (args, { input = null, env: more = {} } = {}) => new Promise((resolve) => {
  const env = { ...process.env, ...NO_WIKIPEDIA, UW_CACHE: path.join(tmp, 'cache'), UW_PHOTON: mock.url, UW_OVERPASS: `${mock.url}/api/interpreter`, UW_OSRM: mock.url,
    UW_VALHALLA: mock.url, UW_NO_CACHE: '1', INSTAFY_LOOKUP_STATE: path.join(tmp, 'lookups.json'), UW_RETRY_PAUSE_MS: '0' };
  for (const k of ['UW_TURN_BUDGET', 'UW_TURN_GAP', 'UW_HANDOFF_STEP', 'UW_PLAN_DRAFT', 'INSTAFY_CACHE_DIR', 'INSTAFY_TURN_STARTED_AT', 'INSTAFY_TURN_DEADLINE', 'INSTAFY_TURN_CONTINUE_FILE', 'INSTAFY_STEP_TIMINGS_FILE', 'INSTAFY_JOB_DEADLINE', 'UW_RUN_ID']) delete env[k];
  Object.assign(env, more);
  const started = Date.now();
  const p = spawn(process.execPath, [UW, ...args], { cwd: tmp, env });
  let out = '', err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.stdin.end(input ?? '');
  const t = setTimeout(() => p.kill(), 120000);
  p.on('close', (code) => { clearTimeout(t); let json = null; if (args.includes('--json')) { try { json = JSON.parse(out); } catch {} } resolve({ code, out, err, json, ms: Date.now() - started }); });
});
const cfgOf = (site) => JSON.parse(fs.readFileSync(path.join(tmp, site, 'map.config.json'), 'utf8'));
const writeCfg = (site, cfg) => fs.writeFileSync(path.join(tmp, site, 'map.config.json'), JSON.stringify(cfg, null, 2));
const layerOf = (site, id) => { try { return JSON.parse(fs.readFileSync(path.join(tmp, site, 'data', `${id}.geojson`), 'utf8')).features; } catch { return []; } };
const ok = (r) => { assert.equal(r.code, 0, r.out + r.err); return r; };
const refsOf = (d) => d.items.filter((it) => it.ref?.layer === 'sights').map((it) => it.ref.id);
/** A place at a point, with its own page or none. */
const pinAt = (site, { id, name, at, page = null }, props = {}) => uw(['add-point', site, '--layer', props.layer || 'sights', '--at', at.join(','), '--name', name, '--id', id, '--props-file', '-'],
  { input: JSON.stringify({ ...(page ? { source_url: page, source: new URL(page).hostname.replace(/^www\./, '') } : {}), ...props, layer: undefined }) });

// ---------------------------------------------------------------------------
test('names compare with case and accents folded, a letter with a stroke too; a city is its own name', () => {
  assert.equal(foldName('Gdańsk'), 'gdansk');
  assert.equal(foldName('Łódź'), 'lodz');
  assert.equal(foldName('Øresund'), 'oresund');
  assert.equal(slugify('Łódź'), 'lodz', 'an id made from a name keeps its first letter');
  assert.ok(sameName('Gdańsk', 'GDANSK'));
  assert.ok(sameName('St. Vitus', 'St Vitus'));
  assert.ok(!sameName('Gdańsk', 'Gdynia'));
  // a city's name is that city, though it is also the name of where the candidates are
  assert.ok(sameNamed('Gdańsk', 'Gdansk', ['Gdańsk', 'Polska']));
});

test('uw new always takes --asked: refused without it, nothing made; --asked "" when the message names none', async () => {
  const bare = await uw(['new', 'no-asked', '--title', 'Prague', '--center', PRAGUE.join(','), '--zoom', '13']);
  assert.equal(bare.code, 2, bare.out + bare.err);
  assert.match(bare.err, /new needs --asked "<place>, …": the places the person's message names by their own name \(never an area it names, a kind such as "the cathedral", or the map's own city\), or --asked "" when it names none\./);
  assert.ok(!fs.existsSync(path.join(tmp, 'no-asked')), 'nothing was made');
  ok(await uw(['new', 'none-asked', '--asked', '', '--title', 'Prague', '--center', PRAGUE.join(','), '--zoom', '13']));
  assert.equal(cfgOf('none-asked').asked, undefined);
  // the help says so
  assert.match((await uw(['new', '--help'])).out, /^new <dir> --asked "<place>, …" /);
});

test('a trip\'s own city is never a place the person named: uw new drops it, with or without its accents, and says so; a stop of that name counts as that place; pinning the stop drops it', async () => {
  const site = 'gdansk';
  const made = ok(await uw(['new', site, '--title', 'Gdańsk in 2 days', '--ask', 'Two days in Gdańsk', '--center', GDANSK.join(','), '--zoom', '13',
    '--expect', 'Gdańsk:2', '--asked', 'Gdansk, Long Market', '--json']));
  assert.deepEqual(cfgOf(site).asked.map((a) => a.name), ['Long Market']);
  assert.deepEqual(made.json.asked_dropped, [{ name: 'Gdansk', stop: 'Gdańsk' }]);
  assert.equal(made.json.asked_dropped_line, 'Not kept among the places the person named: "Gdansk" (the stop "Gdańsk"): it is one of the map\'s stops, and the stop is that place (a trip\'s own city is never a place to see; the places the message names to see are kept).');
  const said = ok(await uw(['new', 'gdansk-2', '--title', 'Gdańsk', '--center', GDANSK.join(','), '--zoom', '13', '--expect', 'Gdansk:2', '--asked', 'Gdańsk']));
  assert.match(said.out, /^Not kept among the places the person named: "Gdańsk" \(the stop "Gdansk"\): it is one of the map's stops/m);
  assert.equal(cfgOf('gdansk-2').asked, undefined);
  // a list that holds the city (an older pack kept it): pinning the stop takes it off, and says so
  const cfg = cfgOf(site);
  cfg.asked.push({ name: 'Gdańsk', at: new Date().toISOString() });
  writeCfg(site, cfg);
  const stop = ok(await uw(['add-point', site, '--layer', 'stops', '--at', GDANSK.join(','), '--name', 'Gdansk', '--kind', 'city', '--id', 'gdansk', '--props', '{"nights":2}']));
  assert.match(stop.out, /^Not kept among the places the person named: "Gdańsk" \(the stop "Gdansk"\): it is one of the map's stops, and the stop is that place/m);
  assert.deepEqual(cfgOf(site).asked.map((a) => a.name), ['Long Market']);
  // kept by a map made before (the list written by hand): the stop of that name is that place, and the check has
  // nothing to say of it; the place the message named to see still needs its pin, which keeps its mark
  const again = cfgOf(site);
  again.asked.push({ name: 'GDAŃSK', at: new Date().toISOString() });
  writeCfg(site, again);
  const v = await uw(['validate', site, '--json']);
  assert.deepEqual(v.json.errors.filter((e) => e.path === '$.asked').map((e) => e.message), ['a place the person named is neither on the map nor listed as not found yet: Long Market']);
  const market = ok(await uw(['add-point', site, '--layer', 'sights', '--query', 'Long Market, Gdańsk', '--near', GDANSK.join(','), '--id', 'long-market', '--props-file', '-', '--json'],
    { input: JSON.stringify({ stop: 'gdansk', asked: true }) }));
  assert.doesNotMatch(market.err, /not marked as a place the person named/);
  assert.equal(layerOf(site, 'sights')[0].properties.asked, true);
  assert.deepEqual((await uw(['validate', site, '--json'])).json.errors.filter((e) => e.path === '$.asked'), []);
});

test('the castle the message names is marked, the day it describes is one day in their words, and uw validate ends, pass or fail, with the plan\'s days as they stand', async () => {
  const site = 'castle-day';
  ok(await uw(['new', site, '--title', 'Prague in 3 days', '--ask', 'Three days in Prague', '--center', PRAGUE.join(','), '--zoom', '13', '--expect', 'Prague:3', '--asked', 'Prague Castle']));
  ok(await uw(['add-point', site, '--layer', 'stops', '--at', PRAGUE.join(','), '--name', 'Prague', '--kind', 'city', '--id', 'prague', '--props', '{"nights":3}']));
  ok(await pinAt(site, { id: 'aria', name: 'Aria', at: ARIA }, { layer: 'stays', kind: 'hotel', stop: 'prague', rank: 1, walk_min: 3, walk_to: 'Malá Strana' }));
  for (const s of SIGHTS) {
    const r = ok(await pinAt(site, s, { stop: 'prague', ...(s.asked ? { asked: true } : {}) }));
    assert.doesNotMatch(r.err, /not marked as a place the person named/, s.name);
  }
  assert.deepEqual(layerOf(site, 'sights').filter((f) => f.properties.asked).map((f) => f.properties.id), ['prague-castle']);
  const words = 'around the Old Town and Prague Castle';
  const plan = (more = []) => uw(['plan', site, '--stops', 'stops', '--ids', 'prague', '--nights', '3', '--start', '2026-11-25', '--stays', 'stays', '--sights', 'sights', ...more, '--json']);
  const planned = ok(await plan(['--day', `${words}: prague-castle,st-vitus,old-town-square,charles-bridge`]));
  const days = cfgOf(site).plan.days;
  // the day it describes: the first full day, its four places, its text in their words; the castle marked
  const theirs = days.find((d) => refsOf(d).includes('prague-castle'));
  assert.equal(theirs.title, 'Thu 26 Nov · Prague');
  assert.deepEqual(refsOf(theirs).sort(), ['charles-bridge', 'old-town-square', 'prague-castle', 'st-vitus']);
  assert.match(theirs.text, /^Around the Old Town and Prague Castle: /);
  assert.equal(theirs.items.find((it) => it.ref?.id === 'prague-castle').asked, true);
  assert.deepEqual(cfgOf(site).plan.together, [{ title: words, refs: ['sights:prague-castle', 'sights:st-vitus', 'sights:old-town-square', 'sights:charles-bridge'] }]);
  assert.deepEqual(planned.json.described_days, [{ title: words, on: ['Thu 26 Nov · Prague'] }]);
  const told = ok(await uw(['plan', site, '--stops', 'stops', '--ids', 'prague', '--nights', '3', '--start', '2026-11-25', '--stays', 'stays', '--sights', 'sights']));
  assert.match(told.out, /^The day the person described \("around the Old Town and Prague Castle"\) is Thu 26 Nov · Prague, with each of its places\.$/m, 'kept without --day, and said');
  // the other days take the other places, by area
  assert.deepEqual(days.filter((d) => d !== theirs).map((d) => refsOf(d).length), [2, 2]);
  // the check ends with the plan's days, each place with its source or "(not checked)": the reply copies these
  const v = await uw(['validate', site, '--signal', '--json']);
  assert.equal(v.json.days_for_the_reply, daysAsTheyStand(cfgOf(site).plan));
  assert.match(v.json.days_for_the_reply, /Thu 26 Nov · Prague: [^|]*Prague Castle \(hrad\.cz\)/);
  assert.match(v.json.days_for_the_reply, /National Theatre \(not checked\)/);
  for (const d of days) for (const it of d.items.filter((x) => x.ref?.layer === 'sights')) assert.ok(v.json.days_for_the_reply.includes(it.text), it.text);
  const text = await uw(['validate', site, '--signal']);
  const lines = text.out.trim().split('\n');
  const at = lines.findIndex((l) => l.startsWith('Days for the reply, as the plan stands now'));
  assert.ok(at > 0, text.out);
  assert.equal(lines[at], `Days for the reply, as the plan stands now (copy these: no other place, each checked one with its source, the others "not checked"): ${daysAsTheyStand(cfgOf(site).plan)}.`);
  assert.match(lines[lines.length - 1], /^(✓ castle-day is valid|not done: )/, 'the verdict stays the last line');
  // a page given later: the days as they stand say so
  ok(await uw(['set', site, 'sights:national-theatre', '--props-file', '-'], { input: JSON.stringify({ source_url: 'https://www.national-theatre.example/en', source: 'National Theatre' }) }));
  assert.match((await uw(['validate', site, '--json'])).json.days_for_the_reply, /National Theatre \(National Theatre\)/);
  // moved apart by hand: a warning names the places and their days
  const cfg = cfgOf(site);
  const bridge = theirs.items.findIndex((it) => it.ref?.id === 'charles-bridge');
  const moved = cfg.plan.days.find((d) => d.title === theirs.title).items.splice(bridge, 1)[0];
  cfg.plan.days[2].items.push(moved);
  writeCfg(site, cfg);
  const split = await uw(['validate', site, '--json']);
  const w = split.json.warnings.find((x) => x.path === '$.plan.together');
  assert.match(w?.message || '', /^the places the person described together \("around the Old Town and Prague Castle"\) sit on different days: .*Charles Bridge \(Fri 27 Nov\)/, JSON.stringify(split.json.warnings));
  assert.match(split.json.days_for_the_reply, /Fri 27 Nov · Prague: [^|]*Charles Bridge/, 'the days as they stand, the move too');
  // taken off the days by hand: the others are on their day, that one on none (never "on no day" for them all)
  cfg.plan.days[2].items = cfg.plan.days[2].items.filter((it) => it.ref?.id !== 'charles-bridge');
  writeCfg(site, cfg);
  const off = (await uw(['validate', site, '--json'])).json.warnings.find((x) => x.path === '$.plan.together');
  assert.equal(off?.message, 'the places the person described together ("around the Old Town and Prague Castle") are on Thu 26 Nov · Prague but for Charles Bridge, on no day');
  // planned again without --day: the day it describes is kept
  ok(await plan());
  assert.deepEqual(refsOf(cfgOf(site).plan.days[1]).sort(), ['charles-bridge', 'old-town-square', 'prague-castle', 'st-vitus']);
  assert.equal((await uw(['validate', site, '--json'])).json.warnings.filter((x) => x.path === '$.plan.together').length, 0);
  // a day named by a place that is not there is refused
  const wrong = await plan(['--day', `${words}: prague-castle,no-such-place`]);
  assert.equal(wrong.code, 2, wrong.out + wrong.err);
  assert.match(wrong.err, /--day: no place "no-such-place" in the plan's layers of places to see/);
  // a place of that day taken off the map, and its item off the days, is no part of it: nothing to warn of
  ok(await uw(['set', site, 'sights:charles-bridge', '--remove']));
  const gone = cfgOf(site);
  for (const d of gone.plan.days) d.items = d.items.filter((it) => it.ref?.id !== 'charles-bridge');
  writeCfg(site, gone);
  assert.deepEqual((await uw(['validate', site, '--json'])).json.warnings.filter((x) => x.path === '$.plan.together'), []);
});

test('where the places of a day the person described are, in plain words', () => {
  const plan = { together: [{ title: 'around the port', refs: ['sights:a', 'sights:b', 'sights:c'] }],
    days: [{ title: 'Thu 26 Nov · Porto', items: [{ ref: { layer: 'sights', id: 'a' } }, { ref: { layer: 'sights', id: 'b' } }] }, { title: 'Fri 27 Nov · Porto', items: [] }] };
  const name = (r) => r.slice(r.indexOf(':') + 1).toUpperCase();
  assert.equal(describedWhere(describedDays(plan)[0], name), 'are on Thu 26 Nov · Porto but for C, on no day');
  plan.days[1].items.push({ ref: { layer: 'sights', id: 'c' } });
  assert.equal(describedWhere(describedDays(plan)[0], name), 'sit on different days: A (Thu 26 Nov), B (Thu 26 Nov), C (Fri 27 Nov)');
  plan.days.forEach((d) => { d.items = []; });
  assert.equal(describedWhere(describedDays(plan)[0], name), 'are on no day');
  // a place no longer on the map is no part of it
  assert.deepEqual(describedDays(plan, (r) => r !== 'sights:c')[0].refs, ['sights:a', 'sights:b']);
  assert.deepEqual(describedDays(plan, () => false), []);
});

test('a second uw add-point for an id still being looked up is refused at once, with nothing looked up', async () => {
  const site = 'held';
  ok(await uw(['new', site, '--asked', '', '--title', 'Prague', '--center', PRAGUE.join(','), '--zoom', '13']));
  const slow = uw(['add-point', site, '--layer', 'sights', '--query', HELD, '--near', PRAGUE.join(','), '--id', 'held-tower']);
  await heldSeen;
  const again = await uw(['add-point', site, '--layer', 'sights', '--query', 'Held Tower', '--near', PRAGUE.join(','), '--id', 'held-tower', '--json']);
  assert.equal(again.code, 2, again.out + again.err);
  assert.equal(again.json.refused, 'still_running');
  assert.ok(again.ms < 10000, `at once (${again.ms} ms)`);
  assert.equal(heldAsked, 1, 'nothing looked up again');
  // another place under its own id is no twin
  const other = await uw(['add-point', site, '--layer', 'sights', '--at', '14.4,50.09', '--name', 'Another Tower', '--id', 'another-tower']);
  assert.equal(other.code, 0, other.out + other.err);
  letGo();
  const first = await slow;
  assert.equal(first.code, 2, first.out + first.err);
});

test('a stay\'s English name, and the id made from it, come only from its own object, also from the search that stands in while Overpass is busy', async () => {
  const site = 'salzburg';
  ok(await uw(['new', site, '--asked', '', '--title', 'Hotels in the old town', '--ask', 'Good hotels in the old town', '--center', SALZBURG.join(','), '--zoom', '15']));
  const r = ok(await uw(['stay', site, '--near', SALZBURG.join(','), '--near-label', 'the old town', '--layer', 'hotels', '--stop', 'old-town', '--kinds', 'hotel', '--json'],
    { env: { UW_OVERPASS: `${mock.url}/busy/api/interpreter` } }));
  assert.match(r.json.partial || '', /Overpass could not answer/);
  const picks = Object.fromEntries(r.json.picks.map((p) => [p.osm_id, p]));
  // the hotel whose English search listed another hotel first: no English name, its id from its own object
  assert.equal(picks['osm-w64205015'].name, 'Hotel Goldgasse');
  assert.equal(picks['osm-w64205015'].name_en, undefined);
  assert.equal(picks['osm-w64205015'].id, 'old-town-osm-w64205015');
  // the hotel whose own English name the search has: that one
  assert.equal(picks['osm-n268243716'].name_en, 'Cathedral Square Hotel');
  assert.equal(picks['osm-n268243716'].id, 'old-town-cathedral-square-hotel');
  // nothing judged them good: said
  const text = ok(await uw(['stay', site, '--near', SALZBURG.join(','), '--near-label', 'the old town', '--layer', 'hotels', '--stop', 'old-town', '--kinds', 'hotel'],
    { env: { UW_OVERPASS: `${mock.url}/busy/api/interpreter` } }));
  assert.match(text.out, /^These are the nearest, not judged good: when the person asked for good ones \(best, quiet …\) and web search is on, search once for what makes them so and cite it on each pin/m);
});

test('a pin\'s area is the district its point lies in, not its address\'s; the address\'s when no district is found around the point or that cannot be looked up', async () => {
  const site = 'areas';
  ok(await uw(['new', site, '--asked', '', '--title', 'Prague', '--center', PRAGUE.join(','), '--zoom', '13']));
  const look = (query, id, env = {}) => uw(['add-point', site, '--layer', 'sights', '--query', query, '--near', PRAGUE.join(','), '--id', id, '--json'], { env });
  ok(await look('Saint Vitus Cathedral, Prague', 'st-vitus'));
  ok(await look('Old Town Square, Prague', 'old-town-square'));
  ok(await look('Charles Bridge, Prague', 'charles-bridge'));
  const areas = Object.fromEntries(layerOf(site, 'sights').map((f) => [f.properties.id, f.properties.area]));
  // inside the castle, though its address names the district its street runs into
  assert.equal(areas['st-vitus'], 'Hradčany');
  assert.match(layerOf(site, 'sights')[0].properties.address_en, /Lesser Town/, 'the address stays as it is');
  // a square its address files under the quarter next to it: the quarter it lies in, by its English name
  assert.equal(areas['old-town-square'], 'Old Town');
  // the address's district holds the point: kept as the address gives it (its English name, which the area lacks)
  assert.equal(areas['charles-bridge'], 'Old Town');
  // no district-like area mapped around the point (only the city's), or the areas cannot be looked up (busy, a handoff
  // step): the address's district, as before; an area line is never lost to a lookup that found nothing
  ok(await uw(['new', 'areas-busy', '--asked', '', '--title', 'Prague', '--center', PRAGUE.join(','), '--zoom', '13']));
  ok(await uw(['add-point', 'areas-busy', '--layer', 'sights', '--query', 'Saint Vitus Cathedral, Prague', '--near', PRAGUE.join(','), '--id', 'st-vitus'],
    { env: { UW_OVERPASS: `${mock.url}/busy/api/interpreter` } }));
  ok(await uw(['add-point', 'areas-busy', '--layer', 'sights', '--query', 'Old Town Square, Prague', '--near', PRAGUE.join(','), '--id', 'old-town-square'],
    { env: { UW_HANDOFF_STEP: '1' } }));
  ok(await uw(['add-point', 'areas-busy', '--layer', 'sights', '--query', 'National Museum, Prague', '--near', PRAGUE.join(','), '--id', 'national-museum']));
  const kept = Object.fromEntries(layerOf('areas-busy', 'sights').map((f) => [f.properties.id, f.properties]));
  assert.equal(kept['st-vitus'].area, 'Lesser Town', 'busy: the address\'s');
  assert.match(kept['st-vitus'].address_en, /Lesser Town/);
  assert.equal(kept['old-town-square'].area, 'Josefov', 'a handoff step: the address\'s');
  assert.equal(kept['national-museum'].area, 'New Town', 'only the city mapped around it: the address\'s');
  // the pick: the address's district when the point lies in it, else the finest
  assert.deepEqual(pickDistrict([{ tags: { name: 'Malá Strana', boundary: 'administrative', admin_level: '10' } }], ['Lesser Town', 'Malá Strana']), { name: 'Malá Strana', local: 'Malá Strana', same: true });
  assert.deepEqual(pickDistrict([{ tags: { name: 'Hradčany', boundary: 'administrative', admin_level: '10' } }, { tags: { name: 'Praha 1', boundary: 'administrative', admin_level: '9' } }], ['Lesser Town', 'Malá Strana']),
    { name: 'Hradčany', local: 'Hradčany', same: false });
  assert.equal(pickDistrict([{ tags: { name: 'Praha', boundary: 'administrative', admin_level: '8' } }], []), null, 'a city is no district');
});

test('a two-city trip: an estimated ride that leaves the afternoon free keeps the second city\'s day, given as a range and when it arrives; the leg links its station\'s timetable; each base line gives its station\'s distance', async () => {
  const site = 'two-cities';
  ok(await uw(['new', site, '--asked', '', '--title', 'Bordeaux & Toulouse', '--ask', 'Four days in Bordeaux and Toulouse', '--center', BORDEAUX.join(','), '--zoom', '7',
    '--expect', 'Bordeaux:2,Toulouse:2']));
  for (const [id, name, at] of [['bordeaux', 'Bordeaux', BORDEAUX], ['toulouse', 'Toulouse', TOULOUSE]]) {
    ok(await uw(['add-point', site, '--layer', 'stops', '--at', at.join(','), '--name', name, '--kind', 'city', '--id', id, '--props', '{"nights":2}']));
  }
  ok(await pinAt(site, { id: 'bordeaux-station', name: 'Bordeaux-Saint-Jean', at: BORDEAUX_STATION }, { layer: 'stations', kind: 'train_station', station_of: 'Bordeaux', osm_id: 'osm-n5615156624' }));
  ok(await pinAt(site, { id: 'toulouse-station', name: 'Toulouse-Matabiau', at: TOULOUSE_STATION }, { layer: 'stations', kind: 'train_station', station_of: 'Toulouse', osm_id: 'osm-n6132514816' }));
  ok(await pinAt(site, { id: 'bordeaux-hotel', name: 'Hotel Clemenceau', at: BORDEAUX_STAY }, { layer: 'stays', kind: 'hotel', stop: 'bordeaux', rank: 1, walk_min: 2, walk_to: 'the centre of Bordeaux' }));
  ok(await pinAt(site, { id: 'toulouse-hotel', name: 'Hotel Opera', at: TOULOUSE_STAY }, { layer: 'stays', kind: 'hotel', stop: 'toulouse', rank: 1, walk_min: 1, walk_to: 'the centre of Toulouse' }));
  const SEE = [
    ['bx-cathedral', 'Bordeaux Cathedral', [-0.577635, 44.837789], 'bordeaux'], ['bx-market', 'Capucins Market', [-0.567612, 44.831015], 'bordeaux'],
    ['bx-bourse', 'Place de la Bourse', [-0.569977, 44.841393], 'bordeaux'], ['bx-aquitaine', 'Museum of Aquitaine', [-0.573806, 44.835298], 'bordeaux'],
    ['tl-cathedral', 'Toulouse Cathedral', [1.45126, 43.59975], 'toulouse'], ['tl-market', 'Victor Hugo Market', [1.44558, 43.60526], 'toulouse'],
    ['tl-sernin', 'Basilica of Saint-Sernin', [1.44186, 43.60836], 'toulouse'], ['tl-augustins', 'Augustins Museum', [1.44663, 43.60075], 'toulouse'],
  ];
  for (const [id, name, at, stop] of SEE) ok(await pinAt(site, { id, name, at, page: `https://www.sights.example/${id}` }, { stop }));
  const legs = ok(await uw(['legs', site, '--layer', 'trip', '--stops', 'stops:bordeaux,stops:toulouse', '--modes', 'train', '--json']));
  assert.equal(legs.json.legs[0].timetable_url, 'https://rail.example/timetables');
  assert.equal(legs.json.legs[0].timetable_source, 'Rail Operator');
  const r = ok(await uw(['plan', site, '--stops', 'stops', '--ids', 'bordeaux,toulouse', '--nights', '2,2', '--start', '2026-11-26', '--legs', 'trip', '--stays', 'stays', '--sights', 'sights', '--json']));
  const days = cfgOf(site).plan.days;
  assert.deepEqual(days.map((d) => d.title), ['Thu 26 Nov · Bordeaux', 'Fri 27 Nov · Bordeaux', 'Sat 28 Nov · Bordeaux → Toulouse', 'Sun 29 Nov · Toulouse', 'Mon 30 Nov · Toulouse: depart']);
  // the ride: an estimate given as a range from its rail distance, leaving the afternoon free, linked to the timetable
  // its station's operator keeps
  const ride = days[2].items[0];
  assert.equal(ride.text, '🚆 Bordeaux → Toulouse · about 2–3.5 h by train (estimate from 265 km; check the timetable) · leave by mid-morning, arrive around 13:30');
  assert.deepEqual([ride.url, ride.source], ['https://rail.example/timetables', 'Rail Operator']);
  // the second city keeps the two days the map expects: the day it is reached takes places
  assert.deepEqual(r.json.stop_days.map((s) => [s.name, s.days, s.expected]), [['Bordeaux', 2, 2], ['Toulouse', 2, 2]]);
  assert.equal(refsOf(days[2]).length, 2);
  assert.equal(refsOf(days[3]).length, 2);
  // each base line: the walk it was found by, and its station by name and distance
  const bases = days.flatMap((d) => d.items.filter((it) => /^Base: /.test(it.text)).map((it) => it.text));
  assert.deepEqual([...new Set(bases)], ['Base: Hotel Clemenceau · 2 min walk to the centre of Bordeaux · 2.6 km from Bordeaux-Saint-Jean: taxi or local bus',
    'Base: Hotel Opera · 1 min walk to the centre of Toulouse · about 20 min walk to Toulouse-Matabiau']);
  // the days for the reply have the ride day's places
  const v = await uw(['validate', site, '--json']);
  assert.match(v.json.days_for_the_reply, /Sat 28 Nov · Bordeaux → Toulouse: [^|]+\(sights\.example\)/);
  assert.match(v.json.days_for_the_reply, /Mon 30 Nov · Toulouse: depart$/);
  // a leg whose stations' tags name no site: no link, "check the timetable"
  const plain = buildPlan({ stops: [{ id: 'a', layer: 'stops', props: { name: 'A' }, coord: BORDEAUX }, { id: 'b', layer: 'stops', props: { name: 'B' }, coord: TOULOUSE }], nights: [1, 1], start: '2026-11-26',
    legs: [Object.assign({ type: 'Feature', geometry: { type: 'LineString', coordinates: [BORDEAUX, TOULOUSE] }, properties: { id: 'leg-1', order: 1, from: 'a', to: 'b', mode: 'train', distance_km: 212 } }, { _layer: 'trip' })] });
  const leg = plain.days.find((d) => d.title.includes('→')).items[0];
  assert.equal(leg.url, undefined);
  assert.match(leg.text, /\(estimate from 265 km; check the timetable\)/);
  // a long ride: its day is the ride's, said as an estimate's range
  assert.equal(legEstimate({ mode: 'train', distance_km: 600 }), ' · about 6–9.5 h by train (estimate from 750 km; check the timetable)');
});

test('the trip guide asks for the places named and the days described, and the reply copies uw validate\'s days, a ride as an estimate, a five-star stay as one', () => {
  const md = fs.readFileSync(path.join(SKILL, 'reference', 'itinerary.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(md, /`--asked`, always: `""` for none\)/);
  assert.match(md, /a day it describes is one day: `uw plan … --day "<their words>: <id>,<id>"`/);
  assert.match(md, /Every day the person asked for is planned or named: one the plan has no day for \(dates of three days over two nights: "5–7 March"\) is the day they travel/);
  assert.match(md, /5\. Each day as `uw validate` printed it last \("Days for the reply, as the plan stands now": copy them;/);
  assert.match(md, /an estimate: said as one, with the range the plan gives \("about 2–3\.5 h by train, an estimate"\), never as a time/);
  assert.match(md, /A stay tagged five stars is named so when the `Assumed:` line says mid-range/);
  assert.match(fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8'), /`uw new sites\/<slug> --title "…" --ask "<ask>" --asked "<places named, not the city>"/);
});

// ---------------------------------------------------------------------------
// A day the person described at a later stop: the day that stop is reached is one of its days to see only after a ride
// that leaves the afternoon free (or when the stop has no full day). A plan put that stop's other places, and a second
// day the person described, on the travel day of a ride of 6.5–10.5 h, and still said the stop had one day to see.
const twoCities = (km) => {
  const A = [2.35, 48.85];
  const B = [A[0] + km / (111.32 * Math.cos((48.85 * Math.PI) / 180)) / 1.25, A[1]];
  const stop = (id, name, coord) => ({ id, layer: 'stops', props: { id, name, kind: 'city', nights: 2 }, coord });
  const sight = (id, name, c, s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c },
    properties: { id, name, stop: s, source_url: `https://sights.example/${id}`, source: 'sights.example' }, _layer: 'sights' });
  const at = (c, dx, dy) => [c[0] + dx, c[1] + dy];
  const sights = [
    sight('a1', 'A One', at(A, 0.001, 0), 'a'), sight('a2', 'A Two', at(A, 0.002, 0), 'a'), sight('a3', 'A Three', at(A, 0.003, 0.001), 'a'), sight('a4', 'A Four', at(A, 0.004, 0.001), 'a'),
    sight('b1', 'B One', at(B, 0.001, 0), 'b'), sight('b2', 'B Two', at(B, 0.002, 0), 'b'), sight('b3', 'B Three', at(B, 0.02, 0.01), 'b'), sight('b4', 'B Four', at(B, 0.021, 0.01), 'b'),
  ];
  const legs = [Object.assign({ type: 'Feature', geometry: { type: 'LineString', coordinates: [A, B] }, properties: { id: 'leg-1', order: 1, from: 'a', to: 'b', mode: 'train' } }, { _layer: 'trip' })];
  return (together) => buildPlan({ stops: [stop('a', 'Aville', A), stop('b', 'Bville', B)], nights: [2, 2], start: '2026-11-26', legs, sights, together });
};
const sightsOn = (d) => d.items.filter((it) => it.ref?.layer === 'sights').map((it) => it.ref.id);
const port = { title: 'around the old port', refs: new Set(['sights:b1', 'sights:b2']) };
const hill = { title: 'up the hill', refs: new Set(['sights:b3', 'sights:b4']) };

test('a day the person described at a later stop: after a long ride the travel day stays the ride\'s; the stop\'s other places, or a second described day, are on no day, and said', () => {
  const long = twoCities(820);
  for (const together of [[port], [port, hill]]) {
    const built = long(together);
    const [ride, sun] = [built.days[2], built.days[3]];
    assert.equal(ride.title, 'Sat 28 Nov · Aville → Bville');
    assert.match(ride.items[0].text, /about 6\.5–10 h by train \(estimate/);
    assert.deepEqual(sightsOn(ride), [], 'nothing to see on the day of a long ride');
    assert.deepEqual(sightsOn(sun).sort(), ['b1', 'b2']);
    assert.match(sun.text, /^Around the old port: /);
    assert.deepEqual(built.no_day, ['sights:b3', 'sights:b4'], 'the stop\'s other places: on no day, for the plan to say');
    // the stop has one day to see, as the plan says
    assert.deepEqual(built.stop_days.find((r) => r.stop === 'b').days, ['Sun 29 Nov · Bville']);
    const plan = { days: built.days, sights: ['sights'], together: together.map((t) => ({ title: t.title, refs: [...t.refs] })) };
    assert.match(daysAsTheyStand(plan), /Sat 28 Nov · Aville → Bville: travel day \|/);
    const said = describedDays(plan).map((t) => ({ title: t.title, on: t.on, off: t.off }));
    assert.deepEqual(said[0], { title: 'around the old port', on: ['Sun 29 Nov · Bville'], off: [] });
    if (together.length === 2) assert.deepEqual(said[1], { title: 'up the hill', on: [], off: ['sights:b3', 'sights:b4'] });
  }
});

test('a day the person described at a later stop after a short ride: the day it is reached is one of its days, for its other places or a second described day', () => {
  const short = twoCities(110);
  const one = short([port]);
  assert.match(one.days[2].items[0].text, /leave by mid-morning, arrive around/);
  assert.deepEqual(sightsOn(one.days[3]).sort(), ['b1', 'b2']);
  assert.deepEqual(sightsOn(one.days[2]).sort(), ['b3', 'b4'], 'the other places, on the day it is reached');
  assert.deepEqual(one.no_day, []);
  assert.deepEqual(one.stop_days.find((r) => r.stop === 'b').days, ['Sat 28 Nov · Aville → Bville', 'Sun 29 Nov · Bville']);
  const two = short([port, hill]);
  assert.deepEqual(sightsOn(two.days[2]).sort(), ['b3', 'b4']);
  assert.match(two.days[2].text, /Up the hill: /);
  // one place left for the day it is reached: it takes places once it has two with their own page
  const lone = short([{ title: 'around the old port', refs: new Set(['sights:b1', 'sights:b2', 'sights:b3']) }]);
  assert.deepEqual(sightsOn(lone.days[2]), []);
  assert.deepEqual(lone.no_day, ['sights:b4']);
  const report = stopDaysReport(lone, { expected: [{ name: 'Bville', nights: 2 }], propsOf: (id) => ({ name: id === 'b' ? 'Bville' : 'Aville' }), sightLayers: ['sights'] });
  assert.ok(report.lines.some((l) => /^Sat 28 Nov, the day Bville is reached \(a ride of about [^)]+\), has nothing to see yet, so Bville has 1 day to see of 2: it takes places once Bville has 2 with a page of their own for that day, beside the day the person described \(it has 1\)/.test(l)), report.lines.join('\n'));
});

test('a leg links its station\'s timetable only for a train, from the first address its tag holds; a tag that is no address is skipped, and the legs are written', async () => {
  const site = 'station-links';
  ok(await uw(['new', site, '--asked', '', '--title', 'Two towns', '--center', BORDEAUX.join(','), '--zoom', '7', '--expect', 'Bordeaux:1,Toulouse:1']));
  for (const [id, name, at] of [['bordeaux', 'Bordeaux', BORDEAUX], ['toulouse', 'Toulouse', TOULOUSE]]) {
    ok(await uw(['add-point', site, '--layer', 'stops', '--at', at.join(','), '--name', name, '--kind', 'city', '--id', id, '--props', '{"nights":1}']));
  }
  ok(await pinAt(site, { id: 'bordeaux-station', name: 'Bordeaux Station', at: BORDEAUX_STATION }, { layer: 'stations', kind: 'train_station', station_of: 'Bordeaux', osm_id: 'osm-n7000001' }));
  const legs = async (mode, more = []) => {
    const r = await uw(['legs', site, '--layer', 'trip', '--stops', 'stops:bordeaux,stops:toulouse', '--modes', mode, ...more, '--force', '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.ok(fs.existsSync(path.join(tmp, site, 'data', 'trip.geojson')), 'the legs are written');
    const leg = r.json.legs[0];
    return [leg.timetable_url ?? null, leg.timetable_source ?? null];
  };
  // OpenStreetMap's form for two sites: the first, by its host when no operator is tagged
  Object.assign(SOME_STATION, { railway: 'station', website: 'https://rail-a.example;https://rail-b.example' });
  assert.deepEqual(await legs('train'), ['https://rail-a.example/', 'rail-a.example']);
  // no address at all: no link, and the legs are still written
  Object.assign(SOME_STATION, { website: 'https://rail|a.example/' });
  assert.deepEqual(await legs('train'), [null, null]);
  // the railway operator's site is never a bus's or a ferry's timetable
  Object.assign(SOME_STATION, { operator: 'Rail Operator', 'operator:website': 'https://rail.example/' });
  assert.deepEqual(await legs('hsr'), ['https://rail.example/', 'Rail Operator']);
  assert.deepEqual(await legs('bus'), [null, null]);
  assert.deepEqual(await legs('ferry'), [null, null]);
  // a leg with a duration keeps the page it came from, or none
  assert.deepEqual(await legs('train', ['--durations', '2h10', '--source', 'Rail timetable', '--no-source-check']), [null, null]);
});

test('a page of places, no trip: uw new says at once that a city, an area or a kind is no place named, and how to make it again without one; a page asked for good places says what made them so', async () => {
  const site = 'old-town-hotels';
  const made = ok(await uw(['new', site, '--asked', 'Salzburg', '--title', 'Hotels in the old town', '--ask', 'Good hotels in the old town', '--center', SALZBURG.join(','), '--zoom', '15']));
  // it cannot know the page's city: kept, and said right away with what to do
  assert.deepEqual(cfgOf(site).asked.map((a) => a.name), ['Salzburg']);
  assert.match(made.out, /^The places the person named \(kept; [^\n]*: Salzburg\. [^\n]* Each is a place to see or stay at by its own name, never the page's own city, an area the message names or a kind \("the cathedral"\): if one is, run this uw new again at once with --asked without it \(a map with nothing on it yet is made again\)\.$/m);
  assert.doesNotMatch(made.out, /--force/);
  // the page asked for good ones: search once for what makes them so (search on), else say none was judged
  assert.match(made.out, /^Asked for good ones \(best, quiet …\)\? With web search on, search once for what makes them so and cite it on each pick \("why", "source_url"\); else the reply says nothing judged them good\.$/m);
  // made again as it is asked, with nothing on it yet: no --force
  const again = ok(await uw(['new', site, '--asked', '', '--title', 'Hotels in the old town', '--ask', 'Good hotels in the old town', '--center', SALZBURG.join(','), '--zoom', '15']));
  assert.doesNotMatch(again.out, /The places the person named/);
  assert.equal(cfgOf(site).asked, undefined);
  assert.deepEqual((await uw(['validate', site, '--json'])).json.errors.filter((e) => e.path === '$.asked'), []);
  // once something is on it, it is not made again
  ok(await pinAt(site, { id: 'goldgasse', name: 'Hotel Goldgasse', at: [13.0449, 47.7996] }, { layer: 'hotels', kind: 'hotel' }));
  const kept = await uw(['new', site, '--asked', '', '--title', 'Hotels', '--center', SALZBURG.join(','), '--zoom', '15']);
  assert.equal(kept.code, 1, kept.out + kept.err);
  assert.match(kept.err, /is not empty/);
  assert.equal(layerOf(site, 'hotels').length, 1);
  assert.equal(cfgOf(site).title, 'Hotels in the old town');
  // a trip's map: its guide says so; no line for pages of places
  const trip = ok(await uw(['new', 'a-trip', '--asked', 'Old Town', '--title', 'Salzburg', '--center', SALZBURG.join(','), '--zoom', '13', '--expect', 'Salzburg:2']));
  assert.match(trip.out, /never the trip's own city, an area the message names or a kind/);
  assert.doesNotMatch(trip.out, /^Asked for good ones/m);
  // SKILL.md step 3, which a page of places follows
  assert.match(fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8'), /`uw new sites\/<slug> --title "…" --ask "<ask>" --asked "<places named, not the city>"/);
});

test('every example and hint that makes a map gives --asked', () => {
  const files = [path.join(HERE, '..', 'README.md'), path.join(SKILL, 'SKILL.md'), ...fs.readdirSync(path.join(SKILL, 'reference')).filter((f) => f.endsWith('.md')).map((f) => path.join(SKILL, 'reference', f)),
    ...fs.readdirSync(path.join(SKILL, 'scripts', 'lib')).filter((f) => f.endsWith('.mjs')).map((f) => path.join(SKILL, 'scripts', 'lib', f))];
  const without = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    // a command that makes a site: `uw new <dir> …`, its folder a placeholder, a path or a slug (a flag named in a
    // sentence, "uw new --expect", and "uw new … --expect" are no such command)
    for (const m of text.matchAll(/uw new (\S+)([^\n`]*)/g)) {
      if (!/^(<[^>]+>|\$\{[^}]+\}|[\w.<>-]*\/[\w<>/.-]*|[a-z][\w]*-[\w-]+|[A-Z])/.test(m[1]) || /--asked/.test(m[0])) continue;
      // "uw new <dir> ...": more options; "(the same options)": the command it ran, again
      if (/^ (\.\.\.|…)/.test(m[2]) || /\(the same options/.test(m[2])) continue;
      without.push(`${path.relative(path.join(HERE, '..'), f)}: ${m[0].slice(0, 70)}`);
    }
  }
  assert.deepEqual(without, []);
});

test('uw plan says where the days the person described at a later stop went, and the places no day had room for; uw validate warns of a described day on no day', async () => {
  const site = 'far-day';
  const FAR = [BORDEAUX[0] + 9, BORDEAUX[1]];
  ok(await uw(['new', site, '--asked', '', '--title', 'Two far towns', '--center', BORDEAUX.join(','), '--zoom', '6', '--expect', 'Bordeaux:2,Faraway:2']));
  for (const [id, name, at] of [['bordeaux', 'Bordeaux', BORDEAUX], ['faraway', 'Faraway', FAR]]) {
    ok(await uw(['add-point', site, '--layer', 'stops', '--at', at.join(','), '--name', name, '--kind', 'city', '--id', id, '--props', '{"nights":2}']));
  }
  const near = (c, k) => [c[0] + 0.002 * k, c[1] + 0.001 * (k % 2)];
  for (const k of [1, 2, 3, 4]) {
    ok(await pinAt(site, { id: `a${k}`, name: `A Place ${k}`, at: near(BORDEAUX, k), page: `https://www.sights.example/a${k}` }, { stop: 'bordeaux' }));
    ok(await pinAt(site, { id: `f${k}`, name: `F Place ${k}`, at: near(FAR, k), page: `https://www.sights.example/f${k}` }, { stop: 'faraway' }));
  }
  const r = ok(await uw(['plan', site, '--stops', 'stops', '--ids', 'bordeaux,faraway', '--nights', '2,2', '--start', '2026-11-26', '--sights', 'sights',
    '--day', 'around the old port: f1,f2', '--day', 'up the hill: f3,f4']));
  const days = cfgOf(site).plan.days;
  assert.equal(days[2].title, 'Sat 28 Nov · Bordeaux → Faraway');
  assert.deepEqual(refsOf(days[2]), [], 'nothing to see on the day of a long ride');
  assert.deepEqual(refsOf(days[3]).sort(), ['f1', 'f2']);
  assert.match(r.out, /^The day the person described \("around the old port"\) is Sun 29 Nov · Faraway, with each of its places\.$/m);
  assert.match(r.out, /^The places the person described together \("up the hill"\) are on no day: their stop has no day to see free of another day the person described \(the day a stop is reached after a long ride is the ride's\): give the stop a night more, or say so in the reply\.$/m);
  assert.match(r.out, /^Not on any day: F Place 3, F Place 4: the days the person described take every day to see at their stop \(the day a stop is reached after a long ride is the ride's\)\. Put each in a day they described \(--day\), or give the stop a night more and run this command again; else the reply says they are not on the plan\.$/m);
  assert.doesNotMatch(r.out, /each day already has --per-day/);
  const v = await uw(['validate', site, '--json']);
  assert.deepEqual(v.json.warnings.filter((w) => w.path === '$.plan.together').map((w) => w.message), ['the places the person described together ("up the hill") are on no day']);
  assert.match(v.json.days_for_the_reply, /Sat 28 Nov · Bordeaux → Faraway: travel day \|/);
});
