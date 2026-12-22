// Instafy's temporary capture page already drew the basemap. Work in card pixels,
// with no second map, tile requests, permissions or location data.
import { placeIcon, placePath } from './place-icons.mjs';
import { clamp, h, uniqueCredits } from './util.js';

function svg(name, attrs, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

function icon(name, size) {
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
    stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    svg('path', { d: placePath(name) }));
}

// Each segment has its own path. Don't join separate sections across roads or water.
function ribbon(lines, stop, zoom, visits) {
  const drawing = svg('svg', { viewBox: '0 0 320 200', width: '100%', height: '100%', fill: 'none',
    'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
  for (const line of lines) {
    const d = 'M' + line.map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' ');
    const path = svg('path', { d, stroke: 'currentColor', 'stroke-width': 6 });
    drawing.append(svg('path', { d, stroke: 'white', 'stroke-width': 10 }), path);
    const length = path.getTotalLength(), count = Math.min(8, Math.floor(length / 56));
    for (let i = 1; i <= count; i++) {
      const t = length * i / (count + 1);
      const a = path.getPointAtLength(t - 3), b = path.getPointAtLength(t + 3), p = path.getPointAtLength(t);
      const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      drawing.append(svg('path', { d: 'M-1.6 -2.6 1.4 0 -1.6 2.6', stroke: 'white', 'stroke-width': 1.8,
        transform: 'translate(' + p.x + ' ' + p.y + ') rotate(' + angle + ')' }));
    }
  }
  const start = lines[0][0], end = lines.at(-1).at(-1);
  const taken = [start, end];
  for (const { x, y, kind } of visits) {
    if (x < 14 || x > 306 || y < 14 || y > 186 || taken.some(p => Math.hypot(p.x - x, p.y - y) < 30)) continue;
    const symbol = kind && kind !== 'pin' ? icon(kind, 15) : null;
    const visit = svg('g', { transform: 'translate(' + x + ' ' + y + ')', class: 'uw-cover-visit' },
      svg('circle', { r: symbol ? 11 : 4, fill: 'white', stroke: 'currentColor', 'stroke-width': 2 }));
    if (symbol) {
      symbol.setAttribute('x', -7.5);
      symbol.setAttribute('y', -7.5);
      visit.append(symbol);
    }
    taken.push({ x, y });
    drawing.append(visit);
  }
  drawing.append(svg('circle', { cx: start.x, cy: start.y, r: Math.max(8, 7 * zoom), fill: 'currentColor', stroke: 'white', 'stroke-width': 2.5 }),
    svg('circle', { cx: start.x, cy: start.y, r: 3.5, fill: 'white' }));
  const pin = svg('g', { transform: 'translate(' + end.x + ' ' + end.y + ')', class: 'uw-cover-pin' });
  // Use a circle at the northern edge or over a magnified stop number.
  const above = end.y >= 40 && zoom <= 1.1;
  const shape = { fill: 'currentColor', stroke: 'white', 'stroke-width': 2 };
  pin.append(above ? svg('path', { ...shape, d: 'M0 5C-3 5 -16 -9 -16 -18A16 16 0 1 1 16 -18C16 -9 3 5 0 5Z' })
    : svg('circle', { ...shape, r: Math.max(14, 9.5 * zoom) }));
  const kind = stop && placeIcon('instafy', stop);
  const mark = kind && kind !== 'pin' ? icon(kind, 18) : svg('circle', { r: 6, fill: 'white', cy: above ? -18 : 0 });
  mark.setAttribute('color', 'white');
  mark.setAttribute('x', -9);
  mark.setAttribute('y', above ? -27 : -9);
  pin.append(mark);
  drawing.append(pin);
  return drawing;
}

// Prefer the top left. A day fit can put either marker there, especially
// on a westbound ride. Measure the badge so longer estimates count too.
function placeBadge(badge, lines, width, height) {
  const w = badge.offsetWidth * 320 / width, h = badge.offsetHeight * 200 / height;
  const start = lines[0][0], end = lines.at(-1).at(-1);
  for (const [x, y] of [[12, 12], [308 - w, 12], [12, 176 - h], [308 - w, 176 - h]]) {
    const overlaps = (p, r) => p.x >= x - r && p.x <= x + w + r && p.y >= y - r && p.y <= y + h + r;
    if (overlaps(start, 18) || overlaps(end, 36) || lines.some(line => line.some(p => overlaps(p, 6)))) continue;
    badge.style.left = x / 320 * 100 + '%';
    badge.style.top = y / 200 * 100 + '%';
    return;
  }
}

// Offline captures have no street names. Label the actual destination if
// there is room on either side of the pin, leaving the route and badge clear.
function labelStop(cover, lines, name, badge) {
  const pin = cover.querySelector('.uw-cover-pin').getBoundingClientRect();
  const label = h('div.uw-cover-label', name);
  cover.append(label);
  const bounds = cover.getBoundingClientRect(), stats = badge?.getBoundingClientRect();
  const middle = (pin.top + pin.bottom - label.offsetHeight) / 2;
  for (const [x, y] of [[pin.right + 20, middle], [pin.left - label.offsetWidth - 20, middle],
    [pin.left + 20, pin.bottom + 24], [pin.right - label.offsetWidth - 20, pin.bottom + 24]]) {
    const right = x + label.offsetWidth, bottom = y + label.offsetHeight;
    if (x < bounds.left + 32 || right > bounds.right - 32 || bottom > bounds.bottom - 72) continue;
    if (stats && x < stats.right && right > stats.left && y < stats.bottom && bottom > stats.top) continue;
    if (lines.some(line => line.some(p => {
      const px = bounds.left + p.x * bounds.width / 320, py = bounds.top + p.y * bounds.height / 200;
      return px > x - 36 && px < right + 36 && py > y - 36 && py < bottom + 36;
    }))) continue;
    label.style.left = (x - bounds.left) + 'px';
    label.style.top = (y - bounds.top) + 'px';
    return;
  }
  label.remove();
}

export function drawCover({ map, root, geometry, color, activity, stats, stop, visits = [], noStreets = false }) {
  const container = map.getContainer(), width = container.clientWidth, height = container.clientHeight;
  const activityIcon = activity === 'drive' ? 'car' : activity;
  const parts = geometry?.type === 'MultiLineString' ? geometry.coordinates
    : geometry?.type === 'LineString' ? [geometry.coordinates] : [];
  if (!width || !height || (geometry && !parts.length)) return;
  const lines = parts.map(coords => coords.map(coord => {
    const p = map.project(coord);
    return { x: 320 * p.x / width, y: 200 * p.y / height };
  }));
  if (lines.some(line => line.length < 2 || line.some(p => !Number.isFinite(p.x + p.y)))) return;
  const cover = h('div.uw-cover');
  let scaled, badge;
  if (color && CSS.supports('color', color)) cover.style.color = color;
  if (lines.length) {
    // A very short walk can occupy only a few pixels. Crop the existing map and
    // project the same transform onto the ribbon, without requesting more tiles.
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const line of lines) for (const p of line) {
      left = Math.min(left, p.x); right = Math.max(right, p.x);
      top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
    }
    const zoom = clamp(Math.min(218 / (right - left), 112 / (bottom - top)), 1, 2);
    const x = clamp(160 - zoom * (left + right) / 2, 320 * (1 - zoom), 0);
    const y = clamp(114 - zoom * (top + bottom) / 2, 200 * (1 - zoom), 0);
    scaled = lines.map(line => line.map(p => ({ x: zoom * p.x + x, y: zoom * p.y + y })));
    const markers = visits.filter(f => f?.geometry?.type === 'Point').map(f => {
      const p = map.project(f.geometry.coordinates);
      return { x: zoom * p.x * 320 / width + x, y: zoom * p.y * 200 / height + y, kind: placeIcon('instafy', f.properties) };
    });
    cover.append(ribbon(scaled, stop, zoom, markers));
    container.style.transformOrigin = '0 0';
    container.style.transform = 'translate(' + x * width / 320 + 'px,' + y * height / 200 + 'px) scale(' + zoom + ')';
  }
  if (stats || placePath(activityIcon)) {
    badge = h('div.uw-cover-badge');
    if (placePath(activityIcon)) badge.append(icon(activityIcon, 80));
    if (stats) badge.append(h('span', stats));
    cover.append(badge);
  }
  const credits = container.querySelector('.maplibregl-ctrl-attrib-inner')?.textContent || '';
  const sources = uniqueCredits(credits.split('|').map(s => s.trim().replace(/ · Fix the map$/, '').replace(/^Routing: /, '')));
  if (sources.length) cover.append(h('div.uw-cover-credit', sources.join(' · ')));
  root.append(cover);
  root.classList.add('is-thumbnail');
  if (badge && scaled) placeBadge(badge, scaled, width, height);
  if (noStreets && scaled) {
    cover.classList.add('is-schematic');
    if (typeof stop?.name === 'string' && stop.name.trim()) labelStop(cover, scaled, stop.name, badge);
  }
}
