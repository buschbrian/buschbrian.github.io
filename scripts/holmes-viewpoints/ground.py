"""Terrain for a Holmes viewpoint test: 10 m near the plate, 90 m beyond, NAD83 / UTM 12N.

  python ground.py SOURCE sublime|zion
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import sys

import numpy as np
from scipy.ndimage import map_coordinates

BEND = .87 / 12742000  # curve of the earth, less 13 percent for light that bends in the air
URL = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/{0}/TIFF/current/{1}/USGS_{0}_{1}.tif"
# west, north, cell, columns, rows
AREAS = {
  "sublime": {"near": (365000, 4036000, 10, 5500, 5500), "far": (230000, 4160000, 90, 3600, 3000)},
  "zion": {"near": (302500, 4131660, 10, 2816, 2816), "far": (260000, 4190000, 90, 1800, 1300)},
}


class Ground:
  def __init__(self, source, area):
    self.grids = [(np.load(Path(source) / f"{area}-{n}.npy"), *AREAS[area][n][:3]) for n in ("near", "far")]

  def __call__(self, x, y):
    x, y = np.broadcast_arrays(np.asarray(x, "f8"), np.asarray(y, "f8"))
    out = np.zeros(x.shape)
    for a, west, north, cell in reversed(self.grids):
      u, v = (x - west) / cell - .5, (north - y) / cell - .5
      m = (u > 0) & (v > 0) & (u < a.shape[1] - 1) & (v < a.shape[0] - 1)
      out[m] = map_coordinates(a, [v[m], u[m]], order=1)
    return out

  def top(self, x, y, reach):
    """The highest cell within reach, as east, north and height."""
    a, west, north, cell = self.grids[0]
    c, r, k = int((x - west) / cell), int((north - y) / cell), int(reach / cell)
    b = a[r - k:r + k + 1, c - k:c + k + 1]
    i, j = np.unravel_index(b.argmax(), b.shape)
    return west + (c - k + j + .5) * cell, north - (r - k + i + .5) * cell, float(b[i, j])


def fetch(source, area, name):
  import rasterio
  from pyproj import Transformer
  from rasterio.enums import Resampling
  from rasterio.transform import from_origin
  from rasterio.vrt import WarpedVRT
  west, north, cell, columns, rows = AREAS[area][name]
  to = Transformer.from_crs(26912, 4269, always_xy=True)
  lon, lat = to.transform([west, west + cell * columns] * 2, [north, north, north - cell * rows, north - cell * rows])
  tiles = [f"n{n}w{w}" for n in range(int(np.ceil(min(lat))), int(np.ceil(max(lat))) + 1) for w in range(int(np.ceil(-max(lon))), int(np.ceil(-min(lon))) + 1)]

  def one(tile):
    try:
      with rasterio.open(URL.format("13" if cell == 10 else "1", tile)) as s, WarpedVRT(s, crs="EPSG:26912", transform=from_origin(west, north, cell, cell), width=columns, height=rows,
          resampling=Resampling.bilinear if cell == 10 else Resampling.average, nodata=-9999) as v:
        return v.read(1)
    except rasterio.RasterioIOError as error:
      print(tile, error)
      return np.full((rows, columns), -9999, "f4")
  out = np.full((rows, columns), np.nan, "f4")
  with ThreadPoolExecutor(6) as pool:
    for a in pool.map(one, tiles):
      m = np.isnan(out) & (a > -500)
      out[m] = a[m]
  np.save(Path(source) / f"{area}-{name}.npy", out)
  print(area, name, tiles, "empty", round(float(np.isnan(out).mean()), 4), "heights", np.nanmin(out), np.nanmax(out))


if __name__ == "__main__":
  os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES")
  fetch(sys.argv[1], sys.argv[2], sys.argv[3])
