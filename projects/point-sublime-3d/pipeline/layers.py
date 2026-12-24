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
from scipy.ndimage import gaussian_filter, median_filter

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
  mid = lambda n: (np.arange(n) + .5) * CELL
  out, spread = [], []
  for k in range(1, len(ORDER)):
    found = []
    for a, b, dx, dy in ((rocks[:, :-1], rocks[:, 1:], .5, 0), (rocks[:-1], rocks[1:], 0, .5)):
      r, c = np.nonzero(((a == k) & (b == k + 1)) | ((a == k + 1) & (b == k)))
      found.append(np.stack([WEST + (c + .5 + dx) * CELL, NORTH - (r + .5 + dy) * CELL], 1))
    x, y = np.concatenate(found).T
    z = ground(x, y)
    # The middle height in each block, then a smooth surface through the blocks that have enough points.
    i = ((NORTH - y) // (CELL * BLOCK)).astype(int) * SIDE + ((x - WEST) // (CELL * BLOCK)).astype(int)
    middle, weight = np.zeros(SIDE * SIDE), np.zeros(SIDE * SIDE)
    for j in np.unique(i):
      h = z[i == j]
      if len(h) >= 12:
        middle[j], weight[j] = np.median(h), min(1, len(h) / 80)
    m = weight > 0
    u, v = (np.arange(SIDE * SIDE) % SIDE) / SIDE - .5, (np.arange(SIDE * SIDE) // SIDE) / SIDE - .5
    terms = np.stack([np.ones_like(u), u, v, u * u, u * v, v * v], 1)
    keep = m.copy()
    for _ in range(5):
      q, *_ = np.linalg.lstsq(terms[keep] * weight[keep, None], middle[keep] * weight[keep], rcond=None)
      left = middle - terms @ q
      keep = m & (abs(left) < 3 * np.median(abs(left[keep])) + 40)
    w = np.where(keep, weight, 0).reshape(SIDE, SIDE)
    rest = gaussian_filter(np.where(keep, left, 0).reshape(SIDE, SIDE) * w, 1.6) / (gaussian_filter(w, 1.6) + .02)
    surface = (terms @ q).reshape(SIDE, SIDE) + rest
    out.append(surface)
    spread.append(np.median(abs(z - surface.ravel()[i])))
    print(f"bottom of {NAMES[k - 1]:22s} {len(x):6d} points in {keep.sum():4d} blocks, middle height {np.median(z):5.0f} m, half within {spread[-1]:3.0f} m")
  out = np.array(out)
  for k in range(1, len(out)):
    out[k] = np.minimum(out[k], out[k - 1] - 8)
  return out


if __name__ == "__main__":
  found = surfaces()
  np.save(source / "layers.npy", found.astype("f4"))
  c = SIDE // 2
  print("thickness in the middle", dict(zip(NAMES[1:], np.round(-np.diff(found[:, c, c])).tolist())))
