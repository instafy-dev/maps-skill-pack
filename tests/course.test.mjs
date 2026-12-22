import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse } from '../skills/interactive-map/starter/engine/course.mjs';

const start = [11.39132, 47.26744], east = [11.39152, 47.26744];

test('the arrow follows actual travel through north, turns and pauses', () => {
  const update = createCourse();
  const fix = (heading, speed = 4, accuracy = 5) => ({ heading, speed, accuracy });
  assert.equal(update(start, fix(357), 0), 357);
  assert.equal(update(start, fix(2), 1000), 357);
  assert.equal(update(east, fix(90), 2000), 90);
  assert.equal(update(east, fix(270, 0), 3000), null);
  assert.equal(update(east, fix(190, 0.3), 4000), null);
  assert.equal(update(east, fix(120, 4, 80), 5000), null);
  assert.equal(update(east, fix(270), 6000), 270);
  assert.equal(createCourse()(start, { accuracy: 5 }, 7000), null);
});

test('missing heading waits for real movement and does not infer a course from a jump or old fix', () => {
  const update = createCourse(), gps = { accuracy: 5 };
  assert.equal(update(start, gps, 0), null);
  assert.equal(update([11.39140, 47.26744], gps, 2000), null);
  assert.equal(update(east, gps, 5000), 90);
  assert.equal(update(east, gps, 6000), 90);
  assert.equal(update(east, gps, 14000), null);
  assert.equal(update(start, gps, 28000), null);
  assert.equal(update(east, gps, 28100), null);
  assert.equal(update(start, gps, 32000), 270);
  assert.equal(update(start, { accuracy: null, heading: 123 }, 33000), null);
  assert.equal(update(east, gps, 36000), null);
});
