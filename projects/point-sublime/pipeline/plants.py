"""Find trees and shrubs around the point from lidar returns above the ground.

  python plants.py SOURCE
"""
from pathlib import Path
import sys

import numpy as np
from scipy.ndimage import gaussian_filter, maximum_filter, watershed_ift

from frame import LIDAR, Ground

source = Path(sys.argv[1])
ground = Ground(source, ("near1", "near4"))


def find(name, cell, blur, reach):
  west, east, south, north, _ = LIDAR[name]
  d = np.load(source / f"points-{name}.npz")
  p, kind = d["points"], d["kind"]
  above = p[:, 2] - ground(west + p[:, 0].astype("f8"), south + p[:, 1].astype("f8"))
  m = (kind == 1) & (above > .4) & (above < 40)
  # The highest return in each cell, then one plant for each top.
  top = np.zeros((int((north - south) / cell), int((east - west) / cell)), "f4")
  r = ((north - south - p[m, 1]) / cell).astype(int).clip(0, top.shape[0] - 1)
  c = (p[m, 0] / cell).astype(int).clip(0, top.shape[1] - 1)
  np.maximum.at(top, (r, c), above[m])
  soft = gaussian_filter(top, blur)
  R, C = np.nonzero((maximum_filter(soft, reach) == soft) & (top > .9))
  marks = np.zeros(top.shape, "i4")
  marks[R, C] = np.arange(1, len(R) + 1)
  marks[(top < .35) & (marks == 0)] = -1
  crowns = watershed_ift((255 - np.clip(soft / 8, 0, 1) * 250).astype("u1"), marks)
  crowns[crowns < 0] = 0
  radius = np.sqrt(np.bincount(crowns.ravel(), minlength=len(R) + 1)[1:] * cell * cell / np.pi)
  high = np.array([top[max(0, a - 2):a + 3, max(0, b - 2):b + 3].max() for a, b in zip(R, C)])
  ok = (radius > .6) & (radius < 6)
  np.savez(source / f"plants-{name}.npz", x=west + (C[ok] + .5) * cell, y=north - (R[ok] + .5) * cell, h=high[ok], r=radius[ok])
  print(name, ok.sum(), "plants, height in meters", np.percentile(high[ok], [10, 50, 90]).round(1))


find("near", .5, .8, 5)
find("wide", 1., .5, 3)
