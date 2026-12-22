import test from 'node:test';
import assert from 'node:assert/strict';
import { routeManeuvers, createManeuvers } from '../skills/interactive-map/starter/engine/maneuvers.mjs';
import { routeMetres } from '../skills/interactive-map/starter/engine/walk-progress.mjs';

const start = [11.4, 47.26], fork = [11.402, 47.26], cafe = [11.402, 47.261], bridge = [11.404, 47.26];
const geometry = coordinates => ({ type: 'LineString', coordinates });
const step = (type, shape, modifier, name, extra = {}) => ({
  maneuver: { type, location: shape[0], modifier, ...extra }, name,
  geometry: geometry(shape), intersections: [{ bearings: [32, 180] }],
});
const arrive = p => step('arrive', [p, p]);
const route = {
  geometry: geometry([start, fork, cafe, fork, bridge]),
  legs: [
    { steps: [step('depart', [start, fork]), step('turn', [fork, cafe], 'left', ' Café   lane '), arrive(cafe)] },
    { steps: [step('depart', [cafe, fork]), step('turn', [fork, bridge], 'left', 'Bridge'), arrive(bridge)] },
  ],
};

test('a shared junction is indexed by travel order with no false finish or turn at a visit', () => {
  const line = route.geometry.coordinates, metres = routeMetres(line);
  const turns = routeManeuvers(route);
  assert.deepEqual(turns, [
    { index: 1, type: 'turn', modifier: 'left', street: 'Café lane' },
    { index: 3, type: 'turn', modifier: 'left', street: 'Bridge' },
    { index: 4, type: 'arrive', modifier: 'straight' },
  ]);
  const next = createManeuvers(line, turns);
  assert.deepEqual(next(metres[2]), { ...turns[1], at: metres[3], distance: metres[3] - metres[2], instruction: 'Turn left' });
  assert.equal(next(metres[3]).distance, 0);
  assert.equal(next(metres[3] + 1).type, 'arrive');
  assert.equal(next(metres[4]).distance, 0);
  assert.equal(next(metres[4] + 1), null);
  assert.equal(next(0).street, 'Café lane', 'seeking backwards works');
  for (const bad of [null, undefined, NaN, -1, Infinity]) assert.equal(next(bad), null);
});

test('a repeated point does not move a decision to a different visit', () => {
  const sample = structuredClone(route);
  sample.geometry.coordinates.splice(1, 0, fork);
  sample.geometry.coordinates.push(bridge);
  assert.deepEqual(routeManeuvers(sample).map(m => m.index), [1, 4, 6]);
  // An overview and locations without the per-step shapes are usable only if the occurrence is unique.
  for (const leg of sample.legs) for (const step of leg.steps) delete step.geometry;
  assert.deepEqual(routeManeuvers(sample).map(m => m.index), [1, 4, 6]);
  sample.legs = [{ steps: [sample.legs[0].steps[0], ...sample.legs[1].steps.slice(1)] }];
  assert.deepEqual(routeManeuvers(sample), [], 'a lone fork coordinate could be either pass');
});

test('OSRM directions are explicit and a change of street name alone never creates a turn', () => {
  const line = [start, fork, cafe, bridge];
  const legs = [{ steps: [
    step('depart', [start, fork]), step('new name', [fork, cafe], 'right', 'Road'),
    step('roundabout', [cafe, bridge], 'right', 'Ring', { exit: 3 }), arrive(bridge),
  ] }];
  const turns = routeManeuvers({ geometry: geometry(line), legs });
  assert.equal(turns.length, 2);
  const cue = createManeuvers(line, turns)(0);
  assert.equal(cue.instruction, 'Take exit 3');
  assert.equal(cue.exit, 3);
  assert.equal(cue.index, 2);
  assert.equal(cue.street, 'Ring');
  assert.ok(cue.distance > 250, 'distance follows both edges to the roundabout');
  for (const [type, modifier, text] of [
    ['roundabout', 'right', 'Enter the roundabout'], ['exit rotary', 'left', 'Exit the roundabout'],
    ['turn', 'uturn', 'Make a U-turn'], ['turn', 'slight right', 'Bear right'],
    ['end of road', 'sharp left', 'Turn sharply left'], ['fork', 'slight left', 'Keep left'],
    ['merge', 'left', 'Merge left'], ['off ramp', 'right', 'Take the ramp on the right'],
    ['continue', 'straight', 'Continue straight'],
  ]) {
    const turn = createManeuvers(line, [{ index: 1, type, modifier, street: '<img>' }])(0);
    assert.equal(turn.instruction, text);
    assert.equal(turn.street, '');
  }
});

test('missing, corrupt or detached instructions fall back to line-only guidance', () => {
  const line = route.geometry.coordinates, left = routeManeuvers(route)[0];
  for (const alter of [
    r => { delete r.legs; }, r => { r.legs[1].steps = []; },
    r => { r.legs[0].steps[1].maneuver.location = bridge; },
    r => { r.legs[0].steps[1].maneuver.modifier = 'north'; },
    r => { r.legs[0].steps[1].geometry = {}; },
    r => { r.legs[0].steps[1].geometry = geometry([fork, bridge]); },
    r => { r.legs[1].steps[0] = step('depart', [fork, bridge]); },
    r => { r.legs[1].steps[2].geometry = geometry([bridge, start]); },
    r => { r.geometry.coordinates.splice(1, 1); },
    r => { r.legs[0].steps[0].maneuver = null; },
    r => { r.legs[1].steps.pop(); },
  ]) {
    const copy = structuredClone(route);
    alter(copy);
    assert.deepEqual(routeManeuvers(copy), []);
  }
  for (const bad of [null, [], [null], ['left'], [left, left], [{ ...left, index: 10 }], [{ ...left, index: 1.5 }],
    [{ ...left, type: 'arrive' }], [{ ...left, type: 'roundabout', exit: 0 }], [{ ...left, modifier: 'unknown' }]]) {
    assert.equal(createManeuvers(line, bad)(0), null);
  }
  assert.equal(createManeuvers([], [left])(0), null);
});
