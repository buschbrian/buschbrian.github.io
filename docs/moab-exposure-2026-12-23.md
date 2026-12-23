# Exposure around Moab in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/moab-exposure/). It uses the same measure as the [Day 28 maps](/notes/exposure-around-moab/).

## Decisions

- **The measure is the same.** The drop is the height of a spot above the lowest ground within 164 feet (50 m). At the five edges, only ground flatter than 35 degrees counts. The whole map uses the 10 m elevation model and does not leave out steep ground.
- **The drops are measured again.** The scene shows its own numbers, because it also measures any spot under the pointer. The two sets of numbers have to agree inside the scene. The posted maps are not changed.
- **Four grids of heights.** 200 m cells fill the distance, 30 m cells cover the map, and 4 m and 1 m cells cover each edge. The heights are at true scale. The ground also curves away with distance, as the Earth does.
- **The marked spot is where the drop is largest.** The search covers 330 feet (100 m) around each overlook, and 0.6 miles (1 km) around the summit of Parriott Mesa. The largest drop on Parriott Mesa is on its north rim, so the 1 m grid is centered there.
- **Dead Horse Point.** The posted 653 feet belongs to a viewpoint inside the state park, about 1.8 miles north of the tip of the point. OpenStreetMap calls it Colorado River Overlook. At the tip, the drop is 512 feet. The scene uses the name of the park and tells the reader where the rim is.
- **What is drawn.** The rock on the walls, the cracks, the small stones and the last half meter of each rim are drawn. So are the sand and slickrock within 230 feet (70 m) of the eye, where the photographs are too coarse. An aerial photograph sees almost nothing of a cliff. The page says this.
- **Plants.** Junipers and shrubs stand where the near-infrared band of the photographs shows a plant. Their kinds and heights are a guess. Dark photographs in the shadow of a cliff are left out.
- **The light.** The Sun and stars are right for November 28, 2026. The colors of the sky are drawn.
- **Data in Cloudflare R2.** The site is at the 1 GB that GitHub states for Pages, so the 32 MB of grids and pictures load from the public bucket that the Grand Wash flood uses. Only `data/scene.json` is in the repository.
- **Safety.** The page says that the scene is not a guide to safe places to stand. It does not mark places where people jump.

## Results of the checks

| Edge | Posted | Scene |
|---|---|---|
| Colorado River Overlook | 726 ft | 722 ft |
| Dead Horse Point State Park | 653 ft | 649 ft |
| Parriott Mesa | 595 ft | 591 ft |
| Green River Overlook | 581 ft | 583 ft |
| Mineral Bottom | 541 ft | 529 ft |

The cause of the small differences is not known. Other lidar surveys and other shapes of search area did not give the posted numbers exactly.

| Check | Result |
|---|---|
| Largest drop on the 10 m model | 860 ft in the scene data, 866 ft on the posted map |
| Sunset on November 28 | Within 3 minutes of the U.S. Naval Observatory time, 4:59 p.m. |

`tests/moab-exposure.test.mjs` repeats the check of the five drops, the sunset and the size of the download. The tests that read the grids are skipped where the files have not been pulled, as on GitHub.

## Rebuild

The scripts are in `projects/moab-exposure/pipeline/`. They need Python with numpy, scipy, numba, rasterio, pyproj and Pillow, and the GDAL command line tools. The source files go in a working folder outside the repository.

1. `python fetch.py WORK` gets the elevation from the USGS and the photographs from Microsoft Planetary Computer.
2. `python build.py WORK` writes `local/web/`, which Git ignores, and `data/scene.json`. `python build.py WORK check` only compares the drops with the posted maps.
3. `python bucket.py push v2` uploads `local/web/` as a new version, then updates `scene.js` and `manifest.json`. Commit both. `python bucket.py pull` gets the published files on another computer, with no sign-in.

On a local server, add `?local` to the address to use `local/web/`. The bucket accepts requests from the site and from local ports 8000 and 8765.

`places.json` holds the edges, the area of the map and the lidar surveys.

The card image is a screenshot of the scene. The address option `?shot` hides the controls.
