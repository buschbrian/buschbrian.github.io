"""Download the sources for the western reservoirs scene into a work folder, about 7 GB in all.

  uv run --python 3.13 --with numpy --with rasterio --with geopandas python fetch.py WORK files|west|powell|mead

files comes first. The other three can then run side by side. A file that is already in WORK is not downloaded again.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
from shutil import copyfileobj
import sys
import time
from urllib.request import Request, urlopen
from zipfile import ZipFile

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="30", GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_MULTIRANGE="YES")
import geopandas as gpd  # noqa: E402
import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from rasterio.enums import Resampling  # noqa: E402
from rasterio.transform import from_origin  # noqa: E402
from rasterio.warp import reproject, transform_bounds  # noqa: E402
import shapely  # noqa: E402

ALBERS = "+proj=aea +lat_0=40 +lon_0=-112 +lat_1=34 +lat_2=46 +datum=NAD83 +units=m +no_defs"
STATES = "WA OR CA NV ID MT WY UT CO AZ NM".split()
TILE = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/current/{0}/USGS_1_{0}.tif"
EARTH = "https://naciscdn.org/naturalearth/10m/physical/"
RISE = "https://data.usbr.gov/rise/api/result?itemId={}&dateTime[after]=2025-11-01&dateTime[before]=2026-10-01&itemsPerPage=500"
HUC = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/1/query?where=huc2='{}'&outFields=huc2,name&f=geojson&outSR=4326&maxAllowableOffset=0.003&geometryPrecision=4"
FILES = {
  "base/states.zip": "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_500k.zip",
  **{f"base/huc-{code}.json": HUC.format(code) for code in range(14, 19)},
  **{f"base/{name}.zip": EARTH + name + ".zip" for name in ("ne_10m_rivers_lake_centerlines", "ne_10m_rivers_north_america", "ne_10m_lakes", "ne_10m_lakes_north_america")},
  # Daily lake levels from Reclamation: 508 is Lake Powell and 6123 is Lake Mead.
  "rise/508.json": RISE.format(508),
  "rise/6123.json": RISE.format(6123),
  # The bed of Lake Mead, USGS Open-File Report 03-320.
  "mead/present30m.zip": "https://pubs.usgs.gov/of/2003/of03-320/data/surfaces/utm11/present30m.zip",
}
POWELL = "https://www.sciencebase.gov/catalog/item/5c6c1e4be4b0fe48cb3e59e1?format=json"  # doi.org/10.5066/P9XX0J1Y
# 60 m frames around the lakes: map projection, left, top, width and height in meters.
FRAMES = {"powell": (26912, 438000, 4208000, 144000, 138000), "mead": (26911, 672000, 4068600, 168000, 107400)}


def ask(url, use, tries=5):
  """Open a link and hand it to use(). These servers are often busy, so try a few times."""
  request = Request(url, headers={"Accept": "application/vnd.api+json"} if "rise/api" in url else {"User-Agent": "Mozilla/5.0"})
  for left in reversed(range(tries)):
    try:
      with urlopen(request, timeout=60) as response:
        return use(response)
    except OSError as error:
      if left == 0 or 400 <= getattr(error, "code", 500) < 500:
        raise
      print("trying again:", url[:90], error, flush=True)
      time.sleep(5)


def download(name, url):
  path = work / name
  if path.exists():
    return
  path.parent.mkdir(parents=True, exist_ok=True)
  part = path.with_suffix(path.suffix + ".part")
  def write(response):
    with part.open("wb") as out:
      copyfileobj(response, out, 1 << 22)
  ask(url, write)
  part.rename(path)
  print(name, round(path.stat().st_size / 1e6, 1), "MB", flush=True)


def files():
  with ThreadPoolExecutor(6) as pool:
    list(pool.map(lambda item: download(*item), FILES.items()))
  for name in ("rise/508.json", "rise/6123.json"):
    assert len(json.loads((work / name).read_text())["data"]) >= 330, name + " is short"


def paste(out, z, transform, crs, left, top, cell, onto, how):
  """Warp one tile into the cells of a grid that are still empty."""
  rows, cols = z.shape
  z = np.where((z < -200) | (z > 5000), np.nan, z)
  l, b, r, t = transform_bounds(crs, onto, transform.c, transform.f + transform.e * rows, transform.c + transform.a * cols, transform.f, densify_pts=41)
  c0, c1 = max(0, int((l - left) / cell) - 1), min(out.shape[1], int((r - left) / cell) + 2)
  r0, r1 = max(0, int((top - t) / cell) - 1), min(out.shape[0], int((top - b) / cell) + 2)
  if c1 <= c0 or r1 <= r0:
    return
  new = np.full((r1 - r0, c1 - c0), np.nan, "f4")
  reproject(z, new, src_transform=transform, src_crs=crs, src_nodata=np.nan, dst_transform=from_origin(left + c0 * cell, top - r0 * cell, cell, cell),
    dst_crs=onto, dst_nodata=np.nan, resampling=how, num_threads=4)
  view = out[r0:r1, c0:c1]
  empty = np.isnan(view) & ~np.isnan(new)
  view[empty] = new[empty]


def west():
  """All of the West at 500 m, from the small copies inside the USGS 1 arc-second tiles."""
  cell, left, top, right, bottom = 500, -1180000, 1050000, 760000, -980000
  states = gpd.read_file(work / "base/states.zip")
  area = states[states.STUSPS.isin(STATES)].to_crs(4269).union_all()
  tiles = [f"n{n:02d}w{w:03d}" for n in range(31, 51) for w in range(102, 126) if area.intersects(shapely.box(-w, n - 1, -w + 1, n))]
  def read(name):
    try:
      with rasterio.open(TILE.format(name)) as s:
        z = s.read(1, out_shape=(451, 451), resampling=Resampling.average, masked=True).filled(np.nan).astype("f4")
        return z, s.transform * s.transform.scale(s.width / 451, s.height / 451), s.crs
    except rasterio.errors.RasterioIOError as error:
      print("no tile", name, error)  # a square that is all sea or all Mexico has no tile
  out = np.full(((top - bottom) // cell, (right - left) // cell), np.nan, "f4")
  with ThreadPoolExecutor(24) as pool:
    for tile in pool.map(read, tiles):
      if tile:
        paste(out, *tile, left, top, cell, ALBERS, Resampling.bilinear)
  save("west500", out)


def land(name):
  """The ground around one lake at 60 m, from the full 1 arc-second tiles."""
  crs, left, top, width, height = FRAMES[name]
  l, b, r, t = transform_bounds(crs, 4269, left, top - height, left + width, top, densify_pts=41)
  tiles = [(n, w) for n in range(int(np.floor(b)) + 1, int(np.ceil(t)) + 1) for w in range(-int(np.floor(l)), -int(np.ceil(r)), -1)]
  def read(tile):
    n, w = tile
    with rasterio.open(TILE.format(f"n{n:02d}w{w:03d}")) as s:
      window = rasterio.windows.from_bounds(max(l, -w), max(b, n - 1), min(r, 1 - w), min(t, n), s.transform).round_offsets().round_lengths()
      return s.read(1, window=window).astype("f4"), s.window_transform(window), s.crs
  out = np.full((height // 60, width // 60), np.nan, "f4")
  with ThreadPoolExecutor(12) as pool:
    for tile in pool.map(read, tiles):
      paste(out, *tile, left, top, 60, f"EPSG:{crs}", Resampling.average)
  return out


def powell():
  """The USGS model of the canyon and the bed of Lake Powell, with the land around it."""
  if not (work / "powell/tbdem.zip").exists():
    packed = next(f for f in ask(POWELL, json.load)["files"] if f["name"].endswith(".zip"))
    download("powell/tbdem.zip", packed.get("downloadUri") or packed["url"])
  tif = work / "powell/Lake_Powell_Topobathy_DEM_1m.tif"
  if not tif.exists():
    ZipFile(work / "powell/tbdem.zip").extractall(work / "powell")
  # The small copies are in a file next to this one, so GDAL has to look around in the folder.
  with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="FALSE"), rasterio.open(tif) as s:
    w, h = s.width // 16, s.height // 16
    z = s.read(1, out_shape=(h, w), masked=True).filled(np.nan).astype("f4")
    transform = s.transform * s.transform.scale(s.width / w, s.height / h)
  crs, left, top, width, height = FRAMES["powell"]
  out = np.full((height // 60, width // 60), np.nan, "f4")
  paste(out, z, transform, f"EPSG:{crs}", left, top, 60, f"EPSG:{crs}", Resampling.average)
  save("powell60", np.where(np.isnan(out), land("powell"), out))


def mead():
  """The newer land around Lake Mead, and the older model that has the bed of the lake."""
  save("mead-land", land("mead"))
  with ZipFile(work / "mead/present30m.zip") as packed:
    packed.extractall(work / "mead")
  with rasterio.open(work / "mead/present30m.asc") as s:
    z, transform = s.read(1).astype("f4"), s.transform
  crs, left, top, width, height = FRAMES["mead"]
  out = np.full((height // 60, width // 60), np.nan, "f4")
  paste(out, z, transform, f"EPSG:{crs}", left, top, 60, f"EPSG:{crs}", Resampling.average)
  save("mead-old", out)


def save(name, array):
  (work / "dem").mkdir(exist_ok=True)
  np.save(work / f"dem/{name}.npy", array)
  print(name, array.shape, "lowest", np.nanmin(array), "highest", np.nanmax(array), flush=True)


if __name__ == "__main__":
  work = Path(sys.argv[1])
  for part in sys.argv[2:]:
    globals()[part]()
