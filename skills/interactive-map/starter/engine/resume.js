// One private view for the embedding parent. Never forward a link, feature, position or follow payload.
import { MapSelection } from './selection.js';

const SESSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const LIMITS = [[-180, 180], [-90, 90], [0, 24], [-180, 180], [0, 85]];
const PRIVATE = 'uw:map-resume-disabled';

export function validView(v) {
  if (!Array.isArray(v?.camera) || v.camera.length !== 5 ||
      !LIMITS.every(([lo, hi], i) => Number.isFinite(v.camera[i]) && v.camera[i] >= lo && v.camera[i] <= hi)) return false;
  if (!Array.isArray(v.off) || !Array.isArray(v.on) || v.off.length + v.on.length > 24) return false;
  const keys = [...v.off, ...v.on];
  return keys.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff) && new Set(keys).size === keys.length;
}

// FNV-1a over the kit's ASCII ids. A removed layer is ignored and an ambiguous key never picks a layer.
export function layerKeys(layers) {
  const keys = new Map();
  for (const { id, created } of layers) {
    if (created || typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(id)) continue;
    let key = 2166136261;
    for (const ch of id) key = Math.imul(key ^ ch.charCodeAt(0), 16777619) >>> 0;
    keys.set(key, keys.has(key) ? null : id);
  }
  return keys;
}

export class MapResume {
  constructor(E, win) {
    this.E = E; this.win = win;
    this.selection = new MapSelection(this);
    this.linked = !!win.location.hash;
    this.overrides = new Set();
    // A soft reload keeps the hash (including a possibly offset location) and the viewer origin.
    // Keep only a stop flag there. Studio mints a fresh origin when it opens another viewer.
    try { this.blocked = !!win.sessionStorage.getItem(PRIVATE); } catch { this.blocked = this.linked; }
  }
  block() {
    if (this.blocked) return;
    this.selection.clear();
    this.blocked = true;
    if (this.win.parent !== this.win) try { this.win.sessionStorage.setItem(PRIVATE, '1'); } catch { /* storage disabled */ }
  }
  start({ session, view, selection, confirmSelection }, origin) {
    const E = this.E;
    if (this.blocked || this.session || !this.win.__uwReady || !E.booted || typeof session !== 'string' ||
        !SESSION.test(session) || (view !== null && !validView(view))) return false;
    // A link or anything the person did before the parent finished checking access wins.
    const pending = this.touched;
    if (view && !this.linked && !pending && !E.viewTouched && !E.sel && !E.pin && !E.ui.card &&
        !Number.isFinite(E.follow.touchedAt)) {
      E.viewTouched = true;
      const [lng, lat, zoom, bearing, pitch] = view.camera;
      E.map.jumpTo({ center: [lng, lat], zoom, bearing, pitch });
      for (const [key, id] of layerKeys(E.layers.list)) {
        if (!id || !(view.off.includes(key) || view.on.includes(key))) continue;
        E.setLayerVisible(id, view.on.includes(key), { quiet: true });
        this.overrides.add(id);
      }
    }
    this.origin = origin;
    this.session = session;
    if (selection === true) this.selection.enable(confirmSelection === true);
    // Send one current view for changes made during the host's checks. Never echo the restore itself.
    if (pending) this.changed();
    else this.last = JSON.stringify(this.snapshot());
    return true;
  }
  snapshot() {
    const { map, layers, userVis } = this.E, c = map.getCenter();
    const camera = [c.lng, c.lat, map.getZoom(), map.getBearing(), map.getPitch()];
    const off = [], on = [];
    for (const [key, id] of [...layerKeys(layers.list)].sort(([a], [b]) => a - b)) {
      if (id && this.overrides.has(id)) (userVis.get(id) ? on : off).push(key);
      if (off.length + on.length === 24) break;
    }
    return { camera, off, on };
  }
  changed() {
    if (this.blocked || (!this.win.__uwReady && !this.E.viewTouched && !Number.isFinite(this.E.follow.touchedAt))) return;
    this.touched = true;
    if (!this.session) return;
    const view = this.snapshot(), key = JSON.stringify(view);
    if (!validView(view) || this.last === key) return;
    this.last = key;
    // Neither bridge.emit (wildcard) nor bridge.post (also forwards to a port).
    this.win.parent.postMessage({ source: 'instafy-map', v: 1, type: 'map-view', payload: { session: this.session, view } }, this.origin);
  }
}
