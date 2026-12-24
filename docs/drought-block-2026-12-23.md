# A block of drought, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/drought-block/) and Day 3 in the [30-day explorer](/projects/30-day-map-challenge-explorer/). Both use the area and measures of the [Day 3 maps](/notes/drought-in-western-basins/).

## Decisions

- **Height is time.** The floor is the map. Each weekly Drought Monitor map is one thin layer, from January 4, 2000 at the floor to December 15, 2026 at the top. A year is as tall as 58 km on the floor.
- **All 1,407 weeks.** The posted maps use the ten years that the Western Water Dashboard holds. The Drought Monitor archive goes back to 2000, so the block does too. The two weeks of February 2026 that the posted note lists as missing exist in the archive and are included.
- **The Monitor's own colors.** D0 to D4 use the official yellow, tan, orange, red and dark red. Light and shade change them on the solid. The map on top of the cut has flat color, so it matches the key.
- **D2 first, then D3.** The scene opens at D2, the class in the posted headline numbers. The five drought stops use D3, because at D2 most of the block joins into one shape.
- **The stops are measured.** A stop is a group of D3 and D4 cells that touch side by side or from one week to the next, on a 6 km grid. The text gives its dates, its weeks and its share of the land. It names no cause and no official event.
- **Crisp on top, smooth below.** The cut shows one week on a 2 km grid. The solid averages the maps into cells 6 km wide and two weeks tall, or 8 km and four weeks on phones.
- **Shares use the posted areas.** The basin areas behind the posted maps include about 1.2% coastal water. The scene uses the same areas so the numbers agree. On land alone, the October 27, 2026 share at D2 or worse would be 23.6% and not 23.3%.
- **Water cells.** The Monitor leaves out some open water. 364 of the 2 km cells take the class of the nearest mapped cell so the coast has no holes. This affects the picture and not the shares.
- **Ray marching, not a mesh.** The block is a 3D texture that the graphics card steps through, so the class and the week can change on every frame. The picture sharpens over 64 frames when it stops moving.
- **The explorer has less.** It has the class buttons and the time cut, and uses the phone-sized block. It reads the same files and adds none.

- **The view stays where it is put.** The first version gave the camera controls their tilt limits upside down, so any click or drag swung the view down to the horizon. The limits are angles of the line of sight from straight up.
- **The chart is the slider.** The band behind it, and the line beside the years, mark the dates of the mass in the text.

## Sources

| Data | Source |
|---|---|
| Weekly drought maps | U.S. Drought Monitor shapefiles, `droughtmonitor.unl.edu`, one zip for each year. December 27, 2022 is missing from its yearly zip and comes from the single-week file |
| Basins | USGS Watershed Boundary Dataset, 75 HUC-6 units |
| State areas and lines, coast, cities | U.S. Census Bureau: TIGERweb, cartographic boundary file 2024 |

The Drought Monitor is jointly produced by the National Drought Mitigation Center at the University of Nebraska-Lincoln, the U.S. Department of Agriculture, the National Oceanic and Atmospheric Administration and NASA. Data courtesy of NDMC. The credit on the posted Day 3 note does not list NASA.

## Results of the checks

| Check | Result |
|---|---|
| Weeks | 1,407, each 7 days after the last |
| October 27, 2026, basins with some D3 or D4 | 21 of 75, the same as the posted map |
| October 27, 2026, D2 or worse | 23.3%, the same |
| August 4, 2026, D2 or worse | 46.6%, posted as 47% |
| July 27, 2021, D2 or worse | 88.3%, posted as 88%. It is also the highest since 2000 |
| October 27, 2026, Jordan and Middle Snake-Powder | 98% and 96%, the same |
| October 27, 2026, basins at half or more | 15, the same |
| Every basin and class in the 520 posted weeks | Mean difference 0.009 points. Largest 0.31, except September 13, 2022 |
| Packed weeks against the source grids | No difference in six weeks and one full column |

In the week of September 13, 2022 the archive's shapefile and the series behind the posted maps differ by up to 1.6 points. The cause is not known. The scene uses the shapefile.

`tests/drought-block.test.mjs` repeats the counts and the shares from the packed files.

On an Apple M6 at 1440 by 900, the graphics card takes 7 to 10 ms for each frame, depending on the pixel ratio, and the scene stays at 60 frames per second. An emulated phone also stayed at 60 on the same computer. No real phone was tested.

## Files

| File in `projects/drought-block/data/` | Contents |
|---|---|
| `weeks.gz`, 2.5 MB | Every week on the 2 km grid, stored as changes from the week before |
| `shares.gz` | Share of each basin and of the West at each class, every week |
| `edge.gz` | Distance to the edge of the block |
| `basins.gz`, `lines.gz` | The basin of each cell, and the lines |
| `facts.json` | Dates, names, cities and the drought stops |

## Rebuild

The scripts and their steps are in `projects/drought-block/pipeline/`.

The address keeps the view, class, week and core sample, such as `?view=y2020&class=D4&week=2021-07-27`. `?tier=low` opens the phone version. The card image is a screenshot with `?view=all&shot&cam=207,20,520,0.44`, where `shot` hides the controls.
