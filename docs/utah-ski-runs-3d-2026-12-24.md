# Day 21 ski runs in 3D, December 24, 2026

The old scene drew the runs in the shared explorer. Readers of the Day 21 maps said that the line of a ski run and the fall line are not the same, and that the fall line depends on snow. The new scene, at [projects/utah-ski-runs-3d](../projects/utah-ski-runs-3d/), compares the two for all 1,608 runs.

## Decisions

- **Stream the heavy data.** Terrain comes from Mapterhorn, photos from the USGS National Map and snow depth from SNOTEL stations. None of them needs a key. The repository holds about 0.5 MB of runs and measurements. The first view of Alta loads about 12 MB, and most of it is terrain.
- **One slope module.** `slope.js` runs in the browser and in the pipeline, so the page and the measurements use the same math.
- **Hachures.** The thin strokes run down the fall line, as on old maps. Steeper ground gets thicker strokes.
- **Bare ground for the numbers.** The colors and the three figures for a run do not include snow. The slider changes only the strokes and the traced fall lines.
- **One winter look.** Some USGS photos were taken in winter and some in summer. The shader finds the trees in both and draws snow everywhere else.

## What was measured

| Rating | Runs | Middle pitch along the run | Middle slope of the ground, same 100 m | Middle angle off the fall line |
|---|---|---|---|---|
| Green | 215 | 12.6° | 15.0° | 33° |
| Blue | 600 | 19.7° | 20.8° | 19° |
| Black | 600 | 28.1° | 29.2° | 17° |
| Double black | 193 | 34.9° | 36.4° | 22° |

- 56% of the measured length is within 30° of the fall line, and 35% is within 15°.
- At the steepest 100 m, the ground is 0.5° steeper than the run in the middle case. 143 runs differ by more than 5°.
- 1,558 of the 1,608 pitches are within 1° of the posted values.
- The ground is smoothed over 10 m. The middle angle changes by no more than about 2° between no smoothing and 40 m.

## Checks

- **Position of the lines.** `pipeline/lines.py` looks for tree edges beside each line. 805 runs are on a cut run, 20 may be to one side, 67 pass through trees and 37 are glades. 663 are on open ground and 16 are unclear, so those 679 could not be checked. The middle distance from the center of the opening is 3.0 m.
- **Snow.** The model was compared with measured snow in Little Cottonwood Canyon (90 m cells only), the Pyrenees and Davos. In the Pyrenees it predicted the direction of the slope better than bare ground did. At Davos the result was mixed.
- **Terrain.** At one tile over Alta, the streamed terrain and USGS 3DEP differ by 0.32 m (standard deviation), with a constant 0.45 m offset. Both probably come from the same lidar.

## Limits

- The angle alone does not prove that a run leaves the fall line. In a gully such as Canis Lupis at Park City, the banks tilt but both lines follow the bottom.
- In the model, 2 m of snow turns the fall line by about 1° at most places. Measured snow in the Pyrenees turned it by 2° to 3°, so the model probably understates the change.
- The snow model has no wind direction, grooming, skiers, cornices or avalanche debris.
- Bridges and tunnels are measured on the ground around them.
- The page depends on services that other people run. If the terrain does not load, the page links to the Day 21 maps.
- The posted value for Mt. Ogden Chute, 48.9°, is 43.4° on this terrain. The note has not been changed.

## Rebuild

`pipeline/terrain.py`, `match.py`, `measure.mjs`, `lines.py` and `pack.mjs`, in that order. The command is at the top of each file. `results.mjs` prints the tables.
