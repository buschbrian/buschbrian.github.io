# Canyon Overlook Trail in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/canyon-overlook-3d/) for the [Day 5 map](/notes/canyon-overlook-trail-viewshed/). The earlier page showed Day 5 of [the explorer](/projects/30-day-map-challenge-explorer/) by itself: a map from above, with invented rock colors and a long panel of settings. The point of the map, that rock hides the canyon until the last few steps, was hard to see.

## Decisions

- **The walk comes first.** The page opens at eye level on the trail and walks to the overlook. A small map from above shows the ground in sight, and either view can be the large one.
- **The chart is the control.** The bars at the bottom show the area in sight at 155 places. Dragging along them moves the walker. Red bars are ground first seen in the last 50 feet (15 m).
- **The method is the same, on better ground.** The areas come from `gdal_viewshed` with the settings of the posted map: an eye 1.7 m above the ground, a reach of 8 km and the same allowance for the curve of the Earth. The posted map used lidar only near the trail and a 10 m model beyond it. Here lidar covers 97 percent of the area. The scene gives its own numbers and says so. The posted map is not changed.
- **The gold and red.** Red comes from the saved GDAL result. Gold is worked out by the graphics card at every step, with the same eye, so it also works for any place a reader clicks. The area for a clicked place is an estimate.
- **Where the walker looks.** The rock ahead is often a few steps away, so the view turns slowly toward the open side of the trail. At the window and at the rim it faces west.
- **Trees.** Trees and shrubs stand where the 2016 lidar found vegetation that also looks green in the photographs, at the height it measured. Their kinds and shapes are drawn. They do not count in the area. About 850 of 171,000 are left out because they would fill the view from the trail.
- **What else is drawn.** An aerial photograph sees little of a cliff, so the color of the walls comes from the ground around them, and their joints and streaks are drawn. So are the thin beds and small stones close to the eye.
- **Bridges.** The lidar ground drops where the trail crosses gaps on a bridge. The walker's path spans them.
- **The light.** The sun is where it stands on November 5, 2026, at 9:55 a.m.
- **Data in Cloudflare R2.** The 17 MB of grids and pictures load from the site's public bucket, as for the Moab scene. Only `data/scene.json` is in the repository.
- **Day 5 in the explorer.** Its ground now has color from aerial photographs in place of invented rock. The panel is shorter, with the eye height and reach under "More settings", and it links to the full scene. How it works out the view is not changed.

## Results of the checks

| Area in sight | Posted map | This scene | Explorer |
|---|---|---|---|
| Whole walk | 4.52 km² | 4.01 km² | 4.86 km² |
| First seen in the last 15 m | 1.98 km² (44%) | 1.84 km² (46%) | 1.90 km² (39%) |
| From the overlook | 3.71 km² | 3.35 km² | 3.83 km² |

The scene is lower than the posted map. The likely cause is the lidar on the far walls, which was not tested by itself. The explorer uses a 10 m model for most of the view, and its last 15 m is under two fifths.

| Check | Result |
|---|---|
| Browser count against GDAL at all 155 places | Correlation 0.999. The browser runs about 6 percent high in the middle case and 7 percent high at the overlook. It is much less reliable in tight places: 1.8 times too high at 240 m, where little is in sight. At 400 m the mapped trail runs through a cliff in the 1 m grid, so the gold is missing there. The areas shown on the trail are GDAL's and are not affected. |
| Summits in sight from the overlook | Bridge Mountain, Bee Hive, the Sundial and the West Temple. The East Temple and the Watchman are hidden. This agrees with the note. |

`tests/canyon-overlook.test.mjs` repeats these checks at chosen places. The tests that read the grids are skipped where the files have not been pulled, as on GitHub.

## Rebuild

The scripts are in `projects/canyon-overlook-3d/pipeline/`. They need Python with numpy, scipy, numba, rasterio, pyproj, Pillow, laspy and lazrs, and the GDAL and PDAL command line tools. The source files go in a working folder outside the repository and take several gigabytes.

1. `python fetch.py WORK` gets the elevation from the USGS and the photographs and lidar points from Microsoft Planetary Computer.
2. `python sight.py WORK` works out what each place on the trail sees.
3. `python build.py WORK` writes `local/web/`, which Git ignores, and `data/scene.json`. A part can be built by itself, such as `python build.py WORK trees`.
4. `python bucket.py push v2` uploads `local/web/` as a new version (the first is `v1`), then updates `scene.js` and `manifest.json`. Commit both. `python bucket.py pull` gets the published files on another computer, with no sign-in.

`scripts/map-challenge-explorer/day05_ground.py` makes the ground color for the explorer from the same working folder.

On a local server, add `?local` to the address to use `local/web/`. The bucket accepts requests from the site and from local ports 8000 and 8765. `?at=545` opens at a distance in meters, and `?shot` hides the controls, which is how the card image was made.
