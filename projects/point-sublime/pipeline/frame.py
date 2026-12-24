"""The viewpoint, the height grids and the fit of the three sheets, shared by the other scripts.

Positions are NAD83 / UTM 12N in meters. Heights come from the finest grid that covers a point.
"""
import numpy as np
from scipy.ndimage import map_coordinates

FOUND = (387521, 4006638)  # where the bearings of twenty summits meet, on the face of the cliff
STAND = (387544, 4006634)  # the viewpoint of the page: the rim above it, with the widest open view
EYE = 1.7
BEND = .87 / 12742000  # curve of the earth, less 13 percent for light that bends in the air

# name: west, north, cell, columns, rows, height step in the packed file
GRIDS = {
  "near1": (387008, 4007152, 1, 1024, 1024, .05),
  "near4": (384448, 4009712, 4, 1536, 1536, .15),
  "canyon": (378240, 4011240, 8, 2560, 2560, .3),
  "core": (367040, 4018000, 16, 2560, 2560, .5),
  "far": (262000, 4120000, 120, 2304, 2048, 1.5),
}
LIDAR = {"near": (386900, 388200, 4005900, 4007400, 12), "wide": (385600, 389400, 4004600, 4008600, 11)}  # box and depth of the point tree

# The three sheets on the 4800 px scans: edges of the drawing, pixels per degree, bearing at column 0, row of the
# horizon and stretch of heights, as fit.py gives them for STAND.
SHEETS = [
  dict(box=(196, 150, 4615, 2680), scale=57.43, start=83.36, horizon=634.3, stretch=1.103),
  dict(box=(226, 150, 4615, 2658), scale=50.27, start=159.03, horizon=593.2, stretch=1.261),
  dict(box=(153, 140, 4620, 2675), scale=52.74, start=252.26, horizon=571.7, stretch=1.454),
]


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


def rock(layers, x, y, z):
  """The rock layer of each point, 0 for the Kaibab at the rim down to 10 for the oldest rocks."""
  n = layers.shape[1]
  u, v = (x - GRIDS["core"][0] + 320) / 800 - .5, (GRIDS["core"][1] + 320 - y) / 800 - .5
  return sum((z < map_coordinates(a, [v.clip(0, n - 1), u.clip(0, n - 1)], order=1)).astype(int) for a in layers)
