"""Turn the source files from fetch.py into the files the wildfire starts scene loads.

python build.py WORK [starts] [land] [burns] [storm] [lines] [join]
Large files go to ../local/web, which Git ignores. Small ones go to ../data. Parts can run at the same time, except join, which comes last and writes facts.json.
"""
import collections
import datetime as dt
import gzip
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import shape

work, here = Path(sys.argv[1]), Path(__file__).parent
web, data = here.parent / "local/web", here.parent / "data"
plan = json.loads((here / "plan.json").read_text())
X0, Y0, X1, Y1 = plan["box"]
CELL = plan["cell"] * 2   # meters: the grid of heights and burns. The shading keeps the finer grid.
DAY0 = dt.date(1992, 1, 1)
CAUSES = {"Natural": 0, "Human": 1, "Missing data/not specified/undetermined": 2}
# The database's own general causes, in the order the scene names them. The last one also covers records with no cause.
KINDS = ["Natural", "Equipment and vehicle use", "Debris and open burning", "Recreation and ceremony", "Arson/incendiarism", "Power generation/transmission/distribution",
         "Fireworks", "Misuse of fire by a minor", "Railroad operations and maintenance", "Smoking", "Firearms and explosives use", "Other causes", "Missing data/not specified/undetermined"]
NAMED = 1000   # acres: smaller fires do not get a name, because a small fire can carry the name of a person or a home
to_map = Transformer.from_crs(4326, plan["crs"], always_xy=True)


def pack(folder, name, raw):
  folder.mkdir(parents=True, exist_ok=True)
  (folder / name).write_bytes(gzip.compress(raw, 9, mtime=0))
  print(name, round((folder / name).stat().st_size / 1e3), "KB", flush=True)


def note(part, facts):
  (work / f"facts-{part}.json").write_text(json.dumps(facts))
  print(part, json.dumps(facts)[:1500], flush=True)


def columns(*arrays):
  """Numbers of one kind together, high bytes before low bytes, so they pack small. scene.js undoes it."""
  out = b""
  for a in arrays:
    a = np.asarray(a)
    out += a.astype("u1").tobytes() if a.dtype == np.uint8 else (a >> 8).astype("u1").tobytes() + (a & 255).astype("u1").tobytes()
  return out


def code(x, y):
  """Map meters as whole numbers from 0 to 65535 across the box: x from the west, y from the north."""
  u, v = np.rint((np.asarray(x) - X0) / (X1 - X0) * 65535), np.rint((Y1 - np.asarray(y)) / (Y1 - Y0) * 65535)
  return np.clip(u, 0, 65535).astype("u2"), np.clip(v, 0, 65535).astype("u2")


def utah():
  shapes = [shape(f["geometry"]) for f in json.loads((work / "utah.geojson").read_text())["features"]]
  return next(s for s in shapes if s.bounds[0] > -115 and s.bounds[2] < -108)   # the other shape is everything but Utah


def records():
  rows, state = json.loads((work / "records.json").read_text()), utah()
  shapely.prepare(state)
  keep = shapely.contains_xy(state, [r["longitude"] for r in rows], [r["latitude"] for r in rows])
  rows = [r for r, k in zip(rows, keep) if k]
  for r in rows:
    r["day"] = (dt.date(r["fire_year"], 1, 1) - DAY0).days + r["discovery_doy"] - 1
    t = r["discovery_time"]
    r["minute"] = int(t[:2]) * 60 + int(t[2:4]) if t and len(t) >= 4 and int(t[:2]) < 24 and int(t[2:4]) < 60 else -1
    r["cause"] = CAUSES[r["nwcg_cause_classification"]]
  rows.sort(key=lambda r: (r["day"], r["minute"], r["fod_id"]))
  x, y = to_map.transform([r["longitude"] for r in rows], [r["latitude"] for r in rows])
  return rows, np.array(x), np.array(y)


def half(counts):
  c = np.cumsum(np.sort(counts)[::-1])
  return int(np.searchsorted(c, c[-1] / 2) + 1)


def starts():
  rows, x, y = records()
  day, cause = np.array([r["day"] for r in rows]), np.array([r["cause"] for r in rows])
  acres = np.array([r["fire_size"] for r in rows], "f8")
  minute = np.array([r["minute"] for r in rows])
  kind = np.array([KINDS.index(r["nwcg_general_cause"]) for r in rows], "u1")
  size = np.clip(np.rint((np.log10(np.maximum(acres, 0.01)) + 2) * 8000), 0, 65535).astype("u2")
  pack(data, "starts.gz", columns(*code(x, y), day.astype("u2"), np.where(minute < 0, 65535, minute).astype("u2"), size, cause.astype("u1"), kind))
  storm = (dt.date(2024, 8, 17) - DAY0).days
  title = lambda r: (r["mtbs_fire_name"] or r["fire_name"] or "").strip()
  names = {i: title(r) for i, r in enumerate(rows) if r["fire_size"] >= NAMED and title(r)}
  (data / "names.json").write_text(json.dumps(names, separators=(",", ":")))
  # How tightly each cause gathers on the land and in the calendar.
  dates = [DAY0 + dt.timedelta(int(d)) for d in day]
  month_day = np.array([d.month * 100 + d.day for d in dates])
  area, facts = 219885, {"records": len(rows), "kinds": KINDS}
  for k, name in enumerate(("natural", "people", "unknown")):
    q = cause == k
    cells = collections.Counter(zip(np.floor(x[q] / 5000), np.floor(y[q] / 5000)))
    busy = collections.Counter(day[q])
    top = busy.most_common(1)[0]
    clock = np.bincount(minute[q & (minute >= 0)] // 60, minlength=24)
    facts[name] = {"starts": int(q.sum()), "half_land_pct": round(half(list(cells.values())) * 25 / area * 100, 1), "half_days": half(list(busy.values())), "days": len(busy),
                   "acres": round(float(acres[q].sum())), "busiest": [str(DAY0 + dt.timedelta(int(top[0]))), top[1]], "july_4": int((q & (month_day == 704)).sum()),
                   "july_8_31_mean": round(float((q & (month_day >= 708) & (month_day <= 731)).sum() / 24), 1), "clock": clock.tolist(), "clock_known": int(clock.sum()),
                   "years": np.bincount([d.year - 1992 for d, a in zip(dates, q) if a], minlength=33).tolist(),
                   "kinds": np.bincount(kind[q], minlength=len(KINDS)).tolist()}
  big = np.sort(acres)[::-1]
  facts["acres"] = {"all": round(float(acres.sum())), "top_1_pct_share": round(float(big[:len(big) // 100].sum() / acres.sum() * 100), 1), "one_acre_or_less_pct": round(float((acres <= 1).mean() * 100), 1)}
  facts["storm_day"] = {"index": storm, "natural": int(((day == storm) & (cause == 0)).sum())}
  note("starts", facts)


def save_grid(folder, name, v):
  """Whole numbers as the error of a guess (left + above - above left), high bytes and then low bytes. model.js undoes it."""
  v = v.astype("i4").copy()
  v[:, 1:] = np.diff(v, axis=1)
  v[1:] = np.diff(v, axis=0)
  c = (v << 1) ^ (v >> 31)
  assert c.max() < 65536
  pack(folder, name, (c >> 8).astype("u1").tobytes() + (c & 255).astype("u1").tobytes())


def land():
  import rasterio
  from numba import njit, prange
  from PIL import Image

  @njit(parallel=True)
  def openness(z, step, reach):
    """Share of the sky each cell sees, from the horizon in 16 directions."""
    h, w = z.shape
    sky = np.zeros((h, w), np.float32)
    for r in prange(h):
      for c in range(w):
        total = 0.0
        for a in range(16):
          dx, dy, top, d = np.cos(a * np.pi / 8), np.sin(a * np.pi / 8), 0.0, 1.0
          while d * step < reach:
            i, j = int(c + dx * d + 0.5), int(r + dy * d + 0.5)
            if i < 0 or j < 0 or i >= w or j >= h:
              break
            top = max(top, (z[j, i] - z[r, c]) / (d * step))
            d = d * 1.2 + 0.6
          total += 1 - top * top / (1 + top * top)
        sky[r, c] = total / 16
    return sky

  with rasterio.open(work / "land.tif") as f:
    z = f.read(1).astype("f4")
  assert np.isfinite(z).all() and z.min() > 300, z.min()
  h, w = z.shape
  coarse = z.reshape(h // 2, 2, w // 2, 2).mean((1, 3))
  save_grid(web, "heights.gz", np.rint((coarse - 300) / 2))
  up = 4.0   # the scene stretches heights this much, so the shading does too
  gy, gx = np.gradient(z * up, plan["cell"])
  n = np.sqrt(gx * gx + gy * gy + 1)
  shade = np.zeros_like(z)
  for azimuth, weight in ((315, 0.55), (270, 0.15), (0, 0.15), (45, 0.15)):
    a, alt = np.radians(azimuth), np.radians(38)
    shade += weight * np.clip((-gx * np.sin(a) * np.cos(alt) + gy * np.cos(a) * np.cos(alt) + np.sin(alt)) / n, 0, 1)
  sky = openness(z * up, plan["cell"], 9000)
  gray = np.clip(shade / 0.9, 0, 1) * (0.35 + 0.65 * sky ** 1.6)
  Image.fromarray(np.rint(np.clip(gray, 0, 1) ** 0.8 * 255).astype("u1")).save(web / "shade.webp", quality=80, method=6)
  with rasterio.open(work / "color.tif") as f:
    rgb = f.read([1, 2, 3]).transpose(1, 2, 0)
  Image.fromarray(rgb).save(web / "color.webp", quality=84, method=6)
  print({p.name: round(p.stat().st_size / 1e3) for p in web.glob("*.webp")}, flush=True)
  note("land", {"cols": w // 2, "rows": h // 2, "cell": CELL, "low": 300, "unit": 2, "stretch": up, "highest": round(float(z.max()))})


def ring_mesh(poly, tolerance):
  """Outline and filling of one burn as corner numbers, simplified for the view of the whole state."""
  p = shapely.make_valid(shapely.simplify(poly, tolerance))
  parts = [q for q in shapely.get_parts(p) if q.geom_type == "Polygon" and q.area > 4e4]
  loops = [np.array(r.coords)[:-1] for q in parts for r in (q.exterior, *q.interiors) if r.length > 1500]
  faces = [np.array(t.exterior.coords)[:3] for q in parts for t in shapely.constrained_delaunay_triangles(q).geoms]
  return loops, faces


def burns():
  import rasterio.features
  from rasterio.transform import from_origin
  rows, x, y = records()
  causes = {r["mtbs_id"]: r["cause"] for r in sorted(rows, key=lambda r: r["fire_size"]) if r["mtbs_id"]}
  state = shapely.transform(utah(), lambda c: np.stack(to_map.transform(c[:, 0], c[:, 1]), 1))
  shapely.prepare(state)
  fires = []
  for f in json.loads((work / "burns.geojson").read_text())["features"]:
    p = f["properties"]
    if "prescribed" in p["fire_type"].lower():
      continue
    g = shapely.make_valid(shapely.transform(shape(f["geometry"]), lambda c: np.stack(to_map.transform(c[:, 0], c[:, 1]), 1)))
    g = shapely.intersection(g, state)
    if g.area < 5e5:   # a fire in the next state that only touches Utah
      continue
    day = (dt.date(int(p["year"]), int(p["startmonth"]), int(p["startday"])) - DAY0).days
    fires.append((day, causes.get(p["fire_id"], 2), g, p))
  fires.sort(key=lambda f: (f[0], f[3]["fire_id"]))
  cols, lines_n = (X1 - X0) // CELL, (Y1 - Y0) // CELL
  place, DEEP = from_origin(X0, Y1, CELL, CELL), 4
  layers, times_burned = np.zeros((DEEP, lines_n, cols), "u2"), np.zeros((lines_n, cols), "u1")
  for day, _, g, _ in fires:
    m = rasterio.features.rasterize([g], (lines_n, cols), transform=place, all_touched=False).astype(bool)
    layers[1:, m] = layers[:-1, m]   # the newest burn stays in the first layer
    layers[0, m] = day + 1
    times_burned[m] += 1
  pack(data, "burned.gz", columns(layers))
  at, index, edges, first, heads = [], [], [], 0, []
  for day, cause, g, p in fires:
    loops, faces = ring_mesh(g, 260)
    own, corner = {}, []
    def put(c):
      k = (round(c[0]), round(c[1]))
      if k not in own:
        own[k] = len(own)
        corner.append(k)
      return first + own[k]
    e = [(put(a), put(b)) for loop in loops for a, b in zip(loop, np.roll(loop, -1, 0))]
    t = [put(c) for face in faces for c in face]
    heads.append((day, cause, len(corner), len(e), len(t)))
    at += corner
    edges += [i for pair in e for i in pair]
    index += t
    first += len(corner)
  assert first < 65536, first
  px, py = code(*np.array(at, "f8").T)
  head = np.array(heads)
  pack(data, "burns.gz", columns(*[head[:, i].astype("u2") for i in range(5)], px, py, np.array(edges, "u2"), np.array(index, "u2")))
  inside = rasterio.features.rasterize([state], (lines_n, cols), transform=place).astype(bool)
  km2 = CELL * CELL / 1e6
  once = [round(float((times_burned[inside] >= n).sum() * km2)) for n in (1, 2, 3, 4)]
  note("burns", {"fires": len(fires), "corners": first, "edges": len(edges) // 2, "faces": len(index) // 3, "km2_burned_at_least": once, "deepest": int(times_burned.max()),
                 "causes": np.bincount([f[1] for f in fires], minlength=3).tolist()})


def minute_of_strikes(path):
  import rasterio
  from rasterio.windows import from_bounds
  W, S, E, N = plan["lonlat"]
  t = dt.datetime.strptime(path.name[-24:-9], "%Y%m%d-%H%M%S")
  with rasterio.MemoryFile(gzip.decompress(path.read_bytes()), ext=".grib2") as memory, memory.open() as f:
    window = from_bounds(W, S, E, N, f.transform).round_offsets().round_lengths()
    a, place = f.read(1, window=window), f.window_transform(window)
  out = []
  for r, c in zip(*np.nonzero(a > 0)):
    lon, lat = place * (c + 0.5, r + 0.5)
    cell = 1.11195 ** 2 * np.cos(np.radians(lat))   # square kilometers, to turn strikes per square kilometer into strikes
    out.append((lon, lat, (t - STORM[0]).total_seconds() / 60, a[r, c] * cell))
  return out


def radar_frame(t):
  """The radar on a 3 km grid. One value for each 2.5 dBZ from 5 dBZ up, on each slice of air."""
  from scipy.ndimage import map_coordinates
  W, S, E, N = plan["lonlat"]
  cols, rows = (X1 - X0) // STEP, (Y1 - Y0) // STEP
  gx, gy = np.meshgrid(X0 + (np.arange(cols) + 0.5) * STEP, Y1 - (np.arange(rows) + 0.5) * STEP)
  lon, lat = Transformer.from_crs(plan["crs"], 4326, always_xy=True).transform(gx, gy)
  spots, cube = [(N - lat) / 0.01 - 0.5, (lon - W) / 0.01 - 0.5], []
  for level in plan["storm"]["levels"]:
    a = np.load(work / "radar" / f"{t:%Y%m%d-%H%M}_{level}.npy").astype("f4")
    v = sum(map_coordinates(a, [spots[0] + i, spots[1] + j], order=1, mode="nearest") for i in (-1, 0, 1) for j in (-1, 0, 1)) / 9
    cube.append(np.clip(np.rint((v - 5) / 2.5) + (v >= 5), 0, 30).astype("u1"))
  return np.stack(cube)


STEP = 3000
STORM = [dt.datetime.fromisoformat(v) for v in plan["storm"]["utc"]]


def storm():
  from scipy.spatial import cKDTree
  first, last = STORM
  with ProcessPoolExecutor() as pool:
    hits = [h for part in pool.map(minute_of_strikes, sorted((work / "strikes").glob("*.gz")), chunksize=16) for h in part]
    stamps = [first + dt.timedelta(minutes=m) for m in range(0, int((last - first).total_seconds() / 60) + 1, plan["storm"]["step"])]
    frames = list(pool.map(radar_frame, stamps, chunksize=4))
  hits = np.array(hits)
  counts = np.rint(hits[:, 3])
  print("counts are whole within", float(np.abs(hits[:, 3] - counts).max()), "largest", counts.max(), flush=True)
  x, y = to_map.transform(hits[:, 0], hits[:, 1])
  inside = (x > X0) & (x < X1) & (y > Y0) & (y < Y1)
  state = shapely.transform(utah(), lambda c: np.stack(to_map.transform(c[:, 0], c[:, 1]), 1))
  shapely.prepare(state)
  home = shapely.contains_xy(state, x, y)
  assert counts.max() < 128
  pack(data, "strikes.gz", columns(*code(x[inside], y[inside]), hits[inside, 2].astype("u2"), (counts + 128 * home)[inside].astype("u1")))   # the top bit marks Utah
  # Which starts had a ground strike close by earlier that day? And how much of Utah would pass the same test?
  rows, sx, sy = records()
  zero = dt.datetime(2024, 8, 17) - dt.timedelta(hours=-6)   # midnight in Utah, as UTC
  early = (zero - first).total_seconds() / 60
  day = (dt.date(2024, 8, 17) - DAY0).days
  tree = cKDTree(np.stack([x, y], 1))
  near = {}
  found = [(i, r["minute"] + early) for i, r in enumerate(rows) if r["day"] == day and r["cause"] == 0]
  for reach in (2000, 3000, 5000):
    near[reach] = sum(any(hits[j, 2] <= when for j in tree.query_ball_point((sx[i], sy[i]), reach)) for i, when in found if when >= early)
  grid = np.stack(np.meshgrid(np.arange(X0, X1, 2000), np.arange(Y0, Y1, 2000)), -1).reshape(-1, 2).astype("f8")
  grid = grid[shapely.contains_xy(state, grid[:, 0], grid[:, 1])]
  chance = {reach: round(float((tree.query(grid, distance_upper_bound=reach)[0] <= reach).mean() * 100), 1) for reach in near}
  pack(web, "radar.gz", np.stack(frames).tobytes())
  note("storm", {"first_utc": plan["storm"]["utc"][0], "midnight": -round(early), "step": plan["storm"]["step"], "frames": len(frames), "cols": (X1 - X0) // STEP, "rows": (Y1 - Y0) // STEP, "levels_km": [float(v) for v in plan["storm"]["levels"]],
                 "strikes_in_utah": int(counts[home].sum()), "strikes_in_box": int(counts[inside].sum()), "starts": len(found), "timed": sum(w >= early for _, w in found), "starts_near": near, "land_near_pct": chance})


def lines():
  """The state line, highways, lakes and towns, for drawing on the ground."""
  import pyogrio
  state = shapely.transform(utah(), lambda c: np.stack(to_map.transform(c[:, 0], c[:, 1]), 1))
  shapely.prepare(state)
  def layer(name, **how):
    _, _, g, f = pyogrio.raw.read(f"/vsizip/{work / name}", **how)
    return [shapely.transform(s, lambda c: np.stack(to_map.transform(c[:, 0], c[:, 1]), 1)) for s in shapely.from_wkb(g)], f
  def strokes(shapes, tolerance):
    out = []
    for s in shapes:
      for part in shapely.get_parts(s):
        u, v = code(*np.array(shapely.simplify(part, tolerance).coords).T)
        out.append(np.stack([u, v], 1).ravel().tolist())
    return out
  roads, (kind,) = layer("roads.zip", columns=["RTTYP"])
  merged = shapely.line_merge(shapely.union_all([r for r, k in zip(roads, kind) if k in ("I", "U")]))
  water, (rank,) = layer("water.zip", columns=["scalerank"], bbox=tuple(plan["lonlat"]))
  shores = [s.boundary for s in water if s.intersects(state)]
  towns, (name,) = layer("towns.zip", columns=["NAME"])
  spots = {n: [int(v) for v in np.ravel(code(t.centroid.x, t.centroid.y))] for t, n in zip(towns, name) if n in plan["towns"]}
  assert len(spots) == len(plan["towns"]), set(plan["towns"]) - set(spots)
  out = {"state": strokes([state.boundary], 250), "roads": [s for s in strokes([merged], 250) if len(s) > 4], "shores": strokes(shores, 250), "towns": spots}
  (data / "lines.json").write_text(json.dumps(out, separators=(",", ":")))
  print("lines.json", round((data / "lines.json").stat().st_size / 1e3), "KB", {k: len(v) for k, v in out.items()}, flush=True)


def join():
  """All the numbers the page prints, in one file."""
  facts = {p.stem[6:]: json.loads(p.read_text()) for p in sorted(work.glob("facts-*.json"))}
  (data / "facts.json").write_text(json.dumps({"box": plan["box"], **facts}, indent=1) + "\n")


if __name__ == "__main__":
  for part in sys.argv[2:] or ["starts", "land", "burns", "storm", "lines", "join"]:
    globals()[part]()
