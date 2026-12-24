# Day 21 ski runs in 3D, December 24, 2026

The old scene drew the runs in the shared explorer. Readers of the Day 21 maps said that the line of a ski run and the fall line are not the same, and that the fall line depends on snow. The new scene, at [projects/utah-ski-runs-3d](../projects/utah-ski-runs-3d/), compares the two for all 1,608 runs.

## Decisions

- **Stream the heavy data.** Terrain comes from Mapterhorn, photos from the USGS National Map and snow depth from SNOTEL stations. None of them needs a key. The repository holds about 0.55 MB of runs and measurements for the page. On a 1440 px screen the first view of Alta loads about 11 MB, most of it terrain. Park City, the largest resort, loads about 13 MB more.
- **One slope module.** `slope.js` runs in the browser and in the pipeline, so the page and the measurements use the same math.
- **Hachures.** The thin strokes run down the fall line, as on old maps. Steeper ground gets thicker strokes.
- **Bare ground for the numbers.** The colors and the three figures for a run do not include snow. The slider changes only the strokes and the traced fall lines.
- **Slow work goes to workers.** Decoding tiles, smoothing, snow, strokes and fall lines run off the page's own thread. Only the widest tiles and the tiles in view load. The picture rests when nobody touches it.
- **Say when a source fails.** A tile server that sends nothing for 15 seconds counts as failed. The page then offers to try again. Photos never take every download slot, so a photo server that hangs does not hold up the terrain. A photo with a part missing is asked for again. Without photos, the ground is drawn as plain snow, with a note beside the Ground buttons.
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
- The ground is smoothed over 10 m. Between no smoothing and 40 m, the middle angle for all runs together moves from 19.5° to 18.2°. By rating it moves more: from 26.5° to 35.9° for green and from 23.9° to 18.5° for double black.

## Checks

- **Position of the lines.** `pipeline/lines.py` looks for tree edges beside each line. 805 runs are on a cut run, 20 may be to one side, 67 pass through trees and 37 are glades. 663 are on open ground and 16 are unclear, so those 679 could not be checked. The middle distance from the center of the opening is 3.0 m.
- **Lidar.** `pipeline/recreate.py` traces openings in the forest from USGS lidar at nine resorts, without using the mapped lines. It found 448 openings, 150 km in all, and 89% of that length is on a mapped run. By length it finds only 19% of the mapped runs that were checked, and 27% of those that lidar shows as cut, so it cannot prove that the map is complete. Of 1,159 runs checked, 766 are on the cut run, with a middle offset of 2.0 m. On the 346 runs where the angle could be compared, it typically changes by 3.2° for one run and hardly at all in total: 302 runs are within 30° on the mapped line and 299 on the traced one. By eye, 5 of the 41 openings without a mapped run look like cut runs, so that list is not published as missing runs.
- **Resort ratings.** `pipeline/official.py` compares the names and ratings that the resorts give with OpenStreetMap. 1,291 of 1,352 matched runs agree. Mappers may have copied the resorts, so this is not independent. Three resorts were read from their maps by eye, and two of those maps are from April 2024.
- **Shape of the trail maps.** `pipeline/shape.py` fits a camera to four painted maps. The middle miss is 1.2% to 3.2% of the map's width. At Park City, 225 of 227 pairs of runs are in the right order from left to right, but the slant of a run on the page does not show its pitch. The order rests on 23 runs there and the slant on 21. Only nine runs were followed on the other three maps. No map image or outline is in the repository.
- **Snow.** The model was compared with measured snow in Little Cottonwood Canyon (90 m cells only), the Pyrenees and Davos. In the Pyrenees it predicted the direction of the slope better than bare ground did. At Davos the result was mixed.
- **Terrain.** At one tile over Alta, the streamed terrain and USGS 3DEP differ by 0.32 m (standard deviation), with a constant 0.45 m offset. Both probably come from the same lidar.

## Limits

- The angle alone does not prove that a run leaves the fall line. In a gully such as Canis Lupis at Park City, the banks tilt but both lines follow the bottom.
- In the model, 2 m of snow turns the fall line by 1.6° at the middle place on the runs and by 6.5° or more at one place in ten. With the same 10 m smoothing, measured snow in the Pyrenees turned it by 4.2° to 6.0° where the model gave 2.3° to 2.9°. At Davos it was 1.4° to 2.7° against 1.2° to 1.4°. The model probably understates the change.
- Small screens use coarser terrain for the fall lines, so a line near a crest can take another way there than on a large screen.
- The snow model has no wind direction, grooming, skiers, cornices or avalanche debris.
- Bridges and tunnels are measured on the ground around them.
- The page depends on services that other people run. If the terrain does not load, the page links to the Day 21 maps.
- The posted value for Mt. Ogden Chute, 48.9°, is 43.4° on this terrain. The note has not been changed.

## Rebuild

`pipeline/terrain.py`, `match.py`, `measure.mjs`, `lines.py`, `lidar.py`, `recreate.py`, `official.py`, `shape.py` and `pack.mjs`, in that order. `lidar.py` downloads about 1 GB. The command is at the top of each file. `results.mjs` prints the tables.
