# map.config.json reference

The site's content and behaviour. The engine (`engine/`) reads it at load; there is no build step. Edit this file,
`style.json`, `custom.js` (and `custom.css` via `"css"`); never edit `engine/`. Run `uw validate <site>` after every edit.

Everything except `layers[].id`, `layers[].type` and `layers[].data` is optional. Unknown keys are ignored with a
console warning (validate warns too). Colours are any CSS colour (`#e11d48`, `rgb()`, `hsl()`, `green`); validate
rejects anything else.

```jsonc
{
  "version": 2,                              // 1 or 2 (same engine); 2 = this file uses v0.2 keys
  "locale": "sv",                            // en (default) | sv: words the map writes itself (tabs, verdict phrases from
                                             // uw question); set by uw new/question --lang. Your own texts: write them in it
  "title": "Where to stay in Taipei",          // page title + sheet header
  "subtitle": "3 nights · late Oct",
  "view": { … }, "basemap": { … },
  "defaultActivity": "walk",                // optional suggestion for group maps without an active route mode
  "time": { … }, "vibe": { … }, "air": { … },
  "layers": [ … ],
  "question": { … }, "verdict": { … },       // v0.2: what the map answers + the verdict strip
  "links": { … }, "photos": { … },           // v0.2: link-outs and doorstep photos on cards
  "bind": true, "intents": { … },            // v0.2: buttons that ask an agent (bound.json is the canonical list)
  "compare": { … }, "plan": { … }, "notes": [ … ], "votes": { … },
  "expect": [ … ], "asked": [ … ], "missing": [ … ],   // a trip's stops; the places the person named; "Not found yet"
  "attribution": ["…"],
  "custom": "custom.js",                     // optional ES module (uw API)
  "css": "custom.css",                       // optional stylesheet, loaded after the engine's (restyle the chrome)
  "theme": "instafy"                         // chrome look: "instafy" (default) | "neutral" | { tokens } (see theme)
}
```

A config **without** `question` looks and behaves like v0, plus three fixes for every site: no dark band at the
horizon in steep 3D, note bubbles never cover pins, and the feel grid is smoothed with an on-map legend. With `question`, the map
becomes an answer: lettered option pins, a verdict strip in the sheet, why-cards, tiers and pin budgets.

## view

| Key | Default | Meaning |
|---|---|---|
| `center` | `[10, 25]` | `[lng, lat]` |
| `zoom` | `1.6` | With `bounds`: the zoom a phone needs for them; it caps the first view (phones +0.6, wide screens +1, so a tiny area never over-zooms). Without: the zoom. |
| `bounds` | none | `[[west, south], [east, north]]`: the area that must be visible. Every screen fits it, clear of the sheet / panel. |
| `pitch`, `bearing` | `0` | Degrees |

Don't type these: `uw fit <site>` writes them from the data (hand-picked points, routes and legs; walk areas when
there is one subject point; or `--layers a,b`). A shared URL (`#@=lng,lat,zoom`) takes
precedence. Outside navigation, the ↺ button restores the initial view. If the map is rotated,
tap the compass to point north.

## basemap

| Key | Default | Meaning |
|---|---|---|
| `style` | `"style.json"` | MapLibre style path or URL. The starter's is OpenFreeMap Liberty; edit it freely. |
| `labels` | `"en"` | `"en"`: English where OSM has it, else local. `"local"`. `"both"`: English + local on two lines. |
| `theme` | `"auto"` | `"auto"`: the map follows the time slider (day / dusk / night map). Without a time slider it follows the phone's dark mode. `"light"`, `"dark"`: fixed. Only the map changes: the sheet and buttons follow Studio's light / dark theme (else the phone's), never the slider. |
| `terrain` | `false` | `true`: 3D view shows terrain + hillshade (AWS terrarium). With terrain, relief and Outdoor off, 3D only tilts. |
| `relief` | `false` | `true`: a soft hillshade also in 2D (mountains read at country zoom); implies `terrain`. Drawn under water. |
| `exaggeration` | `1.35` | Terrain height factor in 3D (0.5-3). |
| `overrides` | `[]` | Restyle basemap layers, applied after load (below). |
| `placeLabels` | `"auto"` | With a verdict areas layer the basemap's village / suburb / neighbourhood / quarter labels are hidden (the named areas say what a neighbourhood is like; automatic romanisations such as "Tsiancheng" only compete). `"all"` keeps them. |

**overrides[]**: `{ "layers": <selector>, … }` with any of:

- `layers`: a keyword, a regex on style layer ids, or a list of them. Keywords: `rail`/`railways`, `water`,
  `roads`, `buildings`, `parks`/`green`, `labels` (all symbol layers), `pois`, `boundaries`, `landuse`, `background`.
- `color`, `opacity`, `width`: shorthand, mapped to the right paint property per layer type (fill / line / text…).
- `paint`: `{ "line-color": "#22c55e", … }` raw MapLibre paint properties (ignored where they don't fit the type).
- `layout`: raw layout properties. `filter`: a MapLibre filter. `visible`: `false` hides, `true` shows.

The day/dusk/night look never overwrites a property an override set. Overrides only touch basemap layers, never
the site's own layers (style those with `layers[].style`).

```json
"overrides": [
  { "layers": "rail", "color": "#22c55e", "width": 2.5 },
  { "layers": "pois", "visible": false },
  { "layers": "^building", "opacity": 0.35 }
]
```

## time, vibe, air

| Key | Default | Meaning |
|---|---|---|
| `time.enabled` | `false` | Time-of-day slider in the header (0-24 h, half-hour steps). Night = before 06:00 or from 19:00. |
| `time.default` | `14` | Starting hour |
| `vibe.enabled` | on if a `grid` layer exists | Calm ↔ Lively dial; recolours the feel grid live |
| `vibe.default` | `0.5` | 0 = calm, 1 = lively |
| `vibe.grid` | first grid layer | Grid layer the dial drives |
| `air.enabled` | `true` when `data` is set | Air chip in the header ("PM2.5 12"), follows the time slider |
| `air.data` | none | `data/air.json` from `uw.mjs air` |

**Time windows only apply while the time slider is on.** With it on: a layer's `time`, a note's `time` and a
feature's `time_from`/`time_to` hide things outside their window (`[18, 26]` = 18:00 to 02:00). `places` writes
`time_from`/`time_to` from simple `opening_hours`, so places show only while open. Clusters still count hidden points.

**air.json** (written by `uw.mjs air`): `{ source, attribution, note, kind: "model", resolution_km, locations: [{ id, name,
lng, lat, by_hour: { "0": { pm2_5, pm10, … }, … "23": {…} }, current, summary, hourly }] }`. The chip shows the
PM2.5 average for the slider's hour (US EPA bands: Good ≤12, Moderate ≤35.4, Sensitive ≤55.4, Unhealthy ≤150.4).
With several locations it uses the selected feature's own entry (same `id`), else the nearest one. The file's
`attribution` and `disclaimer` (the CAMS licence text "Neither the European Commission nor ECMWF…") are added to the
map credits; the disclaimer also shows when the chip is tapped. Keep both.

## layers[]

Drawn in order: later layers sit on top. Ids: letters, digits, `-`, `_`. Ids starting `uw-` are reserved.

| Key | Default | Meaning |
|---|---|---|
| `id`, `type`, `data` | required | `type`: `points`, `lines`, `areas`, `grid`, `route`, `legs`, `heat`. `data`: path, URL, or an inline GeoJSON object. |
| `title` | the id | Shown in Layers, Places and cards |
| `group` | by type | Heading in Layers (Places, Lines, Routes, Trip, Areas, Feel) |
| `visible` | `true` | Starts on or off; users toggle it in Layers |
| `style` | palette | See per type below |
| `label` | none | Text under points: a property (`"name"` = English name where present) or a template `"{name} · {price}"` |
| `list` | points: `true` if not clustered and ≤150 features | Show the features in the Places tab (searchable) |
| `selectable` | `true` (heat: `false`) | Tap opens a card |
| `card` | | `{ "subtitle": "{area}", "body": "{note}", "fields": ["cafes_10min", "nearest_mrt_m"] }`. Templates use feature properties. Default subtitle: local name · kind · area. Default body: `note` or `description`. `fields` are metric bars. |
| `cluster` | `false` | Points only: emoji + count bubbles that zoom in on tap (never more than 3 zoom levels per tap). Use for > 80 points. `{ "radius": 36, "maxZoom": 14 }` breaks clusters up sooner (defaults 46 / 15). |
| `linkedTo` | none | A points layer id. Features whose `for` equals the selected feature's id show strongly, others faint (walk areas per hotel). Selecting a point frames its linked area; its card gets a "10-min walk" button. |
| `linkedIdle` | auto | What linked areas do while nothing is selected: `"faint"` (default with several origins) or `"show"` (default with one origin, e.g. one station). |
| `time` | none | `[from, to]` hours: the layer shows only then (needs the time slider). Layers shows this window itself, so don't repeat it in `note`. |
| `animate` | `true` | Set to `false` to hide the route preview. |
| `weight` | none | Heat only: numeric property used as weight |
| `minzoom`, `maxzoom` | | Zoom range. City-scale point sets (span < 0.25°) hide below z9.5 unless `minzoom` is set. |
| `legend` | none | One line of text under the layer's toggle |
| `note` | none | Replaces the layer's grey subtitle in Layers (keep it short; one line) |
| `partial` | none | Written by `places` (a reason string) when its data is incomplete (a fallback provider of the places chain, `--limit` cut); removed by the next complete run. Layers says "partial data"; enrich marks metrics made from it partial and the verdict shows a caveat chip. Don't set it by hand. |
| `attribution` | file's `attribution` | Credit shown while the layer is visible (HTML allowed) |
| `tier` | from `question` | `add-point` writes `"option"` for a new layer named like hotels/options/stays (until `uw question` runs these draw as plain pins), else `"support"`; `--tier` overrides. `places`, `feel`, `isochrone`, `areas`, `lines`, `wiki` and adapters register their layer with no tier: the question decides (not the answer = context). `"option"` (40 px lettered pins, never hidden), `"support"` (30 px badges, labels from z15.5), `"context"` (9 px dots; a badge from z16.5; hidden until a card mentions it). Without `question` every points layer is support. |
| `budget` | none | Max features of this layer shown inside its tier's shared budget (the rest stay in Places / search) |
| `rank` | none | Points: property used as priority (lower first) instead of distance to the nearest option |
| `role` | none | `"verdict"` on an areas layer from `uw areas` (named areas with verdict labels) |
| `expert` | auto | Grid: `true` = hidden "expert" layer with 3 classes (automatic when a verdict areas layer exists) |
| `lens` | none | Show this layer only under these lens ids (`["night"]`) |
| `links` | auto | `false` or a list such as `["google"]`: this layer's link-out row |
| `style.glow` | `false` | Points with time windows: a soft halo during the window (night markets "light up") |
| `labelZoom` | 13 / 15.5 | Support points: zoom from which their names show (13 for ≤ 12 places such as MRT stations, else 15.5) |
| `numbered` | auto | Legs: numbered stops in travel order with one dot per night (`nights` on the stop's points feature) and direction arrows. On for a `plan-route` question; `false` keeps plain stop circles. |

Points features with `n` (`"n": 2`) or a keycap emoji (`2️⃣`) are drawn as a numbered disc (a plain numeral, the same
on every platform).

### style per type

| type | keys (defaults) | notes |
|---|---|---|
| `points` | `color` (palette), `emoji`, `size` `s`/`m`/`l` or px (`m` = 32) | The Instafy theme draws [place icons](#place-icons) on coloured pins. Set `style.emoji` to use one emoji across the layer. A feature `color` wins over `style.color`. Selected = bigger + pulsing ring. Votes 👎 fade a point. |
| `lines` | `color`, `width` (3.5), `opacity` (1), `dash` (`true` or `[2, 1.5]`) | `"color": "{colour}"` = per-feature property (OSM line colours from `lines`), fixed colour as fallback. White casing for legibility. |
| `areas` | `color`, `opacity` (0.16), `outline` (`true`), `dash` | Fill + outline; the fill thins out at street zoom. |
| `grid` | none | The feel grid from `uw feel`. Grey → teal → green by the vibe score; tap a cell for the breakdown (labelled estimated). Water cells (`water: true`) are transparent; the two outer rings fade so the grid has no hard edge. |
| `route` | `color`, `width` (5), `dash` | Line with direction arrows (z13+). **Preview walk** animates a walker. **Preview run** and **Preview ride** open the [3D player](#ride-preview-and-guidance) on running and cycling lines. |
| `legs` | `color`, `width` (3.5) | Each feature = one leg; curved arcs in trip order with a mode badge (`mode`: train, hsr, metro, bus, car, taxi, flight, ferry, walk, bike…; or `emoji`) and `duration` label. Flights dashed; a leg back over the same pair curves the other way. The card shows "≈ N km straight line"; a leg with `"track": true` (`uw legs --follow`) is drawn on its own coordinates and shows "N km by rail" (`track_km`). `duration_source_url` / `timetable_url` = a "Timetable ↗" button; `source_url` on any point = "Source ↗". |
| `heat` | none | Heatmap that fades into dots from z14.5 (dot colour: theme token `heat-pt`) |

For new walking, running and cycling layers, `uw route` sets `style.color` to `"route"`. The colour follows
the map's day or night look. Existing hex colours stay fixed.

For `lines`, `route` and `areas`, `"color": "walk"` uses the theme's walk ink (`walk` by day,
`walk-night` at night, slate and warm grey in Instafy). With `"color": "letter"` on a layer
`linkedTo` the question's options, each feature (by its `for`, or a route's `from`) takes its option's
letter colour (A's walk area in A's colour). Other features use the walk ink. Keep other layer colours away from the letter
colours and from the interaction blue: validate warns when a layer colour is within ~20 ΔE of a letter in use.

**Score formula** (grid): `night = h < 6 || h >= 19`; `s = (1-v)·calm_t + v·lively_t`; `score = 0.85·s + 0.15·green`.

### Place icons

The Instafy theme draws common place symbols as outlines on the map, in the Places list and on cards.
The engine uses the feature's `emoji` and can use `kind` when the symbol is missing or a generic pin.
Mixed layers with different outlines show a pin in Layers. The icons ship with the map and work offline.
At the map edge, the selected label shifts inward. Notes leave room for the name when they can.

To clarify a stop, such as a bridge tagged as a road, set `"place_icon": "bridge"` in the feature
properties with `uw set`. This preserves the source classification. Available names are `pin`, `coffee`,
`bridge`, `camera`, `train`, `bike`, `walk`, `run`, `car`, `museum`, `landmark`, `market`, `city`, `park`, `bed`,
`food`, `bar`, `view`, `hike`, `ski` and `snowboard`. Other names are ignored.

Route numbers and option letters keep priority on the map. A layer's explicit `style.emoji` takes
precedence over the outline. Unrecognised emoji and the neutral theme retain their original rendering.

### Feature properties the engine reads

`id` (unique in the file; scripts write `osm-n123` or a slug), `name`, `name_en`, `emoji`, `color`, `kind`, `area` (the
district the place's point lies in: its address's, replaced when `uw add-point`'s lookup of the areas around the point
finds it in another), `note`, `description`, `url`/`website` (Website button), `image` (https thumbnail on the card) with `image_credit`
(author · licence, shown under it) and `image_page`, `opening_hours`,
`time_from`/`time_to`, `for` (linkedTo / route link), `route` (id of a route layer to walk from this place),
`duration_min`, `distance_km`, `source` (card footer), `how` (up to 4 `{label, text}`: where the parts of `note`
come from, e.g. `uw stay`'s walk basis and metres, shown under the card's collapsed "How we know" so `note` stays in
plain words). Legs: `mode`, `emoji`, `duration`, `from_name`, `to_name`,
`duration_source`. Grid: `calm_day`, `calm_night`, `lively_day`, `lively_night`, `green`, `amenities` (0-1),
`n_cafe`, `n_food`, `n_gym`, `n_night`, `n_trees`.

Script-written files also carry top-level `"uw": { cmd, args, generated_at }` (who wrote it; protects it from
being overwritten by another command) and sometimes `"attribution"`. Leave both alone.

**Metric keys** written by `enrich`: `<layer>_<N>min` (inside the linked walk area), `<layer>_<N>m` (radius),
`nearest_<layer>_m` + `nearest_<layer>_name`, the feel scores above plus `noise_day_db`, `noise_night_db` (the block
at the door, `--feel`), the same averaged over the walk area as `calm_night_area`, `lively_night_area`, `green_area`…
(`--feel-within`), and `walk_min_<layer>` / `walk_km_<layer>` (street-network walking time, `--route-to`).
Labels and units are inferred (`nearest_mrt_m` → "To mrt", metres; `cafes_10min` → "Cafes ≤10 min"; `walk_min_mrt` → min).
Edit one feature's props by hand with `uw set <site> <layer>:<id> --props-file - <<'JSON'`, the object, then `JSON`
(no network).

For a selected place, verify the revision, configuration and layer data as instructed in the open surface.
Use `uw set <site> <layerId>:<featureId> --name "<new name>"` to rename that place. The command edits the
layer's declared file or the GeoJSON in the configuration. If the selection is stale or ambiguous, ask for a new tap.

## compare

```json
"compare": { "layer": "hotels", "max": 3, "metrics": [
  { "key": "cafes_10min", "label": "Cafés ≤10 min", "better": "higher" },
  { "key": "nearest_mrt_m", "label": "To MRT", "unit": "m", "better": "lower" },
  { "key": "calm_night", "label": "Calm at night (est.)", "format": "pct", "better": "higher" } ] }
```

Adds the Compare tab: pick up to `max` (1-5, default 3) features, one bar row per metric, ★ on the best (every
tied leader gets one), a 🏆 "leads on N of M" line (ties count for nobody). 👍-picked features are pre-selected. Metrics also appear as bars on that layer's cards.
`better`: `higher` | `lower` (colours the bars). `unit`: `m` (shows km over 1000), `min`, `km`, `dB`, or any text.
`format`: `pct` (0-1 → %), `int`, `km`, `min`, `db`. `"default": ["id1", "id2"]` chooses which features start in
the comparison (else 👍 picks, then layer order).

Compare metric keys added in v0.2: `threshold` (smaller differences are ties), `cap` (counts past it read "plenty"),
`scale` (shown under the label, e.g. "inside the 10-min walk"), `basis` (measured, routed, counted, estimated,
registry, filed, live), `always: true` (keep a row even when every option ties). With `question`, Compare shows the
options as lettered columns: Photo of the entrance, Legally registered, Price, then the criteria by weight (≤ 5 rows,
rows that tie on every option are hidden, the rest under "N more rows"). Each cell is a word or a number, no bar.

## question (v0.2)

Write it with `uw question` (it reads labels, units and anchors from `data/metrics.json`); edit by hand after.

```jsonc
"question": {
  "kind": "choose-one",               // choose-one | find-place | find-area | plan-route | explore
  "ask": "Which hotel for 3 quiet nights near the MRT?",   // ≤ 70 chars, the sheet heading
  "options": { "layer": "hotels", "ids": ["lore", "via-loft"], "letters": "given", "top": 5, "noun": "hotels" },
  "criteria": [
    { "key": "quiet_night_blocks", "weight": 3, "label": "Quiet streets within a 10-min walk",
      "phrase": { "lead": "quietest streets nearby", "value": "{value} quiet blocks nearby", "worst": "fewest quiet streets nearby ({value})", "zero": "no quiet streets nearby" } },
    { "key": "walk_min_mrt", "weight": 2, "phrase": { "lead": "closest MRT", "value": "MRT {value}" } },
    { "key": "noise_night_db", "weight": 1, "label": "Road noise at your door, night", "phrase": { "worst": "loudest door at night" } },
    { "key": "lively_night_blocks", "weight": 0 }        // weight 0: shown, may lead a verdict, does not rank
  ],
  "watch": [ { "key": "nearest_nightmarkets_m", "within": 400, "label": "Night market", "hours": "nearest_nightmarkets_hours", "lenses": ["sleep"] } ],
  "lenses": [ { "id": "sleep", "emoji": "🛏", "label": "Sleep", "persona": "Light sleepers", "time": 23, "vibe": 0.1,
                "weights": { "quiet_night_blocks": 3 }, "areas": ["quiet_night"], "show": ["areas"], "hide": ["markets"] } ],
  "lens": "sleep",                    // starting lens (night areas only show at night)
  "budget": { "option": 5, "support": 10, "context": 80 }
}
```

- `options.letters`: `"given"` (A = first of `ids`, else file order), `"rank"` (A = current #1) or `false`. `uw question`
  writes `ids` in rank order under the starting lens, so **A is the best match** and letters stay put when a viewer
  switches lenses (validate warns when the top option is not A). Letter colours come from the theme (instafy: A violet,
  B ochre, C crimson, D olive, E graphite: never the link blue or a teal; validate warns when two letters, or a layer and a letter, look alike; neutral: A blue, B orange, C violet, D teal, E pink; tokens
  `letter-a`…`letter-e`). They never mean good or bad. `options.noun` names them in "Top 5 of 445 <noun>" (find-place).
- `criteria[].key`: a numeric property on the options (or `claim:<attr>` from records). ≤ 6 criteria, ≤ 4 lenses. The peek says each lens's
  pick and why on that option's own line ("best for light sleepers: …"); with `"adjust": true` (only when the person asked to switch or tune) the lenses
  are also one segmented choice in words inside Adjust, under "Focus" (a lens `emoji` is not shown; keep `label` to one
  word). The peek keeps one row of tabs.
  Per-criterion overrides: `label`, `unit`, `better`, `basis`, `good`, `bad`, `threshold`, `cap`, `scale`, `source`.
- Ranking: goodness 0-1 per criterion, weighted mean, sorted strictly by score (the first verdict line is always the
  top score; only exact ties keep the given order). Goodness: estimated percentages (`calm_day`, `green`…) rank
  against this map's own feel grid (a percentile, so a dense city never saturates); other metrics use `good`/`bad`
  anchors (metrics.json or the criterion), else min-max. Two options within 0.03 are called "close" in the persona
  line, never reordered. `"adjust": true` shows "Adjust" (Focus, the time and the 3D / whole-map buttons); without it a
  question map has no Adjust or whole-map button. On trips, 3D view is always in Layers. `"adjust_weights": true` (implies
  `adjust`) adds the weight sliders and calm-to-lively (only when the person asked to tune the ranking; the hash keeps `w=`).
- Percentages are never shown bare: "top 5%" / "bottom 20%" of this map's blocks when a feel grid exists, else a word
  (very high … very low). A distance to an area's edge of 0 reads "inside" (or `phrase.zero`).
- `phrase`: `lead` (the option leads: "quietest streets nearby"), `value` ("{value} quiet blocks nearby"; `{label}`,
  `{n}` work too), `worst` (the option is the worst of them: "loudest door at night"), `zero`, `cross`.
- `watch`: facts about an option's surroundings that are not criteria (a night market 262 m away, 18:00-00:00). Within
  `within` m they get a ✗ why line with the distance, the hours and the basis, and they are the verdict caveat of the
  listed lenses ("… · but night market 262 m away (18:00–00:00)"; one "but" per line: after a "but" it is a plain fact). `uw question` adds one for a night-market layer.
- Kinds: `find-place` shows "Top 5 of N" (the rest become context dots, "Show all N" in Places); `find-area` answers
  with the verdict areas; `plan-route` numbers days/legs instead of letters; `explore` has no auto verdict.
- Visibility with a question: the options layer, criterion layers, the lens's `show`, linked walk areas, plan routes
  and option/support tiers start visible; everything else starts hidden ("Hidden to keep the map clear · tap to
  show" under **Layers**). An explicit `visible` always wins; an explicit `tier: "context"` stays hidden until mentioned.

## verdict (v0.2)

Default with a question: `{ "mode": "auto", "facts": 2, "persona": true }`. The engine writes one line per option
in rank order (`A Lore · quietest streets nearby est. · but night market 262 m away (18:00–00:00) 📏`). When lenses
with a `persona` disagree, each pick is said on its option's own line with its plain reason, in place of that line's
facts (`A Via Loft · best for light sleepers: quietest door at night, tied with C, and 4 quiet blocks nearby (C 0) ·
Estimate`): the heaviest weighted thing it is best at, saying a tie when there is one, and then the next thing that
sets it apart with the tied option's value. The line's caveat ("but night market …") stays. A decibel estimate is said
in words on the WHO night guideline (under 45 quiet, under 55 fairly quiet, under 62 some traffic noise, else loud
traffic), never as "65 dB". Each fact carries
its own basis tag (`est.` for estimates, 🧭 routed, 📏 measured, 🔢 counted, 🏛 registry/filed), so a routed minute is
never called an estimate. A line leads with what the option does best on what you weighted; the heaviest
criterion always says where the option stands, as a caveat ("but …") when it is the worst of them; weight-0 facts
only fill in after that. A caveat takes the second fact's place, so a line stays within two phone lines (lines wrap,
never "…"). find-place adds a heading "Top 5 of 445 independent cafés"; plan-route a summary "🚆 9 stops · 13 nights ·
10 rides by train & HSR · loop from Taipei" and `D1`, `D2` day lines (tap = that day, "+11 more days" = the plan);
find-area the plan's walk ("🚶 Relaxed coffee walk: 5 stops · 1.58 km · 21 min (routed)") and per area what it offers
beyond its own verdict. Lines cite the keys they use. Authored lines (`"mode": "authored"`, or `"pin": true` in auto mode) need `ref`, `text` and
`cites`; validate checks V1-V6 (cites present, every number equals a cited value, "est" for estimates, no banned
words, ref is an option). Never type numbers that are not in the data.

**Why-cards** come from the same criteria: up to 2 ✓ lines, 1 ✗ line (+ watched facts) and a trade-off sentence that
relates them ("Trade-off: quietest streets nearby, but loudest door at night (estimate), the worst of the 3"),
each with its value, the other options' values (`MRT 3 min (B 6 · C 9)`) and a basis chip. Labels name their scale
("Quiet streets within a 10-min walk" vs "Road noise at your door, night"); below 330 px the value moves under the
label. A feature `why` array (line objects with `cites`) is
shown first. Notes whose `at` is an option become editorial why lines instead of bubbles.

## Named areas (v0.2)

`uw areas` writes `data/areas.geojson`; add it as `{ "id": "areas", "type": "areas", "data": "data/areas.geojson",
"role": "verdict" }`. Each area has `verdict`, `name` (+ `name_local`), `why`, `basis`, `confidence`, `lens`,
`time_from`/`time_to`, `options` (cells of the drawn area inside each option's walk area: the `<lens>_blocks` numbers
can be counted on the map), `field` and `label_at`. Quiet lenses leave out cells next to a night market open in their
hours (`--avoid`, automatic with a night-market layer; validate rule A1 checks it). The engine draws soft fills by lens
(quiet teal, lively pink, green green), a two-line label (hidden while it would run off the screen or under the
buttons), and only the active lens's areas. Tap = area
card with "Show the evidence" (turns on the expert grid). The grid becomes an expert layer: hidden, 3 classes,
3×3 smoothing, faded outside the walk areas, a one-line legend pill on the map.

## links (v0.2)

Option and support cards have tap targets of at least 44 px. Links open in a new tab by default. Available links include
`streetview` (Street View ↗ facing the door when `uw doorstep` wrote `sv_viewpoint` + `sv_heading`), `google`,
`apple`, `lookaround` (Apple devices, or `"lookaround": true`), `directions`, `panoramax` (the photo's page).
Default trip place cards show directions, **Street View** and **⋯** together. **⋯** opens chat actions when hosted,
sharing, sources, other maps and available previews. Numbered stops and other pins opened from Plan use the
active route's walking or cycling mode. **Run there** opens pedestrian directions. Other points keep the default transit link in Places.
Explicit link lists and direction modes keep their configured behavior.
On a trip, selecting a route line offers **Share** and, when animation is enabled, a preview.
**Follow me** is available for the active day's walking, running or cycling line when location is enabled.
Route lines omit the automatic **Open in Maps** shortcut because it can only send a single point.
Context cards get `google` only. On by default for version 2; v0 configs keep "Open in Maps".

```jsonc
"links": { "show": ["streetview", "google", "directions", "lookaround"], "layers": ["hotels"],
           "directions": { "label": "To Taipei Main ↗", "from": { "layer": "sights", "id": "taipei-main" }, "mode": "transit" } }
```

Checked in emulated phone Chrome (11 Oct 2026, not yet on real iOS/Android): the Apple `?q=&ll=` and `look-around`
forms open the right place (look-around keeps the heading); the Panoramax `#focus=pic&pic=<id>` link opens the photo;
the Google forms land on Google's EU cookie-consent page first (the target is kept), so what opens after consent is
unconfirmed. Feature props used: `name`, `address`, `area`, `place_id`, `entrance`, `sv_viewpoint`, `sv_heading`.

### In-app Street View

To add a specific public panorama, open the exact scene in Google Maps on desktop. Choose **Share or embed image**
then **Embed a map** and **Copy HTML**. In `map.config.json`, add a `streetviewEmbeds` object inside `links`.
Use the point reference (`layer:pointId`, for example `sights:cafe`) as the property name and the complete, unchanged iframe
`src` URL beginning with `https://www.google.com/maps/embed?pb=!` as the value. Omit the HTML. Never construct
the URL, scan for scenes or add an API key. Check that the view matches the stop. Remove the entry if the point moves.

Only a point that already offers `streetview` can use its scene. Tap **Street View** to load it from Google
in a separate full-screen viewer. The request sends neither the page referrer nor a live location.
Use **Back to map** to return or **Open in Google Maps** if the panorama cannot load.
Unconfigured points keep **Street View ↗**. `uw.links` and link events still use the external URLs.

### Place photos and reviews

For trips and rides, try this by default once the route or plan is visible. Skip it if the traveller
opts out. Work within the turn budget and keep the preview open. Prioritise the requested stop.

1. For cafés and restaurants aim for 3–5 distinct views covering the entrance, room and food or drinks.
   For landmarks aim for 2–4 views showing the place and how to recognise it. Match the exact branch
   and address or landmark. Skip generic stock images, logos, nearby places and duplicate sizes.
2. Check the venue's own page and use `uw gallery <site> --query "Public place name and city" --json`.
   Send only public place names. An official website alone does not grant reuse rights. Each search reads
   [Wikimedia Commons results](https://www.mediawiki.org/wiki/API:Search) and
   [file metadata](https://www.mediawiki.org/wiki/API:Imageinfo) together. Use the returned description,
   title, creator and licence as evidence. Keep `page` for attribution. No second file-page lookup is needed.
   Check the actual subject. A view from a bridge may not show the bridge. Only keep permitted, clearly
   identified photos. Use the exact `url`, `credit` and `page` and write short descriptive `alt` text.
   Never guess a filename or scrape reviews. Skip a busy or unavailable source.
3. Look for an external review listing for that exact branch. Add it when verified, even if there are
   no photos. Skip uncertain items. One good photo is useful. If none qualify, leave the gallery out.
   For a venue, check its own site for a public photo page for that exact branch. If verified, save the
   HTTPS page as `gallery_url` even when its images cannot be reused. A link to the gallery section on
   the venue page works too. Skip generic homepages, guessed URLs, raw images and unrelated galleries.
   Never change a stop just to get pictures. Respect existing galleries on later edits.
4. Save the verified fields on the existing point, leaving the route and source intact. Check
   `uw validate <site> --signal` again and, when possible, open the card to check that images load.
   Drop broken links. A failed search must leave the trip usable. `uw photos` is for street imagery.

For a version 2 point, replace the example values with verified ones and omit unavailable fields.
Use the actual layer and point ID.

```sh
uw set <site> <layer>:<id> --props-file - <<'JSON'
{
  "gallery": [
    { "url": "data/market.jpg", "alt": "Market entrance facing the square",
      "credit": "Market association", "page": "https://example.org/market/photos" }
  ],
  "gallery_url": "https://example.org/market/photos",
  "reviews_url": "https://example.org/market/reviews",
  "reviews_source": "City Guide"
}
JSON
```

Choose up to eight distinct photos of that place. For each, include a description, creator and applicable
licence in the credit, and the HTTPS source page. Use HTTPS images or simple site paths like
`assets/gallery/entrance.webp` or `data/market.jpg`. Use images you may display. Without a gallery, a
credited `image` with `image_credit` and `image_page` also works. The card skips images that fail to load.

Images load lazily when the point opens. The browser sends no referrer. The photo host still receives a request.
Select a photo to enlarge it. Swipe or use the arrow keys. Back and Escape return to the same place.
The optional **Venue photos** link opens `gallery_url` in a new tab only on a tap. It appears when
there are no usable images or all thumbnails fail. The reviews link works independently.
An HTTPS `reviews_url` and its short `reviews_source` (up to 48 characters) open the listing externally.
Verify the listing's name and address. Keep ratings and visitor comments on the review site.
These photos are separate from doorstep imagery and never appear as GPS navigation cues.

## photos (v0.2)

`"photos": { "layers": ["hotels"] }` (also `"data": "data/photos.json"`, `"viewer": "builtin" | "pannellum" | "link"`).
`uw photos` writes the file. Cards show a dated 16:9 doorstep thumbnail (`Jul 2026 · 25 m · ◐ 360°`) with the
author credit always visible, or a short notice when no nearby photo was found. The Street View action appears only once on a default trip card. `uw photos`
leaves out pictures taken from a bridge or expressway next to the door's street (the card says so). Tapping opens a full-screen viewer
(360° photos: drag, pinch, "Look at the door"; Esc / back closes). Compare gets a "Photo of the entrance" row. Never replace a
missing photo with a farther one.

## Records, licence chip and checked facts (v0.2)

Results from adapters and agents are **records** (`data/records/<name>.json`, schema `uw.records@1`): `claim`
(a fact about a feature: `ref`, `attr`, `value`, `basis`, `prov`), `offer` (a price with seller and variant) and
`item` (a new place). Every record has `prov` (source, lane, observed_at, ttl_s, as_of, url, intent). The engine
validates them, shows strings as text only, merges by id (newer `observed_at` wins) and adds ↻ "check again" when an
intent can refresh them. Freshness: live data (`class: "live"`, offers) expires on `ttl_s` / `expires_at`; stored
official data (`class: "stored"`) never "expires" on a TTL: rows say "data as of 9 Sep 2026 · checked 15:04" and
"may be out of date" after `prov.refresh_days` (default 45). A records file larger than 200 KB is read partially
(newest first); `uw host` keeps its files under 180 KB by dropping the oldest results (an item with its claims).
`data/version.json` (`{ v, files, jobs }`) tells viewers what changed; `jobs[id]` is `{ state, name, ref, error,
summary }`, so every viewer (and a late joiner) sees running jobs and the last error per item.

- `licence` (claim or feature property from `uw adapter tw-hotels`): chip in the card head
  `✓ Registered hotel · 臺北市旅館166號`, `ⓘ Possibly … · match medium`, or `ⓘ Not found in register (checked …)`.
  Never "illegal"/"unlicensed". One claim per register: when they disagree the chip says "sources differ" and the
  sheet shows each register's answer (and the holder name each uses, "Registered as 院院樂居"); none is picked.
  Compare gets a "Legally registered" row with each cell's own register. Tap = source sheet.
- Other claims: "Checked facts" rows `Filed max rate NT$15,000 · Taipei hotel register · 9 Sep 2026` + basis chip.
- Offers: a Prices block, a price pill under option pins, a Price row in Compare. "Best price" only among offers that
  compare like with like (currency, price kind, dates/guests, refundability, taxes known); an offer with unknown
  taxes is "Lowest seen (taxes unclear)", never best. Instafy's `travel.offer@1` records are mapped to offers.
- Items: features in `item.layer` (created from the intent's `target.create` when missing), footer "Found by …".

## bound.json and intents (v0.2)

`bound.json` at the site root declares the buttons that ask an agent to do something; add `"bind": true` to the
config so every host loads it (`uw host` loads it anyway). `map.config.json` `"intents"` takes the same shape for
UI-only intents. `"bind": { "parentOrigins": ["https://instafy.dev"], "results": { "poll_s": 3 } }` tunes it.

```jsonc
{ "version": 1,
  "intents": { "check_registry": {
      "label": "Check licence", "emoji": "🪪", "describe": "Look this hotel up in Taiwan's hotel registers",
      "params": { "type": "object", "required": ["ref"], "additionalProperties": false,
                  "properties": { "ref": { "type": "string", "maxLength": 120 }, "name": { "type": "string" },
                                  "lnglat": { "type": "array", "items": { "type": "number" }, "minItems": 2, "maxItems": 2 },
                                  "refresh": { "type": "boolean" } } },
      "prefill": { "ref": "$item.ref", "name": "$item.name", "lnglat": "$item.lnglat" },
      "ui": ["card", "compare-cell:licence"], "layers": ["hotels"],
      "target": { "records": "data/records/check_registry.json", "layer": "hotels" },
      "pending": "item", "confirm": false, "cooldown_s": 20, "timeout_s": 90,
      "sources": ["data.gov.tw/7780", "data.taipei/135464"], "handler": "pack:check_registry" } },
  "results": { "files": ["data/records/check_registry.json"], "poll_s": 3, "sse": true } }
```

- `params`: a JSON-Schema subset (type, properties, required, additionalProperties false, enum, const, default,
  minimum/maximum, min/maxLength, pattern, items, min/maxItems, format date/date-time/uri, title, description).
  Missing required params open a small form; ≤ 4 KB.
- `prefill` tokens (`|` = first defined): `$item.ref|id|layer|name|lnglat|<prop>`, `$pin.lnglat`, `$view.center|bbox|zoom`,
  `$state.hour|lens|weights`, `$options.refs`.
- `ui`: `card` (card actions), `card-more` (⋯ and long-press on the card head), `sheet-header` (chip after the
  lenses), `map-context` (long-press pin card), `compare-cell:<attr>` (↻ on that Compare cell / fact row), `list-row`.
- `pending`: `item` (pin dots + skeleton rows), `layer` (spinner + a progress line with Cancel), `cell:<attr>`, `none`.
- `produces`: the claim attributes the intent writes (`["licence", "registered_rooms"]`): all of them show as pending
  while it runs, and each fact row gets ↻. `doneLabel` / `againLabel`: the button after a job ("✓ Checked · now",
  then "Check again" once `cooldown_s` is over). The card's first `card` intent sits in the card head, by the licence chip.
- `layers` may name a layer another intent creates (`target.create`), e.g. "Check licence" on hotels found nearby.
- A `layer` job (`find_hotels_nearby`) ends with its results framed and never hidden by the pin budget, the search
  radius drawn, and its summary as a dismissable chip ("✓ 11 registered hotels within 600 m · …", also "nothing found").
- `handler` (for `uw host`): `pack:check_registry`, `pack:find_hotels_nearby`, or a site file `handlers/<name>.mjs`.
- Buttons appear only when a listener answers (Instafy's `hello`, a MessagePort, `window.instafy`, or `uw host`);
  `#bind=1` forces them for tests. Out: one `{source:"instafy-map", v:2, type:"intent", id, name, params, ref, ui,
  state, at}` message over postMessage, the `uw:intent` window event and `POST __uw/intent`. The page never says who
  clicked (hosts stamp that). In: host messages (`hello`, `ack`, `progress`, `results`, `done`, `error`, `command`) over
  postMessage, SSE `__uw/events`, or by polling `data/version.json`. Hosts dedupe by `id`; every viewer gets every result,
  and sees other viewers' jobs as pending ("Someone else: Checking the register…").
- **Instafy bind v1** (Instafy `docs/Bound-Sites.md` §2): on a host that speaks `{source:"instafy-bind", v:1}` (a MessagePort from the
  Studio pane, `window.instafy`, or the parent) the page sends `hello {siteId, manifestHash: sha256 of bound.json}`,
  `intent.request {iid, name, params}`, `intent.cancel`, `intent.resume {from}` after a reload and `session.show {iid,
  taskId}` ("Show" when a task needs the person: sign in, a check). It reads `hello.ack`, `intent.accepted` (with its
  per-source plan: "agoda.com: extracting · booking.com: queued"), `intent.rejected`, `task.status`, `task.needs_user`,
  `record.upsert` (uw records or `travel.offer@1`), `record.expire`, `intent.done` (counts: "1 of 2 sources answered (1
  blocked)"), `browser.location` (pulses the matching pin) and `data.version`. UI events stay on the parent frame.
- Cooldowns are per item, or for map searches per spot (~50 m): the page and `uw host` compute the same key, and a
  refused repeat is a 202 `{status:"rejected", retry_after_s}`, never a 429. "Check again" re-matches against the
  cached dataset; it does not download it again.
- A host that said `hello` may hold an intent in a confirm tray: the button then says "sent to chat, waiting" (no
  "No agent" toast), and time spent waiting for a person does not count against `timeout_s`.

## outdoor

On plans with an `openmaptiles` vector source, **Layers → Outdoor** adds paths, peak labels,
relief and optional contours. Outdoor enables terrain in **3D view**. It starts on for hikes
and for trips with a saved snapshot.

[uw outdoor](outdoor.md) writes this optional top-level setting and reserves `data/outdoor.geojson`.
Keep it separate from `layers[]`. The snapshot has a local extent and an optional OSM date.

```json
"outdoor": { "data": "data/outdoor.geojson", "mode": "cycling" }
```

Mode picks the initially visible network (`hiking` by default, or `cycling`). Both toggles
are independent of the active route. **Save to plan** keeps ideas in the browser, falling
back to the current visit if storage is unavailable. It never writes to `plan.days`.

## plan

For a meetup with different travel modes, use `plan.kind` set to `"routes"`.
Each entry in `days` is a named choice. Give it its own route layer with one
GeoJSON LineString. Put `properties.mode` on that feature, for example `"foot"`,
`"run"`, `"bike"` or `"car"`. Finish every alternative with the same final point reference.

```json
"plan": { "kind": "routes", "title": "Meet at the café", "days": [
  { "title": "Walk", "route": "walk", "items": [{ "ref": { "layer": "places", "id": "cafe" } }] },
  { "title": "Bike", "route": "ride", "items": [{ "ref": { "layer": "places", "id": "cafe" } }] }
] }
```

Each viewer picks a route in the plan or with `uw.setDay(index)` (zero-based).
The first entry is the default. When you share, your own activity can select a
matching route. An explicit route choice in the map takes precedence.
The map uses direct distance to the meeting point across alternatives. It shows
**Arrived** within 12 m when reported accuracy is also 12 m or better.
Walking, running and cycling lines can additionally provide **Follow me** guidance.

For hiking alternatives use [uw hikes](hikes.md). It writes `plan.kind` as `"hikes"`.
Each entry in `days` then represents one trail with a distinct foot route, a start pin,
and `hike` containing the source, walking minutes, distance, ascent and grade. Optional
`hike.profile` contains [distance along track in km, elevation in metres] pairs.
The selector switches tracks. Rebuild from the guide file for changes.
The default trip shape below continues to mean days in sequence.

```json
"plan": { "title": "Plan", "days": [
  { "title": "Day 1 · Taipei: arrive", "date": "2026-10-24", "text": "Check in, coffee walk.", "time": 15,
    "focus": { "layer": "hotels", "id": "regent" }, "route": "day1",
    "items": [ { "text": "Coffee", "ref": { "layer": "cafes", "id": "osm-n123" }, "time": 16 },
               { "text": "Dihua Street", "ref": { "layer": "sights", "id": "dihua" },
                 "url": "https://en.wikipedia.org/wiki/Dihua_Street", "source": "Wikipedia" } ] } ] }
```

An item's `text` is its name; `note` (≤ 120 characters) is one line under it ("ask about trail status"), as on the
timeline page. A day's own `note` (≤ 120 characters) is one line under the day's `text`, above its items, as the
timeline page shows a day's note ("book the tower tickets ahead"): `uw set <site> plan:day1 --note "…"` writes it,
and `uw plan`, run again, keeps it on its day. An item's `time` sets the map's hour when the day opens; it is not shown as a clock column.
An item's `url` (https only) is the page its facts came from: shown as "Wikipedia ↗" (`source`, ≤ 40 characters, else
the host name) under the item; `uw set` on a place's `source_url` or `source` gives its items that page too (no new plan). An item's `check` (≤ 80 characters) is what is not checked about it, said as on the
pages: "Not checked · which trails are open · where to check ↗" (`check_url`, https). `"asked": true` is a place the
person's message named, given when it is pinned or later with `uw set` (only that, never to get past a check; `uw
plan` and `uw set` copy it to its items): it counts for its day as an item with a `url` does, `uw plan` never leaves
it off the days while a day has a place of its kind nobody named, and `uw set` refuses to remove it unless the same
command has `--unset asked`. Only a place whose own name the message says is one: never one chosen for an area it
names (that area is a day's theme, its places unmarked). Once the map keeps the places the person named (`"asked"`
below), `uw add-point` and `uw set` give the mark only to one of them. A place with no page of its own (none, or one taken with too little time left that is
not its own) gets `"check": "on a page of its own"` in its days, which `uw set` takes off once it has its own page. It
counts for its day as a place the person named does, and the reply names it as not checked. A
trip's plan is written by `uw plan` (dates, nights, legs, stays, sights; see itinerary.md); add one short `text` per
day by hand.
`"sights": ["sights", "food"]` (written by `uw plan --sights`, or by `uw plan` from the map's layers of places to see
when it is given none, with `"planned_at"`, when it planned the days, and `"per_day"` when `--per-day` was given) says
the trip is about what to see each day: `uw plan` refuses to write days with fewer than two places (items with a
`url`, `"asked"` or `"check"`; one with `--per-day 1`) while the turn's clock shows more than about 3 minutes left,
the place search answers and no uw command still runs on the site (a map with no days yet still gets them, as they
are: `"draft"` keeps how they were asked for, the next `uw plan` replaces them, and in that turn
`uw add-point` and `uw validate` plan them again once their places change (so does `uw set` for a place it takes off),
still a draft, a day's text written over the draft's kept on its day; run again with the same places once another
was looked for after the refusal, `uw plan` writes the days as they are and lists in `"kept"` each full day it kept
with one such item, never one with none);
`uw validate` fails while a full
day has no such item (and, on a plan that names no such layers, while every full day is empty and a place to see is
pinned), and warns of each place on a day that is not checked on a page of its own; in the turn that planned the days, while its clock shows more than about 3 minutes left,
also while one has only one (not with `"per_day": 1`: the person asked for one place a day; a day in `"kept"` is a
warning, for the reply to name); and while a place of those
layers is in no day and not in `"unplaced"` (`uw plan` lists there the ones it put on no day: no room, or far from
every stop); such a place was pinned after the days were planned, and `uw plan`, run again, places it.
`uw plan` replaces the days it wrote by itself: each day keeps its `note`, and a `text` written over the one it wrote
(`"texts"` keeps a short hash of each it wrote; a plan without it: a text that is not one `uw plan` writes for that
day) stays on its day, named so the turn checks it still fits.
`"after_ride": [{"day": "<title>", "stop": "<name>"}]` (written by `uw plan --sights`) lists the days a later stop is
reached after a short ride (one that leaves the afternoon free): one of that stop's days to see once it has a place;
`uw validate` warns of one with none, for the reply to say the split.
`"together": [{"title": "<their words>", "refs": ["sights:<id>", …]}]` (written by `uw plan --day "<their words>:
<id>,…"`) is a day the person described: its places share one day (the plan's day N when the words start with
"day N"), whose text starts with their words; `uw plan`, run again, keeps it (`--day ""` takes it off), the day-places
check leaves its places alone, and `uw validate` warns while they sit on different days.
`"depart": true` marks the day after the last night of a trip of several stops (`uw plan` writes it; days in one
place have none): nothing is planned on it, its row says "Departure", and the page's "N days" does not count it. A day's places should lie together: `uw validate` warns when
one is far from the day's other places or nearer another day's (thresholds: `scripts/plan-checks.json`).

A regular trip opens on Plan. A question or comparison can choose a different initial tab.
With one or more days, the **Layers** button at the top right opens a dialog with layer visibility, **3D view** and credits.
New layers from `uw route --day` use the day title. Rerouting preserves an existing layer title.
Opening **Layers** keeps the current tab, selected stop and map position. Maps without days keep the **Layers** tab.
On a trip, **Back to places** returns to the filtered list. When browsing without location tracking,
switching from **Places** to **Plan** fits the selected day again.

The day buttons stay visible above the itinerary. Switch days by tapping or with Left, Right, Home and End.
`date` (optional, YYYY-MM-DD) puts the weekday and date first. Existing date prefixes stay intact.
Opening a day sets the time, frames its stops and shows its route. A `#d=3` link opens day 3.
Items with a `ref` are tappable, including legs. A text-only break has no pin.
**Back to route** returns from a stop to the day's itinerary and fits the route above or beside it.
Days without a route show **Back to plan**. While following, the overview includes any accepted reroute.

### Ride preview and guidance

For walking, running and cycling, `uw route` requests OSRM steps. The GeoJSON feature's optional
`maneuvers` array sits alongside `geometry`. Each turn refers to a vertex by zero-based `index`.
Rerun `uw route <site> --day 1` on an existing loop to refresh the line and steps together.
Older routes and replies with missing or ambiguous steps still display the line without turn prompts.

For a run use `uw route <site> --day 1 --mode run --pace 5:30`. The line uses
the pedestrian profile. Its properties include `"mode": "run"` and
`"pace_min_km": 5.5`. The estimated `duration_min` counts moving time only.
New runs default to 6:00/km. Loop edits and manual reroutes retain the pace.
**Preview run** uses the controls below with a 3D runner.

On a cycling `LineString`, **Preview ride** follows a 3D cyclist without a location watch or
a new routing request. Pause, scrub the timeline or cycle through 1×, 2× and 4× playback.
**Previous stop** and **Next stop** pause at visits when the active day's pins match the line.
**2D** switches to an overhead view. Reduced motion starts paused in 2D. **End preview** or
Escape closes the player. The clock shows playback time. Use `duration_min` for the trip estimate.

For a walking, running or cycling day with a single connected line, tap **Follow me** to start a location watch.
The first reading zooms in. The distance shown with ± is the reported accuracy. **Weak** means the estimate exceeds 50 m.
**Last fix** marks a reading that is at least eight seconds old or a temporary browser signal failure.
Guidance hides live cues and waits for a new position before offering to reroute.
A fresh reading clears this warning. **Stop following**, switching days, starting a route preview
or leaving the page ends the watch.

Runs, rides and walks with saved turns measure distance to each stop along the line. Walks without
turns keep their direct distance estimates. Joining midway or returning after a detour needs successive
fixes showing forward progress. Where multiple legs share a street, guidance waits for a clear
match. While viewing another person or panning, personal turn cues stay visible.
They hide when you lose the match or go off route.

**Speak directions** appears on a live cue when the browser offers a local English voice.
Speech starts muted. **Mute directions** stops it.

On phones, Studio can expand the map during **Follow me**. You can return to Studio without
ending the watch. **Stop following** ends it. The map sends two independent hints to Studio
on this watch, `navigation: true` for the layout and `keepScreenAwake: true` for the display.
One-time fixes and `uw.locate()` watches send neither hint.

When Studio provides location, the map allows up to 90 seconds for initial permission prompts
and the first position. You can stop while waiting. A denial ends the watch immediately.
On a hike, the selected trail name stays visible until you stop following.
“End of track” requires a precise fix near the endpoint and matching progress
along the final section, so starting a loop at its finish does not end it.

On iOS, Instafy can keep the screen awake during **Follow me** on walks, runs, hikes and rides.
This starts after the host delivers a GPS fix and applies only while the map is visible in the
foreground. Standalone runs and rides request a browser wake lock where supported.
Power settings can prevent it. Keep the device unlocked.
Studio pauses hidden watches and ends them on reload.

**Face ahead** tilts the map, puts the marker below center and rotates the streets so your
direction of travel is up. Buildings appear as flat footprints on the default layer to keep
streets visible. **Face north** puts north at the top. While following, either choice preserves
the zoom, sheet position, route and stops. Tap the chevron beside the next stop to show or hide
the tabs without pausing the camera. **Layers** remains available with the sheet collapsed.

**Full route** in the top right fits the active route, including a temporary reroute, and pauses
the camera. Panning or manually rotating the map also pauses it. Location updates continue.
While paused, **Face north** turns a rotated map in place without resuming follow mode.
**Recenter** appears in the map controls only while paused. Tap it to resume the previous
follow mode on the same watch. These controls never request new directions.

Runs and rides with saved turns start in **Face ahead** unless reduced motion is enabled. In this view
a 3D runner or cyclist follows your measured location, including on a detour. Walking and reduced motion
use an arrow. Heading comes from GPS course or successive fixes far enough apart to exceed
the reported uncertainty. Below 0.6 m/s or with accuracy worse than 25 m, a dot marks your
position and the camera holds its last bearing. No compass permission is needed.
While following a walk, run, ride or accepted reroute, a reliable match highlights the next stretch.
The highlight tapers into the line. White chevrons move forward only along it to show route direction
independently of your speed. They stay still with reduced motion. The usual line returns if you
pan, tap **Full route**, stop following, go off route or lose a reliable match.

### Street previews

For a walking, running or cycling day, set `"links": { "approach": true }` to offer Street View near
the next stop. Maps with a `photos` file also enable stop previews. Set `links.approach` to `false`
to suppress all approach previews and thumbnail requests during a watch. Place cards keep their usual behavior.

For a hard-to-spot entrance or junction, put a short `street_view` name on a note. This adds an approach
without changing the itinerary or the stop count. A coordinate alone can offer an external link. A point
reference can also use its saved Panoramax photo. For example, a note on an existing point could be

```json
{ "at": { "layer": "sights", "id": "passage" }, "text": "Walk your bike", "street_view": "East entrance" }
```

**Follow me** shows one street preview at a time, within 60 m along a walk or run, or 100 m along a ride.
It needs a reliable route match, a fix within 20 m of the line and reported accuracy of 20 m or better.
Ambiguous landmarks, detours, stale fixes and browsing away from the dot hide the cue.
**×** dismisses that landmark for the current watch. Tap a thumbnail to open the viewer. Close it or
press Escape to resume. The watch stays active until stopped. The photo date and camera distance
refer to the saved landmark. Check current signs on the ground.

Use `uw photos <site> --layer sights` for precomputed metadata. The map only previews a credited, dated
image within the search radius and 40 m of the landmark, taken on the approach within 10 m of the route.
A flat photo must face the target. A panorama must have a known camera heading and target angle.
The viewer opens facing the landmark. Only Panoramax hosts listed in `engine/street-preview.mjs` are eligible
for background thumbnails. Selecting **Follow me** loads those thumbnails in plan order, independently of
GPS updates. Full images load on tap. With `photos.viewer` set to `link`, the approach skips embedded photos.

A suitable Panoramax photo takes priority. Otherwise, a point with an [in-app scene](#in-app-street-view)
offers **Open Street View near …**. Google loads the saved scene only when tapped. The watch stays active.

The default **Street View ↗** link opens a saved viewpoint or a point 12 m before the target
on the saved route, aimed toward it. Existing `links.show` and layer restrictions apply. Google chooses
its nearest available panorama, which may be on another street. After a reroute only saved stop links
remain eligible. No GPS-derived viewpoint or heading goes into a street link.

### Updating the route

**Reroute** and **Stop following** stay in the sheet during tracking. With a fresh fix, tap
**Reroute**, choose the next stop or finish, then press **Update route**. A confirmed request uses
the walking or cycling profile and preserves the later stops in order. When starting mid-route or beside a stop makes progress
unclear, the map asks you to choose the next stop and can still warn about a detour.
The browser sends the current fix, selected stop, remaining
stops and endpoint to [routing.openstreetmap.de](https://routing.openstreetmap.de/about.html).
The provider logs requests. No routing request runs on drift or a new GPS fix alone. Stops with
ambiguous or missing pins may prevent rerouting. The new line and any replacement turns last
for this watch only. If new steps are unavailable, old turns are cleared.
If the lookup fails, the current line stays visible. Shared plans keep their saved geometry and times.
The URL and default presenter view omit the camera during tracking or while centered on a location fix.
When hosted in Studio, Share gives the place name because the viewer URL is private.

On a walking loop, **Walk there** and **Street View ↗** open the selected point externally.
Existing link settings still apply. **Preview walk** animates the route for the current focus.
It uses the feature that starts at or is marked `for` the base when a layer holds multiple walks.
Set `animate: false` on a route layer to hide its preview. For older trips without a `route`,
a unique walking loop through all the day's stops in order is shown automatically.
Use `uw validate` and `uw set <site> plan:day1 --route <layer>` to save the link explicitly.

## notes, votes, attribution, custom

- `notes[]`: `{ "at": { "layer": "hotels", "id": "regent" } | [lng, lat], "emoji": "🌙", "text": "Quiet after 22:00 (est.)", "time": [21, 24] }`.
  Small speech bubbles (2 lines, ~50 characters; tap to read the rest); hidden below z13.5. They flip to the
  left near the button column and shrink to their emoji when they would collide. `at` coordinates must come from a script.
- `asked[]`: `{ "name": "Wawel Castle", "at": "<ISO time>" }`, written by `uw new --asked "<place>, …"` (always given;
  `--asked ""` when the message names none): the places the person's message names by their own name (never an area
  it names, nor a kind, nor the map's own city, a trip's or a page's: a name that is one of the map's stops is
  dropped, by `uw new` against `--expect` and by `uw add-point` and `uw station` once they pin that stop, and said; a
  stop of that name counts as that place; a list that holds another such name is made again at once, the same
  `uw new` with `--asked` without it, while the map has nothing on it). Names compare with case and accents folded ("Gdansk" is "Gdańsk"). `uw validate` fails while one is
  neither on the map (a pin of any layer by one of its names: either name holds the other's words, "Wawel Castle" and
  "Wawel Royal Castle") nor in `missing[]`, naming the `uw add-point` to run. In the turn that wrote it, a mark
  `"asked": true` goes only on one of them (`uw add-point` and `uw set` drop it from another place, and say so); a
  place the person names in a later turn, marked so, joins the list.
- `missing[]`: `{ "name": "Lore Hotel", "layer": "hotels", "tried": ["OpenStreetMap search (Photon)", "Taiwan lodging registers (…)"] }`.
  Places the user asked for that are not on the map yet: one "Not found yet: …" line in the sheet header (tap for
  what was searched). `add-point` adds an entry on a refusal and removes it once the place is pinned: under its id, a
  name or the query it was looked up by, or, when its lookup found a square, a park or a quarter under another name
  and the entry names that place, not one inside it (`"place"`: its OpenStreetMap object, names, point and outline),
  as that place; it lists none for a place a pin
  already is. A place has one entry: one looked up again under another id or wording ("<name> <city>") is kept on the
  first (`"also"`), and on a trip of two stops or more a place named with one stop's name is never another stop's
  place of that name (nor a stop's own place one of that name in a day trip's town, named after a comma). validate warns while any remain (ask the user for their addresses), and fails an entry beside its own
  pin. Optional `hint` replaces "Send its street address to add it."
- `votes`: `{ "<featureId>": { "up": ["Kim"], "down": [] } }`: chips on cards and list rows (write them from chat).
  Each viewer's own 👍/👎 is kept in their browser and merged in. On ordinary trips, **Pick** and **Nope**
  are limited to decision options and the compared layer. Set `"votes": {}` to enable voting on the trip.
  Saved votes leave ordinary pins and lists unchanged until voting is enabled again. Hiking plans omit voting.
- `attribution`: extra credit strings (HTML allowed), shown in the map credits and Layers.
- `custom`: path of an ES module whose default export receives the `uw` API (below). Errors show a toast, the map keeps working.
  It runs before a shared link's selection is applied, so cards show what it adds.
- `css`: path of a stylesheet loaded after `engine.css` (chrome tweaks; `.uw-…` classes).

## theme

The chrome's look (sheet, side panel, buttons, chips, tabs, cards, toasts, verdict strip, compare) and the colours
the engine draws itself (letter pins, default layer colours, routes, the walk trail, the basemap at night).
Explicit layer colours and `style.json` stay unchanged. `basemap.theme` still sets the map's day or night look.

- `"instafy"` (default, also when the key is missing): the same look as Instafy's plain pages (the
  `instafy bind init --starter …` pages share these colours, corners and dark mode). Paper white and ink, warm slate
  greys, blue `#0066AC` (dark `#2A72C6`) only for the one filled button, links and focus; the chosen tab or lens is a
  neutral fill with a check, not blue; 8 px buttons (never pills), 12 px inputs and boxes, 16 px panels; "est." and
  sources are quiet grey captions; charcoal dark mode and a charcoal night map.
- `"neutral"`: the engine's look before themes (indigo accent, navy night). Use it to keep an older site exactly as it was.
- An object: `{ "base": "neutral", "accent": "#e11d48", "accent-fill": "#e11d48", "radius-btn": "12px",
  "dark": { "accent": "#fb7185" } }`. `base` picks the preset to start from (default `instafy`); other keys are tokens
  (`"accent"` = `--uw-accent`) that apply in every look; `"light": { … }` applies in light mode only, `"dark": { … }`
  in dark mode only. Dark mode is Studio's theme when the map is open in Studio, else the phone's setting; the time
  slider's night map does not switch the panels. Values are one CSS value each (validate rejects `; { } < >`).

Main tokens (all `--uw-*`; engine.css lists every one with both presets' values):

| token | what |
| --- | --- |
| `bg`, `bg-solid`, `card`, `map-bg`, `panel-border` | sheet / panel surface, solid surface, buttons on the map, page behind the map, panel edge |
| `fg`, `fg2`, `muted`, `line`, `line2`, `chip`, `press` | text, body text on buttons and badges, secondary text, dividers, subtle fills, pressed rows |
| `accent`, `accent-fill`, `on-accent`, `accent-hover`, `accent-soft`, `accent-ink`, `link`, `focus`, `focus-input` | `accent`: switches, checkboxes, the ripple; `accent-fill`: the filled button and its text (`on-accent`); text links; the focus ring and the input focus ring |
| `btn-bg`, `btn-fg`, `btn-ring`, `sel-bg`, `sel-fg`, `sel-ring` | secondary buttons; the selected lens, toggled button and best compare cell |
| `tab-on-bg`, `tab-on-fg`, `tab-on-shadow`, `tabs-fill`, `tab-bar`, `tab-radius`, `tab-inset` | the tab group (instafy: a segmented control, the selected tab raised; neutral: an underline) |
| `check`, `cross`, `good`, `est-bg`, `est-fg`, `up-*`, `down-*`, `stale` | ✓ / ✗ marks, best value, "est." basis (neutral preset), vote chips |
| `letter-a` … `letter-e`, `cat-1` … `cat-6`, `palette`, `walk`, `walk-night`, `me` | option letters, Adjust criteria colours, default layer colours, walk ink ("Preview walk" trail, `"color": "walk"`) by day / at night, your location |
| `route`, `route-night` | `"color": "route"` by day and at night (Instafy `#7044cc` and `#9365ef`) |
| `trail-selected`, `trail-muted`, `trail-preview` and their `-night` variants | Outdoor section, surrounding trails and preview while a section is open. The elevation chart and line sample use the same selected color as the map. Closing the section restores waymark colors. Set these drawn tokens at the top level of `theme`. |
| `area-quiet`, `area-lively`, `area-green`, `area-amenities` (+ `-day` / `-night` variants of quiet / lively), `heat-pt` | named-area fills by lens, heat dots |
| `time-ramp`, `vibe`, `vibe-ramp`, `score` | time slider gradient, calm ↔ lively colours |
| `night-bg`, `night-land`, `night-water`, … `night-sky`, `day-sky`, `dusk`, `dusk-water`, `night-water-mix` | the basemap at night / dusk (`night-water-mix` 0-1: how far water moves to `night-water`; instafy 0.98) |
| `radius-sheet`, `radius-panel`, `radius-box`, `radius-btn`, `radius-input` | corner radii |
| `shadow`, `shadow-sheet`, `shadow-fab`, `shadow-thumb`, `toast-bg`, `toast-fg`, `overlay`, `scrim`, `font` | elevation, toasts, dialog scrim, photo captions, font stack |

Keep semantic colours distinct (letters, ✓ / ✗, basis chips, the time ramp) and text at WCAG AA contrast (4.5:1) on
both the light and dark surfaces. Where an override goes (the presets use zero-specificity selectors, so any site
rule wins over them):

- Chrome tokens (surfaces, text, accent, chips, tabs, toasts): `"theme"` keys (above), or a site's `"css"` file on
  `.uw-root { --uw-accent: … }`. For dark mode use the presets' two selectors, so Studio's theme wins over the phone's:
  `@media (prefers-color-scheme: dark) { html:not([data-uw-host-theme="light"]) .uw-root { … } }` and
  `html[data-uw-host-theme="dark"] .uw-root { … }`. Restyle only when the person asks; the default matches their
  other Instafy pages.
- Drawn tokens (`letter-*`, `cat-*`, `palette`, `walk`, `walk-night`, `route`, `route-night`, `area-*`, `heat-pt`, `night-*`, `dusk*`,
  `day-sky`): the engine reads them once from `<html>` at load, before the `"css"` file arrives. Set them as top-level
  keys of `"theme"` (validate warns when they sit inside `light` / `dark`, which the engine would read only in the
  mode the page opened in), or in `:root { … }` in index.html's own `<style>`.

`<html data-uw-theme="neutral">` in index.html works too when the config has no `theme`.

## Runtime: URL, API, events

**URL hash** (kept live, shareable): `t` hour, `v` vibe, `s=layer:id` selection, `p=lng,lat` dropped pin,
`off=`/`on=` layers toggled from their default, `d` plan day (1-based), `@=lng,lat,zoom[,bearing,pitch]` camera,
`l` lens, `w=key:3,key:1` user weights, `bind=1` force intent buttons (tests).

**`uw` API** (custom.js and `window.uw`): `map` (MapLibre), `config`, `state`, `on(evt, fn)` (returns an unsubscribe),
`off`, `emit`, `select(layer, id, { fly, card })`, `clearSelection()`, `flyTo(target)` (`[lng,lat]`, bbox, or
`{layer,id}`), `setTime(h)`, `setVibe(v)`, `setDay(i)`, `setLayerVisible(id, bool)`, `set3d(bool)`, `walk(layer, id)`,
`dropPin([lng,lat])`, `addLayer(def)` (same shape as a config layer; `data` may be an object), `getFeatures(layer)`,
`getLayer(layer)`, `random(layer)`, `setFilter(layer, fn | null)` (show only features where `fn(feature)` is true;
updates map, Places, Compare and cards), `refresh()` (re-render panels after you changed feature properties),
`ui.toast(text, ms)` (a leading emoji is dropped), `ui.addButton({ id, label, title, onClick, adjust })` (`adjust: "Fly
the loop"`: on a question map the button lives in Adjust under that word, not on the map),
`ui.openSheet('places'|'plan'|'layers'|'compare'|'card')`, `ui.snap('peek'|'half'|'full')`, `util`.
v0.2: `question` (resolved), `rank()` → `[{ref, letter, score, g}]`, `setLens(id|null)`, `setWeights({key: w})`,
`intent(name, params, {ref, ui})` (throws for undeclared names; resolves to the intent id), `ingest(hostMessage)`,
`records(ref?)`, `pending()` (this viewer's and other viewers' jobs), `links(layer, id)`, `signal()` (the clutter
report `snapshot --signal` reads), `registerLayer(mapLayerId, 'option'|'support'|'context')` (a layer custom.js drew
itself counts in `signal()` like the engine's own tiers), `locate({ watch, onFix(pos, info), onError(kind, { message }) })`
→ an id or null (moves the "me" dot; the first fix flies there; inside a host whose layout says `caps.location: "host"`,
such as Instafy Studio, it asks the host, else the browser) and `stopLocating(id)`. The position only reaches these
callbacks: never put it in an intent or event (the person sees in Studio which sites got it, not where it went). Toasts sit just above the sheet on phones and go away at
the first touch on the map.

**Events**: `ready {title}`, `select {layer,id,name,feature}`, `clear`, `pick`/`nope {layer,id,name,on}`,
`pin {lngLat,name,cell,score}`, `time {hour,label}`, `vibe {vibe,label}`, `layer {layer,id,name,visible}`,
`day {index,day,title}`, `3d {on}`, `look {look}` (`day`/`dusk`/`night`; also `uw.state.look`); v0.2: `lens {id}`,
`weights {weights}`, `intent {id,name,params,ref,ui}`, `ack {id,status}`, `results {id,count,refs}`, `done {id, summary}`,
`error {id,code}`, `link {layer,id,kind,url}`, `photo {layer,id,photo_id,action}`, `verdict {lines}`. Each is also sent as a `uw:event` window event and, inside an iframe, as
`parent.postMessage({ source: 'instafy-map', v: 1, type, payload, title }, '*')` (without `feature`).

`window.__uwReady` turns `true` once the map is idle with all layers, and `<html data-instafy-ready>` turns from
`"false"` to `"true"` with it (Instafy's preview card takes its picture then; a host frame that was told "ready" in
the map's layout-ack keeps saying it is opening the map until the `ready` event). A map that cannot draw (settings or
a style that do not load, a start that breaks) shows why and sends `ready` at once; both marks stay as they were, so
the card keeps its picture. `window.__uwErrors` lists problems.

### Group location in an embedded map

The optional `shared-location` capability in `layout-ack.supports` advertises
`activities`, an array of `{id, label}` entries for `walk`, `run`, `hike`, `bike`, `drive`,
`ski` and `snowboard`. A new acknowledgement can suggest a different first entry
when the active route loads or changes. The active route's mode takes priority
over the optional top-level `defaultActivity`. For free movement at a ski resort,
use `"defaultActivity": "ski"`. Without either suggestion the default is `walk`.
Respect the viewer's explicit selection. On an otherwise empty free-roam map,
this setting keeps the panel to the title and group controls. A custom map
without a default also collapses its empty prompt while a group is visible.
Requested places, other tabs and pin details still appear normally.
The host controls consent, membership, location access and ending a session.
Use only a trusted map site. Its scripts can see the positions sent to the frame.

On a phone in landscape, the first fresh location you share folds an untouched
plan below the title and group controls. Tap the title or chevron to show or
hide the plan. Later location updates leave your choice in place.

After the layout handshake, the parent can send a full snapshot by `postMessage`
to the map's exact origin while the viewer is joined and the map is visible.

```json
{
  "source": "instafy-host", "v": 1, "type": "shared-location",
  "payload": {
    "selfId": "viewer",
    "lastSeenIds": [],
    "positions": [
      { "id": "peer", "name": "Jo", "latitude": 47.26, "longitude": 11.39,
        "accuracy": 6, "heading": 45, "activity": "bike", "ageMs": 300 }
    ]
  }
}
```

Use opaque IDs. Include the viewer's fix only when sharing. Send at most nine
positions. Accuracy is in metres, optional heading is degrees clockwise from north,
and `ageMs` is the current age of each reading on every send. Omit withdrawn
members immediately. Send an empty array when leaving or hiding. The map rejects
untrusted messages and clears hidden frames. It independently ages readings at four
seconds and drops them at eight, including time spent loading the optional renderer.
Group fixes stay out of map layers, links, stored records and presenter views.
The host should also prevent preview capture while sharing.

The camera and avatars move between confirmed positions and stop at the latest
reading. For regular one-second readings, each step can absorb up to 100 ms of
delivery jitter without changing when a fix goes stale. On a straight stretch,
the camera and rider keep their usual pace for the first second. If the next
update is late, they slow to a stop together over the last part of the step.
A correction to accuracy or heading at the same point does not restart the
step. Small changes in the
reported gap between two bikes leave the zoom steady. When two figures would
overlap, the selected person stays visible and a
line connects the other person's label to their position. The figures separate
again once there is room to keep both visible through a slight turn.
Reduced motion shows new positions directly. Two flat pins separate as soon as
their tap targets clear each other.

For peers in the frame, include `lastSeenIds: []` to indicate support for expired
positions. When a peer's position expires while sharing, omit their fix and list
their previously visible alias in `lastSeenIds`. Even a private viewer with no
positions can then keep a label. At eight seconds the map discards the position,
course and route match. Only a name, activity portrait and elapsed time remain
visible. Refresh the list with each snapshot. Its entries expire after eight
seconds without confirmation. Omit a paused or departed peer from both arrays
immediately. A complete clear has neither positions nor last-seen entries.

When an active sharer's device reports it is offline, send `positions: []`
with `reconnecting: true` immediately. For a transient request failure while
the device still reports it is online, Studio allows up to 3.5 seconds for
recovery before sending this empty snapshot. The map keeps aging its existing
positions during that time. Retries never extend the grace period.

The empty snapshot clears all fixes and labels. Keep `selfId` and member aliases
stable within the session. For someone sharing, keep the flag on peer-only
snapshots until their next accepted upload. For someone watching privately,
mark the gap and clear the flag on the first successful read in the same session.
During recovery the map remembers the camera choice
in memory using only the viewer and selected person's aliases. It resumes following
that person (including **You**) on an unmarked snapshot with a position less than
four seconds old. If another fresh position arrives first, the map waits up to eight
seconds for the selected person before fitting the group. For a peer previously
confirmed by a roster-aware host, a new marked outage restarts that wait on
the next successful recovery. A continuing `lastSeenIds` entry keeps the selection
without restoring a cleared label or marker. Omitting the peer from both arrays
on a confirmed roster update cancels the wait. Moving the camera,
choosing another view or starting guidance cancels the pending choice.
Send an empty array without the flag on pause, denial, leave, session replacement
or hiding to cancel the choice before reusing aliases.

## Layout rules (for custom.js)

Engine-made MapLibre ids: a layer `hotels` becomes `uw-hotels` (+ `-casing`, `-cluster`, `-fill`, `-line`,
`-arrows`, `-badges`, `-stops`, `-pts`). Ids starting `uw--` are engine internals. Phones get a bottom sheet
(peek / half / full; peek shows the header, sliders and tab bar); screens ≥ 900 px wide and landscape phones get
a left panel (380 px; 300 px on short landscape phones). Custom buttons join the right-edge column (44 px, emoji or
short text labels). The camera keeps the map's own padding at 0: never pass `padding` to camera calls; `uw.flyTo`
centres targets in the visible part of the map itself.
