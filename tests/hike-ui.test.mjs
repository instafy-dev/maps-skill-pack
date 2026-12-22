import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hikeStats, profilePlot } from '../skills/interactive-map/starter/engine/hike-ui.mjs';

test('shortlist labels compare walking time and climb without assigning an absent grade', () => {
  const hike = { duration_min: 65, ascent_m: 220, distance_km: 5.1, difficulty: 'moderate' };
  assert.equal(hikeStats(hike, true), '1h05 · +220 m');
  assert.equal(hikeStats(hike), 'Moderate · 5.1 km · 1h 5m · 220 m ascent');
  assert.equal(hikeStats({ duration_min: 45, ascent_m: 0, difficulty: 'unknown' }), 'Difficulty unknown · 45 min · 0 m ascent');
  assert.equal(hikeStats({ duration_min: 120 }, true), '2h');
});

test('the profile plots the climb at its distance along the trail and labels the actual elevations', () => {
  const plot = profilePlot([[0, 710], [1, 770], [4, 720]]);
  assert.equal(plot.line, '0.00,55.00 75.00,3.00 300.00,46.33');
  assert.equal(plot.label, 'Elevation profile over 4 km, from 710 m to 720 m, low 710 m, high 770 m');
  const flat = profilePlot([[0, 840], [0.25, 840]]);
  assert.equal(flat.line, '0.00,29.00 300.00,29.00');
  for (const invalid of [undefined, [], [[0, 4]], [[0, 4], [0, 6]], [[0, 4], [1, NaN]], [[0, 4], [2, 6], [1, 5]]])
    assert.equal(profilePlot(invalid), null);
});
