import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedRoute, destinations, reroute, usableFix } from '../skills/interactive-map/starter/engine/reroute.mjs';

const here = [11.4, 47.26], stop = [11.403, 47.269], cafe = [11.39, 47.264], finish = [11.401, 47.261];

test('a routing request needs an accurate, recent fix including when the dialog remains open', () => {
  const fix = { point: here, accuracy: 5, timestamp: 100000 };
  assert.ok(usableFix(fix, 107999));
  assert.equal(usableFix(fix, 108000), false);
  assert.equal(usableFix(fix, 90000), false);
  assert.equal(usableFix(null), false);
  for (const extra of [{ point: [NaN, 0] }, { accuracy: null }, { accuracy: 55 }, { accuracy: -1 }, { timestamp: NaN }])
    assert.equal(usableFix({ ...fix, ...extra }, 100000), false);
});

test('rerouting keeps later visits in order, permits just the return and avoids duplicate open ends', () => {
  const visits = [stop, cafe];
  assert.deepEqual(destinations(visits, finish, 0), [stop, cafe, finish]);
  assert.deepEqual(destinations(visits, finish, 1), [cafe, finish]);
  assert.deepEqual(destinations(visits, finish, 2), [finish]);
  assert.deepEqual(destinations(visits, cafe, 0), [stop, cafe]);
  assert.deepEqual(destinations(visits, finish, 3), []);
  assert.deepEqual(destinations([stop, null], finish, 0), []);
  assert.deepEqual(visits, [stop, cafe]);
});

const points = [here, cafe, finish];
const mock = () => ({
  code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: points }, distance: 1875, duration: 806 }],
  waypoints: points.map((location) => ({ location, distance: 0 })),
});

test('missing, corrupt or distant routes cannot replace the current line', () => {
  assert.deepEqual(checkedRoute(mock(), points), { line: points, metres: 1875, minutes: 13 });
  for (const change of [
    d => { d.code = 'NoRoute'; }, d => d.waypoints.pop(), d => { d.waypoints[1].location = here; },
    d => { d.routes[0].geometry.coordinates = [here, [NaN, 0], finish]; },
    d => { d.routes[0].geometry.coordinates = [cafe, finish]; },
    d => { d.routes[0].duration = null; }, d => { d.routes[0].distance = 0; },
  ]) {
    const data = mock();
    change(data);
    assert.throws(() => checkedRoute(data, points));
  }
});

test('reroutes carry only the turns for the replacement geometry, or no turns if unavailable', () => {
  const data = mock();
  data.routes[0].legs = [{ steps: [
    { maneuver: { type: 'depart', location: here } },
    { maneuver: { type: 'turn', location: cafe, modifier: 'right' }, name: 'Riverside' },
    { maneuver: { type: 'arrive', location: finish } },
  ] }];
  assert.deepEqual(checkedRoute(data, points).maneuvers, [
    { index: 1, type: 'turn', modifier: 'right', street: 'Riverside' },
    { index: 2, type: 'arrive', modifier: 'straight' },
  ]);
  data.routes[0].legs[0].steps[1].maneuver.location = stop;
  const result = checkedRoute(data, points);
  assert.equal(result.maneuvers, undefined);
  assert.deepEqual(result.line, points);
});

test('requests exclude credentials, page URLs and caches, use the requested mode and do not retry an outage', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls++;
    assert.match(url, /^https:\/\/routing\.openstreetmap\.de\/routed-foot\/route\/v1\/foot\//);
    assert.equal(new URL(url).searchParams.get('steps'), 'true');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.referrerPolicy, 'no-referrer');
    assert.equal(opts.redirect, 'error');
    return { ok: false };
  });
  await assert.rejects(reroute('car', here, [finish]), /Invalid/);
  await assert.rejects(reroute('foot', here, [finish]), /unavailable/);
  await assert.rejects(reroute('foot', here, [finish]), /wait/);
  assert.equal(calls, 1);
});
