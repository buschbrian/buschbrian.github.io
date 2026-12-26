"""Compare every system with the figures on the Day 22 posters.

  uv run --python 3.13 --with numpy --with rasterio --with geopandas --with shapely --with pyproj python check.py SOURCE
"""
from pathlib import Path
import sys

import numpy as np
import rasterio
import shapely

from zones import SYSTEMS, error, systems

POSTED = {"utm": (-5.2, 2.0, 17), "spc83": (-3.5, -.1, 9), "state": (-2.9, 2.3, 51), "regional": (-1.9, .9, 97), "local": (-1.4, .5, 99.8)}


def table(source, step=1000):
  utah, sets = systems(source)
  with rasterio.open(source / "dem200.tif") as s:
    z = s.read(1)
  # 400 m ground at the middle of each kilometer, as on the poster
  z = z.reshape(1500, 2, 1200, 2).mean((1, 3))
  xs, ys = np.meshgrid(np.arange(-240000 + step / 2, 240000, step), np.arange(300000 - step / 2, -300000, -step))
  xs, ys = xs.ravel(), ys.ravel()
  h = z[((300000 - ys) // 400).astype(int), ((xs + 240000) // 400).astype(int)]
  out = {}
  for name in SYSTEMS:
    parts = []
    for zone in sets[name]:
      inside = shapely.contains_xy(zone[2], xs, ys)
      parts.append(error(zone[1], xs[inside], ys[inside], h[inside]))
    v = np.concatenate(parts)
    out[name] = dict(low=float(v.min()), high=float(v.max()), within=float((abs(v) <= 1).mean() * 100), cells=int(v.size),
                     share=float(v.size / shapely.contains_xy(utah, xs, ys).sum()), ranges=[(float(p.min()), float(p.max())) if p.size else None for p in parts])
  return out


if __name__ == "__main__":
  for name, t in table(Path(sys.argv[1])).items():
    print(name, {k: round(v, 2) for k, v in t.items() if k != "ranges"}, "posted", POSTED[name])
