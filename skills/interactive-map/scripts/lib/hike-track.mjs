// One continuous published trail. Never splice excursions together across gaps.
// Accept only position and elevation data, never timestamps, device IDs or arbitrary XML/GeoJSON properties.
import { haversine, round6, UserError } from './util.mjs';

const fail = message => { throw new UserError('Hiking track: ' + message); };
const number = s => /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s?.trim()) ? Number(s) : NaN;

// Deliberately limited GPX subset: named waypoints and trkseg/trkpt, no route/sparse waypoint interpolation.
function gpx(text, segment) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail('XML declarations for entities are unsupported');
  const xml = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, value) => value.replaceAll('<', '&lt;'));
  const sections = xml.split(/<trkseg(?:\s[^>]*)?>/);
  const count = sections.length - 1;
  if (!count || !/<gpx[\s>]/.test(xml)) fail('expected a GPX track with a trkseg');
  if (count > 1 && segment == null) fail(count + ' segments. Check the guide and choose a continuous segment (1-based)');
  const n = segment ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > count || !sections[n].includes('</trkseg>')) fail('invalid or incomplete segment');
  const section = sections[n].split('</trkseg>')[0];
  const coord = attrs => [number(/\slon\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1]), number(/\slat\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1])];
  const points = [];
  for (const [, attrs, body] of section.matchAll(/<trkpt(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g)) {
    const p = coord(attrs);
    const ele = /<ele>\s*([^<]*)<\/ele>/.exec(body)?.[1];
    if (ele != null) p.push(number(ele));
    points.push(p);
  }
  if (points.length !== (section.match(/<trkpt\b/g) || []).length) fail('malformed track point');
  const waypoints = new Map();
  for (const [, attrs, body] of xml.matchAll(/<wpt(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/wpt>)/g)) {
    const name = /<name>([^<]+)<\/name>/.exec(body)?.[1]?.trim();
    if (name) waypoints.set(name, waypoints.has(name) ? null : coord(attrs));
  }
  return { points, waypoints };
}

export function readTrack(text, segment) {
  let track;
  if (text.trimStart().startsWith('<')) track = gpx(text, segment);
  else {
    let line = JSON.parse(text);
    if (line?.type === 'FeatureCollection' && line.features?.length === 1) line = line.features[0];
    if (line?.type === 'Feature') line = line.geometry;
    if (segment != null || line?.type !== 'LineString') fail('expected one GeoJSON LineString');
    track = { points: line.coordinates, waypoints: new Map() };
  }
  const { points, waypoints } = track;
  if (!Array.isArray(points) || points.length < 3 || points.length > 20000) fail('expected 3 to 20,000 track points');
  let metres = 0;
  const samples = [], line = [];
  const step = Math.ceil(points.length / 160);
  for (const [i, p] of points.entries()) {
    if (!Array.isArray(p) || p.length < 2 || p.length > 3 || !p.every(Number.isFinite) ||
        Math.abs(p[0]) > 180 || Math.abs(p[1]) >= 85 || (!p[0] && !p[1]) || p[2] < -500 || p[2] > 9000)
      fail('invalid position or elevation at point ' + (i + 1));
    const gap = i ? haversine(points[i - 1], p) : 0;
    if (gap > 300) fail('gap over 300 m at point ' + (i + 1) + '. Use a continuous trail recording');
    metres += gap;
    line.push(p.slice(0, 2).map(round6));
    if (p.length === 3 && (i % step === 0 || i === points.length - 1)) samples.push([round6(metres / 1000), Math.round(p[2])]);
  }
  if (metres < 100) fail('track shorter than 100 m');
  const profile = points.every(p => p.length === 3) && samples.some(s => s[1] !== 0) ? samples : undefined;
  return { line, waypoints, profile, distance: metres / 1000 };
}
