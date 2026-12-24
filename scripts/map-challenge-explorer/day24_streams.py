"""Prepare Day 24, where a raindrop in Utah ends up: the streams, the ground and the way that rain runs.

  python day24_streams.py FOLDER

FOLDER keeps the downloads, so a second run only fetches what is missing. The script writes the pictures and
day24.json into the explorer's assets, and the plain arrays into FOLDER/plain. Then pack those:

  python pack.py FOLDER/plain

Needs numpy, scipy, shapely, pyproj, rasterio, numba, pillow, and gdalbuildvrt and gdalwarp.
Sources: NHDPlus V2 from the USGS water data service (streams, flows, lakes), USGS 3DEP 1 arc-second (terrain), the
Great Salt Lake shore at 4,205 ft and the Sevier Lake outline of the posted map, in day24_lakes.json.
"""
from concurrent.futures import ThreadPoolExecutor
import heapq
import json
from pathlib import Path
import subprocess
import sys
import time
import urllib.parse
import urllib.request

import numba
import numpy as np
from PIL import Image
from pyproj import Transformer
import rasterio
from rasterio.features import rasterize, shapes, sieve
from rasterio.transform import from_origin
from scipy.ndimage import gaussian_filter, label
import shapely
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "projects/30-day-map-challenge-explorer/assets/explore"
OUTLINE = ROOT / "assets/data/day-4-utah-outline.geojson"
CRS = "+proj=aea +lat_0=40 +lon_0=-112 +lat_1=34 +lat_2=46 +datum=NAD83 +units=m +no_defs"
WEST, NORTH, COLS, ROWS, CELL = -210_000, 255_000, 1680, 2060, 300  # m, the runoff grid; the light is at half of it
API = "https://api.water.usgs.gov/fabric/pygeoapi/collections/"
BOX = "-114.35,36.7,-108.75,42.3"
FIELDS = ("comid,gnis_name,lengthkm,ftype,wbareacomi,streamorde,hydroseq,levelpathi,pathlength,terminalpa,divergence,"
          "dnhydroseq,vpuid,totma,pathtimema,maxelevsmo,minelevsmo,qa_ma,qe_ma,ve_ma")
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
FULL_POWELL = 1127.8  # m, 3,700 ft

to_xy = Transformer.from_crs(4269, CRS, always_xy=True)


def project(g):
  return shapely.transform(shapely.force_2d(g), lambda c: np.column_stack(to_xy.transform(c[:, 0], c[:, 1])))


# ---- downloads ----
def ask(collection, **query):
  for wait in (2, 5, 8, 11, 0):
    try:
      with urllib.request.urlopen(f"{API}{collection}/items?" + urllib.parse.urlencode({"f": "json", **query}), timeout=120) as r:
        return json.load(r)
    except OSError as error:
      last = error
      time.sleep(wait)
  raise last


def pages(folder, tag, collection, **query):
  """Every page of a query, 1,000 records each. A page that is already in the folder is kept."""
  count = ask(collection, resulttype="hits", **query)["numberMatched"]

  def page(offset):
    path = folder / f"{tag}-{offset:06d}.json"
    if not path.exists():
      part = path.with_suffix(".tmp")
      part.write_text(json.dumps(ask(collection, limit=1000, offset=offset, **query)))
      part.rename(path)
    return json.loads(path.read_text())["features"]

  with ThreadPoolExecutor(5) as pool:
    return [f for part in pool.map(page, range(0, count, 1000)) for f in part]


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
  tif = folder / "utah150.tif"
  if not tif.exists():
    tiles = [f"/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/current/n{n}w{w}/USGS_1_n{n}w{w}.tif"
             for n in range(37, 44) for w in range(109, 116)]
    subprocess.run(["gdalbuildvrt", "-q", folder / "utah.vrt", *tiles], check=True)
    part = folder / "utah150.part.tif"
    subprocess.run(["gdalwarp", "-q", "-overwrite", "-multi", "-wo", "NUM_THREADS=4", "-wm", "1000", "-t_srs", CRS, "-te", str(WEST), str(NORTH - ROWS * CELL),
                    str(WEST + COLS * CELL), str(NORTH), "-tr", "150", "150", "-r", "average", "-ot", "Float32", "-co", "COMPRESS=DEFLATE",
                    folder / "utah.vrt", part], check=True)
    part.rename(tif)
  return list({f["properties"]["comid"]: f for f in reaches}.values()), water, rasterio.open(tif).read(1)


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
  below = {int(f["properties"]["hydroseq"]): int(f["properties"]["dnhydroseq"]) for f in reaches}
  kept = [f for f, k in zip(reaches, keep) if k]
  dest = dest[keep]
  num = {k: np.array([-9999 if f["properties"][k] is None else f["properties"][k] for f in kept], "f8") for k in
         ("hydroseq", "levelpathi", "pathlength", "lengthkm", "totma", "maxelevsmo", "minelevsmo", "qa_ma", "qe_ma")}
  line = project(np.array([shapely.force_2d(shape(f["geometry"])) for f in kept]))
  line = np.array([shapely.line_merge(g) if g.geom_type == "MultiLineString" else g for g in line], object)
  assert all(g.geom_type == "LineString" for g in line)
  # the adjusted flow, unless it is more than five times the flow without the adjustment
  flow = np.where((num["qa_ma"] > 0) & (num["qe_ma"] > 5 * num["qa_ma"]), num["qa_ma"], num["qe_ma"]).clip(0)
  index = {int(h): i for i, h in enumerate(num["hydroseq"])}
  down = np.full(len(kept), -1)
  for i, f in enumerate(kept):
    h = int(f["properties"]["dnhydroseq"])
    while h and h not in index:  # past a canal or a side branch that is left out
      h = below.get(h, 0)
    down[i] = index.get(h, -1)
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
  inside = shapely.intersects(utah, line) & ~drop
  length = np.zeros(len(kept))
  length[inside] = shapely.length(shapely.intersection(line[inside], utah))
  share = {k: 100 * length[dest == i].sum() / length.sum() for i, k in enumerate(ORDER)}
  print(int(inside.sum()), "reaches in Utah:", {k: round(v, 2) for k, v in share.items()})
  assert all(abs(share[k] - PUBLISHED[k]) < 0.1 for k in ORDER), "the shares are not the published ones"
  names = [(f["properties"]["gnis_name"] or "").strip() for f in kept]
  return dict(line=line, dest=dest, flow=flow, down=down, drop=drop, inside=inside, names=names, **num)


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
  """Light: the slope of the ground at 3x height, and how far it stands above the land around it. Lakes: distance to the shore."""
  z, at = dem.copy(), from_origin(WEST, NORTH, 150, 150)
  ids = rasterize([(g, i + 1) for i, g in enumerate(lakes.values())], z.shape, transform=at, dtype="u1")
  for i, (name, level) in enumerate(zip(lakes, levels)):
    if name != "Sevier Lake":
      z[ids == i + 1] = level
  down, right = np.gradient(z, 150.)
  long = np.sqrt((3 * right) ** 2 + 1 + (3 * down) ** 2)
  above = sum(np.tanh((z - gaussian_filter(z, size)) / height) / 2 for size, height in ((8, 140), (40, 420)))
  light = np.stack([-3 * right / long, -3 * down / long, above], -1) / 2 + .5
  image = Image.fromarray(np.round(light * 255).clip(0, 255).astype("u1"))
  image.save(folder / "day24-ground.webp", quality=82, method=6)
  image.resize((z.shape[1] // 4, z.shape[0] // 4), Image.BOX).save(folder / "day24-ground-small.webp", quality=82, method=6)

  sides = [np.stack([c[:-1], c[1:]], 1) for g in lakes.values() for ring in shapely.get_rings(shapely.get_parts(g)) for c in [shapely.get_coordinates(ring)]]
  tree = shapely.STRtree(shapely.linestrings(np.concatenate(sides)))
  shore = shapely.buffer(shapely.simplify(shapely.union_all(list(lakes.values())).boundary, 50), 650, quad_segs=2)
  r, c = np.nonzero(rasterize([(shore, 1)], z.shape, transform=at, dtype="u1"))
  (i, _), distance = tree.query_nearest(shapely.points(WEST + (c + .5) * 150, NORTH - (r + .5) * 150), return_distance=True, all_matches=False)
  signed = np.where(ids > 0, 600., -600.)
  signed[r[i], c[i]] = np.where(ids[r[i], c[i]] > 0, 1, -1) * distance
  Image.fromarray(np.round((signed.clip(-600, 600) / 1200 + .5) * 254).astype("u1")).save(folder / "day24-lakes.webp", lossless=True, quality=100, method=6)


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
  levels[list(lakes).index("Lake Powell")] = FULL_POWELL
  for i, name in enumerate(lakes):
    if name != "Sevier Lake":
      z[lake == i + 1] = levels[i]
  here = np.flatnonzero(~net["drop"])
  here = here[np.argsort(flow[here], kind="stable")]
  here = here[shapely.intersects(shapely.box(WEST, NORTH - ROWS * CELL, WEST + COLS * CELL, NORTH), line[here])]
  bed = net["minelevsmo"] / 100
  rivers = [(line[i], float(bed[i])) for i in here if flow[i] >= 500 and bed[i] > 0]
  low = rasterize(rivers, size, transform=at, dtype="f4", all_touched=True, fill=9999)
  z = np.minimum(z, np.where(lake > 0, 9999, low)).astype("f4")
  streams = rasterize([(line[i], int(i) + 1) for i in here], size, transform=at, dtype="i4")
  way, to, place, far = runoff(z, streams, lake, dest)
  state = rasterize([(utah, 1)], size, transform=at, dtype="u1") > 0
  print("area of Utah:", {k: round(100 * float((place[state] == i).mean()), 1) for i, k in enumerate(ORDER)}, "median steps to a stream", np.median(far[state]))

  # the page gets the reaches in Utah, those that take water from it, all that lie below, and the larger ones around
  need = inside.copy()
  need[np.unique(to[state & (to > 0)]) - 1] = True
  stack = list(np.flatnonzero(need))
  while stack:
    j = down[stack.pop()]
    if j >= 0 and not need[j]:
      need[j] = True
      stack.append(j)
  near = np.zeros(len(line), bool)
  near[here] = True
  k = np.flatnonzero(need | near & (flow >= 30))
  k = k[np.lexsort((-net["hydroseq"][k], net["levelpathi"][k]))]
  new = np.full(len(line), -1)
  new[k] = np.arange(len(k))
  after = np.where(down[k] >= 0, new[down[k]], -1)
  points = [np.round(shapely.get_coordinates(g) / 10) / 100 for g in shapely.simplify(line[k], 35)]
  names = ["", *sorted({net["names"][i] for i in k} - {""})]
  number = {n: i for i, n in enumerate(names)}
  days = np.where(net["totma"][k] < 0, net["lengthkm"][k] / 26.3, net["totma"][k])  # 1 ft/s where the model has no speed
  top, bottom = np.maximum(net["maxelevsmo"][k] / 100, 0), np.maximum(net["minelevsmo"][k] / 100, 0)
  for _ in range(60):  # a reach without a height takes the height of the one below it
    m = (top <= 0) & (after >= 0)
    bottom[m] = np.maximum(bottom[m], top[after[m]])
    top[m] = np.maximum(top[m], bottom[m])
  top = np.maximum(top, bottom)

  smooth, between = divides(place, utah)
  out = folder / "plain/explore"
  out.mkdir(parents=True, exist_ok=True)

  def write(name, *arrays):
    (out / f"day24-{name}.bin").write_bytes(b"".join(a.tobytes() for a in arrays))

  write("streams", np.concatenate(points).astype("<f4"))
  write("reaches", (after - np.arange(len(k))).astype("<f4"), flow[k].round(1).astype("<f4"), net["pathlength"][k].round(1).astype("<f4"),
        net["lengthkm"][k].astype("<f4"), days.astype("<f4"), np.array([len(p) for p in points], "<u2"),
        np.array([number[net["names"][i]] for i in k], "<u2"), top.round().astype("<u2"), bottom.round().astype("<u2"), (dest[k] + 8 * inside[k]).astype("u1"))
  write("heights", np.round(z / 2).astype("<u2"))
  write("runoff", way)
  write("basins", (smooth + 8 * ~state)[::2, ::2].astype("u1"))  # 8 is added outside Utah

  about = []
  for i, (name, g) in enumerate(lakes.items()):
    big = max(shapely.get_parts(g), key=lambda q: q.area)
    x, y = (big.representative_point() if name == "Lake Powell" else shapely.Point(shapely.maximum_inscribed_circle(big).coords[0])).coords[0]
    about.append({"name": name, "km2": round(g.area / 1e6, 1), "m": round(levels[i], 1), "at": [round(x / 1000, 1), round(y / 1000, 1)],
                  "dest": int(np.bincount(place[lake == i + 1], minlength=5).argmax())})
  meta = {"grid": {"x0": WEST / 1000, "y1": NORTH / 1000, "cols": COLS, "rows": ROWS, "km": CELL / 1000, "step": 2}, "reaches": len(k), "vertices": sum(map(len, points)),
          "order": ORDER, "names": {k: v[0] for k, v in PLACES.items()}, "via": {k: v[1] for k, v in PLACES.items()}, "colors": {k: v[2] for k, v in PLACES.items()},
          "share": {k: round(v) for k, v in PUBLISHED.items()}, "lakes": about, "outline": (outline / 1000).round(2).ravel().tolist(), "divides": between, "streamNames": names}
  (ASSETS / "day24.json").write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False))
  pictures(dem, lakes, levels, ASSETS)
  print(len(k), "reaches,", meta["vertices"], "points,", len(lakes), "lakes")


if __name__ == "__main__":
  main(Path(sys.argv[1]))
