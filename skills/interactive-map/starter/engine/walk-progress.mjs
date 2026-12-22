// Local metre approximation for a city walk. Progress belongs to this watch only.
export const MATCH_ACCURACY_M = 20;
export const validRoutePoint = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
  Math.abs(p[0]) <= 180 && Math.abs(p[1]) < 85;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unknown = () => null;

function geometry(line) {
  if (!Array.isArray(line) || line.length < 2 || !line.every(validRoutePoint)) return null;
  const [lng, lat] = line[0], scale = 111195 * Math.cos(lat * Math.PI / 180);
  const local = ([x, y]) => [(x - lng) * scale, (y - lat) * 111195];
  const path = line.map(local), metres = [0];
  for (let i = 1; i < path.length; i++) metres.push(metres[i - 1] + distance(path[i - 1], path[i]));
  return metres.at(-1) ? { lng, lat, scale, local, path, metres } : null;
}

// Keep route-step vertex indices intact, including repeated coordinates.
export function routeMetres(line) { return geometry(line)?.metres ?? null; }

// A loop can start at its finish. Require the final section of the track
// as well as a precise position close to the endpoint.
export function atTrackEnd(length, along, accuracy, distanceToEnd) {
  return length - along <= Math.min(12, length / 4) && accuracy <= 12 && distanceToEnd <= 12;
}

// Navigation opts in to along-route distances and joining partway through.
// Only a result with an `along` value identifies a reliable position.
export function createWalkProgress(line, stops = [], { navigation = false, trail = false } = {}) {
  const route = geometry(line);
  if (!route || !Array.isArray(stops) || !stops.every(validRoutePoint)) return unknown;
  const { lng, lat, scale, local, path, metres } = route;
  const length = metres.at(-1), segments = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], size = metres[i] - metres[i - 1];
    if (!size) continue;
    segments.push({ x: a[0], y: a[1], dx: (b[0] - a[0]) / size, dy: (b[1] - a[1]) / size, size, start: metres[i - 1] });
  }

  // Keep all near ties. A street may occur on both the outward and return legs.
  function project([px, py], tolerance = 3) {
    let best = Infinity;
    const hits = [];
    for (const { x, y, dx, dy, size, start } of segments) {
      const t = Math.max(0, Math.min(size, (px - x) * dx + (py - y) * dy));
      const offset = Math.hypot(px - x - t * dx, py - y - t * dy);
      best = Math.min(best, offset);
      if (offset <= best + tolerance) hits.push({ along: start + t, offset });
    }
    return { best, hits: hits.filter(h => h.offset <= best + tolerance) };
  }
  const nearest = hits => hits.reduce((a, b) => a.offset <= b.offset ? a : b);

  function continuous(hits, from, step) {
    if (step > 120) return null;
    // A bend can make the straight-line step shorter than the street.
    const nearby = hits.filter(h => h.along >= from - 20 && h.along <= from + 1.5 * step + 20);
    if (!nearby.length) return null;
    // Only break equal-distance ties by expected progress on a shared street.
    const closest = nearest(nearby), expected = from + step;
    return nearby.filter(h => h.offset <= closest.offset + 0.001)
      .reduce((a, b) => Math.abs(a.along - expected) <= Math.abs(b.along - expected) ? a : b);
  }

  const visits = [];
  for (const point of stops.map(local)) {
    const { best, hits } = project(point);
    if (best > 60 || hits.at(-1).along - hits[0].along > 50) return unknown;
    const hit = nearest(hits);
    // Keep 15 m approach windows separate so repeated fixes cannot consume two visits.
    if (hit.along < (visits.at(-1)?.along ?? 0) + 35) return unknown;
    visits.push({ ...hit, point });
  }

  // Use the very same projection for public approach landmarks and the moving dot.
  function measure(point) {
    if (!validRoutePoint(point)) return null;
    const { hits } = project(local(point));
    if (hits.at(-1).along - hits[0].along > 50) return null;
    return nearest(hits);
  }

  const pointOn = ({ x, y, dx, dy }, d) => [lng + (x + dx * d) / scale, lat + (y + dy * d) / 111195];

  // Preview and live guidance use the same metre axis. Seeking never mutates
  // the GPS match, even on a section that occurs twice in the geometry.
  function at(m) {
    if (!Number.isFinite(m)) return null;
    const along = Math.max(0, Math.min(m, length));
    let lo = 0, hi = segments.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (segments[mid].start <= along) lo = mid;
      else hi = mid - 1;
    }
    const point = pointOn(segments[lo], along - segments[lo].start);
    const i = visits.findIndex(v => v.along > along);
    return { offRoute: false, point, along, next: i < 0 ? null : i,
      distance: Math.round((visits[i]?.along ?? length) - along),
      remaining: Math.round(length - along), arrived: along === length };
  }

  // A watch may join a ride midway. After an interruption, never choose
  // between distinct passes through the same street using proximity alone.
  let last, candidate, retrace, started = false, fixes = 0;
  function reset(briefLoss = false) {
    // Providers can report a temporary error between every pair of fixes.
    // Let a slow walker build evidence on one unambiguous trail segment.
    if (trail && briefLoss) {
      if (last) last.interrupted = true;
    } else last = candidate = null;
    retrace = null;
    navigate.canChooseLeg = false;
  }

  // A loop may double back on the same road, including a small jog onto the
  // other side of the road. A first fix at that doorway fits either direction.
  const approach = Math.min(35, length / 4);
  const sharedApproach = navigation && distance(path[0], path.at(-1)) <= 12 &&
    distance(local(at(approach).point), local(at(length - approach).point)) <= 12;

  // A new watch may start on a street travelled in both directions. Require
  // two separate movements along the same geometry, advancing on just one leg.
  function joinRetrace(hits, p, accuracy, span, choice) {
    const from = retrace;
    retrace = null;
    const lo = hits[0].along, hi = hits.at(-1).along;
    if (hi - lo <= 2 * span || hits.some(h => h.along > lo + span && h.along < hi - span)) return null;
    const a = nearest(hits.filter(h => h.along <= lo + span));
    const b = nearest(hits.filter(h => h.along >= hi - span));
    const origin = sharedApproach && accuracy <= 12 && a.along <= approach && length - b.along <= approach &&
      distance(p, path[0]) <= 12 && distance(p, path.at(-1)) <= 12;
    if (origin && choice === 'leaving') return a;
    if (origin && choice === 'returning') return b;
    navigate.canChooseLeg = origin;
    // Outside the shared endpoint require both passes to project to the same point.
    const same = distance(local(at(a.along).point), local(at(b.along).point)) <= 0.25;
    if (!same && !origin) return null;
    retrace = { p, accuracy, a: a.along, b: b.along, origin };
    if (!from) return null;
    const step = distance(from.p, p), delta = a.along - from.a, reverse = b.along - from.b;
    if (step > 120 || Math.abs(delta) > 1.5 * step + 20) return null;
    const movement = Math.max(10, from.accuracy + accuracy);
    if (step <= movement || Math.abs(delta) <= movement || Math.abs(reverse) <= movement) {
      retrace = from;
      return null;
    }
    // At a shared endpoint the two sides of the street can differ slightly
    // in length. Both projections must still confirm opposite directions.
    if (Math.abs(delta + reverse) > (origin || from.origin ? movement : 0.5)) return null;
    // Moving away from the head of the route beyond both uncertainty circles
    // establishes departure. A lone fix there never does.
    if (from.origin && same && delta > 0) return a;
    retrace.direction = Math.sign(delta);
    if (retrace.direction === from.direction) return delta > 0 ? a : b;
    return null;
  }

  function navigate(position, accuracy, _withProgress, initialAlong, choice) {
    navigate.canChooseLeg = false;
    if (!validRoutePoint(position) || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 50) { reset(); return null; }
    const p = local(position), tolerance = Math.max(3, accuracy);
    const { best, hits } = project(p, tolerance);
    if (best > Math.max(30, 2 * accuracy)) {
      // A brief detour on a hike can still return to the last known leg.
      // Never carry unconfirmed movement across an off-track fix.
      if (trail) candidate = retrace = null;
      else reset();
      return { offRoute: true };
    }
    if (accuracy > MATCH_ACCURACY_M || best > 20) { reset(); return null; }

    // Nearby segment endpoints on a sampled bend are one local match.
    const span = 2 * tolerance + 15;
    const distinct = matches => matches.at(-1).along - matches[0].along > span;
    const ambiguous = distinct(hits);
    // A brief outage can bridge a small step on an unambiguous trail,
    // never a crossing or a turn back along the same path.
    let hit = last && !(last.interrupted && ambiguous) &&
      continuous(hits.filter(h => h.offset <= 20), last.along, distance(last.p, p));
    // A verified join can disambiguate two passes through a street, but
    // the current GPS must still independently match one nearby section.
    if (!started && !candidate && Number.isFinite(initialAlong)) {
      const near = hits.filter(h => Math.abs(h.along - initialAlong) <= 20 && h.offset <= Math.min(best + 3, 20));
      if (near.length && !distinct(near)) hit = nearest(near);
    }
    fixes++;
    if (!hit && (!started || trail) && ambiguous) hit = joinRetrace(hits, p, accuracy, span, choice);
    else retrace = null;
    // Keep an immediate start where the route leaves on a different road.
    const nearStart = ambiguous
      ? !sharedApproach && fixes <= 2 && distance(p, path[0]) <= Math.min(tolerance, 12)
      : distance(p, path[0]) <= 35;
    if (!hit && !started && nearStart) {
      const start = hits.filter(h => h.along <= approach && h.offset <= best + 3);
      if (start.length) hit = nearest(start);
    }
    if (!hit) {
      last = null;
      // Require forward movement outside both fixes' uncertainty circles.
      if (ambiguous) { candidate = null; return null; }
      hit = nearest(hits);
      const step = candidate ? distance(candidate.p, p) : Infinity;
      const delta = candidate && hit.along - candidate.along;
      if (step > 120 || delta < -tolerance || delta > 1.5 * step + 20) {
        candidate = { p, accuracy, along: hit.along };
        return null;
      }
      const movement = Math.max(10, accuracy + candidate.accuracy);
      if (step <= movement || delta <= movement) return null;
    }
    const along = trail ? hit.along : Math.max(last?.along ?? 0, hit.along);
    started = true;
    candidate = retrace = null;
    navigate.canChooseLeg = false;
    last = { p, along };
    // A hiking track has no turns or ordered visits. Keep its actual
    // remaining distance even when the endpoint fix is too weak for arrival.
    if (trail) return { offRoute: false, along };
    const arrived = atTrackEnd(length, along, accuracy, distance(p, path.at(-1)));
    if (along === length && !arrived) return null;
    return at(arrived ? length : along);
  }

  let previous, along = 0, index = 0;
  function follow(position, accuracy, withProgress = false) {
    if (!validRoutePoint(position) || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 50) return null;
    const p = local(position), { best, hits } = project(p);
    const offRoute = best > Math.max(30, 2 * accuracy);
    let matched = false;
    const reliable = !offRoute && accuracy <= MATCH_ACCURACY_M && best <= 20;
    // Landmarks may also occur on a route with no visits, or after the last stop.
    if (visits[index] || (withProgress && reliable && (previous || distance(p, path[0]) <= 35))) {
      if (!previous) {
        const start = hits.filter(h => h.along <= 35);
        if (!start.length || distance(p, path[0]) > 35 || offRoute) return null;
        along = nearest(start).along;
        if (visits[0] && along >= visits[0].along - 15) return null;
        previous = p;
        matched = reliable;
      } else if (reliable) {
        const hit = continuous(hits, along, distance(previous, p));
        // A gap can hide later landmarks, but cannot undo a confirmed final stop.
        if (!hit) return visits[index] ? null : { offRoute, next: null, distance: null };
        const visit = visits[index];
        if (visit && hit.along > visit.along + 15) return null;
        if (visit && Math.abs(hit.along - visit.along) <= 15 && distance(p, visit.point) <= visit.offset + 18) index++;
        matched = true;
        // A fix in the approach window can be the last one before turning back at a stop.
        along = Math.max(hit.along, visits[index - 1]?.along ?? 0);
        previous = p;
      }
    }
    const next = visits[index] ? index : null;
    const state = { offRoute, next, distance: next === null ? null : Math.round(distance(p, visits[next].point)) };
    if (withProgress && matched) state.along = along;
    return state;
  }
  const update = navigation || trail ? navigate : follow;
  if (navigation || trail) update.reset = reset;
  if (navigation) {
    update.at = at;
    update.stopsM = visits.map(v => v.along);
  }
  // Use the matched distance, not another nearest-point query on a shared street.
  update.ahead = (from, metres) => {
    if (!Number.isFinite(from) || from < 0 || from >= length) return null;
    const points = [], end = from + metres;
    let last;
    for (const seg of segments) {
      const { dx, dy, start, size } = seg;
      if (start + size <= from) continue;
      // Do not show opposing arrows where the route doubles back on itself.
      if (last && last.dx * dx + last.dy * dy < -0.85) return { points, continues: true };
      if (!points.length) points.push(pointOn(seg, from - start));
      points.push(pointOn(seg, Math.min(size, end - start)));
      if (start + size >= end) break;
      last = seg;
    }
    return { points, continues: end < length };
  };
  update.lengthM = length;
  update.measure = measure;
  return update;
}
