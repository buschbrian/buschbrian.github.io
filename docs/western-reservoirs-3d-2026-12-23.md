# Western reservoir storage in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/western-reservoirs-3d/). It is the 3D version of the [Day 1 map](/notes/western-reservoir-storage/). It replaces a page that opened Day 1 of the 30-day explorer, which had a dark first view, tubes that were hard to tell apart and no close look at any lake.

## Decisions

- **One scale for everything.** Every cylinder has the same proportions. Its volume is the capacity, and the water in it is what was stored. The old tubes all had the same height and showed capacity by width, so a small full reservoir could look as important as a large one.
- **The water can be joined.** The water of the 388 reservoirs with a value for every month moves into five tanks, one for each river region, and then into one tank. The other 17 leave the map while the water is joined. The scale never changes, so the volumes can be compared across the views. The water moves on its own clock, so turning or zooming the map does not stop it halfway.
- **The model ends at the Continental Divide.** All 405 reservoirs are in the five river regions west of it (USGS regions 14 to 18).
- **A cylinder is never more than full.** In 92 of the monthly values, 32 reservoirs held more than their listed capacity, by up to 15 percent. Their cylinders are drawn full, and the card gives the real percentage.
- **Two lakes open as real basins.** Lake Powell and Lake Mead have public models of their beds. The water stands at the mean lake level of each month, and orange marks the ground that a full lake would cover. Flaming Gorge also has a survey. It was left out because the download kept failing.
- **The posted storage is kept.** See "Usable storage" below.
- **Crowded cylinders move a little.** Neighbors are pushed apart until they no longer overlap. 102 of them stand more than 1 km from their place on the map, and the farthest is 23 km away.
- **Glass is drawn for each pixel.** The shader follows the line of sight through glass, air and water, so deep water is darker and the far wall shows through. The shadows are drawn once from above.
- **Shared code.** The terrain and the packed grids come from the Lake Bonneville map. Day 1 of the explorer now uses `vessels.js` from this folder, with the same cylinders and shadows on its own terrain.
- **Small files.** The first view loads about 5 MB. Lake Powell adds 4.5 MB and Lake Mead 2.7 MB, and only when they are opened.

## Usable storage

The posted storage of Lake Powell and Lake Mead counts only the water above the lowest outlets in the dam. The capacities behind the percentages, 25.03 and 28.26 million acre-feet, are larger than the space above those outlets, which measures 23.4 and 27.1 million acre-feet in the basins of this scene. Against that space, September 2026 would read about 22 percent at Lake Powell and 25 percent at Lake Mead, instead of 20 and 24. The 28.26 figure for Lake Mead is the normal storage of Hoover Dam (NV10122) in the National Inventory of Dams, and the 25.03 figure for Lake Powell is the maximum storage of Glen Canyon Dam (AZ10307), which has no normal storage there. The scene keeps the posted numbers so that it agrees with the Day 1 map and the dashboard, and the page explains the difference.

## Percent of capacity and percent of normal

Added on December 24, 2026, after a reader said the percentages were wrong. The scene and the Day 1 map show percent of capacity. No climate normal goes into them. The page and the note now say so, and compare four ways to divide the September water.

| Divided by | Lake Mead, million acre-feet | Lake Powell, million acre-feet | Source |
|---|---|---|---|
| Listed capacity | 28.255 | 25.026 | National Inventory of Dams |
| Reclamation's full level | 26.12 | 23.31 | [Final EIS, Technical Appendix 3](https://www.usbr.gov/ColoradoRiverBasin/post2026/final-eis/docs/Vol-III/P26-FEIS_TA_03_Hydro_508.pdf) |
| September normal, 1991–2020 | 13.973 | 14.591 | Dashboard snapshot `b5627547`, 30 years |
| September normal, 2015–2024 | 9.723 | 11.394 | Dashboard snapshot `b5627547`, 10 years |

Reclamation's [2022 capacity sheet](https://www.usbr.gov/lc/region/g4000/LakeMeadReservoirCapacityAllocations_2022.pdf) gives Lake Mead 30.167 million acre-feet in total at 1,229 feet: 27.620 million above the lowest outlets, with 1.5 million of that kept for floods, and 2.547 million below them. Its weekly report for December 13, 2026 gives 27 percent for Lake Mead and 28 percent for Lake Powell, which fits 26.12 and 23.31.

The gap at each lake is close to the water below the lowest outlets, which the readings leave out: 2.547 million at Lake Mead and about 1.6 million in this scene's Lake Powell basin. The recent normal is 2015–2024 for monthly values and 2015–2025 for the dashboard's daily comparison.

The card in the scene names the basis under every percentage. For Lake Mead and Lake Powell it also gives the share of Reclamation's full level. Day 1 of the explorer, the two lakes scene and the Day 2 note say the same and link to the Day 1 note.

The percentages did not change, so the scene, the video and the dashboard still agree. Changing the two capacities would start in the dashboard.

## Results of the checks

| Check | Published | Scene |
|---|---|---|
| Combined storage, all 11 months | Day 1 map | Same to 0.1 point |
| Lake Powell when full, million acre-feet | 25.17 (USGS, 2018) | 24.97 |
| Lake Powell when full, acres | 159,143 (USGS, 2018) | 159,529 |
| Lake Mead when full, million acre-feet | About 30.17 (Reclamation, 2009) | 29.60 |

- The posted monthly storage of both lakes is the mean of the daily Reclamation records, so the lake levels come from the same source.
- The Reclamation figure for Lake Mead adds the usable water and the water below the outlets. Both parts match Reclamation's 2022 capacity sheet.
- The levels for power and for the lowest outlets (3,490 and 3,370 feet at Lake Powell, 950 and 895 feet at Lake Mead) come from the Arizona Department of Water Resources and news reports. They were not confirmed on a Reclamation page.
- `tests/western-reservoirs.test.mjs` repeats these comparisons and checks the numbers in the guided tour against the data.
- On a MacBook Pro with an M6 chip, a flight across the full map held 60 frames a second at 2880 by 1800 pixels. On a slower computer the page lowers its resolution. That part was not tested on a slow computer.

## Changes to the Day 1 data

`day01.json` in the explorer has two new fields for each reservoir: `r` is the river region and `s` is the state. Nothing else in the file changed. Lakes on a state line have one state in the file, and `model.js` lists both states for the ones that need it.

## Rebuild

The scripts are in `projects/western-reservoirs-3d/pipeline/`. The first lines of each script give the packages that it needs. The source files go in a working folder outside the repository, and they need about 7 GB.

1. `python fetch.py WORK files`, then `west`, `powell` and `mead`, gets the sources.
2. `python build.py WORK west lines powell mead facts` writes `data/`.

A second download on the same day gave the same lakes to within 0.02 percent.

The card image is the page with `?shot` in the address, which hides the controls, with the labels off and the camera near Lake Mead and Lake Powell.
