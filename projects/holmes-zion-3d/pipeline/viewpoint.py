"""Compare the skyline on the plate with the skyline of the terrain from points on the ridge.

  python viewpoint.py SOURCE            the published viewpoint and the one on the page
  python viewpoint.py SOURCE clear      every flat spot on the crest with an open view, by the highest lidar returns

The score is the mean distance between the two lines in pixels of the 4800 px scan, with each miss capped at 60.
The scale comes from Smithsonian Butte and the West Temple, so that both stand where Holmes drew them.

The ground model leaves out trees and some towers of rock. "clear" therefore looks past everything the lidar hit
within 400 m. It keeps spots where the ground is flat, where the highest return is the ground, and where almost
nothing on the plate's bearings rises above level.
"""
from multiprocessing import Pool
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, maximum_filter, median_filter, minimum_filter

from frame import BEND, EYE, LEFT, LIDAR, MIDDLE, PUBLISHED, RIGHT, STAND, Ground

source = Path(sys.argv[1])
ground = Ground(source)
BUTTE, TEMPLE = (315205, 4109545), (320675, 4120185)  # summits
BUTTE_X, TEMPLE_X = 355, 2803  # the same summits on the scan
DISTANCE = np.concatenate([np.arange(30, 1000, 8), np.arange(1000, 8000, 14), np.arange(8000, 25000, 30), np.arange(25000, 45000, 70)])
BEARING = np.arange(-62, 78, .1)


def trace():
  # From the clean sky just above the horizon, the first dark row going down.
  g = gaussian_filter(np.asarray(Image.open(source / "plate.jpg").convert("L"), float), 1.2)
  xs, ys = np.arange(LEFT + 6, RIGHT - 6, 4), []
  for x in xs:
    column = g[1290:1720, x]
    sky = np.array([np.median(column[max(0, i - 24):i - 6]) if i > 14 else column[:10].mean() for i in range(len(column))])
    dark = np.where(sky - column > 26)[0]
    ys.append(1290 + dark[0] if len(dark) else np.nan)
  return xs, np.array(ys, float)


def skyline(x, y):
  a = np.radians(BEARING)
  eye = ground([x], [y])[0] + EYE
  z = ground(x + DISTANCE[:, None] * np.sin(a), y + DISTANCE[:, None] * np.cos(a))
  return np.degrees(np.nanmax(np.arctan2(z - eye - BEND * DISTANCE[:, None] ** 2, DISTANCE[:, None]), 0))


def score(point):
  x, y = point
  butte, temple = (np.degrees(np.arctan2(e - x, n - y)) for e, n in (BUTTE, TEMPLE))
  if butte > 0:
    return None
  scale = (TEMPLE_X - BUTTE_X) / (temple - butte)
  center = temple - (TEMPLE_X - MIDDLE) / scale
  model = np.interp(center + (PX - MIDDLE) / scale, BEARING, skyline(x, y)) * scale
  w = np.ones(len(model))
  for _ in range(6):
    mean, plate = (w * model).sum() / w.sum(), (w * PY).sum() / w.sum()
    stretch = np.clip(-(w * (model - mean) * (PY - plate)).sum() / (w * (model - mean) ** 2).sum(), .8, 1.6)
    miss = PY - plate + stretch * (model - mean)
    w = 1 / (1 + (miss / 12) ** 2)
  return np.minimum(abs(miss), 60).mean(), x, y, scale, center, stretch, plate + stretch * mean


def highest():
  west, east, south, north, _ = LIDAR["near"]
  d = np.load(source / "points-near.npz")
  p = d["points"][d["kind"] != 7]
  top = np.full((north - south, east - west), -9999, "f4")
  np.maximum.at(top, ((north - south - 1 - p[:, 1].astype(int)).clip(0, north - south - 1), p[:, 0].astype(int).clip(0, east - west - 1)), p[:, 2])
  bare = ground(*np.meshgrid(west + .5 + np.arange(east - west), north - .5 - np.arange(north - south)))
  return np.where(top < 0, bare, top), bare


def above(x, y):
  """The angle of the highest return on each bearing of the plate, seen from a point."""
  west, _, _, north, _ = LIDAR["near"]
  t = np.concatenate([np.arange(2, 60, 1.), np.arange(60, 400, 3.)])[:, None]
  a = np.radians(np.arange(-43, 56.5, 1))
  z = TOPS[(north - y - t * np.cos(a)).astype(int), (x - west + t * np.sin(a)).astype(int)]
  eye = TOPS[int(north - y), int(x - west)] + EYE if (x, y) != PUBLISHED else ground([x], [y])[0] + EYE
  return np.degrees(np.arctan2(z - eye, t)).max(0)


def is_clear(point):
  angles = above(*point)
  return (angles > 0).mean() < .04 and angles[:12].max() < 1.5


TOPS, BARE = highest()
xs, ys = trace()
if __name__ == "__main__":
  np.savez(source / "skyline.npz", x=xs, y=ys)
ys = median_filter(ys, 5)
use = (xs > 230) & (xs < 4600)
PX, PY = xs[use], ys[use]

if __name__ == "__main__":
  print("score  east  north  pixels per degree  bearing at the middle  height stretch  horizon row")
  for name, point in (("published", PUBLISHED), ("page", STAND)):
    print(name, *[round(float(v), 2) for v in score(point)])
  for name, point in (("published", PUBLISHED), ("page", STAND)):
    print(name, "bearings with something above level:", round(float((above(*point) > 0).mean()), 2), "and highest", round(float(above(*point).max()), 1), "degrees")
  # The West Temple alone: how high its top stands above level, and the fit of its outline with a free level line.
  a = np.arange(10, 20, .25)
  s = score(STAND)
  drawn, seen = (s[6] - np.interp(a, s[4] + (PX - MIDDLE) / s[3], PY)) / s[3], np.interp(a, BEARING, skyline(*STAND))
  print("West Temple, top:", round(float(drawn.max() / seen.max()), 2), "outline:", round(float(np.polyfit(seen, drawn, 1)[0]), 2))
  if "clear" in sys.argv:
    west, _, _, north, _ = LIDAR["near"]
    flat = (maximum_filter(TOPS, 3) - minimum_filter(TOPS, 3) < 1.2) & (abs(TOPS - BARE) < .7) & (TOPS > 1780)
    points = [(west + c + .5, north - r - .5) for r, c in zip(*np.nonzero(flat)) if 316760 < west + c < 317600 and 4107010 < north - r < 4107620]
    with Pool() as pool:
      points = [p for p, ok in zip(points, pool.map(is_clear, points, chunksize=100)) if ok]
      rows = sorted(r for r in pool.map(score, points, chunksize=8) if r)
    print(len(points), "clear spots")
    for row in rows[:20]:
      print(*[round(float(v), 2) for v in row])
