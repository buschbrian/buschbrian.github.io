"""How many residents are a 10-minute walk from service, for every hour of a weekday, Saturday and Sunday.

  uv run --python 3.13 --with numpy --with scipy --with shapely --with geopandas --with pyproj python clock.py WORK

For an hour, the longest wait at a stop counts the last departure before the hour and the first one after it, as in the note.
"""
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import sys

import numpy as np
from pyproj import Transformer

import reach
import service

WAITS = (10, 15, 30, 60)
HOURS = range(4, 26)


def day_shares(args):
  work, day = args
  net = reach.Network(work)
  people, _, (edge, along), _ = reach.doors(work, net)
  # Cells at the same spot on a street, to 5 m, are counted together.
  key = edge * 4096 + np.minimum(along // 5, 4095).astype(np.int64)
  key[edge < 0] = -1
  key, inverse = np.unique(key, return_inverse=True)
  count = np.bincount(inverse, people[:, 2])
  spots = np.where(key < 0, -1, key // 4096), np.minimum((key % 4096) * 5. + 2.5, net.length[key // 4096])
  stops, _, days = service.load(work)
  groups = days[day]
  to = Transformer.from_crs(4326, 26912, always_xy=True)

  def residents(ids):
    if not ids:
      return 0
    ids = sorted(ids)
    x, y = to.transform([float(stops[s]["stop_lon"]) for s in ids], [float(stops[s]["stop_lat"]) for s in ids])
    e, s, _ = net.snap(np.array(x), np.array(y))
    at = e[e >= 0], s[e >= 0]
    return round(float(count[net.at(net.walk(*at), at, spots) <= reach.LIMIT].sum()))

  out = {}
  for h in HOURS:
    leaving = {s for (s, _), d in groups.items() if any(h * 60 <= t < h * 60 + 60 for t, _ in d)}
    out[h] = [residents(service.frequent(groups, h * 60, h * 60 + 60, w)) for w in WAITS] + [residents(leaving)]
  if day == "weekday":
    out["posted window"] = [residents(service.frequent(groups, 660, 840, w)) for w in WAITS]
  return day, out


if __name__ == "__main__":
  work = sys.argv[1]
  with ProcessPoolExecutor(3) as pool:
    result = dict(pool.map(day_shares, [(work, d) for d in service.DAYS]))
  Path(work, "clock.json").write_text(json.dumps(result))
  for day, hours in result.items():
    print(day, "| longest wait 10, 15, 30, 60 minutes, any departure in the hour")
    for h, v in hours.items():
      print(f"  {h!s:>13}", "  ".join(f"{n / 2469539:6.1%}" for n in v), f" {v[1]:>9,}")
