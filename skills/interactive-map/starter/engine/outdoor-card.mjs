import { h, cumulative, along } from './util.js';
import { elevationProfile } from './hike-ui.mjs';
import { outdoorIcon, outdoorLayer, outdoorSubtitle, outdoorTitle } from './outdoor-network.mjs';

// Each section is continuous. Never draw or sample a connector across a gap in a relation.
export function sectionSamples(line) {
  const distances = cumulative(line), metres = distances.at(-1);
  const intervals = Math.max(2, Math.min(79, Math.ceil(metres / 40)));
  const points = Array.from({ length: intervals + 1 }, (_, i) => along(line, i / intervals, distances).slice(0, 2));
  return { metres, points };
}

function terrainProfile(line, p, signal) {
  const { metres, points } = sectionSamples(line);
  const distance = metres < 1000 ? Math.round(metres) + ' m' : (metres / 1000).toFixed(1) + ' km';
  const unit = p.parts > 1 ? 'Section ' + p.section + ' of ' + p.parts : p.partial ? 'Local section' : 'Mapped distance';
  const sample = h('span.uw-trail-sample', { 'aria-hidden': 'true', 'data-kind': p.kind });
  const box = h('div.uw-section-profile', h('strong', sample, unit + ' · ' + distance));
  const chart = h('div.uw-section-chart', { role: 'status' }, 'Loading terrain…');
  box.append(chart);
  const fallback = () => { if (!signal.aborted) chart.textContent = 'Terrain profile unavailable'; };
  import('./contours.mjs').then(async ({ sampleElevations }) => {
    if (signal.aborted) return;
    const heights = await sampleElevations(points, signal);
    if (signal.aborted) return;
    if (!heights.every(Number.isFinite)) return fallback();
    const profile = heights.map((z,i) => [metres / 1000 * (i / (points.length - 1)), Math.round(z)]);
    const plot = elevationProfile(profile);
    if (!plot) return fallback();
    chart.replaceChildren(plot, h('span', 'Estimated terrain · Mapzen'));
  }).catch(fallback);
  return box;
}

export function outdoorCards(ctx, network) {
  const { ui, config } = ctx;
  let controller;
  const storageKey = 'uw-outdoor:' + location.pathname + ':' + config.title;
  let saved = [];
  try {
    const list = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(list)) saved = list.filter(x => typeof x === 'string').slice(0, 50);
  } catch { /* local tab only */ }
  function restoreSaved() {
    saved = saved.filter(network.get);
    return saved.length > 0;
  }
  function nearby(hits, { selected, compact } = {}) {
    const seen = new Set([selected]);
    const choices = h('div.uw-trail-options', { role: 'group', 'aria-label': 'Other routes here' });
    for (const { properties: p } of hits) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const title = outdoorTitle(p);
      const b = h('button.uw-chip.uw-chip-btn', { type: 'button', 'aria-label': title },
        p.ref && p.name ? p.ref + ' · ' + title : title);
      if (p.kind === 'hiking' || p.kind === 'cycling') {
        b.onpointerenter = e => { if (e.pointerType === 'mouse') network.preview.trail(p); };
        b.onpointerleave = b.onblur = network.preview.clear;
        b.onfocus = () => { if (b.matches(':focus-visible')) network.preview.trail(p); };
      }
      b.onclick = () => ctx.select(outdoorLayer, p.key, { from: 'map', hits });
      choices.append(b);
    }
    const count = choices.childElementCount;
    if (compact && count > 1) {
      const routes = hits.every(f => f.properties.kind === 'hiking' || f.properties.kind === 'cycling');
      return ui.disclosure(count + (routes ? ' other routes here' : ' more here'), choices, 'trails');
    }
    return count ? h('div.uw-also-here', h('span.uw-note', 'Also here'), choices) : null;
  }
  function clear() {
    controller?.abort();
    network.highlight(null);
  }
  function ideas() {
    const entries = saved.map(network.get).filter(Boolean);
    if (!entries.length) return null;
    const box = h('div.uw-trail-ideas', h('h3', 'Saved ideas'));
    for (const { properties: p } of entries) {
      const row = h('button.uw-row', { type: 'button' }, ui.badge('', null, 30, outdoorIcon(p.kind)),
        h('span.uw-row-main', h('span.uw-row-title', outdoorTitle(p)),
          h('span.uw-row-sub', outdoorSubtitle(p) + (p.parts > 1 ? ' · Section ' + p.section : ''))));
      row.onclick = () => ctx.select(outdoorLayer, p.key, { from: 'plan' });
      box.append(row);
    }
    return box;
  }
  function show(f, hits) {
    controller = new AbortController();
    const p = f.properties, key = p.key, title = outdoorTitle(p);
    network.highlight(key);
    const line = f.geometry.type === 'LineString' && f.geometry.coordinates;
    const detail = h('div.uw-outdoor-detail');
    if (line) detail.append(terrainProfile(line, p, controller.signal));
    const options = hits?.length && nearby(hits, { selected: p.id });
    const label = () => saved.includes(key) ? 'Remove idea' : 'Save to plan';
    const save = { label: label(), pressed: saved.includes(key), primary: true, onClick(e) {
      const add = !saved.includes(key);
      if (add && saved.length >= 50) return ui.toast('Remove a saved idea first.');
      saved = add ? [...saved, key] : saved.filter(k => k !== key);
      let where = 'on this device';
      try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch { where = 'for this visit'; }
      const b = e.currentTarget;
      b.setAttribute('aria-pressed', String(add));
      b.lastChild.textContent = label();
      ctx.refreshPlan();
      ui.toast(add ? 'Saved ' + where + '. Your route is unchanged.' : 'Removed from saved ideas.');
    } };
    const suffix = ' (map · ' + p.kind + ' ' + p.id + (line ? ' · section ' + p.section : '') + ')';
    const chat = ctx.outdoorDraft(title, suffix);
    const osm = 'https://www.openstreetmap.org/' + ({ r: 'relation', w: 'way', n: 'node' })[p.id[0]] + '/' + p.id.slice(1);
    const note = p.partial ? 'Only this section is shown in the profile. Check the full route and access before setting out.' :
      line ? 'Check current conditions and access before setting out.' : p.kind === 'spring' ? 'Water quality is unverified.' : '';
    ui.showCard({ v2: true, kind: 'outdoor', layer: outdoorLayer, id: key, title, subtitle: outdoorSubtitle(p),
      planPoint: true, placeIcon: outdoorIcon(p.kind), detail, related: options, actions: [save, chat], tripActions: true,
      body: note, links: [{ label: 'OpenStreetMap ↗', url: osm }] });
  }
  return { clear, ideas, show, nearby, restoreSaved };
}
