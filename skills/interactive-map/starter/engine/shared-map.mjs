// Private foreground overlay for a Studio session. The host owns consent,
// membership and all location access. This module has no network or GPS APIs.
import { h, clamp, distM, reducedMotion, SELF_COLORS } from './util.js';
import { ACTIVITIES } from './host.js';
import { projectedHeading } from './course.mjs';
import { STALE, EXPIRE, readPositions, memberProgress, detail, move, poseAt, stepProgress } from './shared-fixes.mjs';

const radians = Math.PI / 180;
const FADE_MS = 280;
const STALE_OPACITY = .45;
function elapsed(age) {
  const seconds = Math.max(0, Math.floor(age / 1000));
  if (seconds < 60) return seconds + 's ago';
  return seconds < 3600 ? Math.floor(seconds / 60) + 'm ago' : Math.floor(seconds / 3600) + 'h ago';
}
const compass = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const pointer = () => h('b.uw-course', { 'aria-hidden': 'true',
  html: '<svg viewBox="0 0 24 24"><path d="M12 1 22 22 12 17 2 22Z" stroke="white" stroke-width="1.8" stroke-linejoin="round"/></svg>' });
const palette = [
  ['#f36230', '#a82e16', '#15bfae'], ['#9655ee', '#572ab2', '#d0ed43'],
  ['#00a98f', '#035a59', '#ffcb36'], ['#e04489', '#811b54', '#efedff'], ['#aa7818', '#63400a', '#ffcd31'],
  ['#6366df', '#262f9e', '#e6944a'], ['#427632', '#154c35', '#d5ea6d'], ['#cf4047', '#882333', '#3ad0cc'],
  ['#1587a3', '#16495d', '#deed45'],
].map(([coat, trim, lid]) => ({ coat, trim, lid }));

// During guidance the local GPS marker belongs to the navigation renderer.
// Reserve its actual screen bounds, including the smaller landscape cyclist.
function guidanceBounds(root, dot, origin) {
  if (!dot) return null;
  const rider = root.querySelector('canvas.uw-course-avatar:not([hidden])');
  const r = (rider || dot).getBoundingClientRect();
  const pad = rider ? 4 : 18; // include the heading arrow above the dot
  const x = r.left - origin.left + r.width / 2, size = r.width / 2 + pad;
  const top = r.top - origin.top - pad, bottom = r.bottom - origin.top + pad;
  return {
    x, size, riderHeight: rider ? r.height : 0,
    overlaps: (cx, radius, y1, y2) => Math.abs(cx - x) < radius + size && y2 > top && y1 < bottom,
  };
}

// Measure once per paint, before any marker writes. The toolbar can gain a
// row or switch from text to icons as the map turns or guidance is paused.
function toolbarBounds(fabs, origin) {
  const box = fabs.getBoundingClientRect();
  const left = box.left - origin.left - 6, right = box.right - origin.left + 6;
  const top = box.top - origin.top - 6, bottom = box.bottom - origin.top + 6;
  return {
    left, right,
    overlaps: (x, radius, y1, y2) => box.width && box.height &&
      x + radius > left && x - radius < right && y2 > top && y1 < bottom,
  };
}

// Reserve the full 112px wide name (including a possible +N). The selected
// rider is placed first. Never remeasure the DOM between marker writes.
function coversCaption(caption, x, radius, top, bottom) {
  return caption && Math.abs(caption.x - x) < 56 + radius && top < caption.top + 28 && bottom > caption.top - 2;
}

function placeCaption(toolbar, guide, width, height, x, top, crowd) {
  if (x < 0 || x > width || top < 0 || top + 28 > height) return null;
  let left = 6, right = width - 6;
  if (toolbar.overlaps(x, 112, top, top + 26)) {
    if (x <= toolbar.left - 22) right = Math.min(right, toolbar.left);
    else if (x >= toolbar.right + 22) left = Math.max(left, toolbar.right);
    else return null;
  }
  if (right - left < 112) return null;
  const shift = clamp(0, left + 56 - x, right - 56 - x);
  const center = x + shift;
  if (guide?.overlaps(center, 56, top, top + 26)) return null;
  if (crowd.some(q => coversCaption(q.caption, center, 56, top, top + 26) ||
      (Math.abs(q.x - center) < 56 + q.size && top < q.y + q.size && top + 26 > q.y - 2 * q.size - 10))) return null;
  const transform = shift ? 'translateX(clamp(' + (left - x) + 'px + 50%, 0px, ' + (right - x) + 'px - 50%))' : '';
  return { x: center, top, transform };
}

export function sharedMap({ map, ui, visibleRect, visOffset, zeroPadding, plan, comparable, ownMarker, navigating, busy,
  publicCamera, preferRoute, focus, privacy, onPresence }) {
  const members = new Map();
  const fit = h('button.uw-fit-group', { type: 'button', title: 'Fit group', 'aria-label': 'Fit group',
    html: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M8 16v-1a4 4 0 0 1 8 0v1"/><circle cx="12" cy="8" r="2.6"/></svg>' });
  const roster = h('div.uw-group-members');
  const people = h('button.uw-people', { type: 'button', 'aria-haspopup': 'dialog', hidden: true });
  const bar = h('div.uw-party', { role: 'group', 'aria-label': 'Group location' }, roster, people, fit);
  // A camera target is a member id, null for Fit group, or undefined for free movement.
  let frame, timer, scene, avatar, sceneVersion = 0, prior, target, selfId, activity;
  const active = () => bar.isConnected;
  const now = () => performance.now();
  let pairZoom;
  let awaitingFirstShare = true;
  // Pause sharing can clear the group while the personal GPS camera is
  // still following. A peer-only snapshot may arrive before we share again.
  let rejoin;
  const waiting = () => !!rejoin?.viewer;

  // Move the live buttons into the list so a departure, activity change or
  // expired position is reflected there too. No second copy of the group.
  let picker;
  function closePeople() {
    if (!picker) return;
    people.before(roster);
    picker.close();
    picker.remove();
    picker = null;
  }
  function showPeople() {
    if (picker || members.size < 3) return;
    picker = ui.mapDialog('uw-people-list', 'Follow someone', 'Close people', h('div.uw-party', roster), closePeople);
    picker.showModal();
  }
  people.onclick = showPeople;

  // Show readable controls and 2D pins immediately, even while the optional
  // models are downloading or the device cannot allocate another GL context.
  async function loadModels() {
    const version = ++sceneVersion;
    if (reducedMotion()) return;
    try {
      const [renderer, shapes] = await Promise.all([import('./avatar-scene.mjs'), import('./avatars.mjs')]);
      if (!active() || version !== sceneVersion || reducedMotion()) return;
      avatar = shapes.avatar;
      scene = renderer.createScene(ui.root, invalidate);
    } catch { /* keep the directional pins */ }
  }

  function marker(p) {
    const id = p.id;
    const used = new Set([...members.values()].map(m => m.color));
    const color = p.self ? SELF_COLORS : palette.find(c => !used.has(c));
    const name = h('b', p.name);
    const age = h('em');
    const caption = h('span', name, age);
    const lead = h('i', { 'aria-hidden': 'true', hidden: true });
    // Paint reveals the pin only after projecting the first confirmed fix.
    const pin = h('button.uw-peer', { type: 'button', hidden: true }, lead, pointer(), caption);
    if (p.self) pin.dataset.self = '';
    const title = h('strong', p.name), hint = h('small');
    const figure = h('span');
    const button = h('button.uw-member', { type: 'button' },
      h('span.uw-member-figure', { 'aria-hidden': 'true' }, figure, pointer()), h('span', title, hint));
    button.style.setProperty('--coat', color.coat);
    pin.onclick = button.onclick = event => {
      event.stopPropagation();
      if (event.currentTarget === pin && pin.hasAttribute('aria-haspopup')) return showPeople();
      closePeople();
      select(id);
    };
    if (p.self) roster.prepend(button); else roster.append(button);
    return { pin, button, caption, name, age, lead, title, figure, hint, color };
  }

  // Keep the roster entry, never the point, course or route matcher. The
  // host must continue to confirm this alias in each replacement snapshot.
  function dropPosition(m) {
    if (!m.fix) return;
    m.seenAt = m.fix.time;
    m.alpha = m.toAlpha = STALE_OPACITY;
    m.fix = m.advance = null;
    m.pin.remove();
    m.pin.hidden = true;
    m.pin.removeAttribute('style');
    m.lead.removeAttribute('style');
    m.caption.removeAttribute('style');
    m.pin.removeAttribute('aria-label');
    m.pin.removeAttribute('aria-haspopup');
    delete m.caption.dataset.more;
    m.followSide = m.more = 0;
    m.angle = undefined;
    m.button.classList.remove('has-course');
    m.button.style.removeProperty('--course');
    m.button.disabled = true;
  }

  function remove(id) {
    const m = members.get(id);
    m.pin.remove();
    m.button.remove();
    members.delete(id);
    if (id === target) target = null;
  }
  function labelPin(m) {
    m.pin.setAttribute('aria-label', m.more
      ? 'Show group. ' + m.fix.name + ' and ' + m.more + ' more at this zoom' +
        (m.age.textContent ? '. ' + m.hint.textContent : '')
      : 'Focus on ' + m.button.title);
  }
  function status() {
    const at = now();
    const self = members.get(selfId)?.fix;
    const sharedRoute = comparable();
    const lead = target || (self ? selfId : members.keys().next().value);
    const many = members.size > 2;
    bar.classList.toggle('is-crowd', many);
    people.hidden = !many;
    if (!many) closePeople();
    else if (people.textContent !== members.size + ' people') people.textContent = members.size + ' people';
    fit.disabled = ![...members.values()].some(m => m.fix);
    for (const [id, m] of members) {
      const p = m.fix;
      const stale = !p || p.stale;
      const peer = id !== selfId;
      const waitingForPeer = peer && stale && target === id;
      const who = p?.name ?? m.name.textContent;
      const title = waitingForPeer ? 'Waiting for ' + who + '…' : who;
      const ago = stale && peer ? elapsed(at - (p?.time ?? m.seenAt)) : '';
      const lastSeen = 'Last seen ' + ago;
      if (m.title.textContent !== title) {
        if (waitingForPeer) m.title.replaceChildren(h('span.uw-waiting', 'Waiting'), h('span.uw-member-detail', ' for '),
          h('span.uw-member-name', who), h('span.uw-member-detail', '…'));
        else m.title.textContent = who;
      }
      if (ago && m.hint.textContent !== lastSeen) m.hint.replaceChildren(h('span.uw-member-detail', 'Last seen '), ago);
      m.button.classList.toggle('is-stale', stale);
      m.button.classList.toggle('is-lead', id === lead);
      m.button.setAttribute('aria-pressed', String((!peer && navigating()) || target === id));
      if (!p) {
        m.button.title = title + ' · ' + lastSeen;
        m.button.setAttribute('aria-label', m.button.title);
        continue;
      }
      const direction = p.stale || p.heading == null ? '' : ' · Heading ' + compass[Math.round(p.heading / 45) % 8];
      const name = title + ' · ' + ACTIVITIES[p.activity] + direction;
      // The personal GPS watch may remain live after a shared fix goes stale.
      let hint = detail(p, self, sharedRoute);
      if (ago) hint = lastSeen;
      else if (p.self && ui.tracking && (p.stale || p.arrived || !sharedRoute))
        hint = p.stale ? 'Last shared' : ACTIVITIES[p.activity];
      if (m.name.textContent !== p.name) m.name.textContent = p.name;
      const suffix = ago ? ' · ' + ago : '';
      if (m.age.textContent !== suffix) m.age.textContent = suffix;
      if (m.hint.textContent !== hint) m.hint.textContent = hint;
      const action = waitingForPeer ? title : p.self ? 'Follow my position' : 'Follow ' + p.name;
      const label = action + ' · ' + ACTIVITIES[p.activity] + direction;
      m.button.title = p.stale ? name + ' · ' + hint : name;
      m.button.setAttribute('aria-label', hint === ACTIVITIES[p.activity] ? label : label + ' · ' + hint.replace(/^≈/, 'About '));
      labelPin(m);
      if (m.pin.dataset.activity !== p.activity) {
        m.pin.dataset.activity = p.activity;
        m.figure.replaceChildren(ui.badge('', null, 20, p.activity === 'drive' ? 'car' : p.activity));
        m.needsPortrait = true;
      }
      m.pin.classList.toggle('is-stale', p.stale);
    }
    fit.setAttribute('aria-pressed', String(target === null));
  }

  function pause() {
    if (!active()) prior = null;
    if (rejoin) rejoin = 'hold';
    if (!active() || target === undefined) return;
    target = undefined;
    status();
    invalidate();
  }
  function select(id) {
    if (id && !members.get(id)?.fix) return;
    if (!focus(id === selfId)) return;
    rejoin = null;
    target = id;
    if (!ui.side && ui.snap !== 'peek') ui.setSnap('peek');
    status();
    camera(true);
  }
  fit.onclick = () => select(null);

  function camera(explicit = false) {
    // A resize or new host inset can move the controls even with a paused camera.
    invalidate();
    if (!active() || target === undefined || (!ui.side && ui.snap === 'full')) return;
    const rect = visibleRect();
    const p = members.get(target)?.fix;
    // A missing rider still owns the camera until they return or the
    // viewer chooses a different view. Never jump to the remaining rider.
    if (target && (!p || (p.stale && !explicit))) return;
    const fixes = [...members.values()].map(m => m.fix).filter(Boolean);
    if (!fixes.length) return;
    zeroPadding();
    const framing = !p && fixes.length > 1;
    const following = p || (!framing && fixes[0]);
    const reduced = reducedMotion();
    const duration = reduced || following?.stale ? 0 : explicit ? 430 : 550;
    let options, nextPairZoom;
    if (framing) {
      const points = fixes.map(fix => fix.point);
      const west = points[0][0];
      const xs = points.map(([x]) => west + (x - west + 540) % 360 - 180);
      const ys = points.map(pt => pt[1]);
      const bounds = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
      // Calculate zoom in the exposed rectangle. Apply the asymmetric offset
      // in screen pixels after pitch, so rotation cannot put riders under the sheet.
      const x = (ui.root.clientWidth - rect.width) / 2 + Math.min(42, rect.width * .16);
      const y = (ui.root.clientHeight - rect.height) / 2 + Math.min(58, rect.height * .24);
      const padding = { top: y, bottom: y, left: x, right: x };
      const view = map.cameraForBounds(bounds, { padding, maxZoom: 16.8, bearing: 0 });
      if (!view) return;
      options = { center: view.center, zoom: view.zoom, offset: visOffset(), pitch: reduced ? 0 : 35, bearing: 0 };
    } else {
      const offset = visOffset();
      offset[1] += Math.round(rect.height * .12);
      const heading = p && !p.stale && !reduced ? p.heading : null;
      let zoom = p ? 17.4 : 16.25;
      // On a pitched street two bikes in line can hide each other even
      // 40 m apart. Ease in by half a zoom level per halving of the gap.
      // The gap still closes on screen and the camera settles before a pass.
      if (p?.activity === 'bike' && fixes.length === 2 && !reduced) {
        const other = fixes.find(fix => fix !== p);
        if (other.activity === 'bike') {
          const gap = distM(p.point, other.point);
          const wanted = clamp(.5 * Math.log2(80 / Math.max(1, gap)), 0, .75);
          // Two bikes at the same speed report alternately. Let the gap
          // change a little without making the street pulse every second.
          nextPairZoom = explicit || pairZoom == null ? wanted : clamp(pairZoom, wanted - .08, wanted + .08);
          zoom += nextPairZoom;
        }
      }
      options = { center: following.point, zoom, offset,
        pitch: reduced ? 0 : p ? 55 : 40, bearing: heading ?? (p ? map.getBearing() : 0) };
    }
    pairZoom = nextPairZoom;
    // Match the rider's motion. A second member can update the zoom
    // mid-step without restarting the followed rider's full transition.
    const end = f => f.stale ? 0 : f.start + f.duration;
    const motion = following || fixes.reduce((a, b) => end(a) >= end(b) ? a : b);
    const remaining = end(motion) - now();
    // Another participant can move while the followed rider is stopped.
    // Keep painting their marker without animating an unchanged camera.
    if (!explicit && following && remaining <= 0 && !map.isMoving() &&
        Math.abs(map.getZoom() - options.zoom) < 1e-6 && Math.abs(map.getPitch() - options.pitch) < 1e-6 &&
        Math.abs((map.getBearing() - options.bearing + 540) % 360 - 180) < 1e-6) {
      const { x, y } = map.project(following.point);
      if (Math.hypot(x - ui.root.clientWidth / 2 - options.offset[0], y - ui.root.clientHeight / 2 - options.offset[1]) < .1) return;
    }
    const easing = motion.tail ? t => stepProgress(t * remaining, remaining, motion.tail) : t => t;
    const transition = !explicit && duration && remaining > 0
      ? { duration: remaining, easing, easeId: 'uwGroup' } : { duration };
    map.easeTo({ ...options, ...transition }, { uwGroup: true });
  }
  // An intentional pan, a place card, route guidance or an overview takes
  // ownership immediately. New peer fixes never wrest the camera back.
  // MapLibre also fires movestart immediately before a resize without an
  // event flag. Leave the current person selected across that pair.
  let resizeCount = 0;
  map.on('movestart', e => {
    // Stopping GPS restores the map orientation with uwMe. Preserve that
    // handoff, but let a deliberate pan cancel it even without a group bar.
    if (e.uwGroup) return;
    if (target === undefined && !waiting() && (rejoin !== 'fit' || e.uwMe)) return;
    const before = resizeCount;
    queueMicrotask(() => { if (before === resizeCount) pause(); });
  });
  map.on('resize', () => { resizeCount++; if (active()) camera(); });
  map.on('move', invalidate);

  function invalidate() {
    if (active() && !frame) frame = requestAnimationFrame(paint);
  }
  function setHidden(element, hidden) {
    if (element.hidden !== hidden) element.hidden = hidden;
  }
  function paint(time) {
    frame = null;
    if (!active() || document.hidden) return;
    const width = ui.root.clientWidth, height = ui.root.clientHeight;
    if (!width || !height) return;
    const origin = ui.root.getBoundingClientRect();
    const guide = guidanceBounds(ui.root, ownMarker(), origin);
    const toolbar = toolbarBounds(ui.fabs, origin);
    const reduced = reducedMotion();
    if (scene && !reduced) for (const m of members.values()) {
      if (!m.fix || !m.needsPortrait) continue;
      const image = scene.portrait(avatar, m.color, m.fix.activity);
      // Only a renderer that isn't ready yet should retry. On a failed
      // snapshot keep the activity badge until the activity changes.
      if (image !== undefined) m.needsPortrait = false;
      if (image) m.figure.replaceChildren(image);
    }
    const draw = scene?.begin(width, height) && !reduced;
    const many = members.size > 2;
    const tilt = map.getPitch();
    const pitch = clamp(tilt, 30, 65) * radians;
    // At ground level the perspective scale varies linearly with screen y.
    // Use the map camera (including its padding), not the avatar's display
    // tilt or the follow selection. Keep distant figures readable.
    const centerY = map.project(map.getCenter()).y;
    const focalLength = height / (2 * Math.tan(map.getVerticalFieldOfView() * radians / 2));
    const depth = Math.tan(tilt * radians) / focalLength;
    // A bike is about 2.4 model units tall. Respect the separate GPS rider
    // in guidance, including its compact landscape size.
    const limit = guide?.riderHeight ? guide.riderHeight / 2.5 : Infinity;
    const base = Math.min(clamp(Math.min(width, height) * .075, 21, many ? 22 : 33), limit);
    const seen = [];
    // Keep the selected person at the fix. In a crowd, count nearby
    // people at this zoom instead of spreading figures across streets.
    const first = target || selfId;
    const order = [...members.keys()].sort((a, b) => Number(b === first) - Number(a === first));
    for (const id of order) {
      const m = members.get(id);
      const p = m.fix;
      if (!p) continue;
      const { k, point, heading: course, metres, lean } = poseAt(p, time);
      if (k < 1) invalidate();
      // A stale fix keeps its last pose but loses its live direction arrow.
      // With no measured course, show a named dot instead of aiming a figure.
      const canDraw = draw && course != null;
      const heading = p.stale ? null : course;
      // The direction of travel, relative to this viewer's map. Update the
      // row even for a member who has moved outside the visible viewport.
      const angle = heading == null ? null : Math.round(heading - map.getBearing());
      if (angle !== m.angle) {
        m.angle = angle;
        for (const el of [m.button, m.pin]) {
          el.classList.toggle('has-course', angle != null);
          el.style.setProperty('--course', (angle || 0) + 'deg');
        }
      }
      const xy = map.project(point);
      const size = Math.min(base * clamp(1 + (xy.y - centerY) * depth, .7, 1.25), limit);
      if ((p.self && guide) || xy.x < -size || xy.x > width + size || xy.y < -size || xy.y > height + 2 * size) {
        setHidden(m.pin, true);
        continue;
      }
      const overlapsBody = (q, x) => {
        // Without 3D figures the two pins need only their 44 px tap targets.
        if (!many && !canDraw && !q.model) return Math.abs(q.x - x) < 44 && Math.abs(q.y - xy.y) < 44;
        // A turning camera can swing an overlapping pair just outside the
        // 44px tap target and back. Require a little more room sideways
        // before restoring the figure, without hiding it sooner on approach.
        const bikes = !many && p.activity === 'bike' && q.member.fix.activity === 'bike';
        const bottom = bikes ? .45 : .6;
        const linked = !many && m.followSide;
        const margin = linked ? 5 : 0;
        return Math.abs(q.x - x) < Math.max(44, .6 * (size + q.size)) + (linked ? 12 : 0) &&
          xy.y + size * bottom + margin > q.y - 2 * q.size && xy.y - 2 * size - margin < q.y + bottom * q.size;
      };
      if (many) {
        // A later bike must not cover an earlier rider's name. At this
        // zoom the nearby riders can share the same tap target.
        const group = seen.find(q => {
          const dx = Math.abs(q.anchor - xy.x), dy = Math.abs(q.y - xy.y);
          return (dx < 48 && dy < 64) || (dx < 76 && dy < 26) || overlapsBody(q, xy.x) ||
            coversCaption(q.caption, xy.x, 22, xy.y - size * 2, xy.y + 22);
        });
        if (group) {
          group.more++;
          setHidden(m.pin, true);
          continue;
        }
      }
      // A person behind a control is still available in the group bar.
      // Never move their position to the other side of a street to fit.
      const covered = x => toolbar.overlaps(x, 22, xy.y - 22, xy.y + 22);
      if (covered(xy.x)) { setHidden(m.pin, true); continue; }
      const collision = x => guide?.overlaps(x, Math.max(22, size * .8), xy.y - Math.max(22, size * 2),
        xy.y + Math.max(22, size * .85)) ? guide : seen.find(q => overlapsBody(q, x));
      const nearby = collision(xy.x);
      // A displaced bike can appear on another road. For a true overlap
      // keep a dot at the fix and move only its linked, tappable name.
      let x = xy.x, caption;
      if (nearby) {
        const gap = nearby.size + 62;
        let side = xy.x < nearby.x ? -1 : 1;
        // Small heading corrections can cross the centreline. Hold the
        // label on its side while the fix is within the 44px tap target.
        if (m.followSide && Math.abs(xy.x - nearby.x) < 22) side = m.followSide;
        const offset = side * gap;
        x = [nearby.x + offset, nearby.x - offset].find(v => {
          if (v <= 32 || v >= width - 32 || collision(v) || covered(v)) return false;
          caption = placeCaption(toolbar, guide, width, height, v, xy.y - 12, seen);
          return !!caption;
        });
        if (x == null || Math.abs(x - xy.x) > 2 * gap) { setHidden(m.pin, true); continue; }
        m.followSide = Math.sign(x - nearby.x);
        m.lead.style.width = Math.abs(x - xy.x) + 'px';
        m.lead.style.transform = x > xy.x ? 'scaleX(-1)' : 'none';
      } else m.followSide = 0;
      setHidden(m.lead, !nearby);
      // A tilted figure (including a sideways bike or skis) can extend
      // beyond the button. Use its smaller directional pin at the same fix.
      const model = !nearby && canDraw &&
        !toolbar.overlaps(x, size * 1.4, xy.y - size * 2.4, xy.y + size * 1.2);
      if (model) {
        const yaw = projectedHeading(map, point, course, xy, Math.cos(pitch));
        scene.pose(xy.x, xy.y, size, yaw, pitch);
        avatar(scene.part, m.color, p.activity, metres, lean);
        const fade = clamp((time - m.fadeAt) / FADE_MS, 0, 1);
        m.alpha = m.fromAlpha + (m.toAlpha - m.fromAlpha) * fade * fade * (3 - 2 * fade);
        if (fade < 1 && m.fromAlpha !== m.toAlpha) invalidate();
        scene.draw(m.alpha);
      }
      m.pin.classList.toggle('has-model', !!model);
      m.pin.classList.toggle('is-callout', !!nearby);
      m.pin.style.transform = 'translate3d(' + x + 'px,' + xy.y + 'px,0)';
      m.pin.style.setProperty('--size', size + 'px');
      setHidden(m.pin, false);
      const marker = { x, y: xy.y, size, anchor: xy.x, member: m, more: 0, caption, model, heading };
      // Crowds cluster against captions already placed. For a pair, reserve
      // both bodies first so either rider can have their name above them.
      if (many) label(marker, seen);
      seen.push(marker);
    }
    if (!many) for (const marker of seen) label(marker, seen.filter(q => q !== marker));

    function label(marker, others) {
      const { member: m, x, y, size, model, heading } = marker;
      let below = -12;
      if (!marker.caption) {
        const bottom = model ? size * (.19 + Math.cos(pitch)) : heading == null ? 13 : 18;
        const top = -(model ? size * 2.1 : 18) - 28;
        // Side by side, both normal slots can just graze the other figure.
        // Try a little extra clearance before dropping either name. Keep
        // the same checks against controls and the first person's label.
        const slots = !many && others.length ? [bottom, bottom + 16, top, top - 16] : [bottom, top];
        for (const offset of slots) {
          marker.caption = placeCaption(toolbar, guide, width, height, x, y + offset, others);
          if (marker.caption) { below = offset; break; }
        }
      }
      m.pin.style.setProperty('--below', below + 'px');
      m.caption.style.transform = marker.caption?.transform || '';
      setHidden(m.caption, !marker.caption);
    }
    for (const { member: m, more } of seen) {
      if ((m.more || 0) === more) continue;
      m.more = more;
      if (more) {
        m.caption.dataset.more = '+' + more;
        m.pin.setAttribute('aria-haspopup', 'dialog');
      } else {
        delete m.caption.dataset.more;
        m.pin.removeAttribute('aria-haspopup');
      }
      labelPin(m);
    }
  }

  // Studio keeps opaque aliases stable until the session ends. Remember
  // only the camera choice, never a member object, name or position.
  function waitForReconnect() {
    if (target === undefined || navigating()) return;
    rejoin = { viewer: selfId, target, until: Infinity, roster: !!members.get(target)?.rowUntil };
    target = undefined;
    map.stop();
  }

  function resume(id) {
    rejoin = null;
    if (target !== undefined || busy(id != null && id !== selfId)) return;
    target = id;
  }

  function clear(reconnectingViewer, keepDeadline = false) {
    const reconnecting = reconnectingViewer && reconnectingViewer === (selfId ?? rejoin?.viewer);
    // Only a new host-reported gap interrupts a roster-confirmed wait.
    // Local expiry alone must not buy another eight seconds.
    if (reconnecting && !keepDeadline && waiting() && rejoin.roster) {
      rejoin.until = Infinity;
      rejoin.listed = false;
    }
    if (reconnecting) waitForReconnect();
    const controlled = target !== undefined && !navigating();
    if (active()) {
      if (controlled) map.stop();
      if (members.has(selfId) && navigating()) rejoin = 'fit';
      // A signal gap must not undo the viewer's choice to explore the map.
      else if (!rejoin && target === undefined && !navigating()) rejoin = 'hold';
      closePeople();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      frame = null;
      for (const id of members.keys()) remove(id);
      bar.remove();
      onPresence();
      scene?.destroy();
      scene = null;
      target = pairZoom = undefined;
      selfId = activity = null;
      ui.layout();
    }
    // Pause, leave and hidden frames restore the previous public camera
    // even when a gap has already removed all the markers.
    if (waiting() && reconnecting) return;
    if ((controlled || waiting()) && prior) {
      map.jumpTo(prior, { uwGroup: true });
      privacy(false);
    }
    if (waiting()) rejoin = null;
    prior = null;
  }

  function expire(reconnecting) {
    clearTimeout(timer);
    let next = Infinity, reframe = false;
    const at = now();
    for (const [id, m] of members) {
      const age = at - (m.fix?.time ?? m.seenAt);
      if (age >= EXPIRE && !(m.rowUntil > at)) {
        // The local expiry timer can beat the host's reconnect signal.
        // Never reframe on another stale rider while the fixes age out.
        if (!reframe && members.has(selfId) && [...members.values()].every(m => !m.fix || at - m.fix.time >= STALE))
          waitForReconnect();
        remove(id);
        reframe = true;
        continue;
      }
      if (age >= EXPIRE && m.fix) {
        dropPosition(m);
        reframe = true;
      }
      if (m.fix) {
        m.fix.stale = age >= STALE;
        const alpha = m.fix.stale ? STALE_OPACITY : 1;
        if (m.toAlpha !== alpha) {
          m.fromAlpha = m.alpha ?? alpha;
          m.toAlpha = alpha;
          m.fadeAt = at;
        }
        next = Math.min(next, (m.fix.stale ? EXPIRE : STALE) - age);
      } else next = Math.min(next, m.rowUntil - at);
      if (id !== selfId && (!m.fix || m.fix.stale)) {
        const tick = age < 60000 ? 1000 : 60000;
        next = Math.min(next, tick - age % tick);
      }
    }
    // Keep the deadline while no rows remain. The next snapshot either
    // confirms another outage or applies the original deadline.
    if (!members.size) return clear(rejoin?.viewer, true);
    if (waiting() && rejoin.until <= at) {
      if (!reconnecting) {
        resume(null);
        reframe = true;
      } else {
        rejoin.target = null;
        rejoin.until = Infinity;
      }
    } else if (waiting()) next = Math.min(next, rejoin.until - at);
    status();
    invalidate();
    if (reframe) camera();
    if (Number.isFinite(next)) timer = setTimeout(expire, Math.ceil(next), reconnecting);
  }

  function update(payload, received) {
    const at = now(), snapshot = readPositions(payload, received, at);
    if ((active() && selfId !== payload.selfId) || (waiting() && rejoin.viewer !== payload.selfId)) clear();
    const rosterAware = Array.isArray(payload.lastSeenIds) &&
      payload.lastSeenIds.length + payload.positions.length <= 9 && !payload.reconnecting;
    const missing = new Set(rosterAware ? payload.lastSeenIds.filter(id => id !== payload.selfId && members.has(id)) : []);
    // Expired rows are gone, but the host can still confirm the selected
    // alias. Never recreate its label or marker from an alias alone.
    const pending = waiting() && rejoin.target !== payload.selfId ? rejoin.target : null;
    if (pending && !payload.reconnecting) {
      const listed = rosterAware && at < rejoin.until && payload.lastSeenIds.includes(pending);
      if (listed) {
        rejoin.roster = true;
        rejoin.until = Infinity;
      } else if ((rosterAware || rejoin.listed) && !snapshot.has(pending)) {
        rejoin.target = null;
      }
      rejoin.listed = listed;
    }
    if (!snapshot.size && !missing.size) return clear(rejoin?.listed ? payload.selfId : null, true);
    selfId = payload.selfId;
    const initial = !active();
    const self = snapshot.get(selfId);
    if (self && self.activity !== activity) {
      activity = self.activity;
      preferRoute?.(activity);
    }
    let changed = false;
    for (const [id, m] of members) {
      if (snapshot.has(id)) continue;
      if (!missing.has(id)) { remove(id); changed = true; continue; }
      if (m.fix) { dropPosition(m); changed = true; }
    }
    for (const [id, p] of snapshot) {
      let m = members.get(id);
      if (!m) members.set(id, m = marker(p));
      if (!m.fix) {
        m.button.disabled = false;
        m.pin.style.setProperty('--coat', m.color.coat);
        ui.root.append(m.pin);
      }
      const last = m.fix;
      if (last && last.time - p.time > 250) continue;
      // A missed stretch can include a U-turn. A stationary first fix
      // after a signal break must not revive the old route match or course.
      const resumed = last && (last.stale || at - last.time >= STALE) && at - p.time < STALE;
      if (!last || resumed) m.advance = memberProgress(plan());
      if (last && !resumed && last.point[0] === p.point[0] && last.point[1] === p.point[1] &&
          last.activity === p.activity && last.rawHeading === p.heading && last.accuracy === p.accuracy) {
        last.time = p.time;
        last.name = p.name;
        // A stationary fix can refresh presence, but cannot keep an inferred
        // travel direction alive without any new movement.
        if (p.heading == null && p.time - last.motionTime >= EXPIRE) last.heading = null;
        continue;
      }
      m.fix = move(resumed ? null : last, { ...p, rawHeading: p.heading, motionTime: p.time, ...m.advance(p) }, at, reducedMotion());
      changed = true;
    }
    // Expired roster entries survive only while Studio confirms them.
    for (const [id, m] of members) m.rowUntil = rosterAware && id !== selfId ? received + EXPIRE : 0;
    // A reconnecting snapshot can contain peers before Studio has
    // confirmed this device's membership and sharing grant.
    const reconnecting = payload.reconnecting === true;
    const fresh = fix => !reconnecting && fix && at - fix.time < STALE;
    const freshSelf = fresh(self);
    if (waiting()) {
      // Private viewers have no local fix. Their first confirmed read
      // can restore the group or start the wait for a missing rider.
      const ready = freshSelf || (!self && [...snapshot.values()].some(fresh));
      if (at < rejoin.until && (rejoin.target ? fresh(snapshot.get(rejoin.target)) : ready)) {
        resume(rejoin.target);
        changed = true;
      } else if (ready && !rejoin.listed && rejoin.target !== selfId && rejoin.until === Infinity) {
        // Allow the other rider one fix lifetime. Don't extend it.
        rejoin.until = at + EXPIRE;
      }
    } else if (self && rejoin) {
      // The last GPS view stays private after Stop, so busy() can still be true.
      if (rejoin === 'fit' && target === undefined && !ui.tracking && !ui.card) target = null;
      rejoin = null;
    } else if (initial && !busy() && !rejoin) target = null;
    if (initial) {
      if (publicCamera?.()) prior = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
      privacy(true);
      ui.lensRow.before(bar);
      onPresence();
      loadModels();
      ui.layout();
    }
    // The host may send peers while the viewer is still deciding whether
    // to share. Reveal the map once, never on a reconnect or a later fix.
    if (awaitingFirstShare && freshSelf) {
      awaitingFirstShare = false;
      if (target === null && !busy()) ui.revealSharedMap();
    }
    expire(reconnecting);
    if (changed) camera(initial);
  }
  function changeRoute() {
    pause();
    for (const m of members.values()) {
      if (!m.fix) continue;
      m.advance = memberProgress(plan());
      Object.assign(m.fix, { remaining: null, direct: null, arrived: false, match: null }, m.advance(m.fix));
    }
    if (active()) status();
  }
  function ownMatch(line, timestamp) {
    const me = members.get(selfId);
    if (me && !me.fix.stale && now() - me.fix.time < STALE && Date.now() - timestamp < STALE)
      return me.advance.ownMatch(line);
  }
  return { get active() { return active(); }, update, clear, pause, reframe: camera, changeRoute, invalidate, syncGuidance: status, ownMatch };
}
