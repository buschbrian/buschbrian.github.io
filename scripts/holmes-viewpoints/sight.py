"""Limit the search to places from which every summit used can be seen.

  python sight.py SOURCE sublime|zion
"""
from multiprocessing import Pool
import sys

import numpy as np
from scipy.optimize import linprog

from ground import BEND, Ground
from marks import SUBLIME, ZION
from resect import Plate

AREA = {"sublime": (SUBLIME, (383000, 392000, 4001500, 4011500), 1000), "zion": (ZION, (311000, 325000, 4104000, 4112500), 1500)}
SLACK = .15  # degrees, for summits that the 10 m grid cuts off and for the few steps an artist would take


def sees(ground, x, y, targets, heights):
  """How far each summit stands above whatever is in front of it, in degrees. Below 0 it is hidden."""
  z, out = ground.top(x, y, 30)[2] + 1.7, []
  for (a, b), h in zip(targets, heights):
    far = np.hypot(a - x, b - y)
    t = np.concatenate([np.arange(150, min(3000, far - 200), 15), np.arange(3000, far - 200, 45)])
    if far < 400:
      return np.full(len(targets), -90.)
    front = np.degrees(np.arctan2(ground(x + (a - x) * t / far, y + (b - y) * t / far) - z - BEND * t * t, t)).max()
    out.append(np.degrees(np.arctan2(h - z - BEND * far * far, far)) - front)
  return np.array(out)


def worst(p):
  """The largest miss in degrees, on any sheet, when each sheet is laid down to make that miss as small as possible."""
  a, out = np.arctan2(PLATE.g[:, 0] - p[0], PLATE.g[:, 1] - p[1]), 0
  for k in range(PLATE.n):
    m = PLATE.s == k
    b = np.degrees(np.angle(np.exp(1j * (a[m] - np.angle(np.exp(1j * a[m]).mean())))))
    x = PLATE.x[m] / 1000
    A = np.c_[np.r_[x, -x], np.r_[np.ones(len(x)), -np.ones(len(x))], -np.ones(2 * len(x))]
    out = max(out, linprog([0, 0, 1], A, np.r_[b, -b], bounds=[(0, None), (None, None), (0, None)]).fun)
  return float(out)


def one(p):
  return min(sees(GROUND, *p, PLATE.g, HEIGHTS))


GROUND = Ground(sys.argv[1], sys.argv[2])
MARKS, BOX, LOW = AREA[sys.argv[2]]
PLATE = Plate(MARKS)
HEIGHTS = np.array([max(GROUND.top(*p, 30)[2] if BOX[0] - 12000 < p[0] < BOX[1] + 12000 and BOX[2] - 12000 < p[1] < BOX[3] + 13000 else 0, float(GROUND(*p))) for p in PLATE.g])

if __name__ == "__main__":
  spots = [(a, b) for a in range(BOX[0], BOX[1], 50) for b in range(BOX[2], BOX[3], 50) if GROUND(a, b) > LOW]
  with Pool(9) as pool:
    open_view = [p for p, v in zip(spots, pool.map(one, spots, chunksize=200)) if v > -SLACK]
  print(len(spots), "spots,", len(open_view), "see every summit")
  far = sorted((worst(p), *p) for p in open_view)[0]
  print("smallest possible largest miss: %.2f degrees at %d %d" % far)
  skip = {"all": [], "without the two ends": ["Smithsonian Butte", "Eagle Crags"], "without Eagle Crags": ["Eagle Crags"], "without Smithsonian Butte": ["Smithsonian Butte"]} if sys.argv[2] == "zion" else {"all": []}
  for name, drop in skip.items():
    use = np.array([i for i, m in enumerate(MARKS) if m[1] not in drop])
    rows, kept = sorted((PLATE.cost(p, use), *p) for p in open_view), []
    for r in rows:
      if all(np.hypot(r[1] - k[1], r[2] - k[2]) > 300 for k in kept):
        kept.append(r)
      if len(kept) == 4:
        break
    print(name)
    for c, a, b in kept:
      miss, sheets = PLATE.fit((a, b), use)
      print("  %.3f %d %d ground %.0f scale %s misses in degrees %s" % (c, a, b, GROUND(a, b), [round(float(s[0]), 1) for s in sheets], [round(float(m / sheets[PLATE.s[i]][0]), 1) for i, m in zip(use, miss)]))
