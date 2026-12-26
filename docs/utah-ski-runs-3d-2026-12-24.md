# Day 21 ski runs in 3D, December 24, 2026

The old scene drew the runs in the shared explorer. Readers of the Day 21 maps said that the line of a ski run and the fall line are not the same, and that the fall line depends on snow. The new scene, at [projects/utah-ski-runs-3d](../projects/utah-ski-runs-3d/), shows one run at a time and which way the ground pulls a skier on it.

A first version colored all runs of a resort by their angle off the fall line. It was hard to read at that size, and the angle down the middle can mislead: Devil's Friend at Park City is 4° off the fall line, but it follows a low ridge, and 100 of 110 balls that start on it roll off the sides. That version is commit `6cc4fed7`.

## Decisions

- **One run is the main view.** Lists by shape and two pickers are the way in. The whole resort is a second view, colored by the same shapes.
- **Tilt instead of the off angle.** Tilt is how steeply the ground falls to the skier's right or left. `pull.js` measures it at nine places across the run, about every 5 m.
- **Four shapes.** A row is sideways when the fall line in its middle points 20° or more away from the run, the ground tilts by 4° or more, and the edges lean by less than that. It is a trough when the edges lean in by 5° or more, a ridge when they fall away by as much, and straight otherwise. The limits are a choice. With 30° and 5° for sideways, 42% of the length is straight and 37% sideways. A flat limit of 10° of tilt was tried first and dropped: it called gentle runs straight even where the ground pulled 35° to one side.
- **Balls.** Rows of five, 30 m apart or a fiftieth of the run on long ones. Each follows the steepest way for 100 m or to the foot of the run. They have no speed. `pull.mjs` counts them for every run with the module that the page uses, so the lists and the page agree.
- **Edges and trees.** `near.py` reads both from lidar where there is some and from the Meta canopy map elsewhere, 1.4 MB for all 14 resorts. Only the file for the chosen resort loads, at most 0.4 MB. Where no edge was found, the run is 18 m wide on that side and its edge is a broken line.
- **Stream the heavy data.** Terrain comes from Mapterhorn and photos from the USGS National Map. The first view loads about 12 MB, most of it terrain.
- **Bare ground for the numbers.** The snow button adds the usual March 1 depth of the nearest station and says how many balls go another way.
- **Slow work goes to workers.** Decoding tiles, smoothing, snow and the balls run off the page's own thread. The picture rests when nobody touches it.
- **Say when a source fails.** A tile server that sends nothing for 15 seconds counts as failed. The page then offers to try again. Photos never take every download slot. Without photos, the ground is drawn as plain snow, with a note.
- **One name is left out.** One run at Alta has a slur in its OpenStreetMap name. The data leaves that name blank, so both ski scenes show a run with no name. Three creek names on Day 24 are blank for the same reason.

## What was measured

| Rating | Runs | Middle pitch along the run | Middle slope of the ground, same 100 m | Middle angle off the fall line |
|---|---|---|---|---|
| Green | 215 | 12.6° | 15.0° | 33° |
| Blue | 600 | 19.7° | 20.8° | 19° |
| Black | 600 | 28.1° | 29.2° | 17° |
| Double black | 193 | 34.9° | 36.4° | 22° |

| Rating | Straight | Sideways | Trough | Ridge |
|---|---|---|---|---|
| Green | 27% | 59% | 10% | 4% |
| Blue | 37% | 43% | 13% | 8% |
| Black | 38% | 42% | 12% | 8% |
| Double black | 28% | 52% | 13% | 7% |
| All | 34% | 46% | 12% | 7% |

- The second table is by length of the longest part of each run. By count, 678 runs are mostly straight, 740 sideways, 139 trough and 51 ridge. Even on the straight ones, most of the balls leave the run on 423, because small turns add up over 100 m.
- 56% of the measured length is within 30° of the fall line, and 35% is within 15°.
- At the steepest 100 m, the ground is 0.5° steeper than the run in the middle case. 143 runs differ by more than 5°.
- 1,558 of the 1,608 pitches are within 1° of the posted values.
- The ground is smoothed over 10 m. Between no smoothing and 40 m, the middle angle for all runs together moves from 19.5° to 18.2°. By rating it moves more: from 26.5° to 35.9° for green and from 23.9° to 18.5° for double black.

## Checks

- **Position of the lines.** `pipeline/lines.py` looks for tree edges beside each line. 805 runs are on a cut run, 20 may be to one side, 67 pass through trees and 37 are glades. 663 are on open ground and 16 are unclear, so those 679 could not be checked. The middle distance from the center of the opening is 3.0 m.
- **Lidar.** `pipeline/recreate.py` traces openings in the forest from USGS lidar at nine resorts, without using the mapped lines. It found 448 openings, 150 km in all, and 89% of that length is on a mapped run. By length it finds only 19% of the mapped runs that were checked, and 27% of those that lidar shows as cut, so it cannot prove that the map is complete. Of 1,159 runs checked, 766 are on the cut run, with a middle offset of 2.0 m. On the 346 runs where the angle could be compared, it typically changes by 3.2° for one run and hardly at all in total: 302 runs are within 30° on the mapped line and 299 on the traced one. By eye, 5 of the 41 openings without a mapped run look like cut runs, so that list is not published as missing runs.
- **Left and right.** A separate script worked out the tilt of three runs from the lidar ground and got the same sides and nearly the same angles. The names also fit: most runs in the ridge list are called a ridge, and the most sideways ones are traverses and roads before those are left out.
- **Resort ratings.** `pipeline/official.py` compares the names and ratings that the resorts give with OpenStreetMap. 1,291 of 1,352 matched runs agree. Mappers may have copied the resorts, so this is not independent. Three resorts were read from their maps by eye, and two of those maps are from April 2024.
- **Shape of the trail maps.** `pipeline/shape.py` fits a camera to four painted maps. The middle miss is 1.2% to 3.2% of the map's width. At Park City, 225 of 227 pairs of runs are in the right order from left to right, but the slant of a run on the page does not show its pitch. The order rests on 23 runs there and the slant on 21. Only nine runs were followed on the other three maps. No map image or outline is in the repository.
- **Snow.** The model was compared with measured snow in Little Cottonwood Canyon (90 m cells only), the Pyrenees and Davos. In the Pyrenees it predicted the direction of the slope better than bare ground did. At Davos the result was mixed.
- **Terrain.** At one tile over Alta, the streamed terrain and USGS 3DEP differ by 0.32 m (standard deviation), with a constant 0.45 m offset. Both probably come from the same lidar.

## Limits

- Nobody has compared this with GPS tracks of skiers.
- The width of a run on open ground is assumed, and so is the number of balls that stay on it.
- In the model, 2 m of snow turns the fall line by 1.6° at the middle place on the runs and by 6.5° or more at one place in ten. With the same 10 m smoothing, measured snow in the Pyrenees turned it by 4.2° to 6.0° where the model gave 2.3° to 2.9°. At Davos it was 1.4° to 2.7° against 1.2° to 1.4°. The model probably understates the change.
- The snow model has no wind direction, grooming, skiers, cornices or avalanche debris.
- Bridges and tunnels are measured on the ground around them.
- The page depends on services that other people run. If the terrain does not load, the page links to the Day 21 maps.
- The posted value for Mt. Ogden Chute, 48.9°, is 43.4° on this terrain. The note has not been changed.

## Rebuild

`pipeline/terrain.py`, `match.py`, `measure.mjs`, `lines.py`, `lidar.py`, `recreate.py`, `official.py`, `shape.py`, `pack.mjs`, `near.py` and `pull.mjs`, in that order. `lidar.py` downloads about 1 GB. The command is at the top of each file. `results.mjs` prints the tables.
