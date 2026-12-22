// Build the first plan for a single city in one call. Use the same place checks, deadlines,
// grouping and draft rules as separate add-point and plan commands.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, makeOut, need, readJSON, slugify, UsageError, UserError } from './util.mjs';
import { openSite, withSiteLock } from './site.mjs';
import { askedEntry, askedOf } from './asked.mjs';
import { timeLeft } from './net.mjs';
import { jobDeadlineValue } from './budget.mjs';

export const help = `itinerary <dir> --city <name> --country <code> --start YYYY-MM-DD
  [--base "<starting landmark>"] [--stay-arranged] --day "<label>: <name>, <name>" … [--json]
  After uw new and opening the card, give one --day per date, in order, for one city.
  Example: uw itinerary trip --city Innsbruck --country AT --start 2027-04-24 --base "Innsbruck Hauptbahnhof" --day "Ride: Hofgarten, Café Katzung"
  Looks up each name in turn. Writes stops:<city-slug>, optional base:<base-slug>, sights:<name-slug>
  and the first plan. Only names from uw new --asked are marked asked. One day means zero nights,
  otherwise one night per day. Use --stay-arranged only when the traveller already has a room.
  Empty sites only. Check the matches, cite the venues, add routes and validate afterward. An incomplete
  lookup or draft exits 2 (4 if unavailable). Continue using add-point and plan on the same site.`;

const uw = fileURLToPath(new URL('../uw.mjs', import.meta.url));
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });
function request(args) {
  const start = need(args, 'start');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isFinite(Date.parse(start)) || new Date(start).toISOString().slice(0, 10) !== start)
    throw new UsageError('itinerary needs a valid --start YYYY-MM-DD');
  const country = need(args, 'country').trim();
  if (!country) throw new UsageError('give a --country name or code');
  const ids = new Set();
  function point(name) {
    name = name.trim();
    if (!name || name.length > 80) throw new UsageError('give each place a name of 1–80 characters');
    const id = slugify(name) || 'place-' + (ids.size + 1);
    if (ids.has(id)) throw new UsageError(`duplicate place id "${id}". Give each visit and the base a distinct name.`);
    ids.add(id);
    return { name, id };
  }
  const city = point(need(args, 'city')), base = args.base == null ? null : point(args.base);
  const days = need(args, 'day').map((raw, i) => {
    const colon = raw.indexOf(':');
    if (colon < 1 || !raw.slice(0, colon).trim()) throw new UsageError('use --day "Label: place, place"');
    return { label: 'day ' + (i + 1) + ' ' + raw.slice(0, colon).trim(), visits: raw.slice(colon + 1).split(',').map(point) };
  });
  if (days.length > 60) throw new UsageError('give at most 60 days');
  return { start, country, city, base, days };
}

// The site may already be open. Stage only data and the config, then commit the config last.
// A concurrent edit or a second call cannot replace an existing plan or even an unlisted layer.
function publish(site, original, staged, files) {
  withSiteLock(site, () => {
    const data = path.join(site.dir, 'data'), existing = stat(data);
    if (fs.readFileSync(site.cfgPath, 'utf8') !== original || (existing && !existing.isDirectory()) ||
        files.some((file) => stat(path.join(site.dir, file))))
      throw new UserError('the site changed during lookup. No itinerary written.');
    fs.mkdirSync(data, { recursive: true });
    const copied = [];
    try {
      for (const file of files) {
        const to = path.join(site.dir, file);
        fs.copyFileSync(path.join(staged, file), to, fs.constants.COPYFILE_EXCL);
        copied.push(to);
      }
      fs.renameSync(path.join(staged, 'map.config.json'), site.cfgPath);
    } catch (e) {
      for (const file of copied) fs.unlinkSync(file);
      throw e;
    }
  });
}

export function run(argv) {
  const args = parseArgs(argv, { city: 'string', country: 'string', start: 'string', base: 'string', 'stay-arranged': 'bool', day: 'multi' },
    { command: 'itinerary', positionals: [1, 1] });
  const { start, country, city, base, days } = request(args);
  const out = makeOut(args), site = openSite(args._[0]);
  const original = fs.readFileSync(site.cfgPath, 'utf8'), cfg = JSON.parse(original);
  const layers = ['stops', 'sights', ...(base ? ['base'] : [])];
  const files = layers.map((id) => 'data/' + id + '.geojson');
  const data = stat(path.join(site.dir, 'data'));
  if (!stat(site.cfgPath).isFile() || cfg.plan || cfg.question || cfg.compare || cfg.layers?.length ||
      (data && !data.isDirectory()) || files.some((file) => stat(path.join(site.dir, file))))
    throw new UserError('itinerary needs an empty site from uw new. To edit an existing trip use uw add-point and uw plan.');
  const staged = fs.mkdtempSync(path.join(site.dir, '.itinerary-'));
  const pins = [], missing = [];
  let exit = 0;
  try {
    fs.writeFileSync(path.join(staged, 'map.config.json'), original);
    const step = (cmd, flags) => {
      const ms = timeLeft();
      if (ms <= 0) return { code: 4, error: 'lookup budget exhausted' };
      const child = spawnSync(process.execPath, [uw, cmd, staged, ...flags, '--json'], {
        encoding: 'utf8', env: { ...process.env, ...(Number.isFinite(ms) ? { INSTAFY_JOB_DEADLINE: jobDeadlineValue(Date.now() + ms) } : {}) },
      });
      if (child.error) throw child.error;
      const actualPath = (s) => s.replaceAll(staged, () => args._[0]);
      if (child.stderr) process.stderr.write(actualPath(child.stderr));
      if (child.status === null || ![0, 2, 4].includes(child.status)) throw new UserError(`${cmd} failed. No itinerary written.`);
      const result = JSON.parse(child.stdout, (_, v) => typeof v === 'string' ? actualPath(v) : v);
      return { ...result, code: child.status };
    };
    const pin = (layer, point, props) => {
      const { name, id } = point;
      const result = step('add-point', ['--layer', layer, '--id', id, '--country=' + country, '--no-fit',
        '--query=' + (layer === 'stops' ? name : name + ', ' + city.name), '--props=' + JSON.stringify(props),
        ...(layer === 'stops' ? ['--kind', 'city'] : [])]);
      if (result.code) {
        exit = Math.max(exit, result.code);
        missing.push({ layer, name, id, result });
        return false;
      }
      const { chosen, status, warnings } = result;
      pins.push({ layer, id, name, chosen, status, warnings });
      return true;
    };
    const finish = (plan = null) => {
      out.result({ ok: !exit, written: !!plan, pins, missing, plan, exit_code: exit }, [
        ...pins.map((p) => `${p.layer}:${p.id} — ${p.chosen.name} (${p.chosen.type}) ${p.chosen.address || ''}`),
        ...missing.map((p) => `Unresolved: ${p.name} (${p.result.error || p.result.refused || p.result.status || 'check the match'})`),
        plan ? plan.days_for_the_reply : 'No itinerary written. Check the names and retry.',
        plan ? 'Check each match, add sources and routes, then run uw validate.' : null,
      ]);
      return exit;
    };
    const nights = days.length === 1 ? 0 : days.length;
    if (!pin('stops', city, { nights, ...(args['stay-arranged'] ? { stay_arranged: true } : {}) })) return finish();
    if (base && !pin('base', base, { stop: city.id })) return finish();
    const flags = ['--stops', 'stops', '--ids', city.id, '--start', start, '--sights', 'sights'];
    if (base) flags.push('--stays', 'base');
    for (const day of days) {
      const placed = day.visits.filter((p) => pin('sights', p, { stop: city.id,
        ...(askedEntry(askedOf(cfg), [p.name], [city.name]) ? { asked: true } : {}) }));
      if (placed.length) flags.push('--day=' + day.label + ': ' + placed.map((p) => p.id).join(','));
    }
    if (!flags.some((f) => f.startsWith('--day='))) return finish();
    const plan = step('plan', flags);
    exit = Math.max(exit, plan.code);
    if ((plan.code && !plan.draft) || !readJSON(path.join(staged, 'map.config.json')).plan?.days?.length) return finish();
    publish(site, original, staged, files);
    return finish(plan);
  } finally { fs.rmSync(staged, { recursive: true, force: true }); }
}
