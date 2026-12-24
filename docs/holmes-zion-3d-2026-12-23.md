# Holmes's Zion in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/holmes-zion-3d/) and the refreshed [Day 6 in the explorer](/projects/30-day-map-challenge-explorer/?day=6). Both start from the [Day 6 map](/notes/holmes-zion-panorama/).

| The full scene | Day 6 in the explorer |
|---|---|
| ![A pen-and-ink view with a juniper on a rock ledge and Smithsonian Butte behind it.](screenshots/holmes-zion-crest.jpg) | ![The West Temple and Zion Canyon in ink and two tints.](screenshots/holmes-zion-explorer.jpg) |

## Decisions

- **Its own scene.** The page used to open the explorer's Day 6 world: 40 m ground, a blurred view and two labels in the wrong place. It now has its own drawing code and data from 1 m lidar outward.
- **A drawing, not a filter.** Each point gets strokes from its slope, light and distance. The strokes keep their width on the page at any zoom. A second pass adds outlines and lays the tints on paper.
- **The plate's own view.** At the crest, equal steps across are equal bearings, as on the plate. That lets the plate lie over the terrain. Away from the crest it is an ordinary camera.
- **The viewpoint moved 119 m west.** At the published estimate, trees and rock that the lidar recorded stand above eye level on 85 percent of the plate's bearings. The page stands at 37.09352, -113.05764, on open rock where nothing on those bearings rises above 7 degrees below level. Its skyline fits slightly better (mean miss 17.6 px against 19.1 px on the 4,800 px scan). Other clear spots along the crest fit almost as well, so this is one of several good candidates. It lies within the few hundred meters of uncertainty that the note gives.
- **The ground model hides rock.** It smooths away what looks like a tower of rock some 20 m west of this spot, with a top about 15 m above it. A first choice of viewpoint stood right beside that tower, which would have hidden Smithsonian Butte. `viewpoint.py SOURCE clear` therefore checks the highest lidar returns and not only the ground.
- **Heights start at 1.25 times.** From this spot the plate fits best at 1.24. The best stretch depends on the spot. Among the 20 clear spots that fit best it runs from 1.11 to 1.28, and from the published estimate this method gives 0.85. The note gives 0.96 for the whole skyline and 1.25 to 1.3 for the West Temple. Here the outline of the West Temple fits at 1.3, and its top stands 1.5 times as high above level on the plate as in the terrain. The page explains the difference in short.
- **Morning sun.** The page opens at 9:30. Shade on the plate agrees best with a sun in the east or southeast and disagrees with an afternoon sun, but the best correlation is only 0.23. `sun.py` makes this test.
- **Plants from lidar.** Each one is a high point in the returns above the ground, and lidar does not say what kind it is. The page calls them trees and shrubs. On cliffs these returns are often rock, so 9,802 were left out there, and 11 within 9 m of the viewpoint. Beyond the dense box around the ridge, the plants come from a thinner set of points, and fewer are kept with distance.
- **The East Temple.** The highest ground within 900 m of its published position is 7,115 feet, and the published height is 7,709 feet. The label marks that point, so it may not be the summit.
- **Data in the repository.** The scene loads about 10 MB. The plate and the photo add 2.2 MB when asked for.

## The explorer

Day 6 has new drawing code in the same style, no blur, and a view turned east so that the panel does not cover the temples. The labels for The Watchman and Bridge Mountain stood almost a kilometer from their summits and now use the positions in the full scene. The Zion Canyon label moved from the mouth, near Rockville, into the canyon. Its “likely viewpoint” is still the published estimate, 119 m from where the full scene stands. The terrain data did not change.

## Checks

| Check | Result |
|---|---|
| Heights at Smithsonian Butte, West Temple, Eagle Crags, The Watchman and Bridge Mountain | Within 30 feet of the published heights |
| Smithsonian Butte on the plate against the terrain, in height above level | 1.23 times, close to the 1.25 the page starts with |
| Data built again from new downloads | Three of the five terrain grids came out identical. The other two, the middle and far distance, differ by about 3 cm at the median. The aerial photo could not be downloaded again because the service was down, so it still comes from tiles saved earlier |
| Time for a frame while turning, 1440 by 900 at double resolution, M-series MacBook Pro | About 17 ms, the limit of the screen |
| Full drawing after the view stops | Under 1 second |

`tests/holmes-zion-3d.test.mjs` checks the heights, the distances in the text, the fit of the plate, the joins between grids and the sun. No real phone or slow computer has been tried. The phone layout was checked in an emulator on the same laptop.

## Rebuild

The scripts are in `projects/holmes-zion-3d/pipeline/`. The source files go in a working folder outside the repository.

```sh
uv venv --python 3.13 VENV
uv pip install --python VENV numpy scipy pillow pyproj rasterio "laspy[lazrs]"
VENV/bin/python fetch.py SOURCE
VENV/bin/python viewpoint.py SOURCE
VENV/bin/python plants.py SOURCE
VENV/bin/python build.py SOURCE
```

`viewpoint.py SOURCE clear` scores every open spot on the crest, and `sun.py SOURCE` tests the light.

## Sources

- W. H. Holmes, "The Temples and Towers of the Virgen", Atlas Sheet IV in C. E. Dutton, *Tertiary History of the Grand Cañon District*, 1882. Scan: Library of Congress, Geography and Map Division, [g4332gm.gnp00002](https://www.loc.gov/resource/g4332gm.gnp00002/?sp=5), image 5
- USGS 3D Elevation Program: 1 m models from 2016, 2018 and 2020 projects, 1/3 arc-second beyond them, and lidar points from UT_Southern_QL1_2018
- USDA National Agriculture Imagery Program, through The National Map
- USGS Geographic Names Information System
