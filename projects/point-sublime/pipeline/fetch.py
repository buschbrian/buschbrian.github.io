"""Download the sheets, terrain, lidar, photo, geologic map, rivers and place names into a working folder outside the repository.

  python fetch.py SOURCE                      everything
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
import zipfile

import laspy
import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT

from frame import GRIDS, LIDAR

SHEETS = "https://tile.loc.gov/image-services/iiif/service:gmd:gmd433m:g4332m:g4332gm:gnp00002:np0000{}/full/pct:50/0/default.jpg"
USGS = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/"
POINTS = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/AZ_GrandCanyonNP_1_2019/"
PHOTO = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox={},{},{},{}&bboxSR=32612&imageSR=32612&size=192,192&format=jpg&f=image"
NAMES = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/5/query?"
WATER = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/6/query?"
ROCKS = "https://pubs.usgs.gov/imap/i-2688/i-2688_shapefiles.zip"
source = Path(sys.argv[1])


def get(url, tries=6):
  for i in range(tries):
    try:
      return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-data-fetch/1.0"}), timeout=90).read()
    except OSError:
      if i == tries - 1:
        raise
      time.sleep(3)


def third(n, w):
  return f"{USGS}13/TIFF/current/n{n}w{w}/USGS_13_n{n}w{w}.tif"


DEGREES = [third(n, w) for n in (37, 36, 38, 35) for w in (113, 112, 114, 115, 111)]
METER = [f"{USGS}1m/Projects/AZ_GrandCanyonNP_2019_B19/TIFF/USGS_1M_12_x{x}y{y}_AZ_GrandCanyonNP_2019_B19.tif" for y in (401, 400, 402) for x in (38, 37, 39)]
# The first source that covers a cell is used.
SOURCES = {"near1": METER[:1], "near4": METER[:3] + DEGREES[:2], "canyon": METER + DEGREES[:2], "core": [third(n, w) for n in (37, 36) for w in (113, 112)], "far": DEGREES}


def terrain(name):
  west, north, cell, cols, rows, _ = GRIDS[name]
  how = Resampling.bilinear if name == "near1" else Resampling.average

  def part(job):
    path, row = job
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="2"), rasterio.open(path) as d:
      with WarpedVRT(d, crs="EPSG:26912", transform=from_origin(west, north, cell, cell), width=cols, height=rows, resampling=how, nodata=-9999) as v:
        return v.read(1, window=((row, min(rows, row + 256)), (0, cols)))

  out = np.full((rows, cols), -9999, "f4")
  with ThreadPoolExecutor(12) as pool:
    steps = range(0, rows, 256)
    strips = list(pool.map(part, [(path, row) for path in SOURCES[name] for row in steps]))
    for i in range(len(SOURCES[name])):
      a = np.concatenate(strips[i * len(steps):(i + 1) * len(steps)])
      out = np.where((out < -9000) & (a > -9000), a, out)
  assert (out > -9000).all(), f"{name} has gaps"
  np.save(source / f"{name}.npy", out)


def lidar(name):
  west, east, south, north, deepest = LIDAR[name]
  root = json.loads(get(POINTS + "ept.json"))["bounds"]
  size = root[3] - root[0]
  xs, ys = Transformer.from_crs(26912, 3857, always_xy=True).transform([west, west, east, east], [south, north, south, north])
  back = Transformer.from_crs(3857, 26912, always_xy=True)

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

  with ThreadPoolExecutor(12) as pool:
    parts = list(pool.map(part, sorted(k for k in keys if int(k.split("-")[0]) <= deepest)))
  np.savez(source / f"points-{name}.npz", points=np.concatenate([p for p, _ in parts]), kind=np.concatenate([k for _, k in parts]))


def photo():
  # Small tiles, because the service often gives up on large ones.
  west, north, *_ = GRIDS["core"]
  tiles = source / "photo"
  tiles.mkdir(exist_ok=True)

  def tile(job):
    r, c = job
    x, y = west + c * 2560, north - r * 2560
    file = tiles / f"{r}-{c}.jpg"
    if not file.exists():
      data = get(PHOTO.format(x, y - 2560, x + 2560, y))
      Image.open(io.BytesIO(data)).load()
      file.write_bytes(data)
    return r, c, Image.open(file).convert("RGB")

  whole = Image.new("RGB", (3072, 3072))
  with ThreadPoolExecutor(6) as pool:
    for r, c, image in pool.map(tile, [(r, c) for r in range(16) for c in range(16)]):
      whole.paste(image, (c * 192, r * 192))
  whole.save(source / "photo.png")


def ask(url, **more):
  return json.loads(get(url + urllib.parse.urlencode(dict(f="json", **more))))["features"]


def names():
  found = ask(NAMES, where="state_alpha='AZ'", geometry="-114,35,-111.4,37", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326, outFields="gaz_name")
  out = {}
  for f in found:
    g = f["geometry"]
    out.setdefault(f["attributes"]["gaz_name"], g["points"][0] if "points" in g else [g["x"], g["y"]])
  (source / "names.json").write_text(json.dumps(out))


def river():
  west, north, cell, cols, rows, _ = GRIDS["core"]
  found = ask(WATER, where="gnis_name='Colorado River'", geometry=f"{west},{north - rows * cell},{west + cols * cell},{north}", geometryType="esriGeometryEnvelope", inSR=26912, outSR=26912, outFields="gnis_name")
  (source / "river.json").write_text(json.dumps([p for f in found for p in f["geometry"]["paths"]]))


if __name__ == "__main__":
  source.mkdir(parents=True, exist_ok=True)
  jobs = {**{f"sheet{i}.jpg": lambda i=i: (source / f"sheet{i}.jpg").write_bytes(get(SHEETS.format(85 + i))) for i in (1, 2, 3)}, "rocks": lambda: zipfile.ZipFile(io.BytesIO(get(ROCKS))).extractall(source / "rocks"),
    "names.json": names, "river.json": river, **{f"{n}.npy": lambda n=n: terrain(n) for n in GRIDS}, **{f"points-{n}.npz": lambda n=n: lidar(n) for n in LIDAR}, "photo.png": photo}
  for file in sys.argv[2:] or jobs:
    if not (source / file).exists():
      jobs[file]()
    print(file, flush=True)
