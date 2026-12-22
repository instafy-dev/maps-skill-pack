# A bike ride with a stop

A local ride needs a cycling line and a day in Plan. No dates, lodging, train legs or hotel comparison needed.
For a loop, start and finish at the requested landmark, or pick a central starting point and say so.
List only named stops in `--asked`. A river followed along the way is scenery unless asked for as a stop.
Open one preview immediately after `uw new` (SKILL.md step 3), from the space directory.

1. Choose a real destination, such as a riverside bridge or park. For coffee, look up an actual café near the ride,
   read its own page, check the address and pin the café itself. Prefer `uw cite <url> --grep "…"` for
   hours and address. Use the actual site, never guess a domain. A local tourism or business directory can
   verify a stylized name. For a translated bridge name set the verified English name with `name_en`. Use a short stop length from the request or clearly
   mark it as suggested. Don't claim it will be open on an unspecified date.
2. Pin the start and visits with `uw add-point` by name and city. Check matches, especially stations, bridges,
   branches and city names. Use `--query` or `--osm`, never both.
   Check the station entrance or forecourt is on the intended side of the tracks. Check local cycling
   restrictions near pedestrian areas, especially old towns, and say where to dismount if applicable.
   Give the start its own layer (base) and the stops a points layer (sights).
   For a dated trip with named visits, `uw itinerary --help` can do the lookups and first plan in one command.
3. For an empty plan or an edited loop, pass all the visits in their intended order. Use the actual ids.
   Keep `--note` under 120 characters.

```sh
uw route <site> --day 1 --mode bike --from base:start --via sights:river --via sights:cafe --name "River loop" --text "Ride to the river and stop for coffee on the return." --note "Allow 30 minutes at the café."
```

This creates the day, routes through both visits, and links the line. An existing day with visits in the right
order needs only `uw route <site> --day 1 --mode bike`. On failure keep the pins, explain the missing route and
never substitute a walking, driving or straight line. Check whether OSRM snapped the points to the right bank.
Only describe a section as a cycle path if you checked it. Never infer elevation, traffic or access from distance.

On a multi-stop bike loop, `uw validate` warns when the line immediately retraces at least 250 m.
Check both ends of a planned crossing in **Preview ride**. A bridge pin can turn the route back
midway across. If that happens, add a verified stop on the far bank and reroute with the full
`--via` list. Keep deliberate out-and-back sections.

Check **Preview ride** without GPS. Jump to the café, check the approach and return leg,
and switch between **2D** and **3D**. The player clock shows preview time. Use the route's
`duration_min` for the cycling estimate. The player and **Follow me** share saved turns.
Older lines can play without instructions. Rebuild an existing loop with `uw route <site> --day 1`
to request turns. Never infer a maneuver from a bend or promise background guidance.
See [Ride preview and guidance](config.md#ride-preview-and-guidance).

For a requested cycling network or a section shared from the map, follow the [Outdoor guide](outdoor.md).
Once the ride is visible and fitted, use `uw outdoor <site> --mode cycling` to add the network.
Keep the planned ride and stops visible while checking the section.

If the rider wants street views, set `links.approach` to `true` in the map config. Use
`uw photos <site> --layer sights` for optional Panoramax imagery. For a confusing junction, add a
short `street_view` label to a note at a verified entrance. Check the date, side of the street and
camera direction. Exclude old construction views from guidance. Describe a dated historical view
as such. A point with a [shared Street View scene](config.md#in-app-street-view) can open it in the app
when no eligible Panoramax photo is available. The scene is fixed to the point. Loading it requires a tap.
See [Street previews](config.md#street-previews).

4. Add sources with `uw set`, then `uw fit` and `uw validate <site> --signal`. Show the usable route first.
   By default, look for [stop photos and reviews](config.md#place-photos-and-reviews) for the actual café first,
   then the main sights. Use `uw gallery <site> --query "Place name and city"` even if the rider never mentions photos.
   Save the café's verified photo page as `gallery_url` for when images are unavailable. Skip photo
   research and links if the rider opts out. Street previews are separate.
   Keep the route available during research. Revalidate any edits and check the preview.
   Reply with the start, ordered visits and return, estimated cycling minutes and distance from the bike route.
   Add the coffee break separately. Give a total only when the time spent at each stop is known or stated.
5. For a follow-up keep the same map. To change one stop, pin its replacement with a distinct id and rerun the same day's
   `uw route` with the full revised --via list, --text and --note. It reuses that day's layer and mode.
   Keep the other days untouched. Do not remove a named place unless the user requested its removal.
   Read back the new stop name, source and distance before answering. A timing question needs no changes to the site.
