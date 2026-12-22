// A bounded, attributed snapshot. The viewer never sends a GPS fix or a viewport to Overpass.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, makeOut, readJSON, writeJSON, writeGeoJSON, bboxAround, parseBBox, bboxAreaKm2,
  round6, lineLengthM, UserError, UsageError } from './util.mjs';
import { layerPath, openSite, viewBounds, withSiteLock } from './site.mjs';
import { overpass } from './net.mjs';
import { outdoorData } from './outdoor-data.mjs';
import { snapshotProblem } from '../../starter/engine/outdoor-snapshot.mjs';

export const help = `outdoor <dir> [--mode hiking|cycling] [--bbox west,south,east,north] [--file extract.json] [--json]
  Add local hiking trails, cycling routes and outdoor places to a trip. Mode sets the initial overlay.
  By default query OpenStreetMap around the saved plan bounds plus 2 km, up to 300 km².
  --file reads a local Overpass JSON response (relations and way geometries, point nodes or way centres).
  Keep inputs outside the served site. No update on unavailable or empty results.
  outdoor <dir> --inspect r123 [--json]
  Read local distances, mapped section ends or place coordinates as [longitude,latitude].
  Section ends may be clipped. Verify access separately.`;

const file = 'data/outdoor.geojson';
const fail = message => { throw new UserError(message); };
const modes = ['hiking', 'cycling'];
export function checkSite(dir) {
  const root = fs.realpathSync('.'), dest = fs.realpathSync(path.resolve(dir));
  if (dest !== root && !dest.startsWith(root + path.sep)) fail('Use a map inside the current project');
  for (const name of ['map.config.json', '.gitignore', '.uwcache', '.uwcache/turn.json', '.uwcache/write.lock',
    '.uwcache/running', '.uwcache/running/' + process.pid + '.json', 'data', file]) {
    const p = path.join(dest, name);
    if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) fail('Refusing a symlinked site file');
  }
  return dest;
}

function readExtract(name, site) {
  if (path.isAbsolute(name) || name.split(/[\\/]/).includes('..')) fail('Use a relative extract path in the current project');
  const p = fs.realpathSync(name);
  if (!p.startsWith(fs.realpathSync('.') + path.sep) || p.startsWith(fs.realpathSync(site.dir) + path.sep) ||
      path.resolve(name).startsWith(site.dir + path.sep))
    fail('Keep the local extract inside this project and outside the served site');
  const st = fs.statSync(p);
  if (!st.isFile() || st.size > 32000000) fail('Use an Overpass JSON extract up to 32 MB');
  return readJSON(p);
}

function region(site, bbox) {
  if (bbox) return parseBBox(bbox);
  const b = viewBounds(site);
  if (!b) throw new UsageError('Fit the map first or supply --bbox from a public map area');
  return parseBBox([...bboxAround(b, 2000).slice(0, 2), ...bboxAround(b.slice(2), 2000).slice(2)].map(round6).join(','));
}

function query([w,s,e,n]) {
  const b = [s,w,n,e].join(',');
  return `rel["type"="route"]["route"~"^(hiking|foot|bicycle|mtb)$"](${b})->.rels;
.rels out body;
rel(br.rels)["type"="superroute"];out body;
way(r.rels)(${b});out geom(${b});
(nw["tourism"~"^(alpine_hut|wilderness_hut|viewpoint)$"](${b});
nw["amenity"="shelter"](${b});nw["natural"="spring"](${b}););out center;`;
}

export function readOutdoor(dir, cfg) {
  const folder = checkSite(dir);
  if (cfg.outdoor?.data !== file || !modes.includes(cfg.outdoor.mode)) fail('Missing or invalid Outdoor settings');
  const fc = readJSON(path.join(folder, file));
  const problem = snapshotProblem(fc);
  if (problem) fail(problem);
  return fc;
}

export async function run(argv) {
  const args = parseArgs(argv, { mode: 'string', bbox: 'string', file: 'string', inspect: 'string' },
    { positionals: [1, 1], command: 'outdoor' });
  const dir = args._[0], out = makeOut(args);
  checkSite(dir);
  const site = openSite(dir);
  if (args.inspect) {
    if (args.file || args.bbox || args.mode) throw new UsageError('Use --inspect alone to read a saved feature');
    const fc = readOutdoor(dir, site.config);
    const f = fc.features.find(f => f.properties.id === args.inspect);
    if (!f) throw new UserError('No matching feature in this snapshot', 2);
    const { type, coordinates } = f.geometry;
    const lines = type === 'Point' ? [] : type === 'LineString' ? [coordinates] : coordinates;
    const sections = lines.map((line, i) => ({
      section: i + 1, metres: Math.round(lineLengthM(line)), start: line[0], end: line.at(-1),
    }));
    const note = type === 'Point'
      ? 'Mapped position [longitude, latitude]. Check access and conditions before using it.'
      : 'Mapped section ends [longitude, latitude] may be clipped. Access points are unverified. Check the full route and conditions.';
    const result = { ...f.properties, ...(type === 'Point' && { coordinates }), sections, date: fc.uw.date, note };
    return out.result({ ok: true, ...result }, [JSON.stringify(result)]);
  }
  const mode = args.mode || site.config.outdoor?.mode || 'hiking';
  if (!modes.includes(mode)) throw new UsageError('--mode must be hiking or cycling');
  if (!site.config.plan?.days?.length) fail('Build a hike or trip plan first');
  const bbox = region(site, args.bbox);
  if (bboxAreaKm2(bbox) > 300 || bbox[2] - bbox[0] > 1 || bbox[3] - bbox[1] > 0.6 || bbox[1] < -85 || bbox[3] > 85)
    throw new UsageError('Choose a smaller local map area up to 300 km² with --bbox');
  const data = args.file ? readExtract(args.file, site) : await overpass(query(bbox), { timeoutS: 25, quick: true });
  if (!Array.isArray(data?.elements) || data.remark) fail('Incomplete Overpass response. The map is unchanged.');
  const fc = outdoorData(data.elements, bbox);
  const counts = {};
  for (const f of fc.features) counts[f.properties.kind] = (counts[f.properties.kind] || 0) + 1;
  if (!fc.features.length) throw new UserError('No outdoor data found. The map is unchanged.', 2);
  const stamp = data.osm3s?.timestamp_osm_base;
  fc.uw = { cmd: 'outdoor', bbox, counts, source: '© OpenStreetMap contributors', license: 'https://www.openstreetmap.org/copyright',
    ...(typeof stamp === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(stamp) ? { date: stamp.slice(0, 10) } : {}) };
  const problem = snapshotProblem(fc);
  if (problem) fail(problem);
  if (Buffer.byteLength(JSON.stringify(fc)) > 4000000) fail('Outdoor data exceeds 4 MB. Use --bbox for a smaller area.');
  const bytes = withSiteLock(site, () => {
    const dest = path.join(checkSite(dir), file), cfg = readJSON(site.cfgPath);
    const currentSite = { ...site, config: cfg };
    const occupied = cfg.layers?.some(l => l?.id && layerPath(currentSite, l.id) === path.resolve(site.dir, file));
    if (occupied || (cfg.outdoor && cfg.outdoor.data !== file) ||
        (fs.existsSync(dest) && readJSON(dest)?.uw?.cmd !== 'outdoor')) fail('Keep the existing map data. Outdoor file already in use');
    const size = writeGeoJSON(dest, fc);
    if (cfg.outdoor?.mode !== mode) {
      cfg.outdoor = { ...cfg.outdoor, data: file, mode };
      writeJSON(site.cfgPath, cfg, { pretty: true });
    }
    return size;
  });
  const note = 'Local coverage only. OpenStreetMap routes can be partial. Check access and conditions separately.';
  out.result({ ok: true, counts, bbox, mode, bytes, note }, [Object.entries(counts).map(([k, n]) => k + ' ' + n).join(' · '), note]);
}
