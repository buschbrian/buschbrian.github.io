"""Download the plate, terrain, lidar, photo and place names into a working folder outside the repository.

  python fetch.py SOURCE                      everything, about 700 MB
  python fetch.py SOURCE photo.png core.npy   only these files

A file that is already there is kept. The photo service is often busy. If it gives up, run the script again
and it goes on from the tiles it has.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import io
import json
import sys
import time
import urllib.parse
import urllib.request

import laspy
import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT

from frame import GRIDS, LIDAR

PLATE = "https://tile.loc.gov/image-services/iiif/service:gmd:gmd433m:g4332m:g4332gm:gnp00002:np000075/full/pct:50/0/default.jpg"
USGS = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/"
POINTS = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_UT_Southern_QL1_2018_LAS_2019/"
PHOTO = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox={},{},{},{}&bboxSR=32612&imageSR=32612&size=176,176&format=jpg&f=image"
NAMES = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/{}/query?"
PLACES = ["Smithsonian Butte", "The West Temple", "The East Temple", "Eagle Crags", "The Watchman", "Bridge Mountain", "Altar of Sacrifice", "Mount Kinesava", "Johnson Mountain", "Cougar Mountain",
  "Canaan Mountain", "The Great White Throne", "Angels Landing", "Parunuweap Canyon", "Zion Canyon", "Rockville", "Springdale", "Grafton"]
source = Path(sys.argv[1])


def get(url, tries=6):
  for i in range(tries):
    try:
      # The Library of Congress turns away Python's default client name.
      return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-data-fetch/1.0"}), timeout=60).read()
    except OSError:
      if i == tries - 1:
        raise
      time.sleep(3)


def third(tile):
  return f"{USGS}13/TIFF/current/{tile}/USGS_13_{tile}.tif"


def meter(project, tile, stem="USGS_one_meter_"):
  return f"{USGS}1m/Projects/{project}/TIFF/{stem}{tile}_{project}.tif"


DEGREES = [third(f"n{n}w{w}") for n in (37, 38) for w in (113, 114)]
SOUTH = meter("UT_Southern_QL1_2018", "x31y411")
# The first source that covers a cell is used.
SOURCES = {
  "near1": [SOUTH],
  "near4": [SOUTH, meter("UT_FEMA_FS_FlamingGorge_2020_B20", "x31y411", "USGS_1M_12_"), meter("UT_WashingtonCo_2016", "x31y411")],
  "towers": [meter(f"UT_ZionNP_{q}_2016", t) for q, t in (("QL1", "x32y412"), ("QL2", "x32y412"), ("QL2", "x31y412"), ("QL1", "x32y413"), ("QL2", "x32y413"), ("QL2", "x31y413"))]
    + [meter("UT_WashingtonCo_2016", t) for t in ("x31y412", "x32y412", "x31y413")],
  "core": DEGREES,
  "far": DEGREES,
}


def terrain(name):
  west, north, cell, cols, rows, _ = GRIDS[name]
  how = {"near1": Resampling.bilinear, "core": Resampling.cubic}.get(name, Resampling.average)

  def part(job):
    path, row = job
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4"), rasterio.open(path) as d:
      with WarpedVRT(d, crs="EPSG:32612", transform=from_origin(west, north, cell, cell), width=cols, height=rows, resampling=how, nodata=-9999) as v:
        return v.read(1, window=((row, min(rows, row + 256)), (0, cols)))

  out = np.full((rows, cols), -9999, "f4")
  with ThreadPoolExecutor(12) as pool:
    for path in SOURCES[name]:
      a = np.concatenate(list(pool.map(part, [(path, row) for row in range(0, rows, 256)])))
      out = np.where((out < -9000) & (a > -9000), a, out)
  assert (out > -9000).all(), f"{name} has gaps"
  np.save(source / f"{name}.npy", out)


def lidar(name):
  west, east, south, north, deepest = LIDAR[name]
  root = json.loads(get(POINTS + "ept.json"))["bounds"]
  size = root[3] - root[0]
  xs, ys = Transformer.from_crs(32612, 3857, always_xy=True).transform([west, west, east, east], [south, north, south, north])
  back = Transformer.from_crs(3857, 32612, always_xy=True)

  def hit(key):
    d, x, y, _ = map(int, key.split("-"))
    s = size / 2 ** d
    return root[0] + x * s < max(xs) and root[0] + (x + 1) * s > min(xs) and root[1] + y * s < max(ys) and root[1] + (y + 1) * s > min(ys)

  keys, pages, seen = set(), ["0-0-0-0"], set()
  while pages:
    page = pages.pop()
    if page in seen:
      continue
    seen.add(page)
    for key, count in json.loads(get(f"{POINTS}ept-hierarchy/{page}.json")).items():
      if hit(key):
        pages.append(key) if count == -1 else keys.add(key)

  def part(key):
    las = laspy.read(io.BytesIO(get(f"{POINTS}ept-data/{key}.laz")))
    x, y = back.transform(np.asarray(las.x), np.asarray(las.y))
    m = (x > west) & (x < east) & (y > south) & (y < north)
    return np.stack([x[m] - west, y[m] - south, np.asarray(las.z)[m]], 1).astype("f4"), np.asarray(las.classification)[m]

  with ThreadPoolExecutor(16) as pool:
    parts = list(pool.map(part, sorted(k for k in keys if int(k.split("-")[0]) <= deepest)))
  np.savez(source / f"points-{name}.npz", points=np.concatenate([p for p, _ in parts]), kind=np.concatenate([k for _, k in parts]))


def photo():
  # Small tiles, because the service often gives up on large ones.
  west, north, *_ = GRIDS["core"]
  tiles = source / "photo"
  tiles.mkdir(exist_ok=True)

  def tile(job):
    r, c = job
    x, y = west + c * 1760, north - r * 1760
    file = tiles / f"{r}-{c}.jpg"
    if not file.exists():
      file.write_bytes(get(PHOTO.format(x, y - 1760, x + 1760, y)))
    return r, c, Image.open(file).convert("RGB")

  whole = Image.new("RGB", (2816, 2816))
  with ThreadPoolExecutor(6) as pool:
    for r, c, image in pool.map(tile, [(r, c) for r in range(16) for c in range(16)]):
      whole.paste(image, (c * 176, r * 176))
  whole.save(source / "photo.png")


def names():
  found = {}
  where = "gaz_name IN (" + ",".join(f"'{n}'" for n in PLACES) + ") AND state_alpha='UT'"
  for layer in (3, 5):
    query = urllib.parse.urlencode(dict(where=where, outFields="gaz_name", outSR=4326, f="json"))
    for f in json.loads(get(NAMES.format(layer) + query))["features"]:
      g = f["geometry"]
      found[f["attributes"]["gaz_name"]] = g["points"][0] if "points" in g else [g["x"], g["y"]]
  assert set(PLACES) <= set(found), set(PLACES) - set(found)
  (source / "names.json").write_text(json.dumps({n: found[n] for n in PLACES}))


def plate():
  (source / "plate.jpg").write_bytes(get(PLATE))


if __name__ == "__main__":
  source.mkdir(parents=True, exist_ok=True)
  jobs = {"plate.jpg": plate, "names.json": names, **{f"{n}.npy": lambda n=n: terrain(n) for n in GRIDS}, **{f"points-{n}.npz": lambda n=n: lidar(n) for n in LIDAR}, "photo.png": photo}
  for file in sys.argv[2:] or jobs:
    if not (source / file).exists():
      jobs[file]()
    print(file, flush=True)
