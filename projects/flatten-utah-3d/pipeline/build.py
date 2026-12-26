"""Cut the paper of each system into triangles, and pack it with the ground into data/.

  uv run --python 3.13 --with numpy --with rasterio --with geopandas --with shapely --with pyproj python build.py SOURCE
"""
import gzip
import json
from pathlib import Path
import sys

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
import shapely
from shapely.geometry import LineString, box
from pyproj import Transformer

from check import table
from zones import ALBERS, SYSTEMS, TYPES, back, paper, read, systems

CELL, XY, UP = 200, 10, .25     # m: ground cells, step of the stored corners, step of the paper heights
PIECE = {"local": 3000}         # m, the size of the triangles; 8 km elsewhere, where the paper bends less than 2 m between corners
PLACES = [("Salt Lake City", 40.7608, -111.8910), ("Ogden", 41.2230, -111.9738), ("Provo", 40.2338, -111.6585), ("Logan", 41.7370, -111.8338),
          ("St. George", 37.0965, -113.5684), ("Cedar City", 37.6775, -113.0619), ("Moab", 38.5733, -109.5498), ("Vernal", 40.4555, -109.5287),
          ("Price", 39.5994, -110.8107), ("Richfield", 38.7725, -112.0841), ("Blanding", 37.6242, -109.4782), ("Delta", 39.3522, -112.5772),
          ("Wendover", 40.7372, -114.0375), ("Green River", 38.9952, -110.1618), ("Kanab", 37.0475, -112.5263), ("Kings Peak", 40.7764, -110.3729)]
source, target = Path(sys.argv[1]), Path(__file__).parents[1] / "data"
target.mkdir(exist_ok=True)
there = Transformer.from_crs(4269, ALBERS, always_xy=True)
utah, sets = systems(source)
figures = table(source)
l, b, r, t = utah.bounds
west, south, east, north = (int(np.floor((l - 1000) / 2000) * 2000), int(np.floor((b - 1000) / 2000) * 2000), int(np.ceil((r + 1000) / 2000) * 2000), int(np.ceil((t + 1000) / 2000) * 2000))
cols, rows = (east - west) // CELL, (north - south) // CELL


def pack(values):
  """Whole numbers as the error of a guess from three neighbors, high bytes first. See unpack in lake-bonneville/model.js."""
  d = values.astype("i4")
  d[:, 1:] = np.diff(d, axis=1)
  d[1:] = np.diff(d, axis=0)
  code = (d << 1) ^ (d >> 31)
  assert code.max() < 65536
  return (code >> 8).astype("u1").tobytes() + (code & 255).astype("u1").tobytes()


def save(name, body):
  with (target / name).open("wb") as f, gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0, compresslevel=9) as stream:
    stream.write(body)
  print(name, round((target / name).stat().st_size / 1e6, 2), "MB", flush=True)


def across(zone, x, y):
  """Distance from the line the projection is built along, in meters."""
  name, proj, _, p = zone
  lon, lat = back.transform(x, y)
  if name.startswith("State Plane"):
    low, high = {"North": (40 + 43 / 60, 41 + 47 / 60), "Central": (39 + 1 / 60, 40.65), "South": (37 + 13 / 60, 38.35)}[name.split()[-1]]
    return (lat - (low + high) / 2) * 111000
  if name.startswith("UTM"):
    return proj(lon, lat)[0] - 500000
  if p["ProjAbrv"] == "LC1":
    return (lat - p["Lat0_deg"]) * 111000
  e, n = proj(lon, lat)
  a = np.radians(p["SkewAz_deg"]) if p["ProjAbrv"] == "OMC" else 0
  return e * np.cos(a) - n * np.sin(a)


def height(system, x, y):
  """The paper of another system under these corners. Where the 79 zones leave a gap, the regional zone stands in."""
  out = np.full(x.size, np.nan)
  for group in (["local", "regional"] if system == "local" else [system]):
    zones = sets[group]
    for zone in zones:
      need = np.isnan(out) & shapely.contains_xy(zone[2], x, y)
      if need.any():
        out[need] = paper(zone[1], x[need], y[need])
    if group == "local":
      continue
    left = np.isnan(out)
    if left.any():
      near = np.argmin([shapely.distance(z[2], shapely.points(x[left], y[left])) for z in zones], axis=0)
      out[left] = [float(paper(zones[k][1], a, c)) for k, a, c in zip(near, x[left], y[left])]
  return out


def cut(name):
  size, zones = PIECE.get(name, 8000), sets[name]
  shapes = [z[2] for z in zones]
  if name in ("spc83", "regional"):
    shapes = list(shapely.coverage_simplify(shapes, 400))
  else:
    shapes = [s.simplify(60) for s in shapes]
  corners, triangles, edges, of = [], [], [], []
  for k, (zone, shape) in enumerate(zip(zones, shapes)):
    seen = {}

    def corner(p):
      key = (round((p[0] - west) / XY), round((p[1] - south) / XY))
      if key not in seen:
        seen[key] = len(corners)
        corners.append(key)
        of.append(k)
      return seen[key]

    x0, y0, x1, y1 = shape.bounds
    # Every outline is split where it crosses the squares, so the pieces of a zone share all their corners.
    grid = [box(x, y, x + size, y + size) for x in np.arange(np.floor(x0 / size) * size, x1, size) for y in np.arange(np.floor(y0 / size) * size, y1, size)]
    pieces = shapely.intersection(shape, grid)
    lines = shapely.union_all([p.boundary for p in pieces if not p.is_empty and p.area > 1])
    for polygon in shapely.get_parts(shapely.polygonize(shapely.get_parts(lines))):
      if not shape.contains(polygon.representative_point()):
        continue
      for tri in shapely.get_parts(shapely.constrained_delaunay_triangles(polygon)):
        c = shapely.get_coordinates(tri)[:3]
        (ax, ay), (bx, by) = c[1] - c[0], c[2] - c[0]
        if ax * by < ay * bx:
          c = c[::-1]
        ids = [corner(p) for p in c]
        if len(set(ids)) == 3:
          triangles.append(ids)
    ring = shapely.segmentize(shape.boundary, size / 2)
    for line in shapely.get_parts(ring):
      ids = [corner(p) for p in shapely.get_coordinates(line)]
      edges += [(a, c) for a, c in zip(ids, ids[1:]) if a != c]
  c = np.array(corners)
  x, y, of = c[:, 0] * XY + west, c[:, 1] * XY + south, np.array(of)
  own, u = np.zeros(x.size), np.zeros(x.size)
  for k, zone in enumerate(zones):
    own[of == k], u[of == k] = paper(zone[1], x[of == k], y[of == k]), across(zone, x[of == k].astype(float), y[of == k].astype(float))
  heights = [own if s == name else height(s, x.astype(float), y.astype(float)) for s in SYSTEMS]
  whole = lambda a, step: np.rint(np.asarray(a) / step).astype("<i2").tobytes()
  assert len(corners) < 65536 and max(abs(h).max() for h in heights) < 32767 * UP and abs(u).max() < 32767 * 20
  body = c.astype("<u2").tobytes() + b"".join(whole(h, UP) for h in heights) + whole(u, 20) + np.array(triangles, "<u2").tobytes() + np.array(edges, "<u2").tobytes() + of.astype("u1").tobytes()
  print(name, len(zones), "zones", len(corners), "corners", len(triangles), "triangles", len(edges), "edges", flush=True)
  covered = sum(shapely.Polygon(c[t]).area for t in triangles) * XY * XY
  assert abs(covered / sum(s.area for s in shapes) - 1) < .002, covered / sum(s.area for s in shapes)
  return body, dict(corners=len(corners), triangles=len(triangles), edges=len(edges))


def axis(zone):
  """The line a zone is built along, long enough to cross the zone."""
  _, _, shape, p = zone
  x0, y0, x1, y1 = shape.bounds
  reach = np.linspace(-1, 1, 25) * np.hypot(x1 - x0, y1 - y0)
  cx, cy = shape.centroid.x, shape.centroid.y
  lon, lat = back.transform(cx, cy)
  if p["ProjAbrv"] == "TM":
    xs, ys = there.transform(np.full(25, p["Lon0_W_deg"]), lat + reach / 111000)
  elif p["ProjAbrv"] == "LC1":
    xs, ys = there.transform(lon + reach / 85000, np.full(25, p["Lat0_deg"]))
  else:
    return None
  line = LineString(zip(xs, ys))
  return line.distance(shape) / 1609.344


with rasterio.open(source / "dem200.tif") as s:
  z = s.read(1, window=rasterio.windows.from_bounds(west, south, east, north, s.transform))
grid = from_origin(west, north, CELL, CELL)
inside = rasterize([utah.buffer(3000)], (rows, cols), transform=grid, dtype="u1")
lakes = read(source, "lakes")
# Lakes that dry out for years have their own class in this layer, and stay land here.
water = rasterize([g for g, kind in zip(lakes.geometry, lakes["FTYPE"]) if kind in ("LAKE/POND", "RESERVOIR")], (rows, cols), transform=grid, dtype="u1") * inside
low = int(z[inside == 1].min())
ground = np.where(inside == 1, np.rint(z) - low, 0).astype("i4")
save("ground.gz", pack(ground) + pack(water.astype("i4")))
info = dict(cols=cols, rows=rows, cell=CELL, low=low, west=west, south=south, north=north, xy=XY, up=UP, systems=[])
body = b""
for name in SYSTEMS:
  part, counts = cut(name)
  body += part
  f = figures[name]
  entry = dict(id=name, **counts, low=round(f["low"], 2), high=round(f["high"], 2), within=round(f["within"], 1), share=round(f["share"], 3), zones=[])
  for zone, span in zip(sets[name], f["ranges"]):
    label, _, shape, p = zone
    spot = shape.representative_point()
    x0, y0, x1, y1 = shape.bounds
    one = dict(name=label, miles=round(shape.area / 1609.344 ** 2), at=[round(spot.x), round(spot.y)], box=[round(v) for v in shape.bounds])
    if span:
      one["range"] = [round(v, 2) for v in span]
    if p:
      one.update(type=p["ProjAbrv"], lat=p["Lat0_deg"], lon=p["Lon0_W_deg"], scale=p["ProjScale"], away=axis(zone))
      if p["ProjAbrv"] == "OMC":
        one["tilt"] = p["SkewAz_deg"]
      if one["away"] is None:
        del one["away"]
      else:
        one["away"] = round(one["away"])
    entry["zones"].append(one)
  info["systems"].append(entry)
save("paper.gz", body)
px, py = there.transform([p[2] for p in PLACES], [p[1] for p in PLACES])
info["places"] = [[p[0], round(x), round(y)] for p, x, y in zip(PLACES, px, py)]
(target / "utah.json").write_text(json.dumps(info, separators=(",", ":")) + "\n")
for name, x, y in info["places"]:
  print(name, round(float(z[(north - y) // CELL, (x - west) // CELL]) / .3048), end="; ")
print("\nframe", cols, rows, west, south, "ground", low, z[inside == 1].max(), "lakes", round(float(water.mean()), 3))
