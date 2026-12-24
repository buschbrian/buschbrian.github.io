"""Put the elevation and the four geologic maps on one grid.

  uv run --python 3.13 --with numpy --with rasterio --with geopandas --with pyogrio python ground.py SOURCE WORK

SOURCE holds the USGS 1/3 arc-second tiles in dem/ and the unzipped Utah Geological Survey maps in x/.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys

import geopandas as gpd
import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
import rasterio

from frame import MAPS, WIDE, code

CELL = 12.5
source, work = Path(sys.argv[1]), Path(sys.argv[2])
work.mkdir(parents=True, exist_ok=True)
x0, y0, x1, y1 = WIDE
rows, cols = round((y1 - y0) / CELL), round((x1 - x0) / CELL)
grid = from_origin(x0, y1, CELL, CELL)


def tile(path):
  with rasterio.open(path) as s, WarpedVRT(s, crs=26912, transform=grid, width=cols, height=rows, resampling=Resampling.bilinear, nodata=-9999) as v:
    return v.read(1)


def units(name):
  path = next((source / "x").rglob(MAPS[name][1])) if name in ("srd", "sal") else next((source / "x" / Path(MAPS[name][0]).stem).rglob("geounits.shp"))
  g = gpd.read_file(path).set_crs(26712, allow_override=True).to_crs(26912)
  symbol = "UnitSymbol" if "UnitSymbol" in g else "UNITSYMBOL"
  g = g.cx[x0:x1, y0:y1]
  unknown = set()
  shapes = []
  for shape, s in zip(g.geometry, g[symbol]):
    try:
      shapes.append((shape, code(name, s)))
    except (ValueError, AttributeError):
      unknown.add(s)
  print(name, len(shapes), "unknown", unknown, flush=True)
  return rasterize(shapes, (rows, cols), fill=255, transform=grid, dtype="uint8")


with ThreadPoolExecutor(4) as pool:
  tiles, maps = pool.map(tile, sorted((source / "dem").glob("*.tif"))), pool.map(units, MAPS)
  z = np.full((rows, cols), np.nan, "f4")
  for part in tiles:
    keep = np.isnan(z) & (part > 0)
    z[keep] = part[keep]
  rock = np.full((rows, cols), 255, "u1")
  for part in maps:
    keep = (rock == 255) & (part != 255)
    rock[keep] = part[keep]
np.save(work / "z.npy", z)
np.save(work / "rock.npy", rock)
print(z.shape, "elevation", np.nanmin(z), np.nanmax(z), "missing", int(np.isnan(z).sum()), "unmapped", int((rock == 255).sum()))
