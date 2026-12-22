# Hiking suggestions

Use this for one hike or a choice of nearby trails, including “something easier”, “can we stop for coffee?” and “a two-hour walk from town”. A hike is a continuous path. Each choice gets its own track, start, profile and sources.

## Find real options

1. Use the existing hiking surface on follow-ups. For a new shortlist follow SKILL.md steps 2–3. Work from the user's public starting area. Keep an existing trip or ride intact.
2. Start with regional tourism or trail association guides that publish the actual route and allow the intended use. Read the guide and verify access, the full return distance and time, climbing, grade and seasonal suitability. Check for closures and weather separately. Link the latest information and say what remains unknown. Never infer that a trail is open or safe from a line on a map.
3. For more leads, run `uw hikes <site> --near <lng,lat> --radius 4000 --json` with the result of `uw geocode`. This asks OpenStreetMap for named walks passing nearby. Long-distance routes may start far away. A busy service (exit 4) or no results means continue with the local guides. This lookup leaves the map unchanged.
4. Save the original GPX or GeoJSON and an array of 1–20 researched candidates in a project folder such as `trails/` **outside** the served site. Use a track from the guide or one the user supplied. Check permission before sharing. Only geometry and selected guide facts, stops and credits appear in the map. A private track can still identify a person. Keep it private.
5. Preselect candidates for the user's needs, such as accessible transit, an open café, a loop, season or technical demands. Allow for breaks and access time separately. Leave unverified claims out. If no suitable track is available, offer sourced links with the limitation. Never join pins with straight lines, invent a profile or substitute a street route.

## Build the map

Example shape of `trails/guides.json` with illustrative values. Use the publisher's actual facts, URL, track and waypoint names.

```json
[
  {
    "title": "Forest loop",
    "start": "Village square",
    "source": "Trail association",
    "source_url": "https://example.org/forest-loop",
    "track": "forest.gpx",
    "distance_km": 5.2,
    "duration_min": 100,
    "ascent_m": 180,
    "difficulty": "easy",
    "text": "Through the spruce forest to the hut and back by the stream.",
    "access": "Start at the bus stop in the square.",
    "note": "Check the hut's hours. Allow 20 minutes for a coffee break.",
    "weather_url": "https://example.org/forecast",
    "status_url": "https://example.org/trail-status",
    "stops": [
      {
        "waypoint": "forest_hut",
        "name": "Forest hut",
        "kind": "cafe",
        "source": "Hut operator",
        "source_url": "https://example.org/hut",
        "note": "Check opening times with the hut."
      }
    ]
  }
]
```

- Required fields are title, start, source, source_url, track, duration_min (walking minutes), ascent_m (total climb, metres) and difficulty (easy, moderate, hard or unknown). Preserve any local technical rating in the note. Use unknown if grades are unclear. Supply the published distance in km when known, otherwise the importer measures the track. Use `finish` for a different endpoint.
- Use HTTPS links and track paths relative to the guide file, within its folder. A GPX needs track points. For multiple segments, inspect the guide and set `segment` to the 1-based number of a complete, continuous trail. GeoJSON accepts a single LineString. Gaps over 300 m, invalid coordinates and large differences from the guide distance stop the import. The profile uses recorded elevations when present throughout.
- Keep text to 140 characters and notes and access to 120 each. Optional stops must match unique named GPX waypoints in walking order within 60 m of a track point. When asked for coffee, verify the venue itself. After showing the route, follow [place photos](config.md#place-photos-and-reviews) and attach a credited `gallery` or `gallery_url` to the stop in the guides file. Rebuild to show the photos.

```sh
uw hikes sites/outdoors --file trails/guides.json --minutes 120
uw validate sites/outdoors --signal
```

The first three matches appear as alternatives. The map fits the selected trail automatically. Skip trip planning, question scoring and fit. Run step 9 and inspect the map. Lead the reply with the best match and why, walking time, climb, travel to the start, break allowance and what to check before leaving. Cite the guide and any venue.

For marked trails or outdoor places around the hike, follow the [Outdoor guide](outdoor.md)
after showing the shortlist. Use `uw outdoor <site> --mode hiking`. The same guide explains
how to check a section shared from the map before changing a hike.

## Follow-ups

`--minutes` ranks by closeness to a target. `--max-minutes`, `--max-ascent` (metres) and `--difficulty` (exact grade) are firm filters. For “only easy walks under two hours including 20 minutes for coffee”, allow less than 100 walking minutes. Verify the coffee stops first.

```sh
uw hikes sites/outdoors --file trails/guides.json --max-minutes 99 --difficulty easy
uw validate sites/outdoors --signal
```

Reuse the site and guide file. Update that file for changed preferences or facts. Match references such as “Hike 2” to the current visible title before reordering. No match leaves the last map intact. Explain the constraint and offer the nearest verified alternative. For a question about the current trail, answer without rebuilding.

**Layers → Outdoor** highlights mapped paths, peaks and relief. **Preview hike** plays the saved track. **Follow me** can show remaining distance after a continuous GPS match from the start and flag a deviation. It cannot verify current access, give turn instructions or calculate a detour.
