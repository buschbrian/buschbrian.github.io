"""Export Salt Lake City for the scene: the walking network, the stops with their departures, buildings and background.

  uv run --python 3.13 --with osmium --with numpy --with scipy --with shapely --with geopandas --with pyproj python city.py WORK streets|background

Positions are in units of 0.2 m from the southwest corner, UTM zone 12N.
"""
import gzip
import json
from pathlib import Path
import sys

import numpy as np
import osmium
from pyproj import Transformer
import shapely
import shapely.ops

import reach
import service

OUT = Path(__file__).resolve().parents[1] / "data"
BOX = (-111.962, 40.697, -111.828, 40.787)
UNIT = .2
MAIN = {"trunk", "primary", "secondary", "tertiary"}
STREET = {"residential", "unclassified", "living_street", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
KEYS = osmium.filter.KeyFilter("building", "leisure", "natural", "highway", "railway", "waterway")
to = Transformer.from_crs(4326, 26912, always_xy=True)
X0, Y0 = (int(v) for v in to.transform(BOX[0], BOX[1]))
X1, Y1 = (int(v) for v in to.transform(BOX[2], BOX[3]))


def pack(name, head, arrays):
  """One gzip file: the length of a JSON header, the header, then each array on a 4-byte boundary."""
  body, parts = b"", {}
  for key, a in arrays.items():
    a = np.asarray(a)
    parts[key] = [a.dtype.name, len(body), len(a)]
    body += a.tobytes() + b"\0" * (-a.nbytes % 4)
  text = json.dumps({**head, "arrays": parts}, separators=(",", ":")).encode()
  text += b" " * (-len(text) % 4)
  raw = np.uint32(len(text)).tobytes() + text + body
  (OUT / name).write_bytes(gzip.compress(raw, 9, mtime=0))
  print(name, f"{len(raw) / 1e6:.1f} MB, {(OUT / name).stat().st_size / 1e6:.2f} MB sent")


def grid(x, y):
  return np.round((np.asarray(x) - X0) / UNIT).astype(int), np.round((np.asarray(y) - Y0) / UNIT).astype(int)


def network(work, stops, ids):
  z = dict(np.load(work / "network.npz"))  # read once: an open npz file unpacks an array on every use
  net = reach.Network(work)
  inside = (z["x"] > X0) & (z["x"] < X1) & (z["y"] > Y0) & (z["y"] < Y1)
  x, y = to.transform([float(stops[s]["stop_lon"]) for s in ids], [float(stops[s]["stop_lat"]) for s in ids])
  edge, along, _ = net.snap(np.array(x), np.array(y))
  touch = np.minimum.reduceat(inside[z["pts"]], z["start"][:-1])
  ids = [s for s, e in zip(ids, edge) if e >= 0 and touch[e]]
  at = {}
  for e, s, i in sorted((int(e), float(s), i) for i, (e, s) in enumerate((e, s) for e, s in zip(edge, along) if e >= 0 and touch[e])):
    at.setdefault(e, []).append((s, i))
  number, px, py, stop_node = {}, [], [], [0] * len(ids)

  def node(key, x, y):
    if key not in number:
      number[key] = len(px); px.append(x); py.append(y)
    return number[key]

  a, b, length, kind, count, shape = [], [], [], [], [], []
  for e in np.flatnonzero(touch):
    p = z["pts"][z["start"][e]:z["start"][e + 1]]
    line = shapely.LineString(np.c_[z["x"][p], z["y"][p]])
    name = str(z["names"][z["kind"][e]])
    k = 2 if name in MAIN else 1 if name in STREET else 0
    cuts = [(0., node(("n", int(p[0])), *line.coords[0]))]
    for s, i in at.get(e, []):  # each stop becomes a node, so the page never has to look inside a street
      q = line.interpolate(s)
      stop_node[i] = node(("s", e, round(s, 1)), q.x, q.y)
      if stop_node[i] != cuts[-1][1]:
        cuts.append((s, stop_node[i]))
    cuts.append((line.length, node(("n", int(p[-1])), *line.coords[-1])))
    for (s0, n0), (s1, n1) in zip(cuts, cuts[1:]):
      part = shapely.ops.substring(line, s0, s1) if len(cuts) > 2 else line
      mid = np.array(part.simplify(.4).coords[1:-1]) if s1 > s0 else []
      a.append(n0); b.append(n1); length.append(s1 - s0); kind.append(k); count.append(len(mid)); shape += list(map(tuple, mid))
  gx, gy = grid(px, py)
  sx, sy = grid(*np.array(shape).T)
  pack("streets.bin.gz", {}, dict(a=np.array(a, np.uint32), b=np.array(b, np.uint32), length=np.array(length, np.float32), x=gx.astype(np.uint16),
       y=gy.astype(np.uint16), sx=sx.astype(np.uint16), sy=sy.astype(np.uint16), kind=np.array(kind, np.uint8), count=np.array(count, np.uint16)))
  print("edges", len(a), "nodes", len(px), "stops", len(ids))
  return ids, stop_node


def schedule(stops, routes, days, ids, stop_node):
  """For each day: groups of departures from a stop toward the same next stop, as seconds with a trip number above bit 17."""
  signs, trips, at, arrays = {}, {}, {s: i for i, s in enumerate(ids)}, {}
  for day, groups in days.items():
    owner, size, deps = [], [], []
    for (s, _), d in sorted(groups.items(), key=lambda g: at.get(g[0][0], -1)):
      if s in at:
        owner.append(at[s]); size.append(len(d))
        deps += [round(t * 60) | trips.setdefault(trip, len(trips)) << 17 for t, trip in d]
    arrays |= {f"{day}Stop": np.array(owner, np.uint16), f"{day}Size": np.array(size, np.uint16), f"{day}Time": np.array(deps, np.uint32)}
  assert len(trips) < 1 << 15, "too many trips for 15 bits"
  arrays["tripSign"] = np.array([signs.setdefault((route, head), len(signs)) for route, head, _ in trips], np.uint16)
  x, y = grid(*to.transform([float(stops[s]["stop_lon"]) for s in ids], [float(stops[s]["stop_lat"]) for s in ids]))
  rail = {s for g in days.values() for (s, _), d in g.items() if any(routes[r]["route_type"] != "3" for _, (r, _, _) in d)}
  head = {"signs": [[routes[r]["route_short_name"], routes[r]["route_type"], head] for r, head in signs],
          "stops": [stops[s]["stop_name"].strip() for s in ids], "rail": [int(s in rail) for s in ids]}
  pack("stops.bin.gz", head, {"node": np.array(stop_node, np.uint32), "x": x.astype(np.int32), "y": y.astype(np.int32), **arrays})
  print("trips", len(trips))


def rings(geometry, least=0, tolerance=1):
  for g in shapely.get_parts(shapely.make_valid(geometry)):
    if g.geom_type == "Polygon" and g.area > least:
      yield np.array(g.exterior.simplify(tolerance).coords[:-1])


def cut(work):
  """The part of the extract around the box, with every node its ways need."""
  path = work / "city.osm.pbf"
  if not path.exists():
    part = work / "city-part.osm.pbf"
    part.unlink(missing_ok=True)
    with osmium.BackReferenceWriter(str(part), ref_src=str(work / "utah.osm.pbf"), overwrite=True) as out:
      for o in osmium.FileProcessor(str(work / "utah.osm.pbf"), osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(KEYS):
        if o.is_way() and any(n.location.valid() and BOX[0] - .02 < n.lon < BOX[2] + .02 and BOX[1] - .02 < n.lat < BOX[3] + .02 for n in o.nodes):
          out.add(o)
    part.rename(path)
  return path


def background(work):
  frame = shapely.box(X0, Y0, X1, Y1)
  heights, size, shape = [], [], []
  areas, lines = {"park": [], "water": []}, {"freeway": [], "rail": [], "river": []}
  for o in osmium.FileProcessor(str(cut(work))).with_locations().with_areas().with_filter(KEYS):
    t = o.tags
    if o.is_way():
      n = [p for p in o.nodes if p.location.valid()]
      if len(n) < 2 or not (BOX[0] - .02 < n[0].lon < BOX[2] + .02 and BOX[1] - .02 < n[0].lat < BOX[3] + .02) or t.get("tunnel") == "yes":
        continue
      kind = ("freeway" if t.get("highway") in ("motorway", "motorway_link") else "rail" if t.get("railway") in ("light_rail", "rail", "tram")
              and t.get("service") is None else "river" if t.get("waterway") == "river" else None)
      if kind:
        line = shapely.LineString(np.c_[to.transform([p.lon for p in n], [p.lat for p in n])]).intersection(frame).simplify(1)
        for g in shapely.get_parts(line):
          if g.geom_type == "LineString":
            x, y = grid(*np.array(g.coords).T)
            wide = 1 if t.get("highway") == "motorway_link" else int(t.get("lanes", "4")) if t.get("lanes", "4").isdigit() else 4
            lines[kind].append([wide, np.c_[x, y].ravel().tolist()])
    elif o.is_area():
      kind = "building" if "building" in t else "park" if t.get("leisure") in ("park", "garden") else "water" if t.get("natural") == "water" else None
      first = next((r[0] for r in o.outer_rings()), None)
      if not kind or not first or not first.location.valid() or not (BOX[0] < first.lon < BOX[2] and BOX[1] < first.lat < BOX[3]):
        continue
      for r in o.outer_rings():
        x, y = to.transform([p.lon for p in r], [p.lat for p in r])
        if len(x) < 4:
          continue
        shape_ = shapely.Polygon(np.c_[x, y])
        if kind != "building":
          for q in rings(shape_, 1500, 2):
            areas[kind].append(np.c_[grid(*q.T)].ravel().tolist())
          continue
        try:
          tall = float(t["height"].split()[0]) if "height" in t else float(t["building:levels"]) * 3.5 if "building:levels" in t else 0
        except ValueError:
          tall = 0
        for q in rings(shape_, 40, .8):
          x, y = grid(*q.T)
          if x.min() >= 0 and y.min() >= 0 and x.max() < 65536 and y.max() < 65536:
            heights.append(min(round(tall), 255)); size.append(len(q)); shape.append(np.c_[x, y])
  xy = np.vstack(shape)
  pack("buildings.bin.gz", {}, dict(x=xy[:, 0].astype(np.uint16), y=xy[:, 1].astype(np.uint16), size=np.array(size, np.uint16), height=np.array(heights, np.uint8)))
  print("buildings", len(size), "with a mapped height", int(np.count_nonzero(heights)))
  (OUT / "ground.json").write_text(json.dumps({"unit": UNIT, "corner": [X0, Y0], "size": [X1 - X0, Y1 - Y0], **areas, **lines}, separators=(",", ":")))


def main(work, part):
  OUT.mkdir(exist_ok=True)
  if part == "background":
    return background(work)
  stops, routes, _ = service.load(work)
  _, _, days = service.load(work, sign=lambda t: (t["route_id"], t["trip_headsign"].strip(), t["trip_id"]))
  ids = sorted({s for g in days.values() for s, _ in g})
  ids, nodes = network(work, stops, ids)
  schedule(stops, routes, days, ids, nodes)
  clock = json.loads((work / "clock.json").read_text())
  hours = {day: {h: v for h, v in c.items() if h.isdigit()} for day, c in clock.items()}
  (OUT / "clock.json").write_text(json.dumps({"residents": 2469539, "columns": [10, 15, 30, 60, "any"], **hours}, separators=(",", ":")))


if __name__ == "__main__":
  main(Path(sys.argv[1]), sys.argv[2])
