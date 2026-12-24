"""Fit bearings and heights together, for places from which every summit used can be seen.

  python both.py SOURCE sublime|zion

Each sheet has its own level line and height stretch, between 1 and 1.5 times. Holmes stretched heights on the plates
from Point Sublime too, so a stretch says nothing against a place.
"""
from multiprocessing import Pool
import sys

import numpy as np

import sight
from ground import BEND
from marks import SUBLIME_ROWS, ZION_ROWS
from resect import SOFT

ROWS = np.array(SUBLIME_ROWS if sys.argv[2] == "sublime" else ZION_ROWS, float)
P, G = sight.PLATE, sight.GROUND


def angles(p):
  z, far = G.top(*p, 30)[2] + 1.7, np.hypot(*(P.g - p).T)
  return np.degrees(np.arctan2(sight.HEIGHTS - z - BEND * far * far, far)), z


def soft_line(x, y, slope=None):
  """y = level + slope * x with outliers held back. Returns the misses, the slope and the level."""
  w = np.ones(len(x))
  for _ in range(12):
    mx, my = (w * x).sum() / w.sum(), (w * y).sum() / w.sum()
    k = slope if slope is not None else (w * (x - mx) * (y - my)).sum() / (w * (x - mx) ** 2).sum()
    e = y - my - k * (x - mx)
    w = 1 / (1 + (e / SOFT) ** 2)
  return e, k, my - k * mx


def fit(p, use=None):
  use = np.arange(len(P.x)) if use is None else use
  across, sheets = P.fit(p, use)
  up, z = angles(p)
  down, free = np.zeros(len(use)), []
  for k, (scale, _) in enumerate(sheets):
    m = P.s[use] == k
    if m.any():
      e, slope, _ = soft_line(up[use][m], ROWS[use][m])
      free.append(float(np.clip(-slope / scale, 1, 1.5)))
      down[m] = soft_line(up[use][m], ROWS[use][m], -scale * free[-1])[0]
  cost = lambda e: float(np.log1p((e / SOFT) ** 2).mean())
  return cost(across) + cost(down), cost(across), cost(down), across, down, sheets, free, z


def total(p):
  return fit(np.array(p, float))[:3]


if __name__ == "__main__":
  b = sight.BOX
  spots = [(a, c) for a in range(b[0], b[1], 50) for c in range(b[2], b[3], 50) if G(a, c) > sight.LOW]
  with Pool(5) as pool:
    spots = [p for p, v in zip(spots, pool.map(sight.one, spots, chunksize=200)) if v > -sight.SLACK]
    rows = sorted((*t, *p) for t, p in zip(pool.map(total, spots, chunksize=50), spots))
  kept = []
  for r in rows:
    if all(np.hypot(r[3] - k[3], r[4] - k[4]) > 300 for k in kept):
      kept.append(r)
  print(len(spots), "spots see every summit")
  extra = [] if sys.argv[2] == "sublime" else [("page", (317133, 4107228)), ("published", (317249.9, 4107249.7))]
  for name, p in [("best", r[3:]) for r in kept[:4]] + extra:
    c, a, d, across, down, sheets, free, z = fit(np.array(p, float))
    q = np.array([sheets[k][0] for k in P.s])
    print("%-9s %.2f = across %.2f + up %.2f at %d %d, eye %.0f m, scale %s, stretch %s" % (name, c, a, d, *p, z, [round(float(s[0]), 1) for s in sheets], [round(float(f), 2) for f in free]))
    print("          across", (across / q).round(1).tolist(), "\n          up    ", (-down / q).round(1).tolist())
  for limit in (.1, .25):
    near = np.array([r[3:] for r in rows if r[0] < rows[0][0] + limit])
    print("within", limit, "of the best:", len(near), "spots, east %d to %d, north %d to %d" % (near[:, 0].min(), near[:, 0].max(), near[:, 1].min(), near[:, 1].max()))
  # How far the best place moves when any one summit is left out.
  use = np.arange(len(P.x))
  top = [r[3:] for r in rows[:400]]
  print("leaving one out:")
  for i in use:
    c, p = min((fit(np.array(p, float), use[use != i])[0], p) for p in top)
    print("  %-24s %.2f at %d %d" % (P.marks[i][1], c, *p))
