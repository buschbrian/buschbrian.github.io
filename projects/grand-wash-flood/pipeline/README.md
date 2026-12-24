# Work on the Grand Wash flood scene

The [Grand Wash review and prompts](../../../docs/grand-wash-review.md) cover the next solver tests, weather checks and visual comparisons.

The page's code is in `projects/grand-wash-flood/`. The data is too large for Git, so it lives in Cloudflare R2:

| What | Where | Size | Sign-in |
|---|---|---|---|
| Page data (`web/`) | `buschbrian-portfolio-assets/grand-wash-flood/v2/`, public | 67 MB | No |
| Source data and model results (`source/`, `work/`) | `grand-wash-flood-work`, private | 2 GB | `npx wrangler login` |

`manifest.json` lists every file with its size and checksum, and `bucket.py` moves the files.

The published version is `v3`: 59 files, 78 MB. It added the trail view's files and the corrected trailhead and canyon water to `v2`.

## Set up a computer

You need Git, [uv](https://docs.astral.sh/uv/) and Node.js, and about 4 GB of free space. Run these from the repository root:

```sh
cd projects/grand-wash-flood/pipeline
uv venv --python 3.13 ../local/venv
uv pip install --python ../local/venv -r requirements.txt
npx wrangler login
uv run --no-project --python ../local/venv python bucket.py pull
```

To change only the page's look, skip the login and run `bucket.py pull web`. That step needs Python but none of the packages.

Run every script here the same way, from `pipeline/`, with `uv run --no-project --python ../local/venv python` in front of its name.

Everything lands in `projects/grand-wash-flood/local/`, which Git ignores. Set `GRAND_WASH` to use another folder for the scripts. The page can only read `local/`.

## See a change

Run `python3 -m http.server 8000` from the repository root and open one of these. The bucket accepts ports 8000 and 8765 only.

- `http://localhost:8000/projects/grand-wash-flood/` uses the published data.
- `http://localhost:8000/projects/grand-wash-flood/?local` uses `local/web/`.

These work in the address, joined with `&`:

| Part | Effect |
|---|---|
| `view=storm`, `view=lot`, `view=wash` or `view=trail` | Opens that view at once |
| `spot=trucks`, `spot=fall` or `spot=slope` | Picks the viewpoint at the trailhead |
| `t=755` | Sets the time, in minutes after midnight (755 is 12:35 p.m.) |
| `shot` | Hides the controls and holds full resolution, for still images |
| `s=2045` | In the trail view, stands that many meters down the trail |
| `x=1168` and `y=910` | In the trail view, stands at that place: meters east and north of 482000 E, 4235800 N (EPSG:26912). Give both |
| `yaw=90` and `pitch=-10` | In the trail view, the direction of view in degrees: clockwise from north, and up or down |
| `up=1` | In the trail view, looks from above |

The page writes these parts into the address when you stop walking, so a place can be linked.

## Where to change things

| To change | Edit | Then run |
|---|---|---|
| Clouds, rain shafts, radar colors | `storm.js` | Nothing |
| Sky, haze and rain seen from the ground | `weather.js` | Nothing |
| Cloud shape, how radar and satellite are combined | `pack_storm.py` | `pack_storm.py`, then `pack_sky.py` |
| Trailhead layout, light, viewpoints | `trailhead.js` | Nothing |
| Cliffs: rock layers, stains, how the walls go dark in rain | `rock.js` | Nothing |
| Soil, stones, ledges, the road, the parking area | `slope.js` | Nothing |
| Close-up scans of rock and ground | `pack_rock_scans.py`, `pack_ground_scans.py` | The one you changed |
| Flood surface, foam, driftwood | `water.js` | Nothing |
| Waterfall and streams off the cliffs | `waterfall.js` | Nothing |
| Where the streams off the cliffs run | `pack_runoff.py` | `pack_runoff.py` |
| Vehicle paint, mud, glass, shadows underneath | `vehicles.js` (`cars.js` stands in if the models do not load) | Nothing |
| Vehicle models | `pack_vehicles.py` | `pack_vehicles.py`, in Blender |
| Canyon layout, light, time bar | `scene.js` | Nothing |
| The small files the canyon opens with, in `../data/` | `pack_first.py` | `pack_first.py` |
| Trail view: puts its parts together, and the address | `trail.js` | Nothing |
| Trail view: loads the ground and the flood, and answers height, level and depth at a place | `trail-data.js` | Nothing |
| Trail view: ground, rock and plants along the way | `trail-ground.js` | Nothing |
| Trail view: turns lidar heights into the drawn ground and walls, off the main thread | `trail-carve.js` | Nothing |
| Trail view: what the parts share about the land | `trail-land.js` | Nothing |
| Trail view: the drawn flood | `trail-water.js` | Nothing |
| Trail view: Highway 24, the culverts, parking and the river | `trail-mouth.js` | Nothing |
| Trail view: plants along the Fremont River | `trail-mouth-plants.js` | Nothing |
| Trail view: walking, stops and following the flood | `trail-walk.js` | Nothing |
| Trail view: the small map, the stops list and the line about depth | `trail-map.js` | Nothing |
| Plant shapes and colors | `plants.js`, `twigs.js` | Nothing |
| Which plants grow where | `ground.js` | Nothing |
| Rain amount, soaking in, roughness | The arguments of `flood_basin.py` | The flood steps below |

## Run the flood again

The current run is `a50`: rain times 0.5, 3 mm an hour soaking in, roughness 0.035. This makes a run called `a60`, with more rain, using 8 threads:

```sh
uv run --no-project --python ../local/venv python flood_basin.py 0.6 a60 8 0.001 3 0.035
uv run --no-project --python ../local/venv python score.py a60
uv run --no-project --python ../local/venv python flood_local.py lot a60 8
uv run --no-project --python ../local/venv python flood_local.py wash a60 8
uv run --no-project --python ../local/venv python pack_canyon_water.py a60full
uv run --no-project --python ../local/venv python pack_trailhead_water.py a60full
```

`flood_basin.py` covers the whole drainage in 6 m cells and feeds the two 1 m models in `flood_local.py`. `score.py` prints when water reaches each place, to hold against the clues in `docs/grand-wash-flood-2026-12-23.md`. On a 20-thread laptop using 10 threads, the three models took 7, 6 and 3 minutes.

`flood_local.py` used to lose about a third of its water at the edge of the map beside the inlet. It now closes that edge and writes `nest_lot_a60full.npz` and `nest_wash_a60full.npz`. The trailhead model has been run this way once: it lost nothing beside the inlet and agreed with the whole-trail run at the three trucks within 0.02 m. The canyon model has not been run since the change. Add `leaky` to its line to make the version published in `v2` again, which is `nest_lot_a60.npz` and `nest_wash_a60.npz`.

The page's water in all three views does not come from `flood_local.py`. It comes from the trail view's 1 m model of the whole wash, run `a50`. To rebuild it, run these in order:

```sh
uv run --no-project --python ../local/venv python flood_zone.py
uv run --no-project --python ../local/venv python flood_basin.py 0.5 a50 6 0.001 3 0.035 books
uv run --no-project --python ../local/venv python flood_trail.py a50 6
uv run --no-project --python ../local/venv python flood_trail.py a50 6 culvert=0.15 out=a50clog
uv run --no-project --python ../local/venv python flood_from_trail.py a50
uv run --no-project --python ../local/venv python pack_canyon_water.py a50trail
uv run --no-project --python ../local/venv python pack_trailhead_water.py a50trail
uv run --no-project --python ../local/venv python pack_runoff.py
uv run --no-project --python ../local/venv python pack_trail_water.py a50
uv run --no-project --python ../local/venv python pack_trail_facts.py a50 a50clog
uv run --no-project --python ../local/venv python pack_trail_stream.py
uv run --no-project --python ../local/venv python pack_first.py
```

This replaces `work/flood_a50.npz` with the same numbers and adds `work/books_a50.npz`. For another amount of rain, change `0.5` and use a new name in place of `a50` on every line.

| Script | Reads | Writes |
|---|---|---|
| `flood_zone.py` | Lidar heights, `trail.json` | `work/trail_zone.npz`, the ground the trail model works on |
| `flood_trail.py tag threads` | `trail_zone.npz`, `flood_{tag}.npz`, `books_{tag}.npz` | `work/nest_trail_{tag}.npz` |
| `flood_from_trail.py tag` | `nest_trail_{tag}.npz`, `flood_{tag}.npz` | `work/nest_lot_{tag}trail.npz` and `nest_wash_{tag}trail.npz`, for the other two views |
| `pack_canyon_water.py`, `pack_trailhead_water.py`, `pack_runoff.py` | Those two | `level.bin`, `flow.bin`, `lot_water.bin.gz`, `meta.json`, `lot_runoff.json.gz`, `near_runoff.json.gz`. Keep the six together |
| `pack_trail_water.py tag` | `nest_trail_{tag}.npz` | `trail_water.bin.gz` and the water part of `trail.json` |
| `pack_trail_facts.py tag [other_tag ...]` | The runs named, `trail_zone.npz` | `trail_facts.json`, the depths and times in the trail flood note |
| `pack_trail_stream.py` | `trail.json`, `trail_water.bin.gz`, `trail_z.bin.gz` | `trail_stream.bin.gz`. Run it last, after every new water pack |

[The trail flood note](../../../docs/grand-wash-trail-flood.md) has the results, the limits and the solver test. `flood_test.py` runs the made-up cases.

Add `smooth` to the end of the `flood_basin.py` line to damp the sloshing in steep channels. It changes the flood a lot, so do not mix the two kinds of run. The build notes say why the scene does not use it.

## Build the page data from the start

Run them in this order. `pack_canyon.py` starts a new `meta.json`, so the two water steps must follow it.

1. `pack_canyon_photos.py ../local/source/photos/Capitol_Reef_NP11_1280.jpg`
2. `pack_canyon.py`
3. `pack_canyon_water.py a50`
4. `pack_trailhead_walls.py` (the page no longer loads its picture), `pack_trailhead.py` and `pack_trailhead_heights.py`
5. `pack_trailhead_water.py a50`
6. `pack_storm.py`
7. `pack_sky.py`, which traces the sky over the wash through the storm and writes `sky.bin` beside the page's code, in Git
8. `pack_runoff.py`, which traces storm water off the slickrock for the trailhead and canyon views. It reads only the page data, so it also runs without the lidar tiles

`pack_first.py` comes after all of these. It packs what the canyon view needs to open, 2.9 MB, into `projects/grand-wash-flood/data/`, which is in Git. Run it again whenever `meta.json`, `storm.json`, a canyon grid, a canyon photo or a scan changes. The page reads these files from `data/` even with `?local`.

The trail view's ground comes after step 8, before its water above:

1. `pack_trail.py`, which starts a new `trail.json`, so the water steps must follow it
2. `pack_trail_ground.py aerial`. Without `aerial` it leaves out `trail_aerial.webp`, which the page needs; with it, the photo is downloaded from The National Map
3. `pack_trail_mouth.py`, for plants and ground at Highway 24. It needs `source/trail/8336.laz`, `mouth_rgb.png` and `mouth_nir.png`, which are described at the top of the script and go in the `source-trail` archive

Steps 3 and 5 above, with `a50`, make the trailhead and canyon water published in `v2`. For the current water, run the list under "Run the flood again", which ends with the same two scripts on `a50trail`.

The files in `work/` come from these, which need the internet: `dem.py`, `basin.py`, `rain_ext.py`, `points.py`, `osm_lines.py`, `wide_fetch.py`, `storm_fetch.py` and `radar3d.py`. `camfit_search.py` and `camfit_second.py` found where the two canyon photos were taken. `find_camera.py` and `find_trucks.py` did the same for the trailhead video and the parked trucks.

`pack_vehicles.py` makes `cars.bin.gz` and `cars.webp` and runs inside Blender 5, not the Python environment: `blender -b --factory-startup -P pack_vehicles.py`. It reads three models from `source/vehicles/`; their addresses and licenses are at the top of the script.

`pack_rock_scans.py` and `pack_ground_scans.py` download nine CC0 scans from Poly Haven and pack them for the shaders. The scans are named in the scripts.

No script downloads the lidar tiles, the radar volumes, the hourly rain or most of the 2-minute rain. They are in `source/`. The distant canyon ground in `work/far/` came from an earlier version of the scene and has no script here.

## Publish new data

```sh
uv run --no-project --python ../local/venv python bucket.py push-web v4
uv run --no-project --python ../local/venv python bucket.py push-work work-trail
```

The first uploads `local/web/` as a new version (the next one is `v4`) and changes `data.js` and `manifest.json`. Commit both with the change. Never reuse a version number, because browsers keep each one for a year. The second replaces an archive in the private bucket; the names are in `PARTS` in `bucket.py`. `wrangler` takes at most 300 MB for one file, so the two whole-trail results, about 230 MB each, have their own archives: `work-trail` for the clear culverts and `work-trail-clog` for the blocked ones. `work-trail-other` holds the smaller trail files, and `source-trail` the lidar tile and aerial photos for Highway 24. A new run tag needs its own line in `PARTS`.
