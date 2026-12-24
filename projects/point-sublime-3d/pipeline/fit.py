"""Fit each sheet to the summits seen from the viewpoint: its scale, direction, horizon and stretch of heights.

  python fit.py SOURCE

The summits were read off the scans for scripts/holmes-viewpoints. The page takes the numbers from frame.py.
"""
from pathlib import Path
import sys

import numpy as np

from frame import BEND, EYE, STAND, Ground

sys.path.append(str(Path(__file__).resolve().parents[3] / "scripts/holmes-viewpoints"))
from marks import SUBLIME, SUBLIME_ROWS
from resect import Plate

ground = Ground(Path(sys.argv[1]))
eye = ground([STAND[0]], [STAND[1]])[0] + EYE
plate = Plate(SUBLIME)
miss, sheets = plate.fit(np.array(STAND, float))
at, rows = plate.g - STAND, np.array(SUBLIME_ROWS, float)
reach = np.hypot(*at.T)


def summit(x, y, far):
  # The highest ground near the mark, since the marks came from coarser grids.
  r = 300 if far else 60
  u, v = np.meshgrid(np.arange(x - r, x + r + 1, 10.), np.arange(y - r, y + r + 1, 10.))
  return np.nanmax(ground(u, v))


top = np.array([summit(x, y, d > 30000) for (x, y), d in zip(plate.g, reach)])
angle = np.degrees(np.arctan2(top - eye - BEND * reach ** 2, reach))
print("eye", round(eye, 1))
for k, (scale, start) in enumerate(sheets):
  m = plate.s == k
  w = np.ones(m.sum())
  for _ in range(20):
    a = np.stack([angle[m] * scale, np.ones(m.sum())], 1)
    q, *_ = np.linalg.lstsq(a * w[:, None], -rows[m] * w, rcond=None)
    left = a @ q + rows[m]
    w = 1 / (1 + (left / 20) ** 2) ** .5
  print(f"sheet {k + 1}: {scale:.2f} px per degree, bearing {start:.2f} at column 0, horizon at row {-q[1]:.1f}, heights {q[0]:.3f}")
  for i, j in enumerate(np.flatnonzero(m)):
    print(f"   {plate.marks[j][1]:24s} {miss[j] / scale:+.2f} degrees across, {left[i] / scale:+.2f} up, {reach[j] / 1000:.1f} km")
