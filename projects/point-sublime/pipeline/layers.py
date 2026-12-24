"""Find the height of each rock layer from the contacts on the USGS geologic map of the Grand Canyon quadrangle.

  python layers.py SOURCE

The map is at 1:100,000, too coarse to color cliffs directly. But the layers are nearly flat, so the height of each
contact, read off the terrain wherever the map crosses it, gives a smooth surface. A point then belongs to the
layer whose surfaces lie above and below it.
"""
from pathlib import Path
import sys

import numpy as np
import rasterio.features
import shapefile
from pyproj import Transformer
from rasterio.transform import from_origin
from scipy.ndimage import gaussian_filter

from frame import GRIDS, Ground

source = Path(sys.argv[1])
# Codes on the map from the rim down. A surface is the bottom of each group.
ORDER = [("Pk",), ("Pt",), ("Pc",), ("Ph",), ("Pe",), ("MPu",), ("Ms", "Mr"), ("Dtb", "Cm"), ("Cba",), ("Ct",), ("Yh", "Ys", "Yb", "Yd", "Yi", "Xv", "Xgr", "Xbr", "Xgd", "Xr", "Xg")]
NAMES = ["Kaibab", "Toroweap", "Coconino", "Hermit", "Esplanade", "lower Supai", "Redwall", "Muav and Temple Butte", "Bright Angel", "Tapeats", "older rocks"]
CELL, BLOCK, SIDE = 10, 80, 52  # m per map cell, map cells per block, blocks across: 800 m blocks over 41.6 km
WEST, NORTH = GRIDS["core"][0] - 320, GRIDS["core"][1] + 320


def surfaces():
  turn = Transformer.from_crs(26712, 26912, always_xy=True)
  file = shapefile.Reader(str(source / "rocks/shapefiles/gcpoly"))
  codes = {c: i + 1 for i, group in enumerate(ORDER) for c in group}
  shapes = []
  for item in file.iterShapeRecords():
    code = codes.get(item.record["PTYPE"], 0)
    if not code:
      continue
    x, y = turn.transform(*np.array(item.shape.points).T)
    ends = [*item.shape.parts, len(x)]
    # Outer rings run clockwise in a shapefile. Holes are other polygons, so painting large ones first is enough.
    ring = max((np.stack([x[a:b], y[a:b]], 1) for a, b in zip(ends, ends[1:])), key=len)
    area = abs(np.sum(ring[:-1, 0] * ring[1:, 1] - ring[1:, 0] * ring[:-1, 1]))
    shapes.append((area, code, dict(type="Polygon", coordinates=[np.stack([x[a:b], y[a:b]], 1).tolist() for a, b in zip(ends, ends[1:])])))
  size = BLOCK * SIDE
  rocks = rasterio.features.rasterize([(s, c) for _, c, s in sorted(shapes, key=lambda s: -s[0])], (size, size), transform=from_origin(WEST, NORTH, CELL, CELL), dtype="u1")
  ground = Ground(source)
  points, middle, weight = [], np.zeros((len(ORDER) - 1, SIDE, SIDE)), np.zeros((len(ORDER) - 1, SIDE, SIDE))
  for k in range(1, len(ORDER)):
    found = []
    for a, b, dx, dy in ((rocks[:, :-1], rocks[:, 1:], .5, 0), (rocks[:-1], rocks[1:], 0, .5)):
      r, c = np.nonzero(((a == k) & (b == k + 1)) | ((a == k + 1) & (b == k)))
      found.append(np.stack([WEST + (c + .5 + dx) * CELL, NORTH - (r + .5 + dy) * CELL], 1))
    x, y = np.concatenate(found).T
    z, r, c = ground(x, y), ((NORTH - y) // (CELL * BLOCK)).astype(int), ((x - WEST) // (CELL * BLOCK)).astype(int)
    points.append((z, r, c))
    # The middle height in each block that has enough points.
    block = r * SIDE + c
    for j in np.unique(block):
      h = z[block == j]
      if len(h) >= 12:
        middle[k - 1].flat[j], weight[k - 1].flat[j] = np.median(h), min(1, len(h) / 80)

  def smooth(left, w):
    # Broad shapes first, then finer ones. Away from the points this goes back to zero.
    out = np.zeros((SIDE, SIDE))
    for size in (6, 1.6):
      out += gaussian_filter((left - out) * w, size) / (gaussian_filter(w, size) + .02)
    return out

  # All layers share one tilt and one set of folds. Each has its own depth below the first and its own small changes of thickness.
  v, u = np.mgrid[:SIDE, :SIDE] / SIDE - .5
  depth, terms = np.array([np.average(m, weights=w) for m, w in zip(middle, weight)]), np.stack([u, v], -1)
  shared, use = np.zeros((SIDE, SIDE)), weight.copy()
  for _ in range(12):
    left, total = ((middle - depth[:, None, None]) * use).sum(0) / np.maximum(use.sum(0), 1e-9), use.sum(0)
    tilt, *_ = np.linalg.lstsq((terms * total[..., None]).reshape(-1, 2), (left * total).ravel(), rcond=None)
    shared = terms @ tilt + smooth(np.where(total > 0, left - terms @ tilt, 0), np.minimum(total, 1))
    rest = middle - shared
    depth = np.array([np.average(q, weights=w) for q, w in zip(rest, use)])
    # Blocks far from the rest, such as slipped ground, count for nothing.
    use = np.where(abs(rest - depth[:, None, None]) < 140, weight, 0)
  out = np.array([shared + depth[k] + smooth(np.where(use[k] > 0, middle[k] - shared - depth[k], 0), use[k]) for k in range(len(depth))])
  for k in range(1, len(out)):
    out[k] = np.minimum(out[k], out[k - 1] - 8)
  for k, (z, r, c) in enumerate(points):
    print(f"bottom of {NAMES[k]:22s} {len(z):6d} points in {(use[k] > 0).sum():4d} blocks, middle height {np.median(z):5.0f} m, half within {np.median(abs(z - out[k, r, c])):3.0f} m")
  return out


if __name__ == "__main__":
  found = surfaces()
  np.save(source / "layers.npy", found.astype("f4"))
  c = SIDE // 2
  print("thickness in the middle", dict(zip(NAMES[1:], np.round(-np.diff(found[:, c, c])).tolist())))
