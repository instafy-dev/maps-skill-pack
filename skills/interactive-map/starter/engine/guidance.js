// Per-watch state only. The saved plan, public layers, presenter stream and URL retain no reroute data.
import { h, distM } from './util.js';
import { streetPreview } from './street-preview.mjs';
import { atTrackEnd, createWalkProgress, MATCH_ACCURACY_M } from './walk-progress.mjs';
import { runMinutes, runPace } from './day-walk.mjs';
import { destinations, reroute, usableFix } from './reroute.mjs';
import { createManeuvers } from './maneuvers.mjs';
import { distance, nextCue, turnPanel, keepScreenAwake } from './turn-panel.mjs';

export function guidance({ flow, ui, readout, route, visits, landmarks, photos, finishName, finishGuidance, complete, trail, mode, draw, recenter, ownMatch }) {
  const line = route.geometry.coordinates, finish = line.at(-1);
  const points = visits.map(v => v?.point);
  const canRoute = complete && destinations(points, finish, 0).length > 0;
  const bike = mode === 'bike', running = mode === 'run';
  const match = (path, stops, turns) => createWalkProgress(path, stops,
    { trail, navigation: !trail && (bike || running || !!turns?.length) });
  let progress = match(line, points, route.maneuvers), activeLine = line, deviation;
  let maneuver = createManeuvers(line, trail ? null : route.maneuvers), cue, panel;
  const release = (bike || running) && keepScreenAwake();
  let uncertain = false, compact = false, arrived = false, departure, ahead;
  let fix, first = 0, next = 0, request, dialog, closed = false, updated = false;
  let notice = '', hideNotice;
  const name = h('span.uw-guidance-name');
  const detail = h('span.uw-guidance-detail', { role: 'status' });
  // Keep the distance with its stop, separate from the next turn and rider gaps.
  const info = h('div.uw-guidance-info', name, h('div.uw-guidance-stage', detail,
    canRoute && readout.querySelector('.uw-gps-hint')));
  const legs = h('div.uw-guidance-legs', { role: 'group', 'aria-label': 'Are you leaving or returning?' },
    h('button.uw-chip.uw-chip-btn', { type: 'button', onClick: () => choose('leaving') }, 'Leaving'),
    h('button.uw-chip.uw-chip-btn', { type: 'button', onClick: () => choose('returning') }, 'Returning'));
  const button = h('button.uw-reroute', { type: 'button', 'aria-haspopup': 'dialog', 'aria-label': 'Reroute', disabled: true }, 'Reroute');
  const finishButton = h('button.uw-guidance-finish', { type: 'button', hidden: true,
    'aria-description': 'Ends your guidance. Location sharing is unchanged.', onClick: finishGuidance }, 'Finish');
  const row = h('div.uw-guidance', info, legs, readout, finishButton);
  if (canRoute) ui.grab.append(row);
  const street = canRoute && landmarks.length && progress.measure
    ? streetPreview({ ui, photos, landmarks, line, progress, mode }) : null;
  button.onclick = ask;
  const label = i => visits[i]?.name || (i === visits.length ? finishName : 'Stop ' + (i + 1));

  // Keep the GPS controls unobstructed. Announce a change once, not on every fix.
  function announce(message) {
    clearTimeout(hideNotice);
    notice = message;
    controls();
    hideNotice = setTimeout(() => { notice = ''; controls(); }, 6500);
  }

  controls();
  function controls() {
    button.disabled = !!request || !usableFix(fix);
    legs.hidden = button.disabled || !progress.canChooseLeg;
    info.hidden = !legs.hidden;
    const action = request ? 'Routing…' : 'Reroute';
    if (button.textContent !== action) button.textContent = action;
    const stage = next === visits.length ? 'Finish' : 'Stop ' + (next + 1) + ' of ' + visits.length;
    const lost = button.classList.contains('is-off-route') ? 'Choose a stop in Reroute' : 'Stop progress unavailable';
    const stageText = uncertain ? lost : stage + (updated ? ' · Rerouted' : '');
    const caption = arrived ? 'Arrived' : notice || (request ? 'Updating route…' : stageText);
    const target = uncertain ? 'Check next stop' : label(next);
    if (name.textContent !== target) name.textContent = target;
    if (detail.textContent !== caption) detail.textContent = caption;
  }

  // Resolve only the current watch, without a new GPS request or a reroute.
  function choose(leg) {
    if (closed || request || !usableFix(fix) || !progress.canChooseLeg) return;
    const focused = legs.contains(document.activeElement);
    recenter(update(fix.point, fix.accuracy, fix.timestamp, leg));
    if (focused && legs.hidden) ui.guidanceTarget()?.focus({ preventScroll: true });
  }

  function update(point, accuracy, timestamp, leg) {
    fix = { point, accuracy, timestamp };
    const usable = usableFix(fix);
    // A confirmed arrival belongs to this watch. Do not start another lap
    // because of a lost fix or a single jump outside the arrival radius.
    // Require two reliable fixes moving away beyond both accuracy circles.
    if (arrived) {
      const gap = usable && accuracy <= MATCH_ACCURACY_M ? distM(point, activeLine.at(-1)) : 0;
      if (gap <= 30 + accuracy) {
        departure = null;
        return null;
      }
      // This is a reference point, not the current fix. Allow a walker
      // time to clear both accuracy circles. A signal gap resets it in stale().
      if (!departure || gap < departure.gap || timestamp - departure.timestamp >= 30000) {
        departure = { ...fix, gap };
        return null;
      }
      if (timestamp <= departure.timestamp || gap - departure.gap <= Math.max(10, departure.accuracy + accuracy)) return null;
      // Reacquire from the two real fixes, even on a loop sharing its entrance.
      progress = createWalkProgress(activeLine, points.slice(first), { navigation: true });
      progress(departure.point, departure.accuracy, true);
      departure = null;
    }
    if (!usable) progress.reset?.();
    // On the first fix only, keep continuity with my own shared ride. A
    // reroute, signal gap or later fix must establish its own match.
    const initial = usable && progress.at ? ownMatch?.(timestamp) : undefined;
    ownMatch = null;
    const state = usable ? progress(point, accuracy, true, initial, leg) : null;
    if (state && !state.offRoute) next = state.next == null ? visits.length : first + state.next;
    // Joining halfway or starting a new line beside a stop can make the visit order
    // unknowable. Keep deviation warnings, without claiming a particular stop is next.
    if (usable && !state?.offRoute) uncertain = !state;
    let off = state?.offRoute;
    if (!state && uncertain) {
      deviation ??= createWalkProgress(activeLine);
      off = deviation(point, accuracy)?.offRoute;
    }
    const along = !off && usable ? state?.along : null;
    cue = progress.at ? nextCue(state, maneuver, visits[next], finishName) : null;
    if (cue && !panel) panel = turnPanel(ui, { bike, running, voice: true, arrivalSummary: canRoute });
    street?.update(along, next);
    ahead = progress.ahead?.(along, mode === 'bike' ? 175 : 105);
    if (ahead) ahead.temporary = updated;
    button.classList.toggle('is-off-route', !!off);
    compact = canRoute && usable && !off;
    arrived = canRoute && !!state?.arrived;
    finishButton.hidden = !arrived;
    if (arrived && dialog?.isConnected) {
      ui.closeDialog();
      finishButton.focus({ preventScroll: true });
    }
    controls();
    if (off) return { text: 'Off route', title: 'Away from the current route' };
    if (trail) {
      if (!Number.isFinite(along)) return usable && accuracy <= MATCH_ACCURACY_M
        ? { text: 'Matching trail…', title: 'Waiting for a clear position on the saved hiking track' } : null;
      if (atTrackEnd(progress.lengthM, along, accuracy, distM(point, finish))) {
        return { text: 'End of track', title: 'Near the end of the saved hiking track' };
      }
      const left = Math.max(0, progress.lengthM - along);
      return { text: distance(left) + ' left', title: 'Estimated distance along the saved hiking track' };
    }
    if (!state) return null;
    if (state.arrived) return canRoute ? null : { text: 'Arrived', title: finishName };
    const toFinish = state.next == null;
    if (toFinish && !canRoute) return null;
    const metres = toFinish && !progress.at ? distM(point, finish) : state.distance;
    // The header already identifies the stop. Maps without it still need the number in the cue.
    const prefix = canRoute ? '' : 'Stop ' + (next + 1) + ' · ';
    return { text: prefix + distance(metres) + (canRoute ? '' : ' away'),
      title: (progress.at ? 'Distance along the route to ' : 'Straight-line distance to ') + label(next) };
  }

  function ask() {
    if (arrived || !usableFix(fix) || request || closed) return;
    const select = h('select.uw-input', { 'aria-label': 'Next stop' },
      uncertain ? h('option', { value: '', selected: true, disabled: true }, 'Choose a stop') : null,
      Array.from({ length: visits.length + 1 }, (_, i) =>
        h('option', { value: String(i), selected: !uncertain && i === next },
          (i === visits.length ? 'Finish' : i + 1) + ' · ' + label(i))));
    const summary = h('p.uw-text');
    const describe = () => {
      dialog.querySelector('.is-primary').disabled = select.value === '';
      if (!select.value) {
        summary.textContent = 'Choose where to go next. Your saved plan stays the same.';
        return;
      }
      const after = visits.slice(Number(select.value) + 1);
      const via = after.length <= 2 ? after.map(v => v.name).join(' and ') : after.length + ' more stops';
      summary.textContent = (Number(select.value) === visits.length ? 'Go directly to the finish.' :
        'Continue ' + (via ? 'via ' + via + ' ' : '') + 'to ' + finishName + '.') + ' Your saved plan stays the same.';
    };
    select.onchange = describe;
    const restoreFocus = () => (button.offsetHeight && !button.disabled ? button : ui.guidanceTarget())?.focus({ preventScroll: true });
    const dismiss = () => { ui.closeDialog(); restoreFocus(); };
    dialog = ui.dialog({
      // Focusing the select opens the iOS picker over the suggested destination.
      focusTitle: true,
      title: bike ? 'Reroute this ride?' : running ? 'Reroute this run?' : 'Reroute this walk?', cls: 'uw-route-dialog',
      body: [h('label.uw-route-next', 'Next stop', select),
        summary,
        h('p.uw-route-disclosure', 'This sends your current position and remaining stops once to routing.openstreetmap.de. The service logs requests.')],
      actions: [{ label: 'Cancel', onClick: dismiss }, { label: 'Update route', primary: true, onClick: () => {
        dismiss();
        calculate(Number(select.value));
      } }],
    });
    describe();
    ui.dialogOnCancel = restoreFocus;
  }

  async function calculate(index) {
    if (closed || request || arrived) return;
    if (!usableFix(fix)) return announce('Waiting for GPS');
    const origin = fix.point;
    const rest = destinations(points, finish, index);
    notice = '';
    clearTimeout(hideNotice);
    request = new AbortController();
    const timer = setTimeout(() => request.abort(), 12000);
    controls();
    try {
      const result = await reroute(running ? 'foot' : mode, origin, rest, request.signal);
      if (closed || arrived) return;
      if (!usableFix(fix) || distM(origin, fix.point) > 35) return announce('Location changed. Try again.');
      const guide = match(result.line, points.slice(index), result.maneuvers);
      guide(origin, fix.accuracy, true, 0);
      draw(result.line);
      activeLine = result.line;
      deviation = null;
      progress = guide;
      maneuver = createManeuvers(result.line, result.maneuvers);
      panel?.reset();
      street?.rerouted(guide.measure);
      first = next = index;
      updated = true;
      // On a direct return the live distance beside this notice already
      // measures the entire trip. With stops it measures only the next leg.
      const total = index === visits.length ? '' : distance(result.metres) + ' · ';
      const minutes = running ? runMinutes(result.metres, runPace(route.properties)) : result.minutes;
      announce('New route · ' + total + minutes + ' min');
      recenter(update(fix.point, fix.accuracy, fix.timestamp));
    } catch {
      if (!closed && !arrived) announce('No update. Route unchanged.');
    } finally {
      clearTimeout(timer);
      request = null;
      if (!closed) controls();
    }
  }

  return {
    action: canRoute ? button : null,
    update,
    get rerouted() { return updated; },
    get weakFix() { return fix?.accuracy > MATCH_ACCURACY_M; },
    get compact() { return compact; },
    get arrived() { return arrived; },
    get path() { return ahead?.points; },
    // The camera can follow a friend while the GPS watch still guides this rider.
    follow(on) {
      panel?.show(cue, !on);
      street?.follow(on);
      flow.show(on ? ahead : null);
    },
    stale() {
      // Some providers report a transient outage between adjacent good
      // fixes. A timed-out fix must never carry a trail match forward.
      progress.reset?.(trail && usableFix(fix));
      ownMatch = fix = departure = ahead = cue = null;
      compact = arrived;
      street?.update(null);
      controls();
    },
    stop() {
      closed = true;
      clearTimeout(hideNotice);
      request?.abort();
      if (dialog?.isConnected) ui.closeDialog();
      flow.stop();
      panel?.stop();
      if (release) release();
      if (updated) draw(null);
      street?.stop();
      row.remove();
    },
  };
}
