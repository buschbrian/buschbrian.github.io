# Rebuild the Zion flood data

Set `ZION_FLOOD` to a working folder outside the repository. It fills up with about 31 GB of source files in `source/` and the model results in `work/`. Each script lists its own packages, so `uv run --script` installs what it needs.

```sh
uv run --script download.py                        # terrain, lidar, radar and rain for the first two storms
uv run --script download.py manifest_storms.json   # the other storms
uv run --script download.py manifest_extra.json    # more lidar, and 10 m terrain
uv run --script basin.py 90                        # watershed grids, 90 m for scoring
uv run --script basin.py 30                        # and 30 m for the page
uv run --script wetness.py                         # soil wetness and freezing level for each storm
uv run --script build_rain.py                      # up to seven kinds of rain for each storm, three workers at most
uv run --script evaluate.py 128                    # scores against the gauge, about 20 minutes
uv run --script flush_line.py                      # flood height along the river, about 8 minutes
uv run --script pine_creek.py                      # flood height along lower Pine Creek
uv run --script export_view.py                     # river, creek, waterfalls and rain for the page
uv run --script build_web_terrain.py               # terrain, photos, water heights and speeds for the page
uv run --script plants.py                          # trees and shrubs from the lidar, about 2 minutes, always after build_web_terrain.py
```

If `flush_line.py` says the river line is new, run `slot_points.py` and `slot_sections.py`, then run it again. `waterline.py` holds the water surface solver that the river and the creek share.

**It does not yet run from an empty folder.** `flush_line.py` needs `work/slot_floor.npz` from `slot_floor.py`, and that script needs `work/sections.npz` from `flush_line.py`. The existing working folder has both files. A first pass without `slot_floor.npz` would break the loop.

The USGS gauge records in `source/gauge/` are not in the manifests, because their download was not kept as a script. The lines in `lines/` come from the USGS: the watershed and the river from NLDI, and Pine Creek and Clear Creek from the National Hydrography Dataset.
