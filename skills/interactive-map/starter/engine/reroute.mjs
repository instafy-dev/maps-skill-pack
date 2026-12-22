// A confirmed, one-off request for the remaining route. Never send live fixes as a stream.
import { distM } from './util.js';
import { FIX_LIFETIME_MS } from './course.mjs';
import { validRoutePoint } from './walk-progress.mjs';
import { routeManeuvers } from './maneuvers.mjs';

const near = (a, b, max) => validRoutePoint(a) && validRoutePoint(b) && distM(a, b) <= max;

export function usableFix(fix, now = Date.now()) {
  return !!fix && validRoutePoint(fix.point) && Number.isFinite(fix.accuracy) && fix.accuracy >= 0 && fix.accuracy <= 50 &&
    Number.isFinite(fix.timestamp) && now - fix.timestamp < FIX_LIFETIME_MS && now >= fix.timestamp - 1000;
}

// Never infer which stops a person skipped. The dialog chooses the first remaining visit.
// The final visit can itself be the route endpoint (an open walk, rather than a loop).
export function destinations(visits, finish, first) {
  if (!Number.isInteger(first) || first < 0 || first > visits.length || !validRoutePoint(finish) || !visits.every(validRoutePoint)) return [];
  const rest = visits.slice(first);
  if (!near(rest.at(-1), finish, 10)) rest.push(finish);
  return rest;
}

let lastRequest = -Infinity;
export async function reroute(mode, from, rest, signal) {
  if (!['foot', 'bike'].includes(mode) || !validRoutePoint(from) || !rest.length || !rest.every(validRoutePoint)) throw new Error('Invalid route');
  const points = [from, ...rest];
  const now = performance.now();
  if (now - lastRequest < 1000) throw new Error('Please wait a moment');
  lastRequest = now;
  const path = points.map(([x, y]) => x.toFixed(5) + ',' + y.toFixed(5)).join(';');
  const response = await fetch(`https://routing.openstreetmap.de/routed-${mode}/route/v1/${mode}/${path}?overview=full&geometries=geojson&steps=true`, {
    signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
  });
  if (!response.ok) throw new Error('Routing unavailable');
  return checkedRoute(await response.json(), points);
}

export function checkedRoute(data, points) {
  const route = data?.routes?.[0], line = route?.geometry?.coordinates, waypoints = data?.waypoints;
  if (data?.code !== 'Ok' || route?.geometry?.type !== 'LineString' || !Array.isArray(line) ||
      line.length < 2 || !line.every(validRoutePoint) || !(Number.isFinite(route.distance) && route.distance > 0) ||
      !(Number.isFinite(route.duration) && route.duration > 0) || !Array.isArray(waypoints) ||
      waypoints.length !== points.length || !near(line[0], points[0], 35) || !near(line.at(-1), points.at(-1), 60) ||
      waypoints.some((w, i) => !near(w?.location, points[i], i ? 60 : 35))) {
    throw new Error('No matching route');
  }
  const result = { line, metres: route.distance, minutes: Math.max(1, Math.round(route.duration / 60)) };
  const maneuvers = routeManeuvers(route);
  if (maneuvers.length) result.maneuvers = maneuvers;
  return result;
}
