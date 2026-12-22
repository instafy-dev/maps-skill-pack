// Nearby requests for the same item share a cooldown. A press on another street starts a new request.
export function coolKey(name, ref, params) {
  function normalize(value) {
    if (Array.isArray(value)) {
      if (value.length === 2 && value.every(x => typeof x === 'number'))
        return value.map(x => +(Math.round(x / .0005) * .0005).toFixed(4));
      return value.map(normalize);
    }
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().filter(k => k !== 'refresh').map(k => [k, normalize(value[k])]));
  }
  return name + '|' + (ref || JSON.stringify(normalize(params || {})));
}
