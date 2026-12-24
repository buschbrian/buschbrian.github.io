"""Edges and trees of single runs from the lidar grids, for the one-run view.

  uv run --python 3.13 --with 'laspy[lazrs],numpy,scipy,pyproj' python pipeline/one-run.py CACHE_FOLDER

Run lidar.py first. Writes data/one.json. For each run: stations every 5 m from the top, the distance to the left and
right edge as a skier sees them, and the trees within 260 m. An edge is where trees taller than 3 m begin, or 18 m from
the line where there are none within 32 m. The trees are the high points of the 3 m canopy grid, so close trees count as one.
"""
import json, os, sys

import numpy as np
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lidar import CELL, Frame

RUNS = [("alta", "Alf's High Rustler"), ("deer-valley", "Exchange"), ("park-city", "Devil's Friend")]
STEP, WIDEST, OPEN, NARROWEST, AROUND = 5, 32, 18, 6, 260

cache, out = sys.argv[1], []
resorts = {r["slug"]: r for r in json.load(open(cache + "/matched.json"))}
for slug, name in RUNS:
  resort = resorts[slug]
  run = next(r for r in resort["runs"] if r["name"] == name)
  frame, grids = Frame(resort), np.load(f"{cache}/lidar/{slug}.npz")
  height, ground = np.nan_to_num(grids["height"]), grids["ground"]
  at = lambda grid, xy, order=1: ndimage.map_coordinates(grid.astype("f4"), [(frame.y0 - xy[..., 1]) / CELL, (xy[..., 0] - frame.x0) / CELL], order=order, mode="nearest")
  line = np.array(max(run["parts"], key=lambda p: np.hypot(*np.diff(np.array(p, float)[:, :2], axis=0).T).sum()), float)[:, :2]
  if np.subtract(*at(ground, line[[0, -1]])) < 0:
    line = line[::-1]
  xy = Frame.dense(line, STEP)
  smooth = ndimage.gaussian_filter1d(xy, 2, axis=0, mode="nearest")
  way = np.gradient(smooth, axis=0)
  way /= np.hypot(*way.T)[:, None]
  right = np.c_[way[:, 1], -way[:, 0]]
  closed = ndimage.uniform_filter((height >= 3).astype("f4"), 3) > .5
  sides, trees_at = [], []
  for sign in (-1, 1):
    reach = np.arange(0, WIDEST + 1)
    row = at(closed, xy[:, None] + sign * right[:, None] * reach[None, :, None], 0) > .5
    row[:, :NARROWEST] = False
    edge = np.where(row.any(1), row.argmax(1), OPEN).astype(float)
    trees_at.append(round(float(row.any(1).mean()), 2))
    sides.append(ndimage.gaussian_filter1d(ndimage.median_filter(edge, 7, mode="nearest"), 2.5, mode="nearest"))
  top = (height == ndimage.maximum_filter(height, 3)) & (height >= 4) & (height < 45)
  rows, cols = np.nonzero(top)
  spots = np.c_[frame.x0 + cols * CELL, frame.y0 - rows * CELL]
  near = np.min(np.hypot(*(spots[:, None] - xy[None, ::4]).transpose(2, 0, 1)), 1) <= AROUND if len(spots) < 60000 else None
  if near is None:
    lo, hi = xy.min(0) - AROUND, xy.max(0) + AROUND
    box = ((spots > lo) & (spots < hi)).all(1)
    rows, cols, spots = rows[box], cols[box], spots[box]
    near = np.min(np.hypot(*(spots[:, None] - xy[None, ::4]).transpose(2, 0, 1)), 1) <= AROUND
  trees = np.c_[spots[near], height[rows[near], cols[near]]]
  index = run["index"]
  out.append(dict(slug=slug, name=name, index=index, lon0=resort["lon0"], lat0=resort["lat0"], line=xy.round(1).tolist(), left=sides[0].round(1).tolist(), right=sides[1].round(1).tolist(), trees=trees.round().astype(int).ravel().tolist()))
  print(name, len(xy), "stations, middle width", round(float(np.median(sides[0] + sides[1]))), "m, tree edge left/right", trees_at, len(trees), "trees, middle height", np.median(trees[:, 2]))
json.dump(out, open(HERE + "/../data/one.json", "w"), separators=(",", ":"))
