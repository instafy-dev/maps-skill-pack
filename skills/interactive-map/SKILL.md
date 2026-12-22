---
name: interactive-map
description: REQUIRED when the answer is a map, or places on one (choosing hotels or areas, places nearby, a trip's stays and sights, recolouring map features). Read .agents/skills/interactive-map/SKILL.md first (uw new <dir> ...). Never hand-write map HTML, embed Google Maps or type coordinates.
routing_keywords: [map, maps, interactive map, map planning, mapplanning, mapplannig, walk, walkable, neighborhood, district, area, hotel, hostel, apartment, airbnb, stay, where to stay, closest, nearest, distance, commute, road trip, trip, travel, travelling, itinerary, day trip, days in, nights in, weekend in, plan a weekend in, see the city, food spots, places, nearby, cafes, coffee, restaurants, gym, office, beach, bike, bicycle, cycling, radtour, meet at, meet up at, group ride, running route, group run, jogging route, group hike, ski map, ski together, ski resort, snowboarding, group location, hike, hikes, hiking, trail map, wanderung, wandern, vandring, noisy, noise, quiet, railways, pins, layers, visualize, air quality, street view, licence, karta, kartan, hotell, hotellen, boende, promenad, närmast, resa, område, stadsdel, kvarter, bo, lugna, nätter, reise, reiseplan, reiseroute, tage in, nächte in, wochenende in, stadtplan, karte von, auf einer karte, auf der karte, mapa, 地図, マップ]
routing_exclusions: [how many days in, number of days in, days in a row, days in advance, how many nights in, wie viele tage in, wie viele nächte in, map an array, map this array, map the array, map my array, map these values, map over an array, map over this array, map over the array, array map, array prototype map, map function, map method, hash map, source map]
context_parent: instafy-skill-router
---

# Interactive map sites

Use `uw <command>` if Instafy's note above lists `uw` on PATH.
Otherwise, including after a full import, run `node .agents/skills/interactive-map/scripts/uw.mjs <command>`
from the space root.
Elsewhere use `node <this skill's folder>/scripts/uw.mjs <command>`.
Keep `--serve-cmd` unchanged.

`--help`, `--json`. Exit 0 OK, 1 error, 2 miss/choice, 3 snapshot skipped, 4 unavailable (continue).

## Rules

1. Never invent places or type coordinates. `geocode` for `--near`/`--center`.
2. Check `add-point`. On exit 2 retry once (better `--query`, `--pick N`, `--osm <id>`), unless "already
   pinned": it is on the map, never pin it again. Still not found: keep going. Never leave an empty map.
3. Verdict, why and area text need `cites`. Numbers need metrics or records. Mark estimates "est.".
   "Not found" on misses. Never say unsafe, dirty, illegal or unlicensed.
4. Keep credits. Auto [icons](reference/config.md#place-icons) unless wrong.
5. Edit `map.config.json`, `style.json`, `custom.js`, `bound.json`, never `engine/` or `"uw"` blocks.
   Fix with `uw set <site> <layer>:<id> …`. Props with words go on stdin (`--props-file - <<'JSON'`, the object, then
   `JSON`): an apostrophe breaks single-quoted JSON.
6. Facts come from pages you read (`instafy web read <url>`, skill `instafy-web-research`; a pin's `source_url` and
   else: `uw cite <url> --grep <what>`); unsourced = unverified. A listing read (what's on) is each item's source:
   pin it by venue (`--layer events --query "<venue>" --name "<item>"`, date in `note`); its own page only for an
   asked value it lacks. Use `uw` for pins/routes. One network command at a time.
   No Google APIs, Nominatim or scraping. Stop at sign-in, CAPTCHA or 429.
7. Never type prices or licence numbers, quote filed rates as prices, permitted hours as opening hours,
   or generalise one register.
8. Overnight stops: `uw new … --expect "Lisbon:3"`. Validate stops and plan.
   Only if they have a room, keep nights and set `"stay_arranged":true` there. Else use `uw stay`.

## Procedure

Hosted turns stop at 10 min: card + map + verdict early.
`uw question` and `uw validate` print the time used and left; under ~3 min left: start nothing slow, reply.
Long jobs: `--detach`, then `uw wait` (exit 75: again).

**Trip** (days or nights somewhere: "3 days in Lisbon", "what to see each day"): `reference/itinerary.md`, not steps
4-8 ("One base" for one place): a Plan tab, days by area, real stays; never days in place notes.
Step 3 first. For named visits in one city read `uw itinerary --help` before research.
Otherwise pin each, then `uw plan --sights`. Finish drafts, verify venues, source and route.
After 2-3, `reference/groups.md` for runs, meetups or groups, `reference/hikes.md` for hikes,
`reference/rides.md` for bike rides (even undated, no hotels).
For trips, runs and rides, show the route first. Then look for [stop photos and reviews](reference/config.md#place-photos-and-reviews) by default.

**Phase A: a useful map (≤ 4 min)**
1. Plan (no tools, never ask: fill gaps for the `Assumed:` line): `kind` (choose-one|find-place|find-area|plan-route|explore),
   `ask` ≤70 chars, 2-5 pins A-E, ≤4 criteria (0-3), lenses (sleep, night, move, morning). Use their language (`--lang sv`).
2. `uw geocode "<district, city>"` → `lng,lat`. Exit 4: omit `--center`/`--near`.
3. `uw new sites/<slug> --title "…" --ask "<ask>" --asked "<places named, not the city>" --center <lng,lat> --zoom 13`
   (`<site>` below), then its card at once, before any lookup (a slow one costs content, never the card):
   `(cd <site> && instafy preview open --title "<title>" --serve-cmd "uw host . --port {port}" --shared-location --start --json)`.
   If `--shared-location` is unknown, retry without that flag only. Save port. Exit 2: check log, retry. Never post preview URLs. Without `instafy`: `uw host <site> --detach`.
   Other maps: `uw fit <site>` + step 9 after pins and at end.
4. `uw add-point <site> --layer hotels --query "<name>, <city>" --near <lng,lat> --id <slug>` per option. Keep each
   `Tell the user` line. Later: `--query "<address>" --name "<name>" --kind hotel`.
5. Top 1-2 needs:
   `uw places <site> --layer mrt --kinds mrt_station --around hotels --radius 800`, same with `--layer cafes --kinds cafe`.
6. `uw enrich <site> --layer hotels --route-to mrt --nearest mrt --count cafes`.
   Licences: run any local lodging register (`uw adapter list --at <lng,lat>`) with `--layer hotels --records`.
7. `uw question <site> --kind choose-one --options hotels --criteria calm_night:3,walk_min_mrt:2,cafes:1,calm_night_area:0
   --lenses sleep,night,move --lens sleep`. Auto door noise (`calm_night`, measured `noise_night_db`).
   Context: `calm_night_area`. Keep pending criteria/lenses.
   A ranks first. "NOTHING MEASURED YET SEPARATES": say "too close to call so far" and follow its next step.
8. `uw fit <site>`, then `uw validate <site> --signal`; fix every error.
9. `instafy preview check --port <port>` (the JSON's `port`; refreshes the card's picture): fix every error it lists;
   open the PNGs it names. Public link only on request (`instafy-frontend-previews`).

**Phase B: refine in order**
Repeat 7-8 each time. Note exit 4 for C.
- Retry PARTIAL layers, then step 6. No shortest/longest claims.
- `uw snapshot <site> --signal` (~45 s, exit 3 skips): fix failures and inspect `snapshots/*.png`.
- Regions: `reference/regions/<country>.md`.
- Calm (1-3 min):
  `uw isochrone <site> --layer walk --from layer:hotels --minutes 10`, `uw feel <site> --around hotels`,
  `uw enrich <site> --layer hotels --feel --feel-within walk`,
  `uw areas <site> --lens quiet_night,lively_night --within walk --options hotels`.
- `uw doorstep <site> --layer hotels`, `uw photos <site> --layer hotels`.

**Phase C: reply** in 3-6 lines. No paths, "validates",
commands, services or exit codes (Overpass, Photon, OSRM, "exit 4"): say it plainly ("the place search was busy");
sources by publisher (OpenStreetMap, Wikipedia) in one line, as `uw validate` lists them; say what is unverified;
never where the map is ("in the Studio preview": its card is under the reply). Start with `uw question`'s verdict (name, why, no letter, then persona),
the `Assumed:` line, what is estimated or partial (PARTIAL: "may be incomplete"), every `Tell the user` line
(a register match: name the listing, never ask to confirm), "Not found yet" searches (they can send an address).

## Later changes

- Match “Museum (map · Day 2 · stop 1)” by name/day/stop. Edit only on request. Keep other days/routes.
- Edit “Open surface” in place. Keep its card. Run `uw validate <site>`, then step 9.
  Verify `mapSelection` files, revision and IDs. `uw set <site> <layerId>:<featureId> --picked <configBlobOid>:<layerBlobOid>`. If stale or unsure, ask to retap.
  Trips: `reference/itinerary.md` "Later changes to a trip"; a day's note: `uw set <site> plan:day1 --note "…"`.
- Other layers show as dots in questions. S1/S2: `"tier":"context"` on busiest layer.
- Actions use `bound.json`, `"bind": true`, handlers (recipe 27).
- No map (a plan, a list, a page of hours or directions): `instafy bind init sites/<slug> --starter timeline|ranked|blank`,
  never a map site.
- Restyle only on request (`basemap.overrides`, `layers[].style`). New `--layer` or `--append`.
  Rerun `enrich`, `areas`, `question` on input changes. Refresh via `uw upgrade <site>`.
- "outside", "mismatch", "far": fix query. Exit 4: retry named item once.

`reference/{config,recipes,data-sources}.md`.
