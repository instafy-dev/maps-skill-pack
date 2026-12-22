import test from 'node:test';
import assert from 'node:assert/strict';
import { atTrackEnd, createWalkProgress, routeMetres } from '../skills/interactive-map/starter/engine/walk-progress.mjs';

const p = (east, north = 0) => [east / 111195, north / 111195];
const line = [p(0), p(100), p(100, 100), p(0, 100), p(0)];
const stops = [line[1], line[2]];

test('a shared trailhead only counts at the end of the last leg with a precise fix', () => {
  assert.equal(atTrackEnd(400, 0, 5, 0), false);
  assert.equal(atTrackEnd(400, 395, 18, 5), false);
  assert.equal(atTrackEnd(400, 400, 5, 16), false);
  assert.equal(atTrackEnd(400, 395, 5, 5), true);
  assert.equal(atTrackEnd(20, 10, 5, 10), false);
});

test('a hiking watch needs reliable movement to rejoin a trail after signal loss', () => {
  const track = createWalkProgress([p(0), p(800)], [], { trail: true });
  assert.equal(track.at, undefined, 'matching a trail does not enable street navigation');
  assert.equal(track(p(0), 5).along, 0);
  track.reset(true);
  assert.equal(track(p(40), 5).along, 40, 'a brief interruption on a unique trail can bridge a short step');
  assert.equal(track(p(240), 5), null);
  track.reset();
  assert.equal(track(p(260), 5), null);
  assert.equal(track(p(264), 6), null);
  assert.equal(track(p(280), 5).along, 280);
  assert.equal(track(p(270), 5).along, 270, 'a walker can double back');
  assert.deepEqual(track(p(300, 70), 5), { offRoute: true });
  assert.equal(track(p(320), 5).along, 320, 'a short detour can still rejoin the known leg');
  assert.equal(track(p(340), 21), null);
  assert.equal(track(p(360), 5), null);
  assert.equal(track(p(380), 5).along, 380);
});

test('a hiker can rejoin at walking pace despite a transient GPS error before each fix', () => {
  const track = createWalkProgress([p(0), p(800)], [], { trail: true });
  assert.equal(track(p(0), 5).along, 0);
  track.reset(); // The first position expired during a long outage.
  for (let x = 250; x < 310; x++) {
    track.reset(true);
    const fix = track(p(x), 5);
    if (x <= 260) assert.equal(fix, null, 'movement must clear both accuracy circles');
    else assert.equal(Math.round(fix?.along), x);
  }
});

test('a pending trail match cannot bridge expiry, poor accuracy, a detour or a crossing', () => {
  const path = [p(0), p(800), p(800, 200), p(270, 200), p(270, -200)];
  for (const interrupt of [
    track => track.reset(),
    track => assert.equal(track(p(260), 21), null),
    track => assert.equal(track(p(220, -60), 5)?.offRoute, true),
    track => assert.equal(track(p(270), 5), null),
  ]) {
    const track = createWalkProgress(path, [], { trail: true });
    assert.equal(track(p(250), 5), null);
    track.reset(true);
    interrupt(track);
    track.reset(true);
    assert.equal(track(p(290), 5), null, 'the first good fix must start a new candidate');
    track.reset(true);
    assert.equal(Math.round(track(p(305), 5)?.along), 305);
  }
});

test('a hiking watch must re-establish direction on a shared out-and-back trail', () => {
  const track = createWalkProgress([p(0), p(500), p(0)], [], { trail: true });
  assert.equal(track(p(0), 5).along, 0);
  assert.equal(track(p(100), 5).along, 100);
  track.reset(true);
  assert.equal(track(p(100), 5), null);
  assert.equal(track(p(80), 5), null);
  assert.equal(track(p(60), 5).along, 940);
});

test('a loop keeps ordered visits through jitter, a deviation and recovery', () => {
  const update = createWalkProgress(line, stops);
  assert.deepEqual(update(p(0), 6), { offRoute: false, next: 0, distance: 100 });
  for (let i = 0; i < 200; i++) assert.equal(update(p(i % 5, i % 3), 7)?.next, 0);
  assert.deepEqual(update(p(-48), 8), { offRoute: true, next: 0, distance: 148 });
  assert.equal(update(p(-48), 26).offRoute, false);
  assert.equal(update(p(25, -24), 6).offRoute, false);
  assert.equal(update(p(50), 8).distance, 50);
  assert.deepEqual(update(p(100), 8), { offRoute: false, next: 1, distance: 100 });
  assert.deepEqual(update(p(100, 100), 8), { offRoute: false, next: null, distance: null });
});

test('a building set back from the street can be approached at the route entrance', () => {
  const update = createWalkProgress([p(0), p(200)], [p(90, 38)]);
  assert.equal(update(p(0), 5).distance, 98);
  assert.equal(update(p(45), 5).next, 0);
  assert.equal(update(p(90), 5).next, null);
});

test('a close parallel street cannot advance a visit on the return leg', () => {
  const update = createWalkProgress([p(0), p(100), p(100, 12), p(0, 12)], [p(50, 12)]);
  for (const point of [p(0), p(50), p(100), p(100, 12)]) assert.equal(update(point, 5).next, 0);
  assert.equal(update(p(50, 12), 5).next, null);
});

test('mid-route starts, unreliable fixes and missed visits do not infer completion', () => {
  const update = createWalkProgress(line, stops);
  assert.equal(update(p(100, 100), 5), null);
  assert.equal(update(p(0, 25), 5), null, 'on the last leg, close to the start');
  assert.equal(update(p(25), 5).next, 0);
  assert.equal(update(p(26), 5).next, 0);
  for (const accuracy of [NaN, undefined, -1, 51]) assert.equal(update(p(100), accuracy), null);
  assert.equal(update(p(NaN), 6), null);
  assert.equal(update(p(60), 5).next, 0);
  assert.equal(update(p(100, 40), 5), null);
  assert.equal(update(p(70), 5).next, 0);
});

test('ambiguous visits and invalid geometry give no advice', () => {
  for (const [path, visits] of [
    [[p(0), p(100), p(0)], [p(50)]],
    [line, [p(50), p(70)]],
    [line, [...stops].reverse()], [line, [p(500)]], [line, [null]],
    [[], []], [[p(0), p(0)], []], [[null, p(1)], []],
  ]) assert.equal(createWalkProgress(path, visits)(p(0), 5), null);
});

test('without visits, route deviation works even at mid-route', () => {
  const update = createWalkProgress([p(0), p(0), p(500)], []);
  assert.deepEqual(update(p(240, 26), 6), { offRoute: false, next: null, distance: null });
  assert.equal(update(p(240, 48), 8).offRoute, true);
  assert.equal(update(p(240, 48), 30).offRoute, false);
});

test('leaving a stop along the same street keeps progress on the return leg', () => {
  // Riders double back along a spur before joining a different street to reach the next stop.
  const path = [p(0), p(100), p(0), p(0, 100), p(0, 160)];
  for (const step of [4, 16, 30]) {
    const update = createWalkProgress(path, [path[1], path[3]]);
    for (let at = 0; at <= 270; at += step) {
      const point = at < 200 ? p(100 - Math.abs(100 - at)) : p(0, at - 200);
      assert.equal(update(point, 7)?.next, at < 85 ? 0 : 1, `step ${step} at ${at} m`);
    }
    assert.equal(update(path[4], 7), null, 'skipping the next stop does not finish the ride');
    assert.equal(update(path[3], 7).next, null);
  }
});

test('an unmarked turnaround matches the next stretch of the same road', () => {
  const update = createWalkProgress([p(0), p(100), p(0), p(0, 100)], [p(0, 100)]);
  for (const x of [0, 40, 80, 100, 92, 80, 60, 40, 20, 0]) assert.equal(update(p(x), 6)?.next, 0);
  assert.equal(update(p(0, 30), 6)?.next, 0);
  assert.equal(update(p(0, 100), 6).next, null);
});

test('a short bend between fixes is allowed but cannot bypass a missed visit', () => {
  const path = [p(0), p(64), p(64, 11.5), p(73, 11.5), p(73), p(140)];
  const update = createWalkProgress(path, [path[5]]);
  for (const x of [0, 32, 64, 73, 105]) assert.equal(update(p(x), 6)?.next, 0, `at ${x} m`);
  assert.equal(update(path[5], 6).next, null);
  const withVisit = createWalkProgress(path, [p(68.5, 11.5), path[5]]);
  for (const x of [0, 32, 64]) assert.equal(withVisit(p(x), 6).next, 0);
  assert.equal(withVisit(p(73), 6), null, 'the visit in the bend was missed');
});

test('the highlight follows the matched leg, stops at a reversal and distinguishes the finish', () => {
  const update = createWalkProgress([p(0), p(100), p(100), p(0), p(0, 100)]);
  const view = (x, y, metres) => {
    const { along } = update(p(x, y), 5, true);
    const { points, continues } = update.ahead(along, metres);
    return { points: points.map(pair => pair.map(n => Math.round(n * 111195))), continues };
  };
  assert.equal(update.ahead(undefined, 100), null);
  assert.deepEqual(view(0, 0, 55), { points: [[0, 0], [55, 0]], continues: true });
  assert.deepEqual(view(60, 0, 130), { points: [[60, 0], [100, 0]], continues: true });
  view(100, 0, 40);
  assert.deepEqual(view(60, 0, 100), { points: [[60, 0], [0, 0], [0, 40]], continues: true });
  view(0, 0, 40);
  assert.deepEqual(view(0, 48, 80), { points: [[0, 48], [0, 100]], continues: false });
  assert.equal(update.ahead(300, 100), null);
});

const navigation = (path, visits) => createWalkProgress(path, visits, { navigation: true });
function expectMatch(track, m, fix = track.at(m).point, accuracy = 5) {
  const state = track(fix, accuracy), expected = track.at(m);
  assert.ok(Math.abs(state?.along - m) < 1e-6, `expected ${m} m, got ${state?.along}`);
  assert.ok(expected.point.every((v, i) => Math.abs(v - state.point[i]) < 1e-10));
  assert.deepEqual([state.next, state.distance, state.remaining], [expected.next, expected.distance, expected.remaining]);
}

test('preview seeks and GPS share metres, stop order and the finish without changing each other', () => {
  const path = [p(0), p(100), p(100), p(100, 100), p(0, 100), p(0)];
  const track = navigation(path, [p(105, 50), p(50, 100)]);
  assert.deepEqual(routeMetres(path), [0, 100, 100, 200, 300, 400]);
  assert.deepEqual(track.stopsM, [150, 250]);
  assert.equal(track.lengthM, 400);
  assert.equal(track.at(NaN), null);
  assert.equal(track.at(-10).along, 0);
  assert.deepEqual(track(p(0), 5), track.at(0));
  assert.deepEqual(track.at(125), { offRoute: false, point: p(100, 25), along: 125,
    next: 0, distance: 25, remaining: 275, arrived: false });
  assert.equal(track.at(150).next, 1);
  assert.equal(track.at(249).next, 1);
  assert.equal(track.at(250).next, null);
  assert.equal(track.at(250).distance, 150);
  assert.equal(track.at(399).arrived, false);
  assert.deepEqual(track.at(500), { offRoute: false, point: p(0), along: 400,
    next: null, distance: 0, remaining: 0, arrived: true });
  assert.deepEqual(track(p(50, 3), 5), track.at(50), 'a seek to the end left the watch on the first leg');
  for (const m of [100, 150, 200, 250, 300, 350]) assert.deepEqual(track(track.at(m).point, 5), track.at(m));
  assert.equal(track(p(1, 7), 5).arrived, true);
  for (const invalid of [[], [p(1), p(1)], [p(1), null]]) assert.equal(routeMetres(invalid), null);
});

test('a mid-route start needs forward motion beyond both error circles, including after a GPS gap', () => {
  const track = navigation([p(0), p(800)], [p(100), p(320), p(600)]);
  assert.equal(track(p(200), 9), null);
  for (const x of [198, 208, 199, 215]) assert.equal(track(p(x), 9), null);
  expectMatch(track, 220, p(220), 9);
  assert.equal(track(p(430), 5), null, 'the first distant fix could be a GPS jump');
  assert.equal(track(p(410), 5), null, 'backwards movement cannot confirm a join');
  expectMatch(track, 440);
  assert.equal(track(p(460), 26), null);
  assert.equal(track(p(480), 5), null);
  expectMatch(track, 510);
  assert.deepEqual(track(p(540, 80), 5), { offRoute: true });
  assert.equal(track(p(660), 5), null);
  expectMatch(track, 680);
  assert.equal(track(p(685), 5).distance, 115);
});

test('a shared street needs continuity to tell departure from arrival', () => {
  const path = [p(0), p(100), p(100, 100), p(200, 100), p(200), p(100), p(0)];
  const track = navigation(path);
  assert.deepEqual(track(p(0, 70), 8), { offRoute: true }, 'a detour is visible from the first fix');
  assert.equal(track(p(30), 5), null, 'on a shared street away from the trailhead');
  assert.equal(track(p(0), 5), null, 'arriving at the origin alone does not establish a departure');
  assert.equal(track.canChooseLeg, true);
  for (const m of [30, 70, 100, 180, 230, 300, 370, 440, 500, 560]) {
    expectMatch(track, m);
    assert.equal(track.canChooseLeg, false);
  }
  track.reset();
  for (const x of [30, 12, 0, 5, 15, 50]) assert.equal(track(p(x), 5), null, 'both passes fit after a gap');
  assert.equal(track(p(100, 40), 5), null);
  expectMatch(track, 165);
  const returning = navigation(path);
  assert.equal(returning(p(180), 5), null);
  for (const m of [450, 480, 520, 560, 590]) {
    const state = returning(returning.at(m).point, 5);
    assert.equal(state.arrived, m === 590);
  }
});

test('a shared loop entrance can be resolved locally or by movement, including a jog across the street', () => {
  const path = [p(0), p(4), p(4, 10), p(4, 130), p(104, 130), p(104, 60), p(4, 60),
    p(4, 10), p(8, 10), p(8), p(4), p(0)];
  const watch = () => navigation(path, [p(104, 130)]);
  for (const leg of ['leaving', 'returning']) {
    const track = watch();
    for (const x of [8, 3, 0, 4, 2, 0, 0]) {
      assert.equal(track(p(x), 5), null);
      assert.equal(track.canChooseLeg, true, 'the choice stays available through stationary fixes');
    }
    const state = track(p(0), 5, true, undefined, leg);
    assert.deepEqual(state, track.at(leg === 'leaving' ? 0 : track.lengthM));
    assert.equal(track.canChooseLeg, false);
    assert.deepEqual(track(p(0), 5), state);
  }
  const outgoing = watch();
  for (const point of [p(0), p(4), p(4, 6)]) assert.equal(outgoing(point, 5), null);
  expectMatch(outgoing, 19);
  const arriving = watch();
  for (const point of [p(4, 30), p(4, 15), p(4, 10)]) assert.equal(arriving(point, 5), null);
  assert.equal(arriving(p(3), 5).arrived, true);
  assert.equal(arriving.canChooseLeg, false);
  const handoff = watch();
  assert.equal(handoff(p(3), 5, true, handoff.lengthM - 8).arrived, true, 'a verified return resolves the ambiguity');
  assert.equal(handoff.canChooseLeg, false);
});

test('a leg choice requires a current, precise fix on just the two shared approaches', () => {
  const track = navigation([p(0), p(200), p(0)]);
  assert.equal(track(p(0), 5), null);
  track.reset();
  assert.equal(track.canChooseLeg, false);
  for (const [point, accuracy] of [[p(0), 15], [p(30), 5], [p(0), 25]]) {
    assert.equal(track(point, accuracy, true, undefined, 'returning'), null);
    assert.equal(track.canChooseLeg, false);
  }
  const three = navigation([p(0), p(200), p(0), p(100), p(0)]);
  assert.equal(three(p(3), 5, true, undefined, 'leaving'), null);
  assert.equal(three.canChooseLeg, false);
});

test('a new watch can join either direction of a retraced street after sustained movement', () => {
  const path = [p(0), p(40), p(60), p(80), p(200), p(80), p(60), p(40), p(0)];
  for (const direction of [1, -1]) {
    const watch = navigation(path);
    for (const x of [70, 71, 68, 70 + 15 * direction]) assert.equal(watch(p(x), 5), null);
    const joined = watch(p(70 + 30 * direction), 5);
    assert.equal(Math.round(joined.along), direction === 1 ? 100 : 360);
    if (direction === -1) assert.equal(watch(p(7), 5).arrived, true);
  }
  const returning = navigation(path);
  for (const x of [36, 21, 16, 12]) assert.equal(returning(p(x), 5), null);
  assert.equal(returning(p(7), 5).arrived, true);
  const tooShort = navigation(path);
  for (const x of [16, 11, 6, 1, 0]) assert.equal(tooShort(p(x), 5), null, 'do not restart at the finish');
});

test('cold starts never use a repeated direction, a third pass or a broken movement history', () => {
  for (const path of [
    [p(0), p(200), p(200, 100), p(0, 100), p(0), p(200)],
    [p(0), p(200), p(0), p(200)],
    [p(0), p(200), p(200, 4), p(0, 4)],
  ]) {
    const watch = navigation(path);
    for (const x of [50, 65, 80, 95]) assert.equal(watch(p(x), 5), null);
  }
  const watch = navigation([p(0), p(500), p(0)]);
  for (const x of [50, 65, 50, 65, 250, 265]) assert.equal(watch(p(x), 5), null);
  assert.equal(watch(p(280), 25), null);
  for (const x of [295, 310]) assert.equal(watch(p(x), 5), null);
  watch.reset();
  assert.equal(watch(p(325), 5), null);
});

test('a shared street handoff still needs one good GPS match close to the verified leg', () => {
  const path = [p(0), p(100), p(100, 100), p(200, 100), p(200), p(100), p(0)];
  const join = (at, point = p(55), accuracy = 5) => navigation(path)(point, accuracy, true, at);
  assert.equal(Math.round(join(50).along), 55);
  assert.equal(Math.round(join(550).along), 545, 'returning along the same street');
  assert.equal(join(15), null, 'the GPS jump is too far');
  assert.equal(join(50, p(55), 25), null, 'weak fix');
  assert.deepEqual(join(50, p(55, 60)), { offRoute: true });
  const reversal = navigation([p(0), p(100), p(0)]);
  assert.equal(reversal(p(85), 5, true, 100), null, 'two passes still fit near the reversal');
});

test('a crossing or close parallel return cannot establish a mid-route match', () => {
  const cross = navigation([p(-100), p(100), p(100, 100), p(0, 100), p(0, -100)]);
  assert.equal(cross(p(-25), 6), null);
  assert.equal(cross(p(0), 6), null);
  assert.equal(cross(p(0, -18), 6), null);
  assert.deepEqual(cross(p(0, -42), 6), cross.at(542));
  const parallel = navigation([p(0), p(300), p(300, 10), p(0, 10)]);
  for (const x of [50, 75, 100, 125]) assert.equal(parallel(p(x, 4), 8), null);
  assert.equal(parallel(p(0), 4).arrived, false);
  assert.equal(parallel(p(65), 4).along, 65);
  assert.equal(parallel(p(87, 8), 8).along, 87, 'prior movement disambiguates a noisy fix');
});
