import test from 'node:test';
import assert from 'node:assert/strict';
import { toPhoto } from '../skills/interactive-map/scripts/lib/cmd-photos.mjs';
import { approachPhoto, approaches } from '../skills/interactive-map/starter/engine/street-preview.mjs';
import { streetViewSrc } from '../skills/interactive-map/starter/engine/street-view-src.mjs';
import { createWalkProgress } from '../skills/interactive-map/starter/engine/walk-progress.mjs';

// A northbound approach, with distances in metres from the start.
const p = (north, east = 0) => [11.398 + east / 75460, 47.263 + north / 111195];
const line = [p(0), p(350)], target = p(100);
const { measure } = createWalkProgress(line, [target]);
const host = 'https://panoramax.openstreetmap.fr';
const datetime = new Date(Date.now() - 86400000).toISOString().slice(0, 10) + 'T12:00:00Z';
function frame(azimuth, fov = 80, coordinates = p(75)) {
  const id = 'aabbccdd-1234-4abc-8765-123456789abc';
  const base = host + '/derivates/aa/bb/cc/dd/' + id.slice(9);
  return toPhoto({
    id, geometry: { type: 'Point', coordinates }, links: [{ rel: 'via', href: host, instance_name: 'osm-fr' },
      { rel: 'license', href: 'https://creativecommons.org/licenses/by-sa/4.0/' }],
    providers: [{ roles: ['producer'], name: 'Example' }],
    assets: { thumb: { href: base + '/thumb.jpg' }, sd: { href: base + '/sd.jpg' } },
    properties: { datetime, license: 'CC-BY-SA-4.0',
      'pers:interior_orientation': { field_of_view: fov }, ...(azimuth === undefined ? {} : { 'view:azimuth': azimuth }) },
  }, target);
}
const entry = photo => ({ status: 'found', target, photo });

test('Street View accepts only shared Google panorama embeds', () => {
  const src = 'https://www.google.com/maps/embed?pb=!4v123!6m8!1m7!1sDemo';
  assert.equal(streetViewSrc(src), src);
  for (const raw of [
    null, {}, '', src + '&key=placeholder', src + '#fragment', src + ' '.repeat(2), src + 'x'.repeat(2048),
    src.replace('www.google.com', 'www.google.com@example.org'), src.replace('https:', 'http:'), src.replace('google.com', 'google.com.example.org'),
    'https://www.google.com/maps/@?api=1&map_action=pano', 'https://www.google.com/maps/embed?pb=!1m18!1m12',
  ]) assert.equal(streetViewSrc(raw), null, JSON.stringify(raw));
});
const choose = (photo, props) => approachPhoto({ ...entry(photo), ...props }, target, 100, measure);

test('Panoramax keeps true north distinct from missing or invalid camera headings', () => {
  for (const bad of [undefined, null, '', '  ', false, -1, 361, 'unknown']) {
    const photo = frame(bad);
    assert.equal(photo.heading, null);
    assert.equal(photo.yaw_to_item, null);
    assert.equal(photo.facing, false);
    assert.equal(choose(frame(bad, 360)), null);
  }
  for (const heading of [0, '0', 360]) {
    const flat = frame(heading);
    assert.equal(flat.is_360, false);
    assert.equal(flat.heading, Number(heading));
    assert.equal(choose(flat), flat);
  }
});

test('flat approaches must face the target, panoramas must rotate toward it', () => {
  const flat = frame(355), pano = frame(270, 360);
  assert.equal(choose(flat), flat);
  assert.equal(pano.yaw_to_item, 90);
  assert.equal(choose(pano), pano);
  assert.equal(choose({ ...pano, yaw_to_item: -90 }), null);
  assert.equal(choose({ ...pano, yaw_to_item: null }), null);
  const backwards = { ...frame(180), facing: true };
  assert.equal(choose(backwards), null, 'a search result alone does not prove direction');
  assert.equal(choose(backwards, { alternates: [pano] }), pano);
});

test('rejects stale targets, different streets, passed cameras and inconsistent distances', () => {
  const flat = frame(0);
  assert.equal(choose(flat, { target: p(110) }), null);
  assert.equal(choose(flat, { searched: { radius_m: 15 } }), null);
  assert.equal(choose(frame(335, 80, p(75, 12))), null, 'parallel street within the search radius');
  assert.equal(choose(frame(180, 80, p(117))), null, 'looking back from beyond the stop');
  assert.equal(choose(frame(0, 80, p(55)), { searched: { radius_m: 100 } }), null);
  assert.equal(choose({ ...flat, distance_m: 9 }), null);
  assert.equal(choose({ ...flat, elevated: true }), null);
});

test('background previews require dated credits and trusted media and viewer URLs', () => {
  const flat = frame(0);
  for (const change of [
    { author: ' ' }, { licence: null }, { captured_at: '2000-01-01' }, { captured_at: '2999-01-01' },
    { thumb_url: 'https://panoramax.openstreetmap.fr.example.org/thumb.jpg' },
    { sd_url: 'http://panoramax.openstreetmap.fr/sd.jpg' }, { viewer_url: 'https://example.org/' },
  ]) assert.equal(choose({ ...flat, ...change }), null, JSON.stringify(change));
});

test('approaches use saved entrances and viewpoints, respect link choices and sort along the route', () => {
  const flat = frame(0);
  const photos = { cfg: {}, covers: layer => layer === 'pins', entry: ref => ref === 'pins:cafe' && entry(flat) };
  const item = { layer: 'pins', ref: 'pins:cafe', props: { entrance: target } };
  const visit = { point: p(100, 8), item, index: 0, name: 'Café', street: true };
  const note = { point: p(50), name: 'Turn', street: true };
  const [turn, stop] = approaches([visit, note, { ...note, point: p(80, 30) }], line, measure, photos);
  assert.equal(turn.name, 'Turn');
  assert.equal(stop.photo, flat);
  const params = new URL(turn.link.url).searchParams;
  assert.equal(params.get('heading'), '0');
  assert.equal(params.get('viewpoint'), p(38).reverse().map(v => Number(v.toFixed(6))).join(','));

  const custom = { ...item, props: { sv_viewpoint: [11.39, 47.26], sv_heading: 128 } };
  const [fallback] = approaches([{ ...visit, item: custom }], line, measure, photos);
  assert.ok(!fallback.photo, 'the old photo belongs to another entrance');
  const link = new URL(fallback.link.url);
  assert.equal(link.searchParams.get('viewpoint'), '47.26,11.39');
  assert.equal(link.searchParams.get('heading'), '128');
  const linksOnly = { ...photos, cfg: { viewer: 'link' } };
  assert.ok(!approaches([visit], line, measure, linksOnly)[0].photo);
  assert.deepEqual(approaches([{ ...visit, street: false }], line, measure, linksOnly), []);
  assert.deepEqual(approaches([{ ...visit, street: false }], line, measure, { ...photos, covers: () => false }), []);
});

test('only continuous, reliable fixes expose progress, including the leg after the last visit', () => {
  const update = createWalkProgress(line, [target]);
  assert.equal(update(p(0), 5).along, undefined);
  assert.equal(Math.round(update(p(35), 5, true).along), 35);
  assert.equal(update(p(40), 30, true).along, undefined);
  assert.equal(update(p(45), 80, true), null);
  const drift = update(p(55, 60), 5, true);
  assert.ok(drift.offRoute && drift.along === undefined);
  assert.equal(update(p(80), 5, true).next, 0);
  assert.equal(update(target, 5, true).next, null);
  assert.deepEqual(update(p(300), 5, true), { offRoute: false, next: null, distance: null },
    'keep finish guidance across a gap without jumping to a later landmark');
  assert.equal(Math.round(update(p(150), 5, true).along), 150);
});

test('an out-and-back cannot assign a shared landmark or camera to just one leg', () => {
  const path = [p(0), p(200), p(0)];
  const { measure } = createWalkProgress(path, [path[1]]);
  assert.equal(measure(target), null);
  assert.equal(measure(null), null);
  assert.equal(approachPhoto(entry(frame(0)), target, 100, measure), null);
  assert.deepEqual(approaches([{ point: target, street: true }], path, measure), []);
});

test('a saved walk with only landmark notes can match its first approach', () => {
  const update = createWalkProgress(line);
  assert.equal(update(p(190), 6, true).along, undefined);
  assert.equal(update(p(0), 6, true).along, 0);
  assert.equal(Math.round(update(p(50), 6, true).along), 50);
});
