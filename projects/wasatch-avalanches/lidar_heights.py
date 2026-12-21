"""Assign canyon building roof heights from USGS 3DEP lidar point clouds.

Reads Entwine Point Tiles for the Central Wasatch, subtracts the cached 1 m
bare-earth DTM, and writes heights plus a source flag onto buildings.json.
Raw LAZ and EPT files stay in the local GIS cache and are never committed.

Requires: numpy, pillow, shapely, pyproj, laspy, lazrs.
"""

from __future__ import annotations

import io
import json
import math
import pathlib
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any

import zipfile

import laspy
import numpy as np
import tifffile
from PIL import Image
from pyproj import Transformer
from shapely import contains_xy
from shapely.geometry import MultiPolygon, Polygon

OUT_DIR = pathlib.Path(__file__).resolve().parent
USER_AGENT = "buschbrian-wasatch-avalanches/1.0 (https://buschbrian.github.io)"
WEST, SOUTH, EAST, NORTH = 432600.0, 4484200.0, 455400.0, 4507000.0
LIDAR_TILE_M = 2280
LIDAR_CACHE = pathlib.Path.home() / "GIS" / "wasatch-avalanches-lidar"
EPT_ROOT = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public"
OSM_BUILDINGS = (
  "https://services6.arcgis.com/Do88DoK2xjTUCXd1/arcgis/rest/services/"
  "OSM_NA_Buildings/FeatureServer/0"
)

# Newest QL1 coverage first. USFS R4 2023 classifies buildings; 2018 QL1 does not.
EPT_DATASETS = [
  {
    "id": "NV_USFSR4_2_D23",
    "label": "USFS Region 4 2023 (NV_USFSR4_2_D23)",
    "url": f"{EPT_ROOT}/NV_USFSR4_2_D23/ept.json",
  },
  {
    "id": "USGS_LPC_UT_Central_QL1_B1_2018_LAS_2019",
    "label": "Utah Central QL1 2018 (USGS_LPC_UT_Central_QL1_B1_2018_LAS_2019)",
    "url": f"{EPT_ROOT}/USGS_LPC_UT_Central_QL1_B1_2018_LAS_2019/ept.json",
  },
]

HEIGHT_MIN_M = 2.5
HEIGHT_MAX_M = 55.0
MIN_CLASS6 = 12
MIN_ROOF = 16
CELL_M = 480.0
GROUND_CLASSES = {2}
NOISE_CLASSES = {7, 9, 18}
VEG_CLASSES = {3, 4, 5}

LANDMARKS = [
  "Cliff Lodge",
  "Snowbird Center",
  "The Lodge at Snowbird",
  "Alta Lodge",
  "Goldminer's Daughter Lodge",
  "Brighton Resort",
  "Brighton Lodge",
]

TO_3857 = Transformer.from_crs(26912, 3857, always_xy=True)
TO_26912 = Transformer.from_crs(3857, 26912, always_xy=True)
TO_5070 = Transformer.from_crs(26912, 5070, always_xy=True)

DSM_SOURCES = [
  {
    "id": "UGRC_USFS_R4_2023_DSM",
    "folder": "LiDAR2023_50cm_USFSR4_DSM_Tiles",
    "crs": 5070,
  },
  {
    "id": "UGRC_NorthernCentral_2020_DSM",
    "folder": "LiDAR2020_50cm_NorthernCentralUtah_DSM_Tiles",
    "crs": 26912,
  },
  {
    "id": "UGRC_CentralUtah_2018_DSM",
    "folder": "LiDAR2018_50cm_CentralUtah_DSM_Tiles",
    "crs": 26912,
  },
]


def fetch_bytes(url: str, timeout: int = 90) -> bytes:
  req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
  last_exc: Exception | None = None
  for attempt in range(4):
    try:
      with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()
    except Exception as exc:
      last_exc = exc
      time.sleep(1.5 * (attempt + 1))
  raise RuntimeError(f"Failed to fetch {url}: {last_exc}")


def fetch_json(url: str, timeout: int = 60) -> Any:
  return json.loads(fetch_bytes(url, timeout=timeout).decode("utf-8"))


def ring_to_polygon(ring: list[list[float]]) -> Polygon:
  coords = [(float(x) + WEST, float(y) + SOUTH) for x, y in ring]
  if coords[0] != coords[-1]:
    coords.append(coords[0])
  poly = Polygon(coords)
  if not poly.is_valid:
    poly = poly.buffer(0)
  if isinstance(poly, MultiPolygon):
    poly = max(poly.geoms, key=lambda g: g.area)
  return poly


def inset_polygon(poly: Polygon) -> Polygon:
  for dist in (1.2, 0.8, 0.4, 0.15):
    inset = poly.buffer(-dist)
    if inset.is_empty:
      continue
    if isinstance(inset, MultiPolygon):
      inset = max(inset.geoms, key=lambda g: g.area)
    if inset.area >= max(6.0, 0.28 * poly.area):
      return inset
  return poly


class DtmSampler:
  """Bilinear sampler for the cached 1 m 3DEP bare-earth tiles."""

  def __init__(self, cache: pathlib.Path = LIDAR_CACHE) -> None:
    self.cache = cache
    self.tiles: dict[tuple[int, int], np.ndarray] = {}

  def _tile(self, row: int, col: int) -> np.ndarray:
    key = (row, col)
    arr = self.tiles.get(key)
    if arr is None:
      path = self.cache / f"dem1m_r{row}c{col}.tif"
      arr = np.array(Image.open(path), dtype=np.float32)
      if arr.shape != (LIDAR_TILE_M, LIDAR_TILE_M):
        raise ValueError(f"{path.name} has shape {arr.shape}")
      self.tiles[key] = arr
      if len(self.tiles) > 12:
        self.tiles.pop(next(iter(self.tiles)))
    return arr

  def sample_one(self, x: float, y: float) -> float:
    col_tile = int(np.clip((x - WEST) // LIDAR_TILE_M, 0, 9))
    row_tile = int(np.clip((NORTH - y) // LIDAR_TILE_M, 0, 9))
    arr = self._tile(row_tile, col_tile)
    x0 = WEST + col_tile * LIDAR_TILE_M
    y1 = NORTH - row_tile * LIDAR_TILE_M
    c = float(np.clip(x - x0 - 0.5, 0.0, LIDAR_TILE_M - 1.001))
    r = float(np.clip(y1 - y - 0.5, 0.0, LIDAR_TILE_M - 1.001))
    c0, r0 = int(c), int(r)
    dc, dr = c - c0, r - r0
    return float(
      arr[r0, c0] * (1 - dc) * (1 - dr)
      + arr[r0, c0 + 1] * dc * (1 - dr)
      + arr[r0 + 1, c0] * (1 - dc) * dr
      + arr[r0 + 1, c0 + 1] * dc * dr
    )

  def sample_many(self, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    out = np.empty(xs.shape[0], dtype=np.float64)
    for i, (x, y) in enumerate(zip(xs, ys)):
      out[i] = self.sample_one(float(x), float(y))
    return out

  def median_under(self, poly: Polygon) -> float:
    minx, miny, maxx, maxy = poly.bounds
    xs = np.linspace(minx, maxx, num=max(3, int(maxx - minx) + 1))
    ys = np.linspace(miny, maxy, num=max(3, int(maxy - miny) + 1))
    samples = []
    for x in xs:
      for y in ys:
        if poly.contains(Polygon([(x, y), (x, y), (x, y)]).centroid) or poly.buffer(0.2).contains(
          poly.representative_point()
        ):
          samples.append(self.sample_one(float(x), float(y)))
    if not samples:
      rp = poly.representative_point()
      return self.sample_one(rp.x, rp.y)
    # Keep only points that actually fall inside the polygon
    inside = []
    for x in xs:
      for y in ys:
        if poly.buffer(0.05).covers(Polygon([(x - 0.01, y - 0.01), (x + 0.01, y - 0.01), (x, y + 0.01)]).centroid):
          inside.append(self.sample_one(float(x), float(y)))
    vals = inside or samples
    return float(np.median(vals))


class EptDataset:
  def __init__(self, spec: dict[str, str]) -> None:
    self.id = spec["id"]
    self.label = spec["label"]
    self.base = spec["url"].rsplit("/", 1)[0]
    self.meta = fetch_json(spec["url"])
    self.bounds = self.meta["bounds"]
    self.cube = float(self.bounds[3] - self.bounds[0])
    self.cache = LIDAR_CACHE / "ept" / self.id
    (self.cache / "hierarchy").mkdir(parents=True, exist_ok=True)
    (self.cache / "data").mkdir(parents=True, exist_ok=True)
    self.hier_mem: dict[str, dict[str, int]] = {}

  def node_xy(self, depth: int, x: int, y: int) -> tuple[float, float, float, float]:
    side = self.cube / (2 ** depth)
    return (
      self.bounds[0] + x * side,
      self.bounds[1] + y * side,
      self.bounds[0] + (x + 1) * side,
      self.bounds[1] + (y + 1) * side,
    )

  def hierarchy(self, key: str) -> dict[str, int]:
    cached = self.hier_mem.get(key)
    if cached is not None:
      return cached
    path = self.cache / "hierarchy" / f"{key}.json"
    if path.exists() and path.stat().st_size > 2:
      data = json.loads(path.read_text(encoding="utf-8"))
    else:
      raw = fetch_bytes(f"{self.base}/ept-hierarchy/{key}.json")
      path.write_bytes(raw)
      data = json.loads(raw.decode("utf-8"))
    self.hier_mem[key] = data
    return data

  def nodes_for_bbox(self, qx0: float, qy0: float, qx1: float, qy1: float) -> list[str]:
    def hits(depth: int, x: int, y: int) -> bool:
      x0, y0, x1, y1 = self.node_xy(depth, x, y)
      return not (x1 < qx0 or x0 > qx1 or y1 < qy0 or y0 > qy1)

    found: dict[str, int] = {}
    pending = ["0-0-0-0"]
    seen: set[str] = set()
    while pending:
      key = pending.pop()
      if key in seen:
        continue
      seen.add(key)
      for node, count in self.hierarchy(key).items():
        depth, x, y, _z = (int(v) for v in node.split("-"))
        if not hits(depth, x, y):
          continue
        found[node] = count
        if count == -1:
          pending.append(node)
    return [k for k, v in found.items() if v > 0]

  def load_node(self, key: str) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    path = self.cache / "data" / f"{key}.laz"
    if not path.exists() or path.stat().st_size < 64:
      raw = fetch_bytes(f"{self.base}/ept-data/{key}.laz", timeout=120)
      tmp = path.with_suffix(".part")
      tmp.write_bytes(raw)
      tmp.rename(path)
    las = laspy.read(path)
    return (
      np.asarray(las.x, dtype=np.float64),
      np.asarray(las.y, dtype=np.float64),
      np.asarray(las.z, dtype=np.float64),
      np.asarray(las.classification, dtype=np.uint8),
    )


def query_bbox_3857(poly: Polygon, pad_m: float = 8.0) -> tuple[float, float, float, float]:
  minx, miny, maxx, maxy = poly.buffer(pad_m).bounds
  corners = [TO_3857.transform(x, y) for x, y in ((minx, miny), (minx, maxy), (maxx, miny), (maxx, maxy))]
  xs = [c[0] for c in corners]
  ys = [c[1] for c in corners]
  return min(xs), min(ys), max(xs), max(ys)


def parse_osm_height(raw_height: Any, raw_levels: Any) -> float | None:
  if raw_height is not None:
    text = str(raw_height).strip().lower()
    if text:
      try:
        if text.endswith("ft") or text.endswith("'"):
          val = float(text.rstrip("ft' ").strip()) * 0.3048
        else:
          val = float(text.rstrip("m ").strip())
        if HEIGHT_MIN_M <= val <= HEIGHT_MAX_M:
          return round(val, 1)
      except ValueError:
        pass
  if raw_levels is not None:
    text = str(raw_levels).strip()
    if text:
      try:
        lvl = float(text.split(";")[0])
        if 1.0 <= lvl <= 18.0:
          return round(min(45.0, max(3.8, lvl * 3.4)), 1)
      except ValueError:
        pass
  return None


def estimate_height(area_m2: float) -> float:
  if area_m2 < 90:
    return 5.5
  if area_m2 < 220:
    return 8.0
  if area_m2 < 550:
    return 11.5
  if area_m2 < 1300:
    return 16.0
  return 22.5


def fetch_osm_index() -> list[tuple[tuple[float, float, float, float], Polygon, dict[str, Any]]]:
  feats: list[dict[str, Any]] = []
  offset = 0
  canyon_env = f"434800,{SOUTH},{EAST},{NORTH}"
  while True:
    params = {
      "where": "name IS NOT NULL OR height IS NOT NULL OR building_levels IS NOT NULL",
      "geometry": canyon_env,
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "name,height,building_levels,building",
      "returnGeometry": "true",
      "resultOffset": offset,
      "resultRecordCount": 2000,
      "f": "json",
    }
    url = f"{OSM_BUILDINGS}/query?{urllib.parse.urlencode(params)}"
    data = fetch_json(url, timeout=60)
    batch = data.get("features") or []
    feats.extend(batch)
    if not data.get("exceededTransferLimit") or not batch:
      break
    offset += len(batch)

  index = []
  for feat in feats:
    rings = (feat.get("geometry") or {}).get("rings") or []
    if not rings:
      continue
    try:
      poly = Polygon([(float(p[0]), float(p[1])) for p in rings[0]])
      if not poly.is_valid:
        poly = poly.buffer(0)
      if isinstance(poly, MultiPolygon):
        poly = max(poly.geoms, key=lambda g: g.area)
      if poly.is_empty:
        continue
    except Exception:
      continue
    index.append((poly.bounds, poly, feat.get("attributes") or {}))
  return index


def osm_height_for(poly: Polygon, osm_index: list) -> float | None:
  bbounds = poly.bounds
  best_ov = 0.0
  best_h = None
  for ob, op, attrs in osm_index:
    if ob[2] < bbounds[0] or ob[0] > bbounds[2] or ob[3] < bbounds[1] or ob[1] > bbounds[3]:
      continue
    ov = poly.intersection(op).area
    if ov > best_ov:
      best_ov = ov
      best_h = parse_osm_height(attrs.get("height"), attrs.get("building_levels"))
  if best_ov <= 0:
    return None
  return best_h


def plausible_roof(height: float, area_m2: float) -> bool:
  # Tiny footprints under conifers can pick up canopy instead of a roof.
  if area_m2 < 80.0 and height > 12.0:
    return False
  if area_m2 < 160.0 and height > 18.0:
    return False
  return True


def roof_height_from_points(
  xs: np.ndarray,
  ys: np.ndarray,
  zs: np.ndarray,
  cls: np.ndarray,
  dtm: DtmSampler,
  area_m2: float,
) -> float | None:
  if xs.size < MIN_ROOF:
    return None
  ground = dtm.sample_many(xs, ys)
  hag = zs - ground
  finite = np.isfinite(hag) & (hag > 1.4) & (hag < 60.0)
  if not finite.any():
    return None

  def height_from_mask(mask: np.ndarray) -> float | None:
    if int(mask.sum()) < 8:
      return None
    # Roof elevation minus the median bare-earth DTM under those returns.
    # A per-point nDSM overstates height where the 1 m DTM dips under a large roof.
    roof_z = float(np.percentile(zs[mask], 90))
    ground_z = float(np.median(ground[mask]))
    height = roof_z - ground_z
    if HEIGHT_MIN_M <= height <= HEIGHT_MAX_M and plausible_roof(height, area_m2):
      return round(height, 1)
    return None

  class6 = finite & (cls == 6)
  if int(class6.sum()) >= MIN_CLASS6:
    measured = height_from_mask(class6)
    if measured is not None:
      return measured
  roof = finite & ~np.isin(cls, list(GROUND_CLASSES | NOISE_CLASSES | VEG_CLASSES))
  if int(roof.sum()) < MIN_ROOF:
    return None
  vals = hag[roof]
  p50 = float(np.percentile(vals, 50))
  p90 = float(np.percentile(vals, 90))
  # A roof is nearly planar. A large P90-P50 spread usually means leftover trees.
  if (p90 - p50) > 4.5:
    return None
  if p50 >= 2.0:
    return height_from_mask(roof)
  return None


def laz_points_to_utm(las: laspy.LasData) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
  xs = np.asarray(las.x, dtype=np.float64)
  ys = np.asarray(las.y, dtype=np.float64)
  zs = np.asarray(las.z, dtype=np.float64)
  cls = np.asarray(las.classification, dtype=np.uint8)
  crs = las.header.parse_crs()
  epsg = crs.to_epsg() if crs is not None else None
  if epsg not in (26912, 6341, 32143):
    if crs is None:
      # USGS LPC tiles for these Utah projects are UTM 12N meters when CRS is missing
      pass
    else:
      transformer = Transformer.from_crs(crs, 26912, always_xy=True)
      xs, ys = transformer.transform(xs, ys)
      xs = np.asarray(xs, dtype=np.float64)
      ys = np.asarray(ys, dtype=np.float64)
  # Some legacy deliveries store elevation in feet
  if zs.size and float(np.nanmedian(zs)) > 12000:
    zs = zs * 0.3048
  return xs, ys, zs, cls


def assign_laz_heights(
  records: list[dict[str, Any]],
  dtm: DtmSampler,
  used: dict[str, int],
) -> None:
  laz_dir = LIDAR_CACHE / "laz"
  paths = sorted(p for p in laz_dir.glob("*.laz") if p.stat().st_size > 1_000_000)
  if not paths:
    print("No cached LPC LAZ tiles for leftover footprints")
    return
  pending = [i for i, rec in enumerate(records) if rec.get("s") != "lidar"]
  if not pending:
    return
  polys = [ring_to_polygon(records[i]["r"]) for i in pending]
  insets = [inset_polygon(p) for p in polys]
  print(f"Reading {len(paths)} LPC LAZ tiles for {len(pending)} leftover footprints...")
  resolved: set[int] = set()
  for path in paths:
    still = [j for j, idx in enumerate(pending) if idx not in resolved]
    if not still:
      break
    las = laspy.read(path)
    xs, ys, zs, cls = laz_points_to_utm(las)
    if xs.size == 0:
      continue
    tminx, tmaxx = float(xs.min()), float(xs.max())
    tminy, tmaxy = float(ys.min()), float(ys.max())
    assigned_here = 0
    project = "UT_2023SaltLakeCo_C24" if "2023SaltLakeCo" in path.name else "UT_StatewideNCentral_2020_A20"
    for j in still:
      inset = insets[j]
      minx, miny, maxx, maxy = inset.bounds
      if maxx < tminx or minx > tmaxx or maxy < tminy or miny > tmaxy:
        continue
      local = (xs >= minx) & (xs <= maxx) & (ys >= miny) & (ys <= maxy)
      sel = np.flatnonzero(local & contains_xy(inset, xs, ys))
      if sel.size < MIN_ROOF:
        pminx, pminy, pmaxx, pmaxy = polys[j].bounds
        local = (xs >= pminx) & (xs <= pmaxx) & (ys >= pminy) & (ys <= pmaxy)
        sel = np.flatnonzero(local & contains_xy(polys[j], xs, ys))
      if sel.size < MIN_ROOF:
        continue
      height = roof_height_from_points(xs[sel], ys[sel], zs[sel], cls[sel], dtm, polys[j].area)
      if height is None:
        continue
      records[pending[j]]["h"] = height
      records[pending[j]]["s"] = "lidar"
      resolved.add(pending[j])
      used[project] = used.get(project, 0) + 1
      assigned_here += 1
    print(f"  {path.name}: assigned {assigned_here}, remaining {len(pending) - len(resolved)}")
  print(f"LPC LAZ assigned {len(resolved)} heights")


class DsmSampler:
  """First-return lidar DSM tiles from UGRC, used where EPT octrees are shallow."""

  def __init__(self) -> None:
    self.tiles: dict[tuple[str, str], tuple[np.ndarray, float, float, float, int]] = {}
    self.index: dict[str, list[tuple[str, float, float, float, float]]] = {}
    root = LIDAR_CACHE / "dsm"
    for spec in DSM_SOURCES:
      folder = root / spec["folder"]
      entries = []
      if folder.exists():
        for path in sorted(folder.glob("*.zip")):
          arr, res, x0, y1 = self._load_zip(path)
          key = (spec["folder"], path.stem)
          self.tiles[key] = (arr, res, x0, y1, spec["crs"])
          h, w = arr.shape
          entries.append((path.stem, x0, y1 - h * res, x0 + w * res, y1))
      self.index[spec["folder"]] = entries

  def _load_zip(self, path: pathlib.Path) -> tuple[np.ndarray, float, float, float]:
    with zipfile.ZipFile(path) as zf:
      tif_name = next(n for n in zf.namelist() if n.lower().endswith(".tif"))
      raw = zf.read(tif_name)
    arr = tifffile.imread(io.BytesIO(raw)).astype(np.float32)
    im = Image.open(io.BytesIO(raw))
    scale = im.tag_v2.get(33550)
    tie = im.tag_v2.get(33922)
    if not scale or not tie:
      raise ValueError(f"Missing GeoTIFF tags in {path.name}")
    return arr, float(scale[0]), float(tie[3]), float(tie[4])

  def sample(self, folder: str, x_utm: float, y_utm: float) -> float | None:
    spec = next(s for s in DSM_SOURCES if s["folder"] == folder)
    if spec["crs"] == 5070:
      x, y = TO_5070.transform(x_utm, y_utm)
    else:
      x, y = x_utm, y_utm
    for stem, minx, miny, maxx, maxy in self.index.get(folder, []):
      if not (minx <= x <= maxx and miny <= y <= maxy):
        continue
      arr, res, x0, y1, _crs = self.tiles[(folder, stem)]
      col = (x - x0) / res - 0.5
      row = (y1 - y) / res - 0.5
      if col < 0 or row < 0 or col >= arr.shape[1] - 1 or row >= arr.shape[0] - 1:
        c = int(np.clip(round(col), 0, arr.shape[1] - 1))
        r = int(np.clip(round(row), 0, arr.shape[0] - 1))
        val = float(arr[r, c])
      else:
        c0, r0 = int(col), int(row)
        dc, dr = col - c0, row - r0
        val = float(
          arr[r0, c0] * (1 - dc) * (1 - dr)
          + arr[r0, c0 + 1] * dc * (1 - dr)
          + arr[r0 + 1, c0] * (1 - dc) * dr
          + arr[r0 + 1, c0 + 1] * dc * dr
        )
      if np.isfinite(val) and 1200.0 < val < 4000.0:
        return val
    return None


def dsm_height_for(inset: Polygon, dsm: DsmSampler, dtm: DtmSampler, folder: str) -> float | None:
  minx, miny, maxx, maxy = inset.bounds
  step = 1.0
  xs = np.arange(minx + 0.25, maxx, step)
  ys = np.arange(miny + 0.25, maxy, step)
  roof = []
  ground = []
  for x in xs:
    for y in ys:
      if not inset.buffer(0.05).covers(Polygon([(x, y), (x + 0.01, y), (x, y + 0.01)]).centroid):
        # cheap point-in-polygon via contains_xy
        if not bool(contains_xy(inset, x, y)):
          continue
      val = dsm.sample(folder, float(x), float(y))
      if val is None:
        continue
      roof.append(val)
      ground.append(dtm.sample_one(float(x), float(y)))
  if len(roof) < 8:
    return None
  roof_a = np.asarray(roof)
  ground_a = np.asarray(ground)
  hag = roof_a - ground_a
  p50 = float(np.percentile(hag, 50))
  p90 = float(np.percentile(hag, 90))
  if (p90 - p50) > 5.5:
    return None
  height = float(np.percentile(roof_a, 90) - np.median(ground_a))
  if HEIGHT_MIN_M <= height <= HEIGHT_MAX_M and p50 >= 2.0 and plausible_roof(height, inset.area):
    return round(height, 1)
  return None


def assign_dsm_heights(
  records: list[dict[str, Any]],
  dtm: DtmSampler,
  used: dict[str, int],
) -> None:
  pending = [i for i, rec in enumerate(records) if rec.get("s") != "lidar"]
  if not pending:
    return
  print(f"Sampling UGRC first-return DSM tiles for {len(pending)} leftover footprints...")
  dsm = DsmSampler()
  for spec in DSM_SOURCES:
    assigned = 0
    for idx in pending:
      if records[idx].get("s") == "lidar":
        continue
      inset = inset_polygon(ring_to_polygon(records[idx]["r"]))
      height = dsm_height_for(inset, dsm, dtm, spec["folder"])
      if height is None:
        continue
      records[idx]["h"] = height
      records[idx]["s"] = "lidar"
      assigned += 1
    used[spec["id"]] = assigned
    print(f"  {spec['id']} assigned {assigned}")
    pending = [i for i, rec in enumerate(records) if rec.get("s") != "lidar"]
    if not pending:
      break


def assign_lidar_heights(
  records: list[dict[str, Any]],
  dtm: DtmSampler,
) -> dict[str, int]:
  polys = [ring_to_polygon(rec["r"]) for rec in records]
  insets = [inset_polygon(p) for p in polys]
  pending = set(range(len(records)))
  used = {spec["id"]: 0 for spec in EPT_DATASETS}

  for spec in EPT_DATASETS:
    if not pending:
      break
    print(f"Reading {spec['label']} for {len(pending)} footprints...")
    ds = EptDataset(spec)
    cells: dict[tuple[int, int], list[int]] = {}
    for idx in pending:
      c = insets[idx].centroid
      cells.setdefault((int(c.x // CELL_M), int(c.y // CELL_M)), []).append(idx)

    resolved: set[int] = set()
    for cell_i, ((cx, cy), idxs) in enumerate(sorted(cells.items()), start=1):
      union = insets[idxs[0]]
      for idx in idxs[1:]:
        union = union.union(insets[idx])
      qx0, qy0, qx1, qy1 = query_bbox_3857(union, pad_m=10.0)
      keys = ds.nodes_for_bbox(qx0, qy0, qx1, qy1)
      if not keys:
        continue
      chunks_x: list[np.ndarray] = []
      chunks_y: list[np.ndarray] = []
      chunks_z: list[np.ndarray] = []
      chunks_c: list[np.ndarray] = []
      with ThreadPoolExecutor(max_workers=10) as pool:
        futs = {pool.submit(ds.load_node, key): key for key in keys}
        for fut in as_completed(futs):
          x, y, z, c = fut.result()
          chunks_x.append(x)
          chunks_y.append(y)
          chunks_z.append(z)
          chunks_c.append(c)
      xs = np.concatenate(chunks_x)
      ys = np.concatenate(chunks_y)
      zs = np.concatenate(chunks_z)
      cls = np.concatenate(chunks_c)
      ux, uy = TO_26912.transform(xs, ys)
      ux = np.asarray(ux, dtype=np.float64)
      uy = np.asarray(uy, dtype=np.float64)

      for b_i in idxs:
        inset = insets[b_i]
        minx, miny, maxx, maxy = inset.bounds
        local = (ux >= minx) & (ux <= maxx) & (uy >= miny) & (uy <= maxy)
        sel = np.flatnonzero(local & contains_xy(inset, ux, uy))
        if sel.size < MIN_ROOF:
          # Retry on the full footprint if the inset was too tight
          pminx, pminy, pmaxx, pmaxy = polys[b_i].bounds
          local = (ux >= pminx) & (ux <= pmaxx) & (uy >= pminy) & (uy <= pmaxy)
          sel = np.flatnonzero(local & contains_xy(polys[b_i], ux, uy))
        if sel.size < MIN_ROOF:
          continue
        height = roof_height_from_points(ux[sel], uy[sel], zs[sel], cls[sel], dtm, polys[b_i].area)
        if height is None:
          continue
        records[b_i]["h"] = height
        records[b_i]["s"] = "lidar"
        resolved.add(b_i)
        used[spec["id"]] += 1

      pending -= resolved
      if cell_i % 8 == 0 or cell_i == len(cells):
        print(f"  {spec['id']}: cell {cell_i}/{len(cells)}, lidar so far {sum(used.values())}, remaining {len(pending)}")

    print(f"  {spec['id']} assigned {used[spec['id']]} heights")

  return used


def landmark_report(records: list[dict[str, Any]], polys: list[Polygon]) -> list[dict[str, Any]]:
  rows = []
  for rec, poly in zip(records, polys):
    name = rec.get("n")
    if name not in LANDMARKS and name != "Cabin Ruins":
      continue
    rows.append({
      "name": name,
      "h": rec["h"],
      "s": rec["s"],
      "area_m2": round(poly.area, 1),
    })
  rows.sort(key=lambda r: (r["name"], -r["area_m2"]))
  return rows


def update_sources(stats: dict[str, int], used: dict[str, int]) -> None:
  src_path = OUT_DIR / "sources.json"
  src = json.loads(src_path.read_text(encoding="utf-8"))
  src["accessDate"] = time.strftime("%Y-%m-%d")
  counts = src.setdefault("counts", {})
  counts["canyonBuildings"] = stats["total"]
  counts["canyonBuildingsInPaths"] = stats["in_path"]
  counts["canyonBuildingsWithin30m"] = stats["within_30m"]
  counts["canyonBuildingsLidarHeight"] = stats["lidar_heights"]
  counts["canyonBuildingsOsmHeight"] = stats["osm_heights"]
  counts["canyonBuildingsEstHeight"] = stats["est_heights"]
  src["buildingHeightSources"] = {
    "lidar": stats["lidar_heights"],
    "osm": stats["osm_heights"],
    "est": stats["est_heights"],
    "lidarDatasets": used,
  }

  lidar_notes = (
    f"Roof heights for {stats['lidar_heights']} of {stats['total']} canyon footprints. "
    "Each height is the 90th percentile of building-classified returns, or of non-ground "
    "non-vegetation returns when class 6 is missing, sampled inside an inset footprint and "
    "subtracted from the cached 1 m bare-earth DTM. Primary cloud: "
    f"{EPT_ROOT}/NV_USFSR4_2_D23/ept.json (USFS Region 4, flown 2022). "
    f"Fill-in cloud: {EPT_ROOT}/USGS_LPC_UT_Central_QL1_B1_2018_LAS_2019/ept.json. "
    "Where those public EPT octrees are too shallow to recover building returns, "
    "heights use the matching UGRC first-return DSM from the 2023 USFS, 2020 Northern Central, "
    "or 2018 Central Utah lidar, still subtracted from the cached 1 m bare-earth DTM. "
    f"Dataset counts: {used}."
  )
  osm_notes = (
    f"Cross-referenced by footprint overlap to supply building names ({stats['osm_named']}). "
    f"Tagged heights or floor counts fill {stats['osm_heights']} footprints that lacked enough "
    "lidar building returns, typically newer roofs after the lidar flights. "
    f"The remaining {stats['est_heights']} heights are footprint-area estimates."
  )
  extras = [
    {
      "name": "USGS 3DEP lidar point clouds (building roof heights)",
      "url": f"{EPT_ROOT}/NV_USFSR4_2_D23/ept.json",
      "notes": lidar_notes,
    },
    {
      "name": "OpenStreetMap North America Buildings (names and heights)",
      "url": OSM_BUILDINGS,
      "notes": osm_notes,
    },
  ]
  keep = []
  skip = {e["name"] for e in extras}
  skip.add("OpenStreetMap North America Buildings (names and heights)")
  for item in src.get("sources", []):
    if item.get("name") not in skip:
      keep.append(item)
  src["sources"] = keep + extras
  src_path.write_text(json.dumps(src, indent=2) + "\n", encoding="utf-8")
  print(f"Updated {src_path.name}")


def refresh_lidar_heights() -> dict[str, int]:
  bpath = OUT_DIR / "buildings.json"
  payload = json.loads(bpath.read_text(encoding="utf-8"))
  records = payload["buildings"]
  assert len(records) == 1297, f"Expected 1,297 footprints, got {len(records)}"
  for rec in records:
    rec.pop("s", None)

  dtm = DtmSampler()
  print("Sampling cached 1 m bare-earth tiles as the DTM baseline...")
  used = assign_lidar_heights(records, dtm)
  assign_laz_heights(records, dtm, used)
  assign_dsm_heights(records, dtm, used)

  print("Fetching OSM heights for footprints with too few lidar returns...")
  osm_index = fetch_osm_index()
  stats = {
    "total": 0,
    "in_path": 0,
    "within_30m": payload.get("stats", {}).get("within_30m", 0),
    "osm_named": 0,
    "lidar_heights": 0,
    "osm_heights": 0,
    "est_heights": 0,
  }
  polys = []
  for rec in records:
    poly = ring_to_polygon(rec["r"])
    polys.append(poly)
    if rec.get("s") != "lidar":
      osm_h = osm_height_for(poly, osm_index)
      if osm_h is not None:
        rec["h"] = osm_h
        rec["s"] = "osm"
      else:
        rec["h"] = estimate_height(poly.area)
        rec["s"] = "est"
    rec["h"] = round(float(rec["h"]), 1)
    assert math.isfinite(rec["h"]) and HEIGHT_MIN_M <= rec["h"] <= HEIGHT_MAX_M, rec
    assert rec["s"] in {"lidar", "osm", "est"}
    stats["total"] += 1
    stats[f"{rec['s']}_heights"] += 1
    if rec.get("in") == 1:
      stats["in_path"] += 1
    if rec.get("n"):
      stats["osm_named"] += 1

  # Keep the previously counted 30 m proximity total; footprints themselves did not change.
  stats["within_30m"] = int(payload.get("stats", {}).get("within_30m", 55))
  stats["in_path"] = int(payload.get("stats", {}).get("in_path", stats["in_path"]))

  print("Landmark spot checks:")
  for row in landmark_report(records, polys):
    print(f"  {row['name']}: {row['h']} m ({row['s']}), area {row['area_m2']} m^2")
    assert HEIGHT_MIN_M <= row["h"] <= HEIGHT_MAX_M

  cabins = [rec for rec, poly in zip(records, polys) if not rec.get("n") and poly.area < 90]
  if cabins:
    lidar_cabins = [c for c in cabins if c["s"] == "lidar"]
    print(f"  small unnamed footprints < 90 m^2: {len(cabins)}, lidar {len(lidar_cabins)}")
    if lidar_cabins:
      hs = [c["h"] for c in lidar_cabins]
      print(f"    lidar cabin heights {min(hs)}..{max(hs)} m, median {float(np.median(hs)):.1f}")

  bpath.write_text(json.dumps({"stats": stats, "buildings": records}, separators=(",", ":")), encoding="utf-8")
  print(
    f"Wrote {bpath.name}: lidar {stats['lidar_heights']}, "
    f"osm {stats['osm_heights']}, est {stats['est_heights']}"
  )
  update_sources(stats, used)
  for path in sorted(OUT_DIR.iterdir()):
    if path.is_file() and path.name != "prepare.py":
      assert path.stat().st_size < 5 * 1024 * 1024, f"{path.name} exceeds 5 MB"
  return stats


if __name__ == "__main__":
  refresh_lidar_heights()
