# Panorama from Point Sublime in 3D, December 24, 2026

This note records the decisions and checks behind [the Point Sublime scene](/projects/point-sublime/). It uses the drawing code of [Holmes's Zion](/projects/holmes-zion-3d/) and the viewpoint from the [test of the summit method](holmes-viewpoints-2026-12-24.md).

![Holmes's second sheet on the left runs into the same view drawn from elevation data on the right.](screenshots/point-sublime-compare.jpg)

## Decisions

- **One view from three sheets.** Each sheet has its own scale, direction, horizon and stretch of heights, fitted to the summits on it (`fit.py`). They lie side by side around the horizon. The first two meet, and about 4.3 degrees are missing between the second and the third.
- **A standing spot on the rim.** The bearings meet at 387521, 4006638 (UTM 12), 34 m from the mapped point. The 1 m ground model shows the face of the cliff there. The page stands 23 m away at 387544, 4006634, on the rim, where the ground nearby stays at least 10 degrees below level across the sheets. The fits are for that spot.
- **Heights.** The sheets fit best at 1.10, 1.26 and 1.45 times true height. The page starts at 1.25. The sheets are squeezed or stretched upright to match the height in use, so they can be compared at true heights too.
- **Rock layers from mapped contacts.** The geologic map is at 1:100,000 and does not line up with the cliffs. `layers.py` takes the height of the ground wherever the map shows one layer against the next and fits a surface for each of ten contacts. All ten share one tilt and one set of folds, with small changes of thickness. Half of the points lie within 12 to 37 m of the surface, depending on the contact. Faults are smoothed over.
- **Colors from the sheets.** `inks.py` matches every point of a sheet to the ground it shows and takes three tones for each layer: shade, cliff and slope. The shades are drawn closer together than measured, and both tints are darkened slightly to make up for thinner pen lines. The two plant colors were picked by eye. The sky is a blurred copy of the skies on the sheets.
- **Light by view.** No one sun explains the shading. The best correlations are 0.15, 0.15 and 0.06, and the second would need a sun in the north. Each stop starts at an hour chosen by eye. After someone moves the slider, the hour stays.
- **Shared drawing code.** The viewer, ground, plants and shaders stay in `projects/holmes-zion-3d/` and take settings from `site.js`. The shaders have a `ROCKS` switch for the colored version.
- **Data in the repository.** The scene loads about 11 MB. The sheets and the photo add 3.5 MB when asked for.

## Checks

| Check | Result |
|---|---|
| Summits across the sheets, 20 in all | Half within 0.25 degrees. Isis Temple is off by 1.8 and Bill Williams Mountain by 1.5 |
| Shiva Temple and Isis Temple | Within 40 feet of their published heights |
| The Zion page before and after the shared code changed | One view identical, another within 4 of 255 in every pixel |

`tests/point-sublime.test.mjs` checks the heights, the fit of the sheets both ways, the order of the rock layers and 60 points on their contacts, the order of the colors, the pictures, the numbers in the text and the joins between grids. No real phone or slow computer has been tried.

## Rebuild

The scripts are in `projects/point-sublime/pipeline/`. The source files go in a working folder outside the repository, about 2 GB.

```sh
uv venv --python 3.13 VENV
uv pip install --python VENV numpy scipy pillow pyproj rasterio pyshp "laspy[lazrs]"
VENV/bin/python fetch.py SOURCE
VENV/bin/python fit.py SOURCE
VENV/bin/python layers.py SOURCE
VENV/bin/python plants.py SOURCE
VENV/bin/python inks.py SOURCE
VENV/bin/python build.py SOURCE
```

`fit.py` prints the numbers that `frame.py` holds.

## Sources

- W. H. Holmes, "Panorama from Point Sublime", Atlas Sheets XV to XVII in C. E. Dutton, *Tertiary History of the Grand Cañon District*, 1882. Scans: Library of Congress, Geography and Map Division, [g4332gm.gnp00002](https://www.loc.gov/resource/g4332gm.gnp00002/?sp=16), images 16 to 18
- G. H. Billingsley, [Geologic Map of the Grand Canyon 30' x 60' Quadrangle](https://pubs.usgs.gov/imap/i-2688/), USGS I-2688, 2000
- USGS 3D Elevation Program: 1 m models and lidar points from AZ_GrandCanyonNP_2019_B19, 1/3 arc-second beyond them
- USGS National Hydrography Dataset, USDA National Agriculture Imagery Program and USGS Geographic Names Information System, through The National Map
- [Smithsonian Libraries](https://library.si.edu/donate/adopt-a-book/atlas-accompany-monograph-tertiary-history-grand-canon-district), on the two figures
