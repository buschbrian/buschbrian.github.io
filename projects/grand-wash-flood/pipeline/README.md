# Work on the Grand Wash flood scene

The [Grand Wash review and prompts](../../../docs/grand-wash-review.md) cover the next solver tests, weather checks and visual comparisons.

The page's code is in `projects/grand-wash-flood/`. The data is too large for Git, so it lives in Cloudflare R2:

| What | Where | Size | Sign-in |
|---|---|---|---|
| Page data (`web/`) | `buschbrian-portfolio-assets/grand-wash-flood/v2/`, public | 67 MB | No |
| Source data and model results (`source/`, `work/`) | `grand-wash-flood-work`, private | 1.3 GB | `npx wrangler login` |

`manifest.json` lists every file with its size and checksum, and `bucket.py` moves the files.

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
| `view=storm`, `view=lot` or `view=wash` | Opens that view at once |
| `spot=trucks`, `spot=fall` or `spot=slope` | Picks the viewpoint at the trailhead |
| `t=755` | Sets the time, in minutes after midnight (755 is 12:35 p.m.) |
| `shot` | Hides the controls and holds full resolution, for still images |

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
| Plant shapes and colors | `plants.js`, `twigs.js` | Nothing |
| Which plants grow where | `ground.js` | Nothing |
| Rain amount, soaking in, roughness | The arguments of `flood_basin.py` | The flood steps below |

## Run the flood again

The current run is `a50`: rain times 0.5, 3 mm an hour soaking in, roughness 0.035. This makes a run called `a60` with 8 threads:

```sh
uv run --no-project --python ../local/venv python flood_basin.py 0.6 a60 8 0.001 3 0.035
uv run --no-project --python ../local/venv python score.py a60
uv run --no-project --python ../local/venv python flood_local.py lot a60 8
uv run --no-project --python ../local/venv python flood_local.py wash a60 8
uv run --no-project --python ../local/venv python pack_canyon_water.py a60full
uv run --no-project --python ../local/venv python pack_trailhead_water.py a60full
```

`flood_basin.py` covers the whole drainage in 6 m cells and feeds the two 1 m models in `flood_local.py`. `score.py` prints when water reaches each place, to hold against the clues in `docs/grand-wash-flood-2026-12-23.md`. On a 20-thread laptop using 10 threads, the three models took 7, 6 and 3 minutes.

`flood_local.py` used to lose about a third of its water at the edge of the map beside the inlet. It now closes that edge and writes `nest_lot_a60full.npz` and `nest_wash_a60full.npz`. This version has not been run from start to end yet. Add `leaky` to its line to make the version published in v2 again.

The trail view has its own 1 m model of the whole wash, and the page's water in all three views comes from it. To rebuild that water, run these in order instead:

```sh
uv run --no-project --python ../local/venv python flood_zone.py
uv run --no-project --python ../local/venv python flood_basin.py 0.6 a60 6 0.001 3 0.035 books
uv run --no-project --python ../local/venv python flood_trail.py a60 6
uv run --no-project --python ../local/venv python flood_from_trail.py a60
uv run --no-project --python ../local/venv python pack_canyon_water.py a60trail
uv run --no-project --python ../local/venv python pack_trailhead_water.py a60trail
uv run --no-project --python ../local/venv python pack_runoff.py
uv run --no-project --python ../local/venv python pack_trail_water.py a60
uv run --no-project --python ../local/venv python pack_trail_facts.py a60
uv run --no-project --python ../local/venv python pack_trail_stream.py
```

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

The files in `work/` come from these, which need the internet: `dem.py`, `basin.py`, `rain_ext.py`, `points.py`, `osm_lines.py`, `wide_fetch.py`, `storm_fetch.py` and `radar3d.py`. `camfit_search.py` and `camfit_second.py` found where the two canyon photos were taken. `find_camera.py` and `find_trucks.py` did the same for the trailhead video and the parked trucks.

`pack_vehicles.py` makes `cars.bin.gz` and `cars.webp` and runs inside Blender 5, not the Python environment: `blender -b --factory-startup -P pack_vehicles.py`. It reads three models from `source/vehicles/`; their addresses and licenses are at the top of the script.

`pack_rock_scans.py` and `pack_ground_scans.py` download nine CC0 scans from Poly Haven and pack them for the shaders. The scans are named in the scripts.

No script downloads the lidar tiles, the radar volumes, the hourly rain or most of the 2-minute rain. They are in `source/`. The distant canyon ground in `work/far/` came from an earlier version of the scene and has no script here.

## Publish new data

```sh
uv run --no-project --python ../local/venv python bucket.py push-web v2
uv run --no-project --python ../local/venv python bucket.py push-work work-model
```

The first uploads `local/web/` as a new version and changes `data.js` and `manifest.json`. Commit both with the change. Never reuse a version number, because browsers keep each one for a year. The second replaces an archive in the private bucket; the names are in `PARTS` in `bucket.py`.
