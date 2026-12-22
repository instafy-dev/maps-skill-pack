import test from 'node:test';
import assert from 'node:assert/strict';
import { nextCue, turnGlyph } from '../skills/interactive-map/starter/engine/turn-panel.mjs';

const visit = { name: 'Coffee' };
const state = { along: 110, next: 1, distance: 18 };
const turn = distance => () => ({ index: 4, type: 'turn', modifier: 'left', distance });

test('an out-and-back stop precedes a later turn, even when the router omits a reversal', () => {
  const cue = nextCue(state, turn(46), visit);
  assert.equal(cue.instruction, 'Next stop');
  assert.equal(cue.street, visit.name);
  assert.equal(turnGlyph(cue), 'arrive');
  assert.equal(nextCue({ ...state, distance: 107 }, turn(135), visit), null);
  assert.equal(nextCue({ ...state, next: null }, turn(28)).index, 4);
});

test('rounding to whole metres never alternates a junction cue with its stop', () => {
  for (const metres of [17.6, 18, 18.4]) {
    assert.equal(nextCue(state, turn(metres), visit).index, 4);
  }
});

test('unmatched and off-route fixes never create a cue and reaching the finish supersedes any turn', () => {
  for (const fix of [null, {}, { ...state, offRoute: true }]) assert.equal(nextCue(fix, turn(3), visit), null);
  const end = nextCue({ ...state, arrived: true }, turn(3), visit, 'Station');
  assert.equal(end.instruction, 'Arrived');
  assert.equal(end.street, 'Station');
});
