"""Save the source data for build.py in a working folder outside the repository.

  uv run --python 3.13 --with numpy --with rasterio --with geopandas --with pyogrio \
    python fetch.py WORK [river]

For each river this writes WORK/<river>.npy, the USGS 1 m elevation averaged to 5 m cells, and
WORK/<river>-line.gpkg, the main channel from the National Hydrography Dataset. frames.json holds
the map frame, the elevation tiles and the hydrography basins of each river.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import sys

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
from rasterio.enums import Resampling
from rasterio.windows import from_bounds
import shapely

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="3")
BUCKET = "https://prd-tnm.s3.amazonaws.com/"
CELL = 5  # m


def tile(frame, key):
  """One elevation tile, cut to the frame and averaged to 5 m, with its place in the frame."""
  x0, y0, x1, y1 = frame["box"]
  with rasterio.open(f"/vsicurl/{BUCKET}{key}") as source:
    assert source.crs.to_epsg() == frame["epsg"], (key, source.crs)
    left, bottom, right, top = source.bounds
    west, south = (max(a, int(np.ceil(b / CELL) * CELL)) for a, b in ((x0, left), (y0, bottom)))
    east, north = (min(a, int(np.floor(b / CELL) * CELL)) for a, b in ((x1, right), (y1, top)))
    if west >= east or south >= north:
      return None
    z = source.read(1, window=from_bounds(west, south, east, north, source.transform),
                    out_shape=((north - south) // CELL, (east - west) // CELL),
                    resampling=Resampling.average, masked=True).filled(np.nan).astype("f4")
  z[(z < -100) | (z > 5000)] = np.nan
  return (west - x0) // CELL, (y1 - north) // CELL, z


def ground(frame, pool):
  """The whole frame. Where surveys overlap, the one listed first in frames.json is kept."""
  x0, y0, x1, y1 = frame["box"]
  out = np.full(((y1 - y0) // CELL, (x1 - x0) // CELL), np.nan, "f4")
  for part in pool.map(lambda key: tile(frame, key), frame["tiles"]):
    if part:
      col, row, z = part
      view = out[row:row + z.shape[0], col:col + z.shape[1]]
      empty = np.isnan(view)
      view[empty] = z[empty]
  return out


def channel(frame):
  """The flowlines that carry the river's name near the frame."""
  near = gpd.GeoSeries([shapely.box(*frame["box"])], crs=frame["epsg"]).buffer(5000).to_crs(4269).total_bounds
  lines = pd.concat([
    gpd.read_file(f"/vsizip//vsicurl/{BUCKET}StagedProducts/Hydrography/NHD/HU8/GPKG/NHD_H_{basin}_HU8_GPKG.zip/NHD_H_{basin}_HU8_GPKG.gpkg",
                  layer="NHDFlowline", bbox=tuple(near), columns=["gnis_name"])
    for basin in frame["basins"]])
  lines = lines[lines.gnis_name == frame["name"]].to_crs(frame["epsg"])
  lines["geometry"] = lines.geometry.force_2d()
  return lines


if __name__ == "__main__":
  work = Path(sys.argv[1])
  work.mkdir(parents=True, exist_ok=True)
  frames = json.loads((Path(__file__).parent / "frames.json").read_text())
  with ThreadPoolExecutor(12) as pool:
    for river in sys.argv[2:] or frames:
      channel(frames[river]).to_file(work / f"{river}-line.gpkg")
      z = ground(frames[river], pool)
      np.save(work / f"{river}.npy", z)
      print(river, z.shape, "missing", int(np.isnan(z).sum()), flush=True)
