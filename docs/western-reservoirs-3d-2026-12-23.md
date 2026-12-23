# Western reservoir storage in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/western-reservoirs-3d/). It is the 3D version of the [Day 1 map](/notes/western-reservoir-storage/). It replaces a page that opened Day 1 of the 30-day explorer, which had a dark first view, tubes that were hard to tell apart and no close look at any lake.

## Decisions

- **One scale for everything.** Every cylinder has the same proportions. Its volume is the capacity, and the water in it is what was stored. The old tubes all had the same height and showed capacity by width, so a small full reservoir could look as important as a large one.
- **The water can be joined.** The same water moves from 405 cylinders into five tanks, one for each river region, and then into one tank. The scale never changes, so the volumes can be compared across the views.
- **The model ends at the Continental Divide.** All 405 reservoirs are in the five river regions west of it (USGS regions 14 to 18).
- **Two lakes open as real basins.** Lake Powell and Lake Mead have public models of their beds. The water stands at the mean lake level of each month, and orange marks the ground that a full lake would cover. Flaming Gorge also has a survey. It was left out because the download kept failing.
- **The posted storage is kept.** See "Usable storage" below.
- **Crowded cylinders move a little.** Neighbors are pushed apart until they no longer overlap. 102 of them stand more than 1 km from their place on the map, and none more than 23 km.
- **Glass is drawn for each pixel.** The shader follows the line of sight through glass, air and water, so deep water is darker and the far wall shows through. The shadows are drawn once from above.
- **Shared code.** The terrain and the packed grids come from the Lake Bonneville map. Day 1 of the explorer now uses `vessels.js` from this folder, with the same cylinders and shadows on its own terrain.
- **Small files.** The first view loads about 5 MB. Lake Powell adds 4.5 MB and Lake Mead 2.7 MB, and only when they are opened.

## Usable storage

The posted storage of Lake Powell and Lake Mead counts only the water above the lowest outlets in the dam. The capacities behind the percentages, 25.03 and 28.26 million acre-feet, also count water below them. With usable water on both sides, September 2026 would read about 22 percent at Lake Powell and 25 percent at Lake Mead, instead of 20 and 24. The scene keeps the posted numbers so that it agrees with the Day 1 map and the dashboard, and the page explains the difference.

## Results of the checks

| Check | Published | Scene |
|---|---|---|
| Combined storage, all 11 months | Day 1 map | Same to 0.1 point |
| Lake Powell when full, million acre-feet | 25.17 (USGS, 2018) | 24.97 |
| Lake Powell when full, acres | 159,143 (USGS, 2018) | 159,529 |
| Lake Mead when full, million acre-feet | About 30.17 (Reclamation, 2009) | 28.97 |

- The posted monthly storage of both lakes is the mean of the daily Reclamation records, so the lake levels come from the same source.
- The Reclamation figure for Lake Mead adds the usable water and the water below the outlets. Both parts were read from search results and not from the table itself.
- The levels for power and for the lowest outlets (3,490 and 3,370 feet at Lake Powell, 950 and 895 feet at Lake Mead) come from the Arizona Department of Water Resources and news reports. They were not confirmed on a Reclamation page.
- `tests/western-reservoirs.test.mjs` repeats the comparison and checks every number in the guided tour against the data.
- On a MacBook Pro with an M6 chip, a flight across the full map held 60 frames a second at 2880 by 1800 pixels. On a slower computer the page lowers its resolution. That part was not tested on a slow computer.

## Changes to the Day 1 data

`day01.json` in the explorer has two new fields for each reservoir: `r` is the river region and `s` is the state. Nothing else in the file changed. Lakes on a state line have one state in the file, and `model.js` lists both states for the ones that need it.

## Rebuild

The scripts are in `projects/western-reservoirs-3d/pipeline/`. The first lines of each script give the packages that it needs. The source files go in a working folder outside the repository, and they need about 7 GB.

1. `python fetch.py WORK files`, then `west`, `powell` and `mead`, gets the sources.
2. `python build.py WORK west lines powell mead facts` writes `data/`.

A second download on the same day gave the same lakes to within 0.02 percent.

The card image is the page with `?shot` in the address, which hides the controls, with the labels off and the camera near Lake Mead and Lake Powell.
