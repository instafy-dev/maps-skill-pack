// The short, matched part of a trip lives in this watch only. Draw in screen
// pixels so the chevrons stay legible on a tilted map without moving the map.
import { clamp, THEME_COLORS } from './util.js';

const smooth = t => t * t * (3 - 2 * t);

function projected(map, path) {
  const points = [];
  let length = 0;
  for (const point of path.points) {
    const { x, y } = map.project(point);
    const prev = points.at(-1);
    if (prev) {
      const size = Math.hypot(x - prev.x, y - prev.y);
      if (size < 0.1) continue;
      length += size;
    }
    points.push({ x, y, at: length });
    if (length > 380) break;
  }
  if (length < 12) return null;
  const end = Math.min(380, length);
  const at = s => {
    let i = 1;
    while (points[i].at < s && i < points.length - 1) i++;
    const a = points[i - 1], b = points[i], k = (s - a.at) / (b.at - a.at);
    return { x: a.x + k * (b.x - a.x), y: a.y + k * (b.y - a.y) };
  };
  // Only taper into a continuation. A real destination keeps its round cap.
  const taper = path.continues || length > end ? Math.min(58, end * 0.45) : 0;
  const body = new Path2D();
  for (const p of points) if (p.at < end - taper) body.lineTo(p.x, p.y);
  const join = at(end - taper);
  body.lineTo(join.x, join.y);
  const edge = new Path2D(), ink = new Path2D();
  // Sweep a narrowing radius along the road, including around corners.
  for (let d = 0; d < taper; d++) {
    const { x, y } = at(end - d), r = 2.45 + 2.3 * smooth(d / taper);
    edge.moveTo(x + r + 1.75, y); edge.arc(x, y, r + 1.75, 0, 2 * Math.PI);
    ink.moveTo(x + r, y); ink.arc(x, y, r, 0, 2 * Math.PI);
  }
  const x = points.map(p => p.x), y = points.map(p => p.y);
  const left = Math.min(...x) - 10, top = Math.min(...y) - 10;
  const bounds = [left, top, Math.max(...x) + 10 - left, Math.max(...y) + 10 - top];
  return { body, edge, ink, at, end, taper, bounds };
}

// The ribbon is above MapLibre's symbol layers. Only cut out an actual
// numbered stop, using the rendered icon scale so zoom and collisions agree.
function pinMask(map, visits, line) {
  const [x, y, width, height] = line.bounds;
  line.awaitingPins = false;
  let mask;
  for (const visit of visits) {
    if (!visit?.item) continue;
    const p = map.project(visit.point);
    if (p.x < x - 20 || p.x > x + width + 20 || p.y < y - 20 || p.y > y + height + 20) continue;
    const layer = 'uw-' + visit.item.layer;
    if (!map.getLayer(layer) || map.getLayoutProperty(layer, 'visibility') === 'none') continue;
    const pin = map.queryRenderedFeatures(p, { layers: [layer] })
      .find(f => String(f.properties.id) === String(visit.item.id));
    if (!pin) { line.awaitingPins = true; continue; }
    if (pin.layer.paint['icon-opacity'] === 0) continue;
    const layout = pin.layer.layout, icon = layout['icon-image'];
    if (!/^uw:L:\d+:/.test(icon?.name ?? icon)) continue;
    const r = 20 * layout['icon-size']; // syncDayPins uses a 40 px disc.
    if (!(r > 0)) continue;
    mask ??= new Path2D();
    mask.moveTo(p.x + r, p.y);
    mask.arc(p.x, p.y, r, 0, Math.PI * 2);
  }
  return mask;
}

function paint(ctx, line, color, casing, phase) {
  const { body, edge, ink, at, end, taper } = line;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [width, tint, tail] of [[13, casing, edge], [9.5, color, ink]]) {
    ctx.strokeStyle = ctx.fillStyle = tint;
    ctx.lineWidth = width;
    ctx.stroke(body);
    ctx.fill(tail);
  }
  if (taper) {
    // Let the real underlying line show through with its own zoom, pitch and theme.
    const { x, y } = at(end), radius = taper * 0.8;
    const fade = ctx.createRadialGradient(x, y, 0, x, y, radius);
    fade.addColorStop(0.13, '#000');
    fade.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = fade;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.6;
  for (let s = phase; s < end; s += 58) {
    // Fade the last arrow before the stroke becomes too thin to contain it.
    const alpha = smooth(clamp(Math.min((s - 18) / 14, (end - s - 7 - taper * 0.52) / 20), 0, 1));
    if (!alpha) continue;
    const a = at(s - 6), p = at(s), b = at(s + 6);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    ctx.beginPath(); ctx.moveTo(-3, -4); ctx.lineTo(2.7, 0); ctx.lineTo(-3, 4); ctx.stroke();
    ctx.restore();
  }
  if (line.pins) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    ctx.fill(line.pins);
    ctx.globalCompositeOperation = 'source-over';
  }
}

export function routeFlow(map, layer, feature, color, isNight = () => false, visits = []) {
  const canvas = document.createElement('canvas');
  canvas.className = 'uw-route-flow';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  const ctx = canvas.getContext('2d');
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let path, line, active, night, undo = [], frame, last, casing, tint, motion;

  // Fade just this feature, even if several days use the same route layer.
  function style(id) {
    const dark = isNight();
    if (id === active && night === dark) return;
    night = dark;
    for (const [key, prop, old] of undo) if (map.getLayer(key)) map.setPaintProperty(key, prop, old);
    undo = [];
    active = id;
    if (!id) return;
    const fid = id === 'uw--reroute' ? 'temporary' : String(feature);
    for (const [key, prop, value] of [[id, 'line-opacity', night ? 0.63 : 0.53], [id + '-arrows', 'icon-opacity', 0]]) {
      const old = map.getPaintProperty(key, prop);
      undo.push([key, prop, old]);
      map.setPaintProperty(key, prop, ['case', ['==', ['to-string', ['get', 'id']], fid], value, old]);
    }
  }

  function draw(time) {
    const moving = motion ?? !media.matches;
    if (moving) frame = requestAnimationFrame(draw);
    if (time - last < 33) return;
    last = time;
    ctx.clearRect(...line.bounds);
    paint(ctx, line, tint, casing, moving ? (time * 0.019) % 58 : 43);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    if (line) ctx.clearRect(...line.bounds);
    const id = path?.temporary ? 'uw--reroute' : 'uw-' + layer;
    const route = path && map.getLayer(id), zoom = map.getZoom();
    line = ctx && route && !document.hidden && zoom >= Math.max(13, route.minzoom ?? 0) && zoom < (route.maxzoom ?? Infinity) &&
      map.getLayoutProperty(id, 'visibility') !== 'none' && projected(map, path);
    if (!line) {
      canvas.remove();
      style(null);
      return;
    }
    style(id);
    line.pins = pinMask(map, visits, line);
    if (line.pins) line.awaitingPins = true;
    const base = map.getCanvas(), ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(base.clientWidth * ratio), height = Math.round(base.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
      ctx.scale(ratio, ratio);
    }
    if (!canvas.isConnected) base.after(canvas);
    casing = map.getPaintProperty(id + '-casing', 'line-color');
    // Even on a replacement the original layer owns the theme fallback.
    const paint = map.getPaintProperty('uw-' + layer, 'line-color');
    tint = color || (typeof paint === 'string' ? paint : paint?.at(-1)) || THEME_COLORS.walk;
    last = -Infinity;
    draw(performance.now());
  }

  // During a jump MapLibre still reports old symbol positions and sizes at
  // move time. Check nearby stops again after placement, then stop polling.
  function placed() {
    if (!line?.awaitingPins) return;
    const previous = line.pins;
    line.pins = pinMask(map, visits, line);
    if (line.pins || previous) {
      cancelAnimationFrame(frame);
      last = -Infinity;
      draw(performance.now());
    }
  }
  map.on('move', refresh);
  map.on('styledata', refresh);
  if (visits.length) map.on('render', placed);
  media.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  return {
    show(next, animate) { path = next; motion = animate; refresh(); },
    stop() {
      map.off('move', refresh);
      map.off('styledata', refresh);
      if (visits.length) map.off('render', placed);
      media.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      cancelAnimationFrame(frame);
      canvas.remove();
      style(null);
    },
  };
}
