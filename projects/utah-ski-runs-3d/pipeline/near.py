"""The edges of every run and the trees beside it, for the view of one run.

  uv run --python 3.13 --with 'laspy[lazrs],numpy,scipy,pyproj,rasterio,mercantile' python pipeline/near.py CACHE_FOLDER

Run lines.py, lidar.py and pack.mjs first. Tree heights are from USGS lidar at nine resorts and from the canopy map by
Meta and the World Resources Institute at the other five and in the gaps. Writes data/near/RESORT.bin, little endian:
  Uint32 x 4   number of edge bytes, columns of the tree grid, number of trees, bytes of trees
  Float32 x 2  x and y of the tree grid's first cell, in local metres. A cell is 3 m, and row 0 is the north row
  Uint8        left and right edge at each station of each run, in the order of runs.json. A station is every 10 m or
               so along the longest part of the run, from the top. The low 7 bits are half metres from the line. The
               high bit is set where trees taller than 3 m begin there, and not set where the edge is only assumed
  Uint8        the trees, row by row: the gap from the last one in cells, 7 bits to a byte with the low ones first, and
               then the height in metres. The high points of the grid are the trees, so close trees count as one
"""
import json, os, struct, sys

import numpy as np
import rasterio
from pyproj import Transformer
from scipy import ndimage
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lidar import CELL, Frame

STEP, WIDEST, OPEN, NARROWEST, AROUND, LONGEST = 10, 32, 18, 6, 110, 63

cache, data = sys.argv[1], HERE + "/../data"
matched = {r["slug"]: r for r in json.load(open(cache + "/matched.json"))}
shifts = json.load(open(HERE + "/lines.json"))["canopy_shift_m"]
table, raw = json.load(open(data + "/runs.json")), open(data + "/runs.bin", "rb").read()
points = np.frombuffer(raw, "<i2", sum(p[0] for r in table["resorts"] for row in r["runs"] for p in row[-1]) * 2).reshape(-1, 2) / 2
os.makedirs(data + "/near", exist_ok=True)
length = lambda line: np.hypot(*np.diff(line, axis=0).T).sum()
taken = 0
for resort in table["resorts"]:
  slug = resort["slug"]
  frame = Frame(matched[slug])
  rows, cols = frame.shape
  y, x = np.mgrid[0:rows, 0:cols].astype(float) * CELL
  x, y = frame.x0 + x, frame.y0 - y
  with rasterio.open(f"{cache}/lines/chm_{slug}.tif") as src:
    canopy, t = ndimage.maximum_filter(src.read(1), 3), src.transform
  east, north = shifts[slug]
  px, py = (x + east) / frame.scale + frame.origin[0], (y + north) / frame.scale + frame.origin[1]
  height = canopy[np.clip(((py - t.f) / t.e).astype(int), 0, canopy.shape[0] - 1), np.clip(((px - t.c) / t.a).astype(int), 0, canopy.shape[1] - 1)].astype("f4")
  share = 0
  if slug not in ("snowbasin", "nordic-valley") and os.path.exists(f"{cache}/lidar/{slug}.npz"):
    lidar = np.load(f"{cache}/lidar/{slug}.npz")["height"]
    height, share = np.where(np.isfinite(lidar), lidar, height), float(np.isfinite(lidar[frame.near]).mean())
  at = lambda grid, xy: ndimage.map_coordinates(grid.astype("f4"), [(frame.y0 - xy[..., 1]) / CELL, (xy[..., 0] - frame.x0) / CELL], order=0, mode="nearest")
  closed = ndimage.uniform_filter((height >= 3).astype("f4"), 3) > .5
  edges, all_lines, trees_beside = [], [], []
  for row in resort["runs"]:
    parts = []
    for count, _ in row[-1]:
      parts.append(points[taken:taken + count])
      taken += count
    all_lines += [Frame.dense(p) for p in parts]
    line = max(parts, key=length)
    along = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    n = max(1, int(along[-1] / STEP + .5)) + 1
    where = np.linspace(0, along[-1], n * 2 - 1)   # every 5 m, and every second one is written
    xy = np.c_[np.interp(where, along, line[:, 0]), np.interp(where, along, line[:, 1])]
    way = np.gradient(ndimage.gaussian_filter1d(xy, 2, axis=0, mode="nearest"), axis=0)
    way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
    right, both = np.c_[way[:, 1], -way[:, 0]], []
    for sign in (-1, 1):
      cut = at(closed, xy[:, None] + sign * right[:, None] * np.arange(WIDEST + 1)[None, :, None]) > .5
      cut[:, :NARROWEST] = False
      tree = cut.any(1)
      edge = ndimage.gaussian_filter1d(ndimage.median_filter(np.where(tree, cut.argmax(1), OPEN).astype(float), 7, mode="nearest"), 2.5, mode="nearest")
      tree = ndimage.median_filter(tree.astype(int), 7, mode="nearest")
      both.append((np.minimum(LONGEST, edge * 2).round().astype(int) + 128 * tree)[::2])
      trees_beside.append(tree.mean())
    edges.append(np.c_[both[0], both[1]].astype("u1").tobytes())
  spots = np.concatenate(all_lines)
  top = (height == ndimage.maximum_filter(height, 3)) & (height >= 4) & (height < 45)
  r, c = np.nonzero(top)
  gap = cKDTree(spots).query(np.c_[frame.x0 + c * CELL, frame.y0 - r * CELL], distance_upper_bound=AROUND)[0]
  keep = (gap <= AROUND) & (gap > 5)
  r, c = r[keep], c[keep]
  packed, last = bytearray(), 0
  for index, tall in zip((r * cols + c).tolist(), height[r, c].round().astype(int).tolist()):
    jump, last = index - last, index
    while jump > 127:
      packed.append(jump & 127 | 128)
      jump >>= 7
    packed += bytes((jump, tall))
  edge_bytes = b"".join(edges)
  open(f"{data}/near/{slug}.bin", "wb").write(struct.pack("<4I2f", len(edge_bytes), cols, len(r), len(packed), frame.x0, frame.y0) + edge_bytes + packed)
  print(slug, len(resort["runs"]), "runs,", len(edge_bytes) // 1000, "KB edges,", len(r), "trees", len(packed) // 1000, "KB, lidar", round(share, 2), "tree edges", round(float(np.mean(trees_beside)), 2), flush=True)
assert taken == len(points)
