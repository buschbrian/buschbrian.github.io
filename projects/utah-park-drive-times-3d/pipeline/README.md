# Data for the Day 13 drive times

These steps make the ground, people, roads and routes behind the 3D scene and the 2D map. The drive times themselves come from the ArcGIS Online solve of November 5, 2026 and are not touched here.

## Files

| File | Holds | Projection |
|---|---|---|
| `../data/ground.gz` | Mean height of each 1 km cell of the time grid, to the nearest 4 m | Explorer Albers |
| `../data/people.gz` | 2020 residents of Utah in each 1 km cell | Explorer Albers |
| `../data/roads.json` | Interstates and main highways across the time grid | Explorer Albers, km |
| `../data/routes.json` | The likely drive from 96 towns to five visitor centers | Explorer Albers, km |
| `assets/data/day-13-roads-west.json` | The same roads across the 2D map's relief | Utah Albers, m |
| `assets/data/day-13-routes.json` | The same routes, vertex for vertex | Utah Albers, m |
| `assets/data/day-13-people.json` | The same people in 2.5 km cells, most first. A cell's center is `(col + 0.5) * cell`, `(row + 0.5) * cell` | Utah Albers, m |

`../model.js` states the formats of the first four. The `x0`, `ytop`, `w` and `h` of the time grid come from the explorer's `day13.json`.

## Sources

All were retrieved on December 26, 2026.

- **Roads:** OpenStreetMap contributors, under the [Open Database License](https://opendatacommons.org/licenses/odbl/). Geofabrik extracts of December 25, 2026 for Utah, Nevada, Arizona, Colorado, New Mexico, Idaho and Wyoming, and the main roads of eastern California from the Overpass API. The roads and routes files are derived from that database, so they carry the same license and need the credit "© OpenStreetMap contributors".
- **People:** U.S. Census Bureau, TIGER/Line 2020 tabulation blocks for Utah with the 2020 count (`POP20`). Public domain. Each block counts at its internal point.
- **Ground:** USGS 3D Elevation Program (3DEP), from the National Map image service at about 400 m. Public domain.

## How the routes are made

`graph.py` reads motorway through tertiary roads in all eight states, local streets in Utah, and service roads within 3 km of a visitor center. `routes.py` gives each road a speed from its posted limit or its class, slows unpaved roads to 15 mph, and leaves out private roads, locked gates and roads tagged as closed for part of the year. A shortest-time search from each visitor center then finds the road from every town.

The modeled minutes only choose the road. The minutes in the files are the posted 15-minute rings. Against the 443 posted pairs, the modeled time falls inside its ring for 319 and within 5 minutes of it for 423. The largest miss is 10 minutes. Every pair and its list of roads is written to `compare.csv` in the work folder.

## Limits

- The search knows no turn restrictions, traffic or weather. Where two roads take nearly the same time, such as SR 20 and SR 14 between Cedar City and Bryce Canyon, the solve of November 5, 2026 may have used the other one.
- A route starts at the nearest public road to the town's point and ends on the visitor center's own road, within 50 m of the building.
- The 37 pairs without a posted time are more than five hours apart. Their lines are drawn, but no number belongs with them.
- Both directions of a divided highway are drawn as one line in the roads files. State roads shorter than 20 km are left out.
- California holds only motorway, trunk and primary roads.

## Run it

Use a work folder outside the repository. It needs about 2 GB.

```sh
uv venv --python 3.12 env
uv pip install --python env/bin/python osmium numpy scipy pyproj shapely pyogrio rasterio
sh download.sh "$WORK"
for step in ground people graph roads routes; do env/bin/python -I run.py $step "$WORK"; done
node --test tests/drive-times-data.test.mjs   # from the root of the repository
```

Geofabrik keeps dated extracts for a limited time. If one is gone, put a newer date in `download.sh`.
