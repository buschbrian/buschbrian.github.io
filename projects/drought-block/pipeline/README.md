# Drought block pipeline

Three scripts turn the weekly U.S. Drought Monitor shapefiles into the files in `../data/`. They need Python with numpy, scipy, numba, rasterio, geopandas and shapely. `WORK` is a folder outside the repository. It needs about 2 GB.

```sh
python fetch.py WORK    # yearly shapefiles, basins, states and coast
python raster.py WORK   # every week on a 250 m grid
python build.py WORK    # ../data/
```

`fetch.py` gets one file at a time and skips files it already has. To add new weeks, delete the current year's zip from `WORK` and run all three again. The results depend only on the source files.

The files are described in `docs/drought-block-2026-12-23.md`, and `../model.js` reads them.
