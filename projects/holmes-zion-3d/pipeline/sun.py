"""Ask which sun best explains where the dark tint lies on the plate.

  python sun.py SOURCE

It compares the darkness of the plate with modeled light for many places of the sun, on ground more than 4 km away.
Broad changes of tone are taken out first, since they belong to the print and not to the light.
"""
from multiprocessing import Pool
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

from frame import BEND, CENTER, EYE, GRIDS, HORIZON, MIDDLE, PER_DEGREE, STAND, STRETCH, Ground

source = Path(sys.argv[1])
CELL = 30
west, north, *_ = GRIDS["core"]
land = np.load(source / "core.npy")[:2814, :2814].reshape(938, 3, 938, 3).mean((1, 3))
gy, gx = np.gradient(land, CELL)
normal = np.stack([-gx, gy, np.ones_like(land)], -1)
normal /= np.linalg.norm(normal, axis=-1, keepdims=True)

# The ground seen at each point of a grid on the plate.
column, angle = np.arange(560, 4300, 6), np.arange(3.6, -7, -.06)
bearing, reach = np.radians(CENTER + (column - MIDDLE) / PER_DEGREE), np.arange(1500, 30000, 15.)
ground = Ground(source)
z = ground(STAND[0] + reach[:, None] * np.sin(bearing), STAND[1] + reach[:, None] * np.cos(bearing))
eye = ground([STAND[0]], [STAND[1]])[0] + EYE
highest = np.maximum.accumulate(np.degrees(np.arctan2(z - eye - BEND * reach[:, None] ** 2, reach[:, None])), 0)
distance = reach[np.stack([np.argmax(highest >= a, 0) for a in angle])]
r = (north - STAND[1] - distance * np.cos(bearing)) / CELL - .5
c = (STAND[0] + distance * np.sin(bearing) - west) / CELL - .5
seen = (highest[-1][None] >= angle[:, None]) & (r > 1) & (r < 936) & (c > 1) & (c < 936) & (distance > 4000)


def detail(a):
  a = gaussian_filter(a, 1.5)
  return a - gaussian_filter(np.where(seen, a, 0), 40) / np.maximum(gaussian_filter(seen.astype(float), 40), .05)


scan = gaussian_filter(np.asarray(Image.open(source / "plate.jpg").convert("L"), float), 6)
plate = detail(scan[np.round(HORIZON - angle * STRETCH * PER_DEGREE).astype(int)[:, None], column[None]])


def match(sun):
  a, b = np.radians(sun)
  light = np.clip(normal @ np.array([np.sin(a) * np.cos(b), np.cos(a) * np.cos(b), np.sin(b)]), 0, 1)
  shade, (rows, cols) = np.zeros(land.shape, bool), np.mgrid[:938, :938]
  for n in np.concatenate([np.arange(1.5, 20, 1.), np.arange(20, 120, 3)]):
    y, x = np.round(rows - n * np.cos(a)).astype(int).clip(0, 937), np.round(cols + n * np.sin(a)).astype(int).clip(0, 937)
    shade |= land[y, x] > land + n * CELL * np.tan(b) + 4
  model = detail(map_coordinates(light * ~shade, [r.clip(0, 937), c.clip(0, 937)], order=1))
  return np.corrcoef(model[seen], plate[seen])[0, 1]


if __name__ == "__main__":
  bearings, heights = range(60, 300, 15), (20, 30, 40, 50)
  with Pool() as pool:
    found = np.array(pool.map(match, [(a, b) for a in bearings for b in heights])).reshape(-1, len(heights))
  print("sun bearing, then the correlation with the sun", *heights, "degrees high")
  for a, row in zip(bearings, found):
    print(a, *row.round(2))
