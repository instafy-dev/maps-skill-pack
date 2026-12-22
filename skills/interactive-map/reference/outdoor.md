# Outdoor layers on a hike or ride

Use **Layers → Outdoor** for paths, peaks, shaded relief and labelled contours on a plan with the default vector basemap. **Contours** can be hidden separately. **3D view** tilts the terrain. These controls need no route import.

On compact, flat maps, contours can reuse the elevation tiles for shaded relief. Shading is slightly softer at overview zooms. The 3D terrain mesh, profile sampling and contour intervals keep their original detail. Wide or tilted views use a bounded contour grid to limit downloads. If tiles are missing, the map leaves gaps and waits 30 seconds before retrying the same grid on movement. Switching **Contours** off and back on retries immediately.

## Add marked routes on request

For “show the marked trails around this hike”, a cycling network or a Mapy-style overlay, show the usable [hike](hikes.md) or [ride](rides.md) first. Work on the same site. Run one of these from the project directory using the actual site path.

```sh
uw outdoor sites/outdoors --mode hiking
```

```sh
uw outdoor sites/ride --mode cycling
```

Each command saves a local OpenStreetMap snapshot with both networks and outdoor places where available. Mode picks the initial overlay. Use **Hiking** and **Cycling** independently to compare them without another lookup.

- The command queries Overpass using saved map bounds plus 2 km. If the bounds reveal a private location, use a local extract or a public area instead. For a smaller area use `--bbox west,south,east,north` from a public lookup. Limits are 300 km², 1° longitude and 0.6° latitude.
- If Overpass is busy, keep the map and report the gap. With an existing extract, add `--file trails/overpass.json` to the same command. Use a relative project path outside the served site. Supply [Overpass JSON](data-sources.md#outdoor-extracts) up to 32 MB. A failed lookup or empty result leaves the previous snapshot intact.
- Check the returned counts for the requested network. Run `uw validate <site> --signal` and inspect the preview (SKILL.md step 9).

The active route stays purple. Hiking routes are solid and cycling routes dashed. International and national routes stand out when zoomed out. Names, numbers and colours depend on mapped tags. Routes without a usable colour get a default. Check actual waymarks separately. Zoom in for huts, viewpoints, shelters and springs. Panning outside the saved area won't fetch more routes.

## From a tap to a follow-up

On desktop, hover over a line to trace the section that a click will open. The label shows its name, number when available and a count of other choices there. Tap or click to open the section.

The open section appears in orange with a matching line sample beside its distance. Its estimated elevation profile uses the same colour when terrain tiles load. Hiking stays solid and cycling stays dashed. The purple trip line narrows so both lines remain visible on shared paths.

Other trails turn grey while a section is open. Under **Also here**, hover over a route or focus it with the keyboard to trace it in a stronger shade of grey before switching. On a planned line, one alternative appears directly below the route controls. When several routes overlap, expand **other routes here** to see them. **Back to route** restores the mapped trail colours.

**Save to plan** bookmarks an idea on this device. Choose **Back to route**, then **Saved ideas** to reopen it. Saving leaves the route unchanged. **Add to chat** drafts a reference, or use **Copy for chat** and paste it into a request.

For “Can we include this?” with a reference like `Ridge (map · hiking r21 · section 1)`, inspect the saved site **before** refreshing. Use the actual ID, including its prefix (`r` relation, `n` node, `w` way).

```sh
uw outdoor sites/outdoors --inspect r21 --json
```

Read the name and `source_url` from the saved data. For a route, match the section number and metres. Compare the mapped start and end coordinates with the requested detour. The snapshot can clip either end at its boundary, so verify suitable entry and exit points independently. Sections can change after a refresh. If the reference no longer matches, ask which visible section they mean. Answer questions without editing. Local lengths can cover a fragment of a long-distance trail. Never bridge gaps or infer access, difficulty, conditions, hut hours or drinking water safety from the overlay.

- **Hike** — Check a current guide, trail access and closures. Verify the complete track, permission to reuse it and connections to the requested stops. Update the guide list and rerun `uw hikes` on the hiking site, preserving other choices. Keep any existing ride on its own map. If verification fails, keep the existing hike.
- **Ride** — Check cycling access and verify entry and exit points. Pin them with `uw add-point`, then rerun `uw route` for that day with `--mode bike` and the full ordered visits, including the coffee stop. Compare the result with the selected section. Say where it differs.

After edits validate and check the preview again. Refresh the snapshot only for a changed area or a requested update. Cite OpenStreetMap and the guide separately.
