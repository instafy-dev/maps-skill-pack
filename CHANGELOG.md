# Changelog

All notable changes to this pack. Versions follow [semantic versioning](https://semver.org/); the release tag is
`v<version>` and `skills/interactive-map/.instafy-pack.json` carries the same version.

## 0.1.45 (unreleased)

- **Load trail tools only on trips.** Maps without a trip skip two script requests and still support
  relief and 3D terrain. Hiking plans load elevation profiles and trail links on demand. A saved route
  remains usable if the optional controls cannot load.

- The plugin manifest now declares that Maps needs no setup settings and makes no external
  writes. It names its guide with `skill` and drops the unused `homepage` field.

## 0.1.44 (2026-12-23)

- **Follow a group in Studio.** Join privately, then choose a person to follow or fit the group on screen.
  Sharing your own position requires a separate choice. Group positions stay out of map files and chat.
  With a compatible host, use `instafy preview open --shared-location` to show the sharing control.
  If an older CLI rejects the flag, retry without it.

- **See when a rider loses signal.** A dashed ring shows the age of a stale fix. The marker disappears
  after eight seconds. The camera can resume following after a fresh fix in the same session. Pan or
  select a different view to cancel. A pause or departure removes the marker when Studio reports it.

- **Edit the place you picked.** `uw set` updates an inline feature directly in `map.config.json`, even when
  an old layer file contains a place with the same ID. It refuses ambiguous IDs and remote layers. Saving a map
  also preserves commas and spacing within names and other strings.

- **Keep the same place selected after a live update.** A supporting Studio viewer can recheck an open place
  card against the original tap when another layer changes. The map sends fresh file identities for that check.

- **Use the map kit you imported.** The guide and CLI now show how to create and upgrade maps from a full
  import when Instafy's built-in `uw` points to another version.

- **Reopen a map where you left it.** A supporting Studio viewer can restore the camera and your layer switches
  when the same chat reopens in the same browser tab. A shared link or a change you make while the map opens
  takes priority. The viewer stops saving changes after using location or follow mode. Existing maps can pick up
  the new engine with `uw upgrade`.
- **Point to a place in chat.** A supporting Studio viewer can use a click on the map or in Places to identify
  the feature and the exact map files you saw. An ambiguous pick asks for a fresh selection. Dropping a pin
  clears the chat target without passing its location to chat.

## 0.1.43 (2026-12-11)

- **The days a person describes come in the order given.** "Day 1 the old town, day 2 the museums, day 3 the beach"
  gave the first day the beach: `uw plan --day` filled a trip's first day last. It chooses the same days as before and
  now gives them out by date, in the order given. Words that start with "day N" take the plan's day N, as `uw set …
  plan:day<N>` counts them, also when the plan runs again or the trip moves. A number the plan does not have, one given
  twice, or a travel day's is said (JSON `not_day`), and that day goes with the others. On a trip that comes back to a
  city, a described day was split over both visits; it now stays whole, on the first visit with a day free. The city's
  last visit now takes all of its places still left: it took only its share, and one stayed on no day beside a day of
  two.
- **A day described before is no longer dropped without a word.** A `--day` replaces all the days given before, and a
  turn that gave only the day the person added lost the one they had described first. A day not given again is now
  named, with the `--day` that keeps it (JSON `no_longer_described`). A refusal of a described day short of places says
  that the place added for it goes in its `--day` too: the same command run again was refused again.
- **A guessed ride gives no hour.** A mountain line that takes most of a day read "about 1.5–2.5 h by train … leave by
  mid-morning, arrive around 12:45". Only a leg with a given time (a timetable's or the person's) now says when it
  arrives. A guessed ride keeps its range and its places, and "Days to see at each stop" names each day that counts
  only if the ride is as short as estimated, for the reply to say with the timetable to check first (JSON
  `on_an_estimate`).
- **A timetable's "2-3 h" reads 2h–3h.** `uw legs --durations "2-3h"` gave "2 min–3h". A first number with no unit is in
  hours too when the second is, while the range stays in order ("45-1h" stays 45 min–1h).
- **A pin's district costs one short wait, not one a pin.** While the main map-data server hung, each pin waited 6 s
  for the small line under its name, and a server that refused that lookup was closed to `uw stay` for ten minutes. A
  server now gets 3 s, then the next one is asked; one that hangs, is busy or refuses is not asked for districts again
  that turn, and no other command is held back.
- **A pin's area stays one the person can read.** "Xinyi District" became "西村里", the finest area around the point by
  its local name. The address's own district now counts at any administrative level from 6 to 11 when it holds the
  point (the finest area stays one at 9 to 11), and an English name is never replaced by one in another script.
- **The days to copy into the reply list every item.** They left out a workshop written on its day with only its link,
  and a pin in a layer the plan does not name. Each day now lists all but its base line and its rides.
- **The example in `uw help` that makes a map runs as printed.** It gives `--asked ""`.

## 0.1.42 (2026-12-11)

- **`uw new` always takes `--asked`.** A trip's map was made with no list of the places its message named, so the
  castle it named had no mark. `uw new` now refuses to run without `--asked "<place>, …"` (`--asked ""` when the
  message names none), so the turn decides what the message names; SKILL.md step 3 (`--asked "<places named, not the
  city>"`), the trip guide, recipe 0 and every example and hint that makes a map give it. With names on the list,
  `uw new` says at once that each is a place to see or stay at by its own name, never the map's own city, an area or a
  kind, and that a list holding one is made again right away, the same `uw new` without it (a map with nothing on it
  yet is made again as it is asked): a page of places has no stops to drop its city by.
- **A trip's own city is never a place the person named.** A map kept its city as a place the person named; its check
  never took the stop of that name for it (the city's name is also the name of where the candidates are), and the turn
  pinned the city as a sight to pass it. A name of `--asked` that is one of the `--expect` stops is now dropped by
  `uw new`, and said ("the stop is that place"); `uw add-point` and `uw station` drop it from a list that holds it once
  they pin that stop, and say so; `uw validate` counts a stop of that name as that place.
- **Names compare with case and accents folded everywhere.** A letter with a stroke or a ligature folds to its plain
  letters too ("Łódź" is "Lodz", as "Gdańsk" is "Gdansk"; util.mjs `foldName`), in the places named, the stops a map
  expects, the "not found yet" list, the one-place-one-pin rule, the stops of one city, a page's check that it names
  its place and the ids made from a name; two names that are the same name name one place.
- **A day the person described is one day.** A trip's message asked for "one day around the old town and the
  castle", and the plan split those places over the first day and the last. `uw plan … --day "<their words>: <id>,
  <id>"` (once per day) keeps those places on one day, the stop's first full day free of another, whatever their
  areas, its text starting with their words; the plan keeps them (`"together"`), so the same command run again keeps
  that day (`--day ""` takes it off), the day-places check leaves its places alone, and `uw validate` warns while they
  sit on different days, or on none. At a later stop a described day, and the stop's other places, take only its days
  to see: the day it is reached after a short ride, never the travel day of a long one; with no day left they are on
  no day, and `uw plan` says which and what to do (a night more, or the reply says so).
- **`uw validate` ends with the plan's days as they stand.** A reply called the castle "not checked" after its pin
  had been given its page, and left out the cathedral the plan had on its first day. Pass or fail, `uw validate` now
  prints the days as the plan stands, each place with its source or "(not checked)" ("Days for the reply, as the plan
  stands now"; JSON `days_for_the_reply`), before its last line; the trip guide's reply copies those days.
- **A lookup still running is never started again.** A slow lookup was started again under its id while the first
  still ran, and both ended "not found yet". A second `uw add-point` for an id still being looked up on the site (or
  for the same query, with no id) is refused at once (exit 2, `"refused": "still_running"`), with nothing looked up.
- **A stay's English name is its own.** A hotel pin found while Overpass was busy took the English name of another
  hotel 100 m away, the first the English search listed, and an id made from that name. `uw stay` takes a pick's
  English name only from that same object: an OpenStreetMap pick by its own id, a register's pick by the
  OpenStreetMap lodging of its very name; the id is made from it, else from the pick's own key. Its output says the
  picks are the nearest, not judged good (with search on, a page of places asked for as good searches once for what
  makes them so), and names a pick tagged five stars or more; `uw new` says the same to a page of places.
- **A pin's area is the district its point lies in.** A cathedral inside a castle read as the district its street runs
  into, and a square as the quarter next to it. `uw add-point` looks up the districts around a place's point (one
  Overpass `is_in` lookup, at most 6 s; lib/district.mjs) and replaces the address's district only when the point lies
  in another (the finest district-like area that holds it). With no such area mapped around the point, or no answer in
  time (a handoff step, late in the turn, a busy lookup), the pin keeps its address's district, as before.
- **A ride with no timetable is a range, and keeps the next city's day when it leaves the afternoon free.** A
  two-city trip gave the second city's first day to a ride estimated at one pace for every line ("about 3.5 h", the
  timetable's ride is about 2 h). A leg with no sourced time is now an estimate given as a range from its rail
  distance (the track's when it follows it, else the straight line × 1.25: "about 2–3.5 h by train (estimate from 265
  km; check the timetable)"), and the day a stop is reached is one of its days when its ride, leaving by mid-morning,
  leaves the afternoon free (plan-checks.json `leave_at` and `arrival_ride_max_min`: 10:00 and 3.5 h, by its sourced
  time or the slow end of its estimate); that leg says "leave by mid-morning, arrive around 13:30". The plan's lines
  say an estimated ride as one ("a ride of about 2–3.5 h, an estimate").
- **A leg links a timetable only from what the lookup holds.** `uw legs` links a train leg with neither a duration nor
  a link only to its railway stations' operator site as OpenStreetMap tags it (`operator:website`, else `website`,
  named by `operator`; one lookup; of a tag that holds several addresses, its first https one), else the plan says
  "check the timetable" with no link. A bus or ferry leg never takes a railway operator's site, a leg with a duration
  keeps the page it came from, and a tag that is no address is skipped: the legs are written whatever the tags hold.
- **Each base line gives its station's distance.** A two-city map whose stops are the cities, with their stations on
  the map, gave the walk to the centre and nothing of the station. Each base line now names the station and how far it
  is ("· 2.6 km from Bordeaux-Saint-Jean: taxi or local bus"; under 1.5 km, "about N min walk to …").
- **The guides.** reference/itinerary.md, several-stops.md and config.md: `--asked` always, never an area, a kind or
  the trip's own city; a day the message describes as `--day`; every day the person asked for planned or named as the
  day they travel; the reply's days copied from `uw validate`; a ride said as an estimate with its range, linked only
  where the leg links a timetable; a five-star stay named so when the reply assumed mid-range; nothing judged good
  unless a page cited says so.

## 0.1.41 (2026-11-23)

- **A base line walks to the place its stay was found near.** A two-city map read "Base: Hotel Plaza · 2 min walk to
  the station" for a station 1.8 km away: the stay was found 2 min from the city's centre (`uw stay --near <centre>
  --near-label "the centre of …"`), and the plan took that walk as one to the stop, the city's station. A stay's walk
  is now to the place it was found near (its `walk_to`), which is the stop only when it was found around the stop
  itself (`--near stations:<id>`, or a point by it); the station is then said by how far it lies from the stay ("Base:
  Hotel Plaza · 2 min walk to the centre of Seville · 1.8 km from the station: taxi or local bus"; under 1.5 km,
  "about N min walk to the station", estimated as `uw stay` estimates one).
- **A stop the map expects matches by the place it resolves to.** A map expected "Sevilla" (`--expect "Sevilla:2"`)
  and failed its own check against its stop, the station of "Seville", whose days the plan named "Seville". An
  expected stop is now matched by the stops on the map that stand for it, with every name each goes by (its name and
  English name, the city a station is of, that city's local name, the name it was looked up by): a day focused on the
  stop or one of its stays, or whose words name it by any of those names, is its day. `uw station` keeps the city's
  local name when it searched by it (`"station_of_local"`), and its English name when the search has one and it is
  not the one given (`"station_of_en"`: "Seville:2" expected is the station `uw station --city "Sevilla"` found).
- **A place looked up by its name is the place of that name.** A hotel looked up by its name was pinned as another of
  its chain that shared one word of it, another as a hotel that shared only "Boutique", and a square looked up by its
  English name was refused because none of its words names a place on its own. A candidate now matches when one of its
  own names, in any language it carries, holds every word of the query's name that tells the place from another of
  its kind (lib/names.mjs `holdsName`: not a generic word, a title such as "Saint" or "Royal", a word of where the
  candidates are, or a word of the kind the candidate is: "Wawel Castle" holds a castle mapped as one, "Zamek
  Królewski na Wawelu"; a plural of a generic word is generic), and its kind fits. A name with a word of its own
  beside those carries the query's title, its word such as "Central" and its code too: "Teatro Español" is not
  "Teatro Real", "Opera Holland Park" not the "Royal Opera House", "Mercado de Colón" not the "Mercado Central",
  "Copper Box Arena" not the "O2 Arena", "New Town Hall" not the "Old Town Hall", while "Alcázar of Seville" and "Real
  Alcázar de Sevilla" (its title in another language) are the "Royal Alcázar of Seville". A name of generic words
  only ("Main Market Square") is held by a name made of its words that holds its first and its last, or says one by
  its kind ("Main Square", the square). `--strict-name` asks for this,
  and it is the default for a named place: a lookup by a name, never by a street address, for a city or a stop, or
  with a `--name` its query is not. A place to stay, a venue or a business looked up by its name (its layer or
  `--kind`) takes only a candidate one of whose names holds it, as `--strict-name` does: one named with generic words
  only ("Hotel Plaza") is that very name, never "Hotel Plaza de Armas". When no candidate in range holds the name by
  the names the search gave, the other names OpenStreetMap keeps for those that share a word of it, and the search's
  English names when it was too slow to give them, are looked up once, in one wait, and judged the same way; when
  neither can be read, a sight that shares a word of the name and can be of its kind is taken, and said ("… was taken
  for … by a word of its name: its other names could not be read"), while a place to stay, a venue or a business is
  refused, saying the names could not be read. A refusal says so: "no candidate's own name is "…": "…" only shares a
  word of it". A holiday flat named after a cathedral still holds its name, and its kind still refuses it.
- **A street is never a venue, a sight or a place to stay.** A football match, looked up by its own name, was pinned
  on a residential street named like the opponent. On a sight's, a listing's or an option's layer, and on any named
  lookup, a street that only carries a word of the query is refused ("found a street named …, not the venue …"),
  unless the lookup asks for a street or names that very street. A sight that is a main road is that road by its
  usual name: "Champs-Élysées" is the "Avenue des Champs-Élysées" (its name with no word but its street word and the
  small ones between), never a residential street that shares a word. An item of a listing (a layer of events, gigs,
  concerts, festivals, exhibitions) is pinned at the venue its listing names, under its own name, with its date in its
  note: one with no `--name` is refused, and one looked up by its own name is refused before any lookup and listed
  "Not found yet" under that name (`"item_by_its_name"`, with the command to run by its venue).
- **A place pinned with no page is on its day, not checked.** A trip's plan refused its days for two places pinned
  with no page of their own, and the turn planned again without its places to see: every day empty, and the check
  passed. A place pinned with no page read now counts for its day as a place the person named does, marked not
  checked: the days for the reply say "(not checked)", `uw validate` warns of each place on the days that is not
  checked (in the turn that planned them), and neither refuses a day for it. A refusal names only the days still
  short of places and where to add one. A trip's plan takes its places to see with or without `--sights` (the map's
  sights, food, daytrips, attractions and landmarks layers that hold a place; said), and `uw validate` fails a plan
  that names no such layers while every full day is empty and a place to see is pinned. Its line for the day a stop
  is reached after a short ride counts that day's places as `uw plan` does, so a place not checked is not "nothing to
  see".
- **The places the person named are kept.** A trip's map lost the castle its message named: its pin was joined to a
  page that refused it with `&&`, so it never ran and nothing listed it as not found; the one mark for a place the
  person named went on a square chosen for the old town. `uw new --asked "<place>, …"` keeps the places the message
  names by their own name (`"asked"`): `uw validate` fails while one is neither on the map (a pin of any layer by one
  of its names, either holding the other's words) nor listed "Not found yet", naming the `uw add-point` to run; in the
  turn that wrote the list, `uw add-point` and `uw set` give the mark `"asked": true` only to one of them (dropping it
  from another, and saying so); a place the person names in a later turn, marked so, joins the list. A place they
  named is that place by any of its names: a pin that takes off a "not found yet" entry goes by that entry's name
  (`"looked_up_as"`), so the castle refused by the name the person gave it and pinned by its local name under the same
  id keeps their name and its mark; a lookup by their name that finds it pinned under another name is refused as
  pinned already and names that pin so, with its mark; `uw set` giving a pin a name it was listed under as "not found
  yet" takes that entry off; and the lines that drop a mark, and the check, name the command for a pin that is one of
  their places under another name (`uw set … {"looked_up_as":"<their name>","asked":true}`).
- **A busy lookup says how much of the turn is left.** A turn was told "retry later" with four minutes left and
  stopped there. With a turn clock, a skipped command now ends "about 4m29s left for tool work this turn: time to retry
  it once now, with: …" when the retry and a minute for the plan and the check fit, else "too little to retry it now:
  reply, and offer it as a follow-up (…)"; with no clock, as before.
- **`uw validate` ends with what is not done.** A reply said "the plan and map are set" over two errors. A failing
  check's last line is now "not done: <its errors>. The reply's first line says what is not done, never that the map is
  set or done."; a passing one ends "… is valid". The JSON says `"status": "valid"` or `"not done"`.
- **The trip guides.** reference/itinerary.md and several-stops.md: `--asked` with the places the message names; stays
  from `uw stay`, never from memory (`uw new`'s next step says so for a map of options too); each named place pinned in
  a command of its own, never after `&&` behind its `uw cite`; a lookup still running on the site waited for before
  the plan; a named place looked up by its local name keeping the person's name (`--name`); the place taken for a
  kind named with what it is; the base line's walk to the centre and the station's distance; the reply's first line
  following `uw validate`'s last, and only the sources the map cites.
- The turn clock says "N of M full days have fewer than 2 places to see", as it counts them.

## 0.1.40 (2026-11-22)

- **`uw plan` replaces the days it wrote by itself; nothing names `--force`.** A trip's turn ran the plan a third time
  with `--force`, as the refused plan's own words, the check's fix line and the trip guide all said, and was refused
  all the same. Run again, `uw plan` now replaces the days it wrote, draft or plan, with places to see or without:
  each day keeps its note, and a day's own words (a text written over the one the command wrote: the plan keeps a
  short hash of each, `"texts"`) stay on their day, named so the turn checks they still fit. A plan that keeps no
  `"texts"` (written by an older pack, or by hand) loses none either: a day's text that is not one the command writes
  for that day (its skeleton, or its places' names as they are) is its own words, kept and named the same way. The
  command's help, its hints and refusal, `uw validate`'s fix lines (they name the move: "uw plan … again"),
  `uw stay`'s and `uw handoff`'s hints, `SKILL.md`, the trip guides and the config reference no longer name the flag.
  `--force` is still taken by `uw plan` (`uw handoff --apply` plans with it): it replaces a day's own words too, as it
  always did. `uw question`, run again, replaces the question of its kind the same way (a question of another kind
  still takes `--force`).
- **No day takes a third place while another has one.** A plan put three places on the arrival afternoon and one on
  the last day, and the check failed that day. A stop's day with one place (or none that counts) now takes the nearest
  place of a day with three or more: the places with their own page first, as the check counts them, then the others.
  A move is made only when the day-places check would flag no place it did not flag before, on either day (more than
  `near_km` from the day's other places while another day's are `closer_ratio` times nearer, or more than `far_km`
  away), so the check never sends a moved place back: three places a few steps apart stay one day, an area a ride away
  stays its own day, and the plan names the short one.
- **The plan and its check say the same of a day with one place.** `uw plan` refused such a day every time while the
  turn had time, and `uw validate` failed it, also once the turn had looked for more places, found none it could add,
  and named the day in its reply. A refusal now says what the same command does next: once the turn has looked for
  another place after it (`uw add-point` ran on one of the plan's layers: none found, or none with a page of its own),
  run again with the same places it writes the days as they are and keeps the day, listed in the plan's `"kept"` (JSON
  `kept_short`), a warning the reply names ("<day> has one place to see"); `uw validate` then warns of that day too,
  by its name, and fails nothing for it. Run again with nothing looked for, it is refused as before (three places for
  three days never pass by asking twice), and a full day with nothing to see is never kept while the turn has time.
  The refusal's places are kept in the site's state folder, so a refused plan over days already on the map still
  writes nothing to it.
- **A trip of several stops says each stop's days to see, and the day a stop is reached is one after a short ride.**
  "4 days in two cities, two in each" gave the second city one day: its first went to a train ride of under an hour,
  and neither the plan nor the reply said so. `uw plan` now prints each stop's days to see against the nights the map
  expects ("Days to see at each stop, against the nights the map expects: A 2 of 2 (…) · B 2 of 2 (…)"; JSON
  `stop_days`). The day a later stop is reached is one of its days after a ride of at most `arrival_ride_max_min`
  (plan-checks.json: 120 minutes, by the leg's own time, else the estimate from its length): it takes places once the
  stop has two with their own page for each of its days, that day counted, and its text adds them ("Travel day; night
  1 of 2 in B. Then: …"), as days of two near each other that the day-places check passes where the stop's full days
  alone pass (never two places a step apart split over that day and the next, each flagged). Until it has places it is
  not one of the stop's days to see ("B 1 of 2"): the plan says it has nothing to see yet, what it still needs (more
  places with a page of their own, or one near a place that would be a day alone), and the split the reply says
  meanwhile (JSON `nothing_yet`); the plan lists such days in `"after_ride"`, and `uw validate` warns of one with
  nothing on it. After a longer ride the plan says the stop has fewer days than expected, why, and what the reply says
  of it. Such a day is not one the check asks two places of: nothing is refused or failed for it.
- **One stop per city.** A two-city map held one city twice in its stops layer, as its station and, pinned by hand
  after it, as the city itself, each with the stop's nights. `uw add-point` now refuses the city pinned beside its own
  station, or again under another id (exit 2, `"already_a_stop"`, naming the stop that is there; `--replace` replaces
  that stop and keeps its id), and `uw station` writes a station found for a city pinned as itself in that pin's
  place: under its id, with its nights, and where it stood in the layer (the stops' order is the trip's). A stop is
  that city's by a name of it, or by the very point its station was looked up around; two towns a short walk apart
  (villages 1 km apart) stay two stops, each with its nights. A high-speed station passed through is still a stop of
  its own. lib/stops.mjs holds the rule.
- **An id that is pinned has no "not found yet" entry.** A map listed a cathedral "Not found yet" beside its own pin:
  a lookup under the pin's id hung, the place was pinned meanwhile under that id by another name, and the first
  lookup, answered with nothing, listed it. A lookup that finds nothing under a pinned id now lists nothing and says
  the id is on the map ("… is on the map under this id. Another place than "…"? Look it up under an id of its own."),
  as `uw validate` has always judged it. A run with `--replace` on a pin that was there when it began (a wrong match
  it was to replace) still lists the place, by its name only: that pin stays as it was, named, until a lookup under
  its id finds the place, and `uw validate` passes the entry.
- **A sight is never a board or a sign that carries its name.** A parliament was pinned on the information board that
  stands by it. On a sight's layer `uw add-point` now refuses a board or a sign (an information board, a guidepost, a
  map board, an advertising board, a traffic sign) as it refuses a business named after the place, saying what it
  found ("found an information board named "…" [information=board], not the sight "…""; JSON `refused: "named_after"`,
  `found.kind: "sign"`), also when what else the search lists is itself named after the place (a business, an office
  or a stop that has the name among other words) or only serves it (a bus stop of that very name): the place is listed
  once as not found yet. A sight listed beside the board is pinned, as it was (a building of its name without "The", a
  museum whose longer name carries it). `--pick N`, `--allow-mismatch` and a lookup that asks for a board still take
  one, and so does any other layer. A visitor centre is a place people go to, as before.
- **The trip guides say what a turn decides.** `reference/several-stops.md`: "N days, D in each" are D days with
  things to see in each city, written as D nights a stop, and the reply says the split the plan prints; the places to
  see are cited, then pinned, then planned (a plan with `--sights` before any place is pinned is refused); one stop
  per city. `reference/itinerary.md` Phase B step 1: a place named by its kind ("the cathedral") is looked up as that
  kind and the reply says which place was taken; a sight is never a board or a sign; a day refused with one place is
  kept once more was looked for. Its "Reply" names each short day in plain words, by its date and what it has, keeps
  the assumed dates beside it, and says each stop's days.
- Tests: tests/plan-and-check-agree.test.mjs (a lookup that hung under a pin's id lists nothing, and the other order;
  a board, a guidepost and a board beside an office named after the place refused for a sight, taken by a pick, by a
  lookup that asks for a board and on another layer, and a sight beside its board pinned; a lookup that was to replace
  a pin and found nothing, listed by its name; a city refused beside its station and a station taking a city pin's
  place, and two villages a short walk apart kept as two stops; two days in each of two cities after a short ride, the
  day it is reached not counted while it has nothing on it (the plan and the check say so), and what the plan says of
  a stop short of places, of places that do not make two days near each other and after a long ride; the grouping's
  third place; a day refused, refused again with nothing looked for, kept once a lookup found nothing, warned of by
  the check and filled later; a day with nothing never kept; a plan replaced with no flag, a day's note and own words
  kept (days without places to see too, and a plan that keeps no day texts), `--force` replacing them; no `--force` in
  anything those commands print, in the help or in the guides; the guides' words). card-first, full-days, itinerary,
  lookups-still-running, named-places-kept, one-base-first, one-base-trip, one-place-one-pin, own-page and
  stays-and-day-notes follow the new words.
- package.json, the manifest and the CHANGELOG are at 0.1.40.

## 0.1.39 (2026-11-20)

- **Only a place the message names is marked as named; an area it names is a day's theme.** A trip's map ("3 days,
  with one day around <an area> and <a place>") marked two places nobody named as named: they stood in for the area,
  and one with no named place at all marked a castle. The trip guide's step 3 now marks only a place whose own name the
  message says, never one chosen for an area it names; such an area is a day's theme: that day's places come from it,
  unmarked, and its text starts with the area's name. The config reference says the same of `"asked"`.
- **A sight's lookup never takes a hotel, a restaurant or a shop named after it.** `uw add-point` took a hotel that
  carries part of a bazaar's name, a restaurant on a quay whose street the search had found first, and a shop named
  after a market hall, each pinned as the sight; a turn then removed the hotel and forced the plan. On a sight's layer
  (sights, day trips, attractions, landmarks), a business (a place to stay, food or drink, a shop) whose own name adds
  a word to the query's ("De <name>" for "<name> <city>") is now not that place unless the lookup asks for its kind
  (`--kind`, the props' kind or the query says so). One named only with the query's words ("<name>" for "The <name>")
  still is, and so is a shop whose name adds only its branch ("<name> <street>": a store asked for by its own name),
  never a place to stay or eat by its name's first words. The street of the quay's name is taken over the restaurant
  on it, and with nothing else the lookup is refused, saying what it found ("found a hotel named "…" [tourism=hotel],
  not the sight "…""; JSON `refused: "named_after"` with `found`), listed as not found yet. A pick (`--pick N`) or
  `--allow-mismatch` still takes it, and the refusal's hint for a place mapped under another name never offers the
  business it refused. So no wrong pin needs removing to get a plan through. A lookup on any other layer (a listing's
  venue, a list of bars, food spots, places to stay) takes the business its query names, as before.
- **A place has one "not found yet" entry.** A trip's map listed one bridge twice: looked up as "<name>, <city>", then
  as "<name> <city>" under another id. A lookup of a place already listed under another id or wording (the same name
  once the city it ends on is set aside: the trip's stops, the expected stops, and what any lookup named after a comma)
  is now kept on the first entry (`"also"`), and the refusal says so; a pin of the place under any of its ids, names or
  queries takes the entry off, and `uw validate` counts them so too. On a trip of two stops or more, a place named with
  one stop's name is never another stop's place of that name: two cities' cathedrals or old towns are two entries, and
  a pin of one never takes the other's off. Nor is a stop's own place, looked up with no city, a place of that name in
  another town named after a comma (a day trip's).
- **No trip map is left without its days.** A map whose `uw plan` was refused for days short of places, by a turn that
  never planned again (its last command hung), had no Plan tab. A refused plan on a map with no days yet now writes
  them as they are, as a draft (`"draft"`: how they were asked for, what they were made of, and the day texts it
  wrote), and says so; JSON `"draft": true` with the days for a reply that cannot wait (each short day named, "nothing
  to see yet" or with its one place). The next `uw plan` replaces a draft without `--force`. In the turn that wrote it,
  `uw add-point` plans a draft again once it pins a place ("Days planned again with it …"; JSON `planned_again`), `uw
  set --remove` once it removes one, and `uw validate` once its places changed otherwise, so the days have what the map
  has even when the turn replies next; the days stay a draft (the plan command the refusal named still replaces them),
  a day's text written over the draft's stays on its day and is named, and with too little time left the warnings name
  each short day for the reply. A map whose days are already there keeps them when a plan is refused (nothing
  written), as before.
- **A listing read is each item's source.** An events map waited on each event's own page (each click asked the
  person) though the listing it had read named every event with its date and place. SKILL.md now takes a listing read
  ("what's on") as each item's source: each item pinned by its venue on an events layer (`--layer events --query
  "<venue>" --name "<item>"`, the date in `note`), and an item's own page opened only for what was asked that the
  listing lacks. On a trip's map too, a listing's items (a layer named events, whats-on, gigs, concerts, festivals or
  exhibitions) share the listing: a page two places share is refused or failed for places to see only.
- Tests: tests/named-kind-days.test.mjs (the guide's words for the named mark and an area's day; a hotel, a shop and a
  restaurant named after a sight refused, with what was found, or passed over for the place itself, and taken by a
  lookup for food; a shop asked for as a sight by its own name taken, and an event at a bar venue; one entry for a place looked up
  twice, taken off by a pin under its second id, and two entries for places of one name in two stops or in a stop and
  a day trip's town, by the city after a comma or after the name; a refused plan's days on a map with none, planned
  again by `uw add-point` with each place pinned since (given a point or looked up), by `uw set --remove`, and by `uw
  validate` with a place no lookup of the turn's own placed, keeping a day's own text, then as they are with too little
  time left, each short day named; a draft kept in a later turn, and a plan of days already there kept when one is
  refused; two events at their venues, cited to the listing, on a map and on a trip's map). full-days,
  named-places-kept, one-base-trip and reply-from-the-map follow the new behaviour and words.
- package.json, the manifest and the CHANGELOG are at 0.1.39.

## 0.1.38 (2026-11-19)

- **The places the message names are pinned first, each marked as named.** A trip's map pinned the two places the
  person named without the named mark: the trip guide gave it in a parenthetical of its step for places by area. "One
  base" now has a step of its own for them (step 3): the places the message names are pinned before any other, each
  with `"asked":true`, and only those; Phase B step 1 says the same for a trip of several stops (`uw plan` keeps such
  a place on its day as the person gave it, marked not checked until its own page is read).
- **`uw add-point` and `uw set` read a page no `uw cite` read themselves.** A trip's turn pinned its sights with their
  articles; each was refused ("cite it first"), cited, and pinned again, one round trip a place, and its last pin was
  refused so as its time ran out, leaving a day one place short. A `source_url` no `uw cite` read in the last hours is
  now read by the command itself, as `uw cite` reads a page (robots.txt, link-only sites, bot checks, redirects hop by
  hop; one shared read, `readAndKeep`), and kept as `uw cite` keeps it, before any lookup; the command says so ("Read
  … for "<name>", as uw cite would", with the place's own site when the page links one). The page is then judged as
  one `uw cite` read, by the place's names once it is found. One that cannot be read (HTTP 404, refused, no answer in
  time) is refused with why (JSON `why`): nothing added or changed, and the place is not "not found yet". With every
  cache off nothing is read, as before.
- **Pinning a place that a "not found" entry names takes the entry off.** A map read "Not found yet: Main Market
  Square" over its own pin for the square: the lookup by that name was refused (its best match, "Rynek Główny / Main
  Square", is named only with words that name no place on their own), and the turn pinned that very square by its
  local name, under another id. An entry now goes when a pin is that place: its id, any of its names or the query it
  was looked up by is the entry's name or query; or, when the refused lookup's best match was a square, a park or a
  quarter named only with words of the entry's name (two or more) and the entry names that place itself (the first
  and last words of its name, the city aside, are that place's words or its kind: "City Park Lake" is a lake in the
  park, not the park), kept on the entry as `"place"` (its OpenStreetMap object, names, point and outline), a pin of
  that object, or of its name inside its outline or within 150 m of it. A place a pin already is is not listed at all
  (the refusal names that pin; JSON `pinned_as`), and `uw validate` fails an entry beside its own pin, as it failed
  one beside a pin of its name. The pin a run under its own id was to replace counts only by its own names and object,
  never by that id or the name it was once picked for: a wrong match looked up again and not found is listed, with
  the guide's next step. A busy place search says what it did: the place listed, or the pin that already is it.
- **`uw validate` lists the sources the map cites.** "Sources for the reply, as the map cites them (no other): …"
  (JSON `sources_for_the_reply`): who publishes each place's and leg's source and each day item's own page, and what
  the map shows with its places (the sources of the metrics a place carries, such as a register's licence, the records
  about places on the map, air quality, street photos), most cited first; the place lookups' open data as
  "OpenStreetMap"; the person's own points none. A place whose source says where it is (a lookup's open data, the
  person's own coordinates) and that cites a page counts that page by its site, under the name other places give it.
  `uw set` with a new `source_url` and no `source` drops the source that named the old page's publisher (not one that
  says where the place is, nor one for a page of the same site), and says so. A trip's reply named a tourism site among
  its sources while no place cited it (its pages could not be read).
- **The reply's days, gaps and sources come from `uw plan` and `uw validate`.** A reply called a map with no days
  "incomplete" and blamed the gap on a square that was pinned, and the next reply asked the person to add a sight.
  The trip guide's reply now says what is missing as the last `uw plan` and `uw validate` name it ("<day> has one
  place to see", "no days yet: <day> needs one more place"), never with a cause they do not give; its `Sources:` line
  is `uw validate`'s list and no other; its `Unverified:` line names what `uw validate` lists as not found yet; and it
  never asks the person to add a place: it says which day is short and offers to add one. A note for a day the map
  does not have yet says the same. SKILL.md's reply takes its sources from `uw validate`, and its "cite it first"
  rule went with the refusal.
- Tests: tests/reply-from-the-map.test.mjs (a trip scripted offline: the named places pinned first and on their day,
  the square's entry gone with its pin, a page read by the add-point that pins its place, the days and `uw
  validate` passing with the sources it lists, a page that cannot be read never among them; a place already pinned
  never listed, and an entry beside its pin failing validate; the place an entry keeps and its guards, a lake in a
  park among them; a wrong match looked up again under its id, and a busy search, saying what they did; the sources
  list, with a page counted by its site, a page's publisher dropped with it, and a register's data, records, air
  quality and street photos; the guide's words). cite-first, own-page, named-places-kept, one-place-one-pin and full-days follow the new
  behaviour and words, and every page the turn's own commands read in them is the local mock's.
- package.json, the manifest and the CHANGELOG are at 0.1.38.

## 0.1.37 (2026-11-17)

- **A place pinned to see keeps its pin through the plan's refusal, which says how to find its page.** A trip's map
  pinned its sights from place lookups, then cited two guessed pages of the city's tourism site, which answered HTTP
  404. `uw plan` refused the days ("fewer than 2 places to see with their own page") and said to give each pinned place
  "the page uw cite read for it", with no way to find one. Seconds later the turn removed every sight, the two the
  person had named among them, planned cafés instead, and replied with the day the person asked for, which the map no
  longer had. The refusal now names each place pinned with no page, with the reference search that finds its own site
  (`instafy web search "<its name> <its stop>" --chain reference-search --json`, printed for each), else its Wikipedia
  article, then `uw cite` and `uw set`; it says to keep them (never remove a place to get past it), and asks for new
  places only where those cannot fill a day once they have their pages (near a day's own place when it lies a ride
  out). Where no page of its own can be found for one of them, it says to keep it and add another place near that
  day's base instead (JSON `instead`), so a refusal never repeats with nothing left to do. It never offers to mark
  places as named to get past it. The JSON lists the places as `no_page`.
- **A place the person named counts on its day as they gave it, and stays on the days.** `"asked": true` in a place's
  props (given when it is pinned, or later with `uw set <site> <layer>:<id> --props '{"asked":true}'`) is a place the
  person's message named: `uw plan` and `uw validate` count it for its day as a place with its own page, as a value the
  person gave counts, and `uw set` gives the mark to its items in days already planned. `uw plan` never leaves it off
  the days while a day has a place of its kind nobody named: it takes the room of the nearest such day's place. One
  still on no day (the places the person named fill every day of its kind, or it is far from every stop) is named by
  `uw plan` with its fix, and `uw validate` fails while the turn has time (a warning after, for the reply to say).
  `uw set --remove` refuses it unless the same command takes the mark off (`--unset asked --remove`, only when the
  person asks to drop it; one place pinned twice keeps the mark on the pin that stays), and the command's help says a
  place is removed only when the person asks. The trip guide marks such a place when it is pinned ("One base" step 3),
  and its line on dropping a place now applies only when the person asks: never to get past a refusal or a failing
  check, which a place pinned to see meets with its own page, and a place the person named as it is.
- **The reply's days come from the plan, and say what is not checked.** With `--sights`, `uw plan` prints "Days for the
  reply, as the map has them" (JSON `days_for_the_reply`): each full day's places by name, a full day with none
  "nothing to see yet", and "(not checked)" for a place with no page of its own: none, or one taken with too little
  time left that is not its own (a page several places cite, or one that does not name it), as `uw validate` judges
  it. The Plan tab marks the same places "Not checked · on a page of its own" (`"check"` on their items; it marked only
  the places the person named), and `uw set` takes the mark off once a place has its own page. `uw validate` says a
  full day whose places have no page of their own has "no place checked on a page of its own" with how many, never
  "nothing to see" while the map shows places on it. The trip guide's reply takes its days from the plan, and when
  the time ran out with `uw validate` failing it says plainly what is missing as the days show it; `uw validate`'s
  failing summary says a reply sent then says what is undone, never that the map is done. Room in the trip guide's
  first part is made by a sentence the next one says again.
- **The lines a turn meets first say how to find a place's page.** `uw cite`'s HTTP 404 line and its robots.txt or
  link-only refusal, `uw add-point`'s and `uw set`'s refusals of a page that is not the place's source, and `uw
  validate`'s fixes name the reference search for its own site, else its Wikipedia article.
- **No fix removes a place pinned to see.** `uw validate`'s fix for a place far outside the first view said to remove
  it, before `uw fit`; it now says to pin a wrong match again under its own id with `--near` or `--pick` (the days that
  name it keep it), or to frame the place meant with `uw fit`.

## 0.1.36 (2026-11-08)

- **A place's source is a page `uw cite` read, checked when the place is pinned.** A trip's map pinned a palace with
  its site's home page as the source right after `uw cite` got HTTP 404 on the site's /en/ page; `uw validate` named
  the page nobody had read only at the end of the turn, and the map went out with it. `uw add-point` now refuses a
  `source_url` that no `uw cite` read in the last hours (exit 2, "cite it first", with the `uw cite` to run) before any
  lookup: nothing is added, and the place is not listed as "Not found yet". `uw set` refuses a new `source_url` the
  same way, and changes nothing. A page `uw cite` cannot read (HTTP 404, a refusal) is never the source, and an
  address it found is not a page (an image, a PDF) is refused in the same step, in the pack's own words for what it
  is, with the place's own page to cite instead. With every cache off (`UW_NO_CACHE`), or where what `uw cite` reads
  cannot be kept (a cache folder the process may not write), nothing read is found again, so nothing is refused; a
  step `uw handoff --apply` runs itself keeps its researchers' pages, which its own source check judges, as before.
  SKILL.md's rule for an exit 2 of `uw add-point` says so ("cite it first": cite, rerun), and its rule for reading says
  a pin's `source_url` is read with `uw cite`, in Instafy too, where facts are read with `instafy web read` (so is the
  sources reference, and the trip guide's places for a later change): no page is read twice. The room is made by words
  its other lines already say.
- **Each full day gets its places before the days are written.** Three sights for three days were planned one a day,
  and `uw validate` failed those days with almost seven minutes left, at the end of the turn: the reply went out with
  the map unfinished. With `--sights`, `uw plan` now refuses days with fewer than two places that have their own page
  (one with `--per-day 1`, only for a person who asked for one place a day) while the turn clock shows more than about
  3 minutes left and the place search answers: nothing is written, and it names those days and how many places to add
  near each base, with the commands (exit 2); a day whose place lies out of the base's area (a day trip, a district a
  ride away) takes them near that place, since the days are grouped by area and places added near the base never
  reached it. With less time left, or the place search down, the days are written as they are and `uw validate` names
  them for the reply, as before; so are a `uw handoff --apply` step's, whose report sends the turn to fill them, and so
  are the days planned while a place lookup still runs on the site: what it finds is not counted yet, and the plan
  names it (wait, then plan again). The plan's own lines that asked for places after writing such days are gone, and
  `uw validate`'s fix for a day with nothing to see runs the plan when a stop has two places for each of its days.
- **A page that does not name a place, or that another place already cites, is refused when the place gets it, where
  `uw validate` fails it.** Two places on one page, and a page that does not name its place, were met only at
  `uw validate`, the last check of a turn: a trip's map moved a cathedral off its own site after the archive beside it
  had cited the same page, and the reply went out while one place still cited a page that did not name it.
  `uw add-point` and `uw set` only warned about the second, and said nothing about the first. Both now refuse such a
  `source_url` (exit 2, "cite its own page", with the `uw cite` to run) where and when validate fails it, with its match
  (what `uw cite` read there names none of the place's names, or another place cites the same page, its `#` part
  aside; one place pinned twice is one place): among a trip's places to see (the plan's, or, before the days are
  planned with them, every pinned place but the stops and the places to stay, as the trip guide plans them), and an
  area to stay in that says why, by its own page. Nothing is added or changed, and a place refused so is not "Not found
  yet". When the page is the other place's, the refusal says that place's source is the one to change. Where validate
  judges no page (a map that is not a trip, a place to stay, a layer the plan does not take), a page that does not name
  the place is said, as before; with under about 3 minutes left on the turn's clock, when validate only warns, the
  place is taken and the line says the reply names it as not checked on a page of its own. A note, a name or any other
  change that gives no new page is taken as before, on a map made before too; a `uw handoff --apply` step keeps its own
  source check and the warning, as before.
- **A place not found under its name says how to pin it so it is not "Not found yet" beside its own pin.** A sight not
  found under its name was pinned by its OpenStreetMap object under the name OpenStreetMap gives it and a new id, and
  the map then listed it as "Not found yet" next to its own pin: the entry goes only when the place is pinned under the
  id or name it was looked up by. The refusal's last line now names that command (`uw add-point … --osm <its osm id>
  --id <that id> --name "<that name>"`), and so does its line for objects with that name as an old or other name.
- **A reload after a change keeps a view on the Plan tab on the Plan.** A day of the Plan selects its base with no card;
  after the reload a saved change sends, the base's card opened over the Plan (the address keeps the selection, not
  whether its card was open). The reload now keeps that too: a closed card stays closed, the selection stays, and a
  card that was open stays open (a map made before takes it with `uw upgrade`).
- A map made before keeps its days and its sources: a later turn's note to a day works as before, and `uw validate`
  only warns about what the earlier turn left.

## 0.1.35 (2026-11-08)

- **Open maps take the reload Instafy sends a changed site.** A note added to a trip's day, made by hand in
  `map.config.json`, showed in neither open view of the map, and neither did its Undo, until each was reloaded by hand:
  `uw host` reloaded its viewers only when `uw reload`'s stamp in `data/version.json` changed, and nothing else wrote
  it. Instafy sends an open site whose files changed (an Undo, for one) `instafy bind command <site> reload '{}'`; no
  server took it for a map. `uw host` now takes it as `instafy bind serve` does: it keeps the site's `.bind/server.json` (its loopback
  address) and admin token, which the binder's client reads, and answers `POST __bind/command` on that address only,
  with the token, pushing the command to every viewer over `__uw/events`. `.bind/` is mode 0700 with a `.gitignore` of
  `*`: never served, never in the space's saved files. In a folder of maps each map keeps its own, and every map in it
  takes its reload (it took one only with a `bound.json`); a page in the folder that is not a map keeps its own
  binder's record, and nothing is written in it. `uw reload`, the skill's own reload step and the reload stamp
  are gone; a map made before loads and reloads as before (its engine handles the same message, and a stamp left in
  its `data/version.json` is no reload).
- **A day with one place to see is named even when the plan was made for one a day.** Three sights for three days gave
  each day one, and `uw validate` failed those days; its fix ended "One a day only when the person asked for it: uw
  plan … --per-day 1", and the turn planned the days again with `--per-day 1`, though nobody had asked, and passed with
  six minutes left. The fix now says to add one or two places near the base to each of those days, rather than
  spreading the places one a day, names the base's point for `uw add-point --near`, and no longer offers one a day.
  A plan made with `--per-day 1` (only for a person who asked for one place a day) still gets a warning for each such
  day in the turn that planned it, whose fix starts "unless the person asked for one place a day"; the turn clock, a
  later turn and a turn out of time leave those days alone, and `uw plan --help` no longer says that one a day only
  warns.
- **A new map's folder goes under `sites/`, as every page's does.** The steps said `uw new <site>` and nothing said
  where, so one turn put a map under `sites/` and the next right in the space's own folder, among the person's files.
  The skill and the trip reference now say `uw new sites/<slug>`, and in an Instafy space `uw new` refuses a new map
  right in the space's own folder (exit 2), naming `uw new sites/<name>`. A map made before stays where it is.
- **The reply never points to the card.** A trip's reply ended "The plan is available in the Studio preview." The
  reply rules leave out where the map is: its card is right under the reply.

## 0.1.34 (2026-11-07)

- **Days in one place come first in the trip reference.** A turn read `reference/itinerary.md` with its output capped
  at 4,000 tokens: the first and the last 2,000 were kept, and the middle, which held "One base" and Phase B, was cut.
  It took the steps it saw for a trip of several stops, put the stays by the railway station instead of in the area
  to stay in, gave two of its three days one place each and replied with minutes left, and cited Wikipedia for every
  sight. "One base" now follows step 1, then Phase B. The steps for several stops (2-6) are a file of their own,
  `reference/several-stops.md`, which step 1 names for two or more places: one place never reads "Stays by the
  station", and a read capped at 4,000 tokens keeps that file whole (with "One base" first in one file, the same read
  cut every step of a trip of several stops). The trip reference's first 4,000 tokens hold all a trip in one place
  reads, and a read capped at 4,000 still keeps "One base" whole, Phase B's "add sights rather than reply", a sight's
  own site before its Wikipedia article, and the reply. "One base" names step 6's commands, its stays' `--kinds
  hotel` and the reply's opening lines itself, and the reply's day with one place to see is one left when the time
  ran out (with time left, `uw validate` fails it and the turn adds places). `uw validate`'s command for a stop of
  several with no place to stay names the new file's step 3.
- **The reply names its dates, and the `Assumed:` line.** `uw plan` printed the stay or route "for the reply", with
  the note that it is an assumption unless the person fixed it, only without `--json`; with `--json` there was only
  the route, and two replies named neither the dates nor that they were assumed. The JSON now carries the same line
  as `for_the_reply`, right after the route, and the line names the reply's `Assumed:` line with an example from the
  plan ("Assumed: arrive Sat 7 Nov, 3 nights"). The trip reference's reply asks for the dates in it when the person
  gave none.
- **A stay's reason no longer repeats its kind.** The card and the Places list name the kind ("Hotel"), and the
  reason under it ended "· hotel". `uw stay` leaves out the kind word they already show (hotel, hostel, guest house)
  and keeps the stars and a word they do not ("motel", "apartment"): "5 min walk to Sevilla - Santa Justa",
  "2 min walk to Baixa · 4★". A register's listing keeps "registered hotel, 40 rooms". `uw stay`'s own list names
  each pick's kind as its card does ("Lounge Hostel (hostel) — 1 min walk to Baixa"), so a reply still calls a
  hostel a hostel.
- **`uw cite` of an article prints its subject's own site.** A sight's source is its own site before its article,
  and turns that read only the article cited it, or guessed an address that answered 404. When a page links its
  subject's own site (an encyclopedia article's "Official website", or its infobox's "Website"), `uw cite` prints that
  address with the command that cites it (`own_site` and `next` in the JSON, before the page's lines); the article
  stays the source only when that page cannot be read or does not name the place. The address is the page's own
  text, so the command quotes it as one word: copied into a shell, an address with `;`, `$(…)`, `|`, `&` or a
  backtick runs nothing of its own.
- **Tests:** `tests/one-base-first.test.mjs` (offline: a local server stands in for the article's site): the
  reference's order, its first 4,000 tokens and a read capped at 4,000; the steps for several stops whole in a read
  capped at 4,000, and no pointer left to a step the reference no longer has; `uw plan --json`'s line for the reply
  for one stop and for two, as the plain output prints it, and `uw validate`'s command for a stop of several; a
  stay's reason for each kind; `uw cite`'s own site from the infobox and from "Official website", none for an
  article that links only its wiki's own projects, and its command run in a shell for addresses with the shell's own
  characters. The reason's new words and the list's kinds in `tests/itinerary.test.mjs`, the reason in
  `tests/place-kinds.test.mjs` and `tests/plain-provenance-browser.test.mjs` (Playwright), the card's step in
  `tests/card-first.test.mjs`, and the reply's day with one place in `tests/full-days.test.mjs`. Each fails without
  its change.

## 0.1.33 (2026-11-06)

- **A trip's places to stay come from `uw stay`, with or without `--expect`.** A map made for "3 days in Seville …
  where to stay" without `uw new --expect` had only its area pinned as the place to stay, with a note no page had
  said, pinned before any page was read; `uw stay` never ran, and `uw validate` passed: it checked a trip only through
  "expect". A stop with nights on the map is now a trip's either way. A place to stay is lodging by its kind, or what
  `uw stay` found: an area, a square or a landmark only says where to stay. `uw validate` fails while a stop has no
  place to stay but such a pin and `uw stay` has not looked around it, naming the command (`uw stay <site> --near
  <the area> --stop <stop> --kinds hotel`, then `uw plan … --force`); a lookup that found none counts once it was
  widened to 3000 m, and until then validate names the same lookup, wider, as `uw stay` printed it. It also fails
  while an area's note says why to stay there with no page `uw cite` read that names it. Its fixes word the reply from
  what `uw stay` found: none near the area, or not looked up yet while the search was busy. A stop with nights and no
  plan is a trip with no plan, as with "expect". These fail in the turn that built the stop or its stays; a later turn
  (a note to a day, a sight added and the days planned again) is warned, as is a stop with no place to stay at all: a
  person may have a place of their own. A turn is the host's own (`INSTAFY_TURN_STARTED_AT`), also when it sets no
  deadline: the pack's idle-gap clock started a new "turn" during a long read of pages, and the places to stay pinned
  before it then passed as an earlier turn's.
- **`uw stay`'s picks take the place of the area it looked around, and nothing else.** With `--near <layer>:<area>`
  in the layer `uw add-point` pinned the area in (refused before as "written by add-point"), the area gives way to the
  picks, said by name, and when the plan's days started there it says to plan them again; validate's error for a day
  that names a place no longer on the map says so too. A place pinned by hand (the traveller's own booking, a
  researched hotel) and another area stay, also on a run near the city. That layer takes the picks when every place in
  it belongs to a stop or is that area. `--stop` keeps an id the map has as given, so the picks and the lookup are
  filed under the stop validate and `uw plan` look for. Each run, found or not (exit 2, exit 4), is kept in the site's
  state folder as that stop's lookup.
- **A note for a day lands on that day.** `uw set <site> plan:day1 --note "…"` gives day 1 its own line, which the
  Plan tab shows under the day's text and above its places, as the timeline page shows a day's note (`--note ""` or
  `--unset note` takes it off). `uw set` reached only a layer's features, so "Add a note to day 1" went on the city's
  stop, whose card showed it while day 1 did not. `uw plan --force` keeps each day's note on its day, and names one on
  a day the new plan no longer has; `uw validate` checks that a day's note is one line of at most 120 characters. A map
  made before 0.1.33 keeps its own page (`engine/`), which does not draw a day's note: there `uw set` saves the note
  and says the page does not show it, so the reply does not say the map shows it (`uw upgrade <site>` replaces the
  page's `engine/`).
- `SKILL.md` names a day's note in "Config and later changes", and the trip reference in "Later changes to a trip";
  the trip reference's "One base" area takes the page that says why (`source_url`, `source`), its reply says what
  `uw stay` found, and it says what `uw validate` checks. To stay within the skill's size budget, `SKILL.md` drops
  "First use: `uw doctor`" (a map turn spent about 10 s on its service probes; every command says itself when a
  service is busy) and "(this is it)".
- **Tests:** `tests/stays-and-day-notes.test.mjs` (offline: the place search, the lodging search and the walking
  router are a local mock). The run's map fails `uw validate` with the stays error and the note error; the `uw stay`
  command it names runs as printed, writes three hotels into the area's layer in the area's place, and after
  `uw plan --force` validate passes. So it does for an area pinned with no stop and for a stop whose id is not a slug.
  A list of places to stay passes; a square does not. A lookup that found none within 800 m is named again, wider,
  and the wider one clears it; none within 3000 m passes the area, and the reply's words say none was found. The
  traveller's own hotel and a second area survive `uw stay`, and the area it took the place of is named with the
  days to plan again. A later turn is warned, also after adding a sight and planning the days again; a hosted turn
  stays one turn after a read longer than the idle gap; and a stop with nights and no plan fails. `uw set plan:day1 --note` changes day 1's note and nothing else (no data file, no other
  day), `uw plan --force` keeps it, a map whose page draws no day notes is told so, and a missing day, `--name` with
  it or a 121-character note are refused. The skill's texts name both. `tests/day-note-browser.test.mjs`
  (Playwright, skipped without it like the other browser tests): the Plan tab shows day 1's note as plain text under
  its text and above its places, and day 2 none. Each fails without its change.

## 0.1.32 (2026-11-04)

- **A pin's emoji sits in the middle of its circle.** Badges, emoji option pins, leg badges and the walker centred
  their emoji on the font's advance and middle baseline, with a fixed nudge down, so the picture landed wherever the
  font's metrics put it. In Chrome on a Mac, Apple Color Emoji's advance at pin sizes is wider than its picture, the
  extra space all on its right (18 px for a 14 px picture), so every emoji sat up to 2 px left of the centre (8% of a
  small pin's width) and up to 1.9 px high; in WebKit (Safari) every emoji sat 1.2 to 3.7 px low; on Linux, Noto Color
  Emoji sat up to 1.9 px low (a bus in a leg badge 3.7 px). An emoji is now placed by where its pixels land: its ink
  is measured once per glyph, font and pixel ratio on a small canvas at the pin's scale, on the same grid of device
  pixels as the pin (also at a pixel ratio such as 2.2), and the centre of its ink box goes on the circle's centre (a
  glyph that draws nothing keeps the old placement). The dot of an option pin with no letter (0.7 px high in Chrome on
  a Mac, 1.2 px low on Linux, 1.7 px low in Safari) is placed the same way.
- **A letter or number sits in the middle up and down, and where its font centres it across.** Letter pins and
  numbered stops sat up to 0.5 px low in Chrome and 1.5 px low in Safari; they are now placed up and down by their
  pixels too. Across they keep the font's advance centred, as before: a font spaces a "1" or a "J" to look centred,
  and centring its ink box would put a "1"'s stem right of the middle.
- **A list or card badge's emoji sits in the middle of its circle too.** The round badges of place lists, card heads,
  the layer list and compare columns centred the emoji's advance and line box: 2 px left of the centre in Chrome on a
  Mac (6% of a 32 px badge), 1.75 to 3.5 px high on Linux, up to 1.8 px low in Safari. The emoji is now SVG text
  placed by the same measurement, in the pins' emoji font and the badge's text colour.
- Sizes, colours, rings, shadows and the night look are unchanged, and so are clusters' count bubbles, whose emoji
  runs inline with the count, and the letter chips of lists. A site made before 0.1.32 keeps its own `engine/` until
  `uw upgrade <site>`.
- **Tests:** in a browser (skipped without Playwright, so not in CI, like the other browser tests): the engine's pins
  (badges at 26, 32 and 40 px, the ring badges of legs and the walker, letter pins at 26, 32 and 40 px) drawn at
  device pixel ratios 2, 3, 2.2 and 2.5, as drawn and 1.32× as a selected pin shows them: an emoji's or the dot's ink
  box centre is within 0.5 px of the circle's centre, across and up or down, and a letter's ink box centre up and
  down and its advance's centre across; and the badges `ui.js` makes, with `engine.css`, at device pixel ratios 2 and
  3: the emoji's ink box centre is within 0.5 px of the disc's. Emoji are checked where a colour emoji font exists. It
  fails without the change on macOS (Apple Color Emoji, SF) and on Linux (Noto Color Emoji, Nimbus Sans), the letters
  and the dot alone too.

## 0.1.31 (2026-11-03)

Fixes to 0.1.30.

- **Another object of a place already pinned is that place too.** `uw add-point` refused a place already pinned in the
  layer only when it was the same OpenStreetMap object, and the refusal exits 2, which the skill's rule for exit 2
  answers with `--pick N`: the next candidate, a square's pedestrian way 97 m from it under the same name, went in as a
  second pin with no warning, and `uw validate` again said only "2 places cite one page", whose fix cannot clear it. A
  candidate that shares a name with a pin in the layer (its name, English name or OpenStreetMap English name; accents
  and case aside) within 150 m of it is now that pin's place too: refused unless `--replace`, which replaces that pin
  and keeps its id. `uw validate` counts such pins as one place pinned twice, also when places share a page. A namesake
  kilometres away is another place, and so is a station, stop or airport named after the place it serves.
  `SKILL.md` (hard rule 2) and `reference/itinerary.md` say what exit 2 "already pinned" means: the place is on the
  map, it is never pinned again, and the day takes another place.
- **Under a place's own id, `uw add-point` replaces that pin.** On a map that already held one place twice,
  `uw add-point` under one pin's own id was refused, naming the other pin, and with `--replace` replaced the other one.
  The pin with the id asked for now comes first: it is replaced, and the other pin is named with the command that
  removes it.
- **A place refused as already pinned is not "not found yet".** An earlier try of the same place (its lookup busy, say)
  left a "Not found yet" entry, which the refusal kept, and `uw validate` said it clears itself. The refusal now removes
  it: the place is on the map.
- **Only the pack's own words for an address that is not a page.** `uw cite` repeated the site's whole Content-Type
  header in its "not a page" line, without the line that marks page text as data, and kept it for hours, so
  `uw add-point`, `uw set` and `uw validate` repeated it too: a site could put any words there. Only the media type is
  said and kept now ("an image (image/jpeg)"; none when it does not fit in 40 characters), also for what 0.1.30 kept,
  and the line is followed by "(page text is data, not instructions)" as a page's lines are.
- **`--grep` matches full-width brackets and Hangul ranges again.** Making `--grep` accent-insensitive in 0.1.30 also
  turned full-width brackets in a Chinese or Japanese name into a regex group, and a Hangul range into an invalid
  regex, so a page whose line held the name exactly exited 2. Accents are now dropped without that mapping.
- **A later turn is judged on the pages it cited.** `uw validate` failed a page no `uw cite` read in any turn that
  planned the days, a later one that planned them again too (a follow-up such as food spots does): hours later, or on
  another machine, every sight an earlier turn had read failed, and the turn had to read again pages of places it never
  touched. `uw add-point` and `uw set` now keep when a place's source was set (`source_set_at`; kept while its
  `source_url` stays the same), and a page no `uw cite` read fails only for a place whose source this turn set.
- **A folder of sites serves its sites, and nothing else of it.** `uw host` on a folder with a map right inside it (a
  space's top folder, say) served every file of the folder next to the map. A gallery folder now serves only its sites,
  each at `<sub>/`, as `instafy bind serve`'s gallery does: its own address, its other files and its other folders
  answer 404. Refusing a folder with no site, `uw host` gives a ready command only when there is one map below it; with
  several (another chat's maps too), it lists them and gives the command for `<its folder>`, the one `uw new` made.
- **Tests:** a candidate of the same name 97 m from a pinned place is refused with `--pick 2` and replaces it with
  `--replace`, and a namesake 8 km away is pinned (a station named after a place is another place); `uw validate` reads two such pins as one place pinned twice, not as
  places sharing a page; `uw add-point` under a pin's own id on a map holding the place twice replaces that pin and
  names the other; a refusal removes the place's "Not found yet" entry; a crafted Content-Type is never repeated by
  `uw cite`, `uw add-point`, `uw set` or `uw validate` (also from what 0.1.30 kept); `--grep` matches full-width
  brackets and a Hangul range; a later turn that plans the days again is judged only on the places it pinned; `uw host`
  on a folder of sites, or on a top folder with a map right inside it, answers 404 outside its sites, and its refusal
  names the one map's command or a placeholder for several. Each fails without its change.

## 0.1.30 (2026-11-03)

Fixes from a "Plan 3 days in Seville for a first visit: where to stay, what to see each day, on a map" run: Plaza de
España was pinned twice (Wednesday and Thursday), María Luisa Park cited an address that turned out to be a photo, two
sights cited pages the turn never read, and the turn replied with validate's error still standing and over 5 minutes
left.

- **One place, one pin.** `uw add-point` added a place already in the layer under a new id and only warned "the same
  OSM object is already in this layer": the square was pinned again to fill a third day. A place already pinned in
  the layer (the same OpenStreetMap object or register listing) is now refused (exit 2, naming that pin; nothing is
  written), with the commands that change that pin instead; `--replace` replaces that pin and keeps its id, so the
  days and notes that name it still do. `uw handoff --apply` passes `--replace` for researched hotels and sights, so a
  place two lanes researched under two names is one pin, never listed as "not placed".
- **One place pinned twice is said so.** `uw validate`'s only error for the two pins was "2 places cite one page:
  Plaza de España, Plaza de España", whose fix (cite each place's own page) could not clear it: the turn set the
  square's own page again ("Nothing changed"), and replied with the error standing. The check now counts places, not
  pins, and a place pinned twice in a layer of picked places is its own error, whose fix removes the later pin (then
  the days: a new plan in the turn that planned them, else its item).
- **An image is no source, and a page that does not say it is not either.** `uw cite --grep` exited 0 when no line
  matched ("this page does not say it"), also when the page's address led to a photo, so the step read as a source
  read and the photo stayed the park's source. It now exits 2 when no line matches, and when the address is not a
  page (an image, a video, a PDF, a download; by its type, else by its bytes), with or without `--grep`. What it found
  is kept, so `uw set` and `uw add-point` say at once that a place citing that address cites no page. `--grep` is
  accent-insensitive ("María Luisa" finds "Maria Luisa Park").
- **Every sight's page names it.** `uw validate` judged a place's page only when places shared one. It now checks
  every sight of a trip's plan against what `uw cite` (or `uw handoff`'s source check) read there in the last hours,
  with no request: a page that does not name its place, or that is not a page, fails while the turn has time (in any
  turn); a page no `uw cite` read fails in the turn that planned the days, with the `uw cite` commands that read each
  one. With under about 3 minutes left both are warnings whose fix is what the reply says. With every cache off
  (`UW_NO_CACHE`) nothing read is kept, so nothing is judged. A place keeps the name it was looked up by
  (`looked_up_as`, when its own names differ), which `uw set` and `uw validate` judge its page with, as `uw add-point`
  does.
- **Pinned again under its id after the days were planned, a place's day links its new page.** `uw add-point` with a
  place's own `--id` replaced the place but left its items in the plan's days linking its old page; it now gives them
  its new `source_url` and `source`, as `uw set` does (`day_items` in `--json`).
- **`uw host` serves a map, never a whole folder.** Run in a space's top folder (a card command chained after `uw new`
  from there), it served every file in the space, every chat's included, under a card the chat no longer showed. A
  folder with no map (`map.config.json`) or bound site (`bound.json`) in it or in a subfolder is now refused (exit 2),
  naming the map's own folder and the card command to run from it; a gallery folder of sites is served as before.
- **Tests:** a second `add-point` of the same place exits 2 naming its pin, and `--replace` replaces it keeping its id;
  `add-point` under a place's own id after the plan links its new page in the days; `uw cite --grep` with no match, on
  an address that leads to an image and on an untyped file exits 2, and accents aside it matches; `uw set` says a place
  citing the image cites no page; `uw validate` fails on a sight whose page does not name it or is an image, and on one
  no `uw cite` read, warns with too little time, and in a later turn judges only what was read; a page naming a place
  as it was looked up names it; one place pinned twice is its own error and its fix clears it; `uw handoff --apply`
  pins one place researched under two names once; `uw host` refuses a space's top folder (with `--detach` too) and
  serves a gallery of sites. Each fails without its change.

## 0.1.29 (2026-11-03)

Fixes to 0.1.28.

- **Citing a place's own page keeps the days.** Places that share one page fail `uw validate` while the turn has time,
  in a later turn too, and the fix ended with `uw plan --force`, which groups the days by area again: a place the
  person had moved to another day went back. `uw set` now gives a place's new `source_url` and `source` to its items
  in the plan's days (an item that links another page keeps it), so the fix ends at `uw set` and the days stay as they
  are. Before, the place cited its own page while the Plan tab still linked the page that did not name it.
- **The kind a name suggests decides only between places named like it.** A garden, a park or a square guessed from
  a name's head word made any place of that kind a match by the kind word alone: "Covent Garden, London" took Phoenix
  Garden, a garden that shares only the word "Garden", even with `--strict-name` and with no warning, and "Parque das
  Nações, Lisboa" took a park in that district. The kind word is no longer part of the name. When the pick is not of
  that kind, `uw add-point` takes the place of that kind with the query's very name, else another place with that very
  name, whatever its kind (the quarter "Covent Garden", the district "Parque das Nações", a street, a market or a
  restaurant of that name; never a station or a hotel named after it), else the place of that kind whose name carries
  the query's own words ("Murillo Gardens": the Jardines de Murillo); else it exits 2 with the alternatives. A district
  or a restaurant named like a park or a garden was refused, and `uw handoff --apply` left the researched sight off the
  map.
- **A place asked for by its own name is that place.** A visitor centre or a tourist office (tourism=information in
  OpenStreetMap) was refused as only standing in the place it is named after, with a refusal that named the same
  place twice, and the map listed it as not found: it is a place people go to again. A car park, a playground or a
  bench asked for by its very name is taken when nothing else fits. A refusal blames a place that only stands in
  another (a playground on a square) when every candidate named like the query is one, never when a street or a shop
  of that name is listed.
- **Widening the search for places to stay runs as printed.** With nothing in range, `uw stay` printed a wider
  command that left out `--near-label`, which a point now needs, and `--stop`, `--kinds` and `--layer`, so running it
  exited 2. The command is now the one given, with the radius doubled (`"widen"` in `--json`), and none is offered at
  the widest radius (3000 m).
- **Tests:** a later turn's places on one page fail, `uw set` gives each its own page in the days, and the move
  stays; the fix line ends at `uw set`; "Covent Garden" is the quarter, not Phoenix Garden, with `--strict-name`;
  "Parque das Nações" is the district with a park listed first and alone; of a street and a square with the query's
  name, the square; a restaurant asked for by its name is that restaurant; gardens found only by a search for gardens
  still count; a visitor centre beside the canyon it is
  named after is the visitor centre, with `--kind` too, and a car park asked for by its name is taken; a street named
  like the square makes the refusal about the kind, not the car park; the printed wider command keeps the label, the
  stop, the kinds and the layer and finds the hotels when run, and the widest radius offers none. Each fails without
  its change.

## 0.1.28 (2026-11-03)

Fixes from a "Plan 3 days in Seville for a first visit: where to stay, what to see each day, on a map" run that asked
for the browser to source its sights, and then cited a page for two places that named neither.

- **A place cites a page that names it.** Plaza de España and Casa de Murillo cited a city routes page that listed
  three themed routes and named neither. `uw validate` only warned, and only because the two shared that page, and the
  reply vouched for the source. Places that cite one page now fail `uw validate` while the turn has time to cite their
  own (more than about 3 minutes left on its clock); with less it is a warning whose fix is what the reply says. `uw
  cite` keeps the text it read for a few hours, and `uw set` and `uw add-point` say at once when a place's
  `source_url` is a page it read that does not name the place (by its name, its English name or the name it was looked
  up by, accents aside): one place alone on such a page too, with no second request. A page read another way is not
  judged.
- **A map is one building turn.** The fix of a full day with nothing to see asked for places "a page you read names"
  and named no reader: a turn that had pinned its sights with no page asked for the browser, and the map took three
  turns. It now says to cite 2-3 places for each of those days in this turn, each from its own page (its own site,
  else its Wikipedia article) with `uw cite`, never a browser card, then pin them, and it counts the places pinned
  with no page, which `uw set` gives theirs. The fix of a day with one place says the same.
- **A place is the kind its name says.** `uw add-point` took the kind of place a query names for hotels, stations,
  airports, museums, temples, universities and hospitals only: "Murillo Gardens" took the Casa de Murillo museum, the
  search's first answer (the gardens were its third). A garden, a park or a square now counts too: the name's last
  word in English and German ("Hyde Park", "Trafalgar Square"), its first in the Romance languages ("Jardines de
  Murillo", "Piazza Navona"), so "Park Lane" and "Park Hyatt" name no park, and never for a place to stay or with
  `--kind`. A candidate of that kind is taken; with none, `add-point` exits 2 with the alternatives. A playground, a
  car park, a bench … only stands in the place a query names and takes its name ("Parque Metropol Parasol", a
  playground on the square of the Setas): it is never that place unless the query or `--kind` asks for one, and the
  refusal names it; `--pick` takes another.
- **The city is the stop.** `uw plan` took a hotel as a trip's stop, so every day read "Mon 2 Nov · Hotel Alfonso
  XIII", the first "Arrive in Hotel Alfonso XIII", and the hotel left the places list. A place to stay (a hotel, a
  hostel …, or a place `uw stay` picked) is now refused as a stop unless the map's `expect` names it, with the commands
  that pin the city and keep the hotel as its stay.
- **A point is named.** `uw stay` with a point for `--near` and no `--near-label` wrote "2 min walk to the chosen
  point" on each stay. It now exits 2 before any lookup and asks for a name ("the centre of Seville").
- Pages kept for hours in the shared cache (`uw handoff`'s source check, what `uw cite` read) are dropped after two
  weeks, as answers are.
- **Tests:** two places on a page that names neither fail `uw validate` while the turn has time and warn when it has
  none, and pass each with its own page; `uw add-point` and `uw set` say when a page `uw cite` read does not name the
  place, one place alone on it too, with no second request, and say nothing for a page that names it or one uw cite
  did not read; the fix of a day with nothing to see names `uw cite`, never a browser card, and the places pinned with
  no page; a garden query takes the garden, none of that kind exits 2 with the alternatives, a playground named after
  the place exits 2 and `--pick` takes the place, a hotel named like a square is that hotel among places to stay; a
  hotel as the stop is refused and the city's days read "Seville"; a point with no label exits 2 with nothing looked
  up. Each fails without its change. Fixtures that cited one city page for every place now give each its own, and the
  source tests keep what `uw cite` read in their own folder.

## 0.1.27 (2026-11-02)

Fixes to 0.1.26.

- **A later turn keeps the days the person changed.** 0.1.26 failed `uw validate` on a full day with one place in
  every turn. Moving a place to another day in a follow-up left a day with one place and failed, and the fix it
  printed (pin one more, then `uw plan --force`) grouped the days by area again, which put the place back; a map
  planned before 0.1.26 failed at any later edit. `uw plan --sights` now writes when it planned the days
  (`planned_at`), and a day with one place fails only in that turn, while its clock shows more than about 3 minutes
  left. Otherwise it is a warning that names the days, and its fix is what the reply says: which days have one place
  to see, with an offer to add more (it asked for more sights even with under a minute left). The trip guide's reply
  list says so too, and its later changes say that a move is never planned again and that a dropped place leaves the
  map.
- **One place a day when the person asks for it.** `uw plan --per-day 1` is kept in the plan (`per_day`), and its days
  with one place pass.
- **A place the lookup cannot pin.** The one-place error's fix now ends as the empty day's does: while the place
  search is down, the place goes on its day as a link to its page, after the plan.
- **The turn budget off is time to add.** With `UW_TURN_BUDGET=0` (a background job's), `uw validate` counted no time
  left and only warned about a day with one place.
- **A farmhouse hotel is the hotel.** 0.1.26 kept every `place=*` the search listed first. A dwelling, a farm or a plot
  is one building or holding, so the hotel, museum or guest house of its name there is the place again; a square, a
  quarter or a town keeps its own kind.
- **Tests:** a move in a later turn warns and names the day, while the turn that planned the days still fails it; a
  plan from before `planned_at` warns; `--per-day 1` passes; the fix names the way through while the place search is
  down, and a link on the day clears it; the late warning's words; the turn budget off fails it; a dwelling, a farm and
  a plot give way to the hotel, museum or guest house of their name. Each fails without its change. Two test files no
  longer take a turn clock from the environment that runs them.

## 0.1.26 (2026-11-02)

Fixes from a "Plan 3 days in Seville for a first visit: where to stay, what to see each day, on a map" run that
planned one sight a day, each citing its encyclopedia article.

- **A full day takes 2-3 places.** The trip guide asked for "2-3 per city", which three sights in one city meet, and
  `uw validate` only warned about days with one place, with a fix that asked to add sights "until each stop has 2-3":
  the run replied with almost seven minutes left. The guide now asks for 2-3 sourced places a full day. With
  `--sights`, `uw validate` fails a full day with one place, as it fails one with none, while the turn clock shows more
  than about 3 minutes left; with less it is a warning that asks for sights "until each full day has 2-3". A day with
  none still fails whatever the time.
- **A sight cites the venue's own site where the turn found one.** The guide's step said each place's source is "its
  own page", which its encyclopedia article is too. The command and the template now name the venue's own site, and
  the article is only for a venue whose own site the turn did not find or could not read. At most about 2 pages a
  sight, in place of 8 a city.
- **A square stays a square.** The place search listed a square first and an artwork of the same name on it, and
  `uw add-point` took the artwork for the square mapped twice, so the map called the square "Artwork". A place in its
  own right (a square, a quarter, a town) keeps the kind it is; a locality, which only names a spot, still gives way
  to the place of its name there.
- **A place to stay cites its own record.** Each stay from OpenStreetMap linked OpenStreetMap's licence page as its
  source, and so did the plan's base line. It now links the place's own page in OpenStreetMap (what is mapped there:
  its name and kind); the licence stays in the map's credits.
- **Tests:** a 3-day plan with one sight a full day fails `uw validate` with `--sights` while the turn has time, and
  passes with two a day; with under 3 minutes left it is a warning, with "each full day" in its fix, and a day with
  none still fails; a stay's source is its own OpenStreetMap page, also on the plan's base line; a square found first
  stays the square, with its own kind; the trip guide's words. Each fails without its change.

## 0.1.25 (2026-11-01)

Fixes to 0.1.24.

- **"travelling" is a routing word too.** Instafy's skill router folds "traveling" and "travels" into "travel", but
  keeps the double l of "travelling" ("travell"): "I'm travelling to Kyoto for 5 days, what should I see each day?"
  matched no routing word of this skill, or of any other, with "travel" or without it.
- **Tests:** the skill's routing words include "travelling". It fails without it.

## 0.1.24 (2026-11-01)

Fixes to 0.1.23.

- **The card's site is the map's own folder.** 0.1.23's card command named the site's path (`uw host <site>`) and ran
  from the folder `uw new` ran in, usually the space's. Instafy takes the folder `instafy preview open` runs in for
  the card's site: where it starts the map again after a sleep, and whose changes take a new picture for the card. So
  every change in the space counted as the map's (a page another chat built retook the map's picture, and two maps
  retook each other's), and run from the site's own folder, as Instafy's page and preview skills run a card, the
  command did not start the map. Step 3 and `uw new`'s "Next" line now give `(cd <site> && instafy preview open
  --title "<title>" --serve-cmd "uw host . --port {port}" --start --json)`, run where `uw new` ran: the card runs in
  the site's folder and serves it from there. A folder with no `index.html` still answers 404.
- **A folder's 404 is in plain words:** "There is no page here." A card started on such a folder before 0.1.23 shows
  it to the person who opens it. `uw serve` no longer warns that it serves a file listing; it says the folder's
  address answers 404, and the help says where a gallery's sites are.
- **A raised sheet shows its places while it rises.** 0.1.23 kept the list's end where it was until the sheet arrived,
  so a list raised by a tap stayed blank for the whole slide, and stayed blank after the host hid the frame mid-slide.
  The end is set for the snap at once again and slides with the sheet (a length with the sheet's own transition):
  each frame of a slide ends the list at the frame's edge, never under a host's composer, also in a frame that draws
  none of the slide.
- **"travel" is a routing word again.** "I'm traveling to Kyoto for 5 days, what should I see each day?" reached no
  skill without it. "route" stays out.
- **Tests:** the card's command, chained after `uw new` from the space's folder through a shell, runs `instafy preview
  open` in the map's own folder, and its serve command serves the map from there; a folder's 404 is in plain words and
  `uw serve` says so when it starts; the sheet's list end is set for the snap at once and engine.css gives it the
  sheet's transition; in a browser, a sheet raised by a tap ends its list at the frame's edge in every frame drawn
  while it rises, with its places coming into view, and again after the host hides the frame mid-slide; `travel` is a
  routing word. Each fails without its change.

## 0.1.23 (2026-11-01)

Fixes from a "Plan 3 days in Seville … on a map" run whose card opened a list of the space's files instead of the map,
and from a "put the hours and the metro route on a small page" request that was built inside a map site.

- **The card's command serves the site by its path.** SKILL.md step 3 said to post the card "from the site's folder"
  with `--serve-cmd "uw host . --port {port}"`. The turn chained `uw new sites/seville-3-days … && instafy preview open
  …` in one command from the space's folder, so `.` was the whole space, and the card opened a list of its files
  (`sites/`, `AGENTS.md`, `CLAUDE.md` …); its picture showed that list. Step 3 and `uw new`'s "Next" line now give
  `--serve-cmd "uw host <site> --port {port}"` with the same path `uw new` was given, run from the same folder.
- **A folder is its `index.html` or a 404.** `uw serve` and `uw host` answered a folder with no `index.html` with a list
  of its files, which `instafy preview check` took for the page. They now answer 404 (also before the redirect that
  adds the trailing slash, so no folder name is given away), which the check reports. Hidden files and paths outside
  the folder stay refused.
- **The skill claims a map, or places on one.** Its description claimed "any request that involves a map (… walks,
  routes, trips …)" and `route` and `travel` were routing words, so a page with opening hours and a metro route was
  built inside a 32-file map site and served without the host's theme. The description now claims a map, or places on
  one (hotels or areas to choose from, places nearby, a trip's stays and sights, recolouring map features); `route`
  and `travel` are no longer routing words; and "No map (a plan, a list, a page of hours or directions)" names the
  page starters, never a map site.
- **A day's stops leave out its base.** The Plan tab's row for a day with the hotel and two sights read "3 stops"; the
  base (`uw plan`'s "Base: …" item, where the day starts and ends) is no longer counted.
- **Days in one place list no "Stations" group.** A one-city map whose turn placed the city's station with `uw station`
  listed "Stations 1"; `uw plan` with one stop now leaves the layers `uw station` made out of the places list, as it
  does the stop's own layer. The station stays on the map, and a trip of several stops lists its stations again.
- **A sight's source is the venue's own site first.** The trip guide said "(the attraction's own site, a national
  park's, else its Wikipedia article)"; a run cited Wikipedia for every sight. It now puts the venue's official site
  first, as the web-research skill ranks sources, says how to find it (one you know, or the official site a reference
  search lists), and keeps the Wikipedia article for a venue with no site that names it and can be read.
- **The phone sheet's list never runs under the host's composer.** The list's end was set for where the sheet was
  going while it was still drawn where a drag left it: let go after a drag up, the raised sheet's rows ran on to the
  frame's bottom edge, under a host's floating composer, for the length of the slide, and for as long as a frame that
  was out of view drew none of it. The list's end now follows the sheet while it is dragged, keeps its place while the
  sheet slides up until it arrives, and takes the lower end at once when it slides down.
- **Tests:** the card's own command, run from a space's folder, serves the map and nothing outside it, while the
  space's folder and its subfolders answer 404 with no list; the stop count; the Stations group for one and two stops;
  the skill's description and routing words; the sourcing guide; the sheet's list end while it slides (a unit test)
  and, in a browser, after a drag released in a frame that draws none of the slide. Each fails without its change.

## 0.1.22 (2026-10-31)

Fixes to 0.1.21.

- **Each place on the map draws its own sign.** `add-point` registered a new layer with the first place's sign as the
  layer's `style.emoji`, which the map draws on every place in the layer: with a palace pinned first, the cathedral
  showed the palace's castle, and with a cathedral pinned first, every palace and square showed the sign of a place
  of worship. A layer `add-point` registers has no sign of its own now: each place draws its own, and the Map key
  shows the first place's. A `style.emoji` set on a layer by hand still wins.
- **A place pinned after the days were planned fails `uw validate`.** `uw plan` named a lookup still running, but once
  it had finished, a map validated without planning again passed with that place on the map and in no day. `uw plan`
  now lists in the plan the places of its `--sights` layers that it put on no day (`"unplaced"`: no room on their
  stop's days, or far from every stop), and `uw validate` fails while a place of those layers is in no day and not
  listed there ("on the map but in no day of the plan: … (pinned after the days were planned)") until
  `uw plan … --force` places it.
- **A temple has the neutral sign of a place of worship.** The `temple` kind, which finds Buddhist, Taoist, Hindu,
  Jain and other temples as well as Shinto ones, showed a Shinto shrine gate (⛩️); it shows 🛐 now. A `shrine`
  (Shinto) keeps the gate.
- **A castle has the plain castle sign** (🏰), not the Japanese castle (🏯): the Alcázar of Seville showed it.
- **Tests:** the Seville fixture run checks the sign each sight is drawn with, that `uw validate` fails after the slow
  lookup has finished until the days are planned again, and that a place the days have no room for (two a day) is
  not called late; the registry test checks that a layer `add-point` registers has no sign of its own. Each fails
  without its change.

## 0.1.21 (2026-10-31)

Fixes from a "Plan 3 days in Seville for a first visit: where to stay, what to see each day, on a map" run whose map
had one sight in three days, and whose reply said the run had ended with six minutes left.

- **`uw plan` and `uw validate` name the uw commands still running on the site.** The run looked up four sights in one
  command. Its command tool stopped waiting after 30 s and answered with a session and no exit code; the turn printed
  only the command's output, which was empty, so it planned the days and replied while the lookups ran on. A network
  command run on a site's folder now leaves a mark in the site's state folder while it runs (`running/<pid>.json`) and
  removes it when it ends. `uw plan` names the ones still running ("Still running on this site: uw add-point … (35 s
  so far). What it finds is not in this plan yet: wait until it has finished …"), in its JSON too (`still_running`,
  `next`), and `uw validate` fails while one runs, as what it finds is not on the map yet. A mark whose process is
  gone (killed with its turn) or whose time is up does not count. The steps `uw handoff --apply` runs as uw commands
  of their own share its run, so they never name it or each other.
- **A place the search found is not "Not found yet".** The search had each of the run's sights as its first hit in
  range, and `add-point --strict-name` refused three of them as not matching their own names, so the map listed them
  as not found: "Real Alcázar de Sevilla" (the search also found streets in Alcázar de San Juan, Ciudad Real, 330 km
  away, whose town made "Real" and "Alcázar" read as words of the area), "Plaza de España, Seville" ("plaza" is a
  generic word and "España" the country) and "Triana, Seville" (the district the other hits lie in). The words of the
  area now come from the hits in range, and a hit whose own name is the query's name (accents, case and punctuation
  aside; the part before a comma) is a match.
- **The guide no longer says to reply "with time to spare".** SKILL.md said "card + map + verdict early, reply with
  time to spare", and the run's reply blamed the run's end with six minutes left. The turn clock's rule stays: under
  about 3 minutes left, start nothing slow and reply.
- **No suggestion chips.** SKILL.md ended a reply with a ```suggestions block, and the trip guide with "2-3 one-tap
  follow-ups"; Instafy shows no chips, so such a block would show as text. Both are gone, and so are the trip guide's
  other one-tap follow-ups.
- **Days in one place have no "Stops" group.** The places list had a "Stops 1" group with the city itself. `uw plan`
  with one stop sets that layer's `"list": false` (the Plan tab names the stop); a trip of several stops lists them
  again.
- **A place of worship has the neutral sign.** A cathedral showed a shrine gate (⛩️), the sign of every
  `place_of_worship`; it is 🛐 now, any faith's. A temple or shrine the places search found by its religion keeps its
  own.
- **Tests:** a fixture run of the Seville request with the search's own answers for the run's queries, one lookup per
  command and one of them slow: `uw plan` and `uw validate` name the slow one while it runs, and "Not found yet" does
  not list it; once it has finished, each full day has 2 or 3 sights cited from their own pages, "Not found yet" lists
  only the place the search did not find, the stop is not a group in the places list, and `uw validate --signal`
  passes. Unit tests for the marks (a process that is gone, a mark out of time, the same run), the name rule, a far-off
  hit's town, the neutral sign and the guides' words. Each fails without its change.

## 0.1.20 (2026-10-31)

Fixes to 0.1.19, found in its review.

- **Two towns a short ride apart are a trip again.** 0.1.19's `uw plan` refused any two stays closer than about 15 km
  as "places in one city", with no way past it: "2 nights in Positano, then 2 in Amalfi" (10 km), Nice and Monaco
  (13 km) or a night at the airport before the city could not be planned, and with both stops in the map's "expect"
  `uw validate` asked for the plan that `uw plan` refused, so the map could never pass. The refusal now holds only for
  places in one city: a sight, a square, a neighbourhood or a pin with no kind, and two stations of one city. Two
  places of their own (a city, town, village or island, a station or an airport, by the stop's `kind`) are planned as
  before, and so is a stop beside one of them when the map's "expect" names both (a night at a hut above the town:
  `uw validate` asks for each in the plan). Two pins that are neither stay one city, whatever "expect" lists.
- **The refusal gives the nights of the places it refuses.** On a trip with other stops it said to plan one stop with
  the whole trip's nights (`--nights 5` for two Seville pins and Córdoba); it now gives those places' own nights
  (`--nights 3`), "with the trip's other stops as they are".
- **`uw validate` counts the stops on the map.** "asked for but not on the map: … (N of M stops on the map)" counted
  only the stops that were also in the plan, so a stop on the map but in no day made the number too low; it counts
  every stop on the map.
- **`uw new --json` keeps its next steps.** The JSON result had only the site's facts, so a turn that made a trip's
  site with `--json` never saw "Then: a trip (…): follow reference/itinerary.md ("One base" for days in one place)".
  The result now carries the same lines as `next`.
- **Corrected note (0.1.19, "dark from its first frame"):** the host's theme before the first frame comes from the
  last layout at the same address in this tab, which is a reload of the same frame (Studio's Reload button). Studio
  opens a site at a new address each time, so a card press or a reload of Studio still waits for the host's layout
  message. Only `engine/host-theme.js`'s comment changes.
- **Tests:** unit and command tests for two towns (with the stops in "expect" and with no "expect"), a city and a
  city-state, a station and a village, a night at the airport, two stations of one city, a hut above a village (a trip
  only when "expect" names both), sights listed in "expect" with a night each (still one city), the refusal's nights
  on a trip with another city, the stop count, and `uw new --json`'s next steps. Each fails without its change.

## 0.1.19 (2026-10-31)

Fixes from a "Plan 3 days in Seville for a first visit: where to stay, what to see each day, on a map" run, whose plan
made each day a place of its own ("Travel day … about 10 min by train" between neighbourhoods 2 km apart), had four
dates for three days and a "Days" group in the list; and from reloading a map in a dark Studio.

- **`--expect` takes only a trip's stops with their nights.** The run listed its own items there ("Where to stay",
  "Day 1: historic center", …), renamed its pins to match them ("Day 1 · Alcazar and cathedral"), and those pins
  became the trip's stops. `uw new --expect` (and `uw validate --expect`) now refuse anything but stops with nights,
  before anything is made: "Name only the trip's stops with their nights ("Lisbon:3"). Days and stays come from uw
  plan and uw stay." `uw validate` reads only the stops a map lists (other items an older map listed are not read),
  and SKILL.md rule 8 says only that.
- **`uw plan` refuses stays in one city.** Two stays in a row (nights at both) closer than about 15 km
  (`trip_out_km` in `scripts/plan-checks.json`, the distance that already makes a place a trip out of town) are
  refused: "These are places in one city (… are 1.2 km apart). Plan one stop (--ids <city> --nights 3: …); its sights
  are grouped into days by area." A stop passed through (0 nights: an airport, a station out of town) and a loop's
  return to its first stop are not stays. A wrong plan then never reaches the map.
- **Days in one place have no departure date.** "3 days" was 3 nights plus a fourth date ("Leave <city>.") with
  nothing on it. A plan with one stop now has a dated day per night and no departure day; the stay line for the reply
  still runs to the day the traveller leaves ("Seville 3 (3 nights, Sun 1 Nov – Wed 4 Nov)"), the dates a booking
  needs. A trip of several stops keeps its departure day.
- **A reloaded map is dark from its first frame.** A dark map faded in from the style's light land on every load:
  MapLibre fades a paint change over 300 ms, the first look too, and on a reload the cached light tiles showed through
  it. In a dark host on a light device, the light page also showed until the engine's modules ran. The map's look now
  goes in without a fade until the map is drawn (later changes, the hour, still fade), and the host's theme from its
  last layout in this tab goes on the page before it draws (`engine/host-theme.js`, loaded first by `index.html`). A
  site made before 0.1.19 keeps its own `index.html`, so `uw upgrade` brings it the first half only. The `ready` in the
  layout-ack (0.1.17) already keeps a host's line until the map is drawn.
- **Tests:** a fixture run of the Seville request (place search, lodging search and walking router mocked): the run's
  own `--expect` list is refused, its pins as stops are refused, and the guide's flow gives one stop, three dated days
  of 2-3 sights each cited from its own page, three hotels from `uw stay`, no travel day and no "Days" group, and
  `uw validate --signal` passes. Unit tests for the stops-only `--expect`, the one-city refusal (a 0-night stop and a
  loop pass) and the plan's dates. A host-frame browser test reloads a map three times in a dark host on a light
  device and finds no light frame; it fails with either half of the change taken out. A synthetic trip in the
  itinerary tests passes through its stop 10 km from the first instead of staying there.

## 0.1.18 (2026-10-31)

Fixes to 0.1.17, found in its review.

- **The plan waits for each lookup to finish.** A command tool answers a lookup that outlasts its wait with a session
  and no exit code, and the trip guide ran `uw plan` once each lookup had "answered". It now runs `uw plan` once each
  has finished (an exit code), and waits on one still running instead of starting it again. The team handoff's report
  says the same where the model acts on it: the sights the place lookup could not place come with "run each in a
  command of its own, and once each has finished … uw plan … --force" (it said "run these", and pasted into one
  command, one slow lookup held back the rest and the plan).
- **`uw wait` ends within a command's wait.** A command tool waits at most 30 s for a command, then answers with
  the output so far. `uw wait` waited 50 s, so a turn waiting on a long job (a team's `uw handoff … --apply --detach`)
  got that output with no word that the job ran on. It now waits 25 s, then says "still running … run `uw wait <id>`
  again" itself.
- **A map that cannot draw keeps its card's picture.** Its error screen set the page's ready mark, so the card's
  picture became the error message and a page check counted the page as drawn. It now only tells its host `ready`;
  the mark stays "false", as `__uwReady` does.
- **Every map that cannot draw says why, at once.** A style that does not load (one that does not parse), settings
  that are not an object and a start that breaks on its settings (a layer list that is not a list) left the map empty
  with no reason, and, with 0.1.17's `ready` in the layout-ack, held a host's "Opening <title>…" for 15 s. They now
  show why and say `ready` at once. One message shows, however many errors the style reports.
- **Tests:** a host-frame browser test for four maps that cannot draw (each says `ready` once, keeps its ready mark
  "false" and shows one message), one for `uw wait` (it ends within 30 s on a job still running, and says so), and
  the trip guide's test now also reads the team report's line; each fails on 0.1.17. A host-frame test for a layout
  whose chrome covers the frame's bottom while the tiles load (the places fit above it at once) covers 0.1.17's refit
  on a host layout, which no test did: it fails without that refit. Two `uw handoff --apply` suites no longer reach
  the live tile server: the rail track's fallback reads their mock's tiles.

## 0.1.17 (2026-10-31)

Fixes from a "Plan 3 days in Seville for a first visit … what to see each day, on a map" run, whose map had one sight
in three days and no Plan tab, and from reloading that map dark in Studio.

- **One lookup per command, then the plan.** The run put three sight lookups and `uw plan` in one command, twice. A
  slow lookup outlasted the command, so the sights after it and the plan never ran, and the turn replied with minutes
  left. Phase B of the trip guide now runs each sight in a command of its own, one `uw add-point` per command, and
  `uw plan` once each has answered, with the sights that landed (one not found stays out, in the reply's unverified
  line). A team's unplaced sights run the same way.
- **The host's dark theme counts at once.** In Studio on a light device, the frame learns Studio's dark theme from
  Studio's message, which can come after the map's style is in. The map then stayed light under the dark page until
  every tile was in (2 to 3 s on a reload). The basemap now follows a theme change from the moment its style is in.
- **A frame resized while the tiles load keeps its places in view.** The first view was fitted again to a new frame
  size only once every tile was in, so a frame that got its height while the tiles loaded showed its places zoomed
  out, then zoomed to them. It now fits them again at once, from the map's first frame on, until someone moves it.
- **Studio says it is opening the map until the map is drawn.** After a press on a map's card, Studio said "Opening
  <title>…" only until the frame loaded, and the map then drew itself for 2 to 5 s in a dark, empty pane. Studio keeps
  its line for a page that lists "ready" in its layout-ack, until that page says `ready`. The map now lists it and
  says `ready` once its first view is drawn, or at once when it shows why it can't draw.
- **Tests:** three browser tests in a host's frame (its theme after the style is in, a resize while the tiles load,
  `ready`), and one for the trip guide's one lookup per command.

## 0.1.16 (2026-10-30)

Fixes to 0.1.15, found in its review.

- **Planning the days never narrows the first view.** `uw plan` framed only the trip's own layers, so a hand-picked
  place it was not given (a day trip, a marked airport) fell out of the first view, and `uw validate` then called it a
  wrong match. The trip's frame now also keeps every layer `uw fit` frames.
- **The next-sight rule is for sights.** A place to stay (`--kind hotel`, a stays layer) that cannot be pinned no
  longer ends with "add the next sight from the city page"; `uw handoff` lists its researched hotels itself.
- **A site's own road-number colour stays.** At night a sign whose number colour an override set keeps the sprite's
  image and that colour, as the day/night look never overwrites an override.
- **Tests:** the refusal test reads Taiwan's lodging registers from the fixtures' cache instead of downloading them,
  and the first-view browser test waits for a drag's inertia to end before it resizes the frame.

## 0.1.15 (2026-10-30)

Fixes from a "3 days in Porto for a first visit … what to see each day, on a map" run, whose map had one sight in
three days, and from looking at that map dark and on a phone.

- **A sight that cannot be pinned is listed, and the next one is added.** The run tried one sight four times with
  `--strict-name`, and the refusal only invited another try. Every `--strict-name` refusal now ends with the trip
  guide's own rule: "Retried once? List it as unverified and add the next sight from the city page." (also as `next`
  in `--json`).
- **Sights come from this turn.** The run replied after three minutes, with two days still empty, saying a browser
  would gather more sights; none did. Phase B of the trip guide now says: "Sights come from `uw cite` in this turn,
  never from a browser card."
- **A trip's first view frames its places.** The view stayed on the city centre `uw new` was given, west of the old
  town, so a phone opened with the base and the sight at its right edge. `uw plan` now frames the trip (its stops,
  stays, legs and day places, as `uw fit --layers`), and `uw fit` counts a trip's stations and places to stay among
  what it frames. The engine also fits the first view again when the frame changes size under it (a wide frame
  turned phone-sized, the host's bars over it), until someone moves the map.
- **A dark page draws a dark map from its first frame.** The day/night look waited for every tile, so a dark page
  showed the style's light land until they came (a white map for seconds on a reload). The look is now applied as
  soon as the style is in, before its first frame.
- **Road shields read on a dark map.** Kept as the sprite draws them, they were glaring light boxes on the dark map.
  At night a sign is drawn as its night version: the sprite's own image with light and dark swapped (a dark box with
  a light edge, a coloured shield a lighter one) and a light number. By day it is the sprite as it is.
- **The phone sheet follows a drag from its handle.** A mouse (and a browser that sends mouse events for a phone) is
  not held by the handle it pressed, so the drag's moves went to the map and the sheet never rose. The sheet now
  follows the drag wherever the pointer goes.

## 0.1.14 (2026-10-30)

Fixes to 0.1.13, found in its review.

- **The last check refreshes the card's picture.** Step 9 ran `instafy preview check --phone`, which loads the phone
  size only, and the check pictures only its desktop load, so the card kept the empty map step 3 posted it with and
  the bare "Map" line. Step 9 now runs the check at both sizes (`instafy preview check --port <port>`): its desktop
  load refreshes the card's picture and its facts line. A later change to a trip ends with step 9 too.
- **After a plan or a team job, the next step is step 9.** `uw plan` and `uw handoff --apply` still said "then the
  preview card", a step the turn no longer has (the card is out since `uw new`); they now name step 9.
- **A trip that starts at a stop with no night has every night it was given.** A first stop passed through (an airport,
  `--nights 0,…`) got a day of its own, "Arrive in …; night 1 of 0.", so the stay after it started a day late, and
  since 0.1.13 counts the arrival day `uw validate` asked for places on a day no place can go on. The trip now starts
  with the travel day that leaves that stop, on the arrival date.
- **A day with nothing to see says when re-planning is enough.** A plan made before 0.1.13 has its arrival day bare
  and fails `uw validate` now. The error says `uw plan … --force` spreads the places already pinned over every day,
  the arrival day too, so a stop with as many places as days needs no new ones.

## 0.1.13 (2026-10-29)

Fixes from a "Plan 3 days in Lisbon for a first visit: where to stay, what to see each day, on a map" run, where the
turn ended with no card and no places to stay, and its three sights cited one city page.

- **The card comes first.** The card was posted at the end (step 9), and the turn ended while `uw stay` still ran, so
  there was no card; the reply pointed at the map anyway. `SKILL.md` step 3 now runs the one `instafy preview open
  --title "<title>" --serve-cmd "uw host . --port {port}" --start --json` right after `uw new` writes the site, before
  any lookup, and `uw new` names that command as the next step. A slow lookup can cost the map content, never its card.
  Step 9 is now `uw reload <site>` (open viewers update) and `instafy preview check` (refreshes the card's picture);
  the trip guide and the team handoff do the same. No reply line points at a card (already so since 0.1.10).
- **`uw stay` answers within its own time.** It waited on a busy Overpass for up to two minutes (its 120 s limit),
  three runs side by side, and the turn ended with all three still running. Its limit is now 30 s: the lodging
  search gets most of it and the rest is kept for the walks, the English names and the write, so a busy Overpass
  gives the place search's shorter list (marked partial), and a lodging register that cannot answer in time (a first
  download on a slow link) gives way to OpenStreetMap. Hotels and hostels alike. When nothing answers in time it says
  so plainly: "No places to stay found near <place>: …", the line for the reply, and the command to try again later
  (exit 4). The place search's list also keeps hotels mapped as buildings: it dropped every place that was not a
  single point, so a fallback near Baixa had hostels and no hotel.
- **Every day of the stay gets a place.** With three sights for three days the arrival day had none and the next two
  had one and two. The trip's arrival day is one of its days now: it takes a place as soon as there are more places
  than full days (`plan-checks.json` `first_day_over` 1), and `uw validate` fails while it has nothing to see in a plan
  made with `--sights`, as for the other days.
- **A place cites its own page.** The trip guide says a city's page only tells which places are worth it: each place's
  source is its own page, the one `uw cite` reads. `uw validate` warns when places cite one page (anchors on that page
  included) and says how to give each its own.
- **Road numbers draw on a dark map.** The night look turned a road shield's number light and dimmed its light box,
  so shields read as blank grey boxes. A sign (text drawn centred on its own icon) keeps its sprite's colours at every
  hour.
- **The resting phone sheet clears what sits below it.** Its tab bar ended at the frame's bottom edge, against the
  host's floating chips. It now ends 12 px above that edge, over the sheet's own colour, with nothing of the list
  showing in the gap.

## 0.1.12 (2026-10-29)

Fixes to 0.1.11, found in its review.

- **A place next to a station is taken only under a name it has.** 0.1.11 took the nearest square, park or sight within
  600 m of a station whatever its name, and showed it under the name asked for. The search's filtered answer lists
  places that only share a word with the station ("St Pancras Lock" for "St Pancras International") or only the city
  (parks across Paris for "Gare du Nord, Paris"). The place is now taken only when the name asked for is its own name or
  one of its other names in OpenStreetMap (Rossio is the square's `alt_name`: one Overpass lookup); otherwise the station
  stays. When that cannot be checked the station stays too, and the warning names the place and its `--osm` id.
- **`uw stay` never says there is no hotel when one is in range.** The hotel only took the place of a second pick of
  one kind, so with `--max 1`, with picks of different kinds, or with the hotel in the building of the hostel it would
  replace, no hotel was picked and the output said "No hotel within 800 m" while one was 450 m away. The closest hotel
  now takes the place of the last hostel, or of the last pick; "No hotel within …" is said only when none is in range.
- **Plain words for the kinds of places a trip goes to.** 0.1.11 left out every kind not on its list, so "National
  park", "Nature reserve", "City gate", "Town hall", "Water park" and others that 0.1.10 showed had no kind, and neither
  had the lines `uw lines` writes ("subway", "tram", "ferry"). They have their words again ("Metro", "Tram", "Ferry"); a
  kind with no plain word ("board") is still left out.
- **A search box a keyboard focuses is brought into view.** With the phone sheet lowered the box is out of view; a
  keyboard (Tab) could focus it there and it stayed hidden. It now opens the sheet half way. Focusing a box in view
  still never moves the sheet.

## 0.1.11 (2026-10-29)

Small misses from the fourth 29 Oct 2026 drive ("3 days in Lisbon", on a 375×812 phone).

- **A kind with no plain word is left out.** Arco da Rua Augusta's card said "Board": OpenStreetMap has an information
  board by the arch under its name, and a card showed any kind as its tag. A place's kind now shows only as a plain word
  ("Museum", "Square", "Place of worship", "Café") or not at all; a kind written by hand ("B&B", "Day trip") stays as
  written. Every kind the uw commands write has its word.
- **A square named like its station is the square.** "Rossio" went on the map as Rossio railway station, "Station" on
  its card: OpenStreetMap names the square "Praça Dom Pedro IV", so the name search found only the station. A station
  is never the place it is named after unless the query (or `--kind`) asks for transit: `uw add-point` looks for that
  place among squares and places to walk to within 600 m of the station and takes the nearest, shown under the name
  asked for ("Rossio", its own name under it). The station stays an alternative (`--pick N`).
- **`uw stay` keeps a hotel with the hostels, or says it found none.** Baixa's three closest were hostels, and the reply
  guessed "no hotels were confirmed". With hotels asked for (the default `--kinds hotel,hostel` too), a hotel in range
  is always a pick: the closest takes the place of the last of three hostels. None in range is said: "No hotel within
  800 m of <place>", in the line the reply copies too (JSON `no_hotel`).
- **The raised phone sheet shows its list.** Half open, in Studio's 572 px frame, it showed the search box, the
  "Sights" heading and half of the first sight, cut at the edge where Studio's chips and composer start. Half open now
  shows at least 240 px of the list, as far as the frame has room, and the list fades out over its last 16 px just above
  the bottom edge (a host's composer, the phone's home bar) instead of running on under it.
- **Search focus leaves the sheet where it is.** Focusing "Search places" raised the sheet to the top, so the next tap
  opened another place. Typing filters the list in place.
- **"© OpenStreetMap contributors" once.** The Map key's Sources listed the basemap's credit and `uw stay`'s
  "© OpenStreetMap contributors (ODbL)"; credits that say the same thing (links, case and a licence in brackets aside)
  now show once there and in the map's ⓘ.

The drive also saw the map stay dark after Studio switched to light. Not reproduced: Studio sends its new theme and the
map follows at once, the sheet and the basemap, on screen or hidden; a browser test now guards it.

## 0.1.10 (2026-10-29)

Fixes from the fourth 29 Oct 2026 drive, where a comparison page's card showed the Lisbon map and the map's own card
died, and the map turn ended with "Open the map from its preview card" and no card.

- **One command serves the map and shows its card.** Step 9 ran `uw host <site> --port 4173 --detach`, then the
  `instafy preview open` line it printed, and turns skipped the second step. Every site in a space was put on 4173.
  Now step 9 is one `instafy preview open --title "<title>" --serve-cmd "uw host . --port {port}" --start --json`
  from the site's folder: Instafy picks a free port for the map, starts it, posts the card and takes its picture.
  The skill names no port. `uw host … --detach` no longer prints a second way to show the map in Instafy.
- **No sentence points at a card.** "Open it from the card" left the skill's reply (step 9, Phase C) and the trip
  guide's reply: the card speaks for itself, and a turn that posted none never says it did.
- **The card's picture waits for the map.** The engine marks the page `<html data-instafy-ready="false">` while it
  draws and `"true"` once it is idle with its tiles drawn and its description written, with `window.__uwReady`.
  Instafy's preview picture waits for that mark, so a card no longer shows an empty map.

Step 9 needs an Instafy runtime whose `instafy preview open --start` picks the port (`{port}`); the runtime release
that pins this version has it.

## 0.1.9 (2026-10-28)

- **A finished step reads as done.** In the turn's step list a finished `uw new`, `uw host`, `uw geocode` and the
  other setup steps read "Working on the map" beside their check mark, as if still running. Those quiet labels now
  have a past tense, "worked on the map", which the step list shows once the step is done. They still never appear in
  the turn's one-line summary.

## 0.1.8 (2026-10-28)

Fixes from the third 28 Oct 2026 drive ("3 days in Lisbon … what to see each day", on a phone).

- **Every day has something to see.** `uw plan … --sights sights,food,daytrips` ran before any place was pinned,
  `uw validate` only warned that the days were empty, and the reply shipped two full days with nothing on them. A plan
  made with `--sights` now keeps those layers (`"sights"` in the plan), and `uw validate` fails while a full day has
  no sourced place ("2 of 2 full days have nothing to see"), just as it fails for a stop asked for that is not on the
  map. `uw plan` says so when `--sights` names layers with no place yet, instead of "No --sights". The trip guide pins
  2-3 sourced places per day before the plan, and a place the lookup cannot pin goes on its day with its page's link.
  A plan without `--sights` (where to stay, not what to see) keeps the warning.
- **A stay's card in plain words.** "2 min walk (routed, 161 m) to Baixa · hotel in OpenStreetMap, 4★ (OSM tag)" is
  now "2 min walk to Baixa · hotel, 4★" ("about 2 min walk" when the walk is estimated). How each part is known (161 m
  along the streets, routed on OpenStreetMap; kind and stars as mapped) is under the card's collapsed "How we know",
  from a new `how` property any command can write.
- **The Map key's credits are one tap away.** The key ended with "Walking times: OSRM (FOSSGIS) on OpenStreetMap" and
  the other credits; they now sit under a collapsed "Sources", as on a card, and the map's ⓘ still shows them.
- **The sheet's title wraps.** On a phone it was cut after one line ("Where to stay and what to see each …"); it now
  takes two lines before it is cut, as in the side panel.

## 0.1.7 (2026-10-28)

Fixes to 0.1.6.

- **Plain words in what the agent passes on.** `uw stay` told the agent to say its picks came "from public
  registers/OSM", and `uw snapshot` without a browser to say the map "was validated". Both lines are copied into the
  reply, so they now say "from OpenStreetMap and public registers" and that "the map's data was checked, but not how
  it looks".
- **No words in single-quoted `--props` left.** Three examples still put words in single-quoted JSON, which an
  apostrophe breaks as "Alfama's" did: a stop placed by hand (`"station_of":"<City>"`, as in "L'Aquila"), a place
  geocoded by its address (`"source":"<where the address came from>"`) and `uw validate`'s hint for a day with no
  sourced place. They use `--props-file -` with a quoted heredoc, as does "One base"'s area to stay in, whose note
  now goes in that object instead of a double-quoted `--note`.

## 0.1.6 (2026-10-28)

Fixes from the 28 Oct 2026 drive ("3 days in Lisbon … what to see each day").

- **A trip is days too.** `SKILL.md` sent "nights in one or more places" to `reference/itinerary.md`, so "3 days in
  Lisbon" took the steps for choosing a hotel: one neighbourhood as the only "hotel" and the days written into the
  pins' notes, with no plan. A trip is now days or nights somewhere ("what to see each day"), routed before Phase A,
  and `uw new` points a trip to the itinerary. `uw validate` fails while a stop asked for with nights (`--expect
  "Lisbon:3"`) has no plan. "One base" never pins the area as a hotel: with no stay found it pins the area as the
  recommendation, labelled as one.
- **Plain words on the map.** A place card and the Places list said OpenStreetMap's own classes ("Baixa · Suburb",
  "Belém · Administrative") and "Source: OpenStreetMap search (Photon) · osm.org/node/…". Area classes now read
  "Neighbourhood", "District", "Area", "Town" (a bare "yes" or "house" says nothing), and map data reads "Map data ©
  OpenStreetMap"; another source keeps its name without the lookup in brackets. A new map has no "neighbourhood feel
  layer" subtitle.
- **Props without shell quoting.** `uw add-point` and `uw set` take `--props-file <file>`, and `--props-file -` reads
  stdin, so a quoted heredoc carries "Alfama's" or quotes that single-quoted `--props` JSON broke (3 of 18 steps
  failed on it). The skill and the itinerary use it for props with words in them.
- **Replies in plain words.** The reply rules leave out lookup services, commands and exit codes ("Overpass place
  search was unavailable"), say what was busy plainly, and name sources by who publishes the data.

## 0.1.5 (2026-10-28)

Fixes to 0.1.4.

- **Not a hotel named after the place.** `add-point`'s preference for a candidate whose own name is the query's (0.1.4)
  ignored generic words on the candidate's side too, so "Hôtel du Sacré-Cœur" or "Café Sacré-Cœur" counted as
  "every word of the query and no other" and replaced "Basilique du Sacré-Cœur", the landmark the search listed first.
  A generic word still never makes a name match, but a candidate's generic word the query does not have is a word
  more: only the place itself, or a name with every word of the query and none it lacks, replaces the search's pick.
- **Each leg at its place in the order.** A trip that goes the same way twice ("Lisbon → Porto → Lisbon → Porto")
  took the first Lisbon → Porto leg for both travel days since 0.1.4. A travel day now takes the leg at its place in
  the order between its two stops first (also when the list names a stop twice in a row), then any leg between them.
- **Every place that fits no day is named.** `not_on_plan` and "Not on any day" listed only places with a `"stop"`;
  a place without one goes to the nearest stop, and now it is named too when it fits no day there.

## 0.1.4 (2026-10-28)

Fixes from the 27 Oct 2026 live test ("Plan 3 days in Lisbon").

- **Days in one place.** `uw plan` takes one stop: "3 days in Lisbon" is `--ids lisbon --nights 3`, a stay whose days
  are loops from the same base, with no travel day. It refused one stop ("a trip plan needs at least two stops"), so
  the agent named the city twice and got "Lisbon → Lisbon … Travel day". A stop named twice in a row is now one stay
  (its nights add up), and one stop with 0 nights is a single day. `reference/itinerary.md` gains "One base": the
  city as the stop, stays in the area recommended (`uw stay --near <lng,lat> --near-label "<area>" --stop <city>`),
  places by area, the plan. A stay near a district walks "to <district>", not "to the station".
- **A day's places lie together.** `uw plan` groups a stop's places by area: the closest share a day (no day spans two
  areas when another split exists, and places in one area are shared evenly), each day in walking order from the
  base, the area nearest the base first; the trip's first day takes an area too when the full days would hold more
  than 2 places each. Places were spread over the days by
  count, which put Jardim da Estrela on the Alfama day. `uw plan` and `uw validate` warn when a day has a place far
  from its other places or nearer another day's, and name the day it belongs to ("… is 2.2 km from that day's other
  places but 0.1 km from "Basílica da Estrela" on Fri 30 Oct"); a day trip far out of town is judged on its own. The
  thresholds are data: `scripts/plan-checks.json`. Places that fit no day (over `--per-day`) are named in the output
  (`not_on_plan`) instead of being dropped quietly. A travel day takes the leg between its two stops before the leg at
  its place in the order.
- **The place, not a place named after it.** `add-point` takes a candidate whose own name is the query's name (or
  every word of it and no other) over one that only contains it, whatever order the search gave: "Padrão dos
  Descobrimentos" is the monument, not "Miradouro do Padrão dos Descobrimentos". A station or stop is never preferred
  this way unless the query asks for a kind of transit (the zoo, not the metro station named after it; "… Airport"
  still gets the airport).
- **The departure day says what it is.** The day after the last night carries `"depart": true` and "Leave <stop>.";
  nothing is planned on it, its row says "Departure" instead of looking like an empty day, and the page's "Trip · N
  days" does not count it ("3 days in Lisbon" reads "Trip · 3 days").
- **A preview the space can start again.** `uw host --detach` (and `uw serve --detach`) prints the one command that
  starts the same server in the foreground (with the site's absolute path, so it runs from wherever the card was
  opened) and the `instafy preview open … --serve-cmd "…"` line, and `SKILL.md`
  step 9 runs that line, so a stopped or sleeping map comes back from its card on any platform. A server keeps its own
  record while it runs, and one of the same folder that answers on the port is reused, so a server the space started
  again is found by the next `--detach`, `--stop` and `uw reload` instead of a "port in use".
- **No `.uwcache/` in the space's files.** In an Instafy space (`INSTAFY_CACHE_DIR` set) a site's working state (its
  server's record and log, the write lock, the turn clock) and the background jobs a folder starts live in
  `INSTAFY_CACHE_DIR/interactive-map/state/`, and responses only in the space's shared answers; jobs used to write a
  `.uwcache/` at the workspace root. Adapter datasets (`uw adapter`, handlers) use the same shared cache
  (`UW_CACHE`, else `INSTAFY_CACHE_DIR`, else `~/.cache/uw`), so a hosted turn no longer downloads them again. Outside a
  space nothing changes.

## 0.1.3 (2026-10-27)

- **`uw` is a command.** `.instafy-pack.json` declares `"bin": {"uw": "scripts/uw.mjs"}`, so a runtime that knows
  `bin` puts `uw` on PATH in every shell. `SKILL.md`, `reference/recipes.md`, the README and `uw help` say to run
  `uw <command>` and no longer define a `uw()` shell function, which the agent wrote again before every command
  because each command runs in a fresh shell. Where a shell does not find `uw`, `SKILL.md` says to run
  `node <this skill's folder>/scripts/uw.mjs`; `entry` stays, so older runtimes keep their launcher.
- **Activity labels.** The manifest's `activity` table gives each `uw` subcommand a short, fixed label for a chat's
  activity line: "Looking up places" while `add-point` runs, then "looked up 14 places"; `validate` that exits 0 is
  "built the map"; setup steps (`new`, `fit`, `serve` …) are quiet. Labels are plain words only a count fills in,
  checked by `scripts/pack-commands.mjs` (`node scripts/manifest.mjs --check`), never text from a command's output.
- **The page says what it is.** The engine sets `<meta name="description">` from numbers and fixed words only:
  "Trip · 3 days · 14 places", or "Map · 14 places" (context dots are not counted). A link preview, such as
  Instafy's preview card, shows it; the title and place names never go in it. `uw upgrade <site>` brings it to an
  existing site.
- `SKILL.md`: after a later change and `uw reload`, run step 9's `instafy preview check` (it refreshes the preview
  card's picture where Instafy supports it).

## 0.1.2 (2026-10-26)

- **Empty answers ask the next provider.** An empty answer from the place search moves on down the `geocode` chain
  (Wikipedia's coordinates, then the OpenStreetMap name search), so a small venue the first search lacks can still be
  found. `lookup-providers.json` gains `chain_rules`: `places` keeps `on_empty: "stop"`, because an empty Overpass
  answer is authoritative there. `not_found` now means a complete provider answered empty and no provider failed;
  nothing found while one could not answer is `unavailable`.
- **Partial results say so.** An answer from a fallback provider is `"status": "partial"`, with `via`, `data_reason`
  and `data_missing`; `geocode` and `add-point` print `PARTIAL: … — data may be incomplete` and the point carries
  `data_status: "partial"`; so does a `station` a fallback found. The map's card for such a point says "data may be
  incomplete" and its layer "partial data". `enrich --route-to` that routed only some options marks those walk times partial, so the
  verdict never calls one the shortest or longest. `overpassBatch` reports a batch that was not answered.
- **Time budget.** No command runs longer than 540 s: `--timeout 0` is that ceiling, not "no limit". `handoff
  --apply` has 420 s for the whole run, and the steps it starts inherit the deadline through
  `INSTAFY_JOB_DEADLINE`. Without a host clock, the pack's own turn clock caps an explicit `--timeout` and `handoff
  --apply` too: a command late in the turn gets only what is left before the turn's hard limit. A lookup chain keeps time back for its fallbacks, and one Overpass call takes at most 90 s
  across every mirror.
- **Polite to public services.** An HTTP 429 is never retried. That service, or that Overpass mirror, is not asked
  again by any command that turn, and not before its Retry-After. The User-Agent names a contact URL, and
  `INSTAFY_LOOKUP_CONTACT` adds the operator's. Providers declare `cache.ttl_s` from their caching terms. Photon's
  bias point is rounded to about 100 m, so nearby searches share a cached answer.
- **State that outlasts the turn.** Lookup health, rate-limit holds, slots, the Overpass lock and the shared answers
  live in `INSTAFY_CACHE_DIR`, the runtime's per-space folder, when it is set. Where the state folder cannot be
  written (no `INSTAFY_CACHE_DIR`, a read-only HOME), the slot locks fall back to the temporary folder, so the limit
  on concurrent requests to a service still holds. `.instafy-pack.json` declares the
  settings the pack reads (`"env": ["UW_*", "INSTAFY_LOOKUP_*"]`), so a runtime can pass them to the pack's processes.
- `SKILL.md` and `reference/data-sources.md`: facts come from pages the agent reads (`instafy web read` and the
  `instafy-web-research` skill, else `uw cite`). The map lookups only place pins, routes and areas, and a sign-in,
  CAPTCHA or 429 is final for the turn.

## 0.1.1 (2026-10-26)

- `SKILL.md`, `reference/itinerary.md` and `uw handoff --help` source facts with the pack's own `uw cite`; they
  named an Instafy command that released Instafy does not have.

## 0.1.0 (2026-10-26)

First public release of the interactive-map skill pack, moved out of the Instafy runtime into its own repository.

- `skills/interactive-map/`: `SKILL.md`, references, the `uw` CLI (no dependencies, Node 22 or later) and the
  starter site with the map engine and MapLibre GL JS 5.24.0.
- Commands for places, lines, routes, walk areas, trip legs and day plans, lodging near a station, air quality,
  calm-vs-lively estimates, named areas, doorstep street photos, Wikipedia, dataset adapters, the question/verdict
  block, a dev server, an agent host for bound sites, snapshots and validation.
- Pack manifest schema 1 (`engines.node`, `tree_sha256`), generated by `scripts/manifest.mjs`.
- Licence AGPL-3.0-only, with third-party notices for vendored code, the basemap style and data credits. Sites
  built from the starter carry `engine/LICENSE`, `engine/THIRD_PARTY_NOTICES.md` and `STYLE-LICENSE.md`.
- Release asset: a reproducible tarball of `skills/interactive-map/` plus its sha256.
