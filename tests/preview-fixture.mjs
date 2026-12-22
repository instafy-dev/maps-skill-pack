// Two small sites for preview tests. Build from the pack under test, with no external tiles or demo checkout.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const starter = fileURLToPath(new URL('../skills/interactive-map/starter/', import.meta.url));
const layer = (id, names) => ({
  id, title: id, type: 'points',
  data: { type: 'FeatureCollection', features: names.map((name, i) => ({
    type: 'Feature', properties: { id: id + i, name, walk_min_mrt: 3 + i },
    geometry: { type: 'Point', coordinates: [121.54 + i * .006, id === 'mrt' ? 25.043 : 25.047] },
  })) },
});

export function previewSite(tmp, name, days = 1) {
  const dir = path.join(tmp, name);
  fs.cpSync(starter, dir, { recursive: true });
  const file = path.join(dir, 'map.config.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config.title = name;
  config.view = { center: [121.545, 25.045], zoom: 14 };
  if (name === 'stay') {
    config.layers = [layer('hotels', ['North Inn', 'West Inn']), layer('mrt', ['Station'])];
    config.question = { kind: 'find-place', ask: 'Which hotel?', options: { layer: 'hotels' },
      criteria: [{ key: 'walk_min_mrt', weight: 1 }], lenses: [{ id: 'night', label: 'Night', weights: { walk_min_mrt: 2 } }] };
  } else {
    config.layers = [layer('cafes', ['Courtyard', 'Roastery'])];
    config.compare = { layer: 'cafes', metrics: [{ key: 'walk_min_mrt' }] };
    config.plan = { days: Array.from({ length: days }, (_, i) => ({ title: 'Day ' + (i + 1),
      items: config.layers[0].data.features.map(({ properties }) => ({ text: properties.name, ref: { layer: 'cafes', id: properties.id } })) })) };
  }
  fs.writeFileSync(file, JSON.stringify(config));
  return dir;
}
