// A small, distance-driven rider. The caller owns the camera, clock and position.
import { clamp } from './util.js';

const W = 56, H = 76;
const { sin, cos, PI } = Math;
const pitch = 32 * PI / 180, up = cos(pitch), forward = sin(pitch);
const ground = H - 5.25;
export { forward as wheelScale };
const radius = 0.35;
const tread = Array.from({ length: 32 }, (_, i) => {
  const a = i * PI / 16;
  return [radius * sin(a), radius * (1 + cos(a))];
});

export function createCyclist() {
  const el = document.createElement('canvas');
  el.className = 'uw-cyclist';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { width: W + 'px', height: H + 'px', pointerEvents: 'none' });
  const dpi = clamp(Math.ceil(window.devicePixelRatio || 1), 1, 3);
  el.width = W * dpi;
  el.height = H * dpi;
  const ctx = el.getContext('2d');
  ctx.scale(dpi, dpi);
  ctx.lineCap = ctx.lineJoin = 'round';

  function draw({ metres = 0, lean = 0, yaw = 0, dark = false } = {}) {
    if (!el.width) return;
    ctx.clearRect(0, 0, W, H);
    paint(ctx, Number.isFinite(metres) ? metres : 0, clamp(lean || 0, -.23, .23), clamp(yaw || 0, -.55, .55), dark);
  }
  function destroy() {
    el.remove();
    el.width = el.height = 0;
  }
  return { el, draw, destroy, anchor: ground / H };
}

function paint(ctx, metres, lean, yaw, dark) {
  // X to the right, Y along the frame, Z up, in metres from the rear tyre's
  // contact patch. Tuck the rider in a little on tight turns to fit the marker.
  lean *= 1 - 1.3 * Math.abs(yaw);
  const sl = sin(lean), cl = cos(lean), sy = sin(yaw), cy = cos(yaw);
  function project([x, y, z]) {
    const side = cl * x + sl * z, height = cl * z - sl * x;
    const depth = cy * y - sy * side;
    const scale = 300 / (10 + up * depth - forward * height);
    return [W / 2 + scale * (cy * side + sy * y), ground - scale * (up * height + forward * depth)];
  }
  function line(a, b, width, color) {
    ctx.beginPath();
    ctx.moveTo(...project(a));
    ctx.lineTo(...project(b));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function oval(at, rx, ry, light, shade) {
    const [x, y] = project(at);
    if (shade) {
      const fill = ctx.createRadialGradient(x - .28 * rx, y - .42 * ry, .05, x, y, rx);
      fill.addColorStop(0, light);
      fill.addColorStop(1, shade);
      ctx.fillStyle = fill;
    } else ctx.fillStyle = light;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 2 * PI);
    ctx.fill();
  }
  const ink = '#14253d', frame = dark ? '#5ce6ea' : '#0096b8', jersey = dark ? '#47cbff' : '#158de8';
  const trim = '#faffff', skin = '#bd7651';
  function wheel(y) {
    for (let i = 0; i < 5; i++) {
      const phase = i * PI / 5 + metres / radius;
      const dy = .32 * sin(phase), dz = .32 * cos(phase);
      line([0, y - dy, radius - dz], [0, y + dy, radius + dz], .5, '#a2b3c3');
    }
    ctx.beginPath();
    for (const [dy, z] of tread) ctx.lineTo(...project([0, y + dy, z]));
    ctx.closePath();
    for (const [width, color] of [[4.7, trim], [3.4, ink], [.85, '#627790']]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  }
  oval([0, .55, 0], 10.5, 9.5, dark ? '#07173572' : '#182c472f', '#182c470a');
  oval([0, .28, 0], 4.5, 7, '#1323416b', '#1323410b');
  wheel(1.13);
  line([0, 1.13, radius], [0, .89, 1.06], 2.6, frame);
  line([-.37, .89, 1.06], [.37, .89, 1.06], 2.6, ink);
  const crank = [0, .58, .34], seat = [0, .39, .97];
  line(crank, seat, 2.6, frame);
  line(crank, [0, .94, .84], 2.6, frame);
  line([0, .94, .84], [0, .43, .84], 2.6, frame);

  // Opposed cranks. Solve each knee as the forward intersection of the hip
  // and ankle circles so feet stay on the pedals, even after seeking backwards.
  const phase = 2 * PI * metres / 5.6, sway = .023 * cos(phase);
  for (const sign of [-1, 1]) {
    const x = .17 * sign, hip = [x, seat[1], seat[2]];
    const y = crank[1] + sign * .17 * sin(phase), z = crank[2] + sign * .17 * cos(phase);
    const ankle = [x, y - .05, z + .08], dy = ankle[1] - hip[1], dz = hip[2] - ankle[2];
    const k = Math.sqrt(.43 ** 2 / (dy * dy + dz * dz) - .25);
    const knee = [x, hip[1] + dy / 2 + dz * k, hip[2] - dz / 2 + dy * k];
    line(crank, [x, y, z], 1.5, ink);
    line(hip, knee, 6.4, ink);
    line(knee, ankle, 3.9, skin);
    line(ankle, [x, ankle[1] + (knee[1] - ankle[1]) * .32, ankle[2] + (knee[2] - ankle[2]) * .32], 4.1, trim);
    line([x, y - .09, z + .06], [x, y + .09, z + .06], 4.4, ink);
    oval([x, y - .14, z + .07], 1.7, .85, trim);
    line([0, 0, radius], [sign * .06, .43, .84], 1.8, frame);
    line([0, 0, radius], [sign * .06, crank[1], crank[2]], 1.8, frame);
  }
  wheel(0);
  oval(seat, 7.5, 5, ink);
  oval([sway, .47, 1.15], 8, 8, jersey, '#095693');
  for (const sign of [-1, 1]) {
    const elbow = [sign * .316, .73, 1.16], hand = [sign * .33, .89, 1.06];
    line(elbow, hand, 3.8, skin);
    oval(hand, 2.5, 2.5, ink);
    line([sign * .17 + sway, .6, 1.37], elbow, 5.8, jersey);
    line([sign * .29, .71, 1.2], elbow, 4.9, '#91e6ff');
  }
  oval([sway, .6, 1.36], 9.6, 6.5, jersey, '#065eb1');
  oval([sway, .35, 1.27], 6.7, 7.6, '#436c91', ink);
  oval([sway, .245, 1.205], 5.1, 3.7, '#305d82', '#143351');
  line([sway - .1, .15, 1.245], [sway + .1, .15, 1.245], 1.3, trim);
  oval([0, -.1, .736], 2.8, 2, ink);
  oval([0, -.14, .755], 2.1, 1.25, '#fff0d7', '#ff222d');

  // Helmet vents and a reflective band read from behind, even at phone size.
  oval([sway, .7, 1.58], 6.8, 6.9, '#633628');
  oval([sway, .72, 1.695], 8.6, 6.5, ink);
  oval([sway, .72, 1.76], 9, 7.5, '#ffdc50', '#ef7816');
  for (const sign of [-1, 1]) {
    line([sway + sign * .135, .76, 1.95], [sway + sign * .135, .56, 1.88], 1.3, '#a04d18');
  }
  line([sway - .11, .47, 1.71], [sway + .11, .47, 1.71], 1.5, trim);
}
