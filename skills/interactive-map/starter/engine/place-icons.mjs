// Original 24-unit outlines shared by the map sprite and the sheet. No icon font or remote assets.
const paths = {
  hut: 'M2 12 12 3l10 9M5 10v11h14V10M10 21v-7h4v7m3-14V4h2v5',
  shelter: 'M2 10 12 3l10 7M5 9v12M19 9v12M7.5 16h9M9 16v4m6-4v4',
  spring: 'M12 2c-1 4-6 7-6 11a6 6 0 0 0 12 0c0-4-5-7-6-11ZM9 13c0 1.6 1.2 3 3 3M5 22h14',
  pin: 'M19.5 10c0 5.4-7.5 12-7.5 12S4.5 15.4 4.5 10a7.5 7.5 0 1 1 15 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  coffee: 'M3.5 8h14v3a7 7 0 0 1-14 0ZM17.5 8.5H19a3 3 0 0 1 0 6h-2M4.5 21h13M8 5V2.5M13 5V2.5',
  bridge: 'M2 9h20M3 6v3m4.5-3v3M12 6v3m4.5-3v3M21 6v3M3 16v-7m18 7v-7M6 16a6 6 0 0 1 12 0M3 19q2.25-2 4.5 0t4.5 0 4.5 0 4.5 0',
  camera: 'M3 9a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  train: 'M5 14V6q0-3.5 7-3.5T19 6v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3ZM5 11h14M5 6h14M8 14h1m6 0h1M9 17l-3 4m9-4 3 4M8 20h8',
  bike: 'M8.5 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm14 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5 16l4-7h7l-4.5 7H5m6.5 0L8 6.5H6m13 9.5L15 4.5h-3',
  walk: 'M16.5 4a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 1 1 3.6 0ZM5 12l2-4 6-1-2 7 5 3 1 5M13 7l3 5h4M10 17l-2 4H4',
  run: 'M18 4a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 1 1 3.6 0ZM5 10l3-4 6 1-4 6 5 2 2 6M14 7l3 4 4-2M9 16l-3 2-4-3',
  hike: 'M16 4a1.8 1.8 0 1 1-3.6 0A1.8 1.8 0 0 1 16 4ZM6 13l1.5-6 3.5.5-1.6 6ZM11 7.5h2l3 4h4M13 8l-2 6 4 3v5M9 16l-2 5H4M20 8l-2 14',
  ski: 'M17.5 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM3 8l9-1 4 5h5M12 7l-4 5 5 2-4 4M2 16l16 5q2 1 4-1M2 5l9 5',
  snowboard: 'M14 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM3 9l8-2 4 4h6M11 7l-2 6 5 1-2 4M9 13l-3 3v3M2 18q0 3 4 3l12-2q3-.5 4-4',
  car: 'M3 12l2.5-6A2 2 0 0 1 7.4 5h9.2a2 2 0 0 1 1.9 1L21 12v5H3ZM4 11h16M6 14h2m8 0h2M5 17v2m14-2v2',
  museum: 'M2.5 8 12 3l9.5 5H2.5ZM5 11v6m4.5-6v6m5-6v6m4.5-6v6M3 20h18',
  landmark: 'M3 20h18M5 20V10l7-7 7 7v10M9 20v-5a3 3 0 0 1 6 0v5M12 8.5V9',
  market: 'M3.5 12v8h17v-8M2 9l2-5h16l2 5a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0ZM9.5 20v-5h5v5',
  city: 'M3 21V9h7V3h8v9h3v9H3ZM10 9v12m5 0v-9h3M6.5 13v1m0 3v1M14 7v1',
  park: 'M12 21v-9m-3 2 3 3m0-2 3-3M8 18a5.5 5.5 0 0 1-2.5-10 6.5 6.5 0 0 1 13 0A5.5 5.5 0 0 1 16 18',
  bed: 'M2 20V5m0 11h20v4M2 9h4a3 3 0 0 1 3 3v4m3 0V9h6a4 4 0 0 1 4 4v3',
  food: 'M4 3v5a3 3 0 0 0 6 0V3M7 3v18m12 0V3q-5 1-5 10h5',
  bar: 'M3 4h18l-9 10ZM8 9h8m-4 5v6m-4 0h8',
  view: 'M2 12q10-15 20 0-10 15-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
};

const symbols = new Map([
  ['📍', 'pin'], ['📷', 'camera'], ['📸', 'camera'], ['☕', 'coffee'], ['🌉', 'bridge'], ['🚉', 'train'], ['🚆', 'train'], ['🚇', 'train'],
  ['🚲', 'bike'], ['🚶', 'walk'], ['🏃', 'run'], ['🚗', 'car'], ['🏛', 'museum'], ['🎡', 'landmark'], ['🛐', 'landmark'],
  ['🏮', 'market'], ['🏪', 'market'], ['🛒', 'market'], ['🏙', 'city'], ['🌳', 'park'], ['🌷', 'park'],
  ['🏨', 'bed'], ['🛏', 'bed'], ['🍜', 'food'], ['🍽', 'food'], ['🍔', 'food'], ['🍸', 'bar'], ['🔭', 'view'],
]);

// Some sources only identify a kind or attach a generic pin.
const kinds = new Map([
  ['bridge', 'bridge'], ['market', 'market'], ['marketplace', 'market'], ['cafe', 'coffee'], ['coffee', 'coffee'],
  ['station', 'train'], ['train_station', 'train'], ['museum', 'museum'], ['place_of_worship', 'landmark'],
  ['attraction', 'landmark'], ['park', 'park'], ['hotel', 'bed'], ['restaurant', 'food'], ['bike_share', 'bike'],
]);

export function placePath(name) {
  return typeof name === 'string' && Object.hasOwn(paths, name) ? paths[name] : null;
}

// Keep the source emoji for export, custom symbols and the neutral theme. Only use known geometry.
export function placeIcon(theme, p, layerEmoji) {
  if (theme !== 'instafy' || layerEmoji) return null;
  if (placePath(p.place_icon)) return p.place_icon;
  const glyph = String(p.emoji || '').replace(/\uFE0F/g, '');
  if ((!glyph || glyph === '📍') && kinds.has(p.kind)) return kinds.get(p.kind);
  return symbols.get(glyph) || null;
}
