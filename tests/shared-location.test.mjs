import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HostLink, ACTIVITIES } from '../skills/interactive-map/starter/engine/host.js';
import { readPositions, memberProgress, detail, move, poseAt, stepProgress } from '../skills/interactive-map/starter/engine/shared-fixes.mjs';
import { avatar } from '../skills/interactive-map/starter/engine/avatars.mjs';

const position = {
  id: 'one', name: 'Alex', latitude: 47.26, longitude: 11.39, activity: 'ski', ageMs: 200, accuracy: 5,
};

test('only the parent bound by layout can supply a private snapshot, with no request or position echo', () => {
  const parent = {}, acks = [], received = [], stashed = [];
  const win = { parent, document: { documentElement: { dataset: {}, style: { setProperty() {} } } },
    sessionStorage: { setItem(_, value) { stashed.push(value); } }, addEventListener() {} };
  const link = new HostLink({ win, onSharedLocation: p => received.push(p), emit: (type, payload) => {
    assert.equal(type, 'layout-ack');
    acks.push(payload);
  } }).start();
  const payload = { selfId: 'one', positions: [position] };
  const frame = { source: parent, origin: 'https://studio.example', isTrusted: true };
  const data = { source: 'instafy-host', type: 'shared-location', v: 1, payload };
  const post = (opts = {}) => link.onMessage({ ...frame, data, ...opts });
  assert.equal(post(), false);
  post({ isTrusted: false, data: { source: 'instafy-host', type: 'layout', v: 1 } });
  assert.equal(post(), false);
  assert.equal(post({ data: { source: 'instafy-host', type: 'layout', v: 1 } }), true);
  assert.equal(post({ source: {} }), false);
  assert.equal(post({ origin: 'https://third-party.example' }), false);
  assert.equal(post({ isTrusted: false }), false);
  assert.equal(post({ data: { ...data, v: 2 } }), false);
  assert.equal(post(), true);
  const revoke = { ...payload, positions: [] };
  assert.equal(post({ data: { ...data, payload: revoke } }), true);
  assert.deepEqual(received, [payload, revoke]);
  link.preferActivity('bike');
  link.preferActivity('unknown');
  link.preferActivity(['drive']);
  assert.equal(acks.length, 3);
  const legacy = acks[0].supports.filter(s => /^[a-z][a-z0-9-]{0,23}$/.test(s)).slice(0, 16);
  for (const name of ['shared-location', 'view', 'tap', 'ready', 'map-resume', 'map-selection', 'map-selection-confirm'])
    assert.ok(legacy.includes(name), name);
  assert.deepEqual(acks.at(-1).activities[0], { id: 'bike', label: 'Cycling' });
  assert.equal(new Set(acks.at(-1).activities.map(a => a.id)).size, 7);
  link.preferActivity('run');
  assert.deepEqual(acks.at(-1).activities[0], { id: 'run', label: 'Running' });
  assert.equal(stashed.length, 2);
  link.setOrigins(['https://another.example']);
  assert.equal(received.at(-1), null);
  assert.equal(post(), false);
  assert.doesNotMatch(JSON.stringify({ stashed, acks }), /47\.26|Alex/);
});

test('snapshots are bounded, deduplicated and age while the optional renderer loads', () => {
  const read = (positions, elapsed = 0) => readPositions({ selfId: 'one', positions }, 1000, 1000 + elapsed);
  const peer = { ...position, id: 'two', name: ' Jo\u202e ' };
  const valid = read([position, peer, { ...peer, name: 'duplicate' }]);
  assert.equal(valid.size, 2);
  assert.equal(valid.get('one').name, 'You');
  assert.equal(valid.get('two').name, 'Jo');
  assert.equal(valid.get('two').time, 800);
  assert.equal(read([position], 7799).size, 1);
  assert.equal(read([position], 7800).size, 0);
  assert.equal(read(Array(10).fill(peer)).size, 0);
  for (const data of [{ activity: 'constructor' }, { latitude: 91 }, { longitude: NaN }, { accuracy: -1 },
    { ageMs: -1 }, { id: '' }, { heading: 365 }, { accuracy: 101 }, { latitude: '47.26' }]) {
    assert.equal(read([{ ...position, ...data }]).size, 0);
  }
});

test('independent approach to the finish, including loops and route-free meetings', () => {
  const line = [[0, 0], [.0009, 0], [.0009, .0009], [0, .0009], [0, 0]];
  const advance = memberProgress({ line }), other = memberProgress({ line });
  const [start, second, , , end] = line.map((point, i) => advance({ point, accuracy: 5, time: i * 5000 }));
  assert.ok(!start.arrived);
  assert.ok(second.remaining > 290 && second.remaining < 310);
  assert.ok(end.arrived && end.remaining === 0);
  assert.ok(!other({ point: line[0], accuracy: 5, time: 20000 }).arrived);
  const self = { point: line[0], time: 0, accuracy: 5, self: true };
  const meeting = memberProgress({ end: line[0] });
  assert.equal(detail(meeting(self)), 'Arrived');
  assert.equal(detail(meeting({ ...self, accuracy: 19 })), 'Near finish');
  const lateJoin = memberProgress({ line: line.slice(1) });
  lateJoin({ ...self, point: line[2] });
  assert.equal(detail(lateJoin({ ...self, time: 6000 })), 'Arrived');
  assert.equal(detail({ point: line[1] }, self), '100 m away');
  assert.equal(detail({ ...end, stale: true }, self), 'Last seen');
  assert.equal(detail({ ...memberProgress({})(self), activity: 'hike' }), 'Hiking');
});

test('a queued car does not steer the camera with centimetres of GPS drift', () => {
  const advance = memberProgress({});
  const drive = (time, metres, heading) => advance({
    point: [11.38637891, 47.26382125 + metres / 111320], accuracy: 5, activity: 'drive', time, heading,
  }).heading;
  assert.equal(drive(0, 0, 41), 41);
  for (let second = 1; second <= 7; second++) {
    assert.equal(drive(second * 1000, second * .003, second % 2 ? 56.31 : 33.69), 41);
  }
  assert.equal(drive(8000, .024, 56.31), null, 'drift cannot renew an old course');
  assert.equal(drive(9000, .027, 33.69), null);
  assert.equal(drive(10000, .45, 80), 80, 'a real turn can start on the first step out of the queue');
});

test('only my confirmed match on the same saved line can seed personal guidance', () => {
  const line = [[0, 0], [.001, 0], [0, 0]];
  const own = memberProgress({ line }), peer = memberProgress({ line });
  for (const [time, point] of [[0, line[0]], [1000, [.00045, 0]]]) {
    own({ self: true, point, accuracy: 5, time });
    peer({ self: false, point, accuracy: 5, time });
  }
  assert.equal(Math.round(own.ownMatch(line)), 50);
  assert.equal(own.ownMatch([...line]), undefined, 'different route even with identical geometry');
  assert.equal(peer.ownMatch(line), undefined);
  own({ self: true, point: [.0005, .001], accuracy: 5, time: 2000 });
  assert.equal(own.ownMatch(line), undefined, 'a lost match cannot reuse previous progress');
});

test('staggered readings cannot establish order or precise separation on a descent', () => {
  const line = [[0, 0], [.01, 0]];
  const a = { activity: 'ski', time: 2000, point: line[0], accuracy: 5, match: { line, along: 0 } };
  const b = { ...a, time: 3251, point: [60 / 111195, 0], match: { line, along: 60 } };
  assert.equal(detail(b, a), '≈60 m away');
  assert.equal(detail(a, b), '≈60 m away');
  assert.equal(detail({ ...b, activity: 'snowboard' }, a, false), '≈60 m away');
  assert.equal(detail({ ...b, point: a.point }, a), 'Nearby');
  assert.equal(detail({ ...b, stale: true }, a), 'Last seen');
  assert.equal(detail({ ...b, time: 3250 }, a), '60 m ahead');
  assert.equal(detail({ ...b, time: 2200, activity: 'snowboard' }, a), '60 m away');
});

test('only two confident matches on the same saved line describe the gap along the route', () => {
  const point = (x, y = 0) => [x / 111195, y / 111195];
  const line = [point(0), point(100), point(100, 100), point(200, 100)];
  const rider = (path = line) => {
    const advance = memberProgress({ line: path });
    return (point, accuracy = 5) => {
      const fix = { point, accuracy, time: 1000, activity: 'bike' };
      return { ...fix, ...advance(fix) };
    };
  };
  const a = rider(), b = rider();
  a(point(0));
  const me = a(point(50));
  assert.equal(detail(b(point(100, 20)), me), '50 m away', 'joining mid-route needs movement');
  const peer = b(point(100, 50));
  assert.equal(detail(peer, me), '100 m ahead', 'measure around the corner');
  assert.equal(detail(me, peer), '100 m behind');
  assert.equal(detail(peer, me, false), '70 m away', 'a private reroute cannot order the group');
  assert.equal(detail({ ...peer, activity: 'walk' }, me), '70 m away');
  assert.equal(detail({ ...peer, time: 3200 }, me), '≈70 m away');
  assert.equal(detail({ ...peer, stale: true }, me), 'Last seen');
  assert.equal(detail(peer, { ...me, stale: true }), '150 m left');
  const other = rider([...line]);
  other(point(100, 20));
  assert.equal(detail(other(point(100, 50)), me), '70 m away', 'a different itinerary');
  assert.equal(detail(b(point(100, 40)), me), '60 m away', 'backtracking past the last matched point');
  assert.equal(detail(b(point(100, 50), 18), me), '70 m away', 'weak fix');
  assert.equal(detail(b(point(170, 35)), me), '130 m away', 'detour');
  assert.equal(detail(b(point(100, 50)), me), '70 m away', 'first fix after a detour');
  assert.equal(detail(b(point(100, 70)), me), '120 m ahead');
  const together = rider();
  together(point(0));
  assert.equal(detail(together(point(58)), me), '<10 m away', 'within each other’s GPS uncertainty');
});

test('a doubled-back route with no confirmed direction stays a straight-line comparison', () => {
  const line = [[0, 0], [.002, 0], [0, 0]];
  const a = memberProgress({ line }), b = memberProgress({ line });
  const fix = x => ({ point: [x, 0], accuracy: 5, time: 0, activity: 'bike' });
  a(fix(0));
  const me = { ...fix(.0002), ...a(fix(.0002)) };
  assert.equal(detail({ ...fix(.001), ...b(fix(.001)) }, me), '90 m away');
  b(fix(.0012));
  const peer = { ...fix(.0014), ...b(fix(.0014)) };
  assert.equal(detail(peer, me), '130 m ahead');
});

test('motion takes the short turn at north and respects reduced motion and discontinuities', () => {
  const start = { point: [0, 0], time: 0, heading: 355 };
  const next = { point: [0, .0001], time: 1000, heading: 5 };
  const moved = move(start, next, 1000, false);
  assert.equal(moved.turn, 10);
  assert.ok(moved.step > 10 && moved.duration >= 1000 && moved.duration <= 1250);
  assert.equal(move(start, next, 1000, true).duration, 0);
  assert.equal(move(start, { ...next, point: [1, 0] }, 1000, false).duration, 0);
  assert.equal(move({ ...start, stale: true }, next, 1000, false).duration, 0);
  assert.equal(move(start, next, 5000, false).duration, 0, 'a late fix never animates');
});

test('a U-turn rotates the rider the same way as the map at an exact half turn', () => {
  for (const [from, to, turn] of [[270, 90, 180], [90, 270, -180], [0, 180, 180], [180, 0, -180]]) {
    const state = move({ point: [0, 0], time: 0, heading: from },
      { point: [0, .00004], time: 1000, heading: to }, 1000, false);
    assert.equal(state.turn, turn, from + ' to ' + to);
    const mid = poseAt(state, 1000 + state.duration / 2);
    assert.equal((mid.heading + 360) % 360, (from + turn / 2) % 360);
  }
});

test('a fix in the middle of a bend preserves the bike’s lean and lets it straighten out', () => {
  const first = move({ point: [0, 0], time: 0, heading: 350 },
    { point: [0, .00004], time: 1000, heading: 75 }, 1000, false);
  const turning = poseAt(first, 1700);
  assert.ok(turning.lean > .3);
  const point = [.00004, .00004];
  const next = move(first, { point, time: 1700, heading: turning.heading }, 1700, false);
  assert.equal(poseAt(next, 1700).lean, turning.lean);
  const later = poseAt(next, 1850);
  assert.ok(later.lean > 0 && later.lean < turning.lean);
  assert.equal(poseAt(next, 3000).lean, 0);
  assert.equal(poseAt({ ...next, stale: true }, 1700).lean, 0);
});

test('one-second cycling fixes keep moving and pedalling until the next sample, then stop at the last fix', () => {
  const fix = i => ({ activity: 'bike', point: [0, i * .00004], time: i * 1000, heading: 0 });
  let state = move(null, fix(0), 0, false);
  let last = poseAt(state, 0);
  for (let i = 1; i <= 8; i++) {
    state = move(state, fix(i), i * 1000, false);
    for (let frame = 1; frame <= 60; frame++) {
      const pose = poseAt(state, i * 1000 + frame * 1000 / 60);
      assert.ok(pose.point[1] > last.point[1] && pose.point[1] <= state.point[1]);
      assert.ok(pose.metres > last.metres && pose.metres - last.metres < .08);
      last = pose;
    }
  }
  const stopped = poseAt(state, 9400);
  assert.deepEqual(stopped.point, state.point);
  assert.deepEqual(poseAt(state, 11000), stopped);
});

test('the first late packet softens the stop without delaying a regular handoff', () => {
  const fix = i => ({ activity: 'bike', point: [0, i * .000045], time: i * 1000, heading: 0 });
  let state = move(null, fix(0), 0, false);
  for (let i = 1; i <= 6; i++) {
    state = move(state, fix(i), i * 1000, false);
    for (const ms of [0, 200, 500, 900, 1000])
      assert.equal(poseAt(state, state.start + ms).k, ms / 1080);
  }
  const at = ms => poseAt(state, state.start + ms).k;
  assert.ok(at(1080) > at(1000) && at(1080) < at(1120) && at(1120) < 1);
  assert.ok(1300 - state.duration < 200);
  assert.equal(at(1300), 1);
  // A second person's update can restart the camera before or during deceleration.
  for (const offset of [400, 1000, 1040, 1110]) {
    const left = state.duration - offset;
    const k = at(offset);
    const camera = k + (1 - k) * stepProgress(left / 2, left, state.tail);
    assert.ok(Math.abs(camera - at(offset + left / 2)) < 1e-10);
  }
  const correction = move(state, { ...fix(6), accuracy: 3 }, 7050, false);
  assert.deepEqual(poseAt(correction, 7120), poseAt(state, 7120));
  const next = move(state, fix(7), 7300, false);
  assert.equal(next.duration, 980, 'the slowdown must not change the cadence estimate');
  assert.equal(move(state, fix(7), 7000, true).duration, 0);
  assert.ok(move(fix(0), fix(1), 3900, false).duration <= 1100, 'stay within the freshness window');
});

test('one-second samples absorb alternating delivery delays without drifting or coasting', () => {
  const fix = i => ({ activity: 'bike', point: [0, i * .000045], time: i * 1000, heading: 0 });
  const arrival = i => i * 1000 + (i % 2 ? 900 : 600);
  let state = move(null, fix(0), arrival(0), false);
  for (let i = 1; i < 60; i++) {
    const now = arrival(i);
    const handoff = poseAt(state, now);
    state = move(state, fix(i), now, false);
    assert.deepEqual(poseAt(state, now).point, handoff.point);
    const next = arrival(i + 1);
    assert.ok(next - (now + state.duration) < 200, 'a visible pause before the next fix');
    assert.ok(poseAt(state, next).point[1] <= state.point[1]);
    if (i > 2) {
      assert.equal(state.duration, i % 2 ? 980 : 1180);
      assert.ok(state.point[1] - poseAt(state, now + 700).point[1] < .000027);
    }
  }
  assert.deepEqual(poseAt(state, arrival(62)).point, fix(59).point);
});

test('paired cyclists pass once despite a missed fix and stop independently', () => {
  const latitude = metres => position.latitude + metres / 111195;
  const line = [0, 400].map(m => [position.longitude, latitude(m)]);
  const rider = () => {
    const advance = memberProgress({ line });
    let motion;
    return (fix, now) => motion = move(motion, { ...fix, ...advance(fix) }, now, false);
  };
  const nora = rider(), leo = rider();
  let passed = false;
  for (let second = 0; second <= 36; second++) {
    const now = second * 1000 + 300;
    // At 13 s the host repeats Leo's previous fix with its true age.
    // He overtakes Nora at 20 s and stops at 32 s while she keeps going.
    const sample = second === 13 ? 12 : second;
    const me = { ...position, name: 'Nora', activity: 'bike', heading: 0, ageMs: 300, latitude: latitude(60 + 4 * second) };
    const peer = { ...me, id: 'two', name: 'Leo', ageMs: now - sample * 1000,
      latitude: latitude(20 + 6 * Math.min(sample, 32)) };
    const fixes = readPositions({ selfId: me.id, positions: [me, peer] }, now, now);
    const a = nora(fixes.get(me.id), now), b = leo(fixes.get(peer.id), now);
    assert.equal(b.time, sample * 1000);
    if (second === 10) assert.equal(detail(b, a), '20 m behind');
    if (second === 20) assert.equal(detail(b, a), '<10 m away');
    if (second === 30) assert.equal(detail(b, a), '20 m ahead');
    for (let t = now; t < now + 1000; t += 100) {
      const gap = poseAt(b, t).point[1] - poseAt(a, t).point[1];
      if (passed) assert.ok(gap > 0, 'the visible order must not flicker during a pass');
      if (second < 20) assert.ok(gap < 0, 'no early pass before the recorded crossing');
      if (gap > 0) passed = true;
    }
    if (second === 22) assert.ok(passed, 'Leo has passed Nora on screen');
    if (second === 13 || second >= 33) {
      assert.deepEqual(poseAt(b, now + 300).point, b.point);
      assert.deepEqual(poseAt(b, now + 900), poseAt(b, now + 300));
      assert.ok(poseAt(a, now + 900).metres > poseAt(a, now + 300).metres);
    }
  }
});

test('one hour of one-second samples across activities keeps motion bounded with delivery jitter', () => {
  const legs = [['bike', 6], ['walk', 1.4], ['run', 3], ['hike', 1], ['ski', 9], ['snowboard', 8], ['drive', 16]];
  // Alternate steady and uneven delivery every minute without changing GPS time.
  const delays = [0, 70, 25, 90, 20, 45];
  const arrival = s => s * 1000 + 400 + (s % 120 < 60 ? 0 : delays[s % delays.length]);
  let metres = 0, motion;
  for (let second = 0; second <= 3600; second++) {
    const [activity, speed] = legs[Math.floor(second / 60) % legs.length];
    if (second) metres += speed;
    const time = second * 1000, now = arrival(second);
    const point = [position.longitude, position.latitude + metres / 111195];
    const before = motion && poseAt(motion, now);
    motion = move(motion, { activity, point, heading: 0, time }, now, false);
    if (!before) continue;
    assert.deepEqual(poseAt(motion, now).point, before.point);
    assert.ok(arrival(second + 1) - (now + motion.duration) < 200, 'no visible pause between healthy updates');
    let last = before;
    for (let ms = 100; ms <= 900; ms += 100) {
      const pose = poseAt(motion, now + ms);
      assert.ok(pose.point[1] > last.point[1] && pose.point[1] <= point[1]);
      assert.ok(pose.metres > last.metres && pose.metres <= motion.metres);
      last = pose;
    }
  }
  const stopped = poseAt(motion, motion.start + 2000);
  assert.deepEqual(stopped.point, motion.point);
  assert.ok(Math.abs(stopped.metres - metres) < .05, 'no accumulated travel from interrupted steps');
});

test('a same-position correction finishes the current motion without adding distance or time', () => {
  const first = { activity: 'bike', point: [0, 0], time: 0, heading: 350, accuracy: 5 };
  const fix = { ...first, point: [0, .000045], time: 1000, heading: 35 };
  const ride = move(first, fix, 1000, false);
  const end = ride.start + ride.duration;
  const accurate = move(ride, { ...fix, accuracy: 4 }, 1400, false);
  assert.equal(accurate.accuracy, 4);
  for (const t of [1400, 1500, 1900, end]) assert.deepEqual(poseAt(accurate, t), poseAt(ride, t));

  const corrected = move(accurate, { ...fix, time: 1550, heading: 45 }, 1600, false);
  const before = poseAt(ride, 1600), after = poseAt(corrected, 1600);
  assert.equal(corrected.time, 1550);
  assert.deepEqual(after.point, before.point);
  for (const key of ['heading', 'lean', 'metres']) assert.ok(Math.abs(after[key] - before[key]) < 1e-8);
  assert.equal(corrected.start + corrected.duration, end);
  assert.deepEqual(poseAt(corrected, end), { ...poseAt(ride, end), heading: 45 });
  assert.deepEqual(poseAt(corrected, end + 1000), poseAt(corrected, end));

  assert.equal(move(ride, fix, 1400, true).duration, 0);
  assert.equal(move({ ...ride, stale: true }, fix, 1400, false).duration, 0);
  assert.equal(move(ride, { ...fix, time: -2600 }, 1400, false).duration, 0);
  assert.equal(move(ride, { ...fix, time: -2500 }, 1400, false).duration, 100);
  assert.equal(move(ride, fix, end, false).duration, 0);
});

test('an early reading continues from the visible position, turn and pedal phase', () => {
  const initial = { point: [0, 0], time: 0, heading: 355 };
  const first = move(initial, { point: [0, .00004], time: 1000, heading: 5 }, 1000, false);
  const visible = poseAt(first, 1650);
  const next = move(first, { point: [0, .00007], time: 1650, heading: 10 }, 1650, false);
  const start = poseAt(next, 1650);
  assert.deepEqual(start.point, visible.point);
  assert.ok(Math.abs(start.metres - visible.metres) < 1e-8);
  assert.ok(Math.abs(start.heading - visible.heading) < 1e-8);
  assert.ok(next.duration > 900, 'one early delivery should not set the pace of the next step');
  const late = move(first, { point: [0, .00007], time: 2000, heading: 10 }, 5950, false);
  assert.ok(late.duration <= 50);
  assert.deepEqual(poseAt(late, 6000).point, late.point);
});

test('all activities produce distinct solid geometry within a single instanced draw', () => {
  const material = { coat: '#0066ee', trim: '#053279', lid: '#f57932' };
  function model(activity, metres, lean) {
    const parts = [];
    avatar((point, x, y, z, color, round, gloss) => {
      assert.match(color, /^#[0-9a-f]{6}$/i);
      assert.ok([...point, ...x, ...y, ...z, round, gloss].every(Number.isFinite));
      assert.ok([x, y, z].every(v => Math.hypot(...v) > 0));
      parts.push([point, x, y, z]);
    }, material, activity, metres, lean);
    assert.ok(parts.length > 10 && parts.length <= 160);
    return JSON.stringify(parts);
  }
  const shapes = new Set();
  for (const activity of Object.keys(ACTIVITIES)) {
    const still = model(activity, 0, 0);
    shapes.add(still);
    if (activity !== 'drive') assert.notEqual(still, model(activity, .4, .2));
  }
  assert.equal(shapes.size, 7);
});

test('validate requires each mixed-mode option to have its own line and the same final point', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-meeting-'));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  const skill = path.resolve(import.meta.dirname, '../skills/interactive-map');
  const cli = path.join(skill, 'scripts/uw.mjs');
  fs.cpSync(path.join(skill, 'starter'), path.join(cwd, 'map'), { recursive: true });
  const file = path.join(cwd, 'map/map.config.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  // Offline group maps can draw labels with a local font and no glyph server.
  fs.writeFileSync(path.join(cwd, 'map/style.json'), JSON.stringify({ version: 8, sources: {
    points: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  }, layers: [{ id: 'label', type: 'symbol', source: 'points', layout: { 'text-font': ['Arial'], 'text-field': 'Café' } }] }));
  const layer = (id, type, features) => ({ id, type, title: id, data: { type: 'FeatureCollection', features } });
  const point = [11.4, 47.26], start = [11.38, 47.27];
  const stop = (id, coordinates) => ({ type: 'Feature', properties: { id, name: id }, geometry: { type: 'Point', coordinates } });
  cfg.layers.push(layer('places', 'points', [stop('cafe', point), stop('station', start)]));
  cfg.plan = { kind: 'routes', days: ['Walk', 'Bike'].map((title, i) => {
    const route = title.toLowerCase(), mode = i ? 'bike' : 'foot';
    const line = { type: 'Feature', properties: { id: route, mode }, geometry: { type: 'LineString', coordinates: [start, point] } };
    cfg.layers.push(layer(route, 'route', [line]));
    return { title, route, items: [{ ref: { layer: 'places', id: 'cafe' } }] };
  }) };
  const validate = () => {
    fs.writeFileSync(file, JSON.stringify(cfg));
    return execFileSync(process.execPath, [cli, 'validate', 'map', '--signal'], { cwd, encoding: 'utf8', stdio: 'pipe' });
  };
  assert.doesNotMatch(validate(), /full days|Days for the reply/);
  cfg.defaultActivity = 'ski';
  assert.doesNotMatch(validate(), /unknown key "defaultActivity"/);
  cfg.defaultActivity = 'skiing';
  assert.throws(validate, e => /unknown group activity/.test(e.stdout + e.stderr));
  delete cfg.defaultActivity;
  cfg.plan.days[1].route = 'walk';
  cfg.plan.days[1].items[0].ref.id = 'station';
  assert.throws(validate, e => /its own route layer/.test(e.stdout + e.stderr) && /shared last stop/.test(e.stdout + e.stderr));
});
