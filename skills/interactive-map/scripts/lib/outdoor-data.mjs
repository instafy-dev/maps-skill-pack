// Convert an Overpass route/POI extract into only the public features needed on the map.
// Geometry may be on each member (out geom) or on ways fetched separately (way(r.rels)).
import { mergeLines, round6, simplifyLine, UserError } from './util.mjs';

const validId = n => Number.isSafeInteger(n) && n > 0;
const validPoint = p => Number.isFinite(p?.lon) && Number.isFinite(p?.lat) &&
  Math.abs(p.lon) <= 180 && Math.abs(p.lat) < 85 && (p.lon !== 0 || p.lat !== 0);
const inside = (p, [w, s, e, n]) => p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n;
const same = (a, b) => a && a[0] === b[0] && a[1] === b[1];
const text = (value, limit) => typeof value === 'string' && value.length <= limit && !/[\p{Cc}<>]/u.test(value) ? value.trim() : '';

const colors = {
  red: 'ff0000', blue: '0000ff', green: '008000', yellow: 'ffff00', black: '000000', white: 'ffffff',
  orange: 'ffa500', purple: '800080', brown: 'a52a2a', pink: 'ffc0cb', gray: '808080', grey: '808080',
  lime: '00ff00', cyan: '00ffff', magenta: 'ff00ff', violet: 'ee82ee', teal: '008080', navy: '000080',
};

function trailColor(tags) {
  // The first field of osmc:symbol is the line colour. The other fields describe the badge.
  for (const raw of [tags.colour, tags.color, text(tags['osmc:symbol'], 120).split(':')[0]]) {
    const value = text(raw, 24).toLowerCase();
    if (Object.hasOwn(colors, value)) return '#' + colors[value];
    if (/^#?[a-f0-9]{6}$/.test(value)) return '#' + value.replace('#', '');
    if (/^#[a-f0-9]{3}$/.test(value)) return '#' + value.slice(1).replace(/./g, '$&$&');
  }
}

function restricted(tags, kind) {
  if (!tags) return false;
  const mode = kind === 'cycling' ? tags.bicycle : tags.foot;
  return ['no', 'private', 'customers', 'use_sidepath', 'permit'].includes(mode || tags.access) ||
    ['construction', 'proposed', 'abandoned', 'disused'].includes(tags.highway) ||
    ['construction', 'proposed', 'abandoned', 'disused'].includes(tags.state) || tags.abandoned === 'yes' || tags.proposed === 'yes';
}

function routeKind(tags) {
  if (!['route', 'superroute'].includes(tags?.type)) return;
  if (['hiking', 'foot'].includes(tags.route)) return 'hiking';
  if (['bicycle', 'mtb'].includes(tags.route)) return 'cycling';
}

function pointKind(tags) {
  if (['alpine_hut', 'wilderness_hut'].includes(tags.tourism)) return 'hut';
  if (tags.tourism === 'viewpoint') return 'viewpoint';
  if (tags.natural === 'spring') return 'spring';
  if (tags.amenity === 'shelter' && !['public_transport', 'changing_rooms'].includes(tags.shelter_type) &&
      !['train_station', 'transportation'].includes(tags.building) && tags.highway !== 'bus_stop' &&
      !['platform', 'station'].includes(tags.public_transport) && !['platform', 'station'].includes(tags.railway)) return 'shelter';
}

// Clip each *edge* to the requested area. Filtering out-of-area vertices and joining what
// remains would draw shortcuts when a long-distance trail leaves the map and returns.
function clip(a, b, [w, s, e, n]) {
  const dx = b.lon - a.lon, dy = b.lat - a.lat;
  if (Math.abs(dx) > 180) return null;
  let start = 0, end = 1;
  for (const [pos, delta, min, max] of [[a.lon, dx, w, e], [a.lat, dy, s, n]]) {
    if (!delta) {
      if (pos < min || pos > max) return null;
      continue;
    }
    const low = (min - pos) / delta, high = (max - pos) / delta;
    start = Math.max(start, Math.min(low, high));
    end = Math.min(end, Math.max(low, high));
    if (start >= end) return null;
  }
  const point = t => [
    Math.min(e, Math.max(w, round6(a.lon + t * dx))),
    Math.min(n, Math.max(s, round6(a.lat + t * dy))),
  ];
  return [point(start), point(end)];
}

function geometryFor(relation, kind, bbox, ways, routes, properties, budget) {
  const main = [], branches = [], visited = new Set();
  function add(r, branch, depth) {
    if (depth > 8 || !Array.isArray(r?.members) || visited.has(r.id) || routeKind(r.tags) !== kind || restricted(r.tags, kind)) {
      properties.partial = true;
      return;
    }
    visited.add(r.id);
    budget(r.members.length);
    for (const member of r.members) {
      if (member?.type === 'node') continue; // e.g. a signpost
      if (!validId(member?.ref)) { properties.partial = true; continue; }
      const side = branch || ['alternative', 'approach', 'excursion', 'connection'].includes(member.role);
      if (member.type === 'relation') { add(routes.get(member.ref), side, depth + 1); continue; }
      const way = ways.get(member.ref);
      const points = member.geometry ?? way?.geometry;
      if (member.type !== 'way' || !Array.isArray(points) || points.length < 2 ||
          restricted(member.tags, kind) || restricted(way?.tags, kind)) {
        properties.partial = true;
        continue;
      }
      budget(points.length);
      let line, previous;
      for (const p of points) {
        // Overpass may replace nodes outside the query box with null.
        if (!validPoint(p)) { properties.partial = true; previous = line = null; continue; }
        if (!inside(p, bbox)) properties.partial = true;
        if (previous && Math.abs(previous.lon - p.lon) > 180) properties.partial = true;
        const segment = previous && clip(previous, p, bbox);
        previous = p;
        if (!segment || same(...segment)) continue;
        const [a, b] = segment;
        if (!same(line?.at(-1), a)) {
          line = [a];
          (side ? branches : main).push(line);
        }
        line.push(b);
      }
    }
  }
  add(relation, false, 0);
  // Only shared endpoints join. A signed alternative must not become the return leg of a profile.
  const parts = [...mergeLines(main), ...mergeLines(branches)]
    .map(line => simplifyLine(line, 1))
    .filter(line => line.length > 2 || !same(line[0], line[1]));
  if (!parts.length) return;
  if (branches.length || parts.length > 1) properties.partial = true;
  if (parts.length === 1) return { type: 'LineString', coordinates: parts[0] };
  return { type: 'MultiLineString', coordinates: parts };
}

export function outdoorData(elements, bbox) {
  if (!Array.isArray(elements) || !Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite) ||
      bbox[0] >= bbox[2] || bbox[1] >= bbox[3] || bbox[0] < -180 || bbox[2] > 180 || bbox[1] < -85 || bbox[3] > 85)
    throw new UserError('Expected Overpass elements and bounds in west,south,east,north order');

  // A small extract can reference a long way many times. Bound expansion before allocating geometry.
  let remaining = 2000000;
  const budget = size => {
    remaining -= size;
    if (remaining < 0) throw new UserError('Too many outdoor route members or vertices. Choose a smaller area.');
  };
  const routes = new Map(), ways = new Map(), features = [], used = new Set();
  for (const element of elements) {
    if (!validId(element?.id)) continue;
    if (element.type === 'way' && Array.isArray(element.geometry)) ways.set(element.id, element);
    if (element.type === 'relation') routes.set(element.id, element);
  }
  for (const element of elements) {
    if (!validId(element?.id) || !element.tags || !['node', 'way', 'relation'].includes(element.type)) continue;
    const { type, tags } = element;
    const kind = type === 'relation' ? routeKind(tags) : pointKind(tags);
    const id = type[0] + element.id;
    if (!kind || used.has(id) || restricted(tags, kind)) continue;
    const properties = { id, kind, source_url: 'https://www.openstreetmap.org/' + type + '/' + element.id };
    const name = text(tags.name, 180) || text(tags['name:en'], 180);
    if (name) properties.name = name;
    const ref = text(tags.ref, 48);
    if (ref) properties.ref = ref;
    let geometry;
    if (type === 'relation') {
      geometry = geometryFor(element, kind, bbox, ways, routes, properties, budget);
      if (!geometry) continue;
      const color = trailColor(tags), network = text(tags.network, 48);
      if (color) properties.color = color;
      if (network) properties.network = network;
      if (tags.route === 'mtb') properties.mtb = true;
    } else {
      const point = type === 'way' ? element.center : element;
      if (!validPoint(point) || !inside(point, bbox)) continue;
      geometry = { type: 'Point', coordinates: [round6(point.lon), round6(point.lat)] };
      const ele = Number(/^(-?\d+(?:\.\d+)?)\s*m?$/i.exec(text(tags.ele, 20))?.[1]);
      if (ele >= -500 && ele <= 9000) properties.ele = Math.round(ele);
    }
    used.add(id);
    features.push({ type: 'Feature', properties, geometry });
  }
  return { type: 'FeatureCollection', features };
}
