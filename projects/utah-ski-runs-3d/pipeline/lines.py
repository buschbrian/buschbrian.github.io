"""Check whether each OpenStreetMap ski run line sits in a cleared run, and write lines.json.

  uv run --python 3.13 --with numpy,scipy,pyproj,rasterio,mercantile python pipeline/lines.py CACHE_FOLDER

Run it from projects/utah-ski-runs-3d. CACHE_FOLDER holds the downloads (about 40 MB) and is not committed.
Tree height is the Meta and World Resources Institute 1 m canopy map (CC BY 4.0), read over HTTP without an account.
Every 5 m along a line, a cross-section looks left and right for the edges of the opening in the trees.
That map predates some runs, so a line it shows in the trees is checked against a summer 2026 Sentinel-2 photo.
Offsets are metres from the line to the middle of the opening, positive when the middle is to the right going downhill.
"""
import gzip, json, os, re, sys, urllib.parse, urllib.request
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import mercantile
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.merge import merge
from rasterio.warp import transform_bounds
from rasterio.windows import from_bounds
from scipy import ndimage
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
PACKED = os.path.join(HERE, "../../30-day-map-challenge-explorer/assets/explore/")
CANOPY = "/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/%s.tif"
OVERPASS = "https://overpass-api.de/api/interpreter"
SCENES = "https://earth-search.aws.element84.com/v1/search"

TREE = 3        # metres; anything taller counts as a tree
BLOCK = 7       # metres; closed ground is more than half trees in a square of this size
STEP = 5        # metres between cross-sections
REACH = 60      # metres searched on each side
NEAR = 40       # metres a line in the trees may be from an opening and still be called beside it
MIN_OPEN = 8    # metres; a narrower gap is not a run
STRIP = .1      # log ratio; a line this much brighter than both sides follows a cleared strip
GLADE = re.compile(r"\b(glades?|trees*|woods|aspens)\b", re.I)


def read_runs():
  """Runs from the packed Day 21 files as lists of UTM 12N lines, highest end first."""
  day = json.load(open(PACKED + "day21.json"))
  points = np.frombuffer(gzip.decompress(open(PACKED + "day21-runs.bin", "rb").read()), "<f4").reshape(-1, 4).astype(float)
  patch = {slug: p for p in day["patches"] for slug in p["resorts"]}
  lines = defaultdict(list)
  for run, start, count in day["parts"]:
    p = patch[day["runs"][run][0]]
    east, north = p["affine"]
    part = points[start:start + count]
    utm = np.linalg.solve([east[:2], north[:2]], (part[:, :2] - [east[2], north[2]]).T).T + p["utm"][:2]
    lines[run].append(utm if part[0, 2] >= part[-1, 2] else utm[::-1])
  return day["runs"], lines


def download(cache, runs, lines):
  """Canopy height and a clear 2026 summer Sentinel-2 photo for each resort, and the current OpenStreetMap ways."""
  to_lonlat = Transformer.from_crs(32612, 4326, always_xy=True)
  ends = defaultdict(list)
  for run, parts in lines.items():
    ends[runs[run][0]] += parts
  boxes = {}
  for slug, parts in ends.items():
    lon, lat = to_lonlat.transform(*np.concatenate(parts).T)
    boxes[slug] = (lon.min() - .004, lat.min() - .003, lon.max() + .004, lat.max() + .003)

  def canopy(slug):
    path = f"{cache}/chm_{slug}.tif"
    if os.path.exists(path):
      return
    west, south, east, north = boxes[slug]
    tiles = [rasterio.open(CANOPY % mercantile.quadkey(t)) for t in mercantile.tiles(west, south, east, north, 9)]
    data, transform = merge(tiles, bounds=(*mercantile.xy(west, south), *mercantile.xy(east, north)))
    with rasterio.open(path + ".tmp", "w", driver="GTiff", width=data.shape[2], height=data.shape[1], count=1,
                       dtype="uint8", crs=3857, transform=transform, compress="deflate") as out:
      out.write(data)
    os.rename(path + ".tmp", path)

  def photo(slug):
    path = f"{cache}/satellite_{slug}.tif"
    if os.path.exists(path):
      with rasterio.open(path) as src:
        return src.tags()["scene"]
    query = {"collections": ["sentinel-2-c1-l2a"], "bbox": boxes[slug], "limit": 100,
             "datetime": "2026-06-15T00:00:00Z/2026-09-20T00:00:00Z", "query": {"eo:cloud_cover": {"lt": 10}}}
    request = urllib.request.Request(SCENES, json.dumps(query).encode(),
                                     {"Content-Type": "application/json", "User-Agent": "ski-map-script/1.0"})
    found = json.load(urllib.request.urlopen(request, timeout=60))["features"]
    for scene in sorted(found, key=lambda f: f["properties"]["eo:cloud_cover"]):
      with rasterio.open("/vsicurl/" + scene["assets"]["red"]["href"]) as src:
        if src.crs.to_epsg() != 32612:
          continue
        window = from_bounds(*transform_bounds(4326, 32612, *boxes[slug]), src.transform).round_offsets().round_lengths()
        data = src.read(1, window=window, boundless=True, fill_value=0)
        if (data == 0).mean() > .001:
          continue
        with rasterio.open(path + ".tmp", "w", driver="GTiff", width=data.shape[1], height=data.shape[0], count=1,
                           dtype=data.dtype, crs=src.crs, transform=src.window_transform(window)) as out:
          out.write(data, 1)
          out.update_tags(scene=scene["id"])
      os.rename(path + ".tmp", path)
      return scene["id"]

  with ThreadPoolExecutor(6) as pool:
    list(pool.map(canopy, boxes))
    scenes = dict(zip(boxes, pool.map(photo, boxes)))
  if not os.path.exists(cache + "/osm.json"):
    parts = "".join(f'nwr["piste:type"]({b[1]:f},{b[0]:f},{b[3]:f},{b[2]:f});' for b in boxes.values())
    body = urllib.parse.urlencode({"data": f"[out:json][timeout:120];({parts});out tags geom;"}).encode()
    request = urllib.request.Request(OVERPASS, body, {"User-Agent": "ski-map-script/1.0"})
    with open(cache + "/osm.json", "wb") as out:
      out.write(urllib.request.urlopen(request, timeout=150).read())
  return scenes


def stations(line):
  """Points every STEP metres along a line, with the unit vector to the right."""
  along = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
  at = np.arange(STEP / 2, along[-1], STEP)
  xy = np.c_[np.interp(at, along, line[:, 0]), np.interp(at, along, line[:, 1])]
  lo, hi = np.clip(at - 10, 0, None), np.clip(at + 10, None, along[-1])
  way = np.c_[np.interp(hi, along, line[:, 0]) - np.interp(lo, along, line[:, 0]),
              np.interp(hi, along, line[:, 1]) - np.interp(lo, along, line[:, 1])]
  way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
  return xy, np.c_[way[:, 1], -way[:, 0]]


def section(closed):
  """Read one cross-section: state, offset to the middle of the opening, and its width."""
  middle = REACH
  edges = np.flatnonzero(np.diff(np.r_[1, closed, 1]))
  openings = [(a - middle, b - 1 - middle) for a, b in edges.reshape(-1, 2)]   # first and last open metre
  here = [o for o in openings if o[0] <= 0 <= o[1]]
  if here:
    left, right = here[0]
    if left == -REACH and right == REACH:
      return "wide", np.nan, np.nan
    if left == -REACH or right == REACH:
      return "edge", np.nan, np.nan
    return "open", (left + right) / 2, right - left + 1
  beside = [o for o in openings if o[1] - o[0] + 1 >= MIN_OPEN and min(abs(o[0]), abs(o[1])) <= NEAR
            and o[0] > -REACH and o[1] < REACH]
  if beside:
    left, right = min(beside, key=lambda o: min(abs(o[0]), abs(o[1])))
    return "beside", (left + right) / 2, right - left + 1
  return "trees", np.nan, np.nan


def closed_ground(path):
  with rasterio.open(path) as src:
    height, transform = src.read(1), src.transform
  metre = transform.a * np.cos(np.radians(mercantile.lnglat(transform.c, transform.f).lat))
  cover = ndimage.uniform_filter((height >= TREE).astype("f4"), round(BLOCK / metre))
  return cover > .5, transform


def measure(job):
  """All runs of one resort against one canopy raster."""
  path, runs, shift = job
  closed, transform = closed_ground(path)
  to_web = Transformer.from_crs(32612, 3857, always_xy=True)
  reach = np.arange(-REACH, REACH + 1)
  result = {}
  for run, parts in runs.items():
    states, offsets, widths, rights = [], [], [], []
    for line in parts:
      xy, right = stations(line)
      if not len(xy):
        continue
      grid = xy[:, None] + right[:, None] * reach[None, :, None] + shift
      x, y = to_web.transform(grid[..., 0], grid[..., 1])
      row = np.clip(((y - transform.f) / transform.e).astype(int), 0, closed.shape[0] - 1)
      col = np.clip(((x - transform.c) / transform.a).astype(int), 0, closed.shape[1] - 1)
      for section_closed in closed[row, col]:
        state, offset, width = section(section_closed)
        states.append(state)
        offsets.append(offset)
        widths.append(width)
      rights.append(right)
    if states:
      result[run] = (np.array(states), np.array(offsets), np.array(widths), np.concatenate(rights))
  return result


def map_shift(result):
  """East and north error of a resort's canopy map, taken as the shift that centres most lines in their openings."""
  state = np.concatenate([r[0] for r in result.values()]) == "open"
  offset = np.concatenate([r[1] for r in result.values()])[state]
  right = np.concatenate([r[3] for r in result.values()])[state]
  return np.linalg.lstsq(right, offset, rcond=None)[0]


def satellite(job):
  """Per run, where the canopy map shows trees on the line: how bright the ground is in the 2026 satellite photo.

  cleared is 0 at the resort's unbroken forest and 1 at its open runs. strip is the log ratio of the line to the ground
  30 to 40 m either side, so a cleared strip gives a high value and a meadow or a pale aspen stand does not.
  """
  cache, slug, runs, result = job
  with rasterio.open(f"{cache}/satellite_{slug}.tif") as src:
    red, inverse = src.read(1).astype("f4"), ~src.transform

  def read(x, y):
    col, row = inverse * (x, y)
    return ndimage.map_coordinates(red, [row - .5, col - .5], order=1, mode="nearest")

  closed, transform = closed_ground(f"{cache}/chm_{slug}.tif")
  row, col = np.nonzero(ndimage.binary_erosion(closed, iterations=20)[::25, ::25])
  to_utm = Transformer.from_crs(3857, 32612, always_xy=True)
  forest = np.median(read(*to_utm.transform(transform.c + col * 25 * transform.a, transform.f + row * 25 * transform.e)))
  profiles = {}
  for run in result:
    points = [stations(line) for line in runs[run]]
    xy, right = (np.concatenate([p[k] for p in points]) for k in (0, 1))
    at = xy[:, None] + right[:, None] * np.array([-40, -30, 0, 30, 40])[None, :, None]
    profiles[run] = read(at[..., 0], at[..., 1])
  bare = np.median(np.concatenate([profiles[run][result[run][0] == "open", 2] for run in result]))
  seen = {}
  for run, values in profiles.items():
    v = values[np.isin(result[run][0], ("beside", "trees"))]
    if len(v):
      seen[run] = (float(np.median((v[:, 2] - forest) / (bare - forest))),
                   float(np.median(np.log(v[:, 2] / np.maximum(v[:, :2].mean(1), v[:, 3:].mean(1))))))
  return seen


def osm_ways(cache, runs, lines):
  """OpenStreetMap ids of the ways each packed line came from, and whether any is tagged as gladed."""
  to_utm = Transformer.from_crs(4326, 32612, always_xy=True)
  ways = []
  for element in json.load(open(cache + "/osm.json"))["elements"]:
    if element["type"] == "way" and "downhill" in element["tags"]["piste:type"]:
      xy = np.c_[to_utm.transform([p["lon"] for p in element["geometry"]], [p["lat"] for p in element["geometry"]])]
      ways.append((element["id"], element["tags"], xy))
  found = {}
  for run, parts in lines.items():
    points = [stations(part)[0] for part in parts]
    tree = cKDTree(np.concatenate(points + parts))
    low, high = tree.mins - 10, tree.maxes + 10
    ids, gladed = [], False
    for way, tags, xy in ways:
      name = None if re.search("s.uaw", tags.get("name") or "", re.I) else tags.get("name")  # a slur, left blank in our data
      if name != runs[run][1] or (xy.max(0) < low).any() or (xy.min(0) > high).any():
        continue
      if np.median(tree.query(xy)[0]) < 6:
        ids.append(way)
        gladed |= tags.get("gladed") == "yes"
    found[run] = ids, gladed
  return found


def classify(name, tagged, state, offset, width, seen):
  """The class of one run, what showed it, and the numbers behind it."""
  share = {key: float((state == key).mean()) for key in ("open", "edge", "wide", "beside", "trees")}
  closed = share["beside"] + share["trees"]
  tested = share["open"] + closed
  known = np.isfinite(offset)
  middle = float(np.median(offset[known])) if known.any() else None
  size = float(np.median(width[known])) if known.any() else None
  aside = known.any() and abs(middle) > max(10, size / 4) and np.mean(np.sign(offset[known]) == np.sign(middle)) >= .7
  basis = "tree map"
  if len(state) * STEP < 50:
    group = "unknown"
  elif tagged or (name and GLADE.search(name)):
    group, basis = "glade", "name or tag"
  elif tested < .3:
    group = "open ground"
  elif closed < max(tested / 2, .3):
    group = "off to one side" if aside else "on the run"
  elif seen[0] >= .5:
    group, basis = "on the run" if seen[1] >= STRIP else "unknown", "2026 satellite"
  elif aside and share["beside"] >= share["trees"] and size >= 15:
    group = "off to one side"
  else:
    group = "in trees"
  return group, basis, share, middle, size


def main():
  cache = sys.argv[1]
  os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
  runs, lines = read_runs()
  scenes = download(cache, runs, lines)
  resorts = defaultdict(dict)
  for run, parts in lines.items():
    resorts[runs[run][0]][run] = parts
  path = f"{cache}/chm_%s.tif"
  with ProcessPoolExecutor() as pool:
    first = pool.map(measure, [(path % slug, resorts[slug], np.zeros(2)) for slug in resorts])
    shifts = {slug: map_shift(result) for slug, result in zip(resorts, first)}
    results = dict(zip(resorts, pool.map(measure, [(path % s, resorts[s], shifts[s]) for s in resorts])))
    seen = dict(zip(resorts, pool.map(satellite, [(cache, s, resorts[s], results[s]) for s in resorts])))
  ways = osm_ways(cache, runs, lines)

  out = {
    "about": "Where each OpenStreetMap run line sits in its opening in the trees. Offsets in metres, positive when the "
             "middle of the opening is to the right going downhill. Runs are keyed by index in day21.json.",
    "canopy_shift_m": {slug: [round(float(v), 1) for v in shift] for slug, shift in shifts.items()},
    "satellite": scenes,
    "columns": ["resort", "name", "rating", "class", "basis", "offset_m", "opening_m", "in_the_open", "checked",
                "length_m", "osm_ways"],
    "runs": {},
  }
  tidy = lambda value, digits=0: None if value is None else round(value, digits)
  for slug, result in results.items():
    for run, (state, offset, width, _) in result.items():
      ids, tagged = ways[run]
      group, basis, share, middle, size = classify(runs[run][1], tagged, state, offset, width, seen[slug].get(run))
      by_tree_map = basis != "2026 satellite" and group != "open ground"
      out["runs"][run] = [*runs[run][:3], group, basis, tidy(middle, 1) if by_tree_map else None,
                          tidy(size) if by_tree_map else None, tidy(1 - share["beside"] - share["trees"], 2),
                          tidy(1 - share["edge"] - share["wide"], 2), len(state) * STEP, ids]
  out["runs"] = dict(sorted(out["runs"].items()))
  text = json.dumps(out, ensure_ascii=False, separators=(",", ":")).replace('],"', '],\n"')
  open(os.path.join(HERE, "lines.json"), "w").write(text + "\n")

  names = ["on the run", "off to one side", "in trees", "glade", "open ground", "unknown"]
  print("resort".ljust(18), *names, sep=" | ")
  for slug in [*resorts, None]:
    groups = [r[3] for r in out["runs"].values() if slug in (None, r[0])]
    print((slug or "all").ljust(18), *[str(groups.count(n)).rjust(len(n)) for n in names], sep=" | ")


if __name__ == "__main__":
  main()
