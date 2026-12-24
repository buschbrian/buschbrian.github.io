"""Build the walking network from an OpenStreetMap extract, with the rules in the Day 7 note.

  uv run --python 3.13 --with osmium --with numpy --with pyproj python network.py WORK
"""
import collections
import itertools
from pathlib import Path
import sys

import numpy as np
import osmium
from pyproj import Transformer

# The four counties, plus the stops outside them.
BOX = (-113.2, 39.7, -110.8, 41.75)
WALK = set("trunk trunk_link primary primary_link secondary secondary_link tertiary tertiary_link unclassified "
           "residential living_street service road track pedestrian footway path steps cycleway bridleway".split())
NO_FOOT = {"no", "use_sidepath"}
YES_FOOT = {"yes", "designated", "permissive"}


def verdict(t):
  """Empty to keep the way, None if it is not a way to walk on, else the reason it was dropped."""
  hw = t.get("highway", "")
  if hw == "platform" or t.get("railway") == "platform" or (t.get("public_transport") == "platform" and hw not in WALK):
    return "platform"
  if hw not in WALK:
    return f"highway={hw}" if hw else None
  foot = t.get("foot", "")
  if foot in NO_FOOT:
    return f"foot={foot}"
  if t.get("access") == "no" and foot not in YES_FOOT:
    return "access=no"
  return ""


def read(path):
  ways, kinds, dropped = [], [], collections.Counter()
  lonlat = {}
  fp = osmium.FileProcessor(str(path)).with_locations().with_filter(osmium.filter.KeyFilter("highway", "railway", "public_transport"))
  for o in fp:
    if not o.is_way():
      continue
    why = verdict(o.tags)
    if why:
      dropped[why] += 1
    if why != "":
      continue
    nodes = [n for n in o.nodes if n.location.valid()]
    if len(nodes) < 2 or not (BOX[0] <= nodes[0].lon <= BOX[2] and BOX[1] <= nodes[0].lat <= BOX[3]):
      continue
    ways.append([n.ref for n in nodes])
    kinds.append(o.tags.get("highway"))
    lonlat.update((n.ref, (n.lon, n.lat)) for n in nodes)
  return ways, kinds, lonlat, dropped


def build(work):
  ways, kinds, lonlat, dropped = read(work / "utah.osm.pbf")
  refs = np.fromiter(lonlat, np.int64, len(lonlat))
  xy = np.array(list(lonlat.values()))
  at = dict(zip(refs.tolist(), range(len(refs))))
  x, y = Transformer.from_crs(4326, 26912, always_xy=True).transform(xy[:, 0], xy[:, 1])
  # A junction is a node two kept ways share, a node one way passes twice, or an end.
  uses = collections.Counter(itertools.chain.from_iterable(ways))
  a, b, start, pts, kind = [], [], [0], [], []
  names = sorted(set(kinds))
  for way, k in zip(ways, kinds):
    seg = [at[way[0]]]
    for ref in way[1:]:
      seg.append(at[ref])
      if uses[ref] > 1 or ref == way[-1]:
        if len(seg) > 1:
          a.append(seg[0]); b.append(seg[-1]); pts += seg; start.append(len(pts)); kind.append(names.index(k))
        seg = [at[ref]]
  out = dict(x=x, y=y, a=np.array(a), b=np.array(b), start=np.array(start), pts=np.array(pts), kind=np.array(kind, np.uint8),
             names=np.array(names))
  np.savez(work / "network.npz", **out)
  print("ways", len(ways), "| note 464460")
  print("edges", len(a), "| note 1148031")
  print("dropped", dropped.most_common(12))
  print("kinds", collections.Counter(kinds).most_common())


if __name__ == "__main__":
  build(Path(sys.argv[1]))
