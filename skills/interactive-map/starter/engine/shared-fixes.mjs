// A full snapshot replaces the previous one. There is no trail history, channel
// back to the host, or interpolation beyond the last point actually received.
import { ACTIVITIES, isActivity } from './host.js';
import { createWalkProgress } from './walk-progress.mjs';
import { createCourse, FIX_LIFETIME_MS } from './course.mjs';
import { distM, clamp } from './util.js';
import { distance } from './turn-panel.mjs';

export const STALE = 4000, EXPIRE = FIX_LIFETIME_MS;
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 128;
const bounded = (n, limit) => Number.isFinite(n) && Math.abs(n) <= limit;

// Drop invalid entries, even if they replace previously valid members. A
// repeated snapshot includes each fix's age at send time, never a new lease.
export function readPositions(payload, received, now) {
  const members = new Map();
  if (!validId(payload?.selfId) || !Array.isArray(payload.positions) || payload.positions.length > 9) return members;
  for (const p of payload.positions) {
    if (!validId(p?.id) || members.has(p.id) || typeof p.name !== 'string' ||
      !bounded(p.longitude, 180) || !bounded(p.latitude, 85.051129) ||
      !bounded(p.accuracy, 100) || p.accuracy < 0 ||
      !bounded(p.ageMs, EXPIRE) || p.ageMs < 0 || p.ageMs + now - received >= EXPIRE ||
      !isActivity(p.activity) ||
      (p.heading != null && (!Number.isFinite(p.heading) || p.heading < 0 || p.heading >= 360))) continue;
    const self = p.id === payload.selfId;
    const name = self ? 'You' : p.name.slice(0, 64).replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '').trim();
    if (!name) continue;
    members.set(p.id, { id: p.id, name, self, activity: p.activity, point: [p.longitude, p.latitude],
      time: received - p.ageMs, accuracy: p.accuracy, heading: p.heading });
  }
  return members;
}

// Match independently to the viewer's saved itinerary, never to a private
// reroute. A loop's common endpoint counts only on its final approach.
export function memberProgress({ line, end }) {
  const progress = line && createWalkProgress(line, [], { navigation: true });
  const finish = end || line?.at(-1);
  const loop = line && finish && distM(line[0], finish) <= 35;
  const course = createCourse();
  let own, carAnchor;
  function advance(fix) {
    const { point, accuracy, time } = fix;
    const state = progress?.(point, accuracy);
    own = fix.self && !state?.arrived ? state?.along : undefined;
    // At a standstill tiny changes in the reported coordinates can turn a
    // car by tens of degrees. Use the same 10 cm floor as motion below and
    // measure from a fixed point so a slow start accumulates. Keep the
    // position itself exact and let the last reliable course expire.
    const queued = fix.activity === 'drive' && carAnchor && distM(carAnchor, point) <= .1;
    if (!queued) carAnchor = fix.activity === 'drive' ? point : undefined;
    const heading = course(point, queued ? { ...fix, heading: null } : fix, time);
    if (loop || state?.remaining != null) {
      // Progress can hold its last value through a little backtracking.
      // Compare only precise fixes close to their actual matched point,
      // and leave a loop's common entrance out of the comparison.
      const match = state?.point && accuracy <= 12 && distM(point, state.point) <= Math.max(6, accuracy) &&
        (!loop || Math.min(state.along, state.remaining) > 12) ? { line, along: state.along } : null;
      return { heading, arrived: state?.arrived, remaining: state?.remaining, match };
    }
    // A viewer can join midway or first see a peer already at the destination.
    // Outside a loop, straight-line distance is available before a route match.
    const direct = finish && distM(point, finish);
    return { heading, arrived: finish && accuracy <= 12 && direct <= 12, direct };
  }
  // Only the local member's confirmed progress on this exact saved line.
  advance.ownMatch = path => path === line ? own : undefined;
  return advance;
}

export function detail(person, self, comparable = true) {
  if (person.stale) return 'Last seen';
  if (person.arrived) return 'Arrived';
  if (!person.self && self && !self.stale) {
    const direct = distM(self.point, person.point);
    // At ski or driving speeds a single missed update can reverse the
    // apparent order. Beyond one GPS tick plus jitter, keep the measured
    // separation approximate. Never project either person forward.
    const skew = Math.abs(person.time - self.time);
    if (skew > 1250) return direct < 10 ? 'Nearby' : '≈' + distance(direct) + ' away';
    // The sign comes from progress on the same saved line.
    if (comparable && !self.arrived && self.match && self.match.line === person.match?.line &&
        person.activity === self.activity && Number.isFinite(skew)) {
      const gap = person.match.along - self.match.along;
      if (Math.min(direct, Math.abs(gap)) > Math.max(12, self.accuracy + person.accuracy))
        return distance(Math.abs(gap)) + (gap > 0 ? ' ahead' : ' behind');
    }
    return distance(direct) + ' away';
  }
  if (person.remaining != null) return distance(person.remaining) + ' left';
  if (person.direct != null) return person.direct <= 12 ? 'Near finish' : distance(person.direct) + ' to finish';
  return ACTIVITIES[person.activity];
}

// Slow uniformly to rest over the last part of the step. A camera
// restarted during the slowdown has only that arc left.
export function stepProgress(elapsed, duration, tail) {
  if (!duration) return 1;
  const t = clamp(elapsed, 0, duration);
  if (!tail) return t / duration;
  const extra = Math.min(tail, duration / 2);
  const linear = duration - extra;
  const left = duration - t;
  return left >= 2 * extra ? t / linear : 1 - left ** 2 / (4 * extra * linear);
}

// Sample the same motion for drawing and for handing off to an early fix.
// The measured point and timestamp remain authoritative for guidance and expiry.
export function poseAt(fix, now) {
  const k = !fix.stale && fix.duration ? stepProgress(now - fix.start, fix.duration, fix.tail) : 1;
  if (k === 1) return { k, point: fix.point, heading: fix.heading, metres: fix.metres || 0, lean: 0 };
  // Bank into the new turn from the visible lean, then straighten by the endpoint.
  const bank = Math.sin(Math.PI * k);
  const peak = clamp(fix.turn * Math.PI / 180 * .45, -.36, .36);
  return {
    k,
    lean: peak * bank + (k < .5 ? fix.fromLean * (1 - bank) : 0),
    point: fix.point.map((v, i) => fix.from[i] + (v - fix.from[i]) * k),
    heading: fix.heading == null ? null : fix.heading - fix.turn * (1 - k),
    metres: fix.metres - fix.step * (1 - k),
  };
}

// MapLibre uses (-180, 180] and keeps the sign of a tie. The rider and
// camera must choose the same direction even on an exact reversal.
const bearing = h => h > 180 ? h - 360 : h <= -180 ? h + 360 : h;

export function move(previous, fix, now, reduced) {
  const step = previous && distM(previous.point, fix.point);
  const freshFor = STALE - (now - fix.time);
  // A correction at the same coordinate can arrive mid-turn. Keep the
  // existing motion deadline, even when the new fix refreshes presence.
  const remaining = step === 0 && previous.activity === fix.activity ? previous.start + previous.duration - now : 0;
  const smooth = previous && !previous.stale && freshFor > 0 && !reduced &&
    (remaining > 0 || step > .1 && step < 100) && Math.abs(fix.point[0] - previous.point[0]) < 180;
  const metres = previous?.metres || 0;
  if (!smooth) return { ...fix, from: fix.point, turn: 0, start: now, duration: 0, metres, step: 0 };
  if (remaining > 0 && remaining <= freshFor && previous.heading === fix.heading) {
    const { from, fromLean, turn, start, duration, tail, pace, step } = previous;
    return { ...fix, from, fromLean, turn, start, duration, tail, pace, metres, step };
  }
  const pose = poseAt(previous, now);
  let turn = pose.heading != null && fix.heading != null ? bearing(fix.heading) - bearing(pose.heading) : 0;
  if (Math.abs(turn) > 180) turn -= Math.sign(turn) * 360;
  // Cover a full update interval plus a little delivery jitter. Smooth changes
  // in cadence, but never coast past the last reading or into a stale position.
  const sample = fix.time - previous.time;
  const interval = clamp(sample * 1.08, 180, 1250);
  const prior = previous.pace ?? previous.duration;
  const pace = prior > interval ? prior * .75 + interval * .25 : interval;
  // With regular GPS, a late packet often precedes a short interval and
  // vice versa. Split modest jitter between the two steps. Keep it out of
  // the cadence estimate so repeated corrections cannot build up lag.
  const jitter = sample - (now - previous.start);
  const adjustment = previous.duration && Math.abs(sample - 1000) <= 150 && Math.abs(jitter) <= 350
    ? clamp(jitter / 2, -100, 100) : 0;
  const duration = Math.min(freshFor, remaining > 0 ? remaining : Math.min(1250, pace + adjustment));
  // Keep the first second exactly linear. If a fix is late, soften the
  // stop without extending a correction, a turn or the 1180 ms jitter budget.
  const tail = remaining > 0 || turn ? 0
    : Math.max(0, Math.min(80, duration - 1000, 1180 - duration, freshFor - duration));
  return { ...fix, from: pose.point, fromLean: pose.lean, turn, start: now, duration: duration + tail, tail, pace,
    metres: metres + step, step: metres + step - pose.metres };
}
