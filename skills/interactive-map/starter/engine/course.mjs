// One GPS watch. Course is the direction of actual travel, even on a detour.
// Never aim the arrow at a waypoint or at the direction the phone is facing.
import { distM } from './util.js';

// Personal guidance and group markers must agree when a position is no longer live.
export const FIX_LIFETIME_MS = 8000;

// A pitched map's streets converge. Both riders and group avatars follow the
// projected street at their own position, with each model's foreshortening.
const radians = Math.PI / 180;
export function projectedHeading(map, [lon, lat], heading, origin, scale) {
  const d = 4 / 111320, a = heading * radians;
  const next = map.project([lon + d * Math.sin(a) / Math.max(.001, Math.cos(lat * radians)), lat + d * Math.cos(a)]);
  const dx = next.x - origin.x, dy = next.y - origin.y;
  return Math.hypot(dx, dy) > 1e-6 ? Math.atan2(dx * scale, -dy) : 0;
}

export function createCourse() {
  let anchor, last, at;
  return (point, { accuracy, heading, speed }, time) => {
    const fix = { point, accuracy, time };
    if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 25 || (speed != null && speed < 0.6)) {
      anchor = last = null;
      return null;
    }
    const previous = anchor;
    let direction = heading;
    if (!(Number.isFinite(direction) && direction >= 0 && direction < 360)) {
      // A host may omit heading. Wait for displacement beyond both error circles.
      if (!previous || time <= previous.time || time - previous.time > 20000) {
        anchor = fix;
        last = null;
        return null;
      }
      const metres = distM(previous.point, point);
      if (metres < Math.max(8, accuracy + previous.accuracy)) {
        return time - at < FIX_LIFETIME_MS ? last : null;
      }
      const speedMps = 1000 * metres / (time - previous.time);
      if (speedMps < 0.6 || speedMps > 25) {
        anchor = fix;
        last = null;
        return null;
      }
      const dx = (point[0] - previous.point[0]) * Math.cos(point[1] * Math.PI / 180);
      direction = (Math.atan2(dx, point[1] - previous.point[1]) * 180 / Math.PI + 360) % 360;
    }
    anchor = fix;
    // Ignore small changes on straight streets, including across due north.
    if (last == null || time - at >= FIX_LIFETIME_MS || Math.abs((direction - last + 540) % 360 - 180) >= 7) last = direction;
    at = time;
    return last;
  };
}
