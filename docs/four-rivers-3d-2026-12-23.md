# Four rivers in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/four-rivers/). It is the 3D version of the [Day 26 maps](/notes/four-rivers-in-relative-elevation/).

## Decisions

- **The river is the zero.** The method follows the posters: sample the river along the USGS channel line, spread that surface across the valley, and subtract it from the lidar. The grids are new, because the posters were not made for the web. The posters are not changed.
- **The surface never rises downstream.** Each sample is the lowest ground within about 100 feet of the line. A fitted level that can only fall then replaces the samples, so one low spot does not pull down the rest of the river.
- **The water spreads over connected ground.** For each foot of rise up to 40 feet, the build marks the cells that join the channel. Roads, levees and high banks can hold the water back. This is not a flood map, and the page says so.
- **The slider is the color key.** The handle sits at the color of the height that the water has reached.
- **Heights are 14 times larger than life.** Hills more than 100 feet above the river are pressed down, so they stay a backdrop.
- **Small files.** Heights are stored in 5 cm steps up to 15 m above the river and in half meters above that. The four rivers take about 9 MB, and the page loads one river at a time.
- **Shared code.** The terrain, the packed grids and the texture helpers come from the Lake Bonneville map. `grids.js` is new there and holds the helpers that both pages use.

## Results of the checks

| River | Length, posted | Length, scene | Fall, posted | Fall, scene | Winding, posted | Winding, scene |
|---|---|---|---|---|---|---|
| Sevier | 34 mi | 33.96 mi | 72 ft | 74 ft | 2.26 | 2.28 |
| Musselshell | 27 mi | 26.53 mi | 117 ft | 118 ft | 2.53 | 2.47 |
| Sacramento | 20 mi | 19.93 mi | 37 ft | 36 ft | 1.84 | 1.86 |
| Little Snake | 30 mi | 29.74 mi | 193 ft | 189 ft | 2.41 | 2.43 |

On the Musselshell, the fitted level is up to 2.5 m (8 feet) above the lowest ground near the line. For 11 percent of the line, the difference is more than 1 m. The river enters at 752.5 m and leaves at 716.5 m, and the poster gives 750 m and 714 m. The fall agrees. Part of the difference comes from the fitted level, which passes through the middle of the samples. The 5 m cells may explain the rest, because they mix a narrow channel with its banks. That was not tested.

`tests/four-rivers.test.mjs` repeats the comparison and checks the packed grids and the water.

## Rebuild

The scripts are in `projects/four-rivers/pipeline/`. The first lines of each script give the packages that it needs. The source files go in a working folder outside the repository.

1. `python fetch.py WORK` gets the elevation and the channel lines from the USGS download bucket.
2. `python build.py WORK` writes `data/`.

Add the name of a river, such as `sevier`, to run one river. `frames.json` holds the map frames, the elevation tiles and the hydrography basins.

The card image is a frame from the flight down the Sevier, with the controls hidden.
