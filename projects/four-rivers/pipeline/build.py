"""Build data/<river>.gz and data/rivers.json from the grids that fetch.py saved.

  uv run --python 3.13 --with numpy --with scipy --with geopandas --with pyogrio \
    python build.py WORK [river]

The river is the zero. Each cell stores its height above a surface that is spread out from the
water of the main channel, so the slope of the valley is gone. A second grid holds that surface.
"""
import gzip
import json
from multiprocessing import Pool
from pathlib import Path
import sys

import geopandas as gpd
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, label, map_coordinates, minimum_filter
from scipy.optimize import isotonic_regression
from scipy.spatial import cKDTree
import shapely

work = Path(sys.argv[1])
target = Path(__file__).parents[1] / "data"
frames = json.loads((Path(__file__).parent / "frames.json").read_text())
CELL = 5          # m
COARSE = 50       # m, cells of the river surface
FT = .3048
STEPS = 40        # water steps of one foot
FINE, KNEE = .05, 15.  # store 5 cm steps up to 15 m above the river, then half meters


def pack(values):
  """Whole numbers as the error of a guess from three neighbors, high bytes first. See unpack in model.js."""
  d = values.astype("i4")
  d[:, 1:] = np.diff(d, axis=1)
  d[1:] = np.diff(d, axis=0)
  code = (d << 1) ^ (d >> 31)
  assert code.max() < 65536
  return (code >> 8).astype("u1").tobytes() + (code & 255).astype("u1").tobytes()


def line_of(name, frame):
  """The main channel inside the frame, digitized downstream, as points 10 m apart."""
  merged = shapely.line_merge(gpd.read_file(work / f"{name}-line.gpkg").geometry.union_all())
  inside = shapely.intersection(merged, shapely.box(*frame["box"]))
  parts = list(getattr(inside, "geoms", [inside]))
  longest = max(parts, key=lambda p: p.length)
  s = np.arange(0, longest.length, 10)
  return shapely.get_coordinates(shapely.line_interpolate_point(longest, s)), s, longest, [round(p.length) for p in parts]


def build(name):
  frame = frames[name]
  z = np.load(work / f"{name}.npy")
  rows, cols = z.shape
  x0, y0, x1, y1 = frame["box"]
  xy, s, line, parts = line_of(name, frame)
  at = np.array([(y1 - xy[:, 1]) / CELL - .5, (xy[:, 0] - x0) / CELL - .5])

  # The mapped line can cross a bar or a bank, so take the lowest ground within about 100 feet,
  # and never let the water rise downstream.
  low = minimum_filter(z, size=13)
  water = map_coordinates(low, at, order=0, mode="nearest")
  water = -isotonic_regression(-water).x
  k = np.ones(31) / 31
  water = np.convolve(np.pad(water, 15, mode="edge"), k, "valid")

  # Spread the water level sideways. Near samples count most.
  gr, gc = (rows * CELL) // COARSE + 2, (cols * CELL) // COARSE + 2
  gx = x0 + np.arange(gc) * COARSE
  gy = y1 - np.arange(gr) * COARSE
  nodes = np.stack(np.meshgrid(gx, gy), -1).reshape(-1, 2)
  distance, index = cKDTree(xy).query(nodes, k=min(600, len(xy)), workers=2)
  weight = 1 / (distance + 20) ** 3
  surface = ((water[index] * weight).sum(1) / weight.sum(1)).reshape(gr, gc)
  surface = gaussian_filter(surface, .8)
  base = float(np.floor(surface.min()))
  coarse = np.rint((surface - base) * 100).astype("i4")
  r, c = np.mgrid[0:rows, 0:cols].astype("f4")
  river = map_coordinates(coarse.astype("f4") / 100 + base, [(r + .5) * CELL / COARSE, (c + .5) * CELL / COARSE], order=1)
  del r, c
  rem = z - river

  # Hills are only a backdrop. Soften them so they cost less to send.
  soft = gaussian_filter(rem, 1.6)
  far = np.clip((rem - KNEE) / 10, 0, 1)
  rem = rem * (1 - far) + soft * far
  code = np.where(rem < KNEE, np.rint(np.maximum(rem, -10) / FINE), KNEE / FINE + np.rint((rem - KNEE) / .5)).astype("i4")

  # The first foot of rise that reaches each cell across the ground, starting from the channel.
  seed = np.zeros(z.shape, bool)
  i, j = np.clip(np.rint(at).astype(int), 0, [[rows - 1], [cols - 1]])
  seed[i, j] = True
  seed |= (distance_transform_edt(~seed) <= 3) & (rem < 1 * FT)
  join = np.full(z.shape, 255, "u1")
  acres = []
  for step in range(1, STEPS + 1):
    wet = (rem <= step * FT) | seed
    names, _ = label(wet, structure=np.ones((3, 3)))
    ids = np.unique(names[seed])
    keep = np.zeros(names.max() + 1, bool)
    keep[ids] = True
    keep[0] = False
    joined = keep[names]
    join[joined & (join == 255)] = step
    acres.append(round(float(joined.sum()) * CELL * CELL / 4046.8564))

  body = pack(code) + pack(coarse) + join.tobytes()
  with (target / f"{name}.gz").open("wb") as f:
    with gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0, compresslevel=9) as stream:
      stream.write(body)
  chord = float(np.hypot(*(xy[-1] - xy[0])))
  every = np.unique(np.r_[np.arange(0, len(xy), 5), len(xy) - 1])
  info = dict(cols=cols, rows=rows, cell=CELL, gridCols=gc, gridRows=gr, grid=COARSE, base=base,
              fine=FINE, knee=KNEE, epsg=frame["epsg"], west=x0, north=y1, acres=acres,
              miles=round(line.length / 1609.344, 2), sinuosity=round(line.length / chord, 2),
              enters=round(float(water[0]), 2), leaves=round(float(water[-1]), 2),
              path=[[round(float(a - x0)), round(float(y1 - b)), round(float(w), 2)] for (a, b), w in zip(xy[every], water[every])])
  size = (target / f"{name}.gz").stat().st_size / 1e6
  onriver = map_coordinates(minimum_filter(rem, size=13), at, order=0, mode="nearest")
  report = f"{name}: {cols}x{rows} {size:.2f} MB, {info['miles']} mi, sinuosity {info['sinuosity']}, {info['enters']} to {info['leaves']} m, falls {(info['enters'] - info['leaves']) / FT:.0f} ft, parts {parts}, lowest within 100 ft of line p5/50/95 {np.percentile(onriver, [5, 50, 95]).round(2)}, acres {acres[0]} {acres[4]} {acres[9]} {acres[29]}"
  return name, info, report


if __name__ == "__main__":
  chosen = sys.argv[2:] or list(frames)
  out = target / "rivers.json"
  everything = json.loads(out.read_text()) if out.exists() else {}
  with Pool(4) as pool:
    for name, info, report in pool.imap(build, chosen):
      everything[name] = info
      print(report, flush=True)
  out.write_text(json.dumps({k: everything[k] for k in frames if k in everything}, separators=(",", ":")) + "\n")
