// The district a place's point lies in, for its pin's "area" (the card's line under its name). The place search gives
// each place the district of its address, which follows the street it is filed under: a cathedral inside a castle
// read as the district its street runs into, and a square as the quarter next to it. A pin's area
// is the district its own point lies in, from the areas OpenStreetMap maps around that point (one Overpass lookup,
// `is_in`): the address's district when the point lies in it, else the finest district-like area that holds the
// point. When no such area is mapped around it, or the lookup cannot answer in time, the pin keeps its address's
// district (cmd-geocode.mjs): only a district the point is found in replaces it. It is one small line, so a server that
// hangs or refuses costs one short wait in a turn, not one a pin, and holds back no other lookup (net.mjs "own").
import { overpass, withCap } from './net.mjs';
import { sameName } from './names.mjs';

// the places OpenStreetMap maps as parts of a town, finest first, and the administrative levels that are a town's parts
// in most countries (9-11: a city's districts, quarters, neighbourhoods); the district an address names may be mapped
// coarser (6-8: a ward of Tokyo, a district of Taipei), and a city too, so those count only by the address's name
const PLACE_RANK = { neighbourhood: 3, quarter: 2, suburb: 1, borough: 0, city_district: 0 };
const LEVELS = /^(9|10|11)$/, NAMED_LEVELS = /^(6|7|8|9|10|11)$/;
const isPart = (t, levels) => PLACE_RANK[t.place] != null || (t.boundary === 'administrative' && levels.test(String(t.admin_level ?? '')));
const nameOf = (t) => String(t['name:en'] || t.name).trim();
/** A letter of another script than the Latin one. */
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}\p{Script=Common}]/u;
/** At most this long for the lookup (ms), half of it for one server: a pin never waits on it longer. */
export const DISTRICT_LOOKUP_MS = 6000;

/** The Overpass query for the named district-like areas a point lies in. Pure. */
export function districtQuery([lng, lat]) {
  const at = `${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`;
  return `[out:json][timeout:15];\nis_in(${at})->.a;\n(area.a["place"~"^(neighbourhood|quarter|suburb|borough|city_district)$"]["name"];area.a["boundary"="administrative"]["admin_level"~"${NAMED_LEVELS.source}"]["name"];);\nout tags;`;
}

/** The district among the areas a point lies in (`areas`: Overpass elements with their tags): the one the address
 *  names (`address`: its district's names, local and English) when the point lies in it (`same`: true), else the
 *  finest (a place part of a town by its kind, else the deepest administrative level), never one in another script when
 *  the address has an English name (a tower in "Xinyi District" read "西村里"). → { name, local, same } or null (none
 *  holds it). Pure; exported for the tests. */
export function pickDistrict(areas, address = []) {
  const list = (Array.isArray(areas) ? areas : []).map((a) => a?.tags || {}).filter((t) => typeof t.name === 'string' && t.name.trim() && isPart(t, NAMED_LEVELS));
  const said = address.filter((n) => typeof n === 'string' && n.trim());
  const named = list.find((t) => said.some((n) => sameName(n, t.name) || sameName(n, t['name:en'])));
  const rank = (t) => (PLACE_RANK[t.place] != null ? 20 + PLACE_RANK[t.place] : Number(t.admin_level));
  const english = said.some((n) => !OTHER_SCRIPT.test(n));
  const t = named || list.filter((x) => isPart(x, LEVELS) && !(english && OTHER_SCRIPT.test(nameOf(x)))).sort((a, b) => rank(b) - rank(a))[0];
  return t ? { name: nameOf(t), local: String(t.name).trim(), same: !!named } : null;
}

/** The district a candidate's point lies in (its "district"/"district_en": the address's): { name, local, same } when
 *  an area holds it, null when none does, undefined when the lookup could not answer (busy, down, or out of time). */
export async function districtAt(c, { capMs = DISTRICT_LOOKUP_MS } = {}) {
  if (!Array.isArray(c?.coord) || c.coord.length < 2) return undefined;
  try {
    const data = await withCap(capMs, () => overpass(districtQuery(c.coord), { timeoutS: 15, quick: true, own: { id: 'overpass-district', ms: DISTRICT_LOOKUP_MS / 2 } }));
    return pickDistrict(data?.elements, [c.district_en, c.district]);
  } catch { return undefined; }
}
