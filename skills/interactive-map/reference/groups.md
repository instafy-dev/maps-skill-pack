# Group outings

Use the same map for the group. A request to meet somewhere provides a destination.
Only people who opt in through a compatible host can share live positions. Never
start sharing for them, request their GPS in site code, put a person's location
in chat or saved files, or claim a session or invitation already exists.
Use SKILL.md step 3 to open the preview. `--shared-location` advertises the
control before the map loads. It never grants location access. If an older
CLI rejects that option as unknown, retry without that option only.

## Running

For a solo or group run, use a single day with a pedestrian route. Pin a real
starting point and verified intermediate stops by name. Check pedestrian access,
crossings and which bank of a river the route uses. For a loop with two stops,
substitute their actual refs and the runner's requested pace.

```sh
uw route <site> --day 1 --mode run --pace 5:30 --from base:start --via sights:river --via sights:park --name "River run"
```

Omit `--pace` if unspecified and report the assumed 6:00/km on new runs.
Report the routed distance and estimated moving time, with breaks separately.
Adjust verified stops if the length misses the target. Check the return leg in
**Preview run**. Rerunning `uw route <site> --day 1` keeps the loop's pace.
Use `--pace 5:30` or `--pace 5.5` to change it to 5 min 30 s per kilometre.
For a running group without a route use top-level `"defaultActivity": "run"`.

## Meeting at one place

“Let’s meet at Unbound Coffee” means one café pin. Resolve the city from context
and check the exact branch and entrance against the café's own page. Pin it once,
with its source. Use the existing map when one is open. Otherwise follow SKILL.md
steps 2–3 and use the actual place in `--asked`. If no starts or modes were given,
show the meeting point. A group can also use a map without a planned route.

For “I’ll walk from the station, they’ll cycle from the bridge”, pin the two public
starts and route independently to the same café. Use the verified IDs in both
commands. Example with layers named `starts` and `places` and destination ID `cafe`:

```sh
uw route <site> --layer walk --mode foot --from starts:station --to places:cafe --name Walk
uw route <site> --layer ride --mode bike --from starts:bridge --to places:cafe --name Bike
```

Check where each line ends. If a legal route stops short, explain the final approach.
Keep the shared pin at the actual meeting point. Never draw a straight shortcut.
Use [named route alternatives](config.md#plan) in `map.config.json`. Set `plan.kind`
to `"routes"`, give each entry its own `route` layer and `focus` start ref, and finish
both item lists with the same café ref. Label the choices **Walk** and **Bike**.
A running or driving option uses another layer and `--mode run` or `--mode car`. Each person can choose
independently. Sharing an activity suggests the matching route until the viewer
makes an explicit choice on the map. Give estimates separately by mode.

## One outing together

- For one cycling route, follow [A bike ride with a stop](rides.md). Save a single
  line and its visits. Each participant can follow another rider or fit the group.
- For a group hike use [Hikes](hikes.md) and a verified track. Keep published hiking
  alternatives as `plan.kind: "hikes"`. Do not replace a mountain track with street routing.
- For a ski resort, map verified meeting points such as a named lift station or lodge.
  Use the resort's official trail map for piste information. A map with no day plan
  supports free movement, with Skiing and Snowboarding available in a compatible host.
  Set `"defaultActivity": "ski"` at the top level of `map.config.json`, or use
  `"snowboard"` for a snowboarding outing. Each person can choose their own activity.
  Avoid inferring ski routes, piste status or safe terrain from reported positions.

After edits run `uw fit <site>`, `uw validate <site> --signal` and SKILL.md step 9.
Report the place, access details and any missing routes. On follow-ups keep the
map and unchanged routes. If the meeting point changes, update every alternative.
Location sharing is separate from route guidance and works only in the foreground.
