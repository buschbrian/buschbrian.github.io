"""Find where an artist stood from the bearings of summits, the way a surveyor would.

  python resect.py          Point Sublime
  python resect.py zion     the Zion plate

Unknown: the position, and for each sheet the bearing at its left edge and the scale. Heights are not used.
Misses are measured on the paper, in pixels of the scan. Every point of a 200 m grid is tried first, so the
answer does not depend on a first guess. Nothing here knows where the plate says it was drawn.
"""
import sys

import numpy as np
from scipy.optimize import minimize

from marks import SUBLIME, ZION

SOFT = 30  # pixels, about half a degree. Beyond this a miss counts less.


class Plate:
  def __init__(self, marks):
    names = list(dict.fromkeys(m[0] for m in marks))
    self.marks, self.n = marks, len(names)
    self.s, self.x = np.array([names.index(m[0]) for m in marks]), np.array([m[2] for m in marks], float)
    self.g = np.array([m[3:5] for m in marks], float)

  def fit(self, p, use=None):
    """The best scale and direction of each sheet for a position, and the misses in pixels."""
    use = np.arange(len(self.x)) if use is None else use
    s, x, g = self.s[use], self.x[use], self.g[use]
    a, miss, sheets = np.arctan2(g[:, 0] - p[0], g[:, 1] - p[1]), np.zeros(len(x)), []
    for k in range(self.n):
      m = s == k
      mid = np.angle(np.exp(1j * a[m]).mean())
      b, w = np.degrees(np.angle(np.exp(1j * (a[m] - mid)))), np.ones(m.sum())
      for _ in range(8):
        mb, mx = (w * b).sum() / w.sum(), (w * x[m]).sum() / w.sum()
        scale = np.clip((w * (b - mb) * (x[m] - mx)).sum() / max((w * (b - mb) ** 2).sum(), 1e-9), 20, 150)
        e = x[m] - mx - scale * (b - mb)
        w = 1 / (1 + (e / SOFT) ** 2)
      miss[m] = e
      sheets.append((scale, (np.degrees(mid) + mb - mx / scale) % 360))
    return miss, sheets

  def cost(self, p, use=None):
    return float(np.log1p((self.fit(p, use)[0] / SOFT) ** 2).mean())

  def near(self, p, use=None):
    return minimize(lambda q: self.cost(p + q * 100, use), [0, 0], method="Nelder-Mead", options={"xatol": .01, "fatol": 1e-7, "initial_simplex": [[0, 0], [1, 0], [0, 1]]}).x * 100 + p

  def search(self, box, step=200):
    points = [(self.cost((a, b)), a, b) for a in range(box[0], box[1], step) for b in range(box[2], box[3], step)]
    out = []
    for _, a, b in sorted(points):
      if all(np.hypot(a - u, b - v) > 1500 for _, u, v in out):
        q = self.near(np.array([a, b], float))
        if all(np.hypot(q[0] - u, q[1] - v) > 1500 for _, u, v in out):
          out.append((self.cost(q), *q))
      if len(out) == 4:
        return sorted(out)


def report(marks, box):
  plate = Plate(marks)
  found = plate.search(box)
  print("best places, cost, east, north:", *["\n  %.3f %.0f %.0f" % f for f in found])
  p = np.array(found[0][1:])
  miss, sheets = plate.fit(p)
  print("pixels per degree and bearing at column 0:", [(round(float(a), 1), round(float(b), 1)) for a, b in sheets])
  for i, m in enumerate(marks):
    print("  %-5s %-24s %+6.0f px %+.2f degrees" % (m[0], m[1], miss[i], miss[i] / sheets[plate.s[i]][0]))
  print("median miss %.0f px" % np.median(abs(miss)))
  every = np.arange(len(marks))
  print("leaving out one summit moves it by at most %.0f m" % max(np.hypot(*(plate.near(p, every[every != i]) - p)) for i in every))
  rng, d = np.random.default_rng(1), []
  while len(d) < 200:
    use = np.concatenate([rng.choice(every[plate.s == k], (plate.s == k).sum()) for k in range(plate.n)])
    if min(len(set(use[plate.s[use] == k])) for k in range(plate.n)) > 2:
      d.append(plate.near(p, use) - p)
  d = np.array(d)
  print("resampling the summits: half within %.0f m, 95 percent within %.0f m; spread east %.0f, north %.0f" % (*np.percentile(np.hypot(*d.T), [50, 95]), *d.std(0)))
  return p, plate


if __name__ == "__main__":
  if "zion" in sys.argv:
    report(ZION, (311000, 325000, 4102000, 4112000))
  else:
    report(SUBLIME, (370000, 410000, 3995000, 4025000))
