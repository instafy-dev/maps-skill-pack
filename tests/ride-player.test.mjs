import test from 'node:test';
import assert from 'node:assert/strict';
import { projectedHeading } from '../skills/interactive-map/starter/engine/course.mjs';
import { rideClock } from '../skills/interactive-map/starter/engine/ride-player.mjs';
import { projectedYaw, riderCourse } from '../skills/interactive-map/starter/engine/ride-camera.mjs';
import { createWalkProgress } from '../skills/interactive-map/starter/engine/walk-progress.mjs';

test('the projected wheelbase follows the road on both sides of a tilted landscape camera', () => {
  // Travel due north with the camera facing north. An offset road still points
  // towards the vanishing point. Reproject the bike with its own 32° elevation.
  for (const x of [-136, 0, 136]) {
    const map = { project: ([, lat]) => ({ x: x / (1 + lat), y: 600 / (1 + lat) }) };
    const yaw = projectedYaw(map, [11, 0], 0);
    const slope = Math.tan(yaw) / Math.sin(32 * Math.PI / 180);
    assert.ok(Math.abs(slope + x / 600) < 1e-8);
    for (const degrees of [30, 55, 65]) {
      const scale = Math.cos(degrees * Math.PI / 180);
      const group = projectedHeading(map, [11, 0], 0, map.project([11, 0]), scale);
      assert.ok(Math.abs(Math.tan(group) / scale - slope) < 1e-8);
    }
  }
});

test('visual steering follows a nearby matched segment but respects turns, detours and missing guidance', () => {
  const point = [11, 47];
  const path = [point, [11.000001, 47], [11, 47.0001]];
  assert.equal(riderCourse(point, 349, path), 0);
  assert.equal(riderCourse(point, 90, path), 90);
  assert.equal(riderCourse(point, 180, path), 180);
  assert.equal(riderCourse([11.001, 47], 350, path), 350);
  assert.equal(riderCourse(point, 350), 350);
  assert.equal(riderCourse(point, 350, path.slice(0, 2)), 350);
});

test('a run preview takes its speed from pace while a bicycle keeps the standard clock', () => {
  const path = createWalkProgress([[0, 0], [0, 3000 / 111195]], [], { navigation: true });
  assert.equal(Math.round(rideClock(path).duration), 40);
  assert.equal(Math.round(rideClock(path, 1000 / 360).duration), 72);
});

test('a preview slows down for a reversal and seeking to the same point gives the same camera', () => {
  const line = [[11, 47], [11, 47.003], [11, 47], [11.001, 47]];
  const p = createWalkProgress(line, [], { navigation: true });
  const clock = rideClock(p);
  assert.equal(clock.at(0).metres, 0);
  assert.equal(clock.at(clock.duration).metres, p.lengthM);
  assert.ok(clock.timeAt(343) - clock.timeAt(323) > 1.5);
  for (let m = 0; m < p.lengthM; m += 7) {
    assert.ok(Math.abs(clock.at(clock.timeAt(m)).metres - m) < .001);
  }
  let prev = clock.at(0);
  for (let t = 1 / 30; t <= clock.duration; t += 1 / 30) {
    const next = clock.at(t);
    const change = (next.bearing - prev.bearing + 540) % 360 - 180;
    assert.ok(Math.abs(change) <= 115 / 30 + .001);
    assert.ok(next.metres > prev.metres);
    prev = next;
  }
});
