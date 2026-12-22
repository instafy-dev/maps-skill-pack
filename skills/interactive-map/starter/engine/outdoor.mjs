// Outdoor highlights mapped paths as context. Access and current conditions still need checking.
import { ensureTerrainSources } from './look.js';
import { clamp, h } from './util.js';

export const outdoorLayer = '__outdoor';
const hasSnapshot = config => config.outdoor?.data === 'data/outdoor.geojson';

// Start these local imports beside the basemap. Route layers and click handlers
// need the network synchronously once the map mounts, even on a deep link.
export async function loadOutdoor(config) {
  if (!config.plan?.days?.length || !hasSnapshot(config)) return null;
  try {
    const [{ outdoorNetwork, readSnapshot }, { outdoorCards }] = await Promise.all([
      import('./outdoor-network.mjs'), import('./outdoor-card.mjs'),
    ]);
    return { outdoorNetwork, outdoorCards, snapshot: readSnapshot() };
  } catch {
    return null; // A missing optional module leaves the plan and terrain usable.
  }
}

function addDetails(layers) {
  // Use the ordinary overlay stack, below even the lowest trip layer. Restyling an existing
  // road layer would lose the site's own filters or night colours when switching back.
  const paths = layers.addMapLayer({
    id: 'uw--paths', source: 'openmaptiles', 'source-layer': 'transportation', type: 'line', minzoom: 12,
    filter: ['all', ['==', ['geometry-type'], 'LineString'],
      ['any', ['==', ['get', 'class'], 'track'], ['all', ['==', ['get', 'class'], 'path'],
        ['match', ['get', 'subclass'], ['path', 'bridleway'], true, false]]],
      ['!=', ['get', 'brunnel'], 'tunnel'],
      ...['foot', 'access'].map(field => ['match', ['get', field], ['no', 'private', 'customers'], false, true])],
    layout: { 'line-join': 'round' },
    paint: { 'line-dasharray': [3, 1.8], 'line-opacity': 0.8,
      'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 15, 1.6, 18, 2.4] },
  }, 0);
  layers.themed(paths, 'line-color', '#875331', '#e3b181');
  const peaks = layers.addMapLayer({
    id: 'uw--peaks', source: 'openmaptiles', 'source-layer': 'mountain_peak', type: 'symbol', minzoom: 10,
    filter: ['all', ['==', ['get', 'class'], 'peak'], ['has', 'name'], ['has', 'ele']],
    layout: { 'text-field': ['concat', ['get', 'name'], '\n', ['to-string', ['get', 'ele']], ' m'],
      'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-padding': 10, 'text-max-width': 10,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 999] },
    paint: { 'text-halo-width': 1.5 },
  }, 1);
  layers.themed(peaks, 'text-color', '#553e2d', '#f4dfc4');
  layers.themed(peaks, 'text-halo-color', 'rgba(255,255,255,0.95)', 'rgba(13,19,34,0.95)');
  return [paths, peaks];
}

export function outdoorStyle(ctx, modules) {
  const { config, map, layers } = ctx;
  const bm = config.basemap || {};
  const available = !!config.plan?.days?.length && map.getStyle().sources?.openmaptiles?.type === 'vector';
  const routes = available && hasSnapshot(config);
  let enabled = available && (routes || config.plan.kind === 'hikes');
  let details, showContours = true, contourState, networkState, info, message;
  function report() {
    if (!message) return;
    const notes = [];
    if (networkState === 'unavailable') notes.push('Route data unavailable');
    if (networkState === 'loading') notes.push('Loading outdoor routes…');
    if (info?.bbox) {
      const [w,s,e,n] = info.bbox, { lng, lat } = map.getCenter();
      if (lng < w || lng > e || lat < s || lat > n) notes.push('Outside the saved area');
      else {
        for (const kind of network.modesOn) if (!info.counts?.[kind]) notes.push('No ' + kind + ' routes in this area');
        notes.push('Local OSM data' + (info.date ? ' · ' + info.date : ''));
      }
    }
    if (contourState === 'partial' || contourState === 'unavailable') notes.push('Contours ' + contourState);
    if (contourState === 'zoom-in') notes.push('Zoom in for contours');
    message.textContent = notes.join(' · ');
    message.hidden = !notes.length;
  }
  if (routes && !modules) networkState = 'unavailable';
  const network = routes && modules ? modules.outdoorNetwork(ctx, (state, data) => {
    networkState = state;
    info = data;
    if (data && cards.restoreSaved()) ctx.refreshPlan();
    report();
  }, modules.snapshot) : null;
  if (network) map.on('moveend', report);
  const cards = network ? modules.outdoorCards(ctx, network) : null;
  // Keep the toggle synchronous. If several clicks arrive during the import,
  // mount at most once and honour the most recent visibility.
  let contours, loadingContours;
  function syncContours() {
    const visible = enabled && showContours;
    if (contours) return contours.setVisible(visible);
    if (!visible || loadingContours) return;
    loadingContours = import('./contours.mjs').then(({ addContours }) => {
      contours = addContours(ctx, state => { contourState = state; report(); });
      contours.setVisible(enabled && showContours);
    }).catch(() => { contourState = 'unavailable'; report(); });
  }
  function controls() {
    const box = h('div.uw-outdoor-tools', { hidden: !enabled });
    const row = h('div.uw-outdoor-options');
    for (const [mode, title] of [['hiking', 'Hiking'], ['cycling', 'Cycling'], ['terrain', 'Contours']]) {
      const terrain = mode === 'terrain';
      if (!terrain && !network) continue;
      const chosen = () => terrain ? showContours : network.modesOn.has(mode);
      const b = h('button.uw-chip.uw-chip-btn', { type: 'button', 'aria-pressed': String(chosen()) }, title);
      b.onclick = () => {
        if (terrain) { showContours = !showContours; syncContours(); }
        else {
          if (chosen()) network.modesOn.delete(mode); else network.modesOn.add(mode);
          network.apply(enabled);
          report();
        }
        b.setAttribute('aria-pressed', String(chosen()));
      };
      row.append(b);
    }
    message = h('p.uw-note', { role: 'status' });
    report();
    box.append(row, message);
    return box;
  }
  function syncTerrain() {
    const terrain = ctx.is3d && (enabled || bm.terrain || bm.relief);
    const shade = terrain || enabled || bm.relief;
    if (shade && !map.getSource('uw--dem')) {
      // Draw below water so the sea floor doesn't look like land.
      const water = map.getStyle().layers.find(l => l.type === 'fill' && /^water/.test(l.id));
      ensureTerrainSources(map, water?.id || layers.firstSymbol, { visible: enabled || !!bm.relief });
    }
    if (!map.getSource('uw--dem')) return;
    map.setLayoutProperty('uw--hillshade', 'visibility', shade ? 'visible' : 'none');
    const active = map.getTerrain()?.source === 'uw--dem';
    if (terrain && !active) {
      const exaggeration = typeof bm.exaggeration === 'number' ? clamp(bm.exaggeration, 0.5, 3) : 1.35;
      map.setTerrain({ source: 'uw--dem', exaggeration });
    } else if (!terrain && active) map.setTerrain(null);
  }
  function apply() {
    if (enabled && !details) {
      details = addDetails(layers);
      layers.applyTheme(ctx.look.state.dark);
    } else if (details) {
      for (const id of details) map.setLayoutProperty(id, 'visibility', enabled ? 'visible' : 'none');
    }
    syncTerrain();
    syncContours();
    if (network) network.apply(enabled);
  }
  apply();
  return {
    available, controls, cards, network, get enabled() { return enabled; }, syncTerrain,
    toggle() { if (available) { enabled = !enabled; apply(); } },
  };
}
