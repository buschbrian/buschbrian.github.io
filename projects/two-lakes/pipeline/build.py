"""Build the daily lake levels and the six close-up grids for the two lakes scene.

  uv run --python 3.13 --with numpy --with scipy --with numba --with rasterio --with geopandas --with pillow \
    python build.py WORK levels|closeups

The whole lakes come from the western reservoirs scene. Its fetch.py puts the two lake beds in WORK:
  python ../../western-reservoirs-3d/pipeline/fetch.py WORK files powell mead
"""
from concurrent.futures import ThreadPoolExecutor
import gzip
import importlib.util
import json
from pathlib import Path
import sys
from urllib.request import urlopen

import numpy as np
from PIL import Image
from pyproj import Transformer
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.warp import transform_bounds
from rasterio.windows import from_bounds
from scipy.ndimage import distance_transform_edt

HERE = Path(__file__).resolve().parents[1]
DAY1 = HERE.parent / "western-reservoirs-3d"
sys.path.insert(0, str(HERE.parent / "lake-bonneville"))
import relief  # noqa: E402

spec = importlib.util.spec_from_file_location("day1_fetch", DAY1 / "pipeline/fetch.py")
day1 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(day1)

DATA = HERE / "data"
FT = .3048
# The same snapshot as the Day 2 note.
LEVELS = "https://raw.githubusercontent.com/buschbrian/western-water-dashboard/6c90fbecf7c73e10dd1479fe98dfa19898c3d36f/elevation_history.json"
FINE = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/{0}/USGS_13_{0}.tif"
CELL, SIDE = 12, 1280  # meters, and cells along one side
STEP = .1  # height steps in meters under the full lake
# Place: lake, latitude and longitude of the middle.
PLACES = {
  "wahweap": ("powell", 36.985, -111.480),
  "bullfrog": ("powell", 37.500, -110.735),
  "hite": ("powell", 37.830, -110.430),
  "boulder": ("mead", 36.075, -114.795),
  "overton": ("mead", 36.440, -114.365),
  "pearce": ("mead", 36.110, -114.045),
}
# Each dam as a wall between two points, with the height of its crest in feet.
WALLS = {"powell": ((456600, 4088060), (457170, 4088060), 3715), "mead": ((703770, 3988320), (703992, 3987900), 1232)}


def levels():
  path = work / "elevation_history.json"
  if not path.exists():
    path.write_bytes(urlopen(LEVELS, timeout=60).read())
  out = {}
  for lake in json.loads(path.read_text())["reservoirs"]:
    feet = np.array(lake["values"])
    whole = np.round(feet * 100).astype(int)
    assert np.abs(whole / 100 - feet).max() < 1e-6
    # Hundredths of a foot: the first day, then the change on each later day.
    out[lake["name"].split()[-1].lower()] = dict(start=lake["start"], end=lake["end"], steps=[int(whole[0]), *np.diff(whole).tolist()])
  (DATA / "levels.json").write_text(json.dumps(out, separators=(",", ":")))
  print({k: (v["start"], v["end"], len(v["steps"])) for k, v in out.items()})


def land(epsg, left, top):
  """The newest 10 m land model for one frame."""
  size = CELL * SIDE
  l, b, r, t = transform_bounds(epsg, 4269, left, top - size, left + size, top, densify_pts=21)
  tiles = [(n, w) for n in range(int(np.floor(b)) + 1, int(np.ceil(t)) + 1) for w in range(-int(np.floor(l)), -int(np.ceil(r)), -1)]
  out = np.full((SIDE, SIDE), np.nan, "f4")
  pad = .002
  for n, w in tiles:
    with rasterio.open(FINE.format(f"n{n:02d}w{w:03d}")) as s:
      window = from_bounds(max(l - pad, -w), max(b - pad, n - 1), min(r + pad, 1 - w), min(t + pad, n), s.transform).round_offsets().round_lengths()
      day1.paste(out, s.read(1, window=window).astype("f4"), s.window_transform(window), s.crs, left, top, CELL, f"EPSG:{epsg}", Resampling.bilinear)
  return out


def powell(left, top):
  size = CELL * SIDE
  with rasterio.open(work / "powell/Lake_Powell_Topobathy_DEM_1m.tif") as s:
    window = from_bounds(left, top - size, left + size, top, s.transform)
    bed = s.read(1, window=window, out_shape=(SIDE, SIDE), boundless=True, masked=True, resampling=Resampling.average).filled(np.nan).astype("f4")
  bed[(bed < 500) | (bed > 4000)] = np.nan
  ground = land(26912, left, top)
  return np.where(np.isnan(bed), ground, bed), float(np.isnan(bed).mean())


def mead(left, top):
  ground = land(26911, left, top)
  with rasterio.open(work / "mead/present30m.asc") as s:
    z, transform = s.read(1).astype("f4"), s.transform
  bed = np.full((SIDE, SIDE), np.nan, "f4")
  day1.paste(bed, z, transform, "EPSG:26911", left, top, CELL, "EPSG:26911", Resampling.bilinear)
  # The land model is flat where the lake stood on the day of a survey. Neighboring surveys
  # met the lake at different levels, so look for every height that many cells share.
  step = np.round(ground * 100).astype("i8")
  values, counts = np.unique(step[ground < 1229 * FT], return_counts=True)
  flats = values[counts > 2000]
  water = np.isin(step, flats)
  if len(flats) > 1:
    # Where two surveys meet over water, the land model ramps from one level to the other.
    near = np.sum([distance_transform_edt(step != v) < 20 for v in flats], axis=0) > 1
    water |= near & (ground < flats.max() / 100 + .1)
  print("  flat water at", [round(float(v) / 100 / FT, 1) for v in flats], "feet", flush=True)
  return np.where(water, np.fmin(bed, ground), ground), float(water.mean())


def closeup(name):
  lake, lat, lon = PLACES[name]
  epsg = {"powell": 26912, "mead": 26911}[lake]
  x, y = Transformer.from_crs(4326, epsg, always_xy=True).transform(lon, lat)
  left, top = (int(round((v + d) / 60) * 60) for v, d in ((x, -CELL * SIDE / 2), (y, CELL * SIDE / 2)))
  info = json.loads((DAY1 / "data/scene.json").read_text())["lakes"][lake]
  z, note = globals()[lake](left, top)
  assert not np.isnan(z).any(), name
  (x0, y0), (x1, y1), crest = WALLS[lake]
  gx, gy = np.meshgrid(left + (np.arange(SIDE) + .5) * CELL, top - (np.arange(SIDE) + .5) * CELL)
  t = np.clip(((gx - x0) * (x1 - x0) + (gy - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)
  near = np.hypot(gx - x0 - t * (x1 - x0), gy - y0 - t * (y1 - y0)) < 22
  z[near] = np.maximum(z[near], crest * FT + info["datum"])
  zero, knee = float(np.floor(z.min())), info["full"] * FT + info["datum"] + 4
  codes = np.where(z < knee, np.round((z - zero) / STEP), np.round((knee - zero) / STEP) + np.round(z - knee)).astype("i4")
  return name, lake, dict(corner=[left, top], zero=zero, knee=round(knee, 3)), codes, z, note


def pack(values):
  """The same packing as the other lake grids. See unpack in lake-bonneville/model.js."""
  d = values.astype("i4")
  d[:, 1:] = np.diff(d, axis=1)
  d[1:] = np.diff(d, axis=0)
  code = (d << 1) ^ (d >> 31)
  assert code.max() < 65536
  return gzip.compress((code >> 8).astype("u1").tobytes() + (code & 255).astype("u1").tobytes(), 9, mtime=0)


def closeups():
  out = {}
  relief.RELIEF = 4
  with ThreadPoolExecutor(6) as pool:
    for name, lake, info, codes, z, note in pool.map(closeup, PLACES):
      # The light already uses every core, so one frame at a time.
      light = np.round(relief.lighting(z, CELL, 500, 6000) * 255).astype("u1")
      (DATA / f"{name}.gz").write_bytes(pack(codes))
      Image.fromarray(light).save(DATA / f"{name}-light.webp", "WEBP", method=4, quality=74)
      out[name] = dict(lake=lake, **info)
      print(name, info, "filled" if lake == "powell" else "from the older bed", round(note, 3),
        [round((DATA / f).stat().st_size / 1e6, 2) for f in (f"{name}.gz", f"{name}-light.webp")], "MB", flush=True)
  (DATA / "closeups.json").write_text(json.dumps(dict(cell=CELL, side=SIDE, step=STEP, places=out), separators=(",", ":")))


if __name__ == "__main__":
  work = Path(sys.argv[1])
  for part in sys.argv[2:]:
    globals()[part]()
