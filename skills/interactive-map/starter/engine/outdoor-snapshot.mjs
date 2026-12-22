// The CLI, validator and browser all read the same optional, locally generated file.
// Check it before writing or registering a map source. A partial relation can still
// be useful, but a broken section must never be treated as a continuous line.
export function snapshotProblem(fc) {
  if (fc?.type !== 'FeatureCollection' || fc.uw?.cmd !== 'outdoor' || !Array.isArray(fc.features) || !fc.features.length)
    return 'Missing or invalid Outdoor snapshot';
  const { bbox, date } = fc.uw;
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite) ||
      bbox[0] >= bbox[2] || bbox[1] >= bbox[3] || bbox[0] < -180 || bbox[2] > 180 || bbox[1] < -85 || bbox[3] > 85)
    return 'Invalid Outdoor bounds';
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)))
    return 'Invalid Outdoor data date';
  // Point coordinates are rounded to six decimals after clipping.
  const [w, s, e, n] = bbox;
  const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
    p[0] >= w - 0.0000005 && p[0] <= e + 0.0000005 && p[1] >= s - 0.0000005 && p[1] <= n + 0.0000005;
  const line = c => Array.isArray(c) && c.length >= 2 && c.every(point) &&
    c.some(p => p[0] !== c[0][0] || p[1] !== c[0][1]);
  const ids = new Set();
  for (const f of fc.features) {
    const p = f?.properties, id = p?.id;
    if (f?.type !== 'Feature' || typeof id !== 'string' || !/^[rwn][1-9]\d*$/.test(id) || ids.has(id))
      return 'Invalid or duplicate Outdoor feature ID';
    ids.add(id);
    const type = { r: 'relation', w: 'way', n: 'node' }[id[0]];
    if ((p.source_url !== undefined && p.source_url !== 'https://www.openstreetmap.org/' + type + '/' + id.slice(1)) ||
        ['name', 'ref', 'network'].some(k => p[k] !== undefined && typeof p[k] !== 'string') ||
        ['partial', 'mtb'].some(k => p[k] !== undefined && typeof p[k] !== 'boolean') ||
        (p.ele !== undefined && !Number.isFinite(p.ele)) ||
        (p.color !== undefined && (typeof p.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(p.color))))
      return 'Invalid Outdoor feature properties';
    const g = f.geometry, c = g?.coordinates;
    if (id[0] === 'r') {
      if (!['hiking', 'cycling'].includes(p.kind) || !(g?.type === 'LineString' ? line(c) :
          g?.type === 'MultiLineString' && Array.isArray(c) && c.length && c.every(line)))
        return 'Invalid Outdoor feature or route geometry';
    } else if (!['hut', 'shelter', 'spring', 'viewpoint'].includes(p.kind) || g?.type !== 'Point' || !point(c)) {
      return 'Invalid Outdoor feature or point geometry';
    }
  }
  return null;
}
