// `set`: edit a feature's properties (note, name, metrics…) or remove it, without geocoding or re-fetching anything.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, makeOut, readJSON, writeJSON, writeGeoJSON, propsArg, UsageError, UserError } from './util.mjs';
import { openSite, readSiteJSON, loadLayer, layerPath, withSiteLock, placeIndex, checkLayerId, configLayer } from './site.mjs';
import { dayWalks } from '../../starter/engine/day-walk.mjs';
import { unnamedSource, unnamedSourceLine, lateSourceLine, sourceStamp, sourceNotRead, sourceNotReadRefusal, readPage, readSource, readSourceLine, OWN_PAGE_WAY, siteOf, whereSource, LISTING_LAYER } from './cmd-cite.mjs';
import { cacheOff } from './net.mjs';
import { isAreaPin } from './stays.mjs';
import { isLodging } from './registry-geo.mjs';
import { expectOf } from './expect.mjs';
import { REPLY_WITHIN_S } from './turn-advice.mjs';
import { NOT_CHECKED, planDraftAgain, draftAgainLine } from './cmd-plan.mjs';
import { askedOf, askedEntry, askedArea, pinNames, namedThisTurn, askedNameFix } from './asked.mjs';
import { clearMissing, pinOfFeature } from './missing.mjs';

export const help = `set <dir> <layer>:<id> [--note "…"] [--name "…"] [--emoji 🏨] [--props '{"price":120}' | --props-file <file|->] [--unset key1,key2] [--remove] [--json]
set <dir> plan:day<N> --note "…" | --unset note [--json]
set <dir> plan:day<N> --route <layer> [--json]
  For a map selection, pass --picked <configBlobOid>:<layerBlobOid> from mapSelection with the exact layer and
  feature IDs. This targets a declared feature and checks both files again under the write lock. For inline data
  both IDs are the config blob. On mismatch ask for a fresh tap. Never retry without the check.
  If a feature shares a day reference, use --as day for a day's note or --as feature for a direct feature edit.
  Changes one feature in the layer's local file or inline GeoJSON (other properties, metrics and geometry stay), or
  removes it (--remove: only a place the person asks to drop, never one they named or one pinned to see to get past a
  refusal or a failing check; one they named, "asked": true, is refused unless the same command has --unset asked).
  A trip's days that uw plan wrote as a draft in this turn (it refused days short of places) are planned again without
  a place removed ("Days planned again without it …"; JSON planned_again), still a draft.
  No network, but to read a new source_url (below). Use it to fix a note, label or prop after add-point / enrich instead
  of re-running them.
  plan:day1 is the plan's first day: --note gives that day its own line (a note for day 1: "book the tickets ahead"),
  shown under the day's text in the Plan tab, above its places (a map made before day notes keeps it but does not
  show it: said); --note "" or --unset note takes it off. A place's or a stop's note shows on its own card, never in a
  day. uw plan, run again, keeps each day's note.
  --route links a route to its day without a lookup. Use one foot, run or bike loop from the day's focus back
  to it, with --via for each place in order. An existing link is never replaced.
  Geometry and "id" cannot be changed here (re-run add-point for a different place).
  A new source_url that \`uw cite\` did not read in the last hours is read first, as uw cite reads a page (robots.txt,
  link-only sites, bot checks; kept for uw validate). One that cannot be read (HTTP 404, refused, no answer in time) is
  refused (exit 2, with why; nothing changed): give the place its own page instead. So is an address that is not a page
  (an image, a PDF), and a page that does not name the place or that another place already cites, where uw validate
  fails it: a trip's places to see, an area to stay in that says why (exit 2, "cite its own page"). Elsewhere, or with
  under about 3 minutes left on the turn's clock, it is said and taken. A listing's items (a layer named events,
  whats-on, gigs, concerts, festivals or exhibitions) share the listing they were read from: never refused for that.
  A new source_url (or --unset source_url) given without "source" drops the "source" that named the old page's
  publisher, so no list names a site the place no longer cites (kept: one that says where the place is, such as
  OpenStreetMap, a register or coordinates, and one for a page of the same site): give "source" with the page.
  A new source_url or source goes to the place's items in the plan's days too (the Plan tab's link under it; marked
  not checked while the place has no page of its own), so the days stay as they are: no new uw plan. An item that links
  another page is left as it is. --props '{"asked":true}' marks a place the person's message named (only that, never to
  get past a check): its items in the days count for their day, as uw plan and uw validate count it. Once the map
  keeps the places the person named (uw new --asked), the mark goes only on one of them in that turn (said, nothing
  marked); in a later turn the place joins the list.
  Text with an apostrophe or quotes: --props-file - <<'JSON', the object on the next line, then JSON (no shell quoting).`;

/** `turn`: the turn's clock, as uw.mjs gives it to validate ({ turnLeftS, turnStartedMs }). */
export async function run(argv, turn = {}) {
  const args = parseArgs(argv, { note: 'string', route: 'string', name: 'string', emoji: 'string', props: 'string', 'props-file': 'string', unset: 'string', remove: 'bool', picked: 'multi', as: 'multi' },
    { positionals: [2, 2], command: 'set' });
  if (args.help) return console.log(help);
  const out = makeOut(args);
  const [as] = args.as;
  if (args.as.length > 1 || (args.as.length && !['feature', 'day'].includes(as))) {
    throw new UsageError('Choose --as feature or --as day once.');
  }
  if (args.picked.length > 1 || (args.picked.length && !/^[0-9a-f]{40}:[0-9a-f]{40}$/.test(args.picked[0]))) {
    throw new UsageError('Use --picked <configBlobOid>:<layerBlobOid> from the same mapSelection.');
  }
  const [configBlobOid, layerBlobOid] = args.picked[0]?.split(':') || [];
  const m = String(args._[1]).match(/^([^:]+):(.+)$/);
  if (!m) throw new UsageError(`"${args._[1]}" must be <layer>:<featureId>, e.g. hotels:via-loft (a day: plan:day1)`);
  const [, layer, id] = m;
  if (as === 'day' && (configBlobOid || layer !== 'plan' || !DAY_REF.test(id))) {
    throw new UsageError('Use --as day only for a plan day without a map selection.');
  }
  const site = openSite(args._[0], { configBlobOid });
  const pick = { configBlobOid, layerBlobOid };
  if (!configBlobOid && as !== 'feature' && layer === 'plan' &&
      (DAY_REF.test(id) || (!configLayer(site, layer) && !loadLayer(site, layer, { required: false })))) {
    return setDay(args, out, site, id);
  }
  if (args.route !== undefined) throw new UsageError('--route is for a day: uw set <site> plan:day1 --route <layer>');
  // a new source_url no uw cite read is read here first, as uw cite would read it (cmd-cite.mjs readSource), then
  // judged as a page uw cite read: a round trip a place ("cite it first", cite, set again) is gone. Outside the site's
  // write lock: nothing waits on the network inside it
  const given = args.remove ? null : propsArg(args);
  let readNow = null;
  const now = typeof given?.source_url === 'string' ? target(site, layer, id, pick).f : null;
  if (now && given.source_url !== now.properties?.source_url) {
    const miss = sourceNotRead(given.source_url);
    if (miss && !miss.not_page) readNow = await readSource(given.source_url);
  }
  // the layer and map.config.json are read, changed and written under the site's write lock (another uw command may
  // write them at the same time); nothing here waits on the network
  const done = withSiteLock(site, () => {
    site.config = readSiteJSON(site.dir, site.cfgPath, configBlobOid);
    const { fc, i, f, inline } = target(site, layer, id, pick);
    const before = { ...f.properties };
    let updateAsked = false;
    let changed = [], late = null, twin = null, dropped = null, unmarked = null;
    if (args.remove) {
      // a place the person named stays on the map and on its day: removed only when they ask to drop it, with its mark
      // taken off in the same command. A turn removed every place it had pinned, the two the person named among them,
      // seconds after a refusal, and its reply promised a day around them. One place pinned twice keeps its other pin,
      // which takes the mark
      if (f.properties.asked === true && !String(args.unset || '').split(',').map((x) => x.trim()).includes('asked')) {
        const place = placeIndex(fc.features);
        twin = fc.features.find((g, j) => j !== i && place[j] === place[i]) || null;
        if (!twin) return { f, changed: [], named: true };
        twin = { id: String(twin.properties.id), before: { ...twin.properties }, f: twin };
        twin.f.properties.asked = true;
      }
      fc.features.splice(i, 1);
      changed = ['(removed)'];
    } else {
      const extra = { ...given };
      if ('id' in extra) throw new UsageError('--props cannot change "id" (refs, votes and the URL hash use it)');
      if (args.note !== undefined) extra.note = args.note;
      if (args.name !== undefined) extra.name = args.name;
      // a Latin --name is also the English label when the feature has one (else OSM's old name_en keeps showing)
      if (args.name !== undefined && /[A-Za-z]/.test(args.name) && f.properties.name_en !== undefined && extra.name_en === undefined) extra.name_en = args.name;
      if (args.emoji !== undefined) extra.emoji = args.emoji;
      for (const [k, v] of Object.entries(extra)) { if (JSON.stringify(f.properties[k]) !== JSON.stringify(v)) changed.push(k); f.properties[k] = v; }
      // an English name given here answers the adapters' / areas' "needs_english" flag
      if (/[A-Za-z]/.test(extra.name_en || '') && f.properties.needs_english) { delete f.properties.needs_english; changed.push('-needs_english'); }
      for (const k of (args.unset || '').split(',').map((x) => x.trim()).filter(Boolean)) {
        if (k === 'id') throw new UsageError('cannot unset "id"');
        if (k in f.properties) { delete f.properties[k]; changed.push('-' + k); }
      }
      // a new page (or none) given without its publisher: the "source" that named the old page's goes with it, unless
      // it says where the place is (a lookup's open data, the person's own coordinates) or the page is on the same
      // site. A pin kept a tourism site's name over its encyclopedia page, and uw validate listed that site
      if (changed.some((k) => k === 'source_url' || k === '-source_url') && !('source' in extra) && before.source_url
        && typeof f.properties.source === 'string' && !whereSource(f.properties.source) && siteOf(before.source_url) !== siteOf(f.properties.source_url)) {
        dropped = f.properties.source;
        delete f.properties.source;
        changed.push('-source');
      }
      // a mark that the person named the place goes only on a place they named, once the map keeps their list (uw new
      // --asked; asked.mjs); in a later turn a place the person names then joins it
      if (changed.includes('asked') && f.properties.asked === true) {
        const list = askedOf(site.config);
        if (list.length && !askedEntry(list, pinNames(f.properties), askedArea(site.config))) {
          if (namedThisTurn(list, turn?.turnStartedMs ?? null)) {
            if (before.asked === undefined) delete f.properties.asked; else f.properties.asked = before.asked;
            changed = changed.filter((k) => k !== 'asked');
            unmarked = list;
          } else {
            site.config.asked = [...list, { name: String(f.properties.name_en || f.properties.name || id), at: new Date().toISOString() }];
            updateAsked = true;
          }
        }
      }
      if (!changed.length) return { f, changed, dayItems: 0, unmarked };
      // a new page no uw cite read (or one it found is not a page), or one uw validate fails as not the place's own,
      // is not its source: refused, nothing written (cmd-cite.mjs sourceNotRead, sourceNotOwn below). With too little
      // time left to cite, validate only warns about the latter: taken, and said
      const failed = readNow?.failed && f.properties.source_url === given.source_url ? { url: given.source_url, failed: readNow.failed } : null;
      const notRead = changed.includes('source_url') ? failed ?? sourceNotRead(f.properties.source_url) ?? sourceNotOwn(site, layer, f, turn) : null;
      if (notRead && !notRead.late) return { f, changed: [], refused: notRead };
      late = notRead;
      // a new page: when it was set (uw validate judges a page no uw cite read for a place this turn gave a source)
      if (changed.includes('source_url') || changed.includes('-source_url')) sourceStamp(f.properties, before);
    }
    if (!inline) writeGeoJSON(layerPath(site, layer), fc);
    if (inline || updateAsked) writeJSON(site.cfgPath, site.config, { pretty: true });
    // the place's items in the days link the page it cites (uw plan copied it there): a new page goes to them too, and
    // so does a mark the person named it ("asked"), which counts it for its day
    const dayItems = !args.remove && changed.some((k) => /^-?(source(_url)?|asked|name|name_en)$/.test(k)) ? withDayItems(site, layer, id, before, f.properties, { late: !!late }) : 0;
    if (twin) withDayItems(site, layer, twin.id, twin.before, twin.f.properties);
    // a place named here by a name it was listed under as "not found yet" (its English name, the name the person gave
    // it) takes that entry off, as uw add-point's pin of it does: never "Not found yet" beside its own pin
    let unlisted = 0;
    if (!args.remove && changed.some((k) => /^(name|name_en|looked_up_as)$/.test(k))) {
      const cfg = readJSON(site.cfgPath);
      unlisted = Array.isArray(cfg.missing) ? clearMissing(cfg, { ...pinOfFeature(layer, f), byId: false }) : 0;
      if (unlisted) { if (!cfg.missing.length) delete cfg.missing; writeJSON(site.cfgPath, cfg, { pretty: true }); site.config = cfg; }
    }
    return { f, changed, dayItems, late, dropped, unmarked, unlisted };
  });
  const { f, changed, dayItems, refused, late, named, dropped, unmarked, unlisted } = done;
  // A suggested retry must keep the original target even if the command refused to write.
  const ref = args._[1] + (configBlobOid ? ' --picked ' + args.picked[0] : as ? ' --as feature' : '');
  if (unmarked) out.warn(`not marked as a place the person named: they named ${unmarked.map((a) => `"${a.name}"`).join(', ')}, not "${f.properties.name_en || f.properties.name || id}"; it stays a place you chose (its own page counts it on its day). `
    + `Only if it IS one of them under another name (its local name): ${askedNameFix(args._[0], ref, unmarked.length === 1 ? unmarked[0].name : undefined)}`);
  if (named) {
    const name = f.properties.name_en || f.properties.name || id;
    const next = `uw set ${args._[0]} ${ref} --unset asked --remove`;
    if (out.json) process.stdout.write(JSON.stringify({ ok: false, refused: 'named_by_the_person', layer, id, next }, null, 2) + '\n');
    console.error([
      `REFUSED: "${name}" is a place the person named: it stays on the map and on its day, marked not checked while it has no page of its own. Nothing was changed.`,
      `Never remove it to get past a refusal or a failing check. Its own page: ${OWN_PAGE_WAY}; uw cite <that page> --grep "<its name>", then uw set ${args._[0]} ${ref} --props-file - with {"source_url":"<that page>","source":"<site>"}.`,
      `Only when the person asks to drop it: ${next}`,
    ].join('\n'));
    return 2;
  }
  if (refused) {
    const { lines, refused: why, next } = sourceNotReadRefusal(refused, f.properties.name_en || f.properties.name || id, 'Nothing was changed.', args._[0]);
    if (out.json) process.stdout.write(JSON.stringify({ ok: false, refused: why, layer, id, source_url: refused.url, ...(refused.failed ? { why: refused.failed } : {}), next, ...(refused.shared ? { cited_by: refused.shared } : {}) }, null, 2) + '\n');
    console.error(lines.join('\n'));
    return 2;
  }
  if (readNow?.read && changed.includes('source_url')) console.error(readSourceLine(readNow.read, f.properties.name_en || f.properties.name || id));
  if (!changed.length) { out.result({ ok: true, layer, id, changed: [] }, [`Nothing changed on ${layer}:${id}.`]); return 0; }
  // a page uw cite read that does not name the place is not its source: said now, while the turn can cite its own page
  // (two places once cited a routes page that named neither, and the reply vouched for it)
  const miss = !args.remove && changed.some((k) => k === 'source_url' || /^name/.test(k)) ? unnamedSource(f.properties) : null;
  // a place removed from the days uw plan wrote as a draft in this turn: they are planned again without it, as uw
  // add-point plans them again with a place it pins (cmd-plan.mjs planDraftAgain). A change of a place's page is in its
  // items already (above)
  const replanned = args.remove ? planDraftAgain(site.dir, args._[0], turn) : null;
  out.result({ ok: true, layer, id, changed, removed: !!args.remove, ...(dayItems ? { day_items: dayItems } : {}), ...(unlisted ? { missing_removed: true } : {}), ...(miss ? { source_not_named: miss } : {}), ...(replanned ? { planned_again: replanned } : {}) }, [
    args.remove ? `Removed ${layer}:${id} (${f.properties.name || ''}). Re-run enrich / legs / routes that used it.` : `Updated ${layer}:${id}: ${changed.join(', ')}.`,
    unlisted ? 'map.config.json: removed its "not found yet" entry (it is on the map under that name).' : null,
    replanned ? draftAgainLine(replanned, 'without it') : null,
    dropped ? `Its source "${dropped}" named the old page's publisher and went with it: give "source" with a source_url to name the new page's.` : null,
    dayItems && changed.some((k) => /^-?source(_url)?$/.test(k)) ? `Its ${dayItems === 1 ? 'item' : `${dayItems} items`} in the plan's days link${dayItems === 1 ? 's' : ''} ${f.properties.source_url ? 'that page now' : 'no page now'}${f.properties.source_url && !late ? '' : ', marked not checked'}; the days are as they were.` : null,
    dayItems && changed.some((k) => /^-?asked$/.test(k)) ? `Its ${dayItems === 1 ? 'item' : `${dayItems} items`} in the plan's days ${f.properties.asked === true ? `count${dayItems === 1 ? 's' : ''} for ${dayItems === 1 ? 'its day' : 'their days'} as a place the person named` : `no longer count${dayItems === 1 ? 's' : ''} as a place the person named`}; the days are as they were.` : null,
  ]);
  if (late) out.warn(lateSourceLine(late));
  else if (miss) out.warn(unnamedSourceLine(miss, args._[0], ref));
  return 0;
}

// Match the map viewer. A safe integer and its string count as the same id. Missing ids never match "undefined".
const featureId = value => typeof value === 'string' || Number.isSafeInteger(value) ? String(value) : null;

// An undeclared file may be edited before registration. Once the layer is declared, its own data is
// authoritative, even when an older data/<layer>.geojson still has a feature with the same id.
function target(site, layer, id, { configBlobOid, layerBlobOid, optional = false } = {}) {
  const layers = (site.config.layers || []).filter(l => l?.id === layer);
  if (layers.length > 1) throw new UserError(`duplicate layer id "${layer}" in map.config.json`);
  const data = layers[0]?.data;
  const inline = data?.type === 'FeatureCollection' && Array.isArray(data.features);
  const local = typeof data === 'string' && data.trim() && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(data);
  if (configBlobOid && (!layers.length || (inline && configBlobOid !== layerBlobOid))) {
    throw new UserError('Cannot match the selected layer. Ask the person to reselect the feature.', 2);
  }
  if (!layers.length) checkLayerId(layer);
  else if (!inline && !local) {
    throw new UserError(`layer "${layer}" needs a local file or an inline GeoJSON FeatureCollection`);
  }
  const fc = inline ? data : loadLayer(site, layer, { required: !optional || !!layers.length, blobOid: layerBlobOid });
  if (!fc) return null;
  const ids = fc.features.map(f => featureId(f?.properties?.id));
  const i = ids.indexOf(id);
  if (i < 0) {
    if (optional) return null;
    const known = ids.filter(Boolean);
    throw new UserError(`no feature "${id}" in layer "${layer}". Ids: ${known.slice(0, 10).join(', ')}${known.length > 10 ? ', …' : ''}`);
  }
  if (ids.lastIndexOf(id) !== i) throw new UserError(`duplicate feature id "${id}" in layer "${layer}"`);
  return { fc, i, f: fc.features[i], inline };
}

const DAY_REF = /^(?:day-?)?(\d{1,3})$/i;
const DAY_NOTE_MAX = 120;

/** `uw set <site> plan:day<N> --note "…"`: day N's own line (a note for the day, a warning, a plan B), which the Plan
 *  tab shows under the day's text and above its places, as Instafy's timeline page shows a day's note. A day is not a
 *  feature: "Add a note to day 1: book the Alcázar tickets ahead." went on the city's stop (a 5 Nov 2026 run), whose
 *  card showed it while day 1 did not, and the reply said "as a day 1 note". --note "" or --unset note takes it off. */
function setDay(args, out, site, ref) {
  const n = DAY_REF.exec(ref)?.[1];
  if (!n) throw new UsageError(`"plan:${ref}" names no day: plan:day1 is the plan's first day, plan:day2 the second`);
  const other = ['name', 'emoji', 'props', 'props-file'].filter((k) => args[k] !== undefined).concat(args.remove ? ['remove'] : []);
  if (other.length) throw new UsageError(`a day takes --note "…" or --unset note; ${other.map((k) => `--${k}`).join(', ')} ${other.length === 1 ? 'is' : 'are'} for a place: uw set ${args._[0]} <layer>:<id> …`);
  const unset = (args.unset || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (unset.some((k) => k !== 'note')) throw new UsageError('a day can only take its note off: --unset note');
  const route = args.route === undefined ? null : checkLayerId(args.route);
  if (route && (args.note !== undefined || unset.length)) throw new UsageError('set the route and the note in separate commands');
  if (!route && args.note === undefined && !unset.length) throw new UsageError(`say what the day's note is: uw set ${args._[0]} plan:day${n} --note "<the note>"`);
  const note = args.note === undefined ? '' : String(args.note).replace(/\s+/g, ' ').trim();
  if (note.length > DAY_NOTE_MAX) throw new UsageError(`--note is ${note.length} characters: a day's note is one line under its text (≤ ${DAY_NOTE_MAX}); put the rest in the reply`);
  // map.config.json is read, changed and written under the site's write lock (another uw command may write it too)
  const { day, changed } = withSiteLock(site, () => {
    const cfg = readJSON(site.cfgPath);
    if (!args.as.length) {
      let match;
      try { match = target({ ...site, config: cfg }, 'plan', ref, { optional: true }); }
      catch { throw new UsageError('Cannot rule out a matching map feature. Use --as day only for an itinerary note.'); }
      if (match) throw new UsageError('A map feature uses this day reference. Choose --as feature or --as day.');
    }
    const days = Array.isArray(cfg?.plan?.days) ? cfg.plan.days : [];
    if (!days.length) throw new UserError(`this map has no plan, so no day ${n}: a trip's days come from uw plan (reference/itinerary.md)`);
    const i = Number(n) - 1;
    if (i < 0 || i >= days.length) {
      const list = days.slice(0, 6).map((d, j) => `day${j + 1}: ${d?.title || '(no title)'}`).join('; ');
      throw new UserError(`no day ${n}: the plan has ${days.length} day${days.length === 1 ? '' : 's'} (${list}${days.length > 6 ? '; …' : ''})`);
    }
    const d = days[i] && typeof days[i] === 'object' ? days[i] : (days[i] = {});
    if (route) {
      if (d.route !== undefined && d.route !== route) throw new UserError(`day ${n} already has a route ("${d.route}"). Its link is unchanged.`);
      if (days.some((x, j) => j !== i && x?.route === route)) throw new UserError(`route "${route}" is already linked to another day`);
      checkDayWalk({ ...site, config: cfg }, d, n, route);
      if (d.route === route) return { day: d, changed: false };
      d.route = route;
    } else {
      const before = typeof d.note === 'string' ? d.note : '';
      if (before === note) return { day: d, changed: false };
      if (note) d.note = note; else delete d.note;
    }
    writeJSON(site.cfgPath, cfg, { pretty: true });
    site.config = cfg;
    return { day: d, changed: true };
  });
  const title = String(day.title || `day ${n}`);
  if (route) {
    out.result({ ok: true, day: Number(n), title, route, changed: changed ? ['route'] : [] }, [
      `Day ${n} (${title}) ${changed ? 'now uses' : 'already uses'} route "${route}".`,
    ]);
    return 0;
  }
  // a map whose page came from a pack before day notes (its own engine/) does not show one: said, so the reply never
  // says the map shows a note nobody can see
  const shown = dayNotesShown(site);
  out.result({ ok: true, day: Number(n), title, note: note || null, changed: changed ? ['note'] : [], shown }, [
    !changed ? `Nothing changed on day ${n} (${title}).`
      : !note ? `Day ${n} (${title}) has no note now.`
        : shown ? `Day ${n} (${title}) has its note: "${note}". The Plan tab shows it under the day's text, above its places.`
          : `Day ${n} (${title}) has its note: "${note}", but this map's page was made before day notes and does not show it: the reply says it is saved with day ${n}, not that the map shows it.`,
  ]);
  return 0;
}

// The command chooses a day and a route, even when two routes visit the same places.
// Still check the whole loop, including ids shared by different layers.
function checkDayWalk(site, day, n, route) {
  const defs = Array.isArray(site.config.layers) ? site.config.layers : [];
  const layers = defs.filter((l) => l?.type === 'points' || (l?.type === 'route' && l.id === route));
  if (!layers.some((l) => l.type === 'route')) throw new UserError(`no route layer "${route}" on this map`);
  const root = fs.realpathSync(site.dir) + path.sep;
  const matches = dayWalks([{ ...day, route: undefined }], layers, (id) => {
    const data = layers.find((l) => l.id === id).data;
    if (typeof data !== 'string') return data?.features;
    if (/^(?:https?:)?\/\//i.test(data)) return null;
    const file = layerPath(site, id);
    if (!fs.existsSync(file)) throw new UserError(`layer "${id}" has no data file`);
    if (!fs.realpathSync(file).startsWith(root)) throw new UserError(`layer "${id}" points outside the site`);
    return loadLayer(site, id).features;
  });
  if (matches.get(0) !== route) throw new UserError(`"${route}" does not match day ${n}. Use one foot, run or bike loop from its focus back to it, with --via for every place in order and unique point ids.`);
}

/** Does the site's own page draw a day's note (its engine/ui.js, copied from the pack when the map was made)? */
function dayNotesShown(site) {
  try { return fs.readFileSync(path.join(site.dir, 'engine', 'ui.js'), 'utf8').includes('uw-day-note'); } catch { return false; }
}

/** A new source_url that `uw validate` fails as not the place's own page (cmd-validate.mjs: "2 places cite one page",
 *  "1 place cites a page that does not name it", "the area … says why … but cites a page that does not name it"),
 *  judged where and when validate judges it, with its match: the page without its # part, one place pinned twice is
 *  one place, the place's names in what uw cite read there. `uw add-point` and `uw set` refuse it before anything is
 *  written, while the turn can cite the place's own page: both were met only at validate, and a turn replied after its
 *  last error. Validate judges a page:
 *  - among the plan's places to see (`uw plan --sights`), for a place of one of those layers;
 *  - on a trip whose days are not planned with places to see yet, among the places a plan takes then: every layer of
 *    pinned places but the stops' and the places to stay's (the trip guide plans --sights sights,food,daytrips), for
 *    a place that is not itself a stop, a place to stay or an area;
 *  - for an area to stay in that says why (a note or why), on its own page, in the turn that pins it.
 *  A listing's items (cmd-cite.mjs LISTING_LAYER: events read from a "what's on" page) share the listing, each one's
 *  source: never refused for that, nor counted against a place to see.
 *  Anywhere else it judges no page, and this returns null: the command says what it says of a page that does not name
 *  the place, as before. Returns the page another place cites ({ url, name, shared: { ref, name }, by? }) or a page
 *  read that names none of the place's names ({ url, name, not_named, by }), `late` when the turn's clock leaves too
 *  little time to cite (validate only warns then, and the reply names the place as not checked): the place is taken.
 *  `f`: the place as it would be written; `turn`: the clock uw.mjs gives validate; `stamps`: this command stamps its
 *  layer as written now (add-point). No network. */
export function sourceNotOwn(site, layer, f, { turnLeftS = null, turnStartedMs = null, stamps = false } = {}) {
  const pr = f?.properties || {};
  const url = pr.source_url;
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  // the map as validate reads it: map.config.json now (another command may have planned the days), its layers, what
  // wrote each, and this place as it would be written. A layer that cannot be read is validate's to name
  let cfg = site.config || {};
  try { cfg = readJSON(site.cfgPath); } catch { /* the one openSite read */ }
  const now = { ...site, config: cfg };
  const layers = new Map();
  for (const l of Array.isArray(cfg.layers) ? cfg.layers : []) {
    if (typeof l?.id !== 'string' || layers.has(l.id)) continue;
    let fc = null;
    try { fc = l.data && typeof l.data === 'object' ? l.data : loadLayer(now, l.id, { required: false }); } catch { /* */ }
    if (Array.isArray(fc?.features)) layers.set(l.id, { features: fc.features, uw: fc.uw && typeof fc.uw === 'object' ? fc.uw : {} });
  }
  const mine = layers.get(layer) || { features: [], uw: {} };
  layers.set(layer, { features: [...mine.features.filter((g) => String(g?.properties?.id) !== String(pr.id)), f],
    uw: stamps ? { ...mine.uw, cmd: mine.uw.cmd || 'add-point', updated_at: new Date().toISOString() } : mine.uw });
  // a trip's stops and places to stay, as validate finds them
  const staysBy = (lid) => layers.get(lid).uw.cmd === 'stay' || isLodging({ layer: lid });
  const nights = new Set([...layers.keys()].filter((lid) => !staysBy(lid)
    && layers.get(lid).features.some((g) => Number.isInteger(g?.properties?.nights) && g.properties.nights >= 1 && g.properties.id != null)));
  const days = Array.isArray(cfg.plan?.days) ? cfg.plan.days : null;
  const stays = new Set([...layers.keys()].filter((lid) => !nights.has(lid) && (staysBy(lid) || (days || []).some((d) => d?.focus?.layer === lid))));
  const read = cacheOff() ? null : readPage(url);
  const by = read ? { by: read.by } : {};
  const name = String(pr.name_en || pr.name || pr.id);
  const timeToCite = turnLeftS == null || turnLeftS > REPLY_WITHIN_S;
  const sights = cfg.plan?.sights;
  let judged = null;
  if (Array.isArray(sights) && sights.length) { if (days && sights.includes(layer)) judged = sights; }
  else if ((expectOf(cfg).length || nights.size) && !isAreaPin(pr) && !isLodging({ kind: pr.kind, layer }) && !Number.isInteger(pr.nights)) {
    judged = [...layers.keys()].filter((lid) => layers.get(lid).uw.cmd === 'add-point' && !nights.has(lid) && !stays.has(lid));
    if (!judged.includes(layer)) judged = null;
  }
  if (judged) {
    // (a listing's items share the listing they were read from: only places to see count for a page places share)
    const all = judged.filter((lid) => !LISTING_LAYER.test(lid)).flatMap((lid) => (layers.get(lid)?.features || []).map((g) => ({ lid, g })));
    const place = placeIndex(all.map((x) => x.g));
    const me = place[all.findIndex((x) => x.g === f)];
    const page = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u.replace(/#.*$/, '') : null);
    const other = LISTING_LAYER.test(layer) ? null : all.find(({ g }, i) => place[i] !== me && page(g?.properties?.source_url) === page(url));
    const late = timeToCite ? {} : { late: true };
    if (other) {
      const o = other.g.properties;
      return { url, name, ...by, shared: { ref: `${other.lid}:${o.id}`, name: String(o.name_en || o.name || o.id) }, ...late };
    }
    const miss = read && !read.not_page ? unnamedSource(pr, [], read) : null;
    return miss ? { ...miss, not_named: true, ...by, ...late } : null;
  }
  // an area to stay in that says why: validate fails a page that does not name it in the turn that built the trip's
  // stops or stays, while the clock leaves time (later, or with less, it warns, as the command does)
  if (!nights.size || !stays.has(layer) || !isAreaPin(pr) || !['note', 'why'].some((k) => typeof pr[k] === 'string' && pr[k].trim())) return null;
  const thisTurn = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) && (turnStartedMs == null || t >= turnStartedMs); };
  const builtNow = turnStartedMs == null || [...nights, ...stays].some((lid) => thisTurn(layers.get(lid).uw.updated_at));
  const miss = builtNow && timeToCite && read && !read.not_page ? unnamedSource(pr, [], read) : null;
  return miss ? { ...miss, not_named: true, ...by } : null;
}

/** A place's items in the plan's days (`ref` = this place) link the page it cites, as uw plan wrote them (`url` =
 *  its source_url, `source` = its source): the place's new page goes to each item that linked its old one (or none,
 *  while it had none), so the Plan tab never links a page the place no longer cites and the days need no new plan
 *  (one groups them by area again, which undoes what the person moved). An item that links another page keeps it.
 *  Such an item is marked not checked ("check": NOT_CHECKED, the Plan tab's "Not checked · on a page of its own")
 *  while the place has no page, or one taken with too little time left that is not its own (`late`), and the mark goes
 *  once it has its own. A mark that the person named the place ("asked") goes to all its items, which then count for
 *  their day (marking it after the days were planned changed nothing in them). `uw set` and `uw add-point` (a place
 *  pinned again under its id) call it holding the site lock. Returns how many items changed. */
export function withDayItems(site, layer, id, before, after, { late = false } = {}) {
  let cfg;
  try { cfg = readJSON(site.cfgPath); } catch { return 0; }
  const days = Array.isArray(cfg?.plan?.days) ? cfg.plan.days : [];
  const was = typeof before.source_url === 'string' && before.source_url ? before.source_url : null;
  const url = after.source_url || null;
  const source = url && after.source ? String(after.source).slice(0, 40) : null;
  const oldName = before.name_en || before.name, newName = after.name_en || after.name;
  const pageChanged = (was ?? null) !== url || (before.source ?? null) !== (after.source ?? null);
  const asked = after.asked === true;
  const askedChanged = (before.asked === true) !== asked;
  let n = 0;
  for (const d of days) for (const it of Array.isArray(d?.items) ? d.items : []) {
    if (!it || typeof it !== 'object' || it.ref?.layer !== layer || featureId(it.ref.id) !== id) continue;
    const was0 = JSON.stringify(it);
    // A replacement may reuse an id. Only rewrite the generated label, never a custom description.
    if (oldName && newName && oldName !== newName && it.text === oldName) it.text = newName;
    if (pageChanged && (was ? it.url === was : it.url === undefined)) {
      if (url) it.url = url; else delete it.url;
      if (source) it.source = source; else delete it.source;
      // not checked while the place has no page of its own (uw plan writes the same mark)
      if (url && !late && it.check === NOT_CHECKED) delete it.check;
      else if ((!url || late) && it.check === undefined) it.check = NOT_CHECKED;
    }
    if (askedChanged) {
      if (asked) it.asked = true; else delete it.asked;
      if (!it.url && it.check === undefined) it.check = NOT_CHECKED;
    }
    if (JSON.stringify(it) !== was0) n++;
  }
  if (n) { writeJSON(site.cfgPath, cfg, { pretty: true }); site.config = cfg; }
  return n;
}
