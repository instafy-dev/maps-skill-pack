// A chat target belongs to the exact map files drawn in this document. Keep it separate
// from ordinary select/pin events, which also fire on navigation, commands and follow.
const ID = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}$/;
const LIMIT = 1024 * 1024;
const RESELECT = { state: 'reselect' };

function localFile(data) {
  const path = data.replace(/^\.\//, '');
  return path.length <= 512 && path.startsWith('data/') && /\.(?:geo)?json$/i.test(path) &&
    path.toLowerCase() !== 'data/version.json' && path.split('/').every(s => /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(s));
}

// Use the original response bytes (including a BOM or trailing newline), before the
// renderer normalises features. A missing digest leaves a visible but unverified pick.
async function blobOid(bytes) {
  try {
    const header = new TextEncoder().encode('blob ' + bytes.byteLength + '\0');
    const blob = new Uint8Array(header.length + bytes.byteLength);
    blob.set(header); blob.set(new Uint8Array(bytes), header.length);
    const digest = await crypto.subtle.digest('SHA-1', blob);
    return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

export class MapSelection {
  constructor(resume) {
    this.resume = resume;
    this.local = new WeakSet();
    this.features = new WeakMap();
  }
  config(config, bytes) {
    const { win, blocked } = this.resume;
    if (blocked || win.parent === win || bytes.byteLength > LIMIT || ![1, 2].includes(config.version) ||
        !Array.isArray(config.layers) || config.layers.length > 24) return;
    this.configOid = blobOid(bytes);
    for (const def of config.layers) {
      if (typeof def?.id !== 'string' || !ID.test(def.id) ||
          config.layers.some(other => other !== def && other?.id === def.id)) continue;
      if (typeof def.data === 'string') {
        if (localFile(def.data)) this.local.add(def);
      } else this.layer(def, def.data);
    }
  }
  layer(def, data, bytes) {
    if (bytes && (!this.local.has(def) || bytes.byteLength > LIMIT)) return;
    if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) return;
    const oid = bytes ? blobOid(bytes) : this.configOid;
    // Keep the original feature object as the key. An automatically generated id,
    // a duplicate or a new item from a live result cannot stand in for that object.
    const ids = new Map();
    for (const f of data.features) {
      const raw = f?.properties?.id;
      if (typeof raw !== 'string' && !Number.isSafeInteger(raw)) continue;
      const id = String(raw);
      if (ID.test(id)) ids.set(id, ids.has(id) ? null : f);
    }
    for (const [id, f] of ids) {
      if (f?.type === 'Feature' && f.geometry) this.features.set(f, { layerId: def.id, featureId: id, oid });
    }
  }
  replace(f) {
    this.features.delete(f);
    if (this.current?.feature === f) this.clear();
  }
  clear() {
    const previous = this.current;
    this.current = null;
    if (previous?.sent) this.send(null);
    else if (this.enabled && previous?.restored) this.send(null, 'map-selection-confirm');
  }
  pick(layerId, feature, event) {
    this.clear();
    if (this.resume.blocked || !(event instanceof Event) || !event.isTrusted ||
        !['click', 'pointerup', 'touchend'].includes(event.type)) return;
    this.current = { layerId, feature };
    this.flush();
  }
  // A soft reload can confirm an earlier gesture, never supply a new one. Use the actual
  // card and loaded feature. Only Studio holds the original proof to compare against.
  openFeature() {
    const { sel, ui, layers } = this.resume.E, card = ui?.card;
    if (!sel || !card || ui.panels.card?.hidden !== false || card.layer !== sel.layer || String(card.id) !== sel.id) return;
    return layers.byId.get(sel.layer)?.byFid.get(sel.id);
  }
  reloading() {
    const { win, session, origin, blocked } = this.resume;
    if (blocked || !this.current?.verified || this.current.feature !== this.openFeature()) return false;
    win.parent.postMessage({ source: 'instafy-map', v: 1, type: 'map-selection-reloading', payload: { session } }, origin);
    return true;
  }
  restored() {
    const feature = this.openFeature();
    if (feature && !this.current && !this.resume.blocked) {
      this.current = { layerId: this.resume.E.sel.layer, feature, restored: true };
    }
  }
  enable(confirm) {
    this.enabled = true;
    if (!confirm && this.current?.restored) this.current = null;
    if (confirm && !this.current?.restored) this.send(null, 'map-selection-confirm');
    this.flush();
  }
  async flush() {
    const pending = this.current;
    if (!pending || !this.enabled) return;
    const { layerId, feature } = pending;
    const entry = this.features.get(feature);
    const [configBlobOid, layerBlobOid] = await Promise.all([this.configOid, entry?.oid]);
    if (this.resume.blocked || this.current !== pending) return;
    const valid = configBlobOid && layerBlobOid && entry.layerId === layerId &&
      entry.featureId === String(feature.properties.id);
    const proof = valid ? { layerId, featureId: entry.featureId, configBlobOid, layerBlobOid } : null;
    if (pending.restored) {
      if (!proof || this.openFeature() !== feature) return this.clear();
      this.send(proof, 'map-selection-confirm');
    } else this.send(proof ?? RESELECT);
    pending.sent = true;
    pending.verified = !!proof;
  }
  send(selection, type = 'map-selection') {
    const { win, session, origin } = this.resume;
    win.parent.postMessage({ source: 'instafy-map', v: 1, type, payload: { session, selection } }, origin);
  }
}
