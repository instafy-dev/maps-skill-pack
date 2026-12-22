import { clamp, distM } from './util.js';
import { createCyclist, wheelScale } from './cyclist.mjs';
import { projectedHeading } from './course.mjs';

const radians = Math.PI / 180;
const delta = (a, b) => ((b - a + 540) % 360) - 180;

export function courseAt(progress, metres, radius = 12) {
  const [x, y] = progress.at(metres - radius).point;
  const [u, v] = progress.at(metres + radius).point;
  return Math.atan2((u - x) * Math.cos(y * radians), v - y) / radians;
}

// Prefer the local tangent only when the matched path agrees with travel.
// This affects the model alone. Camera, location and course remain GPS-driven.
export function riderCourse(point, heading, path) {
  if (!path?.length || distM(point, path[0]) > 5) return heading;
  const [x, y] = path[0];
  const next = path.find(p => distM(path[0], p) >= 2);
  if (!next) return heading;
  const tangent = Math.atan2((next[0] - x) * Math.cos(y * radians), next[1] - y) / radians;
  return Math.abs(delta(heading, tangent)) <= 15 ? tangent : heading;
}

export function projectedYaw(map, point, heading, origin = map.project(point)) {
  return projectedHeading(map, point, heading, origin, wheelScale);
}

// The map eases between fixes. During a short follow step let the street
// move under the cyclist, so the bike doesn't jump forward then slide back.
// At rest the wheel is on the measured fix. Never extrapolate GPS.
export function rideCamera(map, dark, createModel = createCyclist) {
  const rider = createModel(map.getContainer());
  const { el } = rider;
  let point, heading, yaw, lean = 0, cadence = 0, speed, last, timer, since, step, held;
  el.hidden = true;
  el.classList.add('uw-course-avatar');
  if (!el.isConnected) map.getContainer().append(el);
  function position() {
    if (!point) return;
    const origin = map.project(point);
    yaw = projectedYaw(map, point, heading, origin);
    const at = held || origin;
    el.style.transform = 'translate3d(' + at.x + 'px,' + at.y + 'px,0) translate(-50%, -' + rider.anchor * 100 + '%)';
  }
  function paint() {
    rider.draw({ metres: cadence, lean, yaw, dark: dark() });
  }
  function advance(time) {
    if (!point || document.hidden) return;
    const elapsed = Math.min(0.1, (time - last) / 1000);
    if (elapsed >= 1 / 30) {
      cadence += elapsed * speed;
      last = time;
      lean *= Math.exp(-elapsed * 5);
      paint();
    }
    if (time - since < 2200 && (speed || map.isMoving())) timer = requestAnimationFrame(advance);
    else { lean = 0; paint(); }
  }
  function hide() {
    cancelAnimationFrame(timer);
    held = null;
    point = null;
    el.hidden = true;
  }
  function move(event) {
    // The preview repaints in frame() after moving its own camera.
    if (!point || since == null) return;
    if (!event.uwMe || event.type === 'moveend') held = null;
    const previous = yaw;
    position();
    if (Math.abs(yaw - previous) > .001) paint();
  }
  map.on('move', move);
  map.on('moveend', move);
  map.on('resize', move);
  return {
    fix(ll, course, metresPerSecond, path) {
      if (!ll || course == null) return hide();
      course = riderCourse(ll, course, path);
      cancelAnimationFrame(timer);
      const time = performance.now();
      held = null;
      step = point ? distM(point, ll) : 0;
      const inferred = point && time > since ? step * 1000 / (time - since) : 0;
      speed = clamp(metresPerSecond ?? inferred, 0, 7);
      lean = point ? clamp(delta(heading, course) * radians * .45, -.22, .22) : 0;
      point = ll;
      heading = course;
      el.hidden = false;
      last = since = time;
      position();
      paint();
      timer = requestAnimationFrame(advance);
    },
    steady(offset) {
      if (!point || !step || step > 12 || map.isMoving()) return;
      const { clientWidth, clientHeight } = map.getContainer();
      const x = clientWidth / 2 + offset[0], y = clientHeight / 2 + offset[1];
      const fix = map.project(point);
      if (Math.hypot(fix.x - x, fix.y - y) > 20) return;
      held = { x, y };
      position();
    },
    frame(progress, state, elapsed, metresPerSecond = 5) {
      point = state.point;
      heading = courseAt(progress, state.along, 5);
      lean = clamp(delta(heading, courseAt(progress, state.along + 8, 6)) * radians * .35, -.22, .22);
      cadence += elapsed * metresPerSecond;
      el.hidden = false;
      position();
      paint();
    },
    hide,
    stop() {
      hide();
      map.off('move', move);
      map.off('moveend', move);
      map.off('resize', move);
      rider.destroy();
    },
  };
}
