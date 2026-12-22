// Terrarium stores metres at pixel centres. Both uses read the original heights,
// independent of the renderer's 3D exaggeration. Only tile indices are sent.
import { DEM, DEM_ATTRIBUTION } from './look.js';

const size = 256, minZoom = 11;
const source = 'uw--contours', labels = 'uw--contour-labels';
const cache = new Map(); // at most 6 MiB of decoded elevations
const world = z => size * 2 ** z;
const px = (lng, z) => (lng + 180) / 360 * world(z);
const py = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * world(z);
const tile = n => Math.floor(n / size);

export function decodeTerrarium(rgba) {
  const values = new Float32Array(rgba.length / 4);
  for (let i = 0; i < values.length; i++) {
    const j = 4 * i;
    const m = rgba[j] * 256 + rgba[j + 1] + rgba[j + 2] / 256 - 32768;
    values[i] = rgba[j + 3] && m >= -500 && m <= 9000 ? m : NaN;
  }
  return values;
}

async function gridTile([x, y], z, signal) {
  const n = 2 ** z;
  const url = DEM.replace('{z}', z).replace('{x}', ((x % n) + n) % n).replace('{y}', y);
  if (cache.has(url)) return cache.get(url);
  let image;
  try {
    const res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) return null;
    image = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
    if (image.width !== size || image.height !== size || signal?.aborted) return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const heights = decodeTerrarium(ctx.getImageData(0, 0, size, size).data);
    if (!heights.some(Number.isFinite)) return null;
    cache.set(url, heights);
    if (cache.size > 24) cache.delete(cache.keys().next().value);
    return heights;
  } catch { return null; } // unavailable tiles leave gaps, never zeroes
  finally { image?.close(); }
}

// One time budget per viewport or profile. Timeouts keep the usable tiles.
// When the user moves or closes the card, discard the entire obsolete result.
async function loadTiles(tiles, z, signal) {
  const data = new Map(), pending = tiles.values();
  const controller = new AbortController(), cancel = () => controller.abort();
  const timeout = setTimeout(cancel, 6500);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    // Load a two-by-two patch in one wave, with a bound on wider views.
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (const xy of pending) {
        if (controller.signal.aborted) break;
        const heights = await gridTile(xy, z, controller.signal);
        if (heights) data.set(xy.join('/'), heights);
      }
    }));
    signal?.throwIfAborted();
    return data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

// One lookup per nearest DEM pixel at each chart sample, with a bounded local footprint.
export async function sampleElevations(coordinates, signal) {
  signal?.throwIfAborted();
  const z = 12, tiles = new Map();
  const points = coordinates.map(p => {
    if (!Array.isArray(p)) return null;
    const [lng, lat] = p;
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 85) return null;
    const x = Math.floor(px(lng, z)), y = Math.floor(py(lat, z));
    const key = tile(x) + '/' + tile(y);
    if (tiles.size < 16) tiles.set(key, [tile(x), tile(y)]);
    return [key, y % size * size + x % size];
  });
  const data = await loadTiles(tiles, z, signal);
  return points.map(p => {
    const value = p && data.get(p[0])?.[p[1]];
    return Number.isFinite(value) ? value : null;
  });
}

// Interpolate crossings between adjacent heights. Shared grid edges identify the same
// vertex even across DEM tile boundaries. Collect whole lines so labels follow bends.
export async function isolines(values, width, step, point, signal) {
  const vertices = new Map();
  const lines = [];
  function edge(i, vertical, level) {
    const k = (values.length * level + i) * 2 + Number(vertical);
    let node = vertices.get(k);
    if (!node) {
      const t = (level - values[i]) / (values[i + (vertical ? width : 1)] - values[i]);
      node = { xy: point(i % width + (vertical ? 0 : t), Math.floor(i / width) + (vertical ? t : 0)), level };
      vertices.set(k, node);
    }
    return node;
  }
  function link(a, b) {
    if (a.one) a.two = b; else a.one = b;
    if (b.one) b.two = a; else b.one = a;
  }
  // Let gestures, GPS and a superseding viewport interrupt work on steep terrain.
  const yieldToMap = async () => {
    await (globalThis.scheduler?.yield?.() ?? new Promise(resolve => setTimeout(resolve, 0)));
    signal?.throwIfAborted();
    return performance.now();
  };
  let startTime = performance.now();
  for (let i = 0; i < values.length - width - 1; i++) {
    if (i % 2048 === 0 && performance.now() - startTime > 8) startTime = await yieldToMap();
    if ((i + 1) % width === 0) continue;
    const a = values[i], b = values[i + 1], c = values[i + width], d = values[i + width + 1];
    // Skip sea-floor detail. An unknown corner propagates NaN, suppressing the entire cell.
    const low = Math.max(0, Math.min(a, b, c, d)), high = Math.max(a, b, c, d);
    for (let h = (Math.floor(low / step) + 1) * step; h <= high; h += step) {
      const sides = [];
      if ((a < h) !== (b < h)) sides.push(edge(i, false, h));
      if ((b < h) !== (d < h)) sides.push(edge(i + 1, true, h));
      if ((c < h) !== (d < h)) sides.push(edge(i + width, false, h));
      if ((a < h) !== (c < h)) sides.push(edge(i, true, h));
      if (sides.length === 4) {
        // Bilinear saddle. Choose the connection with the greater opposite-corner product.
        if ((a - h) * (d - h) < (b - h) * (c - h)) sides.push(sides.shift());
        link(sides[2], sides[3]);
      }
      link(sides[0], sides[1]);
    }
  }
  function trace(start) {
    let v = start;
    const coordinates = [];
    while (v && !v.used) {
      v.used = true;
      const previous = coordinates.at(-1);
      if (!previous || previous[0] !== v.xy[0] || previous[1] !== v.xy[1]) coordinates.push(v.xy);
      v = v.one.used ? v.two : v.one;
    }
    if (coordinates.length < 2) return; // a contour level touching only the tip of a peak
    if (start.two) coordinates.push(start.xy);
    const ele = start.level;
    lines.push({ type: 'Feature', properties: { ele, major: ele % (step === 25 ? 100 : step * 5) === 0 },
      geometry: { type: 'LineString', coordinates } });
  }
  // Start at open ends. Anything left over is a closed contour.
  for (const openOnly of [true, false]) {
    for (const v of vertices.values()) {
      if (v.used || (openOnly && v.two)) continue;
      if (performance.now() - startTime > 8) startTime = await yieldToMap();
      trace(v);
    }
  }
  return lines;
}

export function contourView(map) {
  const level = map.getZoom(), zoom = Math.floor(level);
  const step = zoom >= 15 ? 10 : zoom >= 14 ? 20 : zoom >= 13 ? 25 : zoom >= 12 ? 50 : 100;
  const b = map.getBounds(), c = map.getCenter();
  const east = b.getEast() < b.getWest() ? b.getEast() + 360 : b.getEast();
  // Snap to blocks to reuse the same contours while following.
  function grid(z) {
    return { z, step,
      x0: Math.floor(px(b.getWest(), z) / 64) * 64, x1: Math.ceil(px(east, z) / 64) * 64,
      y0: Math.max(0, Math.floor(py(b.getNorth(), z) / 64) * 64),
      y1: Math.min(world(z), Math.ceil(py(b.getSouth(), z) / 64) * 64) };
  }
  // Match the flat hillshade URLs so the browser can share downloads. Use
  // this finer grid only if it covers the entire view within the 512² budget.
  if (zoom < 14 && !map.getPitch?.()) {
    const area = grid(Math.round(level));
    if (area.x1 - area.x0 <= 512 && area.y1 - area.y0 <= 512) return area;
  }
  // Wide maps and the distant horizon in 3D keep their bounded sampling area.
  const z = Math.min(14, zoom >= 14 ? zoom - 2 : zoom - 1);
  const { x0, x1, y0, y1 } = grid(z);
  const x = Math.round(px(c.lng, z) / 64) * 64, y = Math.round(py(c.lat, z) / 64) * 64;
  return { z, step, x0: Math.max(x - 256, x0), x1: Math.min(x + 256, x1),
    y0: Math.max(y - 256, y0), y1: Math.min(y + 256, y1) };
}

async function contours({ z, step, x0, x1, y0, y1 }, signal) {
  const width = x1 - x0, height = y1 - y0, tiles = [];
  for (let y = tile(y0); y <= tile(y1 - 1); y++) {
    for (let x = tile(x0); x <= tile(x1 - 1); x++) tiles.push([x, y]);
  }
  if (!tiles.length) return { features: [], state: 'unavailable' };
  const data = await loadTiles(tiles, z, signal);
  if (!data.size) return { features: [], state: 'unavailable' };
  const grid = new Float32Array(width * height).fill(NaN);
  for (const [tx, ty] of tiles) {
    const heights = data.get(tx + '/' + ty);
    if (!heights) continue;
    const x = tx * size, y = ty * size;
    const left = Math.max(x0, x), right = Math.min(x1, x + size);
    for (let row = Math.max(y0, y); row < Math.min(y1, y + size); row++) {
      const from = (row - y) * size + left - x;
      grid.set(heights.subarray(from, from + right - left), (row - y0) * width + left - x0);
    }
  }
  const n = world(z);
  const features = await isolines(grid, width, step, (x, y) => [
    (x + x0 + 0.5) / n * 360 - 180,
    Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + y0 + 0.5) / n))) * 180 / Math.PI,
  ], signal);
  return { features, state: data.size < tiles.length ? 'partial' : 'ready' };
}

export function addContours({ map, layers, look }, onState = () => {}) {
  let visible = false, mounted = false, active, key, timer, retryAt;
  function mount() {
    mounted = true;
    map.addSource(source, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: DEM_ATTRIBUTION });
    const water = map.getStyle().layers.find(l => l.type === 'fill' && /^water/.test(l.id));
    layers.addMapLayer({
      id: source, type: 'line', source, minzoom: minZoom,
      paint: { 'line-width': ['case', ['get', 'major'], 1.1, 0.75], 'line-opacity': ['case', ['get', 'major'], 0.56, 0.36] },
    }, -2, water?.id);
    layers.addMapLayer({
      id: labels, type: 'symbol', source, minzoom: minZoom, filter: ['==', ['get', 'major'], true],
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 390, 'text-font': ['Noto Sans Regular'],
        'text-size': 10, 'text-field': ['concat', ['to-string', ['get', 'ele']], ' m'], 'text-padding': 18 },
      paint: { 'text-halo-width': 1.3 },
    }, -1);
    layers.themed(source, 'line-color', '#967358', '#cfb89e');
    layers.themed(labels, 'text-color', '#78583e', '#e7ccae');
    layers.themed(labels, 'text-halo-color', 'rgba(255,255,255,0.87)', 'rgba(13,19,34,0.92)');
    layers.applyTheme(look.state.dark);
    map.on?.('moveend', update);
    map.on?.('remove', stop);
  }
  function stop() { clearTimeout(timer); active?.abort(); key = null; }
  function update() {
    if (!visible || !(map.getZoom?.() >= minZoom)) {
      stop();
      return onState(visible ? 'zoom-in' : 'hidden');
    }
    const bounds = contourView(map), next = JSON.stringify(bounds);
    // Following GPS can fire moveend on every fix. Back off on missing tiles
    // for the same grid, but allow a new view or explicit toggle immediately.
    if (key === next && performance.now() < retryAt) return;
    stop();
    key = next;
    retryAt = Infinity;
    onState('loading');
    timer = setTimeout(async () => {
      active = new AbortController();
      const { signal } = active;
      try {
        const { features, state } = await contours(bounds, signal);
        if (signal.aborted) return;
        map.getSource(source).setData({ type: 'FeatureCollection', features });
        if (state !== 'ready') retryAt = performance.now() + 30000;
        onState(state);
      } catch {
        if (!signal.aborted) { retryAt = performance.now() + 30000; onState('unavailable'); }
      }
    }, 180);
  }
  return {
    setVisible(on) {
      if (on && !mounted) mount();
      visible = on;
      if (mounted) for (const id of [source, labels]) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      update();
    },
  };
}
