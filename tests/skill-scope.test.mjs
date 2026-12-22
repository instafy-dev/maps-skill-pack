// What the skill claims. "Put the hours and the metro route on a small page I can share." loaded this skill (its
// description claimed any request that involves a map, "walks, routes, trips", and "route" was one of its routing
// words), so the turn made a 32-file map site, deleted its index.html and wrote the page by hand, served by `uw host`
// and blind to Studio's theme. The skill now claims a map, or places on one; a page of hours or directions is a page.
// A trip is still its own ("I'm travelling to Kyoto for 5 days, what should I see each day?"): "travel" stays a
// routing word, as "trip" does, and so does "travelling": Instafy's router folds "traveling" and "travels" into
// "travel" but keeps the double l of "travelling" ("travell"), so that request matched no word of any skill.
// Run: node --test tests/skill-scope.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'interactive-map');
const md = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8');
const front = md.slice(0, md.indexOf('\n---', 4));
const description = /^description: (.*)$/m.exec(front)[1];
const keywords = /^routing_keywords: \[(.*)\]$/m.exec(front)[1].split(',').map((w) => w.trim());

test('the description claims a map, or places on one, and no request just because it has a route or a walk in it', () => {
  assert.match(description, /^REQUIRED when the answer is a map, or places on one \(choosing hotels or areas, places nearby, a trip's stays and sights, recolouring map features\)\./);
  assert.doesNotMatch(description, /any request|routes?\b|walks\b|directions|hours|page/i);
  // a way to get somewhere is not this skill's routing word; a trip is
  assert.ok(!keywords.includes('route'), 'routing word "route"');
  for (const w of ['map', 'maps', 'interactive map', 'map planning', 'mapplanning', 'mapplannig', 'trip', 'travel', 'travelling', 'itinerary', 'where to stay', 'nearby']) assert.ok(keywords.includes(w), `routing word "${w}" stays`);
});

test('a page of hours or directions is built as a page, never inside a map site', () => {
  const flat = md.replace(/\s+/g, ' ');
  assert.match(flat, /- No map \(a plan, a list, a page of hours or directions\): `instafy bind init sites\/<slug> --starter timeline\|ranked\|blank`, never a map site\./);
});

test('trip prompts can name a length and a destination without saying "map"', () => {
  for (const phrase of ['days in', 'weekend in', 'see the city', 'tage in', 'wochenende in', 'auf einer karte']) {
    assert.ok(keywords.includes(phrase), phrase);
  }
  for (const word of ['days', 'weekend', 'tage', 'karte']) assert.ok(!keywords.includes(word), word);
  // The runtime reads the first 4 KiB for metadata.
  assert.ok(Buffer.byteLength(front) < 4096);
});

test('calendar questions and common programming uses of map have phrase exclusions', () => {
  const exclusions = /^routing_exclusions: \[(.*)\]$/m.exec(front)?.[1].split(',').map((w) => w.trim()) || [];
  for (const phrase of ['how many days in', 'how many nights in', 'wie viele tage in', 'map an array', 'map this array', 'map these values', 'map function', 'array map', 'array prototype map']) {
    assert.ok(exclusions.includes(phrase), phrase);
  }
  assert.ok(!exclusions.includes('map in javascript'), 'a request to draw a map can name a language');
  assert.ok(exclusions.length <= 32);
});

test('an undated bicycle ride with coffee has a loop workflow and no lodging requirement', () => {
  for (const word of ['bike', 'bicycle', 'cycling', 'radtour']) assert.ok(keywords.includes(word));
  assert.match(md, /reference\/rides\.md/);
  const ride = fs.readFileSync(path.join(SKILL, 'reference/rides.md'), 'utf8');
  assert.match(ride, /--day 1 --mode bike --from base:start --via sights:river --via sights:cafe/);
  assert.match(ride, /30 minutes/);
});

test('running route requests reach pedestrian planning with an explicit pace assumption', () => {
  for (const phrase of ['running route', 'jogging route', 'group run']) assert.ok(keywords.includes(phrase));
  assert.ok(!keywords.includes('run'), 'a command to run software is unrelated to maps');
  assert.match(md, /reference\/groups\.md` for runs/);
  const guide = fs.readFileSync(path.join(SKILL, 'reference/groups.md'), 'utf8');
  assert.match(guide, /--day 1 --mode run --pace 5:30 --from base:start/);
  assert.match(guide, /assumed 6:00\/km/);
  assert.match(guide, /"defaultActivity": "run"/);
});

test('trips and rides prompt the agent to look for photos after the route, without requiring a match', () => {
  const ref = file => fs.readFileSync(path.join(SKILL, 'reference', file), 'utf8');
  assert.match(md, /show the route first\. Then look for \[stop photos and reviews\].* by default/);
  for (const file of ['rides.md', 'itinerary.md']) {
    const guide = ref(file);
    const step = guide.indexOf('config.md#place-photos-and-reviews');
    assert.ok(guide.indexOf('uw route') >= 0 && step > guide.indexOf('uw route'), file);
  }
  const gallery = ref('config.md').split('### Place photos and reviews')[1].split('\n## ')[0];
  assert.match(gallery, /uw gallery <site> --query/);
  assert.match(gallery, /3–5 distinct views/);
  assert.match(gallery, /landmarks aim for 2–4 views/);
  assert.match(gallery, /leave the gallery out/);
  assert.match(gallery, /gallery_url.*even when its images cannot be reused/);
  assert.match(gallery, /Skip it if the traveller\s+opts out/);
});

test('hiking requests lead to the guide-based workflow, including follow-ups', () => {
  for (const term of ['hike', 'hikes', 'hiking', 'trail map', 'wanderung', 'vandring']) assert.ok(keywords.includes(term));
  assert.match(md, /reference\/hikes.md/);
  const hikes = fs.readFileSync(path.join(SKILL, 'reference/hikes.md'), 'utf8');
  assert.match(hikes, /uw hikes .*--file .*--max-minutes/);
  assert.match(hikes, /No match leaves the last map intact/);
});

test('hike and ride guides lead to Outdoor overlays and inspection before a route edit', () => {
  const ref = file => fs.readFileSync(path.join(SKILL, 'reference', file), 'utf8');
  for (const [file, mode] of [['hikes.md', 'hiking'], ['rides.md', 'cycling']]) {
    const guide = ref(file);
    assert.ok(guide.includes('(outdoor.md)'));
    assert.ok(guide.includes(`uw outdoor <site> --mode ${mode}`));
  }
  const outdoor = ref('outdoor.md');
  assert.match(outdoor, /Save to plan.*on this device/);
  assert.match(outdoor, /uw outdoor \S+ --inspect r\d+ --json/);
  assert.match(outdoor, /Never bridge gaps/);
});
