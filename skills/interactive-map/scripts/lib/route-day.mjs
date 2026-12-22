// Plan a single loop from existing pins. No files change while routing is in flight.
import fs from 'node:fs';
import path from 'node:path';
import { readJSON, writeJSON, UsageError, UserError } from './util.mjs';
import { checkLayerId, configLayer, layerPath, loadLayer, withSiteLock, writeOwnedLayer } from './site.mjs';
import { dayStops, dayWalks, loopIds } from '../../starter/engine/day-walk.mjs';
import { visitItem } from './cmd-plan.mjs';

const key = (ref) => ref.layer + ':' + ref.id;
const badDay = (msg) => { throw new UsageError('--day: ' + msg); };

export function prepareDay(site, args) {
  const { day: n, via } = args;
  const cfg = site.config, plan = cfg.plan, days = plan?.days || [];
  if (!Number.isSafeInteger(n) || n < 1 || !Array.isArray(days)) badDay('use a day number starting at 1');
  if (args.append || args.force || args.to) badDay('a day uses a dedicated loop. Omit --append, --force and --to');
  if (cfg.question || cfg.compare) badDay('a comparison is not an itinerary');
  let day = days[n - 1];
  if (!day) {
    if (n !== 1 || days.length || !args.from || !via.length) badDay('no such day. For a first loop give --day 1 --from layer:id and --via layer:id');
    day = { title: cfg.title || 'Day 1', items: [] };
  }
  if (!Array.isArray(day.items) || day.depart) badDay('use a day with visits');
  const layer = checkLayerId(args.layer || day.route || 'loop' + n);
  if (day.route && day.route !== layer) badDay('this day already uses --layer ' + day.route);
  if (days.some((d, i) => i !== n - 1 && d.route === layer)) badDay('another day uses this route');
  const previous = configLayer(site, layer);
  // Only a dedicated, local route made by uw can be replaced. Do not follow aliases into another layer.
  const file = layerPath(site, layer);
  if (file !== path.join(site.dir, 'data', layer + '.geojson') ||
      cfg.layers.some((l) => l.id !== layer && layerPath(site, checkLayerId(l.id)) === file))
    badDay('use a dedicated data file for the loop');
  const root = fs.realpathSync(site.dir) + path.sep;
  function local(file) {
    if (!fs.realpathSync(file).startsWith(root)) badDay('all layer files must be inside the site');
  }
  local(site.cfgPath);
  if (fs.existsSync(path.dirname(file))) local(path.dirname(file));
  if (fs.existsSync(file)) local(file);
  const old = loadLayer(site, layer, { required: false });
  let savedPace;
  if (previous || old) {
    const f = old?.features[0];
    if (day.route !== layer || previous?.type !== 'route' || old?.uw?.cmd !== 'route' ||
        old.features.length !== 1 || !loopIds(f))
      badDay('use a new loop layer, or link a matching loop with uw set first');
    args.mode ??= f.properties.mode;
    if (f.properties.mode === 'run') savedPace = f.properties.pace_min_km;
    args.id ??= f.properties.id;
    args.name ??= f.properties.name;
  }
  args.layer = layer;
  if (!args.mode) badDay('choose --mode bike, --mode run or --mode foot');
  if (day.focus && args.from && args.from !== key(day.focus)) badDay('keep the existing base or update the day’s focus first');
  args.from ??= day.focus && key(day.focus);
  args.to = args.from;
  const pins = new Map(), points = cfg.layers.filter((l) => l.type === 'points');
  for (const l of points) {
    local(layerPath(site, checkLayerId(l.id)));
    const features = loadLayer(site, l.id).features;
    pins.set(l.id, features);
  }
  function point(ref) {
    const [layer, ...parts] = String(ref).split(':'), id = parts.join(':');
    const f = pins.get(layer)?.find((f) => String(f.properties?.id) === id);
    if (!id || f?.geometry?.type !== 'Point') badDay('use a pinned point, got ' + ref);
    return { layer, id, f };
  }
  const base = point(args.from);
  const oldRefs = dayStops(day).map(key);
  if (!via.length) via.push(...oldRefs);
  if (!via.length) badDay('the day needs at least one pinned visit');
  const changed = oldRefs.join('\n') !== via.join('\n');
  if (changed && day.text && args.text === undefined) badDay('supply the revised --text for the new order, or --text "" to clear it');
  if (args.note !== undefined && (args.note.length > 120 || /[\r\n]/.test(args.note))) badDay('use one line of up to 120 characters for --note');
  const focus = { layer: base.layer, id: base.id };
  const existing = new Map(day.items.filter((it) => it.ref).map((it) => [key(it.ref), it]));
  const removed = oldRefs.filter((ref) => !via.includes(ref));
  if (removed.some((ref) => existing.get(ref)?.asked || point(ref).f.properties.asked))
    badDay('a named visit cannot be dropped. Keep its --via or update the requested places first');
  const visits = via.map((ref) => {
    const { layer, f } = point(ref);
    return existing.get(ref) || visitItem(f.properties, layer);
  });
  let items = day.items;
  if (changed) {
    if (new Set(oldRefs).size !== oldRefs.length) badDay('repeated visits need a manual edit');
    if (day.items.length === oldRefs.length) items = visits;
    else {
      if (visits.length !== oldRefs.length) badDay('keep the same number of visits to preserve other items and breaks');
      let i = 0;
      items = day.items.map((it) => it.ref && oldRefs.includes(key(it.ref)) ? visits[i++] : it);
    }
  }
  if (args.pause !== undefined) {
    const match = /^(\d+):(.+)$/.exec(args.pause), after = Number(match?.[1]);
    if (!after || after > visits.length || !match[2].trim()) badDay('use --pause "1:30-minute coffee break" after a visit');
    const index = items.indexOf(visits[after - 1]);
    if (items[index + 1] && !items[index + 1].ref) badDay('a break or note already follows that visit');
    items = [...items.slice(0, index + 1), { text: match[2].trim() }, ...items.slice(index + 1)];
  }
  const next = { ...day, focus, items, route: layer };
  for (const k of ['text', 'note']) if (args[k] !== undefined) {
    if (args[k].trim()) next[k] = args[k].trim(); else delete next[k];
  }
  // Snapshot before lookup and re-check under the write lock. Never attach a stale response.
  function save(fc, hint, out) {
    const def = previous || hint;
    const matches = dayWalks([{ ...next, route: undefined }], [...points, def], (id) => id === layer ? fc.features : pins.get(id));
    if (matches.get(0) !== layer) badDay('use distinct point ids and one foot, run or bike loop from the base through every visit');
    return withSiteLock(site, () => {
      const current = readJSON(site.cfgPath);
      if (JSON.stringify(current) !== JSON.stringify(cfg) ||
          JSON.stringify(loadLayer(site, layer, { required: false })) !== JSON.stringify(old) ||
          points.some((l) => JSON.stringify(loadLayer(site, l.id).features) !== JSON.stringify(pins.get(l.id))))
        throw new UserError('the map changed while routing. Review the current day and retry');
      if (hint) current.layers.push(hint);
      current.plan ??= { title: 'Plan' };
      current.plan.days ??= [];
      current.plan.days[n - 1] = next;
      // Keep replaced suggestions on the map as alternatives. Only undeclared late pins
      // should trigger the validator’s “on the map but in no day” warning.
      if (changed && Array.isArray(plan?.sights)) {
        const onPlan = new Set(current.plan.days.flatMap((d) => dayStops(d).map(key)));
        const omitted = removed.filter((ref) => !onPlan.has(ref) && plan.sights.includes(point(ref).layer));
        const unplaced = new Set([...(plan.unplaced || []), ...omitted].filter((ref) => !onPlan.has(ref)));
        if (unplaced.size) current.plan.unplaced = [...unplaced];
        else delete current.plan.unplaced;
        if (omitted.length && Array.isArray(plan.together)) {
          current.plan.together = plan.together.map((group) => {
            if (!group.refs.some((ref) => omitted.includes(ref))) return group;
            const refs = group.refs.filter((ref) => !omitted.includes(ref));
            return { ...group, refs: [...new Set([...refs, ...via.filter((ref) => !oldRefs.includes(ref))])] };
          }).filter((group) => group.refs.length);
        }
      }
      const w = writeOwnedLayer(site, layer, fc, { cmd: 'route', out });
      writeJSON(site.cfgPath, current, { pretty: true });
      return w;
    });
  }
  return { save, savedPace, title: day.title || `Day ${n}` };
}
