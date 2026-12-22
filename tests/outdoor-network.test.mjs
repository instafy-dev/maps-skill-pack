import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hitDistance, outdoorNetwork, outdoorSubtitle, outdoorTitle, sectionFeatures } from '../skills/interactive-map/starter/engine/outdoor-network.mjs';
import { sectionSamples } from '../skills/interactive-map/starter/engine/outdoor-card.mjs';

const first = [[11, 47], [11.001, 47], [11.002, 47]], second = [[11.3, 47], [11.4, 47]];
const route = (parts = [first, second]) => ({
  type: 'FeatureCollection', uw: { cmd: 'outdoor', bbox: [10, 46, 12, 48] },
  features: [{ type: 'Feature', properties: { kind: 'hiking', id: 'r1', name: 'Pilgrim trail', network: 'iwn', ref: 'W1' },
    geometry: { type: 'MultiLineString', coordinates: parts } }],
});

test('section profiles stop at gaps and bookmarks never redirect to a different section after clipping', () => {
  const sections = sectionFeatures(route());
  assert.equal(sections.size, 2);
  const [a, b] = [...sections.values()];
  assert.equal(outdoorTitle(a.properties), 'Pilgrim trail');
  assert.equal(outdoorSubtitle(a.properties), 'W1 · International hiking trail');
  assert.equal(a.properties.parts, 2);
  assert.equal(b.properties.section, 2);
  const { metres, points } = sectionSamples(a.geometry.coordinates);
  assert.ok(metres > 150 && metres < 154);
  assert.deepEqual(points[0], first[0]);
  assert.deepEqual(points.at(-1), first.at(-1));
  assert.ok(sectionSamples(b.geometry.coordinates).points.length <= 80);
  const key = a.properties.key;
  assert.ok(sectionFeatures(route()).has(key));
  assert.ok(!sectionFeatures(route([second, first])).has(key));
  assert.ok(!sectionFeatures(route([first.slice(1), second])).has(key));
});

test('tap distances follow the nearest rendered segment, including ends and separated tile fragments', () => {
  const map = { project: ([x, y]) => ({ x, y }) };
  const measure = (x, y) => hitDistance(map, { x, y }, { type: 'MultiLineString', coordinates: [
    [[0, 0], [10, 0]], [[20, 0], [20, 0], [20, 20]],
  ] });
  assert.equal(measure(5, 2), 2);
  assert.equal(measure(21, 4), 1);
  assert.equal(measure(15, 0), 5);
  assert.equal(measure(23, 24), 5);
});

test('invalid optional bounds never add a source and can be retried after failure', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    const fc = route();
    delete fc.uw.bbox;
    return { ok: true, json: async () => fc };
  });
  const states = [];
  let sources = 0;
  const network = outdoorNetwork({ config: { outdoor: { mode: 'hiking' } }, map: { addSource: () => sources++ } },
    state => states.push(state));
  network.apply(true);
  await network.loading;
  network.apply(false);
  network.apply(true);
  await network.loading;
  assert.equal(calls, 2);
  assert.equal(sources, 0);
  assert.deepEqual(states, ['loading', 'unavailable', 'loading', 'unavailable']);
  assert.deepEqual(network.hit({ x: 0, y: 0 }, []), []);
});
