# maps-skill-pack: interactive map sites from a sentence

An agent skill pack for [Instafy](https://github.com/instafy-dev/instafy) and any agent that reads `SKILL.md` files.
The agent reads `skills/interactive-map/SKILL.md` and runs a small Node CLI (`uw`, no dependencies) to fetch real
data: OpenStreetMap places and lines, walking, running and cycling routes and 10-minute walk areas, a calm-vs-lively estimate, street
photos, official registers, air quality and Wikipedia. It writes one `map.config.json` and hands back a static map
site that answers a question on a phone. Lettered options A/B/C, a verdict strip, named areas, why-cards that give
the basis of every number, dated doorstep photos and links out to Street View and Apple Maps.

The site is plain files the person owns, so "make all railways green" or "add gyms" is a small edit, not a rebuild.
A site can also be **two-way bound to an agent**. Buttons on the map send typed intents, an agent or a local handler
does the work, and the results come back as records with provenance, live, to everyone viewing.

## Using a map as an interactive artifact

In Studio, search **Connect a tool** for “map” to see the selected machine's included
pack. Ask for the map in chat. The skill creates an editable website, and the website
works without installing a connector in the page. Keep service code and credentials
outside its files. The map uses the Studio preview protocol directly for features such
as presenting, selecting places and group location. A standalone visitor can explore
the saved map without a Studio session. Keep group positions out of the saved layers.

## How Instafy installs it

The runtime image and the desktop app carry a pinned release
of `skills/interactive-map/` (a tagged tarball checked against its sha256 and the manifest's `tree_sha256`). On each
turn the runtime writes the managed `SKILL.md` and a small `uw.mjs` launcher into the space at
`.agents/skills/interactive-map/`, keeps them out of the space's git history, and only does so when a Node that meets
the manifest's `engines.node` is available. When the installation note in `SKILL.md` lists `uw` on PATH, the
agent runs `uw <command>`. The manifest's `activity` table gives each `uw` command a short, fixed label
("Looking up places", "looked up 14 places") that Instafy can show while the agent works.

## Import it by hand

To try a particular release in one space, import its skill folder. Replace the example tag with the release you want.

```
/skills import https://github.com/instafy-dev/maps-skill-pack/tree/v0.1.43/skills/interactive-map
```

The import copies the folder into the space. The runtime keeps its own `uw` on PATH, which can be a different
version. From the space root, use `node .agents/skills/interactive-map/scripts/uw.mjs` in place of `uw` for
creation, upgrades and edits. Keep the preview card's serve command as printed.

To see which engine files an existing map would pick up from the import, run

```sh
node .agents/skills/interactive-map/scripts/uw.mjs upgrade sites/waterfront --dry-run
```

Review the changes and remove `--dry-run` to apply them. The upgrade replaces only `engine/`.

Then ask for a map: "where should I stay in Lisbon for quiet nights near the metro?", "a 10-day rail trip round
Taiwan", "cafés within a 10-minute walk of my hotel".

Trip requests such as "3 days in Lisbon", "Plan a weekend in Vienna" and "Plane zwei Tage in Wien auf einer Karte"
also match the skill's routing keywords. Runtimes that support `routing_exclusions` ignore phrases such as
"how many days in" and "map an array" when matching this skill. Older runtimes can still suggest the map for
those phrases. An explicit request for a map or itinerary is the clearest way to select the skill.

## Use it by hand

Node 22 or later. Nothing to install.

```sh
export PATH="$PWD/skills/interactive-map/scripts:$PATH"   # its `uw` shim runs scripts/uw.mjs (zsh and bash)
uw doctor                                              # Node, network services, Playwright
uw geocode "Amsterdam"                                 # pick a centre from the output
uw new my-map --asked "" --title "Amsterdam cafés" --center 4.8897,52.3740 --zoom 13
uw add-point my-map --layer stay --query "Hotel V Nesplein" --near 4.8897,52.3740 --id hotel-v
uw places my-map --layer cafes --kinds coffee --around stay --radius 1200
uw isochrone my-map --layer walk --from layer:stay --minutes 10
uw enrich my-map --layer stay --count cafes
uw fit my-map
# paste the printed "Add: {…}" snippets into map.config.json "layers", then:
uw validate my-map --signal && uw snapshot my-map --signal && uw serve my-map --host 0.0.0.0
```

`uw serve` prints a localhost address and, with `--host 0.0.0.0`, a LAN address to open on a phone on the same
Wi-Fi. `uw host <site>` is `serve` plus the agent loop for the intents in the site's `bound.json`, and every open view
of the site reloads in place when Instafy sends it the reload of a changed site (`instafy bind command <site> reload
'{}'` finds `uw host` as it finds `instafy bind serve`, by the site's `.bind/` folder, which never leaves the machine).
A hosted trip opened while the itinerary is empty updates once when the first day has a visit.
The normal save still refreshes the map when the full plan is ready.
Both servers stream large scripts, stylesheets and JSON or GeoJSON files with gzip when the browser
accepts it. They revalidate static files on reload and send only changed content. Byte ranges use
the original file offsets. The files on disk stay editable.

The starter fetches the itinerary settings alongside the map library. It loads comparison tools,
street photo catalogues and embedded Street View support only when configured. Only trips load
Outdoor controls. Maps without a plan can still use terrain and relief. Only hiking plans load
the elevation profile and trail links. A saved outdoor network downloads while the map starts.
Place photos load when you open a stop, the panorama viewer
when you open a 360° photo, the ride player on **Preview ride** and GPS guidance on **Follow me**.
Location starts on that tap and **Stop following** stays available while guidance loads.

`uw upgrade <site>` updates the engine and preserves your HTML. To use the starter's parallel
loading on an older site, copy the `map.config.json` preload and the `defer` attribute on the
MapLibre script from [the starter](skills/interactive-map/starter/index.html). Keep that script
before the engine module.

With `--detach` both run in the background and print the command that starts the same server in the foreground. In Instafy a map is
not detached: one `(cd <site> && instafy preview open --title "<title>" --serve-cmd "uw host . --port {port}" --shared-location --start
--json)`, run where `uw new` ran, picks its port, serves the site from its own folder and shows its preview card, which
the space can start again after the server stops. The flag `--shared-location` lets compatible hosts show
the group sharing control on the initial preview. Each person still has to opt in. If an older CLI rejects
that flag as unknown, retry the same command without that flag only.
A folder with no `index.html` answers 404, never a list of its files.

### Resuming a map in Studio

A supporting host can remember the camera and explicit layer switches when it opens a fresh viewer for the same map.
A shared link, selection or interaction in the new viewer takes priority. To update a map made with an older engine,
inspect `uw upgrade my-map --dry-run` and use `uw upgrade my-map` to replace the kit-owned engine files.

The map advertises `map-resume` in `layout-ack` and includes `drawn: true` once ready, even if the host missed
the initial `ready` message during a reload. After either signal, the parent that sent the layout can send one
`{source: "instafy-host", v: 1, type: "map-resume", session, view}` per document. Use a fresh UUID for `session`
and `null` for `view` on first use. Later changes go only to that parent's origin as
`{source: "instafy-map", v: 1, type: "map-view", payload: {session, view}}`. Check the frame, origin and session
before accepting updates. Scope storage to the signed-in person, chat and map within the tab.

The view contains only `camera: [longitude, latitude, zoom, bearing, pitch]` and `off` and `on` arrays. The arrays
hold up to 24 distinct unsigned 32-bit FNV-1a hashes of ASCII layer IDs in total. The map skips ambiguous keys,
removed layers and temporary layers. The first personal fix, group positions or participation in follow mode
stops these updates and clears the automatic chat selection. This applies when you view others without sharing
your own GPS. It lasts for the rest of that viewer, including soft reloads when session storage is available.
The host should also stop accepting updates and clear pending saves and selections before sending positions.
Keep viewer addresses, URL fragments and session IDs out of saved views.

### Pointing to a place in chat

A supporting host can let someone click a map feature or a Places row and then say “rename this.” The map
advertises `map-selection` in `layout-ack`. To opt in for this document, include `selection: true` in the
`map-resume` message above. The map sends the layout parent
`{source: "instafy-map", v: 1, type: "map-selection", payload: {session, selection}}` at its exact origin.

- A verified pick carries `layerId`, `featureId`, `configBlobOid` and `layerBlobOid`. These Git object IDs
  describe the bytes loaded by the viewer. An embedded layer uses the configuration's object ID for both.
- A pick without a unique, stable `properties.id` or usable source gives `{state: "reselect"}`.
  Supported sources are GeoJSON feature collections embedded in the configuration or local JSON or GeoJSON
  files under `data/`. Each file can be up to 1 MiB and the map can declare up to 24 layers.
- A clear, a dropped pin, a programmatic selection, location use or follow mode clears a prior chat target
  with `null`. This channel never carries coordinates, names, arbitrary feature properties or viewer addresses.

The host must verify the frame, origin and document session, then match the configuration and layer to one
authorized workspace revision before using the pick. Check again before editing. If it changed, ask for a
fresh selection. The general `select` and `pin` events also fire during scripted navigation and opening a link.

### Commands

| Group | Commands |
|---|---|
| Site | `new`, `doctor`, `validate`, `fit`, `set`, `upgrade`, `serve`, `host`, `snapshot`, `wait` |
| Places and lines | `geocode`, `add-point`, `places`, `lines`, `station`, `wiki`, `gallery` |
| Getting around | `hikes`, `outdoor`, `itinerary`, `route`, `isochrone`, `legs`, `transit`, `plan`, `handoff` |
| Choosing | `stay`, `enrich`, `feel`, `areas`, `question`, `air` |
| At the door | `doorstep`, `photos` |
| Data | `adapter` (dataset adapters with licences), `cite` (one public page as a fact source), `lookups` (services and their health) |

A trip, in one place or several, follows `skills/interactive-map/reference/itinerary.md` (several stops: also
`reference/several-stops.md`). Run `uw help` for all commands and
`uw <command> --help` for flags. The config reference is `skills/interactive-map/reference/config.md`, and how-tos
are in `reference/recipes.md`.

### Walking, running and cycling itineraries

For a dated trip in a single city, create the map, open its preview, then plan the named visits.

```sh
uw new trip --asked "Innsbruck Hauptbahnhof" --title "Inn river ride" --center 11.392769,47.26543 --zoom 13
# Open the preview before the lookups.
uw itinerary trip --city Innsbruck --country AT --start 2027-04-24 --base "Innsbruck Hauptbahnhof" --day "Ride: New-Orleans-Brücke, Haepinest"
uw route trip --day 1 --mode bike
```

Check the matches, visit order, cycling access and café hours before sharing the route.
For an undated ride with a coffee stop, see [the cycling guide](skills/interactive-map/reference/rides.md).
For [a run](skills/interactive-map/reference/groups.md#running), use
`uw route trip --day 1 --mode run --pace 5:30` with the day's stops. Runs use pedestrian paths
and estimate moving time from the route length and pace in minutes per kilometre.
The default for a new run is 6:00/km. A saved loop keeps the chosen pace on later edits.
With an existing loop, `uw route trip --day 1` reuses its mode and layer. Supply the complete
`--via` list and updated `--text` to change the order. Replacing a pin updates its generated
label in the plan and keeps custom descriptions. Reroute the day after a pin moves.

A trip opens on Plan. Switch days with one tap or the Left, Right, Home and End keys.
On a trip, **Plan** shows the itinerary and **Places** lets you search. **Back to places** keeps your search. Return to **Plan** to see the whole day.
The stacked **Layers** button at the top right opens map settings, including **3D view**. Tap outside, press Escape or use the close button to go back to your current screen.
Hold **Ctrl** and drag the map left or right to rotate, or up and down to tilt. Hover over the compass or focus it with Tab for a reminder. Click it to point north.

On compact phones the route fits above the plan sheet. The stop numbers match the map. A break without a place stays in the list and gets no pin.
In the Instafy theme, the same [line icon](skills/interactive-map/reference/config.md#place-icons) identifies a
café, bridge or station in Places, on its marker and in the stop details. Plan keeps numbered stops.
Choose **Back to route** at the top of a stop to see the whole day's route and return to your place in the list.
An unnumbered place pin opened from Plan also keeps **Back to route** and directions for the day’s route.
On days without a route, the button reads **Back to plan**. On a one-day trip, **Show on map** also fits the day above the list.
A saved trip can show the day’s text, notes and sources while the map starts. Stop buttons appear when
the map has the local data it needs, even while streets load. Open a stop for directions or to check Street View
in Google Maps. By default both links open externally. For a stop with a
[shared Street View panorama](skills/interactive-map/reference/config.md#in-app-street-view), tap **Street View**
to load it full-screen from Google. **Back to map** returns to the stop. The viewer sends no GPS fix or page referrer.
When planning trips and rides, the agent shows the route first, then looks for credited photos
and a verified review link for the requested venue and main sights. The agent can skip missing,
unverified or restricted media. Ask for a trip without photos to skip the search.
`uw gallery <site> --query "Public place name and city"` searches Wikimedia Commons and
returns candidates with credits. The agent checks the subject and saves selected images with `uw set`.
When a stop has [place photos](skills/interactive-map/reference/config.md#place-photos-and-reviews), swipe through them
or select a photo to enlarge it. Use the arrow keys to browse. **Back** returns to the same stop.
When no photos are available or all thumbnails fail, **Venue photos** opens the venue's own photo
page if the agent verified one. A separate reviews link opens the original listing in a new tab.
On trip stops, **⋯** opens **More actions** for chat, sharing, sources, other maps and any available route preview.
Closing the menu returns to the place. The itinerary keeps its direct source links.
Tap the planned line to see distance and duration, preview the route or share it. The active walking, running or cycling
route also offers **Follow me** when location is available. **Pick** and **Nope** appear for choices and
comparisons on trips, or when the author enables voting with `"votes": {}`.

**Preview ride** and **Preview run** follow a 3D cyclist or runner along the saved line without requesting location. Pause, drag
the timeline, change speed (1×, 2× or 4×) or jump between matched stops. The clock shows playback
time, including extra time around bends. **2D** switches to an overhead view. Reduced motion starts there, paused. **End preview** or
Escape returns to the plan. **Preview walk** keeps the shorter walking animation.

On a walking, running or cycling day, **Follow me** asks for continuous location and keeps your position in view.
Studio can expand the map on phones. You can return to Studio without stopping navigation.
On iOS, Instafy and its embedded Studio view (“localhost”) can each request permission.
If permission is denied, Studio explains how to restore access.

**Face ahead** tilts the map and rotates it with your movement. Runs and rides with saved turns start
in this view unless reduced motion is enabled. The runner or cyclist follows your GPS position, even on a
detour. Walking and reduced motion use an arrow. When stopped or without a reliable heading,
the map holds its angle and shows a dot. **Face north** restores north up without changing zoom.

Tap **Full route** in the top right to see the entire active route, including any reroute.
This pauses the camera while location updates continue. Panning or rotating the map also pauses it.
While paused, **Face north** turns a rotated map in place without resuming.
**Recenter** appears on the map only when paused. Tap it to resume your previous follow
mode on the same watch. While you look around or follow another person, **You**
marks your own turn. Your directions, including speech if enabled, continue while
your GPS position matches the route. Tap **Back to me** in a group to return to your position.

Tap the next stop or its chevron to expand the sheet. The compact view shows the stop
and its distance. Expand it for **Reroute**, GPS accuracy, **Plan** and **Places**.
On reroutable trips, **Reroute** also appears directly when you go off route.
Browsing the tabs or opening **Layers** keeps the camera following.

Use **Stop following** (or **End guidance** in a group) to end your own navigation watch.
At the destination, the sheet shows **Arrived** and offers **Finish**. This stays
available through brief GPS loss or drift until you finish or clearly move away.
**Finish** fits the saved route in the visible map. Ending guidance leaves
group sharing under your separate control in Studio. In Instafy on iOS, active
location sharing can keep the screen awake until you pause sharing.
When following is off, the location arrow takes a single reading.

New walks, runs and rides with saved directions show the next turn and distances along the route.
Joining a ride midway or rejoining after a detour can take several readings. If you start
on a street used in both directions, the map can identify the leg after two clear movements
in the same direction. If a loop doubles back to its starting point, a fresh GPS fix there
can fit either leg. Choose **Leaving** or **Returning**, or keep moving and let the map
identify the leg. The choice applies to your guidance only. Turn cues stay hidden while the
direction is unclear. If the reported GPS uncertainty exceeds 20 m, the compact
view shows **Weak** and the current accuracy.
**Off route** flags a deviation. Older lines still work without turns.
Rerun `uw route trip --day 1` for an existing loop to request fresh directions.

**Speak directions** is off by default and requires an on-device English voice. Keep the map
visible and the device unlocked. In Instafy on iOS, **Follow me** can keep the screen awake
for a walk, run, hike or ride once the map receives a GPS fix. Standalone runs and rides request a browser
wake lock where supported. Studio pauses location updates in hidden previews. Reloading ends the watch.

Progress is local to the current watch. In Instafy, new walks, runs and rides use a purple line that
adapts to the day or night map. With a reliable match to
the route or an accepted reroute, the next stretch stands out and tapers into the line. White
chevrons move forward only there to show route direction, regardless of your speed. They stay
still with reduced motion.
The usual line returns if you pan, tap **Full route**, stop following, go off route or lose the match.

On a map with [street previews](skills/interactive-map/reference/config.md#street-previews), the panel can show
a dated, credited photo near the next stop or a marked junction. Tap it to enlarge, then close it to return
to the same watch. **×** beside the thumbnail dismisses that landmark. Where no photo fits, a configured panorama
can open in the app. **Street View ↗** opens Google Maps externally. Coverage varies. Follow local signs, especially near construction.

**Reroute** opens a next-stop picker during a walk, run or ride. Keep the suggested visit, choose a later
one or go straight to the finish. **Update route** sends the current fix and remaining destinations to
[the FOSSGIS routing service](https://routing.openstreetmap.de/about.html), which logs the request.
The map asks on each update. Drifting off the line never sends a routing request. A fresh GPS fix
with reported accuracy of 50 m or better is required. The temporary route ends when following stops.
The map uses the new line's turns when available and preserves the original plan and estimates.

In Studio, **⋯ → Add to chat** puts the place name in your editable draft. Places on the active
day include the day and, when numbered on the map, the stop number (e.g. `Hofburg (map · Day 2 · stop 2)`).
You decide when to send.
On older hosts, **Copy for chat** copies the reference or shows it for manual copying.

For a separate walking loop per day, pass the day's base as both ends of `uw route` and supply every
other stop as a `--via` in order. Run `uw set <site> plan:day1 --route <layer>` to attach the route.
Older plans can display a uniquely matching loop without rewriting the files. `uw validate` suggests
the explicit command. Update a previously generated site's engine with `uw upgrade <site>`.

## Group maps

Joining a compatible Studio session leaves your location private. Each person chooses whether to share.
The map shows
the people currently sharing and their activity. Tap a name or figure to follow
that person, drag to look around or tap **Fit group** to see everyone. Each viewer
controls their own camera. **Follow me** remains a separate request for route guidance.
On a phone, the default plan folds down when your first fresh shared position
arrives. Tap **Plan** to read it again. The map leaves a panel you opened yourself
in place.

Each follow button shows a still of that person's map figure. A small arrow shows
their direction relative to your map when a reliable heading is available.
Until GPS establishes a direction, a labeled dot marks their position on the map.
**Ahead** and **behind** measure distance along the saved route when both people have the
same activity and recent, accurate positions that match that route. **Away** means
straight-line distance from you, used when the order is unclear or you have rerouted.
If the two readings are more than 1.25 seconds apart, the map marks the straight-line
estimate with **≈** or says **Nearby** for gaps under 10 metres. Neither position
is projected forward to guess the current gap.
Without your own fresh position, a peer's distance refers to their remaining route or to
the meeting point when available.

Studio supports up to nine people including you. When three or more positions
are visible, tap the people count to choose anyone from the live list. The list
takes the place of the bottom or side panel until you choose someone or close it.
The person you follow stays in the bar. A label such as **Leo +2** groups people
who are close on screen at this zoom. Tap it for the list, or zoom in to see
separate figures. **Fit group** still frames everyone in one tap.

Between live position updates, the camera turns with the rider, including on
U-turns. If a reading arrives early, the bike keeps its position, lean and
pedal angle as it starts moving toward the new point.
Movement stops at the last measured point, even when the next update is late.
For a stopped car, drift within 10 cm cannot turn the camera or renew an old course.
When following one of two cyclists, the camera eases closer as the gap narrows
and steadies before they pass. Riders at the same depth keep the same scale,
and each figure stays at its shared position, even off the planned route. When
two figures would overlap, a dot marks the second position. Tap its linked name
to follow that person.

On phones, group guidance uses compact camera icons in portrait and landscape. Near
the controls, a smaller pin can replace a figure. If a control covers someone's
position, select their name in the group bar or use **Fit group** to bring them into view.
If you pause sharing during guidance and then stop GPS, allowing GPS in Studio leaves
sharing off. When you choose to share again, the map fits the group as your position
returns, unless you have panned or started guidance.

The figures use a single optional 3D canvas, loaded with the first group positions.
Walking, running, hiking, cycling, driving, skiing and snowboarding have individual models.
Reduced motion and devices without a second WebGL2 context get labeled markers
and a simple activity symbol in place of the figure.
After four seconds without a position update, a rider fades once. A dashed ring
and elapsed time mark their last position. After eight seconds their marker
disappears. Studio can keep **Last seen** in the group list while their position
is missing. If you're following them, **Waiting for…** appears and the camera
stays put until they return or you choose another view. When Studio reports
a pause or departure, the marker and list entry disappear immediately.

Your personal GPS can still be live when your own group position says **Last
shared**. During a connection gap the view stays in place. When you
reconnect to the same session, the map follows the person you had selected again
as soon as their position is fresh. This works for **You** and when watching
someone without sharing your own location. If other positions return first,
the map waits up to eight seconds for the person you chose before
switching to **Fit group**. Panning, selecting another view, starting guidance
or pausing sharing cancels the pending follow. Hiding the map clears the group.
Group positions stay out of map files, presentations and chat. The map omits the camera from links,
presentation updates and view-based requests while it could reveal a group position.
**Add to chat** can still put a named public place or stop in your draft.
Only share with a trusted map and trusted participants. A loaded site's scripts can read
the positions it receives, and ordinary map tile requests can reveal the area in view.

For people taking different routes to one destination, use
[named route alternatives](skills/interactive-map/reference/config.md#plan).
The group also works without a route, for example on a ski map.

### Map cards in chat

After saving the route, run `instafy preview check --port <port>` for the open preview.
On a CLI with the `instafy:thumbnail` capture event, the private card shows the current
plan's route on the loaded map, with its activity, distance and time when available.
If the capture cannot load street tiles, it shows the route on a dotted background
and labels the destination where space allows. It makes no extra network requests.
The map uses the same line and stop data as the itinerary. A free-roaming activity gets
the map and activity icon alone. Capture runs in a separate page without a group session.
The ordinary check screenshots and interactive map keep their controls. Older CLIs
capture the ordinary desktop view.

## Hikes

Compare up to three walks on one map. Each choice shows its published grade, distance, walking
time and climb. When elevations are recorded, the profile follows the measured track distance.
Select a hike to fit just that trail. **Preview hike** plays it without location access.
**Follow me** can show distance remaining and flag a deviation. Hiking tracks stay intact
when you leave the trail. After a GPS gap, **Matching trail…** means the map needs more
movement to identify your section of the track. Distance remaining returns when the match
is clear. There is no automatic detour or live trail status.

See the [hiking guide](skills/interactive-map/reference/hikes.md) for nearby OpenStreetMap
searches and importing sourced GPX or GeoJSON trails. For example, with guides saved outside
the served site, narrow an existing shortlist by walking time and climb.

```sh
uw hikes sites/outdoors --file trails/guides.json --max-minutes 120 --max-ascent 300
uw validate sites/outdoors --signal
```

## Outdoor layers

On a hike or trip with the default vector basemap, **Layers → Outdoor** shows paths,
peaks, relief and elevation contours. It starts on for hikes. For marked routes and
outdoor places, add a local OpenStreetMap snapshot to an existing plan.

```sh
uw outdoor sites/outdoors --mode hiking
uw validate sites/outdoors --signal
```

Use `--mode cycling` for a ride. Toggle **Hiking**, **Cycling** and **Contours** independently.
Zoom in for huts, viewpoints, springs and shelters. Hover over a line to trace the route.
Tap a trail to highlight the local section in orange. The line sample beside the distance
matches the map. At an overlap, preview alternatives under **Also here**. On a planned line,
multiple alternatives appear below the main controls in an expandable row. The trail card shows
an elevation profile when terrain tiles are available. **Save to plan** keeps an idea
on this device and leaves the purple route unchanged. A mapped trail can be incomplete.
Check access and current conditions before setting out.

See the [Outdoor guide](skills/interactive-map/reference/outdoor.md) for coverage limits,
local extracts and using a saved section in a follow-up.

## Settings

| Variable | What it does |
|---|---|
| `UW_OVERPASS`, `UW_PHOTON`, `UW_OSRM`, `UW_VALHALLA`, `UW_OPENMETEO`, `UW_WIKIPEDIA`, `UW_PANORAMAX`, `UW_TRANSIT_URL`, `UW_BASEMAP_TILES` | Point a data source at another instance (a self-hosted server or a gateway) |
| `UW_CACHE`, `UW_NO_CACHE` | Cache folder for fetched data, or turn the cache off |
| `INSTAFY_CACHE_DIR` | A folder that outlasts the turn, set by the Instafy runtime per space: lookup health, rate-limit holds, slots, shared answers, downloaded datasets, each site's working state (server record and log, write lock, turn clock) and background jobs live there, so no `.uwcache/` lands in the space's files (a hosted tool turn's HOME is new every turn) |
| `INSTAFY_LOOKUP_PROVIDERS`, `INSTAFY_LOOKUP_STATE`, `INSTAFY_LOOKUP_CACHE_DIR` | Add or replace lookup providers and chains (JSON or a file), and where lookup state is kept |
| `INSTAFY_LOOKUP_CONTACT` | The operator's contact (a URL or e-mail) added to the User-Agent every request carries |
| `UW_MAX_COMMAND_S`, `UW_APPLY_BUDGET_S` | Lower the ceiling of one command (540 s) or of a whole `handoff --apply` run (420 s); never raise them |
| `UW_PLAYWRIGHT`, `UW_BROWSER_CHANNEL` | Playwright module path and browser channel for `uw snapshot` |
| `UW_PUBLIC_URL` | Extra host names `uw serve` / `uw host` answer for (e.g. a tunnel) |
| `UW_DEBUG` | Verbose errors |

## Data sources

By default the pack uses free community services with no keys: OpenFreeMap tiles, Overpass and Photon (OpenStreetMap),
FOSSGIS OSRM and Valhalla, Open-Meteo, Wikipedia and Panoramax. They are fine for prototypes and personal maps, not for
platform-scale traffic. `DATA-SOURCES.md` has the licences, limits and a production path for each, and
`THIRD_PARTY_NOTICES.md` lists the credits a map must keep.

## Limitations

- The default services are free community servers with fair-use limits. Heavy use gets slow answers or refusals;
  the CLI then skips that step and says so, and a service that answers 429 is not asked again that turn. They are
  light helpers for pins, routes and tiles; facts come from the pages the agent reads (`instafy web read`, `uw cite`).
  For real traffic, point the `UW_*` variables at your own instances.
- An answer from a fallback source (the first search was down or found nothing) is labelled `partial` ("data may be
  incomplete"), and verdicts made from incomplete data never say shortest or longest.
- Coverage follows OpenStreetMap. Places, opening hours and lines can be missing or out of date, and the
  calm-vs-lively estimate is a heuristic from mapped features, not a measurement.
- Official register adapters exist only for some datasets (`uw adapter list`); elsewhere lodging comes from OSM.
- `uw transit` needs a MOTIS planner (`UW_TRANSIT_URL`); without one, ride times are estimates and are marked so.
- `uw snapshot` and the `*-browser` tests need Playwright (`UW_PLAYWRIGHT`); everything else is plain Node 22.
- Some commands the skill mentions, such as `instafy web cite` and the research-team handoff flow, need a newer
  Instafy runtime than the current public release; the pack falls back to its own `uw cite` and plain steps.
- The test fixtures use public open data, including real, licensed businesses in Taipei; no endorsement is implied.

## Releases

Each tag `vX.Y.Z` has a GitHub release with `interactive-map-vX.Y.Z.tar.gz` (a `git archive` of
`skills/interactive-map/` at the tag, entries under `skills/interactive-map/`, the commit id in the pax header) and
its `.sha256`. `node scripts/release-tarball.mjs vX.Y.Z` rebuilds it and checks the archived content against the
manifest's `tree_sha256`. `node scripts/manifest.mjs` regenerates the manifest after any change to the pack; CI
fails when it is stale. See `CHANGELOG.md`.

## Repository layout

```
LICENSE                 AGPL-3.0
THIRD_PARTY_NOTICES.md  vendored code, runtime data credits, test data
DATA-SOURCES.md         licences, limits and the production path for every data source
ENGINE-SPEC.md          v0 build contract between engine, scripts and skill
ENGINE-SPEC-v0.2.md     v0.2: question, verdict, tiers, areas, photos, adapters, binding, uw host, --signal
tests/                  node --test tests (the *-browser tests need UW_PLAYWRIGHT)
scripts/                manifest.mjs, check-syntax.mjs, release-tarball.mjs
CHANGELOG.md
skills/interactive-map/ the pack root: what Instafy installs and what /skills import copies
  SKILL.md              procedure and hard rules for the agent
  .instafy-pack.json    pack manifest
  LICENSE, THIRD_PARTY_NOTICES.md
  reference/            config.md, recipes.md, itinerary.md, several-stops.md, data-sources.md, regions/
  scripts/uw.mjs        CLI entry (scripts/uw is a shell shim); scripts/lib/*.mjs, one file per command group
  scripts/adapters/     dataset adapters
  scripts/handlers/     intent handlers run by `uw host`
  scripts/schemas/      records, bound and messages JSON schemas
  starter/              copied by `uw new`: index.html, map.config.json, style.json (+ STYLE-LICENSE.md), custom.js,
                        engine/ (kit-owned, with LICENSE and THIRD_PARTY_NOTICES.md) and engine/vendor/
                        (MapLibre GL JS 5.24.0, BSD-3-Clause)
```

Run `npm run check` and `npm test`. Set `UW_PLAYWRIGHT` to an installed Playwright module with
Chromium for browser checks. The host, navigation and group tests use local sites. The historical Taipei
comparison and Taiwan trip assertions use the original `examples/taipei-stay` and `examples/taiwan-loop`
directories when available. They are reported as skipped in a checkout without those demo sites.

## Shared Instafy theme

The default preset uses the versioned export pinned in `scripts/instafy-tokens.json`.
No Studio checkout is needed to verify the generated CSS. To review a newer trusted export,
save it as `tokens.json` outside the repository. Compare it with the pin before syncing.

```sh
node scripts/design-tokens.mjs --compare < ../tokens.json
node scripts/design-tokens.mjs --sync < ../tokens.json
npm run manifest
npm run check
```

Review the generated JSON, CSS and manifest together. The adapter maps roles to existing `--uw-*`
names. Only CSS travels with a map. Installed sites keep their styles until an engine upgrade.
Map-specific colors live beside the [theme overrides](skills/interactive-map/reference/config.md#theme)
in the engine. A site can override them without changing other plugins.

## Licence

AGPL-3.0-only, the same as Instafy. Vendored third-party code keeps its own licence (see `THIRD_PARTY_NOTICES.md`).
Sites built from `starter/` contain the AGPL engine code: keep `engine/LICENSE`, `engine/THIRD_PARTY_NOTICES.md` and
`STYLE-LICENSE.md` with them, and keep the map's credit line.
