# Trips: stops, stations, stays, trains, days

On a turn that plans a research team (its skill is loaded and the trip meets its threshold), do not build: emit
the plan; the builder lane follows this file later.

Use this for an itinerary: two or more places with nights ("3 nights Taipei, then Hualien…"), or days in one place ("3 days in Lisbon": "One base", right
after step 1). It replaces steps 4-8 of SKILL.md; the hard rules, the card (step 3), step 9 and the turn clock stay.
Where an open-data adapter covers the area (`uw adapter list --at <lng,lat>`: a lodging register) its data comes
first, else OpenStreetMap; read `reference/regions/<country>.md` when there is one (`taiwan.md`).

The traveller wants five answers: where they sleep and why, how they travel and how long it takes, what each day is
for, what is unverified, and one map. Build that, in this order.

## Phase A: the trip on a map (≤ 4 min)

**0. Parse, don't ask.** Never stop to ask, even on a vague ask. Keep what the traveller fixed. Fill only gaps.
Default to 2 adults, mid-range hotels, a balanced pace, the length they gave (none: 7 nights), a start in their
window and stops suited to the season. Use hostels if requested or on a tight budget. Give more nights to stops
with more to do. Check the total. Dates come from `uw plan`. End a loop at its first stop and a one-way trip at
an international airport city. State every filled gap in ONE line including where they fly home from, e.g.
`Assumed: 2 adults, mid-range, arrive Fri 7 May, Porto 3 nights then Lisbon 4 (7 nights), flying home from Lisbon.`

**1. Site.** `uw geocode "<country or first city>"`, then
`uw new sites/<slug> --title "<Country> by train" --subtitle "7–14 May · 7 nights" --ask "<the question in your words, ≤ 60 characters>" --center <lng,lat> --zoom 7 --expect "<Stop>:<nights>,…" --asked "<place>, …"`
(its folder under `sites/`, as every page's, is `<site>` below; write the heading yourself. Include all stops in
`--expect` for validation. Give `--asked`, always: `""` for none).
Then its card at once (SKILL.md step 3), before any lookup. Open views show the first visits automatically.
For named visits, run step 5 after step 3, before research or routes. Finish any draft before the final check.
Next, two or more places: steps 2-6 in `reference/several-stops.md` (read it whole), then Phase B here. One place:
"One base", next.

## One base: days in one place

"3 days in Lisbon", "a weekend in Kyoto", "a day in Porto": one stop and no trains. Step 0 (parse, defaults, the
`Assumed:` line), step 1, Phase B (next) and step 6 (`uw validate <site> --signal`, then SKILL.md step 9) stay;
instead of steps 2-5:

1. **The stop** is the city, never the hotel (`uw plan` refuses a place to stay as a stop): `uw add-point <site>
   --layer stops --query "<City>" --country "<Country>" --kind city --id <slug> --props '{"nights":N}'`. "N days" is
   N nights unless the user gave dates; one day is 0. The plan has a dated day per night and no departure day: they
   leave the day after, which the stay line's dates end on.
2. **Stays**. Only if they say they have a room, skip hotels and use `--props '{"nights":N,"stay_arranged":true}'`
   for that stop in step 1 (existing stop: `uw set <site> stops:<slug> --props '{"stay_arranged":true}'`).
   Pin their starting point in `base`, label an approximate area as such, omit `--stays stays` and set each
   day's `focus` to that pin after step 5.
   Otherwise, in the area you recommend staying in (a page you read says why), from `uw stay`, never from memory:
   `uw geocode "<area>, <City>"`, then
   `uw stay <site> --near <its lng,lat> --near-label "<area>" --stop <slug>` (`--kinds hotel` unless the person asked
   for hostels or said the budget is tight; a reason each). The base is the rank-1 stay; each day starts and ends
   there. Never the area itself as a hotel. No stay found (exit 2 after widening, or exit 4): pin the area as the
   recommendation, labelled as one:
   `uw add-point <site> --layer stays --query "<area>, <City>" --kind area --id <area slug> --props-file - <<'JSON'`, then
   `{"stop":"<slug>","note":"Area to stay in: <why, from the page>","source_url":"<that page>","source":"<site>"}` and
   `JSON` on their own lines (the days start there; no page says why: no note), and the reply says what `uw stay`
   said: none found near it (exit 2), or places to stay not looked up yet (exit 4). `uw validate` fails while a stop's
   only stay is an area and `uw stay` has not looked there (widened to 3000 m when it found none), or while an area's
   note cites no page `uw cite` read.
3. **The places the message names**, pinned first, each with `"asked":true` (Phase B step 1): only one whose own
   name the message says, never one you chose for an area it names. Such an area ("a day around the old town") is a
   day's theme: that day's places come from it (step 4), unmarked; a day it describes is one day: `uw plan …
   --day "<their words>: <id>,<id>"`, the days in the person's order, the words starting with "day N" when they say
   which ("the first day", "on Friday").
4. **Places by area**, before the final plan: per day an area worth the day (a neighbourhood, a district a ride away, a day
   trip), 2-3 sourced places in it (Phase B step 1, with `"stop":"<slug>"`). Never put a place on a day because a list
   had room. Every full day needs two places for the final plan. A short draft (exit 2) is a starting point.
5. **Plan**: `uw plan <site> --stops stops --ids <slug> --nights N --start <date> --stays stays --sights sights,food,daytrips`.
   Every day is a loop from the base: a stop's places are grouped by area (the closest share a day, in walking
   order, the area nearest the base first; every day, the arrival day too, gets a place before any gets a second).
   The reply ("Reply", at the end): the stay with its dates as `uw plan` prints them and the days as `uw validate`
   does, the `Assumed:` line (the dates too, when the person gave none), where to stay and why.

**Days that hang together.** `uw plan` and `uw validate` warn when a day has a place far from its other places, or
nearer another day's ("day places: …"). Move it to the day named, in the items and both days' texts, or rebuild with
`uw plan …` again. A day trip far out of town is judged on its own.

For walking loops, follow “A walk for each day” below. Link each with `uw set <site> plan:day1 --route walk1`.

## Phase B: make it worth following (one step at a time, while the turn clock shows more than ~3 min left)

A plan whose full days say only "Day in …" is not finished. When the ask is what to see or do each day, build the
plan with `--sights`: `uw plan` refuses fewer than two
a day while there is time, and `uw validate` fails while a full day has fewer than two sourced places (one: in the turn
that planned the days, while its clock shows more than ~3 min left; a later turn keeps the days the person changed).
One place a day only when the person asked for it: `uw plan … --per-day 1`. The turn clock prints how many full
days are empty or thin. While any is and time is left, add sights
rather than reply. Sights come from `uw cite` in this turn, never from a browser card. Step 1 comes first.

1. **Sights with sources, 2-3 a full day.** A city's page (its Wikivoyage See/Do, the official tourism site) only
   says which places are worth it; it is never a place's source. Each place's source is the venue's own site, the one
   you cite: `uw cite <its own site> --grep "<its name>"`. That is the attraction's, park's or operator's official site
   (skill `instafy-web-research` ranks sources so, in its "Sources by need"): one you know, or the one `instafy web
   search "<its name>" --chain reference-search --json` lists. Its Wikipedia article only where the turn found no such
   site that names it and can be read. Checked for being current (closures, renovations, seasonal
   hours); that page is its `source_url`, read in this turn (`uw validate` fails while places share one, or while one
   cites a page `uw cite` did not read or that does not name it; `uw add-point` and `uw set` read a `source_url` no
   `uw cite` read themselves, as it would, and refuse one they cannot read, one that does not name the place or that
   another place cites ("cite its own page"); an image is no page). A refused site (it bans agents, robots.txt, a bot
   check) is a plain link, never fetched another way. At most about 2 pages a sight. One place, one pin: a day short of
   places takes another place (`uw add-point` refuses one already pinned, naming its pin). The places the message
   names come first, each with `"asked":true` in its props: `uw plan` keeps it on its day as the person gave it,
   marked not checked until its own page is read (never a place you chose). Then each sight in a command of its own,
   one `uw add-point` per command (chained, one slow lookup held back the sights after it and the plan):
   ```
   uw add-point <site> --layer sights --query "<local-language name>" --country "<Country>" --strict-name --near <that station's lng,lat> --id <slug> --props-file - <<'JSON'
   {"stop":"<station id>","source_url":"<its own site's page>","source":"<site name>","why":"<what the page says to do there>"}
   JSON
   ```
   (props with words in them always go on stdin like this: an apostrophe in single-quoted JSON breaks the command;
   exit 2 = no hit carries the name: retry once with the local name, else list it as unverified; exit 2 "already
   pinned" = it is on the map: never pin it again, the day takes another place; food spots go on `--layer food`, day
   trips on `--layer daytrips --max-km 80`).
   A place the message names is pinned this way first, its pin never joined to its `uw cite` with `&&` (a refused
   page skips the pin, and the place is lost): a page that cannot be read leaves it pinned with no page, marked not
   checked. `uw new … --asked "<place>, …"` (step 1, always given) keeps each place the message names by its own
   name (never an area it names, a kind: "the cathedral", nor the trip's own city, which is its stop); `uw validate`
   fails while one is neither pinned nor listed as not found yet (names compare with case and accents folded:
   "Gdansk" is "Gdańsk"). Looked up by another name (its local-language name), it keeps theirs: `--name "<the message's name>"`.
   A lookup that was busy says how much of the turn is left: retry it now when its line says there is time. One
   still running is never started again: `uw add-point` refuses the same lookup (its id) at once while it runs.
   Once each has finished (an exit code, not still running: wait on one that is, never start it again; `uw plan`
   and `uw validate` name any still running), `uw plan … --sights sights,food,daytrips` with the sights that
   landed (the layers that exist; one not found stays out, in the reply's unverified line): places land on the
   stop's full days with their source links, and each such day's text says what it is for ("Livraria Lello (the
   1906 bookshop) · Eat: Mercado do Bolhão"). Reword a text in the traveller's words if you like (≤ 140 characters,
   nothing its pages do not say; no opening hours or prices from memory); a day still "Day in …" needs places.
   Refused for a day with one place: run the same command again once you looked for more and none could be added;
   it keeps that day, a warning there and in `uw validate`, which the reply names.
   Cite, then pin, then plan: a place pinned with no page is on its day as it is, marked not checked (the reply says
   so), and `uw plan --sights` before the places are pinned is refused. A lookup `uw plan` or `uw validate` names as
   "still running on this site" is waited for (`write_stdin` with its session, until it exits) before the plan: a plan
   made while it runs leaves its place out. A place named by its kind ("the cathedral", "the central market") is the
   city's place of that kind: look it up as that ("<City> Cathedral", the name its page gives it; never another
   church or hall you know better), unmarked, and the reply names the place taken and what it is ("the main market:
   the Alcaicería, a bazaar street"). A sight is never a board or a sign that only
   carries its name: `uw add-point` refuses one (look the place up by its official name).
2. **Train times**, if a timetable page answers it this turn: re-run `uw legs` with `--durations`/`--source`/
   `--source-url`, then `uw plan …` again (each day keeps its own words). Copy the page's own number; a page that gives a
   range ("2 to 3 h") stays a range (`--durations "2h–3h"`), never a midpoint. The operator's timetable or journey
   planner first; a travel guide (Wikivoyage) only when none answers, with `--source "about, per <guide>"`. `legs`
   reads each page again and drops a time it does not state (it prints what the page says): copy that, or leave it.
3. Only when `instafy preview check` was not available or flagged a problem: `uw snapshot <site> --signal` and look
   at the PNGs. A clean preview check is the visual check; do not repeat it, and never run git in the site folder.
4. Optional, if time is left: licence chips on the stays where a lodging register covers the area (`uw adapter
   list --at <lng,lat>`), doorstep photos (`uw photos <site> --layer stays`), what the region file suggests.

**One city with dated visits.** After opening an empty map, `uw itinerary --help` shows how to
pin the base and visits and make a first plan with one command. Check the matches and order.
For an existing plan, `uw route <site> --day 1 --mode foot` builds and links a walking loop from its
focus and visits. Use `--mode bike` for a ride. For an undated ride see [rides.md](rides.md).
To change only one routed day, give its number, all the new `--via` pins and revised `--text`.
A pause without its own pin takes `--pause "1:30-minute coffee break"` after visit 1.

**A walk for each day on foot.** After planning, check each day's `focus` and visit order. For a loop use that
focus at both ends, with one `--via` per pinned visit in order. Skip the base item and text-only pauses.
Use a separate route layer for each day and link it to the day, for example

```
uw route <site> --layer walk1 --mode foot --from base:start --via sights:market --via sights:gallery --to base:start
uw set <site> plan:day1 --route walk1
```

Use the actual layer and pin ids. Repeat for the other walking days. Give the distance and walking time as
estimates from that route, excluding visits and breaks. If routing fails, keep the day and say the walk is unverified.

**Stop details.** Once the plan and any routes are visible, look for
[stop photos and reviews](config.md#place-photos-and-reviews) by default. Start with requested venues,
then the main sights. Do this before the final check, including for a one-day itinerary.

## Research-team handoff (big trips)

When the turn was planned as a research team, workers leave `handoff/<task-slug>/<item-slug>.json` files
(`"schema": "instafy.research@1"`: `item`, `kind` city|product, `summary`, `facts[]` with `source_url` and
`confidence`, `places[]` with `name`, `query`, `kind` hotel|station|sight|food|store, `why`, `source_url` and, for a
lane that covered several stops, `stop`; `legs[]` with `from`, `to`, `mode`, optional `duration_min` (or
`duration_min_range` [lo, hi]) and `source_url`; `unknowns[]`). After `uw new` (step 1), ONE command builds the map:

`uw handoff handoff/<task-slug> --site <site> --apply --detach --route "Porto:3,Lisbon:4" --start 2027-05-07`

It takes several minutes, so it runs as a job: then `uw wait` (prints its output; exit 75 = still running: run
`uw wait` again; never start it twice, never patch the map by hand while it runs). The card is out since step 1,
before the job, so slow lookups cannot end the turn with no card. SKILL.md step 9 comes once the job is done. Each stop is looked up in the
country its handoff file names (`--country` for files without one). It checks every file, re-reads the cited pages (a
place its page does not name loses that source), then runs steps 2-5 itself: per city the station (or the city
centre when no station is found, said in the unverified list; a stop neither placed is tried once more after the
stays), the stays (also in town when the station is far out;
`--centre-stays always|never` overrides), the researched hotels (the pick that matches takes the researcher's reason
and source and becomes the base; one no pick matches is placed only by its own name), the sourced sights, the track,
the legs with sourced durations, the question and the plan. It prints facts per stop (nights, researched sights, the
station's distance from the centre) and per leg (distance, sourced duration, a high-speed line near both ends or not),
the facts for day texts and the unverified list. The route is saved as the map's "expect" first. Exit 3 = a
requested stop is still not on the map: the report starts and ends with `REQUESTED BUT NOT ON THE MAP: <stops and
nights>` and the commands that place them; run them before anything else (`reference/several-stops.md` step 6),
never reply with the shorter route as if it were the trip. The researched sights and food (with the researcher's `why`) are
on the map and in the plan, so the full days already say what they are for. Sights it lists as not on the map
because the place lookup was unavailable come with their exact commands: run them, one per command (then, once each
has finished, `uw plan …` again), before the reply when the turn clock allows; a sight still not placed goes into
its day's text with its source link. A full day never ships empty. Then act on the facts: a stop with full
days and no researched sights gets 2-3 sourced ones a full day (Phase B step 1, then `uw plan …` again); a far station: say
where it is; a leg of about 100 km or more with a high-speed line at both ends: consider its HSR stations (`several-stops.md`
step 2), with "no": conventional train, never mention HSR. Reword day texts with the printed facts where they add
something. Follow **Stop details** above, then `uw validate --signal`, the preview (`several-stops.md` step 6) and the reply. Without
`--apply` it only prints the same steps as commands.
- Coordinates never come from a handoff (it has none): every place goes through `station`, `stay` or `add-point`.
- Names and claims are copied, never improved: a place keeps the name its page gives ("Anping Fort"), and "by the
  station" or "the station-side branch" stands only where a page or `uw stay`'s walk says so.
- `facts[]` with high/medium confidence: day texts (with the fact's source). Low confidence and `unknowns[]`: not on
  the map; they go in the reply's "unverified" line.

## Later changes to a trip

A follow-up ("make it calmer", "dig deeper for every city", "a day trip from each base", "food spots") edits the
open site in place; then `uw validate`, SKILL.md step 9, the reply.
- A walk already drawn with no link to its day can be linked offline. Run the exact `uw set <site> plan:day1
  --route walk1` command from `uw validate`. Check the day's base and order before choosing among alternatives.
  If a visit moves, update the affected routes and times too. Never link an old route that skips or reorders a visit.
- A day's `text` sums up its items; it is never copied into an item. When you rewrite a day, rewrite or remove its
  items in the same edit, so no item contradicts the new text (`uw validate` warns about an item that repeats a
  day's text).
- Places you recommend (a food spot, a day-trip destination, a transfer point) go on the map, each with the page
  that names it (`uw add-point` reads it as `uw cite <page> --grep "<its name>"` would, when no `uw cite` did):
  `uw add-point <site> --layer food|daytrips|sights --query "<local name>" --country "<Country>"
  --strict-name --near <base lng,lat> --props-file - <<'JSON'`, then `{"stop":"<station id>","source_url":"https://…","source":"<site>"}`
  and `JSON` on their own lines (a day trip adds `--max-km 80`; put the page's reason in `"why"`), then into the day as `{"text": "…", "ref":
  {"layer": "food", "id": "…"}, "url": "…"}` and rewrite that day's text to include it. Many days at once:
  `uw plan … --sights sights,food,daytrips` again places them and writes the texts (a day's own words stay: reword
  each to name its new places).
  Prose items are only for how to get there.
- A note for a day ("add a note to day 1: book the tickets ahead"): `uw set <site> plan:day1 --note "<the note>"`,
  the day's own line under its text in the Plan tab (`--note ""` takes it off; `uw plan`, run again, keeps it). Never
  on a place or the stop: their notes show on their cards, not in the day. No such day yet (no plan): say which day
  is short as `uw plan` names it, and offer to add a place there; never ask the person to add one.
- When the ask is per base, per city or per day, check every one against it before replying, and say which got
  nothing and why.
- The departure day keeps its plan text unless you have something sourced for it.
- Moving a place to another day: move its item and reword both days' texts in the same edit (never `uw plan`
  again for it: it groups the days by area again, which undoes the move); `uw validate` says when a day's places
  are far apart or one is nearer another day's.
- Dropping a place, only when the person asks: `uw set <site> <layer>:<id> --remove` (one they named: `--unset asked
  --remove`), then remove its item and reword its day's text. Never remove a place the person named, or one pinned to
  see, to get past a refusal or a failing check: it gets its own page (Phase B step 1), and one the person named stays
  on its day as it is (`"asked":true`: `uw plan` counts it, marked not checked while no page was read).
- Rail track still missing (the legs are arcs): run the lines/legs retry first (`reference/several-stops.md` step 4).
- Changing a place's note or reason: keep its sourced facts (the walk, the register line) and add to them; never
  replace them with an "unverified" paragraph (that goes in the reply's unverified line).
- Swapping a stop when a lookup exits 4: keep the current stop, say the place lookup is busy and that they can ask
  for the swap again; never half-swap.
- Quiet nights, light sleepers, "which hotel is quietest": answer on the open site in the same turn from what can be
  measured, per base: `uw feel <site> --around stays`, then `uw enrich <site> --layer stays --feel` (each stay's
  `calm_night` and `noise_night_db`, estimates at its door). Pick the calmest by that measure and say why in place terms (side street or main road, distance from the tracks), suggest asking for a high,
  street-away room, and reply with "Assumed: quiet from street and rail surroundings, not guest reviews". Review and
  booking sites refuse automated reads: never fan out to retry them; never a bare "can't confirm".

## Reply (Phase C for trips)

Write for the traveller, 5-8 short lines. The first line follows `uw validate`'s last: after "not done: …" it says
what is not done ("the plan is a draft: Tuesday has nothing to see yet"), never that the map or the plan is set or
done.
1. The route with nights and dates, as `uw plan` prints it ("Route for the reply"; one stop: "Stay for the reply"):
   `<Stop> <nights> → <Stop> <nights> → … (<n> nights, <first date> – <last date>)`. The night split is part of the
   answer: always state it.
   Several stops: each stop's days to see, as `uw plan` prints them ("Days to see at each stop"): "N days, D in each"
   are D days with things to see in each city, so say the split, and why a stop has fewer ("<Stop>: one day to see,
   <day> is the ride there").
   Check it against the stops asked for (step 0): one that is not on the map is named right after the route, with its
   nights and why ("<Stop> (2 nights) is not on the map yet: the place lookup was down; ask me to add it").
2. The `Assumed:` line from step 0: only what you filled in, the dates too when the person gave none. A reply that
   names a short day keeps it. Every day the person asked for is planned or named: one the plan has no day for
   (dates of three days over two nights: "5–7 March") is the day they travel ("Sun 7 Mar: you leave; nothing
   planned"), never left out.
3. Where to sleep: one stay per stop with its reason (name, walk to the station, and what a page said about it),
   e.g. `Porto: Hotel X (4 min walk from São Bento, quiet side street)`; where the base is not a walk from the
   station, say how far and how ("Taitung: Hotel Y, 6 km from the station: taxi or local bus"), as each base line
   does (it names the station's distance whatever the stay was found near). A stay tagged five stars is named so
   when the `Assumed:` line says mid-range ("Hotel Z, a 5-star hotel"); nothing judged a stay good unless a page
   you cited says so.
4. Trains: what is sourced (durations with their timetable, the hour of arrival where the leg gives one) and what is
   an estimate: said as one, with the range the plan gives ("about 2–3.5 h by train, an estimate"), never as a time;
   a day that counts only on one is said so, with the timetable to check first. "Check the timetable", linked only
   where the leg links one (its card's "Timetable ↗").
5. Each day as `uw validate` printed it last ("Days for the reply, as the plan stands now": copy them; no place it
   does not name; one not checked is said so, a checked one may name its source),
   with highlights or warnings worth acting on (a closure, a pass to buy) only from the pages you opened. When the
   time ran out with `uw validate` failing, or naming a full day with one place to see, say plainly what is missing,
   as the last `uw plan` and `uw validate` name it ("<day> has nothing to see yet", "<day> has one place to see", "no
   days yet: <day> needs one more place", "<place> is not checked yet", "<place> you named is on no day"), never with
   a cause they do not give. Never ask the person to add a place: say which day is short and offer to add one.
   Each short day is named in plain words, by its date and what it has ("Sun 22 Nov has one place to see: <place>"),
   one `uw plan` kept too; never "the sights need pages of their own". A place the message named by its kind: say
   which place was taken ("the cathedral: <its name>").
6. `Sources:` in one line, as `uw validate` lists them ("Sources for the reply"): who publishes what the map cites
   (e.g. "OpenStreetMap, Wikipedia, the national park's site", a lodging register, a timetable), no other. A city
   guide or a page read only for ideas, which no place cites, is never one the reply names.
7. `Unverified:` prices and availability (never checked), train times not sourced, anything `uw validate` lists as
   not found yet, handoff unknowns.

Never in the reply: file or folder names (not the handoff or site folder either: "Research details: handoff/…" helps
nobody), command names, lookup services (Overpass, Photon, OSRM) or exit codes, layer ids (`stays:…`),
"validates"/"valid", internal scores, where the map is ("available in the Studio preview": its card shows under the
reply). A lookup that was busy is said in plain words ("the place search was busy"). A builder's final summary
follows the same rule: the lead copies it.
