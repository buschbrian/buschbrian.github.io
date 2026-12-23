"""Build the land, the lines and the two lake basins for the western reservoirs scene.

  uv run --python 3.13 --with numpy --with scipy --with numba --with rasterio --with geopandas --with pillow \
    python build.py WORK west|lines|powell|mead|facts

fetch.py saves the source files in WORK. Each part runs alone, so the first four can run side by side.
facts comes last.
"""
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import sys

import geopandas as gpd
import numpy as np
from PIL import Image
from pyproj import Transformer
import rasterio
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.warp import reproject
from scipy.ndimage import distance_transform_edt, label
import shapely

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE.parent / "lake-bonneville"))
import relief  # noqa: E402

DATA = HERE / "data"
FT = .3048
ALBERS = "+proj=aea +lat_0=40 +lon_0=-112 +lat_1=34 +lat_2=46 +datum=NAD83 +units=m +no_defs"
STATES = "WA OR CA NV ID MT WY UT CO AZ NM".split()
REGIONS = ["14", "15", "16", "17", "18"]
# The frame of the West, in km on the map: left, top, columns and rows of 1 km cells.
LEFT, TOP, COLS, ROWS = -1060, 1024, 1632, 2000
SOURCE = (-1180, 1050)  # corner of west500.npy from fetch.py


def pack(values):
  """Whole numbers as the error of a guess from three neighbors, high bytes first. See unpack in lake-bonneville/model.js."""
  d = values.astype("i4")
  d[:, 1:] = np.diff(d, axis=1)
  d[1:] = np.diff(d, axis=0)
  code = (d << 1) ^ (d >> 31)
  assert code.max() < 65536
  return gzip.compress((code >> 8).astype("u1").tobytes() + (code & 255).astype("u1").tobytes(), 9, mtime=0)


def save(name, data):
  (DATA / name).write_bytes(data)
  print(name, round(len(data) / 1e6, 2), "MB", flush=True)


def picture(name, array, **options):
  path = DATA / name
  Image.fromarray(array).save(path, "WEBP", method=4, **options)
  print(name, array.shape, round(path.stat().st_size / 1e6, 2), "MB", flush=True)


def filled(z):
  """Give every empty cell the height of its nearest neighbor."""
  near = distance_transform_edt(np.isnan(z), return_distances=False, return_indices=True)
  return z[tuple(near)]


def regions():
  """The five river regions west of the Continental Divide, cut at the border and the coast."""
  states = gpd.read_file(work / "base/states.zip").to_crs(ALBERS)
  states = states[states.STUSPS.isin(STATES)]
  states["geometry"] = states.geometry.simplify(150)
  parts = [gpd.read_file(work / f"base/huc-{code}.json").to_crs(ALBERS).geometry.simplify(150).make_valid().union_all() for code in REGIONS]
  country = states.union_all().buffer(0)
  whole = shapely.union_all(parts).buffer(1500).buffer(-1500).intersection(country)
  # Drop islands and slivers that would be a few loose crumbs of plaster.
  pieces = [shapely.Polygon(p.exterior) for p in getattr(whole, "geoms", [whole]) if p.area > 60e6]
  return shapely.union_all(pieces), parts, states


def west():
  c0, r0 = (LEFT - SOURCE[0]) * 2, (SOURCE[1] - TOP) * 2
  z = np.load(work / "dem/west500.npy")[r0:r0 + ROWS * 2, c0:c0 + COLS * 2]
  z = np.maximum(filled(z), -80)
  fine = z.reshape(ROWS, 2, COLS, 2).mean((1, 3))
  save("west.gz", pack(np.round(fine / 5).astype("i4")))
  relief.RELIEF = 7
  light = relief.lighting(z, 500, 9000)
  picture("west-light.webp", np.round(light * 255).astype("u1"), quality=72)


def signed(shapes, scale=2, inside=False):
  """Distance in km to the nearest shape on a 500 m grid. Inside a filled shape it is negative."""
  grid = from_origin(LEFT * 1000, TOP * 1000, 1000 / scale / 2, 1000 / scale / 2)
  burnt = rasterize(shapes, (ROWS * scale * 2, COLS * scale * 2), transform=grid, all_touched=not inside, dtype="u1")
  far = distance_transform_edt(burnt == 0).astype("f4")
  if inside:
    far -= distance_transform_edt(burnt).astype("f4")
  return far.reshape(ROWS * scale, 2, COLS * scale, 2).mean((1, 3)) / scale / 2


def lines():
  land, parts, states = regions()
  read = lambda name: gpd.read_file(work / f"base/{name}.zip", engine="pyogrio").to_crs(ALBERS)
  rivers = gpd.pd.concat([read("ne_10m_rivers_lake_centerlines"), read("ne_10m_rivers_north_america")])
  near = land.simplify(1000)
  shapely.prepare(near)
  rivers = rivers[rivers.geometry.notna() & shapely.intersects(near, rivers.geometry.values)]
  lakes = gpd.pd.concat([read("ne_10m_lakes"), read("ne_10m_lakes_north_america")])
  lakes = lakes[lakes.geometry.notna() & shapely.intersects(near, lakes.geometry.values)]
  # Big rivers are drawn wider than creeks.
  wide = lambda rank: .95 if rank <= 5 else .6 if rank <= 7 else .3
  inner = land.buffer(-1200)
  groups = list(rivers.groupby(rivers.scalerank.map(wide)))
  with ThreadPoolExecutor(3) as pool:
    streams = [pool.submit(signed, group.geometry) for _, group in groups]
    pools = pool.submit(signed, lakes.geometry, inside=True)
    borders = pool.submit(signed, [g for g in states.boundary.intersection(inner) if not g.is_empty])
    edge = pool.submit(signed, [land], inside=True)
    divides = shapely.union_all([p.boundary for p in parts]).intersection(inner)
    between = pool.submit(signed, [divides])
    water = np.minimum.reduce([s.result() - width for s, (width, _) in zip(streams, groups)] + [pools.result()])
    borders, edge, between = borders.result(), -edge.result(), between.result()
  code = lambda km: np.clip(np.round(128 + km * 32), 0, 255).astype("u1")
  picture("west-lines.webp", np.dstack([code(water), code(borders), code(edge)]), lossless=True)
  picture("west-regions.webp", code(between), lossless=True)
  # The rim of the model, in km, for its cut side.
  rims = [np.round(np.array(p.exterior.simplify(700).coords)[:-1] / 1000, 1).tolist() for p in getattr(land, "geoms", [land])]
  labels = {n: [round(v / 1000) for v in p.intersection(land).representative_point().coords[0]] for n, p in zip(REGIONS, parts)}
  (work / "dem/rim.json").write_text(json.dumps(dict(frame=[LEFT, TOP, COLS, ROWS], rims=rims), separators=(",", ":")))
  print("rims", [len(r) for r in rims], labels, sorted(set(rivers.name.dropna()))[:80])


def finish(name, z, cell, full, seed, info):
  """Mark the ground the full lake can reach, measure the volume, and save the heights and the light."""
  rows, cols = z.shape
  lake = reach_of(z, full, seed)
  area = cell * cell
  curve = []
  for feet in [*range(info["low"], info["full"], 5), info["full"]]:
    level = feet * FT + info["datum"]
    deep = np.where(lake, level - z, 0)
    deep = deep[deep > 0]
    curve.append([feet, round(deep.sum() * area / 1233.48), round(len(deep) * area / 4046.86)])
  relief.RELIEF = info["relief"]
  light = relief.lighting(z, cell, 1500, 9000)
  # Quarter meters below the full lake and whole meters above it.
  steps = np.where(z < full + 2, np.round((z - info["zero"]) * 4), (full + 2 - info["zero"]) * 4 + np.round(z - full - 2)).astype("i4")
  save(f"{name}.gz", pack(steps))
  picture(f"{name}-light.webp", np.round(light * 255).astype("u1"), quality=74)
  np.save(work / f"dem/{name}-lake.npy", lake)
  out = dict(info, cols=cols, rows=rows, cell=cell, knee=round(full + 2, 2), seed=[int(seed[1]), int(seed[0])], curve=curve)
  (work / f"dem/{name}.json").write_text(json.dumps(out))
  print(name, z.shape, "lake cells", int(lake.sum()), "curve", curve[0], curve[-1], flush=True)


def wall(z, ends, crest, reach=1.3):
  """Raise the cells of a dam to its crest. At 60 m the dam itself is too thin to hold the water back."""
  r, c = np.mgrid[:z.shape[0], :z.shape[1]]
  (r0, c0), (r1, c1) = ends
  t = np.clip(((r - r0) * (r1 - r0) + (c - c0) * (c1 - c0)) / ((r1 - r0) ** 2 + (c1 - c0) ** 2), 0, 1)
  near = np.hypot(r - r0 - t * (r1 - r0), c - c0 - t * (c1 - c0)) < reach
  z[near] = np.maximum(z[near], crest)


def crop(z, lake, seed, margin=130):
  """Keep the lake and about 8 km of land around it."""
  r, c = np.nonzero(lake)
  r0, r1 = max(0, r.min() - margin), min(z.shape[0], r.max() + margin)
  c0, c1 = max(0, c.min() - margin), min(z.shape[1], c.max() + margin)
  r1, c1 = r1 - (r1 - r0) % 32, c1 - (c1 - c0) % 32
  return z[r0:r1, c0:c1], (int(seed[0] - r0), int(seed[1] - c0)), (int(r0), int(c0))


def reach_of(z, full, seed):
  pools, _ = label(z <= full, structure=np.ones((3, 3)))
  assert pools[seed]
  return pools == pools[seed]


def powell():
  datum = 2.91 * FT  # the lake's own gauge reads 2.91 feet below NAVD 88
  z, full = np.load(work / "dem/powell60.npy"), 3700 * FT + datum
  wall(z, ((1999, 310), (1999, 319)), 3715 * FT + datum)
  seed = (1995, 314)
  z, seed, corner = crop(z, reach_of(z, full, seed), seed)
  finish("powell", z, 60, full, seed, dict(low=3370, full=3700, datum=datum, relief=4, zero=900, corner=[438000 + corner[1] * 60, 4208000 - corner[0] * 60], epsg=26912))


def mead():
  land, bed = np.load(work / "dem/mead-land.npy"), np.load(work / "dem/mead-old.npy")
  # The newer land model is flat where the lake stood on the day of its survey. The older one has the bed.
  water = np.abs(land - 329.65) < .45
  z = np.where(water, np.fmin(bed, 329.6), land)
  full = 1229 * FT
  wall(z, ((1338, 529.5), (1345, 533.2)), 1232 * FT)
  seed = (1336, 536)
  z, seed, corner = crop(z, reach_of(z, full, seed), seed)
  finish("mead", z, 60, full, seed, dict(low=895, full=1229, datum=0, relief=4, zero=180, corner=[672000 + corner[1] * 60, 4068600 - corner[0] * 60], epsg=26911))


def facts():
  """Give each reservoir its river region and state, and collect what the page needs to know about the two lakes."""
  source = HERE.parent / "30-day-map-challenge-explorer/assets/explore/day01.json"
  day = json.loads(source.read_text())
  codes = {code: gpd.read_file(work / f"base/huc-{code}.json").to_crs(ALBERS).geometry.make_valid().union_all() for code in REGIONS}
  states = gpd.read_file(work / "base/states.zip").to_crs(ALBERS).set_index("STUSPS").geometry
  for r in day["res"]:
    spot = shapely.Point(r["x"] * 1000, r["y"] * 1000)
    r["r"] = min(codes, key=lambda c: codes[c].distance(spot))
    r["s"] = min(STATES, key=lambda c: states[c].distance(spot))
    assert codes[r["r"]].distance(spot) < 2000, r["n"]
  source.write_text(json.dumps(day, separators=(",", ":"), ensure_ascii=False))
  lakes, places = {}, json.loads((HERE / "pipeline/places.json").read_text())
  for name, title, item, marks in (("powell", "Lake Powell", 508, [3700, 3490, 3370]), ("mead", "Lake Mead", 6123, [1229, 950, 895])):
    grid = json.loads((work / f"dem/{name}.json").read_text())
    daily = {}
    for row in json.loads((work / f"rise/{item}.json").read_text())["data"]:
      daily.setdefault(row["attributes"]["dateTime"][:7], []).append(row["attributes"]["result"])
    lakes[name] = {k: grid[k] for k in ("cols", "rows", "cell", "corner", "epsg", "zero", "knee", "seed", "datum")}
    onto = Transformer.from_crs(4326, grid["epsg"], always_xy=True)
    spots = [[text, *(round(v) for v in onto.transform(lon, lat)), kind] for text, lat, lon, kind in places[name]]
    lakes[name] |= dict(name=title, places=spots, full=marks[0], power=marks[1], dead=marks[2],
      feet=[round(sum(daily[m]) / len(daily[m]), 1) for m in day["months"]],
      curve=[row for row in grid["curve"] if row[0] % 10 == 0 or row[0] in marks])
  rim = json.loads((work / "dem/rim.json").read_text())
  save("scene.json", json.dumps(dict(west=rim, lakes=lakes), separators=(",", ":")).encode())
  print({n: lakes[n]["feet"] for n in lakes})


if __name__ == "__main__":
  work = Path(sys.argv[1])
  for part in sys.argv[2:]:
    globals()[part]()
