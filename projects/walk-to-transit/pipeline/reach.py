"""Walk ten minutes from the stops along the network, and count the residents there.

  uv run --python 3.13 --with numpy --with scipy --with shapely --with geopandas --with pyproj python reach.py WORK

The posted map used polygons from ArcGIS Pro, trimmed 100 m from the streets. Here each block is cut into 20 m cells. A cell
belongs to its nearest street within TRIM, and it counts when the walk from that spot is short enough.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys

import geopandas as gpd
import numpy as np
from pyproj import Transformer
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
import shapely

import service

LIMIT, TRIM, CELL = 800, 100, 20
COUNTIES = {"057": "Weber", "011": "Davis", "035": "Salt Lake", "049": "Utah"}


class Network:
  def __init__(self, work):
    z = np.load(Path(work) / "network.npz")
    self.x, self.y, self.a, self.b, self.start, self.pts = (z[k] for k in ("x", "y", "a", "b", "start", "pts"))
    xy = np.c_[self.x, self.y][self.pts]
    count = np.diff(self.start)
    self.lines = shapely.linestrings(xy, indices=np.repeat(np.arange(len(count)), count))
    self.length = shapely.length(self.lines)
    self.tree = shapely.STRtree(self.lines)
    self.n = len(self.x)

  def snap(self, x, y):
    """The nearest street to each point: edge (-1 when too far), meters along it, and the gap."""
    points = shapely.points(x, y)
    (i, e), d = self.tree.query_nearest(points, max_distance=TRIM, return_distance=True, all_matches=False)
    edge, along, gap = np.full(len(points), -1), np.zeros(len(points)), np.full(len(points), np.nan)
    edge[i], gap[i], along[i] = e, d, shapely.line_locate_point(self.lines[e], points[i])
    return edge, along, gap

  def walk(self, edge, along):
    """Meters from the nearest of the snapped points to every node, up to LIMIT."""
    k, n = len(edge), self.n
    src = np.arange(n, n + k)
    i = np.r_[self.a, src, src]
    j = np.r_[self.b, self.a[edge], self.b[edge]]
    w = np.r_[self.length, along, self.length[edge] - along]
    order = np.lexsort((w, np.maximum(i, j), np.minimum(i, j)))  # keep the shorter of two parallel ways
    lo, hi, w = np.minimum(i, j)[order], np.maximum(i, j)[order], np.maximum(w[order], 1e-6)
    first = np.r_[True, (lo[1:] != lo[:-1]) | (hi[1:] != hi[:-1])] & (lo != hi)
    g = coo_matrix((w[first], (lo[first], hi[first])), shape=(n + k, n + k)).tocsr()
    return dijkstra(g, directed=False, indices=src, min_only=True, limit=LIMIT)[:n]

  def at(self, dist, stops, spots):
    """The walk in meters from the nearest stop to spots on the streets. Both are (edge, meters along) pairs."""
    (edge, along), (e, s) = stops, spots
    d = np.minimum(dist[self.a[e]] + s, dist[self.b[e]] + self.length[e] - s)
    order = np.argsort(edge)
    lo, hi = np.searchsorted(edge[order], e), np.searchsorted(edge[order], e, side="right")
    for k in range(int((hi - lo).max(initial=0))):  # stops on the same street
      has = lo + k < hi
      d[has] = np.minimum(d[has], np.abs(s[has] - along[order[(lo + k)[has]]]))
    d[e < 0] = np.inf
    return d


def cells(work):
  """Residents of the four counties, spread evenly over each block in 20 m cells: x, y, people, county, block."""
  cache = Path(work) / "cells.npz"
  if not cache.exists():
    blocks = gpd.read_file(Path(work) / "blocks/tl_2020_49_tabblock20.shp", columns=["COUNTYFP20", "POP20", "INTPTLAT20", "INTPTLON20"],
                           where="COUNTYFP20 IN ('057','011','035','049') AND POP20 > 0").to_crs(26912)
    out = []
    for i, (g, pop, county) in enumerate(zip(blocks.geometry, blocks.POP20, blocks.COUNTYFP20)):
      x0, y0, x1, y1 = g.bounds
      size = max(CELL, (g.area / 20000) ** .5)  # a large rural block needs no more than 20,000 cells
      size = min(size, max((g.area / 12) ** .5, 2))  # and a small one gets at least about 12
      gx, gy = np.meshgrid(np.arange(x0 + size / 2, x1, size), np.arange(y0 + size / 2, y1, size))
      shapely.prepare(g)
      inside = shapely.contains_xy(g, gx, gy)
      px, py = gx[inside], gy[inside]
      if not len(px):
        p = g.representative_point(); px, py = np.array([p.x]), np.array([p.y])
      out.append(np.c_[px, py, np.full(len(px), pop / len(px)), np.full(len(px), int(county)), np.full(len(px), i)])
    x, y = Transformer.from_crs(4269, 26912, always_xy=True).transform(blocks.INTPTLON20.astype(float), blocks.INTPTLAT20.astype(float))
    np.savez(cache, cells=np.vstack(out), inner=np.c_[x, y, blocks.POP20])
  z = np.load(cache)
  return z["cells"], z["inner"]


def doors(work, net):
  """The spot on the nearest street for every cell, and for every block's internal point."""
  people, inner = cells(work)
  cache = Path(work) / "doors.npz"
  if not cache.exists():
    parts = np.array_split(people[:, :2], 48) + [inner[:, :2]]
    with ThreadPoolExecutor(10) as pool:
      got = list(pool.map(lambda p: net.snap(p[:, 0], p[:, 1]), parts))
    np.savez(cache, edge=np.concatenate([g[0] for g in got[:-1]]), along=np.concatenate([g[1] for g in got[:-1]]),
             inner_edge=got[-1][0], inner_along=got[-1][1])
  z = np.load(cache)
  return people, inner, (z["edge"], z["along"]), (z["inner_edge"], z["inner_along"])


def main(work):
  net = Network(work)
  people, inner, spots, inner_spots = doors(work, net)
  total = people[:, 2].sum()
  stops, _, days = service.load(work)
  week = days["weekday"]
  tiers = {"any": {s for s, _ in week}, "15": service.frequent(week, 660, 840, 15), "10": service.frequent(week, 660, 840, 10)}
  note = {"any": "55%, 1.35 million, 53.0% by internal point", "15": "21%, about 530,000", "10": "4%, 92,187"}
  to = Transformer.from_crs(4326, 26912, always_xy=True)
  print("residents", round(total), "| note 2469539")
  print(f"cells {len(people)}, more than {TRIM} m from any street: {people[spots[0] < 0, 2].sum():,.0f} residents")
  for name, ids in tiers.items():
    x, y = to.transform([float(stops[s]["stop_lon"]) for s in ids], [float(stops[s]["stop_lat"]) for s in ids])
    edge, along, gap = net.snap(np.array(x), np.array(y))
    if name == "any":
      print(f"snapped {(edge >= 0).sum()} of {len(ids)}, median {np.nanmedian(gap):.1f} m | note: all, 2.5 m")
    at = edge[edge >= 0], along[edge >= 0]
    dist = net.walk(*at)
    n = people[net.at(dist, at, spots) <= LIMIT, 2].sum()
    m = inner[net.at(dist, at, inner_spots) <= LIMIT, 2].sum()
    print(f"{name}: {len(ids)} stops, {n:,.0f} residents, {n / total:.1%}; by internal point {m / total:.1%} | note {note[name]}")


if __name__ == "__main__":
  main(sys.argv[1])
