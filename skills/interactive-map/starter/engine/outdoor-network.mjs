// Display the local snapshot only. The original, continuous sections stay available for tap details
// even when the map clips a line at a tile edge.
import { ensureIcon, RANK } from './layers.js';
import { clamp, h, THEME_COLORS } from './util.js';
import { snapshotProblem } from './outdoor-snapshot.mjs';

export { outdoorLayer } from './outdoor.mjs';
const source = 'uw--network';
const modes = ['hiking', 'cycling'];
const places = {
  hut:       { icon: 'hut', label: 'Mountain hut', color: '#945133', zoom: 11 },
  viewpoint: { icon: 'view', label: 'Viewpoint', color: '#446441', zoom: 13 },
  shelter:   { icon: 'shelter', label: 'Shelter', color: '#866540', zoom: 14 },
  spring:    { icon: 'spring', label: 'Spring', color: '#26739a', zoom: 14 },
};
const networks = { iwn: 'International', nwn: 'National', rwn: 'Regional', lwn: 'Local',
  icn: 'International', ncn: 'National', rcn: 'Regional', lcn: 'Local' };

function routeType(p) {
  return places[p.kind]?.label || (p.kind === 'hiking' ? 'Hiking trail' : p.mtb ? 'Mountain bike route' : 'Cycling route');
}

export function outdoorTitle(p) {
  return p.name || [routeType(p), p.ref].filter(Boolean).join(' ');
}

export function outdoorSubtitle(p) {
  const net = networks[p.network];
  const type = net ? net + ' ' + routeType(p).toLowerCase() : routeType(p);
  return [p.name && p.ref, type, Number.isFinite(p.ele) && p.ele + ' m'].filter(Boolean).join(' · ');
}

export function outdoorIcon(kind) {
  return places[kind]?.icon || (kind === 'hiking' ? 'walk' : 'bike');
}

// A refreshed extract can reorder or clip a relation's sections. Never reopen an old
// bookmark on a different geometry just because it has the same section number.
function sectionKey(id, index, line) {
  let hash = 2166136261;
  for (const [x, y] of line) {
    hash = Math.imul(hash ^ Math.round(x * 1e6), 16777619);
    hash = Math.imul(hash ^ Math.round(y * 1e6), 16777619);
  }
  return id + '-' + (index + 1) + '-' + (hash >>> 0).toString(36);
}

export function sectionFeatures(fc) {
  const features = new Map();
  for (const f of fc.features) {
    const p = f.properties, g = f.geometry;
    const route = modes.includes(p.kind);
    if (!/^[rwn][1-9]\d*$/.test(p.id) || !route && !Object.hasOwn(places, p.kind)) continue;
    const parts = g.type === 'MultiLineString' ? g.coordinates : [g.coordinates];
    for (const [i, coordinates] of parts.entries()) {
      if (!Array.isArray(coordinates) || coordinates.length < 2) continue;
      const key = route ? sectionKey(p.id, i, coordinates) : p.id;
      const properties = { ...p, key, section: i + 1, parts: parts.length };
      if (!/^#[a-f0-9]{6}$/i.test(p.color)) delete properties.color;
      features.set(key, { type: 'Feature', properties, geometry: { type: route ? 'LineString' : 'Point', coordinates } });
    }
  }
  return features;
}

function drawNetwork({ map, layers, look, ui }, features) {
  const ids = [], filters = new Map();
  map.addSource(source, { type: 'geojson', data: { type: 'FeatureCollection', features: [...features.values()] },
    promoteId: 'key', tolerance: 0.6 });
  const add = (mode, spec, rank) => {
    const id = layers.addMapLayer({ source, ...spec }, rank);
    ids.push(id);
    filters.set(id, mode);
    return id;
  };
  const zoom = ['zoom'];
  const interpolate = (...stops) => ['interpolate', ['linear'], zoom, ...stops];
  const label = { 'text-font': ['Noto Sans Regular'], 'text-padding': 8 };
  function text(id) {
    layers.themed(id, 'text-color', '#27342c', '#f4f3ea');
    layers.themed(id, 'text-halo-color', 'rgba(255,255,255,0.96)', 'rgba(24,30,38,0.96)');
  }
  const hovered = ['boolean', ['feature-state', 'hovered'], false];
  const picked = ['boolean', ['feature-state', 'picked'], false];
  const preview = ['all', hovered, ['!', picked]];
  const focused = ['==', ['global-state', 'outdoorTrail'], true];
  const quiet = value => ['case', focused, value * 0.46, value];
  // The card follows the map's day/night ink even when the host uses a different theme.
  const selectedInk = k => {
    const color = k === 'n' ? THEME_COLORS.trailSelectedNight : THEME_COLORS.trailSelected;
    ui.root.style.setProperty('--uw-trail-ink', color);
    return color;
  };
  for (const mode of modes) {
    const hike = mode === 'hiking', id = 'uw--' + mode;
    const filter = ['==', ['get', 'kind'], mode];
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    const width = interpolate(10, 1, 13, 2.2, 16, 3.4);
    const long = ['match', ['get', 'network'], ['iwn','nwn','icn','ncn'], true, false];
    // Long-distance routes remain visible when zoomed out. Dashes distinguish cycling when both overlap.
    const opacity = interpolate(9, ['case', long, quiet(0.83), 0], 11, ['case', long, quiet(0.83), quiet(0.36)], 13, quiet(0.77));
    const border = add(mode, { id: id + '-edge', type: 'line', minzoom: 9, filter, layout, paint: {
      'line-width': interpolate(10, 2.4, 13, 4, 16, 5.2), 'line-opacity': opacity,
    } }, 2);
    layers.themed(border, 'line-color', '#fffdfa', '#1d2831');
    add(mode, { id, type: 'line', minzoom: 9, filter, layout, paint: {
      'line-width': width, 'line-opacity': opacity, ...(!hike && { 'line-dasharray': [3, 1.8] }),
    } }, 3);
    // Keep mapped hues, adapting pure sign colours for contrast on day and night tiles.
    const ink = k => ['match', ['coalesce', ['get', 'color'], ''],
      '#0000ff', k === 'd' ? '#206ab2' : '#72b6ff', '#ff0000', k === 'd' ? '#ba3e31' : '#ff8276',
      '#ffff00', '#ce9d0b', '#008000', k === 'd' ? '#25713b' : '#61c885',
      '#ffffff', '#9ca7b5', '#000000', k === 'd' ? '#252629' : '#b1b8c2',
      ['coalesce', ['get', 'color'], hike ? (k === 'd' ? '#3d8259' : '#81c990') : (k === 'd' ? '#007caa' : '#6fd4fc')]];
    // Only the open section carries a strong colour. Keep other routes traceable in
    // neutral tones until the card closes, without altering the underlying waymarks.
    const focusedInk = (day, night) => k => ['case', focused, k === 'n' ? night : day, ink(k)];
    layers.own.push({ id, prop: 'line-color', fn: focusedInk(THEME_COLORS.trailMuted, THEME_COLORS.trailMutedNight) });
    // Put the casing above both networks. A narrower preview fits inside the selection
    // on a shared stretch, so tracing an alternative never erases the open trail.
    const edge = add(mode, { id: id + '-selected-edge', type: 'line', filter, layout, paint: {
      'line-width': 11, 'line-opacity': ['case', picked, 1, 0],
    } }, 4);
    layers.themed(edge, 'line-color', '#fffdfa', '#1d2831');
    add(mode, { id: id + '-selected', type: 'line', filter, layout, paint: {
      'line-color-transition': { duration: 0 }, 'line-width': 7, 'line-opacity': ['case', picked, 1, 0],
      ...(!hike && { 'line-dasharray': [2.4, 1.65] }),
    } }, 5);
    layers.own.push({ id: id + '-selected', prop: 'line-color', fn: selectedInk });
    const halo = add(mode, { id: id + '-hover-edge', type: 'line', filter, layout, paint: {
      'line-width': ['case', focused, 4.5, 8], 'line-opacity': ['case', preview, 0.96, 0],
    } }, 6);
    layers.themed(halo, 'line-color', '#fffdfa', '#1d2831');
    add(mode, { id: id + '-hover', type: 'line', filter, layout, paint: {
      'line-width': ['case', focused, 3, 4.5], 'line-opacity': ['case', preview, 1, 0],
      ...(!hike && { 'line-dasharray': [3, 1.8] }),
    } }, 7);
    layers.own.push({ id: id + '-hover', prop: 'line-color', fn: focusedInk(THEME_COLORS.trailPreview, THEME_COLORS.trailPreviewNight) });
    const title = ['coalesce', ['get', 'ref'], ['get', 'name'], ''];
    text(add(mode, { id: id + '-label', type: 'symbol', minzoom: 11, filter, layout: {
      ...label, 'symbol-placement': 'line', 'symbol-spacing': 310, 'text-max-angle': 27, 'text-size': 11,
      'text-field': title, 'text-offset': [0, -0.75], 'symbol-sort-key': ['case', long, 0, 1],
    }, paint: { 'text-halo-width': 1.7 } }, 8));
  }
  // Give outdoor icons priority over river and street text, below trip markers and direction arrows.
  for (const [kind, { zoom, icon, color }] of Object.entries(places)) {
    const sprite = ensureIcon(map, kind, color, 24, true, icon);
    const filter = ['==', ['get', 'kind'], kind];
    text(add('places', { id: 'uw--' + kind, type: 'symbol', minzoom: zoom, filter, layout: {
      ...label, 'icon-image': sprite, 'icon-padding': 6, 'text-optional': true, 'text-size': 11,
      'text-field': ['step', ['zoom'], '', zoom + 1, ['coalesce', ['get', 'name'], '']],
      'text-anchor': 'top', 'text-offset': [0, 1.25], 'text-max-width': 11,
    }, paint: { 'text-halo-width': 1.5 } }, RANK.top));
  }
  layers.applyTheme(look.state.dark);
  return {
    hits: ids.filter(id => !/-(selected|edge|hover)$/.test(id)),
    sync(on, modes) {
      for (const [id, mode] of filters) map.setLayoutProperty(id, 'visibility', on && (mode === 'places' || modes.has(mode)) ? 'visible' : 'none');
    },
  };
}

// Rendered geometry may span multiple tiles. Compare the nearest projected segment,
// so a nearby parallel trail doesn't win just because it was drawn last.
export function hitDistance(map, point, geometry) {
  if (geometry.type === 'Point') return map.project(geometry.coordinates).dist(point);
  let nearest = Infinity;
  for (const line of geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates]) {
    let a;
    for (const ll of line) {
      const b = map.project(ll);
      if (a) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        nearest = Math.min(nearest, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
      }
      a = b;
    }
  }
  return nearest;
}

// Hover is transient. It never writes the selection, opens a card or starts a terrain request.
function trailPreview({ map, ui }) {
  let active, label, name, count;
  function show(target, point, more = 0) {
    if (active?.id !== target?.id || active?.source !== target?.source) {
      if (active) map.removeFeatureState(active, 'hovered');
      active = target && { source: target.source, id: target.id };
      if (active) map.setFeatureState(active, { hovered: true });
    }
    if (!active || !point) {
      if (label) label.hidden = true;
      return;
    }
    if (!label) {
      name = h('span');
      count = h('b');
      label = h('div.uw-trail-hover', { 'aria-hidden': 'true' }, name, count);
      map.getContainer().append(label);
    }
    if (name.textContent !== target.title) name.textContent = target.title;
    const extra = more ? '+' + more : '';
    if (count.textContent !== extra) count.textContent = extra;
    if (label.hidden) label.hidden = false;
    const pad = ui.padding(), width = label.offsetWidth;
    const x = clamp(point.x - width / 2, pad.left, map.getContainer().clientWidth - pad.right - width);
    const y = point.y < pad.top ? point.y + 20 : point.y - label.offsetHeight - 16;
    label.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
  }
  function trail(p, point, more) {
    if (!modes.includes(p?.kind)) return show(null);
    const title = p.ref && p.name ? p.ref + ' · ' + p.name : outdoorTitle(p);
    show({ source, id: p.key, title }, point, more);
  }
  return { show, trail, clear: () => show(null) };
}

// A configured network can download while the renderer starts. Keep optional
// failures local even if the style never finishes loading.
export async function readSnapshot() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const response = await fetch('data/outdoor.geojson', { cache: 'no-cache', signal: controller.signal });
    return response.ok ? await response.json() : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

export function outdoorNetwork(ctx, onState, initialSnapshot) {
  const { config, map } = ctx;
  const modesOn = new Set([config.outdoor.mode]);
  const preview = trailPreview(ctx);
  let features = new Map(), drawing, loading, enabled, current;
  async function load() {
    onState('loading');
    try {
      const fc = await (initialSnapshot || readSnapshot());
      if (!fc || snapshotProblem(fc)) throw new Error();
      features = sectionFeatures(fc);
      drawing = drawNetwork(ctx, features);
      drawing.sync(enabled, modesOn);
      const counts = {};
      for (const { properties: p } of fc.features) counts[p.kind] = (counts[p.kind] || 0) + 1;
      onState('ready', { ...fc.uw, counts });
    } catch { onState('unavailable'); }
    finally { initialSnapshot = loading = null; }
  }
  function apply(on) {
    preview.clear();
    enabled = on;
    if (drawing) drawing.sync(on, modesOn);
    else if (on) loading ||= load();
    const p = features.get(current)?.properties;
    if (p && (!on || modes.includes(p.kind) && !modesOn.has(p.kind))) ctx.clearSelection();
  }
  function highlight(key) {
    if (current) map.setFeatureState({ source, id: current }, { picked: false });
    current = key;
    map.setGlobalStateProperty('outdoorTrail', features.get(key)?.geometry.type === 'LineString');
    if (key) map.setFeatureState({ source, id: key }, { picked: true });
  }
  function hit(point, hits) {
    if (!enabled || !drawing || !hits.length) return [];
    // Most hover frames have one section, sometimes repeated by adjacent tiles.
    const first = hits[0].properties.key;
    if (hits.every(f => f.properties.key === first)) return features.has(first) ? [features.get(first)] : [];
    const candidates = new Map();
    const labels = [...new Set(hits.map(f => f.layer.id).filter(id => id.endsWith('-label')))];
    const direct = new Set(labels.length ? map.queryRenderedFeatures(point, { layers: labels }).map(f => f.properties.key) : []);
    for (const { properties, geometry } of hits) {
      const item = features.get(properties.key);
      if (!item) continue;
      const pin = geometry.type === 'Point';
      const distance = hitDistance(map, point, geometry);
      if (candidates.get(properties.key)?.distance <= distance) continue;
      // Many long-distance routes use the same local track. Prefer a tapped label,
      // then a numbered local route when two lines share a pixel.
      const { network, ref } = item.properties;
      const rank = Number(!!ref) + Number(['lwn','rwn','lcn','rcn'].includes(network));
      candidates.set(properties.key, { pin, distance, labelled: direct.has(properties.key), rank, item });
    }
    const ordered = [...candidates.values()].sort((a, b) => b.pin - a.pin ||
      b.labelled - a.labelled || Math.round(a.distance) - Math.round(b.distance) ||
      b.rank - a.rank || a.distance - b.distance);
    return ordered.map(x => x.item);
  }
  return {
    apply, modesOn, hit, highlight, preview, title: outdoorTitle, get: key => features.get(key),
    get hitLayerIds() { return enabled && drawing ? drawing.hits : []; },
    get loading() { return loading; },
  };
}
