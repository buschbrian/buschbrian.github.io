"""Tree height from open USGS lidar on a 3 m grid, for recreate.py.

  uv run --python 3.13 --with numpy,scipy,pyproj,"laspy[lazrs]" python pipeline/lidar.py CACHE_FOLDER [plan]

The point clouds are the public Entwine copies of the 3D Elevation Program, read without an account. Only as many
levels of each octree are read as give about one point for each square metre, and only within 150 m of a run or a lift.
With "plan" it prints what it would download and stops.
"""
import io, json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

import laspy
import numpy as np
from pyproj import Transformer
from scipy import ndimage

STORE = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/"
CELL = 3        # metres
AROUND = 150    # metres
DENSITY = 1.0   # points per square metre, at most
NEW, CENTRAL, FEMA = "NV_USFSR4_2_D23", "USGS_LPC_UT_Central_QL1_B1_2018_LAS_2019", "USGS_LPC_UT_FEMAHQ_B2_QL1_2018_LAS_2019"
NORTH, BEAR, GORGE = "USGS_LPC_UT_Northern_QL1_2018_LAS_2019", "USGS_LPC_UT_BearLake_Cache_2016_LAS_2018", "UT_FlamingGorge_3_2020"
# Point clouds for each resort, best first. A later one only fills what the earlier ones leave empty.
CLOUDS = {
  "alta": [NEW, CENTRAL], "snowbird": [NEW, CENTRAL], "brighton": [NEW, CENTRAL], "solitude": [NEW, CENTRAL],
  "park-city": [NEW, CENTRAL, FEMA], "deer-valley": [NEW, FEMA, CENTRAL], "sundance": [NEW, FEMA],
  "beaver-mountain": [GORGE, NORTH], "cherry-peak": [NORTH, BEAR], "powder-mountain": [GORGE, BEAR],
  "nordic-valley": [NORTH, BEAR], "snowbasin": [NORTH, BEAR],
  "brian-head": ["USGS_LPC_UT_Southern_QL1_2018_LAS_2019"], "eagle-point": ["UT_StatewideCenSouth_3_2020"],
}


def get(url):
  for left in (2, 1, 0):
    try:
      return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "ski-map-script/1.0"}), timeout=90).read()
    except OSError:
      if not left:
        raise


class Frame:
  """A resort's 3 m grid in the shared local metres. Row 0 is the north row."""

  def __init__(self, resort):
    self.to_web = Transformer.from_crs(4326, 3857, always_xy=True)
    self.origin = np.array(self.to_web.transform(resort["lon0"], resort["lat0"]))
    self.scale = np.cos(np.radians(resort["lat0"]))
    lines = [line for run in resort["runs"] for line in run["parts"]] + [lift["line"] for lift in resort["lifts"]]
    points = np.concatenate([self.dense(np.array(line, float)[:, :2]) for line in lines])
    self.x0, self.y0 = points[:, 0].min() - AROUND, points[:, 1].max() + AROUND
    self.shape = int((self.y0 - points[:, 1].min() + AROUND) / CELL) + 1, int((points[:, 0].max() + AROUND - self.x0) / CELL) + 1
    mark = np.ones(self.shape, bool)
    row, col = self.cells(points[:, 0], points[:, 1])
    mark[row, col] = False
    self.near = ndimage.distance_transform_edt(mark) * CELL <= AROUND

  @staticmethod
  def dense(line, step=5):
    along = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    at = np.linspace(0, along[-1], max(int(along[-1] / step), 1) + 1)
    return np.c_[np.interp(at, along, line[:, 0]), np.interp(at, along, line[:, 1])]

  def cells(self, x, y):
    return np.round((self.y0 - np.asarray(y)) / CELL).astype(int), np.round((np.asarray(x) - self.x0) / CELL).astype(int)

  def local(self, x, y):
    return (x - self.origin[0]) * self.scale, (y - self.origin[1]) * self.scale

  def covers(self, bounds, key, need):
    """Whether an octree node reaches ground that is still needed."""
    depth, i, j, _ = map(int, key.split("-"))
    size = (bounds[3] - bounds[0]) / 2 ** depth
    x, y = self.local(np.array([0, 1]) * size + bounds[0] + i * size, np.array([1, 0]) * size + bounds[1] + j * size)
    row, col = self.cells(x, y)
    (r0, r1), (c0, c1) = np.clip(row, 0, self.shape[0]), np.clip(col, 0, self.shape[1])
    return r1 > r0 and c1 > c0 and need[r0:r1 + 1, c0:c1 + 1].any()


def nodes_of(cloud, frame, need, pool):
  """The octree nodes over the needed ground, down to the level that gives DENSITY."""
  bounds = json.loads(get(STORE + cloud + "/ept.json"))["bounds"]
  deepest = int(np.log2((bounds[3] - bounds[0]) / 128 / 1.4))
  nodes, todo = {}, ["0-0-0-0"]
  while todo:
    pages = pool.map(lambda key: json.loads(get(f"{STORE}{cloud}/ept-hierarchy/{key}.json")), todo)
    todo = []
    for page in pages:
      for key, count in page.items():
        if int(key.split("-")[0]) <= deepest and frame.covers(bounds, key, need):
          if count == -1:
            todo.append(key)
          else:
            nodes[key] = count
  budget, keep = DENSITY * need.sum() * CELL ** 2, {}
  for depth in range(deepest + 1):
    level = {k: n for k, n in nodes.items() if int(k.split("-")[0]) == depth}
    if sum(keep.values()) + sum(level.values()) * .6 > budget:   # nodes reach past the ground that counts
      break
    keep |= level
  return keep


def canopy(cache, resort, plan=False):
  frame = Frame(resort)
  slug, path = resort["slug"], f"{cache}/lidar/{resort['slug']}.npz"
  if os.path.exists(path) and not plan:
    return
  size = frame.shape[0] * frame.shape[1]
  tops, floors, filled, notes, bytes_read, start = np.full(size, np.nan, "f4"), np.full(size, np.nan, "f4"), None, [], 0, time.time()
  with ThreadPoolExecutor(4) as pool:
    for cloud in CLOUDS[slug]:
      need = frame.near & ~filled if filled is not None else frame.near
      if need.sum() < .03 * frame.near.sum():
        break
      nodes = nodes_of(cloud, frame, need, pool)
      if plan:
        notes.append((cloud, len(nodes), round(sum(nodes.values()) / 1e6, 1), max([int(k.split("-")[0]) for k in nodes] or [0])))
        continue
      top, floor, times = np.full(size, -np.inf, "f4"), np.full(size, np.inf, "f4"), []

      def read(key):
        data = get(f"{STORE}{cloud}/ept-data/{key}.laz")
        las = laspy.read(io.BytesIO(data))
        kind = np.asarray(las.classification)
        row, col = frame.cells(*frame.local(np.asarray(las.x), np.asarray(las.y)))
        ok = (row >= 0) & (row < frame.shape[0]) & (col >= 0) & (col < frame.shape[1]) & ~np.isin(kind, (7, 18))
        return len(data), (row * frame.shape[1] + col)[ok], np.asarray(las.z)[ok].astype("f4"), kind[ok] == 2, np.asarray(las.gps_time)[ok][::50]

      for count, cell, z, ground, when in pool.map(read, nodes):
        bytes_read += count
        np.maximum.at(top, cell, z)
        np.minimum.at(floor, cell[ground], z[ground])
        times.append(when)
      seen = np.isfinite(top) & np.isnan(tops)
      tops[seen] = top[seen]
      low = np.isfinite(floor) & np.isnan(floors)
      floors[low] = floor[low]
      share = float((seen.reshape(frame.shape) & frame.near).sum() / frame.near.sum())
      days = np.concatenate(times) if times else np.array([])
      span = [str(np.datetime64("1980-01-06") + np.timedelta64(int(t + 1e9), "s"))[:10] for t in np.percentile(days, [2, 98])] if len(days) and days.max() > 1e7 else None
      notes.append((cloud, share, span))
      filled = ndimage.distance_transform_edt(np.isnan(tops.reshape(frame.shape))) * CELL <= 12
  print(slug, "km2", round(frame.near.sum() * CELL ** 2 / 1e6, 1), notes, f"{bytes_read / 1e6:.0f} MB", f"{time.time() - start:.0f} s", flush=True)
  if not plan:
    top, floor = tops.reshape(frame.shape), floors.reshape(frame.shape)
    away, spot = ndimage.distance_transform_edt(np.isnan(floor), return_indices=True)
    ground = floor[tuple(spot)] if np.isfinite(floor).any() else floor
    height = top - ndimage.uniform_filter(ground, 3)
    gap, spot = ndimage.distance_transform_edt(np.isnan(height), return_indices=True)
    height = np.where(gap * CELL <= 12, height[tuple(spot)], np.nan)
    np.savez_compressed(path[:-4] + ".tmp.npz", height=height.astype("f4"), ground=ground.astype("f4"), near=frame.near, notes=json.dumps(notes))
    os.rename(path[:-4] + ".tmp.npz", path)


if __name__ == "__main__":
  cache, plan = sys.argv[1], "plan" in sys.argv
  os.makedirs(cache + "/lidar", exist_ok=True)
  resorts = json.load(open(cache + "/matched.json"))
  with ThreadPoolExecutor(2) as pool:
    list(pool.map(lambda resort: canopy(cache, resort, plan), resorts))
