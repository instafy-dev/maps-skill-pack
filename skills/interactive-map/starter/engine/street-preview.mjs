// Plan the approach from saved geography only. The watch supplies a distance along
// that line, never a camera position, search query or external viewpoint.
import { along, cumulative, distM, fmtMonth, h } from './util.js';
import { buildLinks } from './links.js';

const pair = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
  Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
function bearing(a, b) {
  const east = (b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180);
  return (Math.atan2(east, b[1] - a[1]) * 180 / Math.PI + 360) % 360;
}
const angle = (a, b) => Math.abs((a - b + 540) % 360 - 180);

// Background requests are limited to known Panoramax hosts. Other federated
// instances are still available from the place card.
const media = url => typeof url === 'string' && /^https:\/\/(?:panoramax\.(?:openstreetmap\.fr|osm\.tw|ign\.fr)|api\.panoramax\.xyz)\//.test(url);
export function approachPhoto(entry, target, at, measure, radius = 40) {
  if (entry?.status !== 'found' || !pair(entry.target) || distM(entry.target, target) > 2) return null;
  const limit = Math.min(40, entry.searched?.radius_m ?? radius);
  const candidates = [entry.photo, ...(Array.isArray(entry.alternates) ? entry.alternates : [])];
  return candidates.find(p => {
    if (!p || ![p.id, p.author, p.licence].every(s => typeof s === 'string' && s.trim()) ||
        !media(p.thumb_url) || !media(p.viewer_url) || (p.sd_url && !media(p.sd_url))) return false;
    const age = Date.now() - Date.parse(p.captured_at);
    if (!fmtMonth(p.captured_at) || !(age >= 0 && age <= 6 * 365.25 * 86400000)) return false;
    const camera = [p.lng, p.lat];
    if (!pair(camera) || p.elevated || p.facing !== true || !Number.isFinite(p.heading) ||
        p.heading < 0 || p.heading > 360 || !Number.isFinite(p.distance_m)) return false;
    const distance = distM(camera, target), hit = measure(camera);
    if (!hit || hit.offset > 10 || hit.along > at - 2 || at - hit.along > limit + 10 ||
        !(distance <= limit) || p.distance_m < 0 ||
        p.distance_m > limit || Math.abs(distance - p.distance_m) > 2) return false;
    const direction = bearing(camera, target);
    if (p.is_360 === true) return Number.isFinite(p.yaw_to_item) && Math.abs(p.yaw_to_item) <= 180 &&
      angle((p.heading + p.yaw_to_item + 360) % 360, direction) <= 5;
    return p.is_360 === false && angle(p.heading, direction) <= 40;
  }) || null;
}

export function approaches(landmarks, line, measure, photos) {
  const lengths = cumulative(line);
  return landmarks.flatMap(({ point, item, name, street, index }) => {
    const hit = measure(point);
    if (!hit || hit.offset > (index == null ? 12 : 40) || hit.along < 5) return [];
    const props = item?.props || {};
    const target = pair(props.entrance) ? props.entrance : point;
    const viewpoint = pair(props.sv_viewpoint) ? props.sv_viewpoint :
      along(line, (hit.along - 12) / lengths.at(-1), lengths).slice(0, 2);
    const heading = Number.isFinite(props.sv_heading) ? props.sv_heading : bearing(viewpoint, target);
    const link = street && buildLinks({ sv_viewpoint: viewpoint, sv_heading: heading }, target, { show: ['streetview'] })[0];
    const photo = item && photos?.covers(item.layer) && photos.cfg.viewer !== 'link' &&
      approachPhoto(photos.entry(item.ref), target, hit.along, measure, photos.radius);
    return photo || link ? [{ at: hit.along, point, target, item, name, index, photo, link }] : [];
  }).sort((a, b) => a.at - b.at);
}

export function streetPreview({ ui, photos, landmarks, line, progress, mode }) {
  const cues = approaches(landmarks, line, progress.measure, photos);
  if (!cues.length) return null;
  let active = cues;
  const wrap = h('div.uw-street', { hidden: true });
  const card = h('div.uw-street-card');
  wrap.append(card);
  ui.sheet.querySelector('.uw-gps-bar').after(wrap);
  let current, shown = null, timer, opener, position, next, following = true;
  const dismiss = h('button.uw-street-dismiss', { type: 'button', 'aria-label': 'Dismiss street preview', onClick() {
    current.dismissed = true;
    if (current.index != null) for (const cue of cues) if (cue.index === current.index) cue.dismissed = true;
    current = null;
    render();
    ui.guidanceTarget()?.focus({ preventScroll: true });
  } }, '×');

  function render() {
    const cue = following && current || null;
    if (shown === cue) return;
    shown = cue;
    card.replaceChildren();
    wrap.hidden = !cue;
    if (cue) {
      const { photo, link, name, image, item } = cue;
      const title = h('b', name);
      const labeled = cue.index == null || name !== item?.name;
      const scene = ui.streetView?.action(item, link, name);
      if (image) {
        const open = h('button.uw-street-open', { type: 'button', 'aria-label': 'Open street photo near ' + name,
          onClick: () => { opener = open; photos.open({ ...item, name }, photo, open); } },
        image, h('span', title, h('span', photos.overlayText(photo))));
        card.append(open, dismiss, photos.credit(photo, 'uw-street-credit'));
      } else if (scene) {
        card.append(h('button.uw-street-open.uw-street-scene', { type: 'button', onClick: scene.onClick,
          'aria-label': 'Open Street View near ' + name }, labeled ? title : null, h('span', 'Street View')), dismiss);
      } else {
        card.append(h('a.uw-street-open', { href: link.url, target: '_blank', rel: 'noopener noreferrer',
          'aria-label': 'Open Google Street View near ' + name + ' in a new tab' },
        labeled ? title : null, h('span', labeled ? link.label : 'Open in Google Street View ↗')), dismiss);
      }
    }
    ui.layout();
  }

  // Fetch only small, preselected thumbnails in plan order at Follow me, spaced
  // independently of GPS. Keep the full image and all Google traffic behind a tap.
  const queue = cues.filter(c => c.photo);
  function preload() {
    const cue = queue.shift();
    const img = h('img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.onload = () => {
      cue.image = img;
      if (shown === cue) shown = null;
      select();
    };
    img.src = cue.photo.thumb_url;
    if (queue.length) timer = setTimeout(preload, 550);
  }
  if (queue.length) preload();

  // A stationary user may get no second fix while a photo is loading.
  function select() {
    current = Number.isFinite(position) && active.find(c => !c.dismissed && (c.image || c.link) &&
      (c.index == null || c.index === next) && position <= c.at && c.at - position <= (mode === 'bike' ? 100 : 60));
    render();
  }

  return {
    // A reroute may approach a stop from the other side. Drop plan-specific
    // imagery and junctions. Only a public pin or an authored viewpoint can
    // leave the browser, even if the new path starts just outside the door.
    rerouted(measure) {
      active = [];
      for (const cue of cues) {
        if (!measure || cue.index == null || !cue.link || cue.dismissed) continue;
        const hit = measure(cue.point);
        if (!hit || hit.offset > 40) continue;
        const link = buildLinks(cue.item.props, cue.target, { show: ['streetview'] })[0];
        active.push({ at: hit.along, index: cue.index, item: cue.item, name: cue.item.name, link });
      }
    },
    update(along, index) {
      position = along;
      next = index;
      select();
    },
    follow(on) { following = on; render(); },
    stop() {
      clearTimeout(timer);
      position = shown = current = null;
      if (opener && photos?.viewer?.opener === opener) photos.close(true);
      wrap.remove();
    },
  };
}
