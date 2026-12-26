"""Trace the cleared ski runs from lidar alone, then compare them with the OpenStreetMap lines.

  uv run --python 3.13 --with numpy,scipy,pyproj,scikit-image,mercantile,rasterio python pipeline/recreate.py CACHE_FOLDER

Run lines.py and lidar.py first. CACHE_FOLDER also holds matched.json and the terrain grids of measure.mjs. Roads, streams
and power lines are the State of Utah's open layers, and lifts are OpenStreetMap's. The run lines are used only after the
tracing is done.
An opening counts as a run when it is 14 to 90 m wide with forest on both sides, goes down within 50 degrees of the
fall line, and is not explained by a lift or power line, a road, a stream, a gully or a meadow. Writes recreate.json.
"""
import json, os, subprocess, sys, urllib.parse, urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from skimage.measure import label
from skimage.morphology import remove_small_objects, skeletonize

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lidar import CELL, Frame
from lines import REACH, classify, section, stations

LAYERS = "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/%s/FeatureServer/0/query?"
KINDS = {"road": "UtahRoads", "stream": "UtahStreamsNHD", "power": "ElectricalLines"}
TREE = 3            # metres; anything taller counts as a tree
WIDTH = 14, 90      # metres
LONG = 150          # metres
STEP = 5            # metres between stations
SIDES = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def fetch_other(cache, boxes):
  """Roads, streams and power lines around each resort, in lon/lat."""
  path = cache + "/lidar/state-lines.json"

  def fetch(job):
    (slug, box), (kind, layer) = job
    lines, start = [], 0
    while True:
      query = urllib.parse.urlencode({"where": "1=1", "geometry": ",".join(map(str, box)), "geometryType": "esriGeometryEnvelope",
                                      "inSR": 4326, "outSR": 4326, "returnGeometry": "true", "resultOffset": start, "f": "json"})
      request = urllib.request.Request(LAYERS % layer + query, headers={"User-Agent": "ski-map-script/1.0"})
      page = json.load(urllib.request.urlopen(request, timeout=90))
      lines += [[p[:2] for p in line] for f in page["features"] for line in f["geometry"]["paths"] if len(line) > 1]
      start += len(page["features"])
      if not page.get("exceededTransferLimit"):
        return slug, kind, lines

  if not os.path.exists(path):
    out = {slug: {} for slug in boxes}
    with ThreadPoolExecutor(4) as pool:
      for slug, kind, lines in pool.map(fetch, [(b, k) for b in boxes.items() for k in KINDS.items()]):
        out[slug][kind] = lines
    json.dump(out, open(path, "w"))
  return json.load(open(path))


def branches(skeleton):
  """The pieces of a one-pixel skeleton between its ends and junctions, as lists of (row, col)."""
  pixels = set(map(tuple, np.argwhere(skeleton)))
  around = {p: [q for d in SIDES if (q := (p[0] + d[0], p[1] + d[1])) in pixels] for p in pixels}
  knots = {p for p in pixels if len(around[p]) != 2}
  out, used = [], set()
  for knot in knots:
    for first in around[knot]:
      if (knot, first) in used:
        continue
      path = [knot, first]
      while path[-1] not in knots:
        ahead = [q for q in around[path[-1]] if q != path[-2]]
        if not ahead or ahead[0] == knot and len(path) > 3:
          break
        path.append(ahead[0])
      used |= {(knot, first), (path[-1], path[-2])}
      out.append(path)
  return out


def join(paths, gap=6):
  """Join branches that carry straight on through a junction."""
  heading = lambda path: np.subtract(path[0], path[min(len(path) - 1, 10)]) / max(np.hypot(*np.subtract(path[0], path[min(len(path) - 1, 10)])), 1)
  paths = [list(p) for p in paths]
  while True:
    ends = [(i, flip, np.array(p[0] if not flip else p[-1]), heading(p if not flip else p[::-1])) for i, p in enumerate(paths) if len(p) > 3 for flip in (0, 1)]
    if not ends:
      return paths
    tree, best = cKDTree([e[2] for e in ends]), []
    for a, b in tree.query_pairs(gap):
      if ends[a][0] != ends[b][0]:
        turn = float(np.dot(ends[a][3], ends[b][3]))
        if turn < -.8:
          best.append((turn, a, b))
    done, drop = set(), set()
    for _, a, b in sorted(best):
      (i, flip_i, *_), (j, flip_j, *_) = ends[a], ends[b]
      if i in done or j in done:
        continue
      first, last = paths[i] if flip_i else paths[i][::-1], paths[j][::-1] if flip_j else paths[j]
      paths[i] = first + last
      done |= {i, j}
      drop.add(j)
    if not drop:
      return paths
    paths = [p for i, p in enumerate(paths) if i not in drop]


def near_share(points, lines, reach):
  """The share of points within reach of any of the lines."""
  if not lines:
    return 0.0
  return float((cKDTree(np.concatenate([Frame.dense(l) for l in lines])).query(points)[0] <= reach).mean())


def trace(frame, height, ground, other):
  """Openings that look like runs, from the lidar alone. Each has its center line, width and the reason it was refused."""
  known = np.isfinite(height) & frame.near
  closed = ndimage.uniform_filter((np.nan_to_num(height) >= TREE).astype("f4"), 3) > .5
  closed = remove_small_objects(closed, max_size=20)
  opening = remove_small_objects(~closed & known, max_size=150)
  half = ndimage.distance_transform_edt(~closed) * CELL
  skeleton = skeletonize(opening) & (half * 2 <= WIDTH[1]) & (half * 2 >= 9)
  for _ in range(2):   # cut the short spurs that point into notches of the forest edge
    for path in branches(skeleton):
      ends = [sum((p[0] + a, p[1] + b) in path or skeleton[min(p[0] + a, skeleton.shape[0] - 1), min(p[1] + b, skeleton.shape[1] - 1)] for a, b in SIDES) for p in (path[0], path[-1])]
      if min(ends) == 1 and len(path) * CELL < 1.2 * max(half[p] for p in path):
        for p in path[1:-1] + [path[0] if ends[0] == 1 else path[-1]]:
          skeleton[p] = False
    skeleton = skeletonize(skeleton)
  smooth = ndimage.gaussian_filter(ground, 5 / CELL)
  slope_y, slope_x = np.gradient(smooth, CELL)
  at = lambda grid, xy, order=1: ndimage.map_coordinates(grid.astype("f4"), [(frame.y0 - xy[..., 1]) / CELL, (xy[..., 0] - frame.x0) / CELL], order=order, mode="nearest")
  found = []
  for path in join(branches(skeleton)):
    if len(path) * CELL < LONG * .7:
      continue
    line = np.array(path, float)
    line = np.c_[frame.x0 + line[:, 1] * CELL, frame.y0 - line[:, 0] * CELL]
    line = ndimage.gaussian_filter1d(line, 4, axis=0, mode="nearest")
    if np.subtract(*at(smooth, line[[0, -1]])) < 0:
      line = line[::-1]
    xy, right = stations(line)
    if len(xy) * STEP < LONG:
      continue
    width = 2 * at(half, xy)
    beyond = lambda side: float(np.mean([at(closed, xy + side * right * (width[:, None] / 2 + more)) for more in (4, 8, 12)]))
    z, along = at(smooth, xy), np.c_[-right[:, 1], right[:, 0]]
    down = -np.diff(z)
    east, north = -at(slope_x, xy), at(slope_y, xy)
    steep = np.hypot(east, north)
    off = np.degrees(np.arccos(np.clip((east * along[:, 0] + north * along[:, 1]) / np.maximum(steep, 1e-6), -1, 1)))
    edge = np.maximum(width, 20)[:, None] / 2 + 5
    dip = np.median((at(smooth, xy + right * edge) + at(smooth, xy - right * edge)) / 2 - z)
    chord = line[-1] - line[0]
    bend = np.abs(np.cross(np.c_[chord[None], [[0]]], np.c_[line - line[0], np.zeros(len(line))])[:, 2]).max() / max(np.hypot(*chord), 1)
    wide, length = float(np.median(width)), len(xy) * STEP
    numbers = dict(
      width=wide, vary=float(width.std() / width.mean()), forest=min(beyond(1), beyond(-1)), pitch=float(np.degrees(np.arctan((z[0] - z[-1]) / length))),
      down=float(np.maximum(down, 0).sum() / max(np.abs(down).sum(), 1e-6)), off=float(np.median(off)), dip=float(dip), bend=float(bend), length=length,
      **{kind: near_share(xy, other[kind], 12) for kind in other})
    n = numbers
    if n["pitch"] < 5 or n["down"] < .9:
      why = "flat or uphill"
    elif n["forest"] < .5:
      why = "no forest on one side"
    elif max(n["lift"], n["power"]) > .5 or bend < 5 and length > 300 and wide < 25:
      why = "lift or power line"
    elif wide < WIDTH[0] or n["road"] > .4 and (wide < 20 or n["off"] > 30):
      why = "road or trail"
    elif n["off"] > 50:
      why = "along the hill, like a trail or a bench"
    elif dip > .1 * wide or n["stream"] > .5 and dip > .04 * wide:
      why = "gully, stream or slide path"
    elif n["vary"] > .5:
      why = "uneven, like a meadow"
    else:
      why = None
    found.append(dict(line=line, xy=xy, width_at=width, why=why, **numbers))
  return found, at, closed, known


def resort_job(job):
  """One resort: trace the openings, then compare them with the mapped lines."""
  cache, resort, extra, mapped = job
  slug = resort["slug"]
  if not os.path.exists(f"{cache}/lidar/{slug}.npz"):
    return slug, None
  frame, grids = Frame(resort), np.load(f"{cache}/lidar/{slug}.npz")
  height, ground, flights = grids["height"], grids["ground"], json.loads(str(grids["notes"]))
  covered = float((np.isfinite(height) & frame.near).sum() / frame.near.sum())
  if covered < .3:
    return slug, dict(flights=flights, covered=covered)
  local = lambda line: np.c_[frame.local(*frame.to_web.transform(*np.array(line, float).T))]
  other = {kind: [local(l) for l in lines] for kind, lines in extra.items()}
  other["lift"] = [np.array(l["line"], float)[:, :2] for l in resort["lifts"]]
  found, at, closed, known = trace(frame, height, ground, other)

  # From here on the mapped lines are used.
  pistes = [local(l) for l in mapped]
  tree = cKDTree(np.concatenate([Frame.dense(l) for l in pistes]))
  for f in found:
    f["mapped"] = float((tree.query(f["xy"])[0] <= np.maximum(15, f["width_at"] / 2)).mean())
  runs = [f for f in found if not f["why"]]
  centers = np.concatenate([f["xy"] for f in runs]) if runs else np.zeros((1, 2)) + 1e9
  widths = np.concatenate([f["width_at"] for f in runs]) if runs else np.zeros(1)
  owner = np.concatenate([np.full(len(f["xy"]), k) for k, f in enumerate(runs)]) if runs else np.zeros(1)
  center_tree, reach = cKDTree(centers), np.arange(-REACH, REACH + 1)
  checks, pairs = {}, {}
  for run in resort["runs"]:
    states, offsets, sizes, hits, spans = [], [], [], [], []
    for part in run["parts"]:
      part = np.array(part, float)
      if np.subtract(*at(ground, part[[0, -1]])) < 0:
        part = part[::-1]
      xy, right = stations(part)
      if not len(xy):
        continue
      grid = xy[:, None] + right[:, None] * reach[None, :, None]
      if at(known, xy).mean() < .8:
        continue
      for row in at(closed, grid, 0) > .5:
        state, offset, size = section(row)
        states.append(state), offsets.append(offset), sizes.append(size)
      gap, spot = center_tree.query(xy)
      hit = gap <= np.maximum(15, widths[spot] / 2)
      hits.append(hit)
      # Stretches of 60 m or more where one traced opening follows the mapped line.
      mark = np.where(hit, owner[spot], -1)
      cuts = np.flatnonzero(np.diff(np.r_[-2, mark, -2]))
      for a, b in zip(cuts[:-1], cuts[1:]):
        if mark[a] >= 0 and (b - a) * STEP >= 60:
          middle = ndimage.gaussian_filter1d(centers[spot[a:b]], 2, axis=0, mode="nearest")
          if np.hypot(*np.diff(middle, axis=0).T).sum() > .7 * (b - a) * STEP:
            spans.append([xy[a:b].round(1).tolist(), middle.round(1).tolist()])
    if states:
      states, offsets, sizes = np.array(states), np.array(offsets), np.array(sizes)
      group, _, share, middle, size = classify(None, False, states, offsets, sizes, (0, 0))
      checks[run["index"]] = [group, middle, size, 1 - share["beside"] - share["trees"], float(np.concatenate(hits).mean()), len(states) * STEP]
      if spans:
        pairs[run["index"]] = spans
  back = lambda line: [[round(v, 5) for v in p] for p in zip(*frame.to_web.transform(*(np.array(line).T / frame.scale + frame.origin[:, None]), direction="INVERSE"))]
  for f in found:
    keep = np.r_[np.arange(0, len(f["xy"]) - 1, 6), len(f["xy"]) - 1]
    f["lonlat"] = back(f["xy"][keep])
    del f["line"], f["xy"], f["width_at"]
  return slug, dict(flights=flights, covered=covered, found=found, checks=checks, pairs=pairs)


def main():
  cache = sys.argv[1]
  resorts = json.load(open(cache + "/matched.json"))
  boxes = json.load(open(cache + "/lines/boxes.json"))
  inside = lambda line, b: any(b[0] < x < b[2] and b[1] < y < b[3] for x, y in line)
  extra, mapped = fetch_other(cache, boxes), defaultdict(list)
  for way in json.load(open(cache + "/lines/osm.json"))["elements"]:
    if way["type"] == "way" and "downhill" in way["tags"]["piste:type"]:
      line = [(p["lon"], p["lat"]) for p in way["geometry"]]
      for slug, box in boxes.items():
        if inside(line, box):
          mapped[slug].append(line)
  with ProcessPoolExecutor() as pool:
    results = dict(pool.map(resort_job, [(cache, r, extra[r["slug"]], mapped[r["slug"]]) for r in resorts]))
  json.dump({s: r for s, r in results.items() if r and "found" in r}, open(cache + "/lidar/found.json", "w"))
  pairs = {s: r["pairs"] for s, r in results.items() if r and r.get("pairs")}
  angles = json.loads(subprocess.run(["node", HERE + "/recreate.mjs", cache], input=json.dumps(pairs), capture_output=True, text=True, check=True).stdout)

  digits = lambda v, n=0: None if v is None else round(v, n)
  out = {
    "about": "Cleared runs traced from open USGS lidar without the OpenStreetMap lines, and compared with them. Metres and degrees. "
             "Most unmatched openings are natural clearings: by eye, 5 of 41 look like cut runs.",
    "flights": {}, "refused": {},
    "run_columns": ["class", "offset_m", "opening_m", "in_the_open", "traced", "checked_m", "off_mapped", "off_traced"], "runs": {},
    "opening_columns": ["resort", "length_m", "width_m", "pitch", "off", "mapped", "line"], "unmatched": [],
  }
  print("resort | flight | covered | traced | km | mapped | partly | not mapped | runs checked | no opening")
  for slug, r in results.items():
    if not r:
      print(slug, "not downloaded")
      continue
    out["flights"][slug] = [[c, digits(s, 2), days] for c, s, days in r["flights"]]
    if "found" not in r:
      print(slug, r["flights"], digits(r["covered"], 2))
      continue
    runs = [f for f in r["found"] if not f["why"]]
    out["refused"][slug] = Counter(f["why"] for f in r["found"] if f["why"])
    bare = [f for f in runs if f["mapped"] < .3]
    for f in sorted(bare, key=lambda f: -f["length"]):
      out["unmatched"].append([slug, f["length"], digits(f["width"]), digits(f["pitch"]), digits(f["off"]), digits(f["mapped"], 2), f["lonlat"]])
    for run, (group, middle, size, clear, traced, length) in r["checks"].items():
      out["runs"][run] = [group, digits(middle, 1), digits(size), digits(clear, 2), digits(traced, 2), length, *[digits(a, 1) for a in angles.get(str(run), [None, None])]]
    good = [f for f in runs if f["mapped"] >= .7]
    print(slug, [d for _, s, d in r["flights"] if s > .02], digits(r["covered"], 2), len(runs), round(sum(f["length"] for f in runs) / 1000, 1), len(good), len(runs) - len(good) - len(bare), len(bare),
          len(r["checks"]), sum(c[3] < .5 for c in r["checks"].values()), dict(out["refused"][slug]), sep=" | ")
  out["runs"] = dict(sorted(out["runs"].items()))
  text = json.dumps(out, separators=(",", ":")).replace('],"', '],\n"').replace("]],[", "]],\n[")
  open(HERE + "/recreate.json", "w").write(text + "\n")


if __name__ == "__main__":
  main()
