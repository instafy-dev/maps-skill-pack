import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outdoorData } from '../skills/interactive-map/scripts/lib/outdoor-data.mjs';

const bbox = [11, 47, 11.01, 47.01];
const point = (lon, lat = 47.005) => ({ lon, lat });
const a = point(11.001), b = point(11.002, 47.006), c = point(11.003), d = point(11.004);
const coords = ({ lon, lat }) => [lon, lat];
const way = (ref, geometry, tags, role = '') => ({ type: 'way', ref, role, geometry, tags });
const relation = (id, members, tags) => ({ type: 'relation', id, tags: { type: 'route', route: 'hiking', ...tags }, members });
const poi = (id, tags, at = a) => ({ type: 'node', id, tags, ...at });
const convert = (...elements) => outdoorData(elements, bbox).features;

test('joins shared endpoints in either direction and preserves only sourced identifiers and way colours', () => {
  const members = [way(10, [a, b]), { type: 'node', ref: 50, role: 'guidepost' }, way(11, [c, b])];
  const [route, bike, plain] = convert(
    relation(1, members, { route: 'foot', name: 'Waldweg', ref: '14 A', network: 'rwn',
      'osmc:symbol': 'blue:white:red_bar:14:black', website: 'untrusted' }),
    relation(2, members, { route: 'mtb', colour: '#AbC', 'osmc:symbol': 'red:yellow' }),
    relation(3, members, { route: 'bicycle', colour: 'toString', 'osmc:symbol': ':blue:white_bar' }));
  assert.deepEqual(route.geometry, { type: 'LineString', coordinates: [a, b, c].map(coords) });
  assert.deepEqual(route.properties, { id: 'r1', name: 'Waldweg', kind: 'hiking', network: 'rwn', ref: '14 A',
    color: '#0000ff', source_url: 'https://www.openstreetmap.org/relation/1' });
  assert.equal(bike.properties.color, '#aabbcc');
  assert.equal(bike.properties.kind, 'cycling');
  assert.equal(bike.properties.mtb, true);
  assert.equal(plain.properties.color, undefined);
});

test('accepts separate way geometry, filters access by mode and does not invent a connection through a restricted section', () => {
  const members = [way(10), way(11), way(12)];
  const [walk, ride] = convert(relation(1, members), relation(2, members, { route: 'bicycle' }),
    { type: 'way', id: 11, geometry: [b, c], tags: { foot: 'no', bicycle: 'yes' } },
    { type: 'way', id: 10, geometry: [a, b] }, { type: 'way', id: 12, geometry: [c, d] });
  assert.equal(walk.properties.partial, true);
  assert.deepEqual(walk.geometry, { type: 'MultiLineString', coordinates: [[a, b], [c, d]].map(line => line.map(coords)) });
  assert.equal(ride.geometry.type, 'LineString');
  assert.equal(ride.properties.partial, undefined);
  assert.equal(convert(relation(1, [way(10, [a, b], { access: 'private' })])).length, 0);
});

test('a superroute retains its own name, splits at missing members and cannot cycle', () => {
  const link = ref => ({ type: 'relation', ref });
  const result = convert(
    relation(1, [link(2), link(99), link(3), link(1)], { type: 'superroute', network: 'iwn', name: 'Long trail' }),
    relation(2, [way(10, [a, b])]), relation(3, [way(11, [c, d])]));
  assert.equal(result.length, 3);
  assert.equal(result[0].properties.name, 'Long trail');
  assert.equal(result[0].properties.partial, true);
  assert.equal(result[0].geometry.coordinates.length, 2);
  assert.equal(result[0].geometry.type, 'MultiLineString');
  assert.equal(result[1].properties.partial, undefined);
});

test('clips edges at the box and never bridges missing points or joins a signed alternative as the return', () => {
  const [clipped, broken, branch, crossing] = convert(
    relation(1, [way(1, [a, point(10.99), point(10.99, 47.007), point(11.002, 47.007)])]),
    relation(2, [way(1, [a, b, null, c, d, { lon: Infinity, lat: 47 }])]),
    relation(3, [way(1, [a, b, c]), way(2, [c, a], {}, 'alternative')]),
    relation(4, [way(1, [point(10.99), point(11.02)])]));
  assert.deepEqual(clipped.geometry.coordinates, [[coords(a), [11, 47.005]], [[11, 47.007], [11.002, 47.007]]]);
  assert.deepEqual(broken.geometry.coordinates, [[coords(a), coords(b)], [coords(c), coords(d)]]);
  assert.equal(branch.geometry.type, 'MultiLineString');
  assert.deepEqual(crossing.geometry.coordinates, [[11, 47.005], [11.01, 47.005]]);
  for (const f of [clipped, broken, branch, crossing]) assert.equal(f.properties.partial, true);
});

test('keeps mapped huts, viewpoints, springs and shelters, excluding transport platforms, changing rooms and private sites', () => {
  const shelter = { amenity: 'shelter' };
  const fc = outdoorData([
    poi(1, { tourism: 'alpine_hut', ele: '1260 m' }), poi(2, { tourism: 'viewpoint' }),
    poi(3, { natural: 'spring', ele: '10000', drinking_water: 'yes' }),
    { type: 'way', id: 1, center: b, tags: { ...shelter, shelter_type: 'basic_hut' } },
    poi(4, { ...shelter, shelter_type: 'public_transport' }), poi(5, { ...shelter, building: 'train_station' }),
    poi(6, { ...shelter, shelter_type: 'changing_rooms' }), poi(7, { ...shelter, access: 'private' }),
    poi(8, { tourism: 'wilderness_hut' }, point(10.999)), poi(1, { tourism: 'alpine_hut' }),
  ], bbox);
  assert.equal(fc.type, 'FeatureCollection');
  assert.deepEqual(fc.features.map(f => f.properties.kind), ['hut', 'viewpoint', 'spring', 'shelter']);
  assert.equal(fc.features[0].properties.ele, 1260);
  assert.equal(fc.features[2].properties.ele, undefined);
  assert.equal(fc.features[2].properties.drinking_water, undefined);
  assert.equal(fc.features[3].properties.source_url, 'https://www.openstreetmap.org/way/1');
  assert.deepEqual(fc.features[3].geometry.coordinates, coords(b));
});

test('ignores malformed ids, unsafe metadata, empty tracks and proposed routes', () => {
  const members = [way(1, [a, b])];
  const result = convert(null, {}, poi(-1, { tourism: 'viewpoint' }), relation('1', members),
    relation(1, [way(1, [a, a, a])]), relation(2, members, { route: 'rail' }),
    relation(3, members, { state: 'proposed' }), relation(4, members, { name: '<img>', ref: {}, network: 9, color: 'url()' }));
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].properties, { id: 'r4', kind: 'hiking', source_url: 'https://www.openstreetmap.org/relation/4' });
  assert.throws(() => outdoorData([], [11, 47, 10, 48]), /bounds/);
  assert.throws(() => outdoorData(null, bbox), /Overpass/);
});
