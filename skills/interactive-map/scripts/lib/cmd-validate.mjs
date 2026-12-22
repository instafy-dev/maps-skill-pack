// `validate`: check a site thoroughly; every message names file + JSON path + a fix.
import { emptyPlanDays, isPlanSkeletonText, dayPlaceWarnings, dayPlaceLine, isDraft, planDraftAgain, draftAgainLine, seeLayersOf, NOT_CHECKED, counts, daysAsTheyStand, describedDays, describedWhere } from './cmd-plan.mjs';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs, makeOut, exists, fmtBytes, haversine } from './util.mjs';
import { checkV2, V2_TOP_KEYS, V2_LAYER_KEYS } from './validate-v2.mjs';
import { STARTER_DIR, placeIndex } from './site.mjs';
import { parseStops, expectOf, mergeExpect, uncovered, describeItems, featureNames } from './expect.mjs';
import { stillRunning, runningList } from './running.mjs';
import { REPLY_WITHIN_S } from './turn-advice.mjs';
import { readPage, unnamedSource, sourceSetSince, notOwnPages, OWN_PAGE_WAY, siteOf, whereSource, publisherOf } from './cmd-cite.mjs';
import { cacheOff } from './net.mjs';
import { isAreaPin, isPlaceToStay, stopIsAStay, staysLookedUp, lookedAsFarAsItGoes, STAY_RADIUS_MAX } from './stays.mjs';
import { isLodging } from './registry-geo.mjs';
import { missingPinned, pinOfFeature, areaWords } from './missing.mjs';
import { askedLeftOut, askedArea, askedNameFix } from './asked.mjs';
import { placeMedia, MAX_PHOTOS, validPhoto } from '../../starter/engine/place-media.mjs';
import { readOutdoor } from './cmd-outdoor.mjs';
import { hikeProblem } from './cmd-hikes.mjs';
import { dayStops, dayWalks, loopIds, routeChoices } from '../../starter/engine/day-walk.mjs';
import { ACTIVITIES, isActivity } from '../../starter/engine/activities.mjs';

export const help = `validate <dir> [--signal] [--strict] [--expect "<stop>:<nights>,…"] [--json]
  Checks map.config.json (schema, enums, refs), every layer file (exists, valid GeoJSON, geometry fits the layer type,
  properties.id unique + name present, coordinates sane, inside view.bounds + margin, not [0,0]), plan/notes/compare/vote
  refs, style.json, custom.js (node --check), engine/ and index.html, and size budgets.
  v0.2: question (refs, criteria on options, weights, lenses, budgets), verdict and why lines (V1 cites, V2 numbers
  match metrics, V3 "est." for estimates, V4 banned words, V5 refs, V6 criteria that cannot differ), tiers, links,
  photos.json credits, bind, data/metrics.json, data/records/*.json (records schema), data/version.json, bound.json
  (intents, JSON-Schema subset, prefill tokens, ui placements, targets, handlers), the credit each open-data adapter on the map requires (e.g. OGDL for Taiwan data).
  --signal  the static clutter rules fail instead of warn: S5 (every visible layer says what it is), S6 (a criterion
            that ties on every option), S7 (labels without English; fails only with --strict), photo credits.
  A trip's stops: every stop with nights in map.config.json "expect" (uw handoff --apply writes the route there; uw new
  --expect) and in --expect must be on the map and, when there is a plan, named by a day: by the place it resolves to
  (a stop on the map that stands for it, by any name it goes by: "Sevilla" is the station of Seville). One the request named and
  the map leaves out is an error, whatever the reason (a lookup that timed out included): place it, or say plainly in
  the reply that it is missing. A stop with nights on the map is a trip's too, without "expect": it needs a plan, and
  places to stay from uw stay. An area (or any pin that is not lodging) as its only place to stay is an error until uw
  stay looked around it and found none within its widest radius, and so is an area's note that cites no page uw cite
  read that names it: in the turn that built the stop or its stays, while its clock leaves time; later turns are
  warned, as is a stop with no place to stay at all. Only when the traveller already has a room, set "stay_arranged":true
  on that stop and keep its nights. A day can then start at a nearby pin outside the lodging layers without a lookup.
  A uw command still running on the site (a place lookup whose command has not finished) is an error, named: what it
  finds is not on the map yet. Wait until it has finished; never start it again. A "not found yet" entry beside a pin
  of that place is an error too.
  A trip's days that uw plan wrote as a draft (it refused days short of places) are planned again first, in the turn
  that wrote them, once the places they were made of changed (one pinned since): the days it can, still a draft, each
  short day named, a day's own text kept ("Days planned again …"; JSON planned_again: days_for_the_reply, short,
  kept_texts).
  The places the person named (map.config.json "asked", uw new --asked): each must be on the map (a pin of any layer
  by one of its names) or listed as not found yet; one that is neither is an error naming the add-point to run.
  A trip's plan: a full day with nothing to see fails; a place on a day that is not checked on a page of its own is a
  warning (in the turn that planned the days) the reply names; a plan that names no layers of places to see fails
  while every full day is empty and a place to see is pinned.
  Prints the sources the map cites, for the reply's Sources line ("Sources for the reply"; JSON
  sources_for_the_reply): who publishes each place's, leg's and day's page or data, and what the map shows with them
  (a register's data or records, air quality, street photos), most cited first; no other: the reply names only these.
  A trip's plan, pass or fail: its days as they stand now ("Days for the reply"; JSON days_for_the_reply), each item
  but the base and the rides with its source or "(not checked)", for the reply to copy; the places the person
  described together (uw plan --day) on different days are a warning.
  Ends with "✓ <site> is valid" or, while errors stand, "not done: <its errors>": the reply's first line follows it,
  never saying the map is set (JSON "status": "valid" or "not done").
  Exit 1 on errors, 0 when only warnings remain (--strict: warnings also fail).`;

const LAYER_TYPES = ['points', 'lines', 'areas', 'grid', 'route', 'legs', 'heat'];
const GEOM_OK = {
  points: ['Point', 'MultiPoint'], heat: ['Point', 'MultiPoint'],
  lines: ['LineString', 'MultiLineString'], route: ['LineString', 'MultiLineString'], legs: ['LineString'],
  areas: ['Polygon', 'MultiPolygon'], grid: ['Polygon', 'MultiPolygon'],
};
const TOP_KEYS = ['outdoor', 'expect', 'asked', 'version', 'locale', 'title', 'subtitle', 'view', 'basemap', 'time', 'vibe', 'air', 'layers', 'compare', 'plan', 'notes', 'votes', 'attribution', 'custom', 'css', 'theme', '$schema', 'description', 'defaultActivity', ...V2_TOP_KEYS];
// exactly the keys the engine reads (engine/layers.js); anything else is ignored with a console warning
const LAYER_KEYS = ['id', 'title', 'type', 'data', 'style', 'label', 'group', 'visible', 'list', 'selectable', 'compare', 'card', 'cluster', 'linkedTo',
  'animate', 'weight', 'time', 'attribution', 'minzoom', 'maxzoom', 'legend', 'note', 'linkedIdle', ...V2_LAYER_KEYS];
// CSS colour check (style.color, notes …): #hex, rgb()/hsl(), a CSS named colour, or "{property}"
const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent').split(' '));
export function isColor(c) {
  if (typeof c !== 'string') return false;
  const t = c.trim();
  return /^\{[\w:.-]+\}$/.test(t) || /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t) || /^(rgb|rgba|hsl|hsla)\(\s*[-\d.%\s,/deg]+\)$/i.test(t) || NAMED.has(t.toLowerCase());
}
// keywords engine/look.js understands (besides a regex on style layer ids)
const OVERRIDE_KEYWORDS = ['rail', 'railways', 'water', 'roads', 'buildings', 'parks', 'green', 'labels', 'pois', 'boundaries', 'landuse', 'background'];
const LEG_MODES = ['train', 'hsr', 'bus', 'car', 'taxi', 'flight', 'plane', 'ferry', 'boat', 'walk', 'bike', 'metro', 'mrt', 'subway', 'scooter'];

// tokens the engine draws with (engine/theme.js DRAWN): read once from <html>, so they belong at the top level of theme
const DRAWN = /^(letter-[a-e]|cat-[1-6]|palette|route|route-night|trail-(selected|muted|preview)(-night)?|walk|walk-night|heat-pt|area-[a-z-]+|night-[a-z0-9-]+|dusk|dusk-water|day-sky)$/;
// CIE76 ΔE between two #hex colours (null when either is not plain hex)
function hexRgb(c) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c).trim()); if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function lab(rgb) {
  const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = f(r * 0.2126 + g * 0.7152 + b * 0.0722), z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function deltaE(a, b) { const A = hexRgb(a), B = hexRgb(b); if (!A || !B) return null; const p = lab(A), q = lab(B); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
/** The theme's option-letter colours (and walk ink) as the page will draw them, from engine.css + the config's theme. */
function themeColors(cfg) {
  const css = fs.readFileSync(path.join(STARTER_DIR, 'engine', 'engine.css'), 'utf8');
  const cut = css.indexOf(':where(html[data-uw-theme="neutral"])');
  const preset = typeof cfg.theme === 'string' ? cfg.theme : cfg.theme?.base || 'instafy';
  const block = preset === 'neutral' ? css.slice(cut) : css.slice(0, cut);
  const tok = (name) => (new RegExp(`--uw-${name}:\\s*(#[0-9a-fA-F]{3,6})\\b`).exec(block) || [])[1] || null;
  const out = { letters: {}, walk: tok('walk'), route: tok('route') };
  for (const L of 'abcde') out.letters[L.toUpperCase()] = tok(`letter-${L}`);
  if (cfg.theme && typeof cfg.theme === 'object') {
    const flat = Object.fromEntries(Object.entries(cfg.theme).map(([k, v]) => [k.replace(/^-{0,2}(uw-)?/, ''), v]));
    for (const L of 'abcde') if (typeof flat[`letter-${L}`] === 'string') out.letters[L.toUpperCase()] = flat[`letter-${L}`];
    if (typeof flat.route === 'string') out.route = flat.route;
    if (typeof flat.walk === 'string') out.walk = flat.walk;
  }
  return out;
}
const LETTER_NEAR = 20; // ΔE76 below this reads as "the same colour" next to each other on a map
function checkLetterColors({ cfg, featuresByLayer, W, CFG }) {
  const q = cfg.question;
  const T = themeColors(cfg);
  // letter colours that collide with each other (custom themes)
  const ls = Object.entries(T.letters).filter(([, c]) => hexRgb(c));
  for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
    const d = deltaE(ls[i][1], ls[j][1]);
    if (d < LETTER_NEAR) W(CFG, '$.theme', `letters ${ls[i][0]} (${ls[i][1]}) and ${ls[j][0]} (${ls[j][1]}) are nearly the same colour (ΔE ${d.toFixed(0)})`, 'give every letter-a … letter-e token its own hue (the letters are identities, not a ramp)');
  }
  if (!q || typeof q !== 'object' || !['choose-one', 'find-place'].includes(q.kind) || q.options?.letters === false) return;
  const optLayer = q.options?.layer;
  const nOpts = q.kind === 'choose-one' ? (Array.isArray(q.options?.ids) ? q.options.ids.length : (featuresByLayer.get(optLayer) || []).length) : (q.options?.top || 5);
  const used = ls.slice(0, Math.max(0, Math.min(5, nOpts || 0)));
  if (!used.length) return;
  for (const [i, l] of (cfg.layers || []).entries()) {
    if (!l || l.id === optLayer || typeof l.style?.color !== 'string') continue;
    const c = l.style.color === 'walk' ? T.walk : l.style.color === 'route' ? T.route : l.style.color;
    if (!hexRgb(c)) continue;
    let worst = null;
    for (const [L, lc] of used) { const d = deltaE(c, lc); if (d < LETTER_NEAR && (!worst || d < worst.d)) worst = { L, lc, d }; }
    if (worst) W(CFG, `$.layers[${i}].style.color`, `layer "${l.id}" (${l.style.color}) looks like option letter ${worst.L} (${worst.lc}, ΔE ${worst.d.toFixed(0)}); viewers will read it as part of ${worst.L}`,
      l.linkedTo === optLayer ? 'use "color": "letter" so each walk area / route takes its own option\'s colour, or "walk"' : 'pick a colour at least ~20 ΔE from every letter colour (reference/config.md → theme)');
  }
}

/** `turnLeftS`: seconds the turn clock leaves for tool work; `turnStartedMs`: when this turn started (uw.mjs; null: no
 *  clock, as when uw doctor checks a site). */
export async function run(argv, { turnLeftS = null, turnStartedMs = null } = {}) {
  const args = parseArgs(argv, { strict: 'bool', signal: 'bool', expect: 'string' }, { positionals: [1, 1], command: 'validate' });
  if (args.help) return console.log(help);
  const askedStops = parseStops(args.expect);
  const out = makeOut(args);
  const dir = path.resolve(args._[0]);
  const errors = [], warnings = [];
  const E = (file, p, message, fix) => errors.push({ level: 'error', file, path: p, message, fix });
  const W = (file, p, message, fix) => warnings.push({ level: 'warning', file, path: p, message, fix });
  // who publishes what the map cites, for the reply's Sources line (sourcesCited), once its layers are read
  let sources = null;
  // the draft's days, planned again with the places pinned since (below)
  let replanned = null;
  // the plan's days as they stand, each place with its source or "(not checked)": what the reply copies (below)
  let daysNow = null;
  const finish = () => report(out, args, dir, errors, warnings, sources, replanned, daysNow);

  if (!exists(dir) || !fs.statSync(dir).isDirectory()) { E(args._[0], '', 'site directory does not exist', `create it: uw new ${args._[0]} --asked "<place>, …"`); return finish(); }
  const CFG = 'map.config.json';
  const cfgPath = path.join(dir, CFG);
  if (!exists(cfgPath)) { E(CFG, '', 'missing', `this is not a map site; create one with: uw new ${args._[0]} --asked "<place>, …"`); return finish(); }
  let cfg;
  const raw = fs.readFileSync(cfgPath, 'utf8');
  try { cfg = JSON.parse(raw); } catch (e) {
    const m = String(e.message).match(/position (\d+)/);
    let where = '';
    if (m) { const pos = Number(m[1]); const before = raw.slice(0, pos); where = ` at line ${before.split('\n').length}, column ${pos - before.lastIndexOf('\n')}`; }
    E(CFG, '', `invalid JSON${where}: ${e.message}`, 'fix the syntax (no comments, no trailing commas, double quotes only)');
    return finish();
  }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) { E(CFG, '$', 'must be a JSON object', 'start from starter/map.config.json'); return finish(); }
  // commands still running on this site (lib/running.mjs): what they find is not on the map yet
  const running = stillRunning(dir);
  if (running.length) {
    const many = running.length > 1;
    E('data/', '', `still running on this site: ${runningList(running)}; what ${many ? 'they find is' : 'it finds is'} not on the map yet`,
      `wait until ${many ? 'each has' : 'it has'} finished (an exit code; never start ${many ? 'one' : 'it'} again), then ${cfg.plan ? 'uw plan … again (its days take what was found) and ' : ''}validate again`);
  }
  // A trip's days that uw plan wrote as a draft (it refused days short of places, and wrote them as they were) are
  // planned again here, in the turn that wrote them, once the places they were made of changed (cmd-plan.mjs
  // planDraftAgain; uw add-point does so once it pins a place, so this is for any other change): a turn pinned two
  // more places after the refusal and replied, and its map had no Plan tab. uw plan decides as it always does: still
  // short with time left, refused (each short day named below); else the days as they are. A day's own words stay
  if (!running.length && isDraft(cfg.plan)) {
    replanned = planDraftAgain(dir, args._[0], { turnStartedMs });
    if (replanned) { try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch { /* validated as it is */ } }
  }

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const isLngLat = (c) => Array.isArray(c) && c.length >= 2 && isNum(c[0]) && isNum(c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;
  const local = (p) => typeof p === 'string' && !/^(https?:)?\/\//i.test(p) && !p.startsWith('data:');
  const inside = (p) => { const a = path.resolve(dir, p); return a === dir || a.startsWith(dir + path.sep); };

  // --- top level
  for (const k of Object.keys(cfg)) if (!TOP_KEYS.includes(k)) W(CFG, `$.${k}`, `unknown key "${k}" (the engine ignores it)`, `remove it, or check the spelling against reference/config.md (known: ${TOP_KEYS.slice(0, 14).join(', ')})`);
  if (cfg.version !== 1 && cfg.version !== 2) E(CFG, '$.version', `version must be 1 or 2 (got ${JSON.stringify(cfg.version)})`, 'set "version": 2 (or 1 for a v0 site)');
  if (cfg.defaultActivity !== undefined && !isActivity(cfg.defaultActivity))
    E(CFG, '$.defaultActivity', 'unknown group activity', 'choose one of ' + Object.keys(ACTIVITIES).join(', '));
  if (cfg.locale !== undefined && !['en', 'sv'].includes(cfg.locale)) W(CFG, '$.locale', `locale "${cfg.locale}" is not supported (en, sv); the map's own words stay English`, 'set "locale" to "en" or "sv", or remove it');
  if (typeof cfg.title !== 'string' || !cfg.title.trim()) W(CFG, '$.title', 'no title', 'add a short "title" (shown in the sheet header and browser tab)');

  if (cfg.outdoor !== undefined) {
    try { readOutdoor(dir, cfg); }
    catch (e) { E(CFG, '$.outdoor', e.message, 'rebuild the local snapshot with uw outdoor'); }
  }

  // --- view
  let bounds = null;
  const v = cfg.view;
  if (!v || typeof v !== 'object') E(CFG, '$.view', 'missing view', 'add "view": { "center": [lng, lat], "zoom": 13, "bounds": [[w, s], [e, n]] }');
  else {
    if (!isLngLat(v.center)) E(CFG, '$.view.center', `center must be [lng, lat] (got ${JSON.stringify(v.center)})`, 'use numbers, longitude first, e.g. [121.52, 25.05]');
    else if (v.center[0] === 0 && v.center[1] === 0) E(CFG, '$.view.center', 'center is [0, 0]', 'set the real centre (from geocode)');
    if (v.zoom !== undefined && (!isNum(v.zoom) || v.zoom < 0 || v.zoom > 22)) E(CFG, '$.view.zoom', `zoom must be 0-22 (got ${JSON.stringify(v.zoom)})`, 'city ≈ 12, neighbourhood ≈ 14.5, street ≈ 16');
    for (const k of ['pitch', 'bearing']) if (v[k] !== undefined && !isNum(v[k])) E(CFG, `$.view.${k}`, `${k} must be a number`, `remove it or use a number`);
    if (v.pitch !== undefined && isNum(v.pitch) && (v.pitch < 0 || v.pitch > 85)) E(CFG, '$.view.pitch', 'pitch must be 0-85', 'use 0 (flat) to 60 (3D)');
    if (v.bounds !== undefined) {
      const b = v.bounds;
      if (!Array.isArray(b) || b.length !== 2 || !isLngLat(b[0]) || !isLngLat(b[1])) E(CFG, '$.view.bounds', 'bounds must be [[west, south], [east, north]]', 'e.g. [[121.49, 25.02], [121.56, 25.08]]');
      else if (!(b[0][0] < b[1][0] && b[0][1] < b[1][1])) E(CFG, '$.view.bounds', `bounds corners are in the wrong order: ${JSON.stringify(b)}`, 'first [west, south], then [east, north]');
      else {
        bounds = [b[0][0], b[0][1], b[1][0], b[1][1]];
        if (isLngLat(v.center) && !(v.center[0] >= bounds[0] && v.center[0] <= bounds[2] && v.center[1] >= bounds[1] && v.center[1] <= bounds[3]))
          W(CFG, '$.view.center', 'center is outside view.bounds', 'move the centre inside the bounds or widen the bounds');
      }
    } else W(CFG, '$.view.bounds', 'no bounds', 'run: uw fit <site> after adding data (writes center, zoom and bounds)');
  }

  // --- theme (engine/theme.js): a preset name, or { base?, light?, dark?, …tokens }
  if (cfg.theme !== undefined) {
    const THEMES = ['instafy', 'neutral'];
    const tokOk = (o, p) => {
      for (const [k, v] of Object.entries(o)) {
        if (p === '$.theme' && ['base', 'light', 'dark'].includes(k)) continue;
        if (!/^-{0,2}(uw-)?[a-z][a-z0-9-]{0,40}$/.test(k)) E(CFG, `${p}.${k}`, `"${k}" is not a token name`, 'use the token without its prefix, e.g. "accent" for --uw-accent (reference/config.md lists them)');
        else if ((typeof v !== 'string' && typeof v !== 'number') || /[;{}<>\\]/.test(String(v))) E(CFG, `${p}.${k}`, 'a token value must be one CSS value (a string without ; { } < >)', 'e.g. "#e11d48" or "12px"');
      }
    };
    if (typeof cfg.theme === 'string') { if (!THEMES.includes(cfg.theme)) E(CFG, '$.theme', `theme must be ${THEMES.map((t) => `"${t}"`).join(' or ')} or an object of tokens (got ${JSON.stringify(cfg.theme)})`, 'use "instafy" (the default) or "neutral" (the pre-theme look)'); }
    else if (!cfg.theme || typeof cfg.theme !== 'object' || Array.isArray(cfg.theme)) E(CFG, '$.theme', 'theme must be a preset name or an object of tokens', 'e.g. "theme": "neutral" or { "base": "instafy", "accent": "#0f766e" }');
    else {
      if (cfg.theme.base !== undefined && !THEMES.includes(cfg.theme.base)) E(CFG, '$.theme.base', `base must be ${THEMES.map((t) => `"${t}"`).join(' or ')}`, 'leave it out for "instafy"');
      tokOk(cfg.theme, '$.theme');
      for (const m of ['light', 'dark']) if (cfg.theme[m] !== undefined) {
        if (!cfg.theme[m] || typeof cfg.theme[m] !== 'object' || Array.isArray(cfg.theme[m])) E(CFG, `$.theme.${m}`, `${m} must be an object of tokens`, '');
        else {
          tokOk(cfg.theme[m], `$.theme.${m}`);
          for (const k of Object.keys(cfg.theme[m])) if (DRAWN.test(k.replace(/^-{0,2}(uw-)?/, '')))
            W(CFG, `$.theme.${m}.${k}`, `"${k}" is drawn on the map and read once at load, so a ${m}-only value is not followed when the look changes`, `move it to the top level of "theme"`);
        }
      }
    }
  }

  // --- basemap + style.json
  const bm = cfg.basemap || {};
  if (cfg.basemap !== undefined && (typeof cfg.basemap !== 'object' || Array.isArray(cfg.basemap))) E(CFG, '$.basemap', 'basemap must be an object', 'see reference/config.md');
  if (bm.labels !== undefined && !['en', 'local', 'both'].includes(bm.labels)) E(CFG, '$.basemap.labels', `labels must be "en", "local" or "both" (got ${JSON.stringify(bm.labels)})`, 'use "en" for travellers');
  if (bm.theme !== undefined && !['light', 'dark', 'auto'].includes(bm.theme)) E(CFG, '$.basemap.theme', `theme must be "light", "dark" or "auto"`, 'use "auto" to follow the time slider');
  if (bm.terrain !== undefined && typeof bm.terrain !== 'boolean') E(CFG, '$.basemap.terrain', 'terrain must be true or false', '');
  if (bm.relief !== undefined && typeof bm.relief !== 'boolean') E(CFG, '$.basemap.relief', 'relief must be true or false', 'true keeps a soft hillshade on in 2D (needs no 3D)');
  if (bm.exaggeration !== undefined && (!isNum(bm.exaggeration) || bm.exaggeration < 0.5 || bm.exaggeration > 3)) E(CFG, '$.basemap.exaggeration', 'exaggeration must be 0.5-3', '1.35 is the default; 1.7 for dramatic mountains');
  for (const k of Object.keys(bm)) if (!['style', 'labels', 'theme', 'terrain', 'relief', 'exaggeration', 'overrides', 'placeLabels'].includes(k)) W(CFG, `$.basemap.${k}`, `unknown basemap key "${k}" (ignored)`, 'known: style, labels, theme, terrain, relief, exaggeration, overrides, placeLabels');
  if (bm.placeLabels !== undefined && !['all', 'auto'].includes(bm.placeLabels)) E(CFG, '$.basemap.placeLabels', 'placeLabels must be "auto" (named areas replace neighbourhood labels) or "all"', '');
  const styleRef = bm.style ?? 'style.json';
  let style = null;
  if (typeof styleRef === 'string' && local(styleRef)) {
    const sp = path.join(dir, styleRef);
    if (!inside(styleRef)) E(CFG, '$.basemap.style', 'style path points outside the site', 'keep style.json inside the site');
    else if (!exists(sp)) E(styleRef, '', 'style file not found', `restore it from the starter (uw new <tmp> --asked "" and copy style.json) or point basemap.style at a style URL`);
    else {
      try { style = JSON.parse(fs.readFileSync(sp, 'utf8')); } catch (e) { E(styleRef, '', `invalid JSON: ${e.message}`, 'fix the syntax'); }
      if (style) {
        // Bundled MapLibre draws text locally when there is no glyph provider.
        if (style.glyphs !== undefined && (typeof style.glyphs !== 'string' || !style.glyphs.trim()))
          E(styleRef, '$.glyphs', 'invalid glyphs URL', 'use a glyph template URL or omit glyphs for local fonts');
        if (style.version !== 8) E(styleRef, '$.version', 'MapLibre styles must have "version": 8', 'set "version": 8');
        if (!style.sources || typeof style.sources !== 'object') E(styleRef, '$.sources', 'missing sources', 'restore style.json from the starter');
        if (!Array.isArray(style.layers)) E(styleRef, '$.layers', 'missing layers array', 'restore style.json from the starter');
        else {
          const ids = new Set();
          style.layers.forEach((l, i) => {
            if (!l?.id) E(styleRef, `$.layers[${i}].id`, 'style layer without id', 'give every layer a unique id');
            else if (ids.has(l.id)) E(styleRef, `$.layers[${i}].id`, `duplicate style layer id "${l.id}"`, 'make ids unique');
            else ids.add(l.id);
            if (l?.source && style.sources && !style.sources[l.source]) E(styleRef, `$.layers[${i}].source`, `layer "${l.id}" uses unknown source "${l.source}"`, `add the source or fix the name (sources: ${Object.keys(style.sources).join(', ')})`);
          });
        }
      }
    }
  } else if (styleRef !== undefined && typeof styleRef !== 'string') E(CFG, '$.basemap.style', 'style must be a path or URL string', 'use "style.json"');
  if (bm.overrides !== undefined) {
    if (!Array.isArray(bm.overrides)) E(CFG, '$.basemap.overrides', 'overrides must be an array', 'e.g. [{ "layers": "rail", "paint": { "line-color": "#22c55e" } }]');
    else bm.overrides.forEach((o, i) => {
      const p = `$.basemap.overrides[${i}]`;
      const sels = Array.isArray(o?.layers) ? o.layers : [o?.layers];
      if (!o || !sels.length || sels.some((x) => typeof x !== 'string')) { E(CFG, `${p}.layers`, 'needs "layers": a keyword, a regex on style layer ids, or a list of them', `keywords: ${OVERRIDE_KEYWORDS.join(', ')}`); return; }
      if (!o.paint && !o.layout && o.visible === undefined && o.color === undefined && o.opacity === undefined && o.width === undefined && !o.filter)
        W(CFG, p, 'override changes nothing', 'add "color", "paint": { … }, "layout", "visible" or remove it');
      for (const sel of sels) {
        if (OVERRIDE_KEYWORDS.includes(sel)) continue;
        let re = null;
        try { re = new RegExp(sel); } catch (e) { E(CFG, `${p}.layers`, `not a valid regex: ${e.message}`, 'escape special characters'); }
        if (re && style?.layers && !style.layers.some((l) => re.test(l.id))) W(CFG, `${p}.layers`, `"${sel}" matches no layer in ${styleRef}`, `use a keyword (${OVERRIDE_KEYWORDS.join(', ')}) or check layer ids in style.json`);
      }
      for (const k of ['paint', 'layout']) if (o[k] !== undefined && (typeof o[k] !== 'object' || Array.isArray(o[k]))) E(CFG, `${p}.${k}`, `${k} must be an object of MapLibre properties`, 'e.g. { "line-color": "#22c55e" }');
    });
  }

  // --- layers
  const layers = Array.isArray(cfg.layers) ? cfg.layers : [];
  if (!Array.isArray(cfg.layers)) E(CFG, '$.layers', 'layers must be an array', 'add "layers": []');
  const byId = new Map();
  const featuresByLayer = new Map();
  // what wrote each layer file, and when ("uw": { "cmd", "updated_at" })
  const uwByLayer = new Map();
  // layers of places picked one by one (add-point): one place, one pin
  const pinLayers = new Set();
  const checkedFiles = new Set();
  let dataBytes = 0;
  // properties custom.js sets at runtime ("p.ride = …") are fine in card templates even though no data file has them
  let customSrc = '';
  try { if (typeof cfg.custom === 'string' && local(cfg.custom) && inside(cfg.custom)) customSrc = fs.readFileSync(path.join(dir, cfg.custom), 'utf8'); } catch {}
  const setAtRuntime = (prop) => !!customSrc && new RegExp(`\\.${prop.replace(/[^\w]/g, '')}\\s*=[^=]|\\[['"]${prop.replace(/[^\w]/g, '')}['"]\\]\\s*=[^=]`).test(customSrc);
  layers.forEach((l, i) => {
    const p = `$.layers[${i}]`;
    if (!l || typeof l !== 'object') { E(CFG, p, 'layer must be an object', ''); return; }
    if (typeof l.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(l.id)) E(CFG, `${p}.id`, `layer id ${JSON.stringify(l.id)} is invalid`, 'use letters, digits, - and _ (no spaces, commas or colons; ids appear in the URL hash)');
    else if (byId.has(l.id)) { E(CFG, `${p}.id`, `duplicate layer id "${l.id}"`, 'give each layer a unique id'); return; }
    else byId.set(l.id, l);
    for (const k of Object.keys(l)) if (!LAYER_KEYS.includes(k)) W(CFG, `${p}.${k}`, `unknown layer key "${k}" (ignored by the engine)`, 'check reference/config.md');
    if (!LAYER_TYPES.includes(l.type)) E(CFG, `${p}.type`, `type ${JSON.stringify(l.type)} is not one of ${LAYER_TYPES.join(', ')}`, 'pick the matching type');
    if (l.data === undefined) E(CFG, `${p}.data`, 'missing data', `point it at a file written by a script, e.g. "data/${l.id || 'layer'}.geojson"`);
    else if (typeof l.data === 'object') { if (l.data?.type !== 'FeatureCollection') E(CFG, `${p}.data`, 'inline data must be a FeatureCollection', 'or use a file path'); else checkFC(l, l.data, CFG, `${p}.data`); }
    else if (typeof l.data !== 'string') E(CFG, `${p}.data`, 'data must be a path string', '');
    else if (local(l.data)) {
      if (!inside(l.data)) E(CFG, `${p}.data`, `data path "${l.data}" points outside the site`, 'keep data files under data/');
      else {
        const fp = path.join(dir, l.data);
        if (checkedFiles.has(fp)) { /* same file as an earlier layer: checked once */ }
        else if (!exists(fp)) E(CFG, `${p}.data`, `file "${l.data}" not found`, `generate it (e.g. uw ${suggestCmd(l)} ${args._[0]} --layer ${l.id} …) or fix the path`);
        else {
          const size = fs.statSync(fp).size;
          dataBytes += size;
          if (size > 10 * 1024 * 1024) E(l.data, '', `file is ${fmtBytes(size)} (> 10 MB)`, 'narrow the area, lower --limit or raise --simplify');
          else if (size > 3 * 1024 * 1024) W(l.data, '', `file is ${fmtBytes(size)} (> 3 MB): slow on phones`, 'narrow the area or raise --simplify');
          let fc = null;
          try { fc = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch (e) { E(l.data, '', `invalid JSON: ${e.message}`, 'regenerate it with the script that made it'); }
          if (fc) checkFC(l, fc, l.data, '$');
          checkedFiles.add(fp);
        }
      }
    }
    if (l.style !== undefined) {
      if (typeof l.style !== 'object' || Array.isArray(l.style)) E(CFG, `${p}.style`, 'style must be an object', 'e.g. { "color": "#e11d48", "emoji": "🏨" }');
      else {
        const s = l.style;
        if (s.size !== undefined && !['s', 'm', 'l'].includes(s.size) && !(isNum(s.size) && s.size >= 16 && s.size <= 64)) E(CFG, `${p}.style.size`, `size must be "s", "m", "l" or a pixel diameter 16-64`, '');
        if (s.opacity !== undefined && (!isNum(s.opacity) || s.opacity < 0 || s.opacity > 1)) E(CFG, `${p}.style.opacity`, 'opacity must be 0-1', '');
        if (s.width !== undefined && (!isNum(s.width) || s.width <= 0 || s.width > 40)) E(CFG, `${p}.style.width`, 'width must be a number of pixels (1-40)', '');
        const kw = s.color === 'walk' || s.color === 'letter' || (l.type === 'route' && s.color === 'route');
        if (s.color !== undefined && !kw && !isColor(s.color)) E(CFG, `${p}.style.color`, `${JSON.stringify(s.color)} is not a colour`, 'use a CSS colour ("#16a34a", "green", "rgb(22,163,74)"), "{property}" for a colour stored on each feature, "route" on route layers, "walk" (the theme\'s walk ink) or "letter" (a layer linkedTo the options)');
        if (kw && !['lines', 'route', 'areas'].includes(l.type)) W(CFG, `${p}.style.color`, `"${s.color}" only applies to lines, route and areas layers`, 'use a CSS colour here');
        if (s.color === 'letter' && !l.linkedTo) W(CFG, `${p}.style.color`, '"letter" needs "linkedTo" (the options layer)', 'add "linkedTo": "<options layer>" or use "walk"');
        if (s.emoji !== undefined && (typeof s.emoji !== 'string' || [...s.emoji].length > 8)) E(CFG, `${p}.style.emoji`, 'emoji must be a short string (one emoji)', '');
      }
    }
    if (l.cluster && l.type !== 'points') W(CFG, `${p}.cluster`, 'cluster only applies to points layers', 'remove it');
    if (l.animate && l.type !== 'route') W(CFG, `${p}.animate`, 'animate only applies to route layers', 'remove it or use type "route"');
    if (l.time !== undefined && !(Array.isArray(l.time) && l.time.length === 2 && l.time.every(isNum))) E(CFG, `${p}.time`, 'time must be [fromHour, toHour]', 'e.g. [18, 26] for 18:00-02:00');
    if (l.card !== undefined && (typeof l.card !== 'object' || Array.isArray(l.card))) E(CFG, `${p}.card`, 'card must be an object { subtitle, body, fields }', '');
    if (l.card?.fields !== undefined && !Array.isArray(l.card.fields)) E(CFG, `${p}.card.fields`, 'fields must be an array of property names', '');
    if (l.linkedIdle !== undefined && !['show', 'faint'].includes(l.linkedIdle)) E(CFG, `${p}.linkedIdle`, 'linkedIdle must be "show" or "faint"', '"show" keeps every linked area visible while nothing is selected');
  });
  // linkedTo + property references
  layers.forEach((l, i) => {
    if (!l || typeof l !== 'object') return;
    const p = `$.layers[${i}]`;
    const feats = featuresByLayer.get(l.id) || [];
    const has = (prop) => feats.some((f) => f?.properties?.[prop] !== undefined) || setAtRuntime(prop);
    if (l.linkedTo !== undefined) {
      if (!byId.has(l.linkedTo)) E(CFG, `${p}.linkedTo`, `linkedTo "${l.linkedTo}" is not a layer id`, `use one of: ${[...byId.keys()].join(', ')}`);
      else if (feats.length) {
        const ids = new Set((featuresByLayer.get(l.linkedTo) || []).map((f) => String(f?.properties?.id)));
        const forVals = feats.map((f) => f?.properties?.for).filter((x) => x != null).map(String);
        if (!forVals.length) E(l.data, '$.features[*].properties.for', `layer "${l.id}" is linkedTo "${l.linkedTo}" but no feature has a "for" property`, `make it with: uw isochrone ${args._[0]} --layer ${l.id} --from layer:${l.linkedTo}`);
        else {
          const bad = [...new Set(forVals.filter((x) => !ids.has(x)))];
          if (bad.length) W(l.data, '$.features[*].properties.for', `${bad.length} "for" value(s) match no ${l.linkedTo} id: ${bad.slice(0, 5).join(', ')}`, `re-run isochrone after changing ${l.linkedTo}`);
          const missing = [...ids].filter((x) => !forVals.includes(x));
          if (missing.length) W(l.data, '$.features[*].properties.for', `no ${l.id} feature for ${missing.length} ${l.linkedTo} feature(s): ${missing.slice(0, 5).join(', ')}`, `re-run: uw isochrone ${args._[0]} --layer ${l.id} --from layer:${l.linkedTo}`);
        }
      }
    }
    if (!feats.length) return;
    const tpl = (s) => [...String(s || '').matchAll(/\{([A-Za-z0-9_:.-]+)\}/g)].map((m) => m[1]);
    if (typeof l.style?.color === 'string') for (const prop of tpl(l.style.color)) if (!has(prop)) W(CFG, `${p}.style.color`, `"{${prop}}" but no feature in ${l.id} has "${prop}"`, 'the fallback colour will be used everywhere; check the property name');
    // a template ("{name_en} · {name}") names properties in braces: check those, not the whole string
    if (typeof l.label === 'string') {
      const keys = /\{[^}]+\}/.test(l.label) ? [...l.label.matchAll(/\{([^}|]+)/g)].map((m) => m[1].trim()) : [l.label];
      const missingKeys = keys.filter((k) => !has(k));
      if (missingKeys.length === keys.length) W(CFG, `${p}.label`, `label ${keys.length > 1 ? 'template properties' : 'property'} ${missingKeys.map((k) => `"${k}"`).join(', ')} not on any feature`, 'use "name" or an existing property');
    }
    for (const k of ['subtitle', 'body']) for (const prop of tpl(l.card?.[k])) if (!has(prop)) W(CFG, `${p}.card.${k}`, `"{${prop}}" is not on any ${l.id} feature`, 'run enrich or fix the property name');
    if (Array.isArray(l.card?.fields)) l.card.fields.forEach((f, j) => { if (!has(f)) W(CFG, `${p}.card.fields[${j}]`, `"${f}" is not on any ${l.id} feature`, `run: uw enrich ${args._[0]} --layer ${l.id} … (or fix the name)`); });
    if (l.type === 'heat' && l.weight && !feats.some((f) => typeof f?.properties?.[l.weight] === 'number')) W(CFG, `${p}.weight`, `weight "${l.weight}" is not a numeric property in ${l.id}`, 'remove weight or fix the property name');
  });

  // one place, one pin: one place twice in a layer of picked places (the same OpenStreetMap object or register listing,
  // or the same name a few steps away: another object of it, as add-point judges it). A square pinned again under a
  // new id to fill a third day showed twice on the map and on two days, and the only error was "places cite one page",
  // whose fix (cite each one's own page) could not clear it: the reply went out with it standing
  for (const lid of pinLayers) {
    const same = new Map();
    const feats = (featuresByLayer.get(lid) || []).filter((f) => f?.properties?.id != null);
    const place = placeIndex(feats);
    feats.forEach((f, i) => {
      if (!same.has(place[i])) same.set(place[i], []);
      same.get(place[i]).push(f.properties);
    });
    const inDays = new Set((Array.isArray(cfg.plan?.days) ? cfg.plan.days : []).flatMap((d) => [d?.focus, ...(Array.isArray(d?.items) ? d.items : []).map((it) => it?.ref)])
      .filter((r) => r && r.layer === lid).map((r) => String(r.id)));
    for (const pins of same.values()) if (pins.length > 1) {
      const later = pins.slice(1);
      const planned = later.some((pr) => inDays.has(String(pr.id)));
      E(byId.get(lid)?.data || CFG, '$.features', `one place is pinned ${pins.length} times: ${pins[0].name_en || pins[0].name} (${pins.map((pr) => `${lid}:${pr.id}`).join(', ')})`,
        `one place, one pin: remove the later ${later.length === 1 ? 'pin' : 'pins'}: ${later.map((pr) => `uw set ${args._[0]} ${lid}:${pr.id} --remove`).join('; ')}`
          + (planned ? `; then the days: uw plan ${args._[0]} … again in the turn that planned them, else remove its item from its day and reword that day's text; a day it leaves short takes another place, from its own page` : ''));
    }
  }

  // data files nobody uses (usually: the agent forgot to add the layer to the config)
  try {
    const used = new Set(layers.map((l) => (typeof l?.data === 'string' ? path.normalize(l.data) : null)).filter(Boolean));
    if (cfg.outdoor?.data === 'data/outdoor.geojson') used.add(path.normalize(cfg.outdoor.data));
    if (cfg.air?.data) used.add(path.normalize(cfg.air.data));
    for (const f of fs.readdirSync(path.join(dir, 'data'))) {
      if (!f.endsWith('.geojson')) continue;
      const rel = path.normalize(`data/${f}`);
      if (used.has(rel)) continue;
      let type = '…';
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));
        const g = j.features?.[0]?.geometry?.type || '';
        type = /Polygon/.test(g) ? (j.uw?.cmd === 'feel' ? 'grid' : 'areas') : /LineString/.test(g) ? ({ route: 'route', legs: 'legs' }[j.uw?.cmd] || 'lines') : /Point/.test(g) ? 'points' : '…';
      } catch {}
      if (type === '…') try { type = { places: 'points', 'add-point': 'points', wiki: 'points', lines: 'lines', route: 'route', isochrone: 'areas', legs: 'legs', feel: 'grid', areas: 'areas', 'tw-night-markets': 'points' }[JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8')).uw?.cmd] || '…'; } catch {}
      W(rel, '', 'not used by any layer in map.config.json', `add { "id": "${f.replace(/\.geojson$/, '')}", "type": "${type}", "data": "data/${f}" } to "layers", or delete the file`);
    }
  } catch { /* no data dir */ }

  // --- refs
  const ref = (r, file, p, what, gone = null) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) { E(file, p, `${what} must be { "layer": "<id>", "id": "<featureId>" }`, ''); return; }
    if (!byId.has(r.layer)) { E(file, p + '.layer', `${what}: unknown layer "${r.layer}"`, `use one of: ${[...byId.keys()].join(', ')}`); return; }
    const feats = featuresByLayer.get(r.layer);
    if (feats && !feats.some((f) => String(f?.properties?.id) === String(r.id))) {
      const ids = feats.map((f) => f?.properties?.id).filter(Boolean);
      const sim = ids.filter((x) => String(x).includes(String(r.id)) || String(r.id).includes(String(x))).slice(0, 3);
      E(file, p + '.id', `${what}: no feature "${r.id}" in layer "${r.layer}"`, sim.length ? `did you mean ${sim.join(', ')}?` : gone || `ids look like: ${ids.slice(0, 4).join(', ')}`);
    }
  };
  if (cfg.time !== undefined) {
    if (typeof cfg.time !== 'object') E(CFG, '$.time', 'time must be an object', '{ "enabled": true, "default": 14 }');
    else if (cfg.time.default !== undefined && (!isNum(cfg.time.default) || cfg.time.default < 0 || cfg.time.default > 24)) E(CFG, '$.time.default', 'default hour must be 0-24', '');
  }
  if (cfg.vibe !== undefined) {
    if (typeof cfg.vibe !== 'object') E(CFG, '$.vibe', 'vibe must be an object', '{ "enabled": true, "default": 0.4, "grid": "feel" }');
    else {
      if (cfg.vibe.default !== undefined && (!isNum(cfg.vibe.default) || cfg.vibe.default < 0 || cfg.vibe.default > 1)) E(CFG, '$.vibe.default', 'vibe default must be 0-1', '0 = calm, 1 = lively');
      if (cfg.vibe.enabled !== false) {
        const g = cfg.vibe.grid || 'feel';
        if (!byId.has(g)) E(CFG, '$.vibe.grid', `vibe.grid "${g}" is not a layer id`, `add a grid layer (uw feel ${args._[0]} --bbox …) or set "vibe": { "enabled": false }`);
        else if (byId.get(g).type !== 'grid') E(CFG, '$.vibe.grid', `layer "${g}" is type "${byId.get(g).type}", not "grid"`, 'point vibe.grid at the feel grid layer');
      }
    }
  }
  if (cfg.air !== undefined) {
    if (typeof cfg.air !== 'object') E(CFG, '$.air', 'air must be an object', '{ "enabled": true, "data": "data/air.json" }');
    else if (cfg.air.enabled !== false) {
      const ap = cfg.air.data || 'data/air.json';
      if (local(ap) && !exists(path.join(dir, ap))) E(CFG, '$.air.data', `"${ap}" not found`, `run: uw air ${args._[0]} --at lng,lat (or set "air": { "enabled": false })`);
      else if (local(ap)) {
        try {
          const a = JSON.parse(fs.readFileSync(path.join(dir, ap), 'utf8'));
          if (!Array.isArray(a.locations) || !a.locations.length || !a.locations[0].by_hour) E(ap, '$.locations', 'no locations with by_hour', 'regenerate with uw.mjs air');
          else {
            const age = (Date.now() - Date.parse(a.generated_at)) / 864e5;
            if (age > 7) W(ap, '$.generated_at', `air data is ${Math.round(age)} days old`, 'refresh: uw air …');
          }
        } catch (e) { E(ap, '', `invalid JSON: ${e.message}`, 'regenerate with uw.mjs air'); }
      }
      const attr = JSON.stringify(cfg.attribution || []);
      let fileAttr = false; try { fileAttr = local(ap) && /open-meteo/i.test(JSON.parse(fs.readFileSync(path.join(dir, ap), 'utf8')).attribution || ''); } catch {}
      if (!fileAttr && !/open-meteo|cams/i.test(attr)) W(CFG, '$.attribution', 'air data is shown but not attributed', 'add "Air: Open-Meteo / CAMS" to "attribution"');
      let fileDisc = false; try { fileDisc = local(ap) && /ECMWF/.test(JSON.parse(fs.readFileSync(path.join(dir, ap), 'utf8')).disclaimer || ''); } catch {}
      if (!fileDisc && !/ECMWF/.test(attr)) W(ap, '$.disclaimer', 'the CAMS licence disclaimer is missing', `re-run: uw air ${args._[0]} … (it writes the disclaimer the engine shows)`);
    }
  }
  if (cfg.compare !== undefined) {
    const c = cfg.compare;
    if (!c || typeof c !== 'object') E(CFG, '$.compare', 'compare must be an object', '');
    else {
      if (!byId.has(c.layer)) E(CFG, '$.compare.layer', `compare.layer "${c.layer}" is not a layer id`, `use one of: ${[...byId.keys()].join(', ')}`);
      if (c.max !== undefined && (!Number.isInteger(c.max) || c.max < 2 || c.max > 6)) E(CFG, '$.compare.max', 'max must be an integer 2-6', '3 fits a phone');
      if (c.default !== undefined) {
        const ids = new Set((featuresByLayer.get(c.layer) || []).map((f) => String(f?.properties?.id)));
        if (!Array.isArray(c.default)) E(CFG, '$.compare.default', 'default must be an array of feature ids', '["via-loft", "lore"]');
        else c.default.forEach((id, j) => { if (ids.size && !ids.has(String(id))) E(CFG, `$.compare.default[${j}]`, `no ${c.layer} feature "${id}"`, `ids look like: ${[...ids].slice(0, 4).join(', ')}`); });
      }
      if (!Array.isArray(c.metrics) || !c.metrics.length) E(CFG, '$.compare.metrics', 'metrics must be a non-empty array', '[{ "key": "cafes_10min", "label": "Cafés ≤10 min", "better": "higher" }]');
      else {
        const feats = featuresByLayer.get(c.layer) || [];
        c.metrics.forEach((m, j) => {
          const p = `$.compare.metrics[${j}]`;
          if (!m?.key) { E(CFG, `${p}.key`, 'metric needs a "key"', ''); return; }
          if (m.better !== undefined && !['higher', 'lower'].includes(m.better)) E(CFG, `${p}.better`, 'better must be "higher" or "lower"', '');
          if (m.format !== undefined && !['pct', 'int', 'number', 'km', 'min', 'db'].includes(m.format)) W(CFG, `${p}.format`, `unknown format "${m.format}"`, 'use "pct" for 0-1 scores');
          const missing = feats.filter((f) => f?.properties?.[m.key] === undefined).map((f) => f?.properties?.id);
          if (feats.length && missing.length === feats.length) E(CFG, `${p}.key`, `no ${c.layer} feature has "${m.key}"`, `run: uw enrich ${args._[0]} --layer ${c.layer} … (see enrich --help for metric names)`);
          else if (missing.length) W(CFG, `${p}.key`, `"${m.key}" missing on ${missing.length} ${c.layer} feature(s): ${missing.slice(0, 4).join(', ')}`, `re-run enrich for ${c.layer}`);
        });
      }
    }
  }
  if (cfg.plan !== undefined) {
    const days = cfg.plan?.days;
    const hikes = cfg.plan?.kind === 'hikes', alternatives = cfg.plan?.kind === 'routes';
    if (alternatives && !days?.length) E(CFG, '$.plan.days', 'provide at least one route', 'name each route and its shared destination');
    const destination = alternatives && dayStops(days?.[0]).at(-1);
    if (hikes && (!days?.length || days.length > 3)) E(CFG, '$.plan.days', 'compare one to three hikes', 'run uw hikes with the verified guides');
    const walks = dayWalks(days, layers, (id) => featuresByLayer.get(id));
    const sitePath = /^[\w./-]+$/.test(args._[0]) ? args._[0] : `"${shellWord(args._[0])}"`;
    // a day names a place no longer on the map (uw stay's picks took the place of the area the days started at)
    const replan = `the days name a place no longer on the map: plan them again, uw plan ${args._[0]} …`;
    if (!Array.isArray(days)) E(CFG, '$.plan.days', 'plan.days must be an array', '');
    else days.forEach((d, i) => {
      const p = `$.plan.days[${i}]`;
      if (!alternatives && !d?.title) W(CFG, `${p}.title`, 'day without title', 'add "title": "Day 1 · Arrive"');
      if (d?.focus !== undefined) ref(d.focus, CFG, `${p}.focus`, 'focus', replan);
      if (d?.route !== undefined && !byId.has(d.route)) E(CFG, `${p}.route`, `route "${d.route}" is not a layer id`, `make one: uw route ${args._[0]} --layer ${d.route} --from … --to …`);
      // A hand edit can leave a completed loop in the old visit order. Avoid inferring intent for
      // custom geometry, point-to-point routes, shared layers or collections of alternatives.
      const linked = byId.get(d?.route);
      const routes = featuresByLayer.get(d?.route);
      if (alternatives) {
        const last = dayStops(d).at(-1);
        if (typeof d?.title !== 'string' || !d.title.trim()) E(CFG, p + '.title', 'name each route', 'for example, "Walk" or "Bike"');
        if (linked?.type !== 'route' || routes?.length !== 1 || routes[0].geometry?.type !== 'LineString' ||
            days.some((other, j) => i !== j && d?.route === other?.route))
          E(CFG, p + '.route', 'each alternative needs its own route layer with one line', 'link a separate route for each option');
        if (!last || !destination || last.layer !== destination.layer || String(last.id) !== String(destination.id) ||
            byId.get(last.layer)?.type !== 'points')
          E(CFG, p + '.items', 'routes need a shared last stop', 'finish every route with the same point reference');
      }
      if (hikes) {
        const f = routes?.[0], problem = hikeProblem(d?.hike, f?.geometry);
        if (problem) E(CFG, p + '.hike', problem, 'use uw hikes with the guide and its track');
        if (linked?.type !== 'route' || routes?.length !== 1 || f?.properties?.mode !== 'foot' || f?.geometry?.type !== 'LineString' ||
            f.geometry.coordinates?.length < 3 || days.some((other, j) => i !== j && d?.route === other?.route) ||
            ['distance_km', 'duration_min'].some(k => f.properties[k] !== d.hike?.[k]))
          E(CFG, p + '.route', 'a hike needs its own continuous foot track matching the guide facts', 'rebuild the shortlist with uw hikes');
      }
      if (d?.focus && !d.depart && linked?.type === 'route' && !linked.linkedTo && uwByLayer.get(d.route)?.cmd === 'route'
          && routes?.length === 1 && !days.some((day, j) => i !== j && day?.route === d.route)) {
        const ids = loopIds(routes[0]);
        const pins = [d.focus, ...dayStops(d)];
        const line = routes[0]?.geometry?.coordinates;
        if (ids && pins.length > 1 && pins.every((r) => byId.get(r.layer)?.type === 'points')
            && (ids.length !== pins.length || pins.some((pin, j) => String(pin.id) !== ids[j]))) {
          W(CFG, `${p}.route`, `route "${d.route}" no longer follows day ${i + 1}'s base and visits in order`,
            `uw route ${sitePath} --day ${i + 1} --mode ${routes[0].properties.mode}`);
        } else if (!routeChoices(cfg.plan) && ids?.length > 2 && routes[0].properties.mode === 'bike'
            && Array.isArray(line) && line.every(isLngLat)) {
          const { at, metres } = longestRetrace(line);
          if (metres >= 250) W(CFG, `${p}.route`,
            `day ${i + 1}'s bike loop retraces about ${Math.round(metres / 10) * 10} m starting ${(at / 1000).toFixed(2)} km into the ride`,
            'Check Preview ride. For a missed crossing, add a real stop beyond it and reroute.');
        }
      }
      if (walks.has(i)) W(CFG, `${p}.route`, `route "${walks.get(i)}" visits day ${i + 1}'s places in order but is not linked in the plan`,
        `uw set ${sitePath} plan:day${i + 1} --route ${walks.get(i)}`);
      if (d?.time !== undefined && (!isNum(d.time) || d.time < 0 || d.time > 24)) E(CFG, `${p}.time`, 'time must be an hour 0-24', '');
      if (d?.time_hint !== undefined && typeof d.time_hint !== 'boolean') E(CFG, `${p}.time_hint`, 'time_hint must be true or false (true: the hour only sets the light, no clock time is shown)', '');
      if (d?.depart !== undefined && typeof d.depart !== 'boolean') E(CFG, `${p}.depart`, 'depart must be true or false (true: the day the traveller leaves; nothing is planned on it)', '');
      if (d?.note !== undefined && (typeof d.note !== 'string' || !d.note.trim() || d.note.length > 120))
        E(CFG, `${p}.note`, 'a day\'s note is one short line under its text (≤ 120 characters)', `uw set ${args._[0]} plan:day${i + 1} --note "…" (or --unset note)`);
      (Array.isArray(d?.items) ? d.items : []).forEach((it, j) => {
        if (it?.ref !== undefined) ref(it.ref, CFG, `${p}.items[${j}].ref`, 'item ref', replan);
        if (it?.url !== undefined && !(typeof it.url === 'string' && /^https:\/\/[^\s]+$/.test(it.url) && it.url.length <= 2000))
          E(CFG, `${p}.items[${j}].url`, 'item url must be an https:// link (the page the item\'s facts came from)', '"url": "https://…", "source": "Taiwan Tourism"');
        if (it?.source !== undefined && (typeof it.source !== 'string' || it.source.length > 40)) W(CFG, `${p}.items[${j}].source`, 'source should be a short name (≤ 40 characters), e.g. "Taroko National Park"', '');
        if (it?.note !== undefined && (typeof it.note !== 'string' || !it.note.trim() || it.note.length > 120)) E(CFG, `${p}.items[${j}].note`, 'note is one short line under the item\'s name (≤ 120 characters)', '"text": "Taroko visitor centre", "note": "ask about trail status"');
        if (it?.check !== undefined && (typeof it.check !== 'string' || !it.check.trim() || it.check.length > 80)) E(CFG, `${p}.items[${j}].check`, 'check is what is not checked about this item, in a few words (≤ 80 characters)', '"check": "which trails are open", "check_url": "https://…"');
        if (it?.check_url !== undefined && !(typeof it.check_url === 'string' && /^https:\/\/[^\s]+$/.test(it.check_url) && it.check_url.length <= 2000))
          E(CFG, `${p}.items[${j}].check_url`, 'check_url must be an https:// link (where to check it)', '"check_url": "https://www.taroko.gov.tw/"');
      });
      if (d?.items !== undefined && !Array.isArray(d.items)) E(CFG, `${p}.items`, 'items must be an array', '');
      // a day text is read on a phone: short, and only what a source page says (an item with a link that day)
      if (typeof d?.text === 'string' && d.text.length > 140) W(CFG, `${p}.text`, `day text is ${d.text.length} characters (≤ 140 reads on a phone)`, 'shorten it; details belong on the items\' pages');
      // a day with sourced places that still reads "Day in Porto; night 2 of 3" tells the traveller nothing
      if (typeof d?.text === 'string' && /^Day in .+; night \d+ of \d+\.$/.test(d.text.trim()) && Array.isArray(d.items) && d.items.some((it) => it?.ref && typeof it?.url === 'string' && !/^Base: /.test(String(it.text || ''))))
        W(CFG, `${p}.text`, 'day text is still "Day in …" although the day has sourced places', `say what the day is for from those places (uw plan ${args._[0]} … --sights sights,food writes it from them, or write it: ≤ 140 characters, nothing their pages do not say)`);
      if (!routeChoices(cfg.plan) && typeof d?.text === 'string' && d.text.trim() && !isPlanSkeletonText(d.text) && !(Array.isArray(d.items) && d.items.some((it) => typeof it?.url === 'string')))
        W(CFG, `${p}.text`, 'day text with no sourced item that day: a reader cannot check it', `pin the place its page names (uw add-point ${args._[0]} --layer sights|food|daytrips … --props-file - with {"stop":…,"source_url":…}) and add it as a ref item, or cut the claim; never copy the text into an item`);
    });
    // a prose item (no ref) that repeats a day's text is a copy, and goes stale when that text is rewritten
    const norm = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const dayTexts = (Array.isArray(days) ? days : []).map((d) => norm(d?.text)).filter((t) => t.length >= 12);
    (Array.isArray(days) ? days : []).forEach((d, i) => (Array.isArray(d?.items) ? d.items : []).forEach((it, j) => {
      if (it?.ref !== undefined) return;
      const t = norm(it?.text);
      if (t.length < 12) return;
      const k = dayTexts.findIndex((x) => x === t || (x.length >= 24 && t.length >= 24 && (x.startsWith(t) || t.startsWith(x))));
      if (k < 0) return;
      const own = norm(d?.text) === dayTexts[k];
      W(CFG, `$.plan.days[${i}].items[${j}].text`, own ? 'item repeats its day\'s text' : 'item repeats the text of another day',
        'remove it, or pin the place it names (uw add-point … then a ref item); when you rewrite a day, rewrite or remove its items in the same edit');
    }));
    // a place far from its day's other places, or nearer another day's: the day zigzags across town
    if (!routeChoices(cfg.plan) && Array.isArray(days)) {
      const find = (r) => (featuresByLayer.get(r.layer) || []).find((f) => String(f?.properties?.id) === r.id) || null;
      for (const w of dayPlaceWarnings(cfg.plan, find)) {
        W(CFG, `$.plan.days[${w.day}].items[${w.item}]`, `day places: ${dayPlaceLine(w, days)}`,
          `or rebuild the days: uw plan ${args._[0]} … --sights sights,food (groups each stop's places by area, each day a loop from the base)`);
      }
      // the places the person described together (uw plan --day: the plan's "together") sit on one day: a day they
      // described was split over the first day and the last (a place removed since is no part of it)
      const placeOf = (r) => find({ layer: r.slice(0, r.indexOf(':')), id: r.slice(r.indexOf(':') + 1) });
      for (const t of describedDays(cfg.plan, (r) => !!placeOf(r))) {
        if (t.on.length <= 1 && !t.off.length) continue;
        const nameOf = (r) => { const p = placeOf(r)?.properties; return String(p?.name_en || p?.name || r.slice(r.indexOf(':') + 1)); };
        W(CFG, '$.plan.together', `the places the person described together${t.title ? ` ("${t.title}")` : ''} ${describedWhere(t, nameOf)}`,
          `keep them on one day: uw plan ${args._[0]} … again (it keeps the day the person described: --day, on a day to see at their stop that no other described day has), or move each item to that day and reword both days' texts; with no such day, give the stop a night more, or say in the reply which are not on the plan`);
      }
    }
    if (!routeChoices(cfg.plan) && Array.isArray(days)) {
      const gaps = emptyPlanDays(cfg.plan);
      // a plan made with --sights is a trip about what to see each day: a full day with nothing sourced on it is not
      // finished, just as an expected stop that is not on the map is not (a 28 Oct drive replied with its days empty)
      const sightLayers = cfg.plan?.sights;
      if (sightLayers !== undefined && !(Array.isArray(sightLayers) && sightLayers.every((x) => typeof x === 'string')))
        E(CFG, '$.plan.sights', 'sights must be the layer ids uw plan --sights was given', 'rebuild: uw plan … --sights sights,food');
      // the turn has time to add or cite places: more than about 3 minutes left on its clock (none: no limit)
      const timeToAdd = turnLeftS == null || turnLeftS > REPLY_WITHIN_S;
      const plannedAt = Date.parse(cfg.plan?.planned_at ?? '');
      const plannedThisTurn = Number.isFinite(plannedAt) && (turnStartedMs == null || plannedAt >= turnStartedMs);
      // places, not pins (one place pinned twice is its own error above): each place of the plan's layers, as add-point
      // judges one place
      const sightFeats = Array.isArray(sightLayers) ? sightLayers.flatMap((lid) => (featuresByLayer.get(lid) || []).map((f) => ({ lid, f }))) : [];
      const ownPageFix = (ref) => `cite each place's own page (${OWN_PAGE_WAY}): uw cite <that page> --grep "<its name>", then uw set ${args._[0]} ${ref} --props-file - with {"source_url":"<that page>","source":"<site>"}; it gives the place's item in the days that page too, so the days stay as they are`;
      const noTimeToCite = 'too little time is left to cite their own pages in this turn; the reply names these places as not checked on a page of their own';
      // each place's source is its own page: places that share one cite a city or listing page, which only says which
      // places are worth it (three sights once all cited one city guide page; two cited a routes page that named
      // neither, and the reply vouched for it). While the turn has time it fails, a later turn's too; its fix cites
      // each place's own page with uw set, which gives the place's items in the days that page too: no new plan, which
      // would group the days by area again and undo what the person moved. Places, not pins: one place pinned twice is
      // its own error below (its fix is not another page). uw plan marks the same places not checked in their days
      // (cmd-cite.mjs notOwnPages), so the reply's days say what this says
      const own = Array.isArray(sightLayers) ? notOwnPages(sightFeats, { turnStartedMs }) : null;
      for (const [page, places] of own?.shared || []) {
        const names = [...places.values()];
        (timeToAdd ? E : W)(CFG, '$.plan.sights', `${names.length} places cite one page (${page}): ${names.slice(0, 4).join(', ')}${names.length > 4 ? ' …' : ''}. A page about a whole city or a list of places says which are worth it; it is not their source`,
          timeToAdd ? ownPageFix('<layer>:<id>') : noTimeToCite);
      }
      // each sight's page names it, judged from what uw cite (or uw handoff's source check) read there in the last hours,
      // with no request: a park once cited an address that led to a photo, and two sights cited pages the turn never
      // read, while the reply vouched for them. A page read that does not name its place (or is not a page) fails while
      // the turn has time, in any turn; a page nobody read fails for a place whose source this turn set (source_set_at:
      // an earlier turn's pages were read hours ago, or on another machine, and a later turn that planned the days again
      // failed every sight it never touched). A page places share is the error above; with every cache off
      // (UW_NO_CACHE) nothing read is kept, so nothing is judged
      if (own && !cacheOff()) {
        const { unread, unnamed } = own;
        const list = (xs, why) => `${xs.slice(0, 4).map((x) => `${x.name} (${x.ref}: ${x.url}${why(x)})`).join(', ')}${xs.length > 4 ? ' …' : ''}`;
        if (unnamed.length)
          (timeToAdd ? E : W)(CFG, '$.plan.sights', `${unnamed.length === 1 ? '1 place cites a page that does not name it' : `${unnamed.length} places cite a page that does not name them`}: ${list(unnamed, (x) => (x.miss.not_page ? ` is ${x.miss.not_page}, not a page` : ''))}`,
            timeToAdd ? ownPageFix(unnamed.length === 1 ? unnamed[0].ref : '<layer>:<id>') : noTimeToCite);
        if (unread.length) {
          const greps = unread.slice(0, 4).map((x) => `uw cite "${shellWord(x.url)}" --grep "${shellWord(namesPattern(x.props))}"`);
          (timeToAdd ? E : W)(CFG, '$.plan.sights', `${unread.length === 1 ? '1 place cites a page' : `${unread.length} places cite pages`} no uw cite read: ${list(unread, () => '')}`,
            timeToAdd ? `read ${unread.length === 1 ? 'it' : 'each'}: ${greps.join('; ')}${unread.length > 4 ? '; …' : ''}; then validate again: a page that names its place passes. A page that does not, or that cannot be read, is not its source: ${ownPageFix(unread.length === 1 ? unread[0].ref : '<layer>:<id>')}`
              : 'too little time is left to read their pages in this turn; the reply names these places as not checked on their page');
        }
      }
      // a place of those layers in no day, and not one the plan left out itself ("unplaced": no room, or far from every
      // stop), was pinned after the days were planned: a lookup still running then finished later (uw plan named it)
      if (Array.isArray(sightLayers) && sightLayers.length) {
        const key = (r) => (r && typeof r === 'object' && r.layer != null && r.id != null ? `${r.layer}:${r.id}` : null);
        const inDays = new Set(days.flatMap((d) => [key(d?.focus), ...(Array.isArray(d?.items) ? d.items : []).map((it) => key(it?.ref))]).filter(Boolean));
        const unplaced = new Set(Array.isArray(cfg.plan.unplaced) ? cfg.plan.unplaced.map(String) : []);
        const late = sightLayers.flatMap((id) => (featuresByLayer.get(id) || []).filter((f) => f?.properties?.id != null)
          .filter((f) => !inDays.has(`${id}:${f.properties.id}`) && !unplaced.has(`${id}:${f.properties.id}`)));
        if (late.length) {
          const names = late.map((f) => String(f.properties.name_en || f.properties.name || f.properties.id));
          E(CFG, '$.plan.days', `on the map but in no day of the plan: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ' …' : ''} (pinned after the days were planned)`,
            `uw plan ${args._[0]} … --sights ${sightLayers.join(',')} again: the days take every place pinned (it names one that fits no day)`);
        }
        // a place the person named ("asked") that the plan left out is never left out of the reply quietly: the plan
        // gives it a day while one has a place of its kind nobody named, so it is out only when the places the person
        // named fill every day of its kind, or when it is far from every stop (a plan left one off and validate passed)
        const namedOff = sightLayers.flatMap((id) => (featuresByLayer.get(id) || []).filter((f) => f?.properties?.id != null && f.properties.asked === true
          && unplaced.has(`${id}:${f.properties.id}`)).map((f) => String(f.properties.name_en || f.properties.name || f.properties.id)));
        if (namedOff.length) {
          const perDay = Number.isInteger(cfg.plan.per_day) ? cfg.plan.per_day : 3;
          (timeToAdd ? E : W)(CFG, '$.plan.days', `${namedOff.length === 1 ? 'a place' : `${namedOff.length} places`} the person named ${namedOff.length === 1 ? 'is' : 'are'} on no day: ${namedOff.slice(0, 4).join(', ')}${namedOff.length > 4 ? ' …' : ''}`,
            `uw plan ${args._[0]} … --sights ${sightLayers.join(',')} --per-day ${perDay + 1} (one far from every stop: uw set ${args._[0]} <layer>:<id> --props '{"stop":"<its stop id>"}' first); with too little time left, the reply says plainly which is on no day`);
        }
      }
      const sightsAsked = Array.isArray(sightLayers) && sightLayers.length > 0;
      const bareDays = sightsAsked ? gaps.bare : [];
      // a full day takes 2-3 sourced places (reference/itinerary.md Phase B step 1). One is not a day worth following,
      // so in the turn that planned the days it fails while the clock leaves time to add places (three sights for three
      // days once passed with a warning and almost 7 minutes left). A later turn keeps the days the person changed (a
      // place moved or dropped), and a turn with too little time left adds nothing: there it is a warning whose fix is
      // what the reply says
      const oneDays = sightsAsked ? gaps.single : [];
      const days4 = (list) => `${list.slice(0, 4).join(', ')}${list.length > 4 ? ' …' : ''}`;
      const notPinned = 'a place the lookup cannot pin goes on its day as {"text": "<name>", "url": "<its page>", "source": "<site>"}';
      // the fix names the reader: uw cite on each place's own page, in this turn. "A page you read" named none, and a
      // turn asked for the browser instead (3 turns for one map), or cited a page a browser card had listed
      const citeOwn = `each from its own page (${OWN_PAGE_WAY}): uw cite <page> --grep "<its name>", never a browser card`;
      const pinTo = `uw add-point ${args._[0]} --layer ${sightsAsked ? sightLayers[0] : 'sights'} … with {"stop":…,"source_url":…}`;
      // a place pinned with no page of its own is on its day, counted, marked not checked, as a place the person named
      // is: a warning the reply names, never a day with nothing to see (a plan refused its days for two such places, the
      // turn planned them again without them, and every day was empty). In the turn that planned the days; while it has
      // time, each gets its own page. A later turn keeps the days as they are
      const unchecked = sightsAsked && plannedThisTurn ? days.flatMap((d) => (Array.isArray(d?.items) ? d.items : [])
        .filter((it) => it?.ref && sightLayers.includes(it.ref.layer) && it.check === NOT_CHECKED && !/^Base: /.test(String(it.text || '')))
        .map((it) => ({ day: String(d?.title || '').split(' · ')[0], name: String(it.text || it.ref.id), ref: `${it.ref.layer}:${it.ref.id}` }))) : [];
      if (unchecked.length) {
        const list = [...new Map(unchecked.map((x) => [x.ref, x])).values()];
        W(CFG, '$.plan.days', `${list.length === 1 ? '1 place' : `${list.length} places`} on the days ${list.length === 1 ? 'is' : 'are'} not checked on a page of ${list.length === 1 ? 'its' : 'their'} own: ${list.slice(0, 4).map((x) => `${x.name} (${x.day})`).join(', ')}${list.length > 4 ? ' …' : ''}`,
          `the reply names ${list.length === 1 ? 'it' : 'each'} as not checked ("<place> is not checked yet"); while the turn has time, ${citeOwn}, then uw set ${args._[0]} ${list.length === 1 ? list[0].ref : '<layer>:<id>'} --props-file - with {"source_url":"<that page>","source":"<site>"} (its items in the days take that page; the days stay as they are)`);
      }
      if (bareDays.length)
        E(CFG, '$.plan.days', `${bareDays.length} of ${gaps.full} full days have nothing to see (no sourced place): ${days4(bareDays)}`,
          `uw plan ${args._[0]} … --sights ${sightLayers.join(',')} again spreads the places already pinned over every day, the arrival day too: run it first when a stop has two places for each of its days. Else cite 2-3 places for each of those days in this turn, ${citeOwn}; then ${pinTo} (reference/itinerary.md Phase B step 1), then run it; ${notPinned}`);
      // A plan made for one place a day (uw plan --per-day 1, only for a person who asked for that) is warned in the
      // turn that planned it: a turn whose days had one place each planned it so, with nobody asking, from this check's
      // own fix, and passed with six minutes left. Unless the person asked for one a day, the fix fills each day with
      // places near its base, never by spreading the stop's places one a day, and names the base's point when those
      // days share one. Later, or with no time left, that plan's days are the person's: nothing is said of them
      const oneADay = Number.isInteger(cfg.plan?.per_day) && cfg.plan.per_day < 2;
      const focusOf = (title) => days.find((d) => String(d?.title || '') === title)?.focus;
      const bases = [...new Set(oneDays.map(focusOf).map((f) => (f && f.layer != null && f.id != null ? `${f.layer}\u0000${f.id}` : null)))];
      const [baseLayer, baseId] = bases.length === 1 && bases[0] ? bases[0].split('\u0000') : [];
      const basePt = baseLayer ? (featuresByLayer.get(baseLayer) || []).find((f) => String(f?.properties?.id) === baseId && f?.geometry?.type === 'Point')?.geometry.coordinates : null;
      const nearBase = Array.isArray(basePt) && basePt.length >= 2 && basePt.every(Number.isFinite) ? basePt.slice(0, 2).map((x) => +x.toFixed(6)).join(',') : "<that day's base lng,lat>";
      const addNearBase = `add one or two places near the base to each of those days, rather than spreading the places you have one a day: ${citeOwn}; then uw add-point ${args._[0]} --layer ${sightsAsked ? sightLayers[0] : 'sights'} --near ${nearBase} … with {"stop":…,"source_url":…}, one place per command (reference/itinerary.md Phase B step 1), then uw plan ${args._[0]} … --sights ${sightsAsked ? sightLayers.join(',') : 'sights'} again${oneADay ? ' (without --per-day 1)' : ''}; ${notPinned}`;
      // The plan and this check say the same of a day with one place. uw plan refuses it once, naming where to add
      // places; run again with the same places (the turn found none to add), it keeps the day and lists it ("kept"),
      // a warning the reply names. So it is a warning here too: a turn was refused three times for one such day, replied
      // naming it, and this check still failed. A day with one place the plan did not keep (a place removed since) fails
      // as before: its fix plans again, and uw plan says there how a day is kept
      const keptDays = new Set(Array.isArray(cfg.plan?.kept) ? cfg.plan.kept.map(String) : []);
      const keptOnes = oneADay ? [] : oneDays.filter((t) => keptDays.has(t));
      const newOnes = oneDays.filter((t) => !keptOnes.includes(t));
      if (keptOnes.length)
        W(CFG, '$.plan.days', `${keptOnes.length} of ${gaps.full} full days ${keptOnes.length === 1 ? 'has' : 'have'} one place to see: ${days4(keptOnes)}`,
          'uw plan kept these days as they are (planned again with none to add); the reply names each ("<day> has one place to see") and offers to add a place there');
      if (newOnes.length && plannedThisTurn && timeToAdd)
        (oneADay ? W : E)(CFG, '$.plan.days', `${newOnes.length} of ${gaps.full} full days have one place to see (a full day takes 2-3 sourced places): ${days4(newOnes)}`,
          `${oneADay ? 'unless the person asked for one place a day, ' : ''}${addNearBase}`);
      else if (newOnes.length && !bareDays.length && !oneADay)
        W(CFG, '$.plan.days', `${newOnes.length} of ${gaps.full} full days have one place to see: ${days4(newOnes)}`,
          `${plannedThisTurn ? 'too little time is left to add places in this turn' : 'the days were planned in an earlier turn: keep what the person changed'}; the reply names these days and offers to add places to them`);
      // a plan that names no layers of places to see (one made without --sights, by hand, or by an older pack) whose full
      // days are all empty while the map has places pinned to see: they were left off the days (a turn planned its days
      // again without --sights to get past a refusal, and the check passed its three empty days)
      const seeing = !sightsAsked ? seeLayersOf({ config: cfg }, { featuresOf: (id) => featuresByLayer.get(id) || [] }) : [];
      const toSee = seeing.flatMap((id) => (featuresByLayer.get(id) || []).filter((f) => f?.properties?.id != null).map((f) => String(f.properties.name_en || f.properties.name || f.properties.id)));
      if (toSee.length && gaps.full >= 1 && gaps.bare.length === gaps.full)
        E(CFG, '$.plan.days', `every full day of the plan is empty while ${toSee.length === 1 ? 'a place' : `${toSee.length} places`} to see ${toSee.length === 1 ? 'is' : 'are'} pinned: ${toSee.slice(0, 4).join(', ')}${toSee.length > 4 ? ' …' : ''}`,
          `uw plan ${args._[0]} … again puts them on their days (a trip's plan takes the map's ${seeing.join(', ')} layer${seeing.length === 1 ? '' : 's'}: --sights ${seeing.join(',')}); never leave them off the days`);
      else if (!sightsAsked && gaps.full >= 2 && gaps.empty * 2 > gaps.full)
        W(CFG, '$.plan.days', `${gaps.empty} of ${gaps.full} full days are still empty ("Day in …", or only the arrival): a traveller gets nothing to do on them`, 'add 2-3 sourced sights a full day (reference/itinerary.md Phase B step 1), then uw plan … --sights sights again and one short sourced text per day');
      else if (!sightsAsked && gaps.full >= 2 && gaps.thin * 2 > gaps.full)
        W(CFG, '$.plan.days', `${gaps.thin} of ${gaps.full} full days have fewer than 2 sourced items: one sight a day is not a day worth following`, 'add sights until each full day has 2-3 with a source page (reference/itinerary.md Phase B step 1), then uw plan … --sights sights again');
      // the day a later stop is reached after a short ride is one of its days to see once it has a place (uw plan
      // prints "Days to see at each stop" and lists such days in "after_ride"): one with nothing on it is named, as the
      // plan names it, so the reply says the split ("4 days, two in each" gave the second city one day to see, and
      // the reply said two in each)
      if (sightsAsked) for (const a of Array.isArray(cfg.plan?.after_ride) ? cfg.plan.after_ride : []) {
        const d = typeof a?.day === 'string' ? days.find((x) => x?.title === a.day) : null;
        // (a place on it counts as uw plan counts it: with its page, named by the person, or pinned with no page, not checked)
        if (!d || (Array.isArray(d.items) ? d.items : []).some(counts)) continue;
        const when = a.day.split(' · ')[0], stop = typeof a.stop === 'string' && a.stop.trim() ? a.stop : 'its stop';
        W(CFG, '$.plan.days', `${when}, the day ${stop} is reached after a short ride, has nothing to see yet: ${stop} has one day to see fewer than its nights`,
          `the reply says that split, as uw plan prints it ("${stop}: … to see, ${when} is the ride there"); while the turn has time, add places to see in ${stop} instead, two for each of its days, each from its own page, then uw plan ${args._[0]} … again`);
      }
    }
  }
  // --- a trip: its stops with nights. A stop with nights on the map is a trip's, with "expect" or without it (a turn
  // that made its map without --expect had no check of its stays at all)
  const planDays = Array.isArray(cfg.plan?.days) ? cfg.plan.days : [];
  const staysBy = (lid) => uwByLayer.get(lid)?.cmd === 'stay' || isLodging({ layer: lid });
  const nightStops = [];
  for (const [lid, feats] of featuresByLayer) {
    if (staysBy(lid)) continue;
    for (const f of feats) {
      const pr = f?.properties || {};
      if (Number.isInteger(pr.nights) && pr.nights >= 1 && pr.id != null) nightStops.push({ lid, pr, name: String(pr.name_en || pr.name || pr.id), nights: pr.nights });
    }
  }
  const nightLayers = new Set(nightStops.map((s) => s.lid));
  // where a trip's places to stay are: a layer uw stay wrote or named for them, or one the days start at
  const stayLayers = [...featuresByLayer.keys()].filter((lid) => !nightLayers.has(lid) && (staysBy(lid) || planDays.some((d) => d?.focus?.layer === lid)));

  // --- expect: the trip's stops (each with its nights) are all on the map, and in the plan
  if (cfg.expect !== undefined && !Array.isArray(cfg.expect)) E(CFG, '$.expect', 'expect must be an array of { "name", "nights" }', 'uw handoff --apply writes it; or uw new … --expect "Porto:3,Lisbon:4"');
  const expected = mergeExpect(expectOf(cfg), askedStops);
  if (!expected.length && nightStops.length && !planDays.length) {
    E(CFG, '$.plan', `a trip (${describeItems(nightStops)}) with no plan: its days go in the plan, which the map shows as its own tab, not in place notes`,
      `follow reference/itinerary.md ("One base" for days in one place): places to stay (uw stay), 2-3 sourced places a day grouped by area, then uw plan ${args._[0]} --stops … --ids … --nights … --stays stays --sights sights`);
  }
  if (expected.length) {
    const gaps = uncovered(cfg, featuresByLayer, expected);
    const off = gaps.filter((g) => !g.on_map), unplanned = gaps.filter((g) => g.on_map && g.in_plan === false);
    if (off.length) E(CFG, '$.expect', `asked for but not on the map: ${describeItems(off)} (${expected.length - off.length} of ${expected.length} stops on the map)`,
      `place each one (uw station … --city "<name>" --country "<country>" --nights N; days in one place: reference/itinerary.md "One base"; a lookup that timed out: run its retry command), then uw plan … again; if none can be placed this turn, the reply says plainly which are missing and why`);
    if (unplanned.length) E(CFG, '$.plan.days', `on the map but in no day of the plan: ${describeItems(unplanned)}`, 'rebuild the plan with every stop: uw plan … --ids <all stop ids in travel order> --nights …');
    // nights asked for are a trip: its days are the plan (the map's Plan tab), never a day's text inside a place's note
    if (!(Array.isArray(cfg.plan?.days) && cfg.plan.days.length))
      E(CFG, '$.plan', `a trip (${describeItems(expected)}) with no plan: its days go in the plan, which the map shows as its own tab, not in place notes`,
        `follow reference/itinerary.md ("One base" for days in one place): places to stay (uw stay), 2-3 sourced places a day grouped by area, then uw plan ${args._[0]} --stops … --ids … --nights … --stays stays --sights sights`);
  }
  // --- a trip's places to stay (reference/several-stops.md step 3, itinerary.md "One base" step 2). A Seville map had
  // only its area pinned to stay in, with a note no page had said, written before the turn read any page; uw stay never
  // ran, and the reply called the area the recommendation. Each stop with nights has places to stay; an area pinned as
  // the place to stay stands in only once uw stay looked there and found none (uw stay keeps where it looked:
  // lib/stays.mjs), and its note says why only from a page uw cite read that names it. Both fail in the turn that built
  // the stop or its stays, while the clock leaves time to look; a later turn (a note to a day, a sight added and the
  // days planned again) is warned, and keeps what the map has
  if (nightStops.length) {
    const thisTurn = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) && (turnStartedMs == null || t >= turnStartedMs); };
    const builtNow = turnStartedMs == null || [...nightLayers, ...stayLayers].some((lid) => thisTurn(uwByLayer.get(lid)?.updated_at));
    const level = builtNow && (turnLeftS == null || turnLeftS > REPLY_WITHIN_S) ? E : W;
    const looked = staysLookedUp(dir);
    const site = args._[0];
    // what the reply says when uw stay found no place to stay (exit 2 at its widest), or could not look (exit 4)
    const noneFound = `None found within ${STAY_RADIUS_MAX} m (exit 2): the area is the recommendation, its note from a page you read, and the reply says no place to stay was found near it. `
      + 'Exit 4 (the search was busy): the reply says places to stay were not looked up yet';
    for (const s of nightStops) {
      if (stopIsAStay(s.pr)) continue;
      const id = String(s.pr.id);
      const mine = stayLayers.flatMap((sl) => (featuresByLayer.get(sl) || []).filter((f) => f?.properties?.id != null
        && (f.properties.stop != null ? String(f.properties.stop) === id : nightStops.length === 1)).map((f) => ({ sl, pr: f.properties })));
      // a place to stay is lodging, or what uw stay found: an area, a square or a landmark only says where to stay
      if (mine.some((x) => isPlaceToStay(x.pr)) || lookedAsFarAsItGoes(looked[id])) continue;
      // A traveller's room may be near a public landmark. Only the exact starting pin is exempt
      // from the hotel search. Keep checking lodging layers, other pins and any area claims below.
      const start = ({ sl, pr }) => !staysBy(sl) && planDays.some((d) => d?.focus?.layer === sl
        && d.focus.id != null && String(d.focus.id) === String(pr.id));
      const arranged = s.pr.stay_arranged === true;
      const candidates = arranged ? mine.filter((x) => !start(x)) : mine;
      if (arranged && !candidates.length) continue;
      const areas = candidates.map((x) => ({ sl: x.sl, ref: `${x.sl}:${x.pr.id}`, name: String(x.pr.name_en || x.pr.name || x.pr.id) }));
      const ownRoom = mine.length && mine.every(start)
        ? `Only if the traveller said they already have a room here, keep nights and run uw set "${shellWord(site)}" "${shellWord(s.lid + ':' + id)}" --props '{"stay_arranged":true}' instead of a hotel search. Otherwise, ` : '';
      // one stop: days in one place, its stays in the area to stay in ("One base" step 2); a trip's stop: by its point
      const oneBase = nightStops.length === 1 && !(s.pr.kind === 'train_station' || s.pr.station_of);
      const layerArg = areas.length && areas[0].sl !== 'stays' ? ` --layer ${areas[0].sl}` : '';
      // uw stay looked and found none, short of its widest radius: the same lookup, wider, as it printed
      const wider = looked[id]?.status === 'none' && typeof looked[id].widen === 'string' ? looked[id].widen : null;
      const look = wider ? `${wider} (the same lookup, wider)`
        : areas.length ? `uw stay ${site} --near ${areas[0].ref} --stop ${id} --kinds hotel${layerArg}`
          : !oneBase ? `uw stay ${site} --near ${s.lid}:${id} --kinds hotel`
            : `uw geocode "<the area a page you read recommends>, ${s.name}", then uw stay ${site} --near <its lng,lat> --near-label "<that area>" --stop ${id} --kinds hotel`;
      // none at all is warned (a person may have a place of their own); an area pinned instead of looking fails
      (areas.length ? level : W)(byId.get(s.lid)?.data || CFG, `$.features[?(@.properties.id=="${id}")]`,
        `places to stay: ${s.name} (${s.nights} night${s.nights === 1 ? '' : 's'}) has ${areas.length ? `only the area${areas.length > 1 ? 's' : ''} ${areas.map((a) => a.name).join(', ')} to stay in` : 'none'}, and uw stay ${wider ? `found none within ${looked[id].radius} m of it` : 'has not looked for any there'}`,
        `${ownRoom}${look}${wider ? '' : ` (hotels unless the person asked for hostels; ${oneBase ? 'reference/itinerary.md "One base" step 2' : 'reference/several-stops.md step 3'})`}, then uw plan ${site} … --stays ${areas[0]?.sl || 'stays'} again: each day starts at the first stay. ${noneFound}`);
    }
    // an area pinned as the place to stay says why only from a page uw cite read that names it
    for (const sl of stayLayers) for (const f of featuresByLayer.get(sl) || []) {
      const pr = f?.properties || {};
      const key = ['note', 'why'].find((k) => typeof pr[k] === 'string' && pr[k].trim());
      if (!isAreaPin(pr) || pr.id == null || !key) continue;
      const ref = `${sl}:${pr.id}`, name = String(pr.name_en || pr.name || pr.id);
      let problem = null;
      if (typeof pr.source_url !== 'string' || !/^https?:\/\//i.test(pr.source_url)) problem = 'cites no page';
      else if (!cacheOff()) {
        const read = readPage(pr.source_url);
        const miss = read ? unnamedSource(pr, [], read) : null;
        if (!read && sourceSetSince(pr, turnStartedMs)) problem = `cites a page no uw cite read (${pr.source_url})`;
        else if (miss) problem = miss.not_page ? `cites ${miss.not_page} (${pr.source_url}), not a page` : `cites a page that does not name it (${pr.source_url})`;
      }
      if (!problem) continue;
      // the reply says what uw stay found for the area's stop, never "not looked up" after it looked
      const rec = looked[String(pr.stop ?? (nightStops.length === 1 ? nightStops[0].pr.id : ''))];
      const says = rec?.status === 'found' ? ''
        : rec?.status === 'none' ? `, and the reply says no place to stay was found within ${rec.radius} m of ${rec.near || name}`
          : `, and the reply says places to stay were not looked up yet${rec?.status === 'unavailable' ? ' (the search was busy)' : ''}`;
      level(byId.get(sl)?.data || CFG, `$.features[?(@.properties.id=="${pr.id}")].properties.${key}`,
        `the area ${name} (${ref}) says why to stay there ("${String(pr[key]).trim().slice(0, 80)}") but ${problem}`,
        `read the page that says it: uw cite <that page> --grep "${shellWord(name)}", then uw set ${site} ${ref} --props-file - with {"source_url":"<that page>","source":"<site>"}; no such page: uw set ${site} ${ref} --unset ${key}${says}`);
    }
  }
  // --- a "Not found yet" entry for a place that is on the map after all: the page would say it is missing while it
  // shows it (r11: a stop placed on handoff --apply's second try kept the entry its first pass wrote)
  // ("Main Market Square" beside its pin "Main Square", pinned by its local name: missing.mjs)
  if (Array.isArray(cfg.missing)) {
    const pins = [...featuresByLayer].flatMap(([lid, fs1]) => (fs1 || []).filter((f) => f?.geometry?.type === 'Point').map((f) => pinOfFeature(lid, f)));
    // (a place looked up with its city after its name is the place of that name: the trip's stops are the area; on a
    // trip of two stops or more, one city's place is never another's of that name)
    const area = areaWords([...expectOf(cfg).map((e) => e.name), ...nightStops.flatMap((s) => [s.pr.name, s.pr.name_en, s.pr.looked_up_as])].filter(Boolean), [],
      { stops: Math.max(expectOf(cfg).length, nightStops.length) });
    const stale = cfg.missing.filter((m) => m && typeof m.name === 'string' && ((featuresByLayer.get(m.layer) || [])
      .some((f) => (m.id && String(f?.properties?.id) === String(m.id)) || featureNames(f?.properties, m.name)) || !!missingPinned(m, pins, area)));
    if (stale.length) E(CFG, '$.missing', `listed as not found yet but on the map: ${stale.map((m) => m.name).join(', ')}`,
      `remove ${stale.length > 1 ? 'these entries' : 'the entry'} from "missing" in ${CFG} (the page shows that list as "Not found yet")`);
  }

  // --- the places the person named (uw new --asked): each is on the map or listed as not found yet. A trip's map lost
  // the castle its message named: its pin was joined to a refused page with && and never ran, and nothing said so
  if (cfg.asked !== undefined && !Array.isArray(cfg.asked)) E(CFG, '$.asked', 'asked must be an array of { "name", "at" } (uw new --asked writes it)', 'uw new … --asked "<place>, …"');
  // (a place of the list that is one of the map's stops is that stop, on the map: a trip's own city is never a sight)
  const stopNames = askedArea(cfg, nightStops.flatMap((s) => [s.pr.name, s.pr.name_en, s.pr.osm_name_en, s.pr.station_of, s.pr.station_of_local, s.pr.station_of_en]));
  const leftOut = askedLeftOut(cfg, featuresByLayer, stopNames, stopNames);
  if (leftOut.length) {
    const city = expectOf(cfg).length === 1 ? expectOf(cfg)[0].name : '<city>';
    const q = (n) => `uw add-point ${args._[0]} --layer sights --query "${n.replace(/(["\\$`])/g, '\\$1')}, ${city}" --strict-name --near <lng,lat> --props-file - with {"asked":true${nightStops.length ? ',"stop":"<stop id>"' : ''}}`;
    E(CFG, '$.asked', `${leftOut.length === 1 ? 'a place' : `${leftOut.length} places`} the person named ${leftOut.length === 1 ? 'is' : 'are'} neither on the map nor listed as not found yet: ${leftOut.map((a) => a.name).join(', ')}`,
      `pin ${leftOut.length === 1 ? 'it' : 'each'} first, in a command of ${leftOut.length === 1 ? 'its' : 'their'} own (never after && behind uw cite: a refused page skips the pin): ${leftOut.slice(0, 3).map((a) => q(a.name)).join('; ')}`
        + ` (its layer: sights for a place to see, food, stays…; a page that cannot be read leaves it pinned with no page, not checked). One the lookup cannot find is listed as not found yet, which passes.`
        + ` On the map already under another name (its local name)? Name that pin so: ${askedNameFix(args._[0], '<its layer>:<its id>', leftOut.length === 1 ? leftOut[0].name : undefined)}`);
  }

  if (cfg.notes !== undefined) {
    if (!Array.isArray(cfg.notes)) E(CFG, '$.notes', 'notes must be an array', '');
    else cfg.notes.forEach((n, i) => {
      const p = `$.notes[${i}]`;
      if (!n?.text) W(CFG, `${p}.text`, 'note without text', '');
      else if (String(n.text).length > 70) W(CFG, `${p}.text`, `note is ${String(n.text).length} characters: bubbles show 2 short lines (~50 characters), the rest only when tapped`, 'shorten it; put the detail in the feature\'s "note" (shown on its card)');
      if (n?.street_view !== undefined && (typeof n.street_view !== 'string' || !n.street_view.trim())) {
        E(CFG, p + '.street_view', 'street_view must name the approach landmark', 'use a short name such as "East entrance"');
      }
      if (Array.isArray(n?.at)) {
        if (!isLngLat(n.at) || (n.at[0] === 0 && n.at[1] === 0)) {
          const swapped = isLngLat([n.at[1], n.at[0]]) && Math.abs(n.at[0]) <= 90;
          E(CFG, `${p}.at`, `at ${JSON.stringify(n.at)} is not a valid [lng, lat]${swapped ? ' (it looks like [lat, lng])' : ''}`, swapped ? `swap to [${n.at[1]}, ${n.at[0]}], or better use a ref { "layer", "id" }` : 'use a ref { "layer", "id" } or coordinates from a script');
        }
        else if (bounds && !nearBounds(n.at, bounds, 0.5)) E(CFG, `${p}.at`, `note position ${JSON.stringify(n.at)} is far outside view.bounds`, 'check lng/lat order; use a ref to a feature instead');
      } else ref(n?.at, CFG, `${p}.at`, 'note at');
      if (n?.time !== undefined && !(Array.isArray(n.time) && n.time.length === 2 && n.time.every(isNum))) E(CFG, `${p}.time`, 'time must be [fromHour, toHour]', '');
    });
  }
  if (cfg.votes !== undefined) {
    if (typeof cfg.votes !== 'object' || Array.isArray(cfg.votes)) E(CFG, '$.votes', 'votes must be an object keyed by feature id', '{ "via-loft": { "up": ["Kim"], "down": [] } }');
    else {
      const allIds = new Set([...featuresByLayer.values()].flat().map((f) => String(f?.properties?.id)));
      for (const [k, val] of Object.entries(cfg.votes)) {
        if (!allIds.has(k)) W(CFG, `$.votes.${k}`, `no feature has id "${k}"`, 'use a feature id from a layer');
        for (const s of ['up', 'down']) if (val?.[s] !== undefined && !(Array.isArray(val[s]) && val[s].every((x) => typeof x === 'string'))) E(CFG, `$.votes.${k}.${s}`, `${s} must be an array of names`, '');
      }
    }
  }
  if (cfg.attribution !== undefined && !(Array.isArray(cfg.attribution) && cfg.attribution.every((x) => typeof x === 'string')))
    E(CFG, '$.attribution', 'attribution must be an array of strings', '["Air: Open-Meteo / CAMS"]');

  // --- v0.2: question, verdict, tiers, links, photos, bind, metrics, records, bound.json, OGDL, S5-S7
  // the engine's own ranking (letters follow the answer: V7)
  let Question = null;
  try { ({ Question } = await import(pathToFileURL(path.join(STARTER_DIR, 'engine', 'question.js')).href)); } catch { /* checked without ranking */ }
  // raw coordinates in text people read ("4 min walk to 121.60681,23.98207"): name the place instead
  const COORD_TEXT = /-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/;
  const READ_PROPS = ['name', 'name_en', 'why', 'note', 'label', 'title', 'walk_to', 'summary'];
  for (const [layerId, fs2] of featuresByLayer) {
    const hit = fs2.find((f) => READ_PROPS.some((k) => typeof f?.properties?.[k] === 'string' && COORD_TEXT.test(f.properties[k])));
    if (hit) {
      const k = READ_PROPS.find((x) => typeof hit.properties[x] === 'string' && COORD_TEXT.test(hit.properties[x]));
      W(byId.get(layerId)?.data || CFG, `$.features[?(@.properties.id=="${hit.properties.id}")].properties.${k}`, `"${String(hit.properties[k]).slice(0, 80)}" shows raw coordinates to the reader`, 'name the place instead (uw stay --near-label "the centre of <City>", or uw set … --props)');
    }
  }
  if (Array.isArray(cfg.plan?.days)) cfg.plan.days.forEach((d, i) => {
    for (const k of ['title', 'text']) if (typeof d?.[k] === 'string' && COORD_TEXT.test(d[k])) W(CFG, `$.plan.days[${i}].${k}`, 'shows raw coordinates to the reader', 'name the place instead');
  });
  try { checkV2({ dir, cfg, byId, featuresByLayer, E, W, args, CFG, Question }); }
  catch (e) { E(CFG, '', `v0.2 checks crashed: ${e.message}`, 'report this; the rest of the checks ran'); }

  // --- colour identity: option letters stay unique (vs each other and vs other layers' colours)
  try { checkLetterColors({ cfg, featuresByLayer, W, CFG }); } catch (e) { W(CFG, '', `colour check skipped: ${e.message}`, ''); }

  // --- custom.js
  if (cfg.custom !== undefined && cfg.custom !== null && cfg.custom !== false) {
    if (typeof cfg.custom !== 'string' || !local(cfg.custom) || !inside(cfg.custom)) E(CFG, '$.custom', 'custom must be a relative path like "custom.js"', '');
    else {
      const cp = path.join(dir, cfg.custom);
      if (!exists(cp)) E(CFG, '$.custom', `"${cfg.custom}" not found`, 'create it (export default function setup(uw) { … }) or remove "custom"');
      else {
        const src = fs.readFileSync(cp, 'utf8');
        const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'uw-check-')), 'custom.mjs');
        fs.writeFileSync(tmp, src);
        const r = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
        try { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); } catch {}
        if (r.status !== 0) {
          const msg = (r.stderr || '').split('\n').filter((x) => x.trim() && !x.includes('node:internal') && !/^\s+at /.test(x) && !/^Node\.js v/.test(x)).map((x) => x.replace(/\S*custom\.mjs/g, cfg.custom)).slice(0, 5).join(' | ');
          E(cfg.custom, '', `syntax error: ${msg}`, 'fix the JavaScript (it is loaded as an ES module)');
        } else if (!/export\s+default/.test(src)) E(cfg.custom, '', 'no "export default" function', 'export default function setup(uw) { … }');
        if (/engine\/|__uw|document\.body\.innerHTML\s*=/.test(src)) W(cfg.custom, '', 'custom.js reaches into engine internals', 'use the uw API (uw.map, uw.on, uw.ui.addButton …) so upgrades do not break it');
      }
    }
  }

  // --- kit files
  const enginePath = path.join(dir, 'engine', 'engine.js');
  if (!exists(enginePath)) E('engine/engine.js', '', 'engine is missing', `run: uw upgrade ${args._[0]}`);
  for (const f of ['engine/engine.css', 'engine/vendor/maplibre-gl.js', 'engine/vendor/maplibre-gl.css']) if (exists(enginePath) && !exists(path.join(dir, f))) E(f, '', 'missing kit file', `run: uw upgrade ${args._[0]}`);
  const ip = path.join(dir, 'index.html');
  if (!exists(ip)) E('index.html', '', 'missing', 'copy index.html from the starter');
  else {
    const html = fs.readFileSync(ip, 'utf8');
    if (!/engine\/engine\.js/.test(html)) E('index.html', '', 'does not load engine/engine.js', 'restore index.html from the starter');
    if (/(src|href)=["']\/(?!\/)/.test(html)) W('index.html', '', 'uses absolute paths ("/…")', 'use relative paths so the site works under a sub-path or in an iframe');
    if (!/viewport-fit=cover/.test(html)) W('index.html', '', 'viewport meta lacks viewport-fit=cover', 'restore the starter viewport meta');
  }

  // --- size budget
  const total = dirSize(dir, new Set(['.uwcache', 'snapshots', '.git', 'node_modules']));
  if (dataBytes > 8 * 1024 * 1024) W('data/', '', `layer data totals ${fmtBytes(dataBytes)} (> 8 MB)`, 'phones on mobile data will be slow; trim layers');
  if (total > 50 * 1024 * 1024) E('.', '', `site is ${fmtBytes(total)} (> 50 MB)`, 'remove unused files');
  else if (total > 20 * 1024 * 1024) W('.', '', `site is ${fmtBytes(total)} (> 20 MB)`, 'remove unused files');
  const ifOk = !exists(path.join(dir, '.gitignore')) || !/\.uwcache/.test(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'));
  if (exists(path.join(dir, '.uwcache')) && ifOk) W('.gitignore', '', '.uwcache/ is not ignored', 'add ".uwcache/" to .gitignore');
  sources = sourcesCited(cfg, featuresByLayer, shownWith(dir, cfg, featuresByLayer));
  // pass or fail, the days the map's Plan tab has now, for the reply to copy: a reply once named a place "not checked"
  // that the plan linked to its page, and left out a place the plan had on its first day
  const pinName = (r) => { const p = (featuresByLayer.get(r.layer) || []).find((f) => String(f?.properties?.id) === String(r.id))?.properties; return p?.name_en || p?.name; };
  daysNow = cfg.plan && !routeChoices(cfg.plan) && Array.isArray(cfg.plan.days) && cfg.plan.days.length ? daysAsTheyStand(cfg.plan, pinName) : null;
  return finish();

  // ---------------------------------------------------------------------------
  function checkFC(l, fc, file, base) {
    if (fc?.type !== 'FeatureCollection' || !Array.isArray(fc.features)) { E(file, base, 'not a GeoJSON FeatureCollection', 'regenerate it with the script that made it'); return; }
    featuresByLayer.set(l.id, fc.features);
    if (fc.uw && typeof fc.uw === 'object') uwByLayer.set(l.id, fc.uw);
    if (fc.uw?.cmd === 'add-point') pinLayers.add(l.id);
    if (!fc.features.length) W(file, `${base}.features`, `layer "${l.id}" is empty`, 'check the query/area, or hide the layer');
    const okGeom = GEOM_OK[l.type] || [];
    const ids = new Map();
    let reported = 0;
    const lim = (fn) => { if (reported < 8) { fn(); reported++; } else if (reported === 8) { reported++; W(file, base, 'more problems in this file not shown', 'fix the ones above and re-run'); } };
    let outside = 0, farOutside = 0, precise = 0, firstFar = null;
    fc.features.forEach((f, k) => {
      const p = `${base}.features[${k}]`;
      if (!f || f.type !== 'Feature') { lim(() => E(file, p, 'not a Feature', '')); return; }
      if (!f.geometry) { lim(() => E(file, `${p}.geometry`, 'missing geometry', 'remove the feature or regenerate the file')); return; }
      if (okGeom.length && !okGeom.includes(f.geometry.type)) lim(() => E(file, `${p}.geometry.type`, `${f.geometry.type} in a "${l.type}" layer (expects ${okGeom.join('/')})`, `change the layer type in ${CFG} or use the right file`));
      const props = f.properties || {};
      if (f.geometry.type === 'Point' && cfg.version === 2) {
        if (props.gallery !== undefined) {
          const photos = props.gallery;
          if (!Array.isArray(photos) || photos.length > MAX_PHOTOS)
            lim(() => E(file, p + '.properties.gallery', 'expected a list of up to ' + MAX_PHOTOS + ' photos', ''));
          else photos.forEach((photo, i) => {
            if (!validPhoto(photo)) lim(() => E(file, p + '.properties.gallery[' + i + ']', 'invalid photo', 'provide url, alt, credit and an HTTPS source page'));
          });
        }
        if (props.gallery_url !== undefined && !placeMedia(props).galleryUrl)
          lim(() => E(file, p + '.properties.gallery_url', 'invalid venue gallery link', "supply the HTTPS URL of the venue's own photo page"));
        if ((props.reviews_url !== undefined || props.reviews_source !== undefined) && !placeMedia(props).reviews)
          lim(() => E(file, p + '.properties.reviews_url', 'incomplete review link', 'supply an HTTPS reviews_url and a short reviews_source'));
      }
      if (props.id === undefined || props.id === null || props.id === '') lim(() => E(file, `${p}.properties.id`, 'feature without id', 'every feature needs a unique properties.id (scripts add them)'));
      else {
        const id = String(props.id);
        if (ids.has(id)) lim(() => E(file, `${p}.properties.id`, `duplicate id "${id}" (also features[${ids.get(id)}])`, 'ids must be unique within a file'));
        else ids.set(id, k);
        if (/[,:#&=\s]/.test(id)) lim(() => W(file, `${p}.properties.id`, `id "${id}" contains , : # & = or spaces`, 'ids appear in the URL hash and refs; use a slug like via-loft'));
      }
      if ((props.name === undefined || props.name === '') && l.type !== 'grid') lim(() => W(file, `${p}.properties.name`, 'feature without name', 'add properties.name (shown in lists and cards)'));
      // coordinates
      let bad = false;
      walk(f.geometry, (c) => {
        if (bad) return;
        if (!Array.isArray(c) || !isNum(c[0]) || !isNum(c[1]) || Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90) { bad = true; lim(() => E(file, `${p}.geometry.coordinates`, `invalid coordinate ${JSON.stringify(c)}`, 'coordinates are [lng, lat] numbers')); return; }
        if (c[0] === 0 && c[1] === 0) { bad = true; lim(() => E(file, `${p}.geometry.coordinates`, 'coordinate is [0, 0]', 'a lookup failed; re-run the script for this feature')); return; }
        if (precise < 1 && (dec(c[0]) > 6 || dec(c[1]) > 6)) precise++;
      });
      if (bad || !bounds) return;
      const pts = []; walk(f.geometry, (c) => pts.push(c));
      const isPoint = /Point/.test(f.geometry.type);
      if (isPoint) {
        const c = pts[0];
        if (!nearBounds(c, bounds, 0)) { outside++; if (!nearBounds(c, bounds, 1)) { farOutside++; firstFar ??= { k, id: props.id, c }; } }
      } else if (!pts.some((c) => nearBounds(c, bounds, 0.5))) { outside++; if (l.type !== 'legs') { farOutside++; firstFar ??= { k, id: props.id, c: pts[0] }; } }
    });
    if (precise) W(file, base, 'coordinates have more than 6 decimals', 'round to 6 decimals (scripts do this)');
    if (farOutside) {
      // hand-picked points far away are almost always a wrong match; context layers (places, wiki, lines) just reach past the first view
      const handPicked = fc.uw?.cmd === 'add-point' || (!fc.uw && fc.features.length <= 20);
      const msg = `${farOutside} feature(s) are far outside view.bounds, e.g. features[${firstFar.k}] "${firstFar.id}" at ${JSON.stringify(firstFar.c)}`;
      if (handPicked && (l.type === 'points' || l.type === 'heat'))
        // the fix never removes the place: a turn takes a fix as the way past a check, and a palace out of the centre is a
        // place pinned to see (removing places to pass checks lost a map its sights)
        E(file, `${base}.features[${firstFar.k}]`, msg, `a wrong geocode match or swapped lng/lat: pin it again under its own id with --near <its area's lng,lat> or --pick (it replaces the pin, and the days that name it keep it); the place meant, out of the first view (a palace or a day trip out of the centre): uw fit ${args._[0]}. Never remove a place pinned to see to pass this`);
      else if (handPicked || !fc.uw) W(file, `${base}.features[${firstFar.k}]`, msg, 'check it, or run fit');
      else if (farOutside > fc.features.length / 2) W(file, base, `most of this ${fc.uw.cmd} layer lies outside the first view`, `fine if intended (context); otherwise re-fetch it for the area of the map`);
    }
    // context layers (places around an area, lines, grids) naturally spill past the initial view; only hand-picked data matters
    const picked = ['add-point', 'route', 'legs'].includes(fc.uw?.cmd) || (!fc.uw && !l.cluster && fc.features.length <= 20);
    if (picked && outside - farOutside > 0) W(file, base, `${outside - farOutside} feature(s) lie outside view.bounds (but close)`, `run: uw fit ${args._[0]} (frames the hand-picked layers), or widen view.bounds`);
  }
}

/** Text inside a double-quoted shell word. */
const shellWord = (s) => String(s).replace(/(["\\$`])/g, '\\$1');
/** uw cite's --grep for any of a place's names ("Maria Luisa Park|Parque de María Luisa"). */
function namesPattern(p) {
  const names = [...new Set([p?.name_en, p?.name, p?.looked_up_as].filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim()))];
  return names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || String(p?.id ?? '');
}

function suggestCmd(l) {
  if (l.role === 'verdict') return 'areas';
  return { points: 'places', heat: 'places', lines: 'lines', route: 'route', areas: 'isochrone', grid: 'feel', legs: 'legs' }[l.type] || 'places';
}

// An immediate retrace has the same vertices on either side of the turn, in reverse order.
// Ignore duplicate leg endpoints. Mirror known radii (Manacher's algorithm) to stay linear
// even on a line that goes back and forth many times.
function longestRetrace(line) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const points = line.filter((p, i) => !i || !same(p, line[i - 1]));
  const distance = new Float64Array(points.length), radius = new Uint32Array(points.length);
  for (let i = 1; i < points.length; i++) distance[i] = distance[i - 1] + haversine(points[i - 1], points[i]);
  let center = 0, right = 0, at = 0, metres = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    let r = i < right ? Math.min(right - i, radius[2 * center - i]) : 0;
    while (i > r && i + r + 1 < points.length && same(points[i - r - 1], points[i + r + 1])) r++;
    radius[i] = r;
    if (i + r > right) { center = i; right = i + r; }
    const length = distance[i + r] - distance[i];
    if (length > metres) { at = distance[i]; metres = length; }
  }
  return { at, metres };
}

function walk(g, fn) {
  if (!g) return;
  if (g.type === 'GeometryCollection') { (g.geometries || []).forEach((x) => walk(x, fn)); return; }
  const rec = (c) => { if (Array.isArray(c) && c.length && Array.isArray(c[0])) c.forEach(rec); else fn(c); };
  rec(g.coordinates);
}
function dec(n) { const s = String(n); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; }
function nearBounds(c, b, marginFrac) {
  const mx = Math.max((b[2] - b[0]) * marginFrac, marginFrac ? 0.02 : 0), my = Math.max((b[3] - b[1]) * marginFrac, marginFrac ? 0.02 : 0);
  return c[0] >= b[0] - mx && c[0] <= b[2] + mx && c[1] >= b[1] - my && c[1] <= b[3] + my;
}
function dirSize(d, skip) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) n += dirSize(p, skip); else if (e.isFile()) n += fs.statSync(p).size;
  }
  return n;
}

/** Who publishes what the map cites, for the reply's "Sources:" line, most cited first (by how many places, legs, days
 *  and records cite it):
 *  - each place's and leg's source (the publisher its "source" names: a site, "Wikipedia", a timetable; the open data
 *    the place lookups found it in as "OpenStreetMap", a register by its name; the person's own points, none), and its
 *    page's site when that source says where the place is or nothing (a pin looked up with an article: the article's
 *    site, under the name other places give that site); each day item's that cites a page of its own;
 *  - what the map shows with its places (`shown`, from its files): the sources of the data/metrics.json metrics a place
 *    carries (a register's licence, a measured walk), the records about places on the map (by the publisher each names),
 *    the air quality's source and the street photos' credit.
 *  A trip's reply named a tourism site among its sources while no place cited it (its pages had not been read, and the
 *  places cite an encyclopedia). Pure; exported for the tests. */
export function sourcesCited(cfg, featuresByLayer, shown = {}) {
  const props = [];
  for (const l of Array.isArray(cfg?.layers) ? cfg.layers : []) for (const f of featuresByLayer.get(l?.id) || []) if (f?.properties) props.push(f.properties);
  // the name a site's pages go by: the one a place that cites a page of it gives ("Wikipedia" for en.wikipedia.org)
  const siteName = new Map();
  for (const p of props) {
    const s = siteOf(p.source_url), n = whereSource(p.source) ? null : publisherOf(p.source);
    if (s && n && !siteName.has(s)) siteName.set(s, n);
  }
  const pageBy = (url) => { const s = siteOf(url); return s ? siteName.get(s) || (/openstreetmap/.test(s) ? 'OpenStreetMap' : s) : null; };
  // a source's own record page (a register's dataset page, a place's OpenStreetMap page) is not another publisher
  const letters = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const ownPage = (source, site) => String(source).toLowerCase().includes(site) || (letters(publisherOf(source)).length >= 4 && letters(site).includes(letters(publisherOf(source))));
  const cites = (source, url) => {
    const s = siteOf(url);
    return [publisherOf(source), s && (!source || (whereSource(source) && !ownPage(source, s))) ? pageBy(url) : null];
  };
  const metrics = Object.entries(shown.metrics && typeof shown.metrics === 'object' ? shown.metrics : {}).filter(([, m]) => typeof m?.source === 'string');
  const count = new Map();
  const tally = (names) => { for (const n of new Set(names.filter(Boolean))) count.set(n, (count.get(n) || 0) + 1); };
  for (const p of props) {
    tally([...cites(p.source, p.source_url), ...(p.duration_source || p.duration_source_url ? cites(p.duration_source, p.duration_source_url) : []),
      ...metrics.filter(([k]) => p[k] !== undefined && p[k] !== null).map(([, m]) => publisherOf(m.source))]);
  }
  // a day's item names its place's page (a pinned place: counted above) or a page of its own (a place no lookup pinned)
  for (const d of Array.isArray(cfg?.plan?.days) ? cfg.plan.days : []) for (const it of Array.isArray(d?.items) ? d.items : []) if (!it?.ref && (it?.url || it?.source)) tally(cites(it.source, it.url));
  for (const r of Array.isArray(shown.records) ? shown.records : []) tally([publisherOf(r?.prov?.source_label || r?.prov?.source)]);
  if (cfg.outdoor) tally(['OpenStreetMap']);
  if (shown.air) tally([publisherOf(shown.air)]);
  // a credit ("Street photos: Panoramax contributors (CC BY-SA 4.0)") by its publisher's name
  if (shown.photos) tally([publisherOf(String(shown.photos).replace(/<[^>]*>/g, ' ').replace(/^[^:]{1,30}:\s*/, '').replace(/\bcontributors\b/gi, ''))]);
  return [...count].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

/** What the map shows with its places, for sourcesCited: data/metrics.json's metrics, the records about places on the
 *  map (data/records/*.json; an item record is its own place), the air file's source while the air layer is on, and
 *  the street photos' credit. Unreadable files give nothing (validate names them above). */
function shownWith(dir, cfg, featuresByLayer) {
  const read = (rel) => {
    if (typeof rel !== 'string' || /^(https?:)?\/\//i.test(rel) || rel.split(/[\\/]/).includes('..')) return null;
    try { return JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8')); } catch { return null; }
  };
  const refs = new Set([...featuresByLayer].flatMap(([lid, feats]) => (feats || []).map((f) => `${lid}:${f?.properties?.id}`)));
  let files = [];
  try { files = fs.readdirSync(path.join(dir, 'data', 'records')).filter((f) => f.endsWith('.json')); } catch { /* no records */ }
  const records = files.flatMap((f) => { const recs = read(`data/records/${f}`)?.records; return Array.isArray(recs) ? recs : []; })
    .filter((r) => r && typeof r === 'object' && (r.type === 'item' || refs.has(String(r.ref))));
  const air = cfg?.air && typeof cfg.air === 'object' && cfg.air.enabled !== false ? read(cfg.air.data || 'data/air.json')?.source : null;
  const photos = cfg?.photos && typeof cfg.photos === 'object' ? read(typeof cfg.photos.data === 'string' ? cfg.photos.data : 'data/photos.json')?.attribution : null;
  return { metrics: read('data/metrics.json')?.metrics ?? null, records, air: typeof air === 'string' ? air : null, photos: typeof photos === 'string' ? photos : null };
}

/** What is not done, in a line: each error's message, the first four, clipped (a later one counted). */
function notDone(list) {
  const clip = (m) => { const t = String(m?.message || '').replace(/\s+/g, ' ').trim(); return t.length > 160 ? `${t.slice(0, 157).replace(/\s+\S*$/, '')} …` : t; };
  return `${list.slice(0, 4).map(clip).join('; ')}${list.length > 4 ? `; and ${list.length - 4} more` : ''}`;
}

function report(out, args, dir, errors, warnings, sources = null, replanned = null, days = null) {
  const fail = errors.length > 0 || (args.strict && warnings.length > 0);
  const named = sources?.length ? sources.join(', ') : null;
  if (out.json) {
    process.stdout.write(JSON.stringify({ ok: !fail, status: fail ? 'not done' : 'valid', errors, warnings, ...(replanned ? { planned_again: replanned } : {}), ...(named ? { sources_for_the_reply: named } : {}),
      ...(days ? { days_for_the_reply: days } : {}) }, null, 2) + '\n');
  } else {
    const line = (m) => `${m.level === 'error' ? 'ERROR' : 'warn '} ${m.file}${m.path ? ' ' + m.path : ''}: ${m.message}${m.fix ? `\n      fix: ${m.fix}` : ''}`;
    // the draft's days, planned again with the places pinned since: what the map's Plan tab has now
    if (replanned) console.log(draftAgainLine(replanned, 'with the places pinned since'));
    for (const m of errors) console.log(line(m));
    for (const m of warnings) console.log(line(m));
    // the reply's Sources line names these, and no other (a reply once named a tourism site no place cited)
    if (named) console.log(`Sources for the reply, as the map cites them (no other): ${named}.`);
    // the plan's days as they stand, pass or fail: the reply's days are these, never an earlier command's
    if (days) console.log(`Days for the reply, as the plan stands now (copy these: no other place, each checked one with its source, the others "not checked"): ${days}.`);
    // a reply sent while it fails says what is not done, in its own plain words (a reply once named a day the map did
    // not have, seconds after this line)
    console.log(fail ? `✗ ${errors.length} error(s), ${warnings.length} warning(s). Fix the errors and run validate again. A reply sent while they stand says plainly what they leave undone, never that the map is done.`
      : `✓ ${path.basename(dir)} is valid${warnings.length ? ` (${warnings.length} warning(s))` : ''}.`);
    // the last line is what the map is: "valid" above, or what is not done, which the reply's first line follows (a
    // reply opened "the plan and map are set" over two errors)
    if (fail) console.log(`not done: ${notDone(errors.length ? errors : warnings)}. The reply's first line says what is not done, never that the map is set or done.`);
  }
  return fail ? 1 : 0;
}
