# Holmes's Zion in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/holmes-zion-3d/) and the refreshed [Day 6 in the explorer](/projects/30-day-map-challenge-explorer/?day=6). Both start from the [Day 6 map](/notes/holmes-zion-panorama/).

| The full scene | Day 6 in the explorer |
|---|---|
| ![A pen-and-ink view with a juniper on a rock ledge and Smithsonian Butte behind it.](screenshots/holmes-zion-crest.jpg) | ![The West Temple and Zion Canyon in ink and two tints.](screenshots/holmes-zion-explorer.jpg) |

## Decisions

- **Its own scene.** The page used to open the explorer's Day 6 world: 40 m ground, a blurred view and two labels in the wrong place. It now has its own drawing code and data from 1 m lidar outward.
- **A drawing, not a filter.** Each point gets strokes from its slope, light and distance. The strokes keep their width on the page at any zoom. A second pass adds outlines and lays the tints on paper.
- **The plate's own view.** At the crest, equal steps across are equal bearings, as on the plate. That lets the plate lie over the terrain. Away from the crest it is an ordinary camera.
- **The viewpoint moved 134 m west.** The published estimate stands among junipers, one of them 6.5 m tall and 2 m away, which block about 98 percent of the view. The page stands on open rock at 37.09349, -113.05781. Its skyline fits slightly better (mean miss 17.5 px against 19.1 px on the 4,800 px scan). The note gives its estimate an uncertainty of a few hundred meters, so the note still stands.
- **Heights start at 1.25 times.** The skyline from this spot fits best at 1.26. The top of the West Temple is about 1.5 times as high above the level line on the plate as in the terrain. The note gives 1.25 to 1.3 for the West Temple. The two numbers are not the same measure: the note fits the outline of the temple and lets the level line move, and that method gives 1.32 here.
- **Morning sun.** `9:30` on the slider. Shade on the plate agrees best with a sun in the southeast, about 40 to 50 degrees high, but the correlation is only 0.24.
- **Plants from lidar.** Each one is a high point in the returns above the ground. On cliffs these returns are often rock, so 9,802 were left out there, and 9 within 9 m of the viewpoint. Beyond the dense box around the ridge, the plants come from a thinner set of points, and fewer are kept with distance.
- **No height for the East Temple.** The highest ground near its published position is 7,115 feet, and the published height is 7,709 feet. The label is there without a number.
- **Data in the repository.** The scene loads about 10 MB. The plate and the photo add 2.2 MB when asked for.

## The explorer

Day 6 has new drawing code in the same style, no blur, and a view turned east so that the panel does not cover the temples. The labels for The Watchman and Bridge Mountain stood almost a kilometer from their summits and now use the positions in the full scene. The Zion Canyon label moved from the mouth, near Rockville, into the canyon. The terrain data did not change.

## Checks

| Check | Result |
|---|---|
| Heights at Smithsonian Butte, West Temple, Eagle Crags, The Watchman and Bridge Mountain | Within 30 feet of the published heights |
| Smithsonian Butte and the West Temple on the plate | Within 1 degree of their bearings from the viewpoint |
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

`viewpoint.py SOURCE search` scores the whole ridge.

## Sources

- W. H. Holmes, "The Temples and Towers of the Virgen", Atlas Sheet IV in C. E. Dutton, *Tertiary History of the Grand Cañon District*, 1882. Scan: Library of Congress, Geography and Map Division, [g4332gm.gnp00002](https://www.loc.gov/resource/g4332gm.gnp00002/?sp=5), image 5
- USGS 3D Elevation Program: 1 m models from 2016, 2018 and 2020 projects, 1/3 arc-second beyond them, and lidar points from UT_Southern_QL1_2018
- USDA National Agriculture Imagery Program, through The National Map
- USGS Geographic Names Information System
