"""Rebuild the folded rock layers from the places where the ground cuts them.

  uv run --python 3.13 --with numpy --with scipy --with geopandas --with pyogrio python fold.py SOURCE WORK

Every mapped contact between two layers is a known height on the surface between them. The layers
were laid down nearly flat, so all of the surfaces share one shape: the top of the Navajo Sandstone
plus the thickness of the rock between. One least squares fit finds that shape as a grid and each
thickness as a gentle trend. Folding tips a layer, so its thickness is measured across the dip.
Where a layer slopes with the ground, contacts alone cannot tell thickness from dip, so published
thicknesses guide the fit. The published structure contours are left out of the first fit and test it.
"""
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import sys

import geopandas as gpd
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.sparse import coo_matrix, diags, eye, kron
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
import shapely

from frame import GROUPS, WIDE

CELL, STEP = 12.5, 500
NAVAJO = 5                 # the reference is the top of this group
LAST = 13                  # the highest surface is the top of the Mesaverde Group
x0, y0, x1, y1 = WIDE
nx, ny = round((x1 - x0) / STEP) + 1, int(np.ceil((y1 - y0) / STEP)) + 1
MID, HALF = np.array([(x0 + x1) / 2, (y0 + y1) / 2]), 50000
SHEER = 3.                 # limit on the correction for steep dips
# Published thickness and its spread in meters for groups 1 to 13, from the unit descriptions of
# UGS Map 267DM and Open-File Report 642, with USGS Bulletin 1239 for the Moenkopi to the Navajo.
KNOWN = [(190, 25), (93, 15), (98, 12), (62, 12), (175, 20), (130, 35), (140, 40), (110, 35), (165, 35), (50, 15), (200, 70), (900, 120), (550, 150)]
TILT = [40] * 10 + [100, 100, 100]   # how much a thickness may change over 50 km
NOISE = 40 ** 2 * 10       # one contact is good to about 40 m, and about 10 neighbors share their error
STIFF = .4                 # weight of smoothness against the contacts


def contacts(rock, z):
  """Heights along the boundary between each group and the next, thinned to one point per 250 m."""
  out = []
  for k in range(LAST + 1):
    for axis in (0, 1):
      a, b = (rock[:-1], rock[1:]) if axis == 0 else (rock[:, :-1], rock[:, 1:])
      r, c = np.nonzero(((a == k) & (b == k + 1)) | ((a == k + 1) & (b == k)))
      h = (z[r, c] + (z[r + 1, c] if axis == 0 else z[r, c + 1])) / 2
      out.append(np.column_stack([np.full(len(r), k), x0 + (c + .5 + .5 * axis) * CELL, y1 - (r + 1 - .5 * axis) * CELL, h]))
  p = np.concatenate(out)
  block = np.column_stack([p[:, 0], p[:, 1] // 250, p[:, 2] // 250]).astype("i8")
  _, where = np.unique(block, axis=0, return_inverse=True)
  order = np.lexsort((p[:, 3], where))
  p, where = p[order], where[order]
  start = np.flatnonzero(np.r_[True, np.diff(where) > 0])
  size = np.diff(np.r_[start, len(p)])
  keep = size >= 4          # shorter ones are mostly slivers where two maps meet
  return p[(start + size // 2)[keep]]


def published(source):
  g = gpd.read_file(next((source / "x").rglob("SanRafaelDesert_GeologicStructureLines.shp"))).to_crs(26912)
  g = g[(g.Type == "Structure contour") & (g.Elevation > 0)]
  rows = []
  for shape, h, datum in zip(g.geometry, g.Elevation, g.Datum):
    # The label of the second set says top of the Chinle. Where its lines meet the mapped contacts
    # they match the base of the Chinle instead, to within 2 m, and lie 96 m below the top.
    k = 5 if "Navajo" in datum else 1
    for part in getattr(shape, "geoms", [shape]):
      for x, y in shapely.get_coordinates(shapely.line_interpolate_point(part, np.arange(0, part.length, 500))):
        rows.append((k, x, y, h))
  return np.array(rows)


def bilinear(xy):
  u, v = (xy[:, 0] - x0) / STEP, (y1 - xy[:, 1]) / STEP
  c, r = np.clip(u.astype(int), 0, nx - 2), np.clip(v.astype(int), 0, ny - 2)
  f, g = u - c, v - r
  rows = np.tile(np.arange(len(xy)), 4)
  cols = np.concatenate([r * nx + c, r * nx + c + 1, (r + 1) * nx + c, (r + 1) * nx + c + 1])
  return coo_matrix((np.concatenate([(1 - f) * (1 - g), f * (1 - g), (1 - f) * g, f * g]), (rows, cols)), (len(xy), nx * ny)).tocsr()


def bending():
  def second(n):
    return diags([1., -2., 1.], [0, 1, 2], (n - 2, n))
  def first(n):
    return diags([-1., 1.], [0, 1], (n - 1, n))
  xx, yy, xy = kron(eye(ny), second(nx)), kron(second(ny), eye(nx)), kron(first(ny), first(nx))
  return (xx.T @ xx + yy.T @ yy + 2 * xy.T @ xy).tocsc()


def trend(k, xy):
  """Thickness between surface k and the reference: a plane where contacts are widespread."""
  e, n = ((xy - MID) / HALF).T
  return np.column_stack([np.ones(len(e)), e, n])


def steepness(R):
  gy, gx = np.gradient(R.reshape(ny, nx), STEP)
  return np.minimum(SHEER, np.sqrt(1 + gx ** 2 + gy ** 2)).ravel()


def fit(points, stiff=STIFF, rounds=7):
  """Returns the reference grid and three thickness numbers for each surface."""
  k, xy, h = points[:, 0].astype(int), points[:, 1:3], points[:, 3]
  B, E = bilinear(xy), bending()
  names = [i for i in range(LAST + 1) if i != NAVAJO]
  weight, lean = np.ones(len(h)), np.ones(len(h))
  hold, pull = np.zeros((3 * len(names),) * 2), np.zeros(3 * len(names))
  for i, ((thick, spread), tilt) in enumerate(zip(KNOWN, TILT), 1):
    for part, sigma, value in ((0, spread, thick), (1, tilt, 0), (2, tilt, 0)):
      row = np.zeros(3 * len(names))
      for at, sign in ((i, 1), (i - 1, -1)):
        if at != NAVAJO:
          row[3 * names.index(at) + part] = sign
      hold += np.outer(row, row) * NOISE / sigma ** 2
      pull += row * value * NOISE / sigma ** 2
  for _ in range(rounds):
    T = np.zeros((len(h), 3 * len(names)))
    for j, i in enumerate(names):
      at = k == i
      T[at, 3 * j:3 * j + 3] = trend(i, xy[at]) * lean[at, None]
    T = coo_matrix(T).tocsr()
    Wt = diags(weight)
    # The grid part is sparse and the thickness part is small, so solve them one after the other.
    grid = splu((B.T @ Wt @ B + stiff * E).tocsc(), permc_spec="MMD_AT_PLUS_A", diag_pivot_thresh=0, options={"SymmetricMode": True})
    across = (B.T @ Wt @ T).toarray()
    solved, plain = grid.solve(across), grid.solve(B.T @ (weight * h))
    c = np.linalg.solve((T.T @ Wt @ T).toarray() + hold - across.T @ solved, T.T @ (weight * h) + pull - across.T @ plain)
    R, C = plain - solved @ c, c.reshape(-1, 3)
    miss = h - B @ R - T @ c
    weight = 1 / (1 + (miss / 40) ** 2) ** 2     # contacts that disagree, such as faults, count less
    lean = B @ steepness(R)
  full = np.zeros((LAST + 1, 3))
  full[names] = C
  return R, full


def predict(R, C, points):
  B, xy = bilinear(points[:, 1:3]), points[:, 1:3]
  return B @ R + (trend(0, xy) * C[points[:, 0].astype(int)]).sum(1) * (B @ steepness(R))


def held_out(args):
  points, fold = args
  # Leave out whole 10 km squares, and score only the points more than 2 km from any point that stays.
  square = (points[:, 1] // 10000 * 7 + points[:, 2] // 10000 * 3).astype(int) % 5
  test = square == fold
  R, C = fit(points[~test])
  far = cKDTree(points[~test, 1:3]).query(points[test, 1:3])[0] > 2000
  test[test] = far
  return np.column_stack([points[test, 0], points[test, 3] - predict(R, C, points[test])])


def report(name, k, miss):
  return {"name": name, "points": len(miss), "bias": round(float(np.median(miss)), 1),
          "p50": round(float(np.median(np.abs(miss))), 1), "p90": round(float(np.percentile(np.abs(miss), 90)), 1)}


if __name__ == "__main__":
  source, work = Path(sys.argv[1]), Path(sys.argv[2])
  points = contacts(np.load(work / "rock.npy"), np.load(work / "z.npy"))
  lines = published(source)
  print(len(points), "contact points", np.bincount(points[:, 0].astype(int)), len(lines), "contour points", flush=True)
  with ProcessPoolExecutor(6) as pool:
    blind = pool.submit(fit, points)
    final = pool.submit(fit, np.concatenate([points, lines]))
    folds = np.concatenate(list(pool.map(held_out, [(points, i) for i in range(5)])))
    (R0, C0), (R, C) = blind.result(), final.result()
  tests = [report("held-out 10 km squares: " + GROUPS[k][0], k, folds[folds[:, 0] == k, 1]) for k in range(LAST + 1) if (folds[:, 0] == k).any()]
  for k in (5, 1):
    at = lines[:, 0] == k
    tests.append(report("published contours, not used: top of " + GROUPS[k][0], k, lines[at, 3] - predict(R0, C0, lines[at])))
  for t in tests:
    print(t)
  print("thickness at the middle of the map, m:")
  tops = [C[k, 0] for k in range(LAST + 1)]
  for k in range(1, LAST + 1):
    print(f"  {GROUPS[k][0]:45s} {tops[k] - tops[k - 1]:7.0f}   trend east {(C[k] - C[k - 1])[1]:6.0f} north {(C[k] - C[k - 1])[2]:6.0f}")
  g = R.reshape(ny, nx)
  print("Navajo top", g.min(), g.max())
  # How often the layer that the fold puts at the ground is the layer on the map, for bare rock.
  rock, z = np.load(work / "rock.npy"), np.load(work / "z.npy")
  r, c = (a.ravel() for a in np.mgrid[4:rock.shape[0]:12, 4:rock.shape[1]:12])
  keep = rock[r, c] <= LAST + 1
  r, c = r[keep], c[keep]
  xy = np.column_stack([x0 + (c + .5) * CELL, y1 - (r + .5) * CELL])
  below = sum((z[r, c] > predict(R, C, np.column_stack([np.full(len(r), k), xy]))).astype(int) for k in range(LAST + 1))
  off = np.abs(below - rock[r, c])
  tests.append({"name": "layer at the ground, bare rock", "same": round(float((off == 0).mean()), 3), "within_one": round(float((off <= 1).mean()), 3)})
  print(tests[-1])
  np.savez(work / "fold.npz", R=R, C=C, points=points, lines=lines)
  (work / "tests.json").write_text(json.dumps(tests, indent=1))
