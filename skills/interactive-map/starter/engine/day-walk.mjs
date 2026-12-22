// Shared by a saved map and uw. Old route files carry point ids without their layer names.
// Match an entire loop in visit order or leave the map alone. Never guess from a date or layer title.
const hasId = (id) => Number.isFinite(id) || (typeof id === 'string' && id.trim() !== '');
const isRef = (r) => typeof r?.layer === 'string' && !!r.layer && hasId(r.id);
const isBase = (r, day) => r.layer === day.focus?.layer && String(r.id) === String(day.focus?.id);

// Runs use pedestrian paths, but their time comes from the chosen pace.
export function runPace(properties) {
  const pace = properties?.pace_min_km;
  return Number.isFinite(pace) && pace > 0 ? pace : 6;
}

export function runMinutes(metres, pace) {
  return Math.max(1, Math.round(metres * pace / 1000));
}

// Named alternatives share the day switcher, but are never a sequence of dates.
export function routeChoices(plan) {
  return plan?.kind === 'hikes' || plan?.kind === 'routes';
}

/** Places in visit order. Keep repeats and non-point refs so callers can decline to number a day. */
export function dayStops(day) {
  return (Array.isArray(day?.items) ? day.items : []).map((it) => it?.ref).filter((r) => isRef(r) && !isBase(r, day));
}

/** Ordered ids of a loop, excluding the repeated endpoint. Raw coordinates cannot identify pins. */
export function loopIds(feature) {
  const p = feature?.properties;
  if (!['foot', 'run', 'bike'].includes(p?.mode) || p.for != null || feature.geometry?.type !== 'LineString'
    || !hasId(p.from) || !hasId(p.to) || String(p.from) !== String(p.to)
    || !Array.isArray(p.via) || !p.via.length || !p.via.every(hasId)) return null;
  const ids = [p.from, ...p.via].map(String);
  return ids.some((id) => id.includes(',')) ? null : ids;
}

/** Unlinked day index (zero-based) → route layer id. Only one day per loop and one loop per day. */
export function dayWalks(days, layers, features) {
  const links = new Map();
  if (!Array.isArray(days) || !days.length || !Array.isArray(layers) || !layers.some((l) => l?.type === 'route')) return links;
  const points = new Map(), walks = new Map(), taken = new Set(days.map((d) => d?.route));
  for (const l of layers) {
    if (l?.type !== 'points' && l?.type !== 'route') continue;
    const fs = features(l.id);
    // An unloaded layer could hold a second copy of the same id or a second matching walk.
    if (!Array.isArray(fs)) return links;
    if (l.type === 'points') {
      for (const f of fs) {
        if (!hasId(f?.properties?.id)) continue;
        const id = String(f.properties.id);
        points.set(id, points.has(id) || f.geometry?.type !== 'Point' ? null : l.id);
      }
      continue;
    }
    if (typeof l.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(l.id) || l.linkedTo || l.partial || l.animate === false || l.visible === false) continue;
    for (const f of fs) {
      const ids = loopIds(f);
      if (!ids) continue;
      // A bike ride and a walk visiting the same places are alternatives. Only an explicit link can choose one.
      const key = JSON.stringify(ids);
      // A day links to a whole layer. Even an exact match in a collection of alternatives is ambiguous.
      walks.set(key, fs.length !== 1 || walks.has(key) || taken.has(l.id) ? null : l.id);
    }
  }
  const byWalk = new Map();
  days.forEach((day, i) => {
    if (!isRef(day?.focus) || day.depart || /: depart$/.test(day.title) || !Array.isArray(day.items)) return;
    if (day.items.some((it) => it?.ref !== undefined && !isRef(it.ref))) return;
    // A return to the base between visits is a real stop. Omitting it would change the walk.
    const pinned = day.items.map((it) => it?.ref).filter(Boolean);
    if (pinned.slice(1, -1).some((r) => isBase(r, day))) return;
    const refs = [day.focus, ...dayStops(day)];
    if (refs.length < 2 || refs.some((r) => points.get(String(r.id)) !== r.layer)) return;
    const ids = refs.map((r) => String(r.id));
    if (new Set(ids).size !== ids.length) return;
    const walk = walks.get(JSON.stringify(ids));
    if (walk) byWalk.set(walk, byWalk.has(walk) || day.route !== undefined ? null : i);
  });
  for (const [walk, i] of byWalk) if (i !== null) links.set(i, walk);
  return links;
}
