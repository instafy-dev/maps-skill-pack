// A hike is one alternative, with walking time and climb supplied by its guide.
import { h, safeUrl } from './util.js';

function walkingTime(minutes, compact) {
  if (!Number.isInteger(minutes) || minutes < 1) return '';
  if (minutes < 60) return minutes + ' min';
  const hours = Math.floor(minutes / 60) + 'h', rest = minutes % 60;
  if (!rest) return hours;
  return hours + (compact ? String(rest).padStart(2, '0') : ' ' + rest + 'm');
}

export function hikeStats(hike = {}, compact = false) {
  const { distance_km, duration_min, ascent_m, difficulty } = hike;
  const time = walkingTime(duration_min, compact);
  const gain = Number.isFinite(ascent_m) && ascent_m >= 0 ? Math.round(ascent_m) + ' m' : '';
  if (compact) return [time, gain && '+' + gain].filter(Boolean).join(' · ');
  const level = ['easy', 'moderate', 'hard'].includes(difficulty)
    ? difficulty[0].toUpperCase() + difficulty.slice(1) : 'Difficulty unknown';
  const km = Number.isFinite(distance_km) && distance_km > 0 ? distance_km + ' km' : '';
  return [level, km, time, gain && gain + ' ascent'].filter(Boolean).join(' · ');
}

// Horizontal position follows distance along the path, not the spacing of the track samples.
export function profilePlot(profile) {
  if (!Array.isArray(profile) || profile.length < 2) return null;
  let end = 0, low = Infinity, high = -Infinity;
  for (const point of profile) {
    if (!Array.isArray(point) || point.length !== 2) return null;
    const [km, m] = point;
    if (!Number.isFinite(km) || km < end || !Number.isFinite(m)) return null;
    end = km;
    low = Math.min(low, m);
    high = Math.max(high, m);
  }
  if (!end || profile[0][0] !== 0) return null;
  // Leave very flat walks flat. Only the vertical scale is padded.
  const range = Math.max(20, high - low), mid = (low + high) / 2;
  const line = profile.map(([km, m]) => (km / end * 300).toFixed(2) + ',' + (29 - (m - mid) / range * 52).toFixed(2)).join(' ');
  const altitude = m => Math.round(m) + ' m';
  const distance = Math.round(end * 100) / 100 + ' km';
  const label = `Elevation profile over ${distance}, from ${altitude(profile[0][1])} to ${altitude(profile.at(-1)[1])}, low ${altitude(low)}, high ${altitude(high)}`;
  return { line, label, distance, top: altitude(mid + range / 2), bottom: altitude(mid - range / 2) };
}

export function elevationProfile(profile) {
  const plot = profilePlot(profile);
  if (!plot) return null;
  const { line, label, distance, top, bottom } = plot;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 300 58');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, points] of [['polygon', '0,58 ' + line + ' 300,58'], ['polyline', line]]) {
    const trace = document.createElementNS(svg.namespaceURI, tag);
    trace.setAttribute('points', points);
    svg.append(trace);
  }
  return h('div.uw-hike-profile', { role: 'img', 'aria-label': label },
    h('div.uw-hike-scale', h('span', top), h('span', bottom)),
    svg, h('div.uw-hike-distance', h('span', '0'), h('span', distance + ' track')));
}

export function hikeLinks(hike) {
  const links = h('div.uw-hike-links');
  for (const [url, label] of [[hike.source_url, hike.source || 'Trail guide'], [hike.status_url, 'Conditions'], [hike.weather_url, 'Weather']]) {
    const href = typeof url === 'string' && url.startsWith('https://') && safeUrl(url);
    if (!href) continue;
    const link = new URL(href);
    if (!link.username && !link.password)
      links.append(h('a.uw-item-src', { href, target: '_blank', rel: 'noopener noreferrer' }, label + ' ↗'));
  }
  return links.childElementCount ? links : null;
}
