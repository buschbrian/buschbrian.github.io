"""Prepare Day 24, where a raindrop in Utah ends up: the streams, the ground and the way that rain runs.

  python day24_streams.py FOLDER

FOLDER keeps the downloads, so a second run only fetches what is missing. The script writes the pictures and
day24.json into the explorer's assets, and the plain arrays into FOLDER/plain. Then pack those:

  python pack.py FOLDER/plain

Needs numpy, scipy, shapely, pyproj, rasterio, numba, contourpy, pillow, and the GDAL command line tools.
Sources: NHDPlus V2 from the USGS water data service (streams, flows, lakes), USGS 3DEP 1 arc-second (terrain), the
Great Salt Lake shore at 4,205 ft and the Sevier Lake outline of the posted map, in day24_lakes.json. day24_west.py
prepares the land, lakes and seas below Utah, and names the sources for them.
"""
import heapq
import json
from pathlib import Path
import re
import sys

import numba
import numpy as np
from PIL import Image
from rasterio.features import rasterize, shapes, sieve
from rasterio.transform import from_origin
from scipy.ndimage import gaussian_filter, label, minimum_filter
from scipy.sparse import coo_array
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
import shapely
from shapely.geometry import shape

from day24_west import (COLORADO, COLUMBIA, DEM, FIELDS, FULL, LOW, RENAME, UNNAMED, WIDE, abroad, basins, below_utah, buried, earth, level_of, light_map, pages,
                        project, shore_map, similkameen, to_xy, tributaries, warp, waters, west_ground)

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "projects/30-day-map-challenge-explorer/assets/explore"
OUTLINE = ROOT / "assets/data/day-4-utah-outline.geojson"
WEST, NORTH, COLS, ROWS, CELL = -210_000, 255_000, 1680, 2060, 300  # m, the runoff grid; the light is at half of it
BOX = "-114.35,36.7,-108.75,42.3"
PLACES = {  # in the order of the posted map: name, rivers, color
  "gulf": ("Gulf of California", "by the Green, San Juan and Colorado", "#4fa3e0"),
  "pacific": ("Pacific Ocean", "by the Raft, Snake and Columbia", "#5fc98c"),
  "gsl": ("Great Salt Lake", "by the Bear, Weber, Jordan and Provo", "#f07a52"),
  "sevier": ("Sevier Lake", "by the Sevier and Beaver", "#b98ae0"),
  "closed": ("Desert sinks", "closed basins of the West Desert", "#bfae8a"),
}
ORDER = list(PLACES)
PUBLISHED = {"gulf": 56.1, "pacific": 0.6, "gsl": 12.3, "sevier": 13.3, "closed": 17.7}  # percent of stream length, from the note
NOT_LAKES = {"Great Salt Lake", "Kennecott Tailings Pond Number One", "North Bay", "Mud Lake", "Dike Lake"}
ABROAD = {"Columbia River": 60_000, "Kootenay River": 12_000, "Pend Oreille River": 26_000, "Similkameen River": 2300, "Pasayten River": 400, "Ashnola River": 200}  # cfs, only for the width of the lines in Canada


# ---- downloads ----
def download(folder):
  raw = folder / "raw"
  raw.mkdir(parents=True, exist_ok=True)
  flow = "nhdflowline_network"
  reaches = pages(raw, "box", flow, bbox=BOX, properties=FIELDS)
  for river in ("Raft River", "Snake River", "Columbia River", "Colorado River", "Green River", "San Juan River", "Bear River"):
    reaches += pages(raw, river.split()[0], flow, gnis_name=river, properties=FIELDS)
  # the Snake and the Columbia have reaches without a name, so they also come by their main path
  for path in {int(f["properties"]["levelpathi"]) for f in reaches
               if f["properties"]["gnis_name"] in ("Snake River", "Columbia River") and f["properties"]["streamorde"] >= 7}:
    reaches += pages(raw, f"path{path}", flow, levelpathi=path, properties=FIELDS)
  water = pages(raw, "water", "nhdwaterbody", bbox=BOX, properties="comid,gnis_name,areasqkm,ftype")
  dem = warp(folder, "utah150", [DEM.format(n, w) for n in range(37, 44) for w in range(109, 116)], (WEST, NORTH, COLS, ROWS, CELL), 150)
  reaches += tributaries(raw)
  return list({f["properties"]["comid"]: f for f in reaches}.values()), water, dem


# ---- the network ----
def destinations(reaches, gsl, sevier):
  """The place where each terminal path ends, by the rules of the posted map."""
  near_gsl, near_sevier = gsl.buffer(3000), sevier.buffer(3000)
  last = {f["properties"]["hydroseq"]: f for f in reaches}

  def region(p):
    vpu = str(p["vpuid"])[:2]
    return "gulf" if vpu in ("14", "15") else "pacific" if vpu == "17" else "closed"

  def end(path, p):
    if path not in last:
      return region(p)
    lon, lat = shapely.get_coordinates(shape(last[path]["geometry"]))[-1]
    at = shapely.Point(to_xy.transform(lon, lat))
    return ("gulf" if lat < 33.5 else "pacific" if lon < -120 else "gsl" if near_gsl.contains(at)
            else "sevier" if near_sevier.contains(at) else region(last[path]["properties"]))

  known = {}
  for f in reaches:
    p = f["properties"]
    # a path without its end in the data goes with the region of each reach
    key = p["terminalpa"] if p["terminalpa"] in last else (p["terminalpa"], p["vpuid"])
    if key not in known:
      known[key] = end(p["terminalpa"], p)
    yield ORDER.index(known[key])


def network(reaches, gsl, sevier, utah):
  dest = np.array(list(destinations(reaches, gsl, sevier)))
  keep = np.array([f["properties"]["ftype"] not in ("CanalDitch", "Pipeline") and f["properties"]["divergence"] != 2 for f in reaches])
  at = {int(f["properties"]["hydroseq"]): i for i, f in enumerate(reaches)}
  link = np.zeros(len(reaches), bool)  # the canals and side branches on the way of another reach. The shares leave them out
  for i in np.flatnonzero(keep):
    j = at.get(int(reaches[i]["properties"]["dnhydroseq"]), -1)
    while j >= 0 and not keep[j] and not link[j]:
      link[j] = True
      j = at.get(int(reaches[j]["properties"]["dnhydroseq"]), -1)
  keep, link = keep | link, link[keep | link]
  kept = [f for f, k in zip(reaches, keep) if k]
  dest = dest[keep]
  num = {k: np.array([-9999 if f["properties"][k] is None else f["properties"][k] for f in kept], "f8") for k in
         ("hydroseq", "levelpathi", "terminalpa", "streamorde", "pathlength", "lengthkm", "totma", "maxelevsmo", "minelevsmo", "qa_ma", "qe_ma")}
  line = project(np.array([shapely.force_2d(shape(f["geometry"])) for f in kept]))
  line = np.array([shapely.line_merge(g) if g.geom_type == "MultiLineString" else g for g in line], object)
  assert all(g.geom_type == "LineString" for g in line)
  # the adjusted flow, unless it is more than five times the flow without the adjustment
  flow = np.where((num["qa_ma"] > 0) & (num["qe_ma"] > 5 * num["qa_ma"]), num["qa_ma"], num["qe_ma"]).clip(0)
  index = {int(h): i for i, h in enumerate(num["hydroseq"])}
  down = np.array([index.get(int(f["properties"]["dnhydroseq"]), -1) for f in kept])
  # the paths across Great Salt Lake and Sevier Lake are fans, so they stop at the shore
  artificial = np.array([f["properties"]["ftype"] == "ArtificialPath" for f in kept])
  drop = np.zeros(len(kept), bool)
  for lake in (gsl, sevier):
    shapely.prepare(lake)
    for i in np.flatnonzero(np.isin(dest, [ORDER.index("gsl"), ORDER.index("sevier")]) & shapely.intersects(lake, line)):
      outside = shapely.difference(line[i], lake)
      if outside.length < 200 or artificial[i] and outside.length < line[i].length / 2:
        drop[i] = True
      elif lake.contains(shapely.get_point(line[i], -1)):
        line[i] = shapely.get_parts(outside)[0]
  down[(down >= 0) & drop[down]] = -1
  in_utah = shapely.intersects(utah, line) & ~drop
  inside = in_utah & ~link
  length = np.zeros(len(kept))
  length[inside] = shapely.length(shapely.intersection(line[inside], utah))
  share = {k: 100 * length[dest == i].sum() / length.sum() for i, k in enumerate(ORDER)}
  print(int(inside.sum()), "reaches in Utah:", {k: round(v, 2) for k, v in share.items()})
  assert all(abs(share[k] - PUBLISHED[k]) < 0.1 for k in ORDER), "the shares are not the published ones"
  names = [(f["properties"]["gnis_name"] or "").strip() for f in kept]
  names = ["" if re.search(r"s.uaw|\bcoon\b", n, re.I) else n for n in names]  # names that are or can read as slurs
  return dict(line=line, dest=dest, flow=flow, down=down, drop=drop, link=link, inside=inside, in_utah=in_utah, names=names, **num)


def web(lines, step, join):
  """The points of lines, the line of each point, and a graph where the end of a line joins the nearest other one."""
  lines = [shapely.segmentize(g, step) for g in lines]
  xy = np.concatenate([shapely.get_coordinates(g) for g in lines])
  part = np.repeat(np.arange(len(lines)), shapely.get_num_coordinates(lines))
  a = np.flatnonzero(part[1:] == part[:-1])
  b, new = a + 1, part[1:] != part[:-1]
  for i in np.flatnonzero(np.r_[True, new] | np.r_[new, True]):
    others = np.flatnonzero(part != part[i])
    j = others[np.argmin(np.hypot(*(xy[others] - xy[i]).T))]
    if np.hypot(*(xy[j] - xy[i])) < join:
      a, b = np.r_[a, i], np.r_[b, j]
  return xy, part, coo_array((np.hypot(*(xy[a] - xy[b]).T) + step / 500, (a, b)), (len(xy), len(xy))).tocsr()


def trace(graph, s, t):
  """The points of the shortest way from s to t, or None."""
  far, before = dijkstra(graph, directed=False, indices=s, return_predecessors=True)
  if not np.isfinite(far[t]):
    return None
  way = [t]
  while way[-1] != s:
    way.append(before[way[-1]])
  return way[::-1]


def lengthen(net, more):
  """Adds km to the way of some reaches, and so to that of all reaches above them."""
  more = more.copy()
  for i in np.argsort(net["hydroseq"]):  # from the sea up
    if net["down"][i] >= 0:
      more[i] += more[net["down"][i]]
  net["pathlength"] += more


def append(net, i, **changes):
  """A copy of reach i with some other values. Gives its number."""
  for key, values in net.items():
    if key == "names":
      values.append(changes.get("names", values[i]))
      continue
    grown = np.empty(len(values) + 1, values.dtype)
    grown[:-1], grown[-1] = values, changes.get(key, values[i])
    net[key] = grown
  return len(net["line"]) - 1


def underground(net, pipes):
  """The ways of City Creek and Emigration Creek to the Jordan River, which NHDPlus leaves open."""
  net["pipe"] = np.zeros(len(net["line"]), bool)
  for creek, lines in pipes.items():
    i = next(i for i in np.flatnonzero(net["down"] >= 0) if net["names"][i] == creek and net["names"][net["down"][i]] == "Jordan River"
             and shapely.distance(shapely.get_point(net["line"][i], -1), shapely.get_point(net["line"][net["down"][i]], 0)) > 3000)
    jordan = [j for j in np.flatnonzero(~net["drop"]) if net["names"][j] == "Jordan River"]
    xy, _, graph = web(lines, 50, 60)
    s = int(np.argmin(np.hypot(*(xy - shapely.get_coordinates(net["line"][i])[-1]).T)))
    (_, near), away = shapely.STRtree(net["line"][jordan]).query_nearest(shapely.points(xy), return_distance=True, all_matches=False)
    t = int(np.argmin(away))
    j = jordan[near[t]]
    way = trace(graph, s, t)
    assert way and away[t] < 400, creek
    # the river is cut in two where the pipe comes in
    whole = net["line"][j]
    at = whole.project(shapely.Point(xy[t]))
    share, spot = at / whole.length, whole.interpolate(at)
    c = shapely.get_coordinates(whole)
    place = np.array([whole.project(shapely.Point(p)) for p in c])
    here, height = shapely.get_coordinates(spot), net["maxelevsmo"][j] + (net["minelevsmo"][j] - net["maxelevsmo"][j]) * share
    km, days = net["lengthkm"][j], net["totma"][j]
    lower = append(net, j, line=shapely.LineString(np.vstack([here, c[place > at + 1]])), lengthkm=km * (1 - share), totma=days * (1 - share) if days >= 0 else days,
                   maxelevsmo=height, hydroseq=net["hydroseq"][j] - .25)
    for key, value in {"line": shapely.LineString(np.vstack([c[place < at - 1], here])), "lengthkm": km * share, "totma": days * share if days >= 0 else days, "minelevsmo": height,
                       "pathlength": net["pathlength"][j] + km * (1 - share), "down": lower}.items():
      net[key][j] = value
    pipe = shapely.LineString(np.vstack([shapely.get_coordinates(net["line"][i])[-1], xy[way], here]))
    entry = net["pathlength"][lower] + net["lengthkm"][lower]
    n = append(net, i, line=pipe, lengthkm=pipe.length / 1000, pathlength=entry, down=lower, totma=-9999, maxelevsmo=net["minelevsmo"][i], minelevsmo=min(height, net["minelevsmo"][i]),
               hydroseq=net["hydroseq"][i] - .25, link=True, inside=False, pipe=True)
    print("under Salt Lake City:", creek, round(pipe.length / 1000, 2), "km, to the Jordan River", round(entry, 1), "km from the end")
    more = np.zeros(len(net["line"]))
    more[i] = entry + pipe.length / 1000 - net["pathlength"][i]
    net["down"][i] = n
    lengthen(net, more)


def over_canada(net, canada):
  """The ways through Canada of the rivers that leave the United States and come back, or join one that does."""
  xy, part, graph = web([g for _, g in canada], 500, 8000)
  tree = cKDTree(xy)
  for i in np.flatnonzero((net["terminalpa"] == COLUMBIA) & (net["down"] >= 0) & ~net["drop"]):
    j = net["down"][i]
    start, stop = shapely.get_coordinates(net["line"][i])[-1], shapely.get_coordinates(net["line"][j])[0]
    if np.hypot(*(start - stop)) < 8000 or min(start[1], stop[1]) < 990_000:
      continue
    (from_a, to_a), (s, t) = tree.query([start, stop])
    way = trace(graph, s, t)
    if max(from_a, to_a) > 8000 or not way:
      print("no way through Canada:", net["names"][i], round(from_a), round(to_a))
      continue
    names = [canada[part[v]][0] for v in way]
    for k in range(1, len(way)):  # a short step over another line keeps its name
      if names[k] != names[k - 1] and (k + 6 >= len(way) or names[k + 6] != names[k]):
        names[k] = names[k - 1]
    cuts = [0, *(k for k in range(1, len(way)) if names[k] != names[k - 1]), len(way)]
    pieces = [(names[p], [xy[v] for v in way[p:q + 1]]) for p, q in zip(cuts, cuts[1:])]
    pieces[0][1].insert(0, start)
    pieces[-1][1].append(stop)
    yield i, j, [(name, shapely.LineString(c)) for name, c in pieces if len(c) > 1]


def go_abroad(net, rivers, more, wide):
  """Adds the Colorado in Mexico, so that its water comes to the Gulf, and the lines of the Columbia basin in Canada."""
  end = int(np.flatnonzero((net["terminalpa"] == COLORADO) & (net["hydroseq"] == COLORADO))[0])
  colorado, canada = abroad(rivers, shapely.get_coordinates(net["line"][end])[-1], shapely.Point(to_xy.transform(-114.8, 31.6)))
  canada += more
  km = colorado.length / 1000
  net["pathlength"][net["terminalpa"] == COLORADO] += km
  print("the Colorado in Mexico:", round(km, 1), "km")
  ways, longer = list(over_canada(net, canada)), np.zeros(len(net["line"]))
  for i, _, pieces in ways:
    longer[i] = sum(g.length for _, g in pieces) / 1000
  lengthen(net, longer)

  def height(p):
    r, c = int((WIDE[1] - p[1]) / 750), int((p[0] - WIDE[0]) / 750)
    return float(max(0, wide[r - 2:r + 3, c - 2:c + 3].min()))

  new = [dict(name="Colorado River", line=colorado, flow=net["flow"][end], path=0, top=net["minelevsmo"][end] / 100, bottom=0, dest=ORDER.index("gulf"), level=net["levelpathi"][end])]
  n = len(net["line"])
  for i, j, pieces in ways:
    left, high, low = net["pathlength"][i], net["minelevsmo"][i] / 100, net["maxelevsmo"][j] / 100
    whole = sum(g.length for _, g in pieces) / 1000
    print("through Canada:", net["names"][i] or "-", "to", net["names"][j] or "-", [(name, round(g.length / 1000, 1)) for name, g in pieces])
    net["down"][i] = n + len(new)
    for k, (name, g) in enumerate(pieces):
      top, left = low + (high - low) * (left - net["pathlength"][i] + whole) / whole, left - g.length / 1000
      new.append(dict(name=name, line=g, flow=max(ABROAD.get(name, 0), net["flow"][i]), path=left, top=top, bottom=low + (high - low) * (left - net["pathlength"][i] + whole) / whole,
                      dest=ORDER.index("pacific"), level=-len(new), down=j if k == len(pieces) - 1 else n + len(new) + 1))
  known = np.flatnonzero((net["terminalpa"] == COLUMBIA) & ~net["drop"])
  lines, left, start = list(net["line"][known]), list(net["pathlength"][known]), len(known)
  waiting = []
  for name, g in canada:
    c = shapely.get_coordinates(g)
    first, last = height(c[0]), height(c[-1])
    flat = abs(first - last) < 12  # a lake or a reservoir, so the height does not say which way it runs
    waiting += [(name, turned, max(first, last), min(first, last), flat, g) for turned, ok in ((g, flat or first > last), (shapely.reverse(g), flat or first < last)) if ok]
  while waiting:  # the line whose lower end is nearest to the river that is already there comes next
    tree = shapely.STRtree(lines)
    foot = [shapely.get_point(w[1], -1) for w in waiting]
    (_, near), distance = tree.query_nearest(foot, return_distance=True, all_matches=False)
    k = int(np.argmin(distance + np.array([10_000 * (w[4] and j < start) for w, j in zip(waiting, near)])))
    (name, g, top, bottom, _, same), j = waiting[k], near[k]
    waiting = [w for w in waiting if w[5] is not same]
    if distance[k] > 8000:
      print("left out:", name, round(distance[k] / 1000), "km from the rest")
      continue
    path = left[j] + (lines[j].length - lines[j].project(foot[k])) / 1000
    new.append(dict(name=name, line=g, flow=ABROAD.get(name, 3000), path=path, top=top, bottom=bottom, dest=ORDER.index("pacific"), level=-len(new)))
    lines.append(g)
    left.append(path)
  m = len(new)
  put = {"line": np.array([r["line"] for r in new], object), "dest": [r["dest"] for r in new], "flow": [r["flow"] for r in new], "down": [r.get("down", -1) for r in new], "drop": [False] * m, "link": [False] * m, "pipe": [False] * m,
         "inside": [False] * m, "in_utah": [False] * m, "hydroseq": [0] * m, "levelpathi": [r["level"] for r in new], "terminalpa": [COLORADO] + [COLUMBIA] * (m - 1), "streamorde": [9] * m,
         "pathlength": [r["path"] for r in new], "lengthkm": [r["line"].length / 1000 for r in new], "totma": [-9999] * m,
         "maxelevsmo": [r["top"] * 100 for r in new], "minelevsmo": [r["bottom"] * 100 for r in new], "qa_ma": [r["flow"] for r in new], "qe_ma": [r["flow"] for r in new]}
  for key, values in put.items():
    net[key] = np.concatenate([net[key], np.asarray(values, net[key].dtype)])
  net["names"] += [r["name"] for r in new]
  net["down"][end] = n
  net["abroad"] = np.arange(n + m) >= n


# ---- the runoff ----
STEPS = ((0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1))


@numba.njit
def flood(z, seed):
  """Priority flood from the streams and the end lakes. Each cell gets the steepest of the ways down that end at one."""
  rows, cols = z.shape
  full, rank, way, seen = z.copy(), np.full((rows, cols), -1, np.int64), np.full((rows, cols), 255, np.uint8), np.zeros((rows, cols), np.bool_)
  heap = [(z[0, 0], 0, 0, 0)]
  heap.pop()
  n = k = 0
  for r in range(rows):
    for c in range(cols):
      if seed[r, c] or r in (0, rows - 1) or c in (0, cols - 1):
        heap.append((z[r, c], n, r, c))
        n += 1
        seen[r, c] = True
        way[r, c] = 8 if seed[r, c] == 1 else 9
  heapq.heapify(heap)
  while heap:
    level, _, r, c = heapq.heappop(heap)
    rank[r, c] = k
    k += 1
    best = -1.0
    for j in range(8):
      y, x = r + STEPS[j][0], c + STEPS[j][1]
      if y < 0 or x < 0 or y >= rows or x >= cols:
        continue
      if rank[y, x] >= 0:
        fall = (full[r, c] - full[y, x]) / (1.41421356 if j & 1 else 1.0)
        if way[r, c] < 8 or way[r, c] == 255:
          if fall > best:
            best = fall
            way[r, c] = j
      elif not seen[y, x]:
        seen[y, x] = True
        full[y, x] = max(z[y, x], level)
        heapq.heappush(heap, (full[y, x], n, y, x))
        n += 1
  return way, rank, full


@numba.njit
def ends(way, rank, own):
  """The value of the cell where the water of each cell ends, and the number of steps to it."""
  rows, cols = way.shape
  to, far = np.zeros((rows, cols), np.int64), np.zeros((rows, cols), np.int64)
  for k in np.argsort(rank.ravel()):
    r, c = k // cols, k % cols
    if way[r, c] >= 8:
      to[r, c] = own[r, c]
    else:
      y, x = r + STEPS[way[r, c]][0], c + STEPS[way[r, c]][1]
      to[r, c], far[r, c] = to[y, x], far[y, x] + 1
  return to, far


def runoff(z, streams, lake, dest):
  """streams: reach number + 1 in each cell. lake: 1 Great Salt Lake, 2 Sevier Lake, 3 and up the lakes that pass water on."""
  seed = np.where((lake == 1) | (lake == 2), 2, streams > 0).astype("u1")
  own = np.where(lake == 1, -1, np.where(lake == 2, -2, np.where(streams > 0, streams, -9)))
  way, rank, full = flood(z, seed)
  _, far = ends(way, rank, own)
  # a wide low place without a stream, such as the salt flats, keeps its water
  low, n = label((full - z > .3) & (lake == 0), np.ones((3, 3)))
  cells = np.bincount(low.ravel())
  steps = np.bincount(low.ravel(), far.ravel()) / cells
  for i in np.flatnonzero((cells * (CELL / 1000) ** 2 >= 20) & (steps > 30)):
    if i:
      m = np.flatnonzero(low.ravel() == i)
      seed.ravel()[m[np.argmin(z.ravel()[m])]] = 2
  way, rank, _ = flood(z, seed)
  to, far = ends(way, rank, own)
  place = np.where(to > 0, dest[np.maximum(to, 1) - 1], np.select([to == -1, to == -2], [ORDER.index("gsl"), ORDER.index("sevier")], ORDER.index("closed")))
  return way, to, place.astype("u1"), far


# ---- pictures ----
def pictures(dem, lakes, levels, folder):
  z, box = dem.copy(), (WEST, NORTH, COLS, ROWS, CELL)
  ids = rasterize([(g, i + 1) for i, g in enumerate(lakes.values())], z.shape, transform=from_origin(WEST, NORTH, 150, 150), dtype="u1")
  for i, (name, level) in enumerate(zip(lakes, levels)):
    if name != "Sevier Lake":
      z[ids == i + 1] = level
  light_map(z, 150, ((8, 140), (40, 420)), folder / "day24-ground.webp")
  Image.fromarray(shore_map(list(lakes.values()), box, 150, 600)).save(folder / "day24-lakes.webp", lossless=True, quality=100, method=6)


# ---- the divides ----
def divides(place, utah):
  """The basins as smooth areas, and the lines between them inside Utah."""
  smooth = np.argmax([gaussian_filter((place == i).astype("f4"), 2.5) for i in range(5)], 0).astype("u1")
  smooth = sieve(smooth, 700)
  areas = [shape(g) for g, _ in shapes(smooth, transform=from_origin(WEST, NORTH, CELL, CELL))]
  lines = shapely.line_merge(shapely.unary_union([a.boundary for a in areas]).intersection(utah.buffer(-600)))

  def soften(line):  # Chaikin's corner cutting
    q = shapely.get_coordinates(line.simplify(450))
    for _ in range(3):
      q = np.vstack([q[:1], np.stack([q[:-1] * .75 + q[1:] * .25, q[:-1] * .25 + q[1:] * .75], 1).reshape(-1, 2), q[-1:]])
    return shapely.get_coordinates(shapely.LineString(q).simplify(40))

  return smooth, [(soften(g) / 1000).round(2).ravel().tolist() for g in shapely.get_parts(lines) if g.length > 3000]


def west_lakes(raw, folder, water, lakes, levels, dem, low, wide, gsl):
  """Every lake of the two boxes below Utah: name, area and level in m. The lakes of the Utah map come first."""
  out = [(name, g, None if name == "Sevier Lake" else level) for (name, g), level in zip(lakes.items(), levels)]
  tree, bay = shapely.STRtree(list(lakes.values())), gsl.buffer(12_000)
  boxes = [(low, LOW, 150), (dem, (WEST, NORTH, COLS, ROWS, CELL), 150), (wide, WIDE, 750)]
  more = {}
  for f in water:
    p = f["properties"]
    if p["ftype"] not in ("LakePond", "Reservoir", "StreamRiver"):
      continue
    name, g = UNNAMED.get(int(p["comid"]), (p["gnis_name"] or "").strip()), shapely.make_valid(project(shape(f["geometry"])))
    spot, name = shapely.point_on_surface(g), RENAME.get(name, name)
    if name == "Great Salt Lake" or name in lakes or len(tree.query(spot, "within")) or not name and bay.contains(spot):
      continue
    river = p["ftype"] == "StreamRiver" and int(p["comid"]) not in UNNAMED
    key = p["comid"] if not name or river else name
    more[key] = (name, shapely.union_all([more[key][1], g]) if key in more and more[key][1].distance(g) < 20_000 else g, river)
  known = shapely.STRtree([g for _, g, _ in more.values()])
  north = [(name, g) for source in ("lakes", "lakes_north_america") for name, g in earth(folder, source) if shapely.centroid(g).y > 1_000_000 and g.area > 1.5e7]
  for i, (name, g) in enumerate(north):
    if not len(known.query(g, "intersects")):
      more[f"north {i}"] = (name, g, False)
  for name, g, river in more.values():
    spot = shapely.point_on_surface(max(shapely.get_parts(g), key=shapely.area))
    z, box, cell = next((b for b in boxes if b[1][0] < spot.x < b[1][0] + b[1][2] * b[1][4] and b[1][1] > spot.y > b[1][1] - b[1][3] * b[1][4]), boxes[-1])
    inside = box[0] < spot.x < box[0] + box[2] * box[4] and box[1] > spot.y > box[1] - box[3] * box[4]
    out.append((name, g, None if river or not inside else FULL.get(name) or level_of(g, z, box, cell)))
  return out


def settle(top, bottom, after, line, group, boxes):
  """The heights of the reaches, from the terrain where NHDPlus has none, or one far above the ground.

  NHDPlus gives all of some closed networks the height of their highest divide."""
  start, end = np.full(len(line), np.nan), np.full(len(line), np.nan)
  for z, (west, north, *_), cell in boxes:
    low = minimum_filter(z, 3)
    for out, at in ((start, 0), (end, -1)):
      p = shapely.get_coordinates(shapely.get_point(line, at))
      r, c = ((north - p[:, 1]) / cell).astype(int), ((p[:, 0] - west) / cell).astype(int)
      m = np.isnan(out) & (p[:, 0] > west) & (p[:, 1] < north) & (r < z.shape[0]) & (c < z.shape[1])
      out[m] = low[r[m], c[m]]
  # on the two rivers to the sea, a height far above the ground is that of a full reservoir
  high = ((top - start > 100) | (bottom - end > 100)) & ~np.isin(group, [COLORADO, COLUMBIA])
  # the rest of a flat network goes with its worst part
  flat = {(g, round(t)) for g, t, b, h in zip(group, top, bottom, high) if h and t == b}
  bad = high | np.array([t == b and (g, round(t)) in flat for g, t, b in zip(group, top, bottom)]) | (top <= 0) & (start > 20)
  print("heights from the terrain:", int(bad.sum()), "reaches")
  depth = np.full(len(line), -1)
  for i in range(len(line)):
    way = []
    while i >= 0 and depth[i] < 0:
      way.append(i)
      i = after[i]
    for n, j in enumerate(reversed(way)):
      depth[j] = n + (depth[i] + 1 if i >= 0 else 0)
  for i in np.argsort(depth, kind="stable"):  # from the end up, so that no water runs uphill
    if bad[i]:
      # the lower end of a pipe is at the river, and its height is right
      bottom[i] = min(bottom[i], end[i]) if bottom[i] > 0 else end[i]
      top[i] = start[i]
    if after[i] >= 0:
      bottom[i] = max(bottom[i], top[after[i]])
    top[i] = max(top[i], bottom[i])
  return top, bottom


def main(folder):
  reaches, water, dem = download(folder)
  border = np.array(json.loads(OUTLINE.read_text())["features"][0]["geometry"]["coordinates"][0])
  outline = np.column_stack(to_xy.transform(*shapely.get_coordinates(shapely.segmentize(shapely.LineString(border), .02)).T))
  utah = shapely.Polygon(outline)
  shapely.prepare(utah)
  given = json.loads((Path(__file__).parent / "day24_lakes.json").read_text())
  gsl, sevier = (shapely.make_valid(shapely.union_all([shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) * 1000, [np.reshape(h, (-1, 2)) * 1000 for h in p[1:]]))
                                                       for p in given[k]])) for k in ("Great Salt Lake", "Sevier Lake"))
  net = network(reaches, gsl, sevier, project(shape(json.loads(OUTLINE.read_text())["features"][0]["geometry"])))
  wide, low = west_ground(folder)
  raw = folder / "raw"
  underground(net, buried(raw))
  go_abroad(net, earth(folder, "rivers_lake_centerlines") + earth(folder, "rivers_north_america"), list(similkameen(raw)), wide)
  line, dest, flow, down, inside = (net[k] for k in ("line", "dest", "flow", "down", "inside"))

  lakes, around = {"Great Salt Lake": gsl, "Sevier Lake": sevier}, utah.buffer(30_000)
  for f in water:
    p = f["properties"]
    name = (p["gnis_name"] or "").strip()
    if name and name not in NOT_LAKES and p["ftype"] in ("LakePond", "Reservoir") and p["areasqkm"] >= 2:
      g = shapely.make_valid(project(shape(f["geometry"])))
      if g.intersects(around):
        lakes[name] = shapely.union_all([lakes[name], g]) if name in lakes else g

  # the ground at 300 m, flat on the lakes and cut down to the larger rivers
  at, size = from_origin(WEST, NORTH, CELL, CELL), (ROWS, COLS)
  z = dem.reshape(ROWS, 2, COLS, 2).mean((1, 3)).astype("f4")
  lake = rasterize([(g, i + 1) for i, g in enumerate(lakes.values())], size, transform=at, dtype="u1")
  levels = [float(np.median(z[lake == i + 1])) for i in range(len(lakes))]
  levels[0] = 1281.7  # 4,205 ft
  levels[list(lakes).index("Lake Powell")] = FULL["Lake Powell"]
  for i, name in enumerate(lakes):
    if name != "Sevier Lake":
      z[lake == i + 1] = levels[i]
  here = np.flatnonzero(~net["drop"] & ~net["link"])  # rain does not run to a canal
  here = here[np.argsort(flow[here], kind="stable")]
  here = here[shapely.intersects(shapely.box(WEST, NORTH - ROWS * CELL, WEST + COLS * CELL, NORTH), line[here])]
  bed = net["minelevsmo"] / 100
  rivers = [(line[i], float(bed[i])) for i in here if flow[i] >= 500 and bed[i] > 0]
  cut = rasterize(rivers, size, transform=at, dtype="f4", all_touched=True, fill=9999)
  z = np.minimum(z, np.where(lake > 0, 9999, cut)).astype("f4")
  streams = rasterize([(line[i], int(i) + 1) for i in here], size, transform=at, dtype="i4")
  way, to, place, far = runoff(z, streams, lake, dest)
  state = rasterize([(utah, 1)], size, transform=at, dtype="u1") > 0
  print("area of Utah:", {k: round(100 * float((place[state] == i).mean()), 1) for i, k in enumerate(ORDER)}, "median steps to a stream", np.median(far[state]))

  # the page gets the reaches in Utah, those that take water from it, the larger ones around, the rest of the two rivers
  # that leave for a sea (stream order 5 and up, and order 4 where it has some flow), and all that lie below these
  need = inside.copy()
  need[np.unique(to[state & (to > 0)]) - 1] = True
  near = np.zeros(len(line), bool)
  near[here] = True
  system = np.isin(net["terminalpa"], [COLORADO, COLUMBIA]) & ((net["streamorde"] >= 5) | (net["streamorde"] == 4) & (flow >= 5)) & ~net["drop"] & ~net["link"]
  need |= near & (flow >= 30) | system | net["abroad"]
  stack = list(np.flatnonzero(need))
  while stack:
    j = down[stack.pop()]
    if j >= 0 and not need[j]:
      need[j] = True
      stack.append(j)
  k = np.flatnonzero(need)
  k = k[np.lexsort((-net["hydroseq"][k], net["levelpathi"][k]))]
  new = np.full(len(line), -1)
  new[k] = np.arange(len(k))
  after = np.where(down[k] >= 0, new[down[k]], -1)
  utah_box, low_box = (shapely.box(w, n - r * s, w + c * s, n) for w, n, c, r, s in ((WEST, NORTH, COLS, ROWS, CELL), LOW))
  slack = np.where(shapely.intersects(utah_box, line[k]), 35, np.where(shapely.intersects(low_box, line[k]), 50, 140))
  points = [np.round(shapely.get_coordinates(g) / 10) / 100 for g in shapely.simplify(line[k], slack)]
  names = ["", *sorted({net["names"][i] for i in k} - {""})]
  number = {n: i for i, n in enumerate(names)}
  days = np.where(net["totma"][k] < 0, net["lengthkm"][k] / 26.3, net["totma"][k])  # 1 ft/s where the model has no speed
  top, bottom = np.maximum(net["maxelevsmo"][k] / 100, 0), np.maximum(net["minelevsmo"][k] / 100, 0)
  top, bottom = settle(top, bottom, after, line[k], net["terminalpa"][k], [(dem, (WEST, NORTH), 150), (low, LOW, 150), (wide, WIDE, 750)])

  smooth, between = divides(place, utah)
  out = folder / "plain/explore"
  out.mkdir(parents=True, exist_ok=True)

  def write(name, *arrays):
    (out / f"day24-{name}.bin").write_bytes(b"".join(a.tobytes() for a in arrays))

  write("streams", np.concatenate(points).astype("<f4"))
  write("reaches", (after - np.arange(len(k))).astype("<f4"), flow[k].round(1).astype("<f4"), net["pathlength"][k].round(1).astype("<f4"),
        net["lengthkm"][k].astype("<f4"), days.astype("<f4"), np.array([len(p) for p in points], "<u2"),
        np.array([number[net["names"][i]] for i in k], "<u2"), top.round().astype("<u2"), bottom.round().astype("<u2"), (dest[k] + 8 * net["in_utah"][k] + 16 * net["abroad"][k] + 32 * net["pipe"][k]).astype("u1"))
  write("heights", np.round(z / 2).astype("<u2"))
  write("runoff", way)
  write("basins", (smooth + 8 * ~state)[::2, ::2].astype("u1"))  # 8 is added outside Utah

  about = []
  for i, (name, g) in enumerate(lakes.items()):
    big = max(shapely.get_parts(g), key=lambda q: q.area)
    x, y = (big.representative_point() if name == "Lake Powell" else shapely.Point(shapely.maximum_inscribed_circle(big).coords[0])).coords[0]
    about.append({"name": name, "km2": round(g.area / 1e6, 1), "m": round(levels[i], 1), "at": [round(x / 1000, 1), round(y / 1000, 1)],
                  "dest": int(np.bincount(place[lake == i + 1], minlength=5).argmax()), "box": [round(v / 1000, 1) for v in g.bounds]})
  west = west_lakes(raw, folder, waters(raw, reaches), lakes, levels, dem, low, wide, gsl)
  areas = basins(raw)
  for name, g, level in west[len(lakes):]:
    c = shapely.Point(shapely.maximum_inscribed_circle(max(shapely.get_parts(g), key=shapely.area)).coords[0])
    side = next((d for d, b in zip(("gulf", "pacific"), areas) if b.contains(c)), None)
    if name and level is not None and side and g.area >= (3e6 if low_box.contains(c) else 1e7):
      about.append({"name": name, "km2": round(g.area / 1e6, 1), "m": round(level, 1), "at": [round(c.x / 1000, 1), round(c.y / 1000, 1)], "dest": ORDER.index(side),
                    "box": [round(v / 1000, 1) for v in g.bounds]})
  big = [i for i in np.argsort(flow, kind="stable") if flow[i] >= 500 and bed[i] > 0 and not net["drop"][i] and not net["abroad"][i]]
  below_utah(folder, ASSETS, write, wide, low, west, [(line[i], float(bed[i])) for i in big])
  box = lambda b: {"x0": b[0] / 1000, "y1": b[1] / 1000, "cols": b[2], "rows": b[3], "km": b[4] / 1000}
  meta = {"wide": box(WIDE) | {"step": 4, "low": -6000}, "low": box(LOW) | {"step": 2, "low": -100}, "grid": {"x0": WEST / 1000, "y1": NORTH / 1000, "cols": COLS, "rows": ROWS, "km": CELL / 1000, "step": 2}, "reaches": len(k), "vertices": sum(map(len, points)),
          "order": ORDER, "names": {k: v[0] for k, v in PLACES.items()}, "via": {k: v[1] for k, v in PLACES.items()}, "colors": {k: v[2] for k, v in PLACES.items()},
          "share": {k: round(v) for k, v in PUBLISHED.items()}, "lakes": about, "outline": (outline / 1000).round(2).ravel().tolist(), "divides": between, "streamNames": names}
  (ASSETS / "day24.json").write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False))
  pictures(dem, lakes, levels, ASSETS)
  print(len(k), "reaches,", meta["vertices"], "points,", len(lakes), "lakes")


if __name__ == "__main__":
  main(Path(sys.argv[1]))
