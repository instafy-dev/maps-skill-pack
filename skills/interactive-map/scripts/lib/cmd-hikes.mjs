// Two stages: inexpensive discovery, then a local shortlist with actual trail geometry and guide facts.
import fs from 'node:fs';
import path from 'node:path';
import { makeOut, parseArgs, parseLngLat, haversine, geomBBox, readJSON, writeJSON, round6, UsageError, UserError } from './util.mjs';
import { openSite, withSiteLock } from './site.mjs';
import { overpass } from './net.mjs';
import { readTrack } from './hike-track.mjs';
import { validPhoto, MAX_PHOTOS } from '../../starter/engine/place-media.mjs';

export const help = `hikes <dir> --near lng,lat [--radius 4000] [--json]
  Find named OpenStreetMap walks and hiking routes passing near a public place. Research leads only.
  hikes <dir> --file hikes.json [--minutes 120] [--max-minutes 150] [--max-ascent 400] [--difficulty easy] [--json]
  Show up to three published hikes. Match hard limits first, then prefer the nearest walking time.
  The local file is an array of guides with title, start, source, source_url, duration_min, ascent_m,
  difficulty (easy, moderate, hard or unknown), track (relative GPX or GeoJSON filename).
  See reference/hikes.md for track segments, stops, photos, conditions and follow-ups.`;

const requireThat = (ok, detail) => { if (!ok) throw new UserError(detail); };
const word = (s, max = 120) => typeof s === 'string' && s.trim() && s.length <= max && !/[\x00-\x1f<>]/.test(s);
const grades = ['easy', 'moderate', 'hard', 'unknown'];
function link(s) {
  if (!word(s, 2000) || !s.startsWith('https://') || /\s/.test(s)) return false;
  try { const u = new URL(s); return !u.username && !u.password; } catch { return false; }
}

async function nearby(args, out) {
  const [lon, lat] = parseLngLat(args.near, 'near'), r = args.radius ?? 4000;
  if (!Number.isInteger(r) || r < 100 || r > 10000) throw new UsageError('--radius must be 100–10000 metres');
  const query = `relation(around:${r},${lat},${lon})["type"="route"]["route"~"^(hiking|foot)$"]["name"];out tags 40;`;
  const data = await overpass(query, { timeoutS: 15, quick: true });
  const candidates = data.elements.filter(x => x?.type === 'relation' && word(x.tags?.name, 240) && Number.isSafeInteger(x.id) && x.id > 0).map(({ id, tags }) => ({
    name: tags.name, ref: tags.ref, network: tags.network, distance_tag: tags.distance,
    url: 'https://www.openstreetmap.org/relation/' + id,
  }));
  const note = 'OpenStreetMap leads only. Verify the trail, full length, access and conditions with a local guide. No map changes.';
  out.result({ ok: true, candidates, note }, [note, ...candidates.map(x => JSON.stringify(x))]);
}

// Keep both the candidate list and all track references inside the project. Reject symlink escapes, including parents.
function localFile(parent, file, limit) {
  requireThat(typeof file === 'string' && file && !path.isAbsolute(file) && !file.split(/[\\/]/).includes('..'), 'Use a relative path inside the project');
  const name = fs.realpathSync(path.resolve(parent, file));
  requireThat(name.startsWith(parent + path.sep), 'File is outside the project or guide folder');
  const stat = fs.statSync(name);
  requireThat(stat.isFile() && stat.size <= limit, 'Expected a local file up to ' + limit + ' bytes');
  return name;
}

const matchesDistance = (km, published) => km > 0 && Math.abs(km - published) < Math.max(0.15, published * 0.1);
export function hikeProblem(h, geometry) {
  if (!word(h?.source, 40) || !link(h.source_url) || [h.status_url, h.weather_url].some(s => s !== undefined && !link(s)))
    return 'Supply a guide publisher, its HTTPS source_url and valid HTTPS links';
  if (!grades.includes(h.difficulty) || !Number.isInteger(h.duration_min) || h.duration_min <= 0 ||
      !Number.isInteger(h.ascent_m) || h.ascent_m < 0 || !Number.isFinite(h.distance_km) || h.distance_km <= 0)
    return 'Check the grade, total walking minutes, distance and ascent from the guide';
  if (h.profile !== undefined && (!Array.isArray(h.profile) || h.profile.length < 2 || h.profile.length > 161 ||
      h.profile.some((p, i) => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || p[1] < -500 || p[1] > 9000 ||
        (i ? p[0] < h.profile[i - 1][0] : p[0] !== 0)) || !matchesDistance(h.profile.at(-1)[0], h.distance_km)))
    return 'Invalid elevation profile';
  if (geometry?.type === 'LineString') {
    try {
      const { distance } = readTrack(JSON.stringify(geometry));
      if (!matchesDistance(distance, h.distance_km)) return 'Track length does not match the guide';
    } catch (e) { return e.message; }
  }
}

function prepare(item, folder, index) {
  const id = 'hike-' + index;
  requireThat(word(item?.title, 80) && word(item.start) && (!item.finish || word(item.finish)), 'Each guide needs a short title and starting point');
  for (const [key, limit] of [['text', 140], ['note', 120]]) {
    if (item[key] !== undefined) requireThat(word(item[key], limit), key + ' must be a short line up to ' + limit + ' characters');
  }
  const track = readTrack(fs.readFileSync(localFile(folder, item.track, 4e6), 'utf8'), item.segment);
  const { line, distance, profile, waypoints } = track;
  const { source, source_url, duration_min, ascent_m, difficulty, weather_url, status_url } = item;
  const distance_km = item.distance_km ?? Math.round(distance * 100) / 100;
  const hike = { source, source_url, duration_min, ascent_m, difficulty, distance_km, profile, weather_url, status_url };
  if (Number.isFinite(distance_km) && distance_km > 0) requireThat(matchesDistance(distance, distance_km),
    item.title + ': track is ' + distance.toFixed(2) + ' km. Check the guide distance and segment');
  const error = hikeProblem(hike);
  requireThat(!error, error);
  const points = [], items = [];
  function pin(coordinates, key, name, extra = {}) {
    const properties = { id: id + '-' + key, name, source, source_url, ...extra };
    points.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });
    const ref = { layer: 'trailheads', id: properties.id };
    items.push({ ref, text: name, note: extra.note, ...(extra.source_url ? { url: extra.source_url, source: extra.source } : {}) });
    return ref;
  }
  const focus = pin(line[0], 'start', item.start, { kind: 'trailhead', note: item.access });
  if (item.access != null) requireThat(word(item.access), 'Use a short access note');
  const stops = item.stops ?? [];
  requireThat(Array.isArray(stops) && stops.length <= 12, 'Use up to 12 track stops');
  let prev = 0;
  for (const stop of stops) {
    requireThat(word(stop?.name) && (stop.note === undefined || word(stop.note)) && (stop.kind === undefined || word(stop.kind, 32)), 'Check the stop name and note');
    const { name, note, kind, gallery, gallery_url } = stop;
    if (gallery !== undefined) requireThat(Array.isArray(gallery) && gallery.length <= MAX_PHOTOS && gallery.every(validPhoto), 'Check photo links, alt and credit');
    if (gallery_url !== undefined) requireThat(link(gallery_url), 'Invalid photo page');
    if (stop.source_url !== undefined || stop.source !== undefined) requireThat(link(stop.source_url) && word(stop.source, 40), 'Give the stop publisher and its HTTPS source_url');
    const point = waypoints.get(stop.waypoint);
    requireThat(point?.every(Number.isFinite) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) < 85, name + ': no unique matching GPX waypoint');
    const nearest = line.reduce((best, p, i) => haversine(point, p) < haversine(point, line[best]) ? i : best, 0);
    requireThat(nearest > prev && haversine(point, line[nearest]) <= 60, name + ': waypoint off track or out of order');
    prev = nearest;
    pin(point.map(round6), points.length, name, { note, kind, gallery_url,
      gallery: gallery?.map(({ url, page, alt, credit }) => ({ url, page, alt, credit })), ...(stop.source_url ? { source: stop.source, source_url: stop.source_url } : {}) });
  }
  const finish = haversine(line[0], line.at(-1)) > 60;
  if (finish) pin(line.at(-1), 'end', item.finish || 'End of trail', { kind: 'trailhead' });
  const day = { title: item.title, text: item.text, note: item.note, focus, items, route: id, hike };
  const route = { type: 'Feature', geometry: { type: 'LineString', coordinates: line },
    properties: { id, name: item.title, mode: 'foot', from: focus.id, to_name: finish ? items.at(-1).text : item.start,
      distance_km, duration_min, source, source_url } };
  return { day, points, route };
}

export async function run(argv) {
  const args = parseArgs(argv, { file: 'string', near: 'string', radius: 'number', minutes: 'number', 'max-minutes': 'number',
    'max-ascent': 'number', difficulty: 'string' }, { positionals: [1, 1], command: 'hikes' });
  const out = makeOut(args), root = fs.realpathSync('.');
  if (!!args.near === !!args.file) throw new UsageError('Choose --near for discovery or --file for a shortlist');
  const siteRoot = fs.realpathSync(args._[0]);
  requireThat(siteRoot === root || siteRoot.startsWith(root + path.sep), 'Use a map inside the current project');
  for (const name of ['map.config.json', '.gitignore', '.uwcache']) {
    requireThat(!fs.lstatSync(path.join(siteRoot, name), { throwIfNoEntry: false })?.isSymbolicLink(), 'Refusing a symlinked site file');
  }
  const site = openSite(args._[0]);
  if (args.near) {
    if (['minutes', 'max-minutes', 'max-ascent', 'difficulty'].some(k => k in args)) throw new UsageError('Apply limits to verified guides with --file');
    return nearby(args, out);
  }
  if (args.radius !== undefined || (args.difficulty && !grades.includes(args.difficulty)) ||
      ['minutes', 'max-minutes', 'max-ascent'].some(k => k in args && (!Number.isInteger(args[k]) || args[k] < (k === 'max-ascent' ? 0 : 1))))
    throw new UsageError('Check --difficulty and whole-number time or ascent limits. Use --radius with --near');
  const file = localFile(root, args.file, 512000);
  const guides = readJSON(file);
  requireThat(Array.isArray(guides) && guides.length && guides.length <= 20, 'Expected 1–20 hiking guides');
  const choices = guides.map((item, i) => prepare(item, path.dirname(file), i + 1))
    .filter(({ day: { hike: h } }) => (!args.difficulty || h.difficulty === args.difficulty) &&
      h.ascent_m <= (args['max-ascent'] ?? Infinity) && h.duration_min <= (args['max-minutes'] ?? Infinity));
  if (args.minutes) choices.sort((a, b) => Math.abs(a.day.hike.duration_min - args.minutes) - Math.abs(b.day.hike.duration_min - args.minutes));
  const picks = choices.slice(0, 3);
  if (!picks.length) throw new UserError('No matching hike. The map is unchanged.', 2);
  const days = picks.map(x => x.day);
  // One atomic config replacement. Inline layers keep follow-up changes from leaving stale tracks on disk.
  withSiteLock(site, () => {
    const cfg = readJSON(site.cfgPath);
    requireThat(!cfg.question && !cfg.compare && (!cfg.plan || cfg.plan.kind === 'hikes'), 'Keep the existing plan. Create a separate hiking map');
    const layers = cfg.layers.filter(l => l.data?.uw?.cmd !== 'hikes');
    const fc = features => ({ type: 'FeatureCollection', uw: { cmd: 'hikes' }, features });
    const managed = picks.map(({ day, route }, i) => ({
      id: day.route, title: day.title, type: 'route', group: 'Hiking routes', visible: i === 0, animate: true,
      style: { color: 'route' }, data: fc([route]),
    }));
    managed.push({ id: 'trailheads', title: 'Trail stops', type: 'points', list: false, data: fc(picks.flatMap(x => x.points)) });
    requireThat(!layers.some(l => managed.some(m => l.id === m.id)), 'A layer already uses a hiking layer id. Keep the existing map');
    cfg.layers = [...layers, ...managed];
    cfg.plan = { kind: 'hikes', title: 'Hikes', days };
    let [w, s, e, n] = geomBBox({ type: 'MultiLineString', coordinates: picks.map(x => x.route.geometry.coordinates) });
    // Straight north-south and east-west tracks still need non-empty view bounds.
    if (w === e) { w = Math.max(-180, w - 0.0001); e = Math.min(180, e + 0.0001); }
    if (s === n) { s -= 0.0001; n += 0.0001; }
    cfg.view = { ...cfg.view, center: [round6((w + e) / 2), round6((s + n) / 2)], zoom: 15, bounds: [[w, s], [e, n]] };
    writeJSON(site.cfgPath, JSON.parse(JSON.stringify(cfg)), { pretty: true });
  });
  const hikes = days.map(({ title, hike: { profile, ...info } }) => ({ title, ...info }));
  const note = 'Alternatives, in order. Check current conditions, closures and hut hours before setting off.';
  out.result({ ok: true, hikes, note }, [note, ...hikes.map(h => h.title + ' · ' + h.distance_km + ' km · ' + h.duration_min + ' min · +' + h.ascent_m + ' m · ' + h.source_url)]);
}
