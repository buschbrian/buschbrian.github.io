"""Compare the skyline on the plate with the skyline of the terrain from points on the ridge.

  python viewpoint.py SOURCE            the published viewpoint and the one on the page
  python viewpoint.py SOURCE search     every 20 m around them as well

The score is the mean distance between the two lines in pixels of the 4800 px scan, with each miss capped at 60.
The scale comes from Smithsonian Butte and the West Temple, so that both stand where Holmes drew them.
"""
from multiprocessing import Pool
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, median_filter

from frame import BEND, EYE, LEFT, MIDDLE, PUBLISHED, RIGHT, STAND, Ground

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
  if "search" in sys.argv:
    points = [(x, y) for x in np.arange(316800, 317560, 20.) for y in np.arange(4106900, 4107620, 20.)]
    with Pool() as pool:
      for row in sorted(r for r in pool.map(score, points, chunksize=8) if r)[:12]:
        print(*[round(float(v), 2) for v in row])
