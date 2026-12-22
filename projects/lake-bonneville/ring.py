"""Fetch 360 m terrain for the ring of country around the basin.

Run: uv run --with rasterio --with numpy --with pyproj python ring.py OUT_DIR
The tiles stay in OUT_DIR, so a second run does not download them again.
"""
import json
from pathlib import Path
import sys
import time
import urllib.parse
import urllib.request

import numpy as np
from pyproj import CRS, Transformer
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject

SERVICE = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
# The same Albers projection as the lake model, centered on the basin.
ALBERS = CRS.from_proj4("+proj=aea +lat_0=40.2 +lon_0=-112.75 +lat_1=38 +lat_2=42 +datum=NAD83 +units=m +no_defs")
CELL = 360
LEFT, TOP, COLS, ROWS = -560000, 659200, 3112, 3712

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
to_lonlat = Transformer.from_crs(ALBERS, "EPSG:4326", always_xy=True)
x, y = np.meshgrid(np.linspace(LEFT, LEFT + COLS * CELL, 60), np.linspace(TOP, TOP - ROWS * CELL, 60))
lon, lat = to_lonlat.transform(x.ravel(), y.ravel())
west, east, south, north = lon.min() - .05, lon.max() + .05, lat.min() - .05, lat.max() + .05
step = .0036

dem = np.full((ROWS, COLS), np.nan, "f4")
grid = from_origin(LEFT, TOP, CELL, CELL)
for i, a in enumerate(np.linspace(west, east, 5)[:-1]):
  for j, b in enumerate(np.linspace(south, north, 5)[:-1]):
    box = [a, b, a + (east - west) / 4 + step * 4, b + (north - south) / 4 + step * 4]
    path = out / f"ring_{i}{j}.tif"
    if not path.exists():
      size = f"{round((box[2] - box[0]) / step)},{round((box[3] - box[1]) / step)}"
      query = urllib.parse.urlencode(dict(bbox=",".join(map(str, box)), bboxSR=4326, imageSR=4326, size=size,
        format="tiff", pixelType="F32", interpolation="RSP_BilinearInterpolation", f="image"))
      for attempt in range(6):
        try:
          with urllib.request.urlopen(SERVICE + "?" + query, timeout=300) as response:
            data = response.read()
          assert data[:2] in (b"II", b"MM"), data[:120]
          path.write_bytes(data)
          break
        except Exception as error:
          print("retry", path.name, error, flush=True)
          time.sleep(5 * (attempt + 1))
    with rasterio.open(path) as src:
      tile = src.read(1).astype("f4")
      tile[(tile < -500) | (tile > 6000)] = np.nan
      warped = np.full_like(dem, np.nan)
      reproject(tile, warped, src_transform=src.transform, src_crs=src.crs, src_nodata=np.nan,
        dst_transform=grid, dst_crs=ALBERS, dst_nodata=np.nan, resampling=Resampling.bilinear)
      dem = np.where(np.isfinite(dem), dem, warped)
assert np.isfinite(dem).all(), np.isnan(dem).mean()
np.save(out / "ring.npy", dem)
(out / "ring.json").write_text(json.dumps(dict(cols=COLS, rows=ROWS, cell=CELL, left=LEFT, top=TOP)))
print("ring", dem.shape, dem.min(), dem.max())
