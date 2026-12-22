// Labels and metric defaults used by ordinary cards as well as ranked questions.
/** the word a verdict line adds for a fact's basis: only where it changes the meaning (no glyphs, no basis jargon) */
export const BASIS_TAG = { estimated: 'Estimate', brand: "maker's claim" };

/** Defaults for metric keys the scripts write (enrich / feel / areas / adapters), so labels, units and basis work
 *  without metrics.json. metrics.json, compare.metrics and the criterion's own keys override these. */
export function guessMetric(k) {
  if (/^nearest_.+_m$/.test(k)) return { unit: 'm', better: 'lower', basis: 'measured', scale: 'straight line' };
  if (/noise.*_db(_area)?$/.test(k)) return { unit: 'dB', better: 'lower', basis: 'estimated' };
  if (/^(calm_day|calm_night|green|amenities|green_frac)(_area)?$/.test(k)) return { format: 'pct', better: 'higher', basis: 'estimated' };
  if (/^(lively_day|lively_night)(_area)?$/.test(k)) return { format: 'pct', better: null, basis: 'estimated' };
  if (/_blocks$/.test(k)) return { unit: 'blocks', better: 'higher', basis: 'estimated' };
  if (/^(walk|ride)_min_/.test(k) || /_walk_min$/.test(k)) return { unit: 'min', better: 'lower', basis: 'routed' };
  if (/^(walk|ride)_km_/.test(k)) return { unit: 'km', better: 'lower', basis: 'routed' };
  if (/_\d+min$|_\d+m$|^n_/.test(k)) return { better: 'higher', basis: 'counted', count: true };
  if (/^tw_price_(min|max)$/.test(k)) return { unit: 'NT$', better: 'lower', basis: 'filed' };
  if (/^tw_rooms$/.test(k)) return { basis: 'registry' };
  if (/(^|_)(duration_min|distance_km|price)$/.test(k)) return { better: 'lower', ...(/_km$/.test(k) ? { unit: 'km', basis: 'routed' } : /_min$/.test(k) ? { unit: 'min', basis: 'routed' } : {}) };
  return {};
}
/** The layer a metric key is "about" (§3.5 mention patterns). */
export function mentionLayer(key, meta) {
  if (meta?.layer) return meta.layer;
  let m;
  if ((m = /^nearest_(.+)_m$/.exec(key))) return m[1];
  if ((m = /^(?:walk|ride)_(?:min|km)_(.+)$/.exec(key))) return m[1];
  if ((m = /^(.+)_\d+min$/.exec(key))) return m[1];
  if ((m = /^(.+)_\d+m$/.exec(key))) return m[1];
  return null;
}

/** "Lore Hotel" → "Lore", "The Via Hotel Loft" → "Via Loft" (feature `short` wins). */
export function shortName(p) {
  if (typeof p.short === 'string' && p.short) return p.short;
  const en = typeof p.name_en === 'string' ? p.name_en.trim() : '';
  if (en) {
    let w = en.split(/\s+/);
    const drop = /^(hotel|the|taipei|inn)$/i;
    const kept = w.filter((x) => !drop.test(x));
    if (kept.length) w = kept;
    return w.slice(0, 2).join(' ');
  }
  return String(p.name || p.id || '');
}

/** one plain caveat for a line: "MRT data partial", "MRT, Cafés data partial" (words, no warning glyph) */
export function caveatText(caveats = []) {
  if (!caveats.length) return '';
  const heads = caveats.map((c) => String(c).replace(/ data partial$/, ''));
  return caveats.every((c) => / data partial$/.test(c)) ? `${heads.join(', ')} data partial` : caveats.join(' · ');
}
