// Local playback never opens a location watch, calls the router or changes the plan.
import { h, clamp, reducedMotion } from './util.js';
import { createWalkProgress } from './walk-progress.mjs';
import { runPace } from './day-walk.mjs';
import { createManeuvers } from './maneuvers.mjs';
import { turnPanel, nextCue } from './turn-panel.mjs';
import { courseAt, rideCamera } from './ride-camera.mjs';
import { routeFlow } from './route-flow.mjs';

const icons = {
  play: 'M6 4L20 12 6 20Z', pause: 'M5 4H10V20H5ZM14 4H19V20H14Z',
  previous: 'M6 5v14m13-14L9 12l10 7Z', next: 'M18 5v14M5 5l10 7-10 7Z',
  close: 'M6 6l12 12M6 18 18 6',
};
const label = (button, name) => { button.title = name; button.setAttribute('aria-label', name); };
function icon(button, name) {
  button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>';
}
function button(name, action, picture) {
  const b = h('button', { type: 'button', onclick: action });
  label(b, name);
  if (picture) icon(b, picture);
  return b;
}
function time(seconds) {
  const s = Math.round(seconds);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// Allow time to look around a bend. A constant linear speed can leave the
// camera facing backwards after a hairpin, especially on a café out-and-back.
// Sample at most 4096 intervals and use the same timeline for jumps and seeks.
export function rideClock(progress, metresPerSecond = 5) {
  const length = progress.lengthM;
  const count = Math.min(4096, Math.ceil(length / 5));
  const step = length / count;
  const straight = clamp(length / (15 * metresPerSecond), 18, 240) / count;
  const times = [0], bearings = [courseAt(progress, 4, 17)];
  for (let i = 1; i <= count; i++) {
    const target = courseAt(progress, i * step + 4, 17);
    const change = (target - bearings[i - 1] + 540) % 360 - 180;
    times.push(times[i - 1] + straight + Math.abs(change) / 115);
    bearings.push(target);
  }
  function timeAt(m) {
    if (m >= length) return times[count];
    const index = Math.min(count - 1, Math.floor(m / step));
    return times[index] + (times[index + 1] - times[index]) * (m / step - index);
  }
  function at(t) {
    if (t >= times[count]) return { metres: length, bearing: bearings[count] };
    let lo = 0, hi = count;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid; else hi = mid;
    }
    const f = (t - times[lo]) / (times[hi] - times[lo]);
    const change = (bearings[hi] - bearings[lo] + 540) % 360 - 180;
    return { metres: (lo + f) * step, bearing: bearings[lo] + f * change };
  }
  return { duration: times[count], at, timeAt };
}

export function playRide({ map, ui, route, layer, visits, dark, color, createModel, tilt, end }) {
  const line = route.geometry.coordinates;
  const opts = { navigation: true };
  let progress = createWalkProgress(line, visits.map(v => v?.point), opts);
  // Named stops can be ambiguous on a loop. The line itself can still play.
  if (!progress.at) progress = createWalkProgress(line, [], opts);
  if (!progress.at) throw new Error('Empty ride');
  const stops = progress.stopsM, length = progress.lengthM;
  const finish = route.properties.to_name || 'Finish';
  const maneuver = createManeuvers(line, route.maneuvers);
  const panel = turnPanel(ui);
  let rider, flow;
  const dot = h('div.uw-ride-point', { 'aria-hidden': 'true' });
  map.getContainer().append(dot);
  const running = route.properties.mode === 'run';
  const metresPerSecond = running ? 1000 / (60 * runPace(route.properties)) : 5;
  const timeline = rideClock(progress, metresPerSecond), duration = timeline.duration;
  let playing = !reducedMotion(), overhead = !playing, rate = 1, elapsed = 0, last, frame, lastFlow;
  let offset, closed = false, dragging = false;
  const caption = h('span.uw-ride-caption'), clock = h('span.uw-ride-time');
  const seek = h('input', { type: 'range', min: 0, max: 10000, step: 1, value: 0, 'aria-label': 'Preview position' });
  const play = button('Pause preview', () => {
    if (elapsed >= duration) elapsed = 0;
    run(!playing);
  });
  play.className = 'uw-ride-play';
  const speed = button('Change playback speed', () => {
    rate = rate === 4 ? 1 : rate * 2;
    speed.textContent = rate + '×';
    label(speed, 'Playback speed ' + rate + '×');
  });
  speed.className = 'uw-ride-speed';
  speed.textContent = '1×';
  const prev = button('Previous stop', () => jump(-1), 'previous');
  const next = button('Next stop', () => jump(1), 'next');
  const close = button('End preview', end, 'close');
  const view = button('', () => { overhead = !overhead; camera(); });
  view.className = 'uw-ride-view';
  const player = h('div.uw-ride-player', { role: 'group', 'aria-label': running ? 'Run preview' : 'Ride preview' },
    h('div', caption, clock, close), h('div', prev, play, next, seek, speed));
  prev.hidden = next.hidden = !stops.length;
  let resume = false;
  seek.onpointerdown = () => { dragging = true; resume = playing; run(false); };
  seek.oninput = () => {
    elapsed = Number(seek.value) / 10000 * duration;
    run(false);
  };
  const release = () => {
    if (!dragging) return;
    dragging = false;
    run(resume && elapsed < duration);
  };
  function jump(direction) {
    const here = timeline.at(elapsed).metres;
    const dest = direction < 0 ? (stops.findLast(m => m < here - 1) ?? 0)
      : (stops.find(m => m > here + 1) ?? length);
    // At a waypoint on a junction, show the instruction for leaving the stop.
    elapsed = timeline.timeAt(dest > 0 && dest < length ? Math.min(length, dest + .01) : dest);
    run(false);
  }
  function align() {
    const box = player.getBoundingClientRect();
    const pitch = overhead ? .5 : .72;
    const inset = ui.hostInsets;
    const height = map.getContainer().clientHeight;
    offset = [Math.round((inset.left - inset.right) / 2),
      Math.round(inset.top + (box.top - inset.top) * pitch - height / 2)];
    render(0);
  }
  function camera() {
    if (!overhead && !rider) {
      try { rider = rideCamera(map, dark, createModel); }
      catch { overhead = true; view.hidden = true; }
    }
    view.textContent = overhead ? '3D' : '2D';
    label(view, overhead ? (running ? 'Show 3D runner' : 'Show 3D cyclist') : 'Show overhead view');
    tilt(!overhead);
    if (overhead) rider?.hide();
    dot.hidden = !overhead;
    align();
  }
  function render(dt) {
    if (closed) return;
    const { metres, bearing } = timeline.at(elapsed);
    const state = progress.at(metres);
    const visit = state.next == null ? null : visits[state.next];
    const turn = nextCue(state, maneuver, visit, finish);
    panel.show(turn);
    const zoom = overhead ? 15.1 : 16.8;
    map.easeTo({ center: state.point, offset, zoom, pitch: overhead ? 0 : 49,
      bearing: overhead ? 0 : bearing, duration: 0 }, { uwPreview: true });
    if (overhead) {
      const { x, y } = map.project(state.point);
      dot.style.transform = 'translate(' + (x - 10) + 'px,' + (y - 10) + 'px)';
    } else rider.frame(progress, state, dt, metresPerSecond);
    // Let the camera reproject the ribbon between progress samples.
    if (lastFlow == null || !dt || Math.abs(lastFlow - metres) > 5) {
      flow.show(progress.ahead(metres, 175), false);
      lastFlow = metres;
    }
    const stamp = time(elapsed) + ' / ' + time(duration);
    if (clock.textContent !== stamp) clock.textContent = stamp;
    const at = stops.findIndex(m => Math.abs(m - metres) < 1);
    const destination = at >= 0 ? visits[at]?.name : visit?.name || finish;
    const title = state.arrived ? 'Preview complete' : 'Preview · ' + destination;
    if (caption.textContent !== title) caption.textContent = caption.title = title;
    prev.disabled = elapsed <= 0;
    next.disabled = elapsed >= duration;
    seek.value = String(Math.round(10000 * elapsed / duration));
    seek.setAttribute('aria-valuetext', stamp + ' · ' + (metres / 1000).toFixed(2) + ' km');
  }
  function tick(now) {
    if (!playing || closed) return;
    frame = requestAnimationFrame(tick);
    if (last == null) last = now;
    const dt = Math.min(.12, (now - last) / 1000);
    if (dt < 1 / 32) return;
    last = now;
    elapsed = Math.min(duration, elapsed + dt * rate);
    if (elapsed >= duration) run(false);
    else render(dt);
  }
  function run(on) {
    cancelAnimationFrame(frame);
    playing = on;
    label(play, on ? 'Pause preview' : 'Play preview');
    icon(play, on ? 'pause' : 'play');
    last = null;
    render(0);
    if (playing) frame = requestAnimationFrame(tick);
  }
  function visibility() { if (document.hidden) run(false); }
  function stop() {
    closed = true;
    cancelAnimationFrame(frame);
    map.off('resize', align);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
    ui.root.classList.remove('is-previewing');
    dot.remove(); player.remove(); view.remove();
    rider?.stop(); flow?.stop(); panel.stop();
  }
  try {
    flow = routeFlow(map, layer, route.properties.id, color, dark, visits);
    ui.root.classList.add('is-previewing');
    ui.root.append(player, view);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    map.on('resize', align);
    document.addEventListener('visibilitychange', visibility);
    camera();
    run(playing);
    play.focus({ preventScroll: true });
    return { stop };
  } catch (error) {
    stop();
    throw error;
  }
}
