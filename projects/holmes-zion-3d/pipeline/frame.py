"""The viewpoint, the height grids and the fit of the plate, shared by the other scripts.

Positions are NAD83 / UTM 12N in meters. Heights come from the finest grid that covers a point.
"""
import numpy as np
from scipy.ndimage import map_coordinates

STAND = (317133, 4107228)  # the viewpoint of the page
PUBLISHED = (317249.9, 4107249.7)  # the estimate in the Day 6 note
EYE = 1.7
BEND = .87 / 12742000  # curve of the earth, less 13 percent for light that bends in the air

# name: west, north, cell, columns, rows, height step in the packed file
GRIDS = {
  "near1": (316738, 4107762, 1, 1024, 1024, .05),
  "near4": (315202, 4109298, 4, 1024, 1024, .1),
  "towers": (318500, 4126740, 5, 2048, 2048, .2),
  "core": (302500, 4131660, 10, 2816, 2816, .25),
  "far": (270000, 4166000, 60, 1536, 1536, 1),
}
LIDAR = {"near": (316700, 318100, 4107000, 4108600, 12), "wide": (315300, 318900, 4106600, 4110000, 11)}  # box and depth of the point tree

# The drawing on the 4800 px scan: its edges, pixels per degree, the bearing at its middle and the row of the
# horizon, as viewpoint.py gives them for the page. Heights fit best at STRETCH times their true size.
STRETCH = 1.24
LEFT, TOP, RIGHT, BOTTOM = 205, 170, 4620, 2650
PER_DEGREE, CENTER, HORIZON = 44.47, 6.51, 1534.65
MIDDLE = (LEFT + RIGHT) / 2


class Ground:
  def __init__(self, source, names=tuple(GRIDS)):
    self.grids = [(np.load(source / f"{n}.npy"), *GRIDS[n][:3]) for n in names]

  def __call__(self, x, y):
    x, y = np.asarray(x, "f8"), np.asarray(y, "f8")
    out = np.full(x.shape, np.nan)
    for a, west, north, cell in reversed(self.grids):
      u, v = (x - west) / cell - .5, (north - y) / cell - .5
      m = (u > 0) & (v > 0) & (u < a.shape[1] - 1) & (v < a.shape[0] - 1)
      out[m] = map_coordinates(a, [v[m], u[m]], order=1)
    return out
