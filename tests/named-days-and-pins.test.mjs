// What the person named got lost, and maps to share said wrong things. A trip map was made with no list of the places
// its message named, so the castle it named had no mark, and the day it described ("one day around the old town and
// the castle") was split over the first day and the last; the reply's days were not the Plan tab's. Another map kept its
// own city as a place the person named, its check never took the stop of that name for it, and an English name without
// the city's accent failed the compare. A slow lookup was started again under its id while the first ran. A hotel pin
// carried another hotel's English name and an id made from it, a cathedral pin the district of its address's street,
// and a two-city trip gave the second city's first day to an estimated ride of one pace for every line. Then the days
// the person described came on other dates than they gave them in, a ride guessed from its distance got an arrival
// hour, and each pin's district cost seconds while a map-data server hung. Now:
//  - uw new always takes --asked (--asked "" when the message names none); a name that is one of the trip's stops is
//    dropped from it, and said; names compare with case and accents folded everywhere; a stop of that name counts as
//    that place, and pinning the stop drops it;
//  - uw plan --day keeps on one day the places the person described together, its text in their words, the days in the
//    order given, or on the day their words start with ("day 2 …"), a number it cannot give said; uw validate warns
//    while they sit on different days, and ends, pass or fail, with the plan's days as they stand, every item on them;
//  - a second uw add-point for an id still being looked up is refused at once;
//  - a stay's English name, and the id made from it, come only from its own object;
//  - a pin's area is the district its point lies in, never in another script than its English name; a server that hangs
//    or refuses that lookup is not asked for it again, and holds back no other command;
//  - a ride with no timetable is an estimate given as a range from the rail distance; one that leaves the afternoon free
//    keeps the next city's day, with no hour of arrival, and the plan says that day rests on a guess; a leg links a
//    timetable only from its stations' tags; each base line gives its station's distance.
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
const { daysAsTheyStand, buildPlan, legEstimate, describedDays, describedWhere, dayNotTheirs, stopDaysReport } = await lib('cmd-plan.mjs');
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
const SHINJUKU = [139.704712, 35.694087], OKUBO = [139.700272, 35.700613];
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
    // a lane in a ward mapped at level 7, its blocks by their local names only; and a street its address files under a
    // district no area around its point is named for
    'Golden Gai, Tokyo': [feat(SHINJUKU, ['W', 4400003, 'tourism', 'attraction'], en ? 'Golden Gai' : 'ゴールデン街', { city: en ? 'Tokyo' : '東京都', district: en ? 'Shinjuku' : '新宿区', country: en ? 'Japan' : '日本', countrycode: 'JP' })],
    'Okubo Street, Tokyo': [feat(OKUBO, ['W', 4400004, 'tourism', 'attraction'], en ? 'Okubo Street' : '大久保通り', { city: en ? 'Tokyo' : '東京都', district: en ? 'Okubo' : '大久保', country: en ? 'Japan' : '日本', countrycode: 'JP' })],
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
  const ward = { tags: { name: '新宿区', 'name:en': 'Shinjuku', boundary: 'administrative', admin_level: '7' } };
  if (near(SHINJUKU)) return [ward, { tags: { name: '歌舞伎町', boundary: 'administrative', admin_level: '9' } }, { tags: { name: '歌舞伎町一丁目', boundary: 'administrative', admin_level: '10' } }];
  if (near(OKUBO)) return [ward, { tags: { name: '百人町一丁目', boundary: 'administrative', admin_level: '10' } }];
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
// how often each Overpass server was asked, by its path
const asked = new Map();
const askedOf = (p) => asked.get(p) || 0;
let mock;
before(async () => {
  heldSeen = new Promise((r) => { askedHeld = r; });
  const held = new Promise((r) => { letGo = r; });
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    asked.set(u.pathname, askedOf(u.pathname) + 1);
    // Overpass busy, asking everyone to slow down, or never answering
    if (u.pathname.startsWith('/busy/')) { req.on('data', () => {}); req.on('end', () => { res.statusCode = 504; res.end('<html>504 Gateway Timeout</html>'); }); return; }
    if (u.pathname.startsWith('/refuse/')) { req.on('data', () => {}); req.on('end', () => { res.statusCode = 429; res.end('too many requests'); }); return; }
    if (u.pathname.startsWith('/hang/')) { req.on('data', () => {}); return; }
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
        // a server that refuses the areas around a point, and answers the rest
        if (at && u.pathname.startsWith('/limited/')) { res.statusCode = 429; res.end('too many requests'); return; }
        // (only the areas the query asks for: a part of a town by its kind, or an administrative level it names)
        const levels = new RegExp(q.match(/"admin_level"~"([^"]+)"/)?.[1] || '^$');
        if (at) elements = areasAt(Number(at[1]), Number(at[2])).filter((a) => a.tags.place || levels.test(a.tags.admin_level)).map((a, i) => ({ type: 'area', id: 3600000000 + i, ...a }));
        else if (u.pathname.startsWith('/limited/') && /"tourism"~/.test(q)) elements = ['One', 'Two', 'Three'].map((n, i) => ({ type: 'node', id: 4500001 + i, lon: PRAGUE[0] + 0.0004 * i, lat: PRAGUE[1], tags: { tourism: 'hotel', name: `Hotel ${n}` } }));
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
  // A fast usage error can exit before a redundant pipe write reaches the child.
  const p = spawn(process.execPath, [UW, ...args], { cwd: tmp, env, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  let out = '', err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  if (input != null) p.stdin.end(input);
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
  // (an item written with only its link, and one that is only a pin, as the page shows them)
  const extra = cfgOf(site), before = structuredClone(extra);
  extra.plan.days[2].items.push({ text: 'The puppet workshop', url: 'https://www.puppets.example/visit' }, { ref: { layer: 'stays', id: 'aria' } });
  writeCfg(site, extra);
  assert.match((await uw(['validate', site, '--json'])).json.days_for_the_reply, /Fri 27 Nov · Prague: [^|]+, The puppet workshop \(puppets\.example\), Aria \(not checked\)$/);
  writeCfg(site, before);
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

test('the days to copy into the reply list every item of a day but its base and its rides: written with no pin, or in a layer the plan\'s "sights" does not name', () => {
  const day = (title, ...items) => ({ title, text: '', items });
  const see = (id, layer = 'sights') => ({ text: `Place ${id}`, ref: { layer, id }, url: `https://place-${id}.example/`, source: `Place ${id} site` });
  const base = { text: 'Base: Hotel · 2 min walk to the centre', ref: { layer: 'stays', id: 'h' }, url: 'https://www.openstreetmap.org/node/1', source: 'OpenStreetMap' };
  const leg = { text: '🚆 Aville → Bville · 1h25 (Timetable)', ref: { layer: 'trip', id: 'leg-1' }, url: 'https://rail.example/', source: 'Timetable' };
  const days = [
    day('Fri 7 May · Aville', base, see('1'), { text: 'The tile workshop', url: 'https://www.tiles.example/visit' }, see('r', 'restaurants')),
    // only what was written by hand: a link, or nothing to check it by
    day('Sat 8 May · Aville', { text: 'The tile workshop', url: 'https://www.tiles.example/visit', source: 'Tile workshop' }, { text: 'Lunch by the river' }),
    // a ride is none of them, pinned as a leg or written with no pin; a walk between two places is
    day('Sun 9 May · Aville → Bville', leg, { text: '🚌 Bville → the beach · 20 min' }, base, see('2')),
    day('Mon 10 May · Bville → Cville', { text: '🚆 Bville → Cville · times: check the timetable' }, base),
    day('Tue 11 May · Cville', base, { text: 'Walk: the bridge → the old port', url: 'https://walks.example/port' }),
    day('Wed 12 May · Cville', base, {}, null),
    { ...day('Thu 13 May · Cville: depart'), depart: true },
  ];
  const said = ['Fri 7 May · Aville: Place 1 (Place 1 site), The tile workshop (tiles.example), Place r (Place r site)', 'Sat 8 May · Aville: The tile workshop (Tile workshop), Lunch by the river (not checked)',
    'Sun 9 May · Aville → Bville: Place 2 (Place 2 site)', 'Mon 10 May · Bville → Cville: travel day', 'Tue 11 May · Cville: Walk: the bridge → the old port (walks.example)', 'Wed 12 May · Cville: nothing to see yet', 'Thu 13 May · Cville: depart'].join(' | ');
  assert.equal(daysAsTheyStand({ sights: ['sights'], days }), said);
  assert.equal(daysAsTheyStand({ days }), said, 'a plan that names no layers of places to see');
  // an item that is only a pin: by the pin's name, as the page shows it
  assert.equal(daysAsTheyStand({ days: [day('Fri 7 May · Aville', base, { ref: { layer: 'food', id: 'cafe' } }, { ref: 'food:cafe' }, { ref: { layer: 'food', id: 'gone' } })] }, (r) => (r.id === 'cafe' ? 'Corner Café' : undefined)),
    'Fri 7 May · Aville: Corner Café (not checked), Corner Café (not checked)');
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

test('the district lookup costs one short wait, not one a pin: a server that hangs, is busy or refuses is not asked for it again, the other one answers, and uw stay still asks both', async () => {
  const site = 'slow-map-data';
  ok(await uw(['new', site, '--asked', '', '--title', 'Prague', '--center', PRAGUE.join(','), '--zoom', '13']));
  const PINS = [['Saint Vitus Cathedral, Prague', 'st-vitus', 'Hradčany'], ['Old Town Square, Prague', 'old-town-square', 'Old Town'], ['Charles Bridge, Prague', 'charles-bridge', 'Old Town']];
  const servers = (...paths) => ({ UW_OVERPASS: paths.map((p) => `${mock.url}${p}`).join(','), INSTAFY_LOOKUP_STATE: path.join(tmp, `lookups-${paths.join('-').replace(/\W+/g, '-')}.json`) });
  const pinAll = async (env) => {
    for (const [query, id] of PINS) ok(await uw(['add-point', site, '--layer', 'sights', '--query', query, '--near', PRAGUE.join(','), '--id', id, '--replace'], { env }));
    return Object.fromEntries(layerOf(site, 'sights').map((f) => [f.properties.id, f.properties.area]));
  };
  // the first server never answers, or is busy: asked once for the three pins, and each gets its district from the other
  for (const first of ['/hang/a/interpreter', '/busy/a/interpreter']) {
    const areas = await pinAll(servers(first, '/api/interpreter'));
    assert.equal(askedOf(first), 1, first);
    assert.deepEqual(areas, Object.fromEntries(PINS.map(([, id, area]) => [id, area])), first);
  }
  // both refuse it: each asked once, the pins keep their address's district, and uw stay asks for its hotels as ever
  const limited = servers('/limited/a/interpreter', '/limited/b/interpreter');
  assert.deepEqual(await pinAll(limited), { 'st-vitus': 'Lesser Town', 'old-town-square': 'Josefov', 'charles-bridge': 'Old Town' });
  assert.deepEqual(['/limited/a/interpreter', '/limited/b/interpreter'].map(askedOf), [1, 1]);
  const stay = ok(await uw(['stay', site, '--near', PRAGUE.join(','), '--near-label', 'the old town', '--layer', 'hotels', '--stop', 'prague', '--kinds', 'hotel', '--json'], { env: limited }));
  assert.equal(stay.json.partial ?? null, null, 'the full map data, not the search that stands in for it');
  assert.equal(stay.json.candidates, 3);
  // a server another lookup found refusing is not asked for a district either
  const refusing = servers('/refuse/a/interpreter');
  await uw(['stay', site, '--near', PRAGUE.join(','), '--near-label', 'the old town', '--layer', 'hotels-2', '--stop', 'prague', '--kinds', 'hotel'], { env: refusing });
  const before = askedOf('/refuse/a/interpreter');
  assert.ok(before >= 1);
  await pinAll(refusing);
  assert.equal(askedOf('/refuse/a/interpreter'), before);
});

test('a pin\'s area keeps its address\'s own district when that holds the point, mapped at any level of a town\'s parts, and an English name is never replaced by one in another script', async () => {
  const admin = (name, level, en) => ({ tags: { name, ...(en ? { 'name:en': en } : {}), boundary: 'administrative', admin_level: String(level) } });
  // a tower in a district at level 7, in a village at level 9 that has no English name
  assert.deepEqual(pickDistrict([admin('信義區', 7, 'Xinyi District'), admin('西村里', 9)], ['Xinyi District', '信義區']), { name: 'Xinyi District', local: '信義區', same: true });
  for (const level of [6, 7, 8, 9, 10, 11]) assert.equal(pickDistrict([admin('Alfama', level)], ['Alfama'])?.same, true, `level ${level}`);
  assert.equal(pickDistrict([admin('Alfama', 5)], ['Alfama']), null);
  // the finest area that holds the point stays one at 9 to 11, never a coarser one, and in letters the address's is in
  assert.equal(pickDistrict([admin('Lisboa', 7), admin('Estrela', 8)], ['Baixa']), null);
  assert.equal(pickDistrict([admin('新宿区', 7, 'Shinjuku'), admin('百人町一丁目', 10)], ['Okubo', '大久保']), null);
  assert.deepEqual(pickDistrict([admin('Πλάκα', 10), admin('Αθήνα', 9, 'Old Athens')], ['Syntagma', 'Σύνταγμα']), { name: 'Old Athens', local: 'Αθήνα', same: false }, 'the finest with a name in those letters');
  assert.equal(pickDistrict([admin('Kakaʻako', 10)], ['Ala Moana'])?.name, 'Kakaʻako', 'a letter of no script of its own is no other script');
  // an address with no English name of its district has none to lose
  assert.equal(pickDistrict([admin('百人町一丁目', 10)], ['大久保']).name, '百人町一丁目');
  assert.equal(pickDistrict([admin('百人町一丁目', 10)], [undefined, null])?.name, '百人町一丁目');
  // through the command: the query asks for those levels too
  const site = 'tokyo';
  ok(await uw(['new', site, '--asked', '', '--title', 'Tokyo', '--center', SHINJUKU.join(','), '--zoom', '13']));
  for (const [query, id] of [['Golden Gai, Tokyo', 'golden-gai'], ['Okubo Street, Tokyo', 'okubo-street']]) ok(await uw(['add-point', site, '--layer', 'sights', '--query', query, '--near', SHINJUKU.join(','), '--id', id]));
  assert.deepEqual(layerOf(site, 'sights').map((f) => f.properties.area), ['Shinjuku', 'Okubo']);
});

test('a two-city trip: an estimated ride that leaves the afternoon free keeps the second city\'s day, given as a range with no hour; the leg links its station\'s timetable; each base line gives its station\'s distance', async () => {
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
  // the ride: an estimate given as a range from its rail distance, with no hour of arrival, linked to the timetable its
  // station's operator keeps
  const ride = days[2].items[0];
  assert.equal(ride.text, '🚆 Bordeaux → Toulouse · about 2–3.5 h by train (estimate from 265 km; check the timetable)');
  assert.deepEqual([ride.url, ride.source], ['https://rail.example/timetables', 'Rail Operator']);
  // the second city keeps the two days the map expects: the day it is reached takes places
  assert.deepEqual(r.json.stop_days.map((s) => [s.name, s.days, s.expected]), [['Bordeaux', 2, 2], ['Toulouse', 2, 2]]);
  assert.deepEqual(r.json.stop_days.map((s) => s.on_an_estimate), [undefined, ['Sat 28 Nov · Bordeaux → Toulouse']], 'that day rests on the estimate: said');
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

test('the trip guide asks for the places named and the days described, and the reply copies uw validate\'s days, a ride as an estimate, a five-star stay as one', async () => {
  const flat = (rel) => fs.readFileSync(path.join(SKILL, rel), 'utf8').replace(/\s+/g, ' ');
  const md = flat('reference/itinerary.md');
  assert.match(md, /`--asked`, always: `""` for none\)/);
  // a day described: the days in the person's order, "day N" first in the words when they say which, in both guides
  assert.match(md, /a day it describes is one day: `uw plan … --day "<their words>: <id>,<id>"`, the days in the person's order, the words starting with "day N" when they say which \("the first day", "on Friday"\)\./);
  // (a trip of several stops counts its days from the first, travel days too: "the first day in Faro" is not day 1)
  assert.match(flat('reference/several-stops.md'), /is one day, also when the plan runs again: `--day "<their words>: <id>,<id>"`, the days in the person's order, the words starting with "day N" \(the trip's day N, travel days counted\) when they say which \("the first day", "on Friday"\)\./);
  const help = (await uw(['plan', '--help'])).out.replace(/\s+/g, ' ');
  assert.match(help, /--day "<their words>: <id>,<id>,…" \(once per day, in the person's order\): a day the person described/);
  assert.match(help, /Words that start with "day N" \("day 1 the old town": they said "the first day", or its date\) take the plan's day N/);
  assert.match(help, /run again without --day keeps those days, and with --day has only the days it gives \(one kept before and not given again is named, with its --day; --day "" takes them off\)/);
  assert.match(md, /Every day the person asked for is planned or named: one the plan has no day for \(dates of three days over two nights: "5–7 March"\) is the day they travel/);
  assert.match(md, /5\. Each day as `uw validate` printed it last \("Days for the reply, as the plan stands now": copy them;/);
  // an hour of arrival only for a ride whose time a page gave; a day that counts only on a guess is said so
  assert.match(md, /what is sourced \(durations with their timetable, the hour of arrival where the leg gives one\) and what is an estimate: said as one, with the range the plan gives \("about 2–3\.5 h by train, an estimate"\), never as a time; a day that counts only on one is said so, with the timetable to check first\./);
  assert.doesNotMatch(md, /arrive around/);
  assert.match(help, /by its given time \(uw legs --durations\), and the leg then says "leave by mid-morning, arrive around <time>", else by the slow end of its estimate: no hour then, and the plan says that day rests on a guess/);
  assert.match(md, /A stay tagged five stars is named so when the `Assumed:` line says mid-range/);
  assert.match(fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8'), /`uw new sites\/<slug> --title "…" --ask "<ask>" --asked "<places named, not the city>"/);
});

// ---------------------------------------------------------------------------
// A day the person described at a later stop: the day that stop is reached is one of its days to see only after a ride
// that leaves the afternoon free (or when the stop has no full day). A plan put that stop's other places, and a second
// day the person described, on the travel day of a ride of 6.5–10.5 h, and still said the stop had one day to see.
const twoCities = (km, ride = {}) => {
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
  const legs = [Object.assign({ type: 'Feature', geometry: { type: 'LineString', coordinates: [A, B] }, properties: { id: 'leg-1', order: 1, from: 'a', to: 'b', mode: 'train', ...ride } }, { _layer: 'trip' })];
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
  assert.match(one.days[2].items[0].text, /^🚆 Aville → Bville · about [^·]+\(estimate from \d+ km; check the timetable\)$/);
  assert.deepEqual(sightsOn(one.days[3]).sort(), ['b1', 'b2']);
  assert.deepEqual(sightsOn(one.days[2]).sort(), ['b3', 'b4'], 'the other places, on the day it is reached');
  assert.deepEqual(one.no_day, []);
  assert.deepEqual(one.stop_days.find((r) => r.stop === 'b').days, ['Sat 28 Nov · Aville → Bville', 'Sun 29 Nov · Bville']);
  // two described: in the order given, by date
  const two = short([port, hill]);
  assert.deepEqual([two.days[2], two.days[3]].map((d) => sightsOn(d).sort()), [['b1', 'b2'], ['b3', 'b4']]);
  assert.match(two.days[2].text, /Around the old port: /);
  assert.match(two.days[3].text, /^Up the hill: /);
  // one place left for the day it is reached: it takes places once it has two with their own page
  const lone = short([{ title: 'around the old port', refs: new Set(['sights:b1', 'sights:b2', 'sights:b3']) }]);
  assert.deepEqual(sightsOn(lone.days[2]), []);
  assert.deepEqual(lone.no_day, ['sights:b4']);
  const report = stopDaysReport(lone, { expected: [{ name: 'Bville', nights: 2 }], propsOf: (id) => ({ name: id === 'b' ? 'Bville' : 'Aville' }), sightLayers: ['sights'] });
  assert.ok(report.lines.some((l) => /^Sat 28 Nov, the day Bville is reached \(a ride of about [^)]+\), has nothing to see yet, so Bville has 1 day to see of 2: it takes places once Bville has 2 with a page of their own for that day, beside the day the person described \(it has 1\)/.test(l)), report.lines.join('\n'));
});

// ---------------------------------------------------------------------------
// The days the person describes, in the order given and on the day they name. "Day 1 the old town, day 2 the museums,
// day 3 the beach" put the beach on the first day: a stop's full days were handed out before the day of arrival. "The
// first day around the old town" stood under the second day in those very words, and on a trip that comes back to a
// city one described day was split over both visits, "they lie at more than one stop of the trip".
const PORTO = [-8.611, 41.147], LISBON = [-9.139, 38.713];
const spot = (id, at, stop) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: at },
  properties: { id, name: id, stop, source_url: `https://sights.example/${id}`, source: 'sights.example' }, _layer: 'sights' });
const cityStop = (id, name, coord) => ({ id, layer: 'stops', props: { id, name, kind: 'city' }, coord });
/** `n` days in Porto from a Friday, with two places for each word of `names` ("old": old1 and old2), an area each. */
const portoDays = (n, names) => (together) => buildPlan({ stops: [cityStop('porto', 'Porto', PORTO)], nights: [n], start: '2027-05-07', together,
  sights: names.flatMap((w, i) => [1, 2].map((k) => spot(`${w}${k}`, [PORTO[0] + 0.03 * (i + 1) + 0.001 * k, PORTO[1]], 'porto'))) });
const described = (title, ...ids) => ({ title, refs: new Set(ids.map((id) => `sights:${id}`)) });
const areaDay = (title, w) => described(title, `${w}1`, `${w}2`);
/** What is on each day: the words its places' ids start with ("old", "old+sea"). */
const areasOn = (built) => built.days.map((d) => [...new Set(sightsOn(d).map((id) => id.replace(/\d$/, '')))].join('+'));

test('a ride guessed from its distance keeps its range and its places and gives no hour, and the days to see say which day rests on it; a sourced time gives the hour', () => {
  const report = (built, sightLayers = ['sights']) => stopDaysReport(built, { expected: [{ name: 'Bville', nights: 2 }], propsOf: (id) => ({ name: id === 'b' ? 'Bville' : 'Aville' }), sightLayers });
  const rests = 'Sat 28 Nov (Bville) counts as a day to see only if its ride is as short as estimated: say so in the reply, and to check the timetable first.';
  const guessed = twoCities(110)([port, hill]);
  assert.doesNotMatch(JSON.stringify(guessed.days), /arrive around/);
  assert.equal(sightsOn(guessed.days[2]).length, 2, 'its places stay');
  assert.match(report(guessed).lines[0], /Bville 2 of 2 \(Sat 28 Nov, Sun 29 Nov\)\.$/);
  assert.equal(report(guessed).lines[1], rests);
  assert.deepEqual(report(guessed).json.map((r) => r.on_an_estimate), [undefined, ['Sat 28 Nov · Aville → Bville']]);
  // a plan with no places to see yet counts that day the same way
  assert.ok(report(guessed, []).lines.includes(rests));
  // the time a page gave: the hour, and nothing to check first
  const sourced = twoCities(110, { duration: '1h25', duration_min: 85, duration_source: 'Timetable' })([port, hill]);
  assert.equal(sourced.days[2].items[0].text, '🚆 Aville → Bville · 1h25 (Timetable) · leave by mid-morning, arrive around 11:30');
  assert.deepEqual(report(sourced).lines.filter((l) => /estimated/.test(l)), []);
  assert.equal(report(sourced).json[1].on_an_estimate, undefined);
  // a day with nothing on it yet is not counted, and the day of a long ride is the ride's: neither rests on the guess
  for (const built of [twoCities(110)([described('around the old port', 'b1', 'b2', 'b3')]), twoCities(820)([port])]) {
    assert.deepEqual(report(built).lines.filter((l) => l === rests), []);
  }
});

test('the days the person describes come in the order given, by date, on one base and over two cities', () => {
  const three = portoDays(3, ['old', 'art', 'sea']);
  const all = three([areaDay('the old town', 'old'), areaDay('the museums', 'art'), areaDay('the beach', 'sea')]);
  assert.deepEqual(all.days.map((d) => d.title), ['Fri 7 May · Porto', 'Sat 8 May · Porto', 'Sun 9 May · Porto']);
  assert.deepEqual(areasOn(all), ['old', 'art', 'sea']);
  assert.match(all.days[0].text, /^Arrive in Porto; night 1 of 3\. The old town: /);
  assert.match(all.days[2].text, /^The beach: /);
  assert.deepEqual(areasOn(three([areaDay('the beach', 'sea'), areaDay('the old town', 'old'), areaDay('the museums', 'art')])), ['sea', 'old', 'art']);
  assert.deepEqual(areasOn(portoDays(2, ['old', 'sea'])([areaDay('the old town', 'old'), areaDay('the beach', 'sea')])), ['old', 'sea'], 'two on a stay of two days');
  // fewer described than days: the stop's first full days, as before, and the other places on the other days
  assert.deepEqual(areasOn(three([areaDay('the beach', 'sea')])), ['old', 'sea', 'art']);
  assert.deepEqual(areasOn(three([areaDay('the beach', 'sea'), areaDay('the old town', 'old')])), ['art', 'sea', 'old']);
  // four days over two cities, each described, the second city reached after a short ride
  const four = twoCities(110)([described('the old town', 'a1', 'a2'), described('the museums', 'a3', 'a4'), port, hill]);
  assert.deepEqual(four.days.slice(0, 4).map((d) => sightsOn(d).sort()), [['a1', 'a2'], ['a3', 'a4'], ['b1', 'b2'], ['b3', 'b4']]);
});

test('words that start with "day N" mean the plan\'s day N; the day\'s text leaves the number to its date', () => {
  const three = portoDays(3, ['old', 'art', 'sea']);
  // "the first day around the old town", the two others open
  const first = three([areaDay('day 1 around the old town', 'old')]);
  assert.deepEqual(sightsOn(first.days[0]).sort(), ['old1', 'old2']);
  assert.match(first.days[0].text, /^Arrive in Porto; night 1 of 3\. Around the old town: /);
  assert.deepEqual(areasOn(first).slice(1).sort(), ['art', 'sea'], 'the other days take the other places');
  // two of three named, the last one open; the number's forms; given out of order, with one that names no day
  assert.deepEqual(areasOn(three([areaDay('day 1, the old town', 'old'), areaDay('Day 2: the beach', 'sea')])), ['old', 'sea', 'art']);
  const mixed = three([areaDay('day 3 the beach', 'sea'), areaDay('the museums', 'art'), areaDay('day 1 the old town', 'old')]);
  assert.deepEqual(areasOn(mixed), ['old', 'art', 'sea']);
  assert.match(mixed.days[2].text, /^The beach: /);
  // the plan's own separator after the number is no part of their words
  assert.match(three([areaDay('Day 3 · the beach', 'sea')]).days[2].text, /^The beach: /);
  // the number alone names the day, whose text is its places
  const bare = three([areaDay('day 2', 'sea')]);
  assert.deepEqual(sightsOn(bare.days[1]).sort(), ['sea1', 'sea2']);
  assert.equal(bare.days[1].text, 'sea1 · sea2');
  // "a day trip" names no day
  assert.deepEqual(areasOn(three([areaDay('day trip to the beach', 'sea')])), ['old', 'sea', 'art']);
  // the day a later stop is reached after a short ride is one of its days
  const ride = twoCities(110)([{ ...hill, title: 'day 3 up the hill' }]);
  assert.deepEqual(sightsOn(ride.days[2]).sort(), ['b3', 'b4']);
  assert.deepEqual(sightsOn(ride.days[3]).sort(), ['b1', 'b2']);
});

test('a day number the plan cannot give is said, with why: no such day, taken, a travel day, another stop\'s day; its places still get a day, whose text claims no number', () => {
  const said = (built, together) => {
    const days = describedDays({ days: built.days, together: together.map((t) => ({ title: t.title, refs: [...t.refs] })) });
    return days.map((t) => [t.on.join(' + ').replace(/ · .*/, ''), dayNotTheirs(t, days, built.days)]);
  };
  const groups = [areaDay('day 5 the beach', 'sea'), areaDay('day 1 the old town', 'old'), areaDay('day 1 the museums', 'art')];
  const three = portoDays(3, ['old', 'art', 'sea'])(groups);
  assert.deepEqual(areasOn(three), ['old', 'sea', 'art']);
  assert.deepEqual(said(three, groups), [['Sat 8 May', { day: 5, why: 'the plan has 3 days' }], ['Fri 7 May', null], ['Sun 9 May', { day: 1, why: 'another day they described has it' }]]);
  assert.match(three.days[1].text, /^The beach: /);
  // the travel day of a long ride, the day the traveller leaves, a day at the other stop
  const long = twoCities(820);
  for (const [n, why] of [[3, 'that is a travel day, Sat 28 Nov · Aville → Bville'], [5, 'that is Mon 30 Nov · Bville: depart'], [1, 'that is Thu 26 Nov · Aville'], [0, 'the plan has 5 days']]) {
    const asked = [{ ...port, title: `day ${n} around the old port` }];
    const built = long(asked);
    assert.deepEqual(sightsOn(built.days[3]).sort(), ['b1', 'b2']);
    assert.match(built.days[3].text, /^Around the old port: /);
    assert.deepEqual(said(built, asked), [['Sun 29 Nov', { day: n, why }]]);
  }
  // with no day left at their stop, the places are on none, and the number is said too
  const both = [port, { ...hill, title: 'day 3 up the hill' }];
  const built = long(both);
  assert.deepEqual(built.no_day, ['sights:b3', 'sights:b4']);
  assert.deepEqual(said(built, both), [['Sun 29 Nov', null], ['', { day: 3, why: 'that is a travel day, Sat 28 Nov · Aville → Bville' }]]);
});

test('uw plan puts the described days on the days asked, keeps them when planned again or moved a week, and says each number it could not give', async () => {
  const site = 'porto-days';
  ok(await uw(['new', site, '--asked', '', '--title', 'Porto in 3 days', '--center', PORTO.join(','), '--zoom', '13', '--expect', 'Porto:3']));
  ok(await uw(['add-point', site, '--layer', 'stops', '--at', PORTO.join(','), '--name', 'Porto', '--kind', 'city', '--id', 'porto', '--props', '{"nights":3}']));
  for (const [i, w] of ['old', 'art', 'sea'].entries()) for (const k of [1, 2]) {
    ok(await pinAt(site, { id: `${w}${k}`, name: `${w} place ${k}`, at: [PORTO[0] + 0.03 * (i + 1) + 0.001 * k, PORTO[1]], page: `https://sights.example/${w}${k}` }, { stop: 'porto' }));
  }
  const plan = (more = [], { start = '2027-05-07', nights = '3' } = {}) => uw(['plan', site, '--stops', 'stops', '--ids', 'porto', '--nights', nights, '--start', start, '--sights', 'sights', ...more]);
  const areas = () => areasOn(cfgOf(site).plan);
  // refused for a day short of places: the days stand as a draft a reply may need, so the number is said there too
  const short = await plan(['--day', 'day 6 the beach: sea1,sea2'], { nights: '4' });
  assert.equal(short.code, 2, short.out + short.err);
  assert.match(short.err, /^REFUSED: /);
  assert.match(short.err, /^The day the person described \("day 6 the beach"\) is Sat 8 May · Porto, with each of its places \(not day 6: the plan has 4 days; say so in the reply\)\.$/m);
  const first = ok(await plan(['--day', 'day 3 the beach: sea1,sea2', '--day', 'day 1 the old town: old1,old2']));
  assert.deepEqual(areas(), ['old', 'art', 'sea']);
  assert.match(first.out, /^The day the person described \("day 1 the old town"\) is Fri 7 May · Porto, with each of its places\.$/m);
  // kept without --day, on the same day of the trip a week later
  ok(await plan([], { start: '2027-05-14' }));
  assert.deepEqual(areas(), ['old', 'art', 'sea']);
  assert.equal(cfgOf(site).plan.days[0].title, 'Fri 14 May · Porto');
  // a shorter trip has no day 3: said, and the day keeps its places
  const two = ok(await plan(['--per-day', '4'], { nights: '2' }));
  assert.match(two.out, /^The day the person described \("day 3 the beach"\) is Sat 8 May · Porto, with each of its places \(not day 3: the plan has 2 days; say so in the reply\)\.$/m);
  // twice the same number, in both outputs
  const days = ['--day', 'day 1 the old town: old1,old2', '--day', 'day 1 the beach: sea1,sea2'];
  const twice = ok(await plan(days));
  assert.match(twice.out, /^The day the person described \("day 1 the beach"\) is Sat 8 May · Porto, with each of its places \(not day 1: another day they described has it; say so in the reply\)\.$/m);
  assert.deepEqual(ok(await plan([...days, '--json'])).json.described_days, [{ title: 'day 1 the old town', on: ['Fri 7 May · Porto'] },
    { title: 'day 1 the beach', on: ['Sat 8 May · Porto'], not_day: { day: 1, why: 'another day they described has it' } }]);
  // one place in two of them: on the first one's day, and the second says why it is split
  const shared = ok(await plan(['--day', 'the old town: old1,old2', '--day', 'the beach: old2,sea1,sea2']));
  assert.match(shared.out, /^The places the person described together \("the beach"\) sit on different days: .*: old place 2 is in another day they described too \(name each place in one --day\)\.$/m);
});

test('a trip that comes back to a city: a day the person described is whole, on the first visit with a day free, and the stop\'s other places still have theirs', () => {
  const round = (nights, together) => {
    const stops = [cityStop('lisbon', 'Lisbon', LISBON), cityStop('porto', 'Porto', PORTO), cityStop('lisbon', 'Lisbon', LISBON)];
    const near = (c, i) => [c[0] + 0.002 * i, c[1]];
    const sights = [...['x1', 'castle1', 'x2', 'castle2', 'x3', 'castle3', 'x4', 'castle4'].map((id, i) => spot(id, near(LISBON, i), 'lisbon')), ...['p1', 'p2', 'p3'].map((id, i) => spot(id, near(PORTO, i), 'porto'))];
    return buildPlan({ stops, nights, start: '2026-11-26', sights, together });
  };
  const castle = described('around the castle', 'castle1', 'castle2', 'castle3', 'castle4');
  for (const nights of [[2, 2, 2], [1, 2, 3], [3, 1, 1]]) {
    const built = round(nights, [castle]);
    const holds = built.days.filter((d) => sightsOn(d).some((id) => id.startsWith('castle')));
    assert.equal(holds.length, 1, `${nights}: ${built.days.map((d) => `${d.title}: ${sightsOn(d)}`).join(' | ')}`);
    assert.deepEqual(sightsOn(holds[0]).sort(), ['castle1', 'castle2', 'castle3', 'castle4']);
    assert.ok(built.days.indexOf(holds[0]) < nights[0], 'on the first visit');
    assert.deepEqual(built.days.flatMap(sightsOn).sort(), ['castle1', 'castle2', 'castle3', 'castle4', 'p1', 'p2', 'p3', 'x1', 'x2', 'x3', 'x4'], `every place on a day (${nights})`);
    assert.deepEqual(built.no_day, []);
  }
  // named by its number, the second visit's day
  const back = round([2, 2, 2], [{ ...castle, title: 'day 6 around the castle' }]);
  assert.deepEqual(sightsOn(back.days[5]).sort(), ['castle1', 'castle2', 'castle3', 'castle4']);
  assert.equal(back.days.flatMap(sightsOn).length, 11);
  // ten places at the city and one day described: the last visit takes what the first had no room for (a plan left the
  // tenth on no day, "each day already has --per-day 3", while each day of the second visit had two)
  const ten = Array.from({ length: 10 }, (_, i) => spot(`l${i}`, [LISBON[0] + 0.006 * i, LISBON[1] + 0.003 * (i % 3)], 'lisbon'));
  const trip = () => [cityStop('lisbon', 'Lisbon', LISBON), cityStop('porto', 'Porto', PORTO), cityStop('lisbon', 'Lisbon', LISBON)];
  const many = buildPlan({ stops: trip(), nights: [2, 1, 3],
    start: '2027-05-07', sights: [...ten, spot('p1', PORTO, 'porto')], together: [described('one day around the old town', 'l0', 'l1')] });
  assert.deepEqual(sightsOn(many.days[1]), ['l0', 'l1']);
  assert.deepEqual(many.days.flatMap(sightsOn).filter((id) => id !== 'p1').sort(), ten.map((f) => f.properties.id).sort(), many.days.map((d) => `${d.title}: ${sightsOn(d)}`).join(' | '));
  assert.deepEqual(many.no_day, []);
  // with no day described too: of eight places, the one night of the first visit holds three, the last visit the other
  // five (it took only its share, four, and left one on no day beside a day of two)
  const plain = buildPlan({ stops: trip(), nights: [1, 1, 3], start: '2027-05-07', sights: ten.slice(0, 8) });
  assert.deepEqual(plain.days.flatMap(sightsOn).sort(), ten.slice(0, 8).map((f) => f.properties.id).sort(), plain.days.map((d) => `${d.title}: ${sightsOn(d)}`).join(' | '));
});

test('a --day has only the days it gives: one described before and not given again is named, with the --day that keeps it, on a draft too', async () => {
  const site = 'porto-again';
  ok(await uw(['new', site, '--asked', '', '--title', 'Porto in 3 days', '--center', PORTO.join(','), '--zoom', '13', '--expect', 'Porto:3']));
  ok(await uw(['add-point', site, '--layer', 'stops', '--at', PORTO.join(','), '--name', 'Porto', '--kind', 'city', '--id', 'porto', '--props', '{"nights":3}']));
  for (const [i, w] of ['old', 'art', 'sea'].entries()) for (const k of [1, 2, ...(w === 'art' ? [3] : [])]) {
    ok(await pinAt(site, { id: `${w}${k}`, name: `${w} place ${k}`, at: [PORTO[0] + 0.03 * (i + 1) + 0.001 * k, PORTO[1]], page: `https://sights.example/${w}${k}` }, { stop: 'porto' }));
  }
  const plan = (more = [], nights = '3') => uw(['plan', site, '--stops', 'stops', '--ids', 'porto', '--nights', nights, '--start', '2027-05-07', '--sights', 'sights', ...more]);
  const gone = /^No longer kept as (a day|days) the person described/m;
  // refused as a draft (a day short of places), then the next day the person adds given alone: the draft has only it now
  assert.equal((await plan(['--day', 'the old town: old1,old2'], '4')).code, 2);
  const draft = await plan(['--day', 'the beach: sea1,sea2'], '4');
  assert.equal(draft.code, 2, draft.out + draft.err);
  assert.match(draft.err, /^No longer kept as a day the person described \(a --day replaces all the days given before\): --day "the old town: sights:old1,sights:old2"\. Run this command again with it too, unless the person no longer wants that day\.$/m);
  assert.deepEqual(cfgOf(site).plan.together.map((t) => t.title), ['the beach']);
  // both given: nothing to say; then a third day alone: both named
  assert.doesNotMatch(ok(await plan(['--day', 'the old town: old1,old2', '--day', 'the beach: sea1,sea2'])).out, gone);
  const third = ok(await plan(['--day', 'the museums: art1,art2']));
  assert.match(third.out, /^No longer kept as days the person described \(a --day replaces all the days given before\): --day "the old town: sights:old1,sights:old2" --day "the beach: sights:sea1,sights:sea2"\. Run this command again with them too, unless the person no longer wants those days\.$/m);
  // a day given again with a place more is that day; in the JSON, the day no longer kept
  assert.doesNotMatch(ok(await plan(['--day', 'the museums: art1,art2,art3'])).out, gone);
  assert.deepEqual(ok(await plan(['--day', 'the beach: sea1,sea2', '--json'])).json.no_longer_described, [{ title: 'the museums', refs: ['sights:art1', 'sights:art2', 'sights:art3'] }]);
  // --day "" takes them off, as asked: nothing to say
  const off = ok(await plan(['--day', '']));
  assert.doesNotMatch(off.out, gone);
  assert.equal(cfgOf(site).plan.together, undefined);
});

test('a day the person described with one place, refused: the refusal says the place added for it goes in its --day, and names no other short day so', async () => {
  const site = 'porto-castle';
  ok(await uw(['new', site, '--asked', '', '--title', 'Porto in 3 days', '--center', PORTO.join(','), '--zoom', '13', '--expect', 'Porto:3']));
  ok(await uw(['add-point', site, '--layer', 'stops', '--at', PORTO.join(','), '--name', 'Porto', '--kind', 'city', '--id', 'porto', '--props', '{"nights":3}']));
  for (const [id, name, at] of [['castle', 'Cheese Castle', [-8.6895, 41.1691]], ['cathedral', 'Porto Cathedral', [-8.6112, 41.1428]], ['riverside', 'Ribeira Riverside', [-8.6135, 41.1406]],
    ['soares', 'Soares Museum', [-8.6213, 41.1478]], ['art', 'Serralves Museum', [-8.6596, 41.1597]]]) ok(await pinAt(site, { id, name, at, page: `https://sights.example/${id}` }, { stop: 'porto' }));
  // "on Friday the castle": a place added near it would go to another day, and the same refusal came back each time
  const r = await uw(['plan', site, '--stops', 'stops', '--ids', 'porto', '--nights', '3', '--start', '2027-05-07', '--sights', 'sights', '--day', 'day 1 the castle: castle', '--json']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.deepEqual(r.json.short_days.map((d) => d.title), ['Fri 7 May · Porto', 'Sun 9 May · Porto']);
  const line = 'Fri 7 May · Porto is a day the person described: it holds only the places its --day names, so add the new place\'s id to that --day too.';
  assert.ok(r.err.split('\n').includes(line), r.err);
  assert.ok(r.json.next.split('\n').includes(line));
  assert.doesNotMatch(r.err, /Sun 9 May · Porto is a day the person described/);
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

test('every example and hint that makes a map gives --asked', async () => {
  const files = [path.join(HERE, '..', 'README.md'), path.join(SKILL, 'SKILL.md'), UW, ...fs.readdirSync(path.join(SKILL, 'reference')).filter((f) => f.endsWith('.md')).map((f) => path.join(SKILL, 'reference', f)),
    ...fs.readdirSync(path.join(SKILL, 'scripts', 'lib')).filter((f) => f.endsWith('.mjs')).map((f) => path.join(SKILL, 'scripts', 'lib', f))];
  const without = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    // a command that makes a site: `uw new <dir> …`, its folder a placeholder, a path or a slug (a flag named in a
    // sentence, "uw new --expect", and "uw new … --expect" are no such command)
    for (const m of text.matchAll(/uw(?:\.mjs)? new (\S+)([^\n`]*)/g)) {
      if (!/^(trip|<[^>]+>|\$\{[^}]+\}|[\w.<>-]*\/[\w<>/.-]*|[a-z][\w]*-[\w-]+|[A-Z])/.test(m[1]) || /--asked/.test(m[0])) continue;
      // "uw new <dir> ...": more options; "(the same options)": the command it ran, again
      if (/^ (\.\.\.|…)/.test(m[2]) || /\(the same options/.test(m[2])) continue;
      without.push(`${path.relative(path.join(HERE, '..'), f)}: ${m[0].slice(0, 70)}`);
    }
  }
  assert.deepEqual(without, []);
  // the one "uw help" prints makes a map as printed, with a coordinate from geocode in it
  const line = ok(await uw(['help'])).out.match(/^ *uw\.mjs (new .+)$/m)[1].replace('<lng,lat from geocode>', PRAGUE.join(','));
  ok(await uw([...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2])));
  assert.equal(cfgOf('trip').title, 'Taipei stay');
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
