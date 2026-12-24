# San Rafael Swell in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/san-rafael-swell/). It starts from the [Day 27 map](/notes/shading-the-san-rafael-swell/) and uses almost the same frame. The south edge is 2.3 km farther north, because the detailed geologic maps stop at 38.5 degrees.

| Cut open at four times the true height | The San Rafael Reef |
|---|---|
| ![The block cut open, with bent layers and the missing rock drawn faintly above.](screenshots/san-rafael-swell-cut.jpg) | ![Pale Navajo Sandstone standing on edge along the San Rafael Reef.](screenshots/san-rafael-swell-reef.jpg) |

## Decisions

- **The missing rock is the subject.** The Day 27 map compared two ways to shade the ground. A flat map cannot show that the Swell is a fold with its top gone, so the 3D page puts the layers back, bends them, wears them down and cuts through them.
- **One fold for all layers.** `fold.py` fits one surface, the top of the Navajo Sandstone, and the thickness of the rock between it and each other contact. The points are places where a mapped contact crosses the elevation model, thinned to one per 250 m. Contacts that disagree with their neighbors, such as those at faults, count less.
- **Published thicknesses guide the fit.** Where a layer slopes with the ground, its outcrop cannot tell thickness from dip. Without this help, the fit made the Carmel Formation 29 m thick at the middle of the map. The ranges are in `fold.py`.
- **The published contours test the fit first.** They are left out of the test fit and used in the final one.
- **A label in the source data looks wrong.** Map 267DM has a second set of structure contours labeled "drawn on top of Chinle Formation". Where those lines pass within 300 m of the contacts mapped in the same publication, they match the base of the Chinle (median difference 2 m) and lie 96 m below its top. The fit uses them as the base. The Utah Geological Survey has not confirmed this.
- **The stop at the Mancos Shale.** The Mesaverde Group and younger rock near the plateau are drawn where they are today, but are not put back over the dome. Some of that rock was laid down while the Swell was rising, so a simple stack would be wrong.
- **How the ground wears away is drawn.** A level surface sinks and slowly takes the shape of today's ground. It gives the right rings of rock, but it is not a model of erosion.
- **Height.** The page opens at twice the true height and the cut opens at four times. The true height is one button away.
- **Small screens.** They average the ground to 50 m cells to save memory. Larger screens use 25 m.
- **Data in the repository.** The grids take 8 MB in three files, so nothing loads from Cloudflare R2.

## Results of the checks

| Check | Result |
|---|---|
| Contacts in 10 km squares left out of the fit, more than 2 km from any point used, 14 layers | Median miss 25 to 54 m; nine in ten within 86 to 232 m |
| Base of the Chinle contours, not used in the test fit | Median miss 19 m, bias 5 m, 2,634 points |
| Top of the Navajo contours, not used in the test fit | Median miss 63 m, bias -50 m, 5,115 points |
| Same Navajo contours within 2 km of a mapped contact | Median bias -15 m |
| Layer at the ground on bare rock | Same as the map for 87%, within one layer for 99.8% |
| Rock missing up to the top of the Mancos Shale | About 2,460 cubic miles, up to 7,800 feet |

The smoothing was chosen with the same left-out squares, so those misses may be slightly low for new ground.

The Navajo contours fit worse in the southeast desert, where the rock is buried and only the contours describe it. The final fit uses them, so that part follows the published lines.

The largest misses are in the Upper Mancos and Mesaverde, which crop out only along the west and north edges. Their height over the middle of the Swell is the least certain part of the scene.

The steepest slope of the fitted surface is 32 degrees. USGS Bulletin 1239 reports beds that are vertical and overturned near Straight Wash. A 500 m grid cannot show that.

`tests/san-rafael-swell.test.mjs` checks the summits against the poster, the order of the layers, the story, the layer at the ground and the numbers in the page text.

## Rebuild

The scripts are in `projects/san-rafael-swell/pipeline/`. The source files go in a working folder outside the repository.

```sh
python3 fetch.py SOURCE
uv run --python 3.13 --with numpy --with rasterio --with geopandas --with pyogrio python ground.py SOURCE WORK
uv run --python 3.13 --with numpy --with scipy --with geopandas --with pyogrio python fold.py SOURCE WORK
uv run --python 3.13 --with numpy --with scipy --with geopandas --with pyogrio python build.py WORK
```

The last three steps take about half a minute on an M6 MacBook Pro.

## Sources

- Utah Geological Survey: Map 267DM (San Rafael Desert), Open-File Report 642 (east half of Salina, interim), Open-File Report 440DM (Huntington) and Map 212DM (Manti)
- USGS 3D Elevation Program, 1/3 arc-second
- USGS Bulletin 1239, Geology, Altered Rocks and Ore Deposits of the San Rafael Swell
- Start of the bending: Cross (2016), a University of New Orleans thesis, dates uplift to 78 million years ago in the south of the Swell and 75 million in the north. Read in the abstract.
- End of the bending: 58 or 50 million years ago in published reviews of the Colorado Plateau. These came from search excerpts, not from the full papers.
