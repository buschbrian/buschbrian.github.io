"""Build compact browser assets for the Central Wasatch avalanche scene.

Reproducible pipeline using public authoritative services (no local cache or
raw GeoTIFFs committed). Requires: numpy, scipy, pillow, shapely, pyproj.

Run with a Python environment that has those packages, for example:
  python3 projects/wasatch-avalanches/prepare.py
"""

from __future__ import annotations

import datetime as dt
import gzip
import heapq
import io
import json
import math
import pathlib
import sys
import urllib.parse
import urllib.request
from typing import Any

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import linemerge, unary_union

OUT_DIR = pathlib.Path(__file__).resolve().parent
USER_AGENT = "buschbrian-wasatch-avalanches/1.0 (https://buschbrian.github.io)"

# UTM Zone 12N (EPSG:26912) bounding box covering Little & Big Cottonwood Canyons,
# Mount Olympus, Lone Peak, Twin Peaks, Gobblers Knob, and Brighton/Alta crests.
CRS = "EPSG:26912"
WEST, SOUTH, EAST, NORTH = 432600, 4484200, 455400, 4507000
SPAN_M = EAST - WEST  # 22,800 m square
assert NORTH - SOUTH == SPAN_M

DEM_RES_M = 10
DEM_SIZE = SPAN_M // DEM_RES_M  # 2280 x 2280
MESH_RES_M = 30
MESH_SIZE = SPAN_M // MESH_RES_M + 1  # 761 x 761 vertices
TEX_SIZE = 2048  # Crisp relief shade, slope angle, and path ID lookup textures

# Public authoritative endpoints
URLS = {
  "avalanche_paths": (
    "https://services.arcgis.com/ZzrwjTRez6FJiOq4/arcgis/rest/services/"
    "Updated_Avalanche_Paths/FeatureServer/0"
  ),
  "udot_slide_zones": (
    "https://central.udot.utah.gov/central/rest/services/UDOT/"
    "Avalanche_Slide_Paths_and_No_Parking_Zones/MapServer/0"
  ),
  "udot_no_parking": (
    "https://central.udot.utah.gov/central/rest/services/UDOT/"
    "Avalanche_Slide_Paths_and_No_Parking_Zones/MapServer/1"
  ),
  "dem_3dep": (
    "https://elevation.nationalmap.gov/arcgis/rest/services/"
    "3DEPElevation/ImageServer/exportImage"
  ),
  "roads_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "UtahRoads/FeatureServer/0"
  ),
  "ski_areas_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "SkiAreaBoundaries/FeatureServer/0"
  ),
  "gnis_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "UtahGNISPlaceNames/FeatureServer/0"
  ),
}

HIGHWAY_BUFFER_M = 30.0
M_TO_FT = 3.28084

CURATED_PEAKS = [
  ("Mount Superior", "Mount Superior", "LCC crest"),
  ("Twin Peaks", "Twin Peaks (Broad Fork)", "LCC/BCC divide"),
  ("O'Sullivan Peak", "O'Sullivan Peak", "LCC/BCC divide"),
  ("Dromedary Peak", "Dromedary Peak", "LCC/BCC divide"),
  ("Lone Peak", "Lone Peak", "LCC south"),
  ("The Pfeifferhorn", "The Pfeifferhorn", "LCC south"),
  ("White Baldy", "White Baldy", "LCC south"),
  ("Mount Baldy", "Mount Baldy", "Alta / Snowbird"),
  ("Hidden Peak", "Hidden Peak", "Snowbird"),
  ("Sugarloaf Mountain", "Sugarloaf Mountain", "Alta"),
  ("Mount Wolverine", "Mount Wolverine", "LCC/BCC divide"),
  ("Sunset Peak", "Sunset Peak", "Brighton"),
  ("Clayton Peak", "Clayton Peak", "Brighton"),
  ("Mount Millicent", "Mount Millicent", "Brighton"),
  ("Kesler Peak", "Kessler Peak", "BCC south"),
  ("Sundial Peak", "Sundial Peak", "BCC south"),
  ("Mount Raymond", "Mount Raymond", "BCC north"),
  ("Gobblers Knob", "Gobblers Knob", "BCC north"),
  ("Mount Olympus", "Mount Olympus", "West front"),
  ("Storm Mountain", "Storm Mountain", "BCC mouth"),
  ("Flagstaff Mountain", "Flagstaff Mountain", "Alta north"),
]

SMALL_WORDS = {"of", "the", "and", "to", "in", "on", "at", "a"}
DIRECTIONS = {"N", "NE", "E", "SE", "S", "SW", "W", "NW"}
COMPASS_8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def fetch_bytes(url: str, timeout: int = 60) -> bytes:
  req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
  with urllib.request.urlopen(req, timeout=timeout) as resp:
    return resp.read()


def fetch_json(base: str, params: dict[str, Any] | None = None, timeout: int = 45) -> dict[str, Any]:
  url = base if not params else f"{base}?{urllib.parse.urlencode(params)}"
  return json.loads(fetch_bytes(url, timeout=timeout).decode("utf-8"))


def arcgis_poly_to_shapely(geom: dict[str, Any]) -> Polygon | MultiPolygon | None:
  rings = geom.get("rings") or []
  if not rings:
    return None
  outers: list[list[tuple[float, float]]] = []
  holes: list[list[tuple[float, float]]] = []
  for ring in rings:
    if len(ring) < 4:
      continue
    coords = [(float(p[0]), float(p[1])) for p in ring]
    if coords[0] != coords[-1]:
      coords.append(coords[0])
    # ArcGIS polygons use clockwise outer rings and counter-clockwise holes
    area2 = sum(
      coords[i][0] * coords[i + 1][1] - coords[i + 1][0] * coords[i][1]
      for i in range(len(coords) - 1)
    )
    if area2 < 0:
      outers.append(coords)
    else:
      holes.append(coords)
  if not outers:
    # Fallback if ring winding is non-standard
    polys = [Polygon(h) for h in holes if Polygon(h).is_valid and Polygon(h).area > 0]
    if not polys:
      return None
    u = unary_union(polys)
    return u if isinstance(u, (Polygon, MultiPolygon)) else None
  if len(outers) == 1:
    p = Polygon(outers[0], holes)
    return p.buffer(0) if not p.is_valid else p
  outer_polys = [Polygon(o) for o in outers]
  assigned: list[list[list[tuple[float, float]]]] = [[] for _ in outer_polys]
  for h in holes:
    hp = Polygon(h)
    pt = hp.representative_point()
    best = None
    best_area = math.inf
    for idx, op in enumerate(outer_polys):
      if op.contains(pt) and op.area < best_area:
        best = idx
        best_area = op.area
    if best is not None:
      assigned[best].append(h)
  built = [Polygon(o, hs) for o, hs in zip(outers, assigned)]
  u = unary_union([b.buffer(0) if not b.is_valid else b for b in built])
  return u if isinstance(u, (Polygon, MultiPolygon)) else None


def title_name(raw: str) -> str:
  text = " ".join(raw.strip().split())
  if not text:
    return ""
  parts = text.split(" ")
  out: list[str] = []
  for idx, word in enumerate(parts):
    if word == "-":
      out.append("—")
      continue
    if word.upper() in DIRECTIONS and idx > 0:
      out.append(word.upper())
      continue
    w_low = word.lower()
    if idx > 0 and w_low in SMALL_WORDS:
      out.append(w_low)
      continue
    if w_low == "elbert's":
      out.append("Elbert's")
      continue
    if w_low == "alexander's":
      out.append("Alexander's")
      continue
    if w_low == "dalton's":
      out.append("Dalton's")
      continue
    out.append(word[:1].upper() + word[1:].lower())
  # Restore clean separator spacing and common local name casing
  result = " ".join(out).replace(" — ", " – ")
  result = result.replace("'S", "'s")
  result = (
    result.replace("Mill a Gulch", "Mill A Gulch")
    .replace("– the Cirque", "– The Cirque")
    .replace("Y-not", "Y-Not")
    .replace("# 4", "#4")
  )
  return result


def fetch_dem() -> np.ndarray:
  print("Fetching USGS 3DEP 10 m DEM in 2 horizontal strips...")
  strips = []
  half_n = DEM_SIZE // 2
  mid_y = SOUTH + (SPAN_M // 2)
  for y0, y1 in [(mid_y, NORTH), (SOUTH, mid_y)]:
    params = {
      "bbox": f"{WEST},{y0},{EAST},{y1}",
      "bboxSR": 26912,
      "size": f"{DEM_SIZE},{half_n}",
      "imageSR": 26912,
      "format": "tiff",
      "pixelType": "F32",
      "noData": -9999,
      "interpolation": "RSP_BilinearInterpolation",
      "f": "image",
    }
    raw = fetch_bytes(f"{URLS['dem_3dep']}?{urllib.parse.urlencode(params)}", timeout=120)
    img = Image.open(io.BytesIO(raw))
    arr = np.array(img, dtype=np.float32)
    assert arr.shape == (half_n, DEM_SIZE), f"Unexpected strip shape {arr.shape}"
    strips.append(arr)
    print(f"  strip y=[{y0},{y1}]: {len(raw)/1e6:.2f} MB, min={arr.min():.1f} m, max={arr.max():.1f} m")
  dem = np.vstack(strips)
  assert dem.shape == (DEM_SIZE, DEM_SIZE)
  assert np.isfinite(dem).all(), "DEM contains non-finite values"
  assert dem.min() > 1300 and dem.max() < 3650, f"Unexpected DEM range {dem.min()}..{dem.max()}"
  return dem


def build_relief_rgb(dem_10m: np.ndarray, slope_deg_10m: np.ndarray) -> Image.Image:
  """Create an Arctic winter-alpine shaded relief RGB image at TEX_SIZE x TEX_SIZE."""
  # Smooth resample 2280 -> 2048 for crisp shading without aliasing
  zoom = TEX_SIZE / DEM_SIZE
  z = ndimage.zoom(dem_10m, zoom, order=1)
  slp = ndimage.zoom(slope_deg_10m, zoom, order=1)
  step = SPAN_M / TEX_SIZE

  # Row 0 is north, so dy increases southward (dz/dy_north = -dy)
  dy, dx = np.gradient(z, step)
  normal = np.sqrt(1.0 + dx * dx + dy * dy)

  # Multi-directional alpine illumination: primary WNW + soft SW rim + zenith sky
  def shade_dir(az_deg: float, alt_deg: float) -> np.ndarray:
    az = math.radians(az_deg)
    alt = math.radians(alt_deg)
    lx = math.sin(az) * math.cos(alt)
    ly = -math.cos(az) * math.cos(alt)  # image y points south
    lz = math.sin(alt)
    # Surface normal in (east, south, up) is (-dx, -dy, 1) / normal
    return np.clip((-dx * lx - dy * ly + lz) / normal, 0.0, 1.0)

  primary = shade_dir(315.0, 42.0)   # classic cartographic NW
  west_fill = shade_dir(255.0, 32.0) # catch west-facing chutes & LCC north wall
  east_rim = shade_dir(45.0, 26.0)   # subtle cool bounce on deep east walls
  sky = 1.0 / normal                 # zenith openness

  light = 0.56 * primary + 0.24 * west_fill + 0.09 * east_rim + 0.11 * sky

  # Local topographic openness (incised canyon darkening, matching park-sound craft)
  ao = np.zeros_like(z, dtype=np.float32)
  for radius, weight in ((4, 0.28), (16, 0.36), (48, 0.36)):
    padded = np.pad(z, radius, mode="edge")
    avg = (
      padded[:-2 * radius, radius:-radius]
      + padded[2 * radius:, radius:-radius]
      + padded[radius:-radius, :-2 * radius]
      + padded[radius:-radius, 2 * radius:]
    ) * 0.25
    diff = np.clip((z - avg) / (radius * step), -0.45, 0.35)
    ao += diff * weight

  tone = np.clip(0.16 + 0.90 * light + 0.55 * ao, 0.0, 1.0)

  # Subtle elevation snowline brightening (granite/forested canyon floor vs high alpine snow)
  elev_t = np.clip((z - 1600.0) / 1700.0, 0.0, 1.0)
  # Steep rock faces (>=38 deg) shed snow and expose cooler slate-granite
  rock_t = np.clip((slp - 36.0) / 18.0, 0.0, 1.0)

  # Arctic alpine palette: slate-navy shadow -> cool glacier blue-gray -> crisp sunlit snow
  shadow = np.array([0.22, 0.28, 0.38], dtype=np.float32)
  mid = np.array([0.64, 0.70, 0.78], dtype=np.float32)
  snow = np.array([0.96, 0.97, 0.99], dtype=np.float32)
  rock = np.array([0.36, 0.40, 0.47], dtype=np.float32)

  rgb = np.empty((TEX_SIZE, TEX_SIZE, 3), dtype=np.float32)
  low_mask = tone < 0.55
  t_low = np.clip(tone / 0.55, 0.0, 1.0)[..., None]
  t_high = np.clip((tone - 0.55) / 0.45, 0.0, 1.0)[..., None]

  base = np.where(low_mask[..., None], shadow + (mid - shadow) * t_low, mid + (snow - mid) * t_high)
  # High elevation nudges slightly brighter and crisper white; deep canyons slightly cooler
  base = base * (0.90 + 0.12 * elev_t[..., None])
  # Steep granite cliffs keep crisp dark structure so chutes carve visibly through snow
  cliff_weight = (rock_t * 0.34)[..., None]
  rgb = base * (1.0 - cliff_weight) + (rock * (0.55 + 0.75 * light[..., None])) * cliff_weight
  rgb = np.clip(rgb * 255.0, 0, 255).astype(np.uint8)
  return Image.fromarray(rgb, mode="RGB")


def compute_slope_aspect(dem_10m: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
  # Row 0 is north, col 0 is west
  dz_dsouth, dz_deast = np.gradient(dem_10m, DEM_RES_M)
  dz_dnorth = -dz_dsouth
  slope_rad = np.arctan(np.hypot(dz_deast, dz_dnorth))
  slope_deg = np.degrees(slope_rad).astype(np.float32)
  # Downslope direction vector (steepest descent points toward -grad(z))
  gx = -dz_deast
  gy = -dz_dnorth
  # Compass bearing clockwise from North (0=N, 90=E, 180=S, 270=W)
  aspect_deg = (np.degrees(np.arctan2(gx, gy)) + 360.0) % 360.0
  assert np.isfinite(slope_deg).all()
  assert np.isfinite(aspect_deg).all()
  return slope_deg, aspect_deg.astype(np.float32)


def sample_dem_point(dem: np.ndarray, x: float, y: float) -> float:
  col = np.clip((x - WEST) / DEM_RES_M - 0.5, 0.0, DEM_SIZE - 1.001)
  row = np.clip((NORTH - y) / DEM_RES_M - 0.5, 0.0, DEM_SIZE - 1.001)
  c0, r0 = int(col), int(row)
  dc, dr = col - c0, row - r0
  v = (
    dem[r0, c0] * (1 - dc) * (1 - dr)
    + dem[r0, c0 + 1] * dc * (1 - dr)
    + dem[r0 + 1, c0] * (1 - dc) * dr
    + dem[r0 + 1, c0 + 1] * dc * dr
  )
  return float(v)


def polygon_to_local_rings(poly: Polygon | MultiPolygon, simplify_m: float = 12.0) -> list[list[list[int]]]:
  def extract(geom: Polygon | MultiPolygon, min_area: float) -> list[list[list[int]]]:
    geoms = list(geom.geoms) if isinstance(geom, MultiPolygon) else [geom]
    out: list[list[list[int]]] = []
    for g in geoms:
      if g.is_empty or g.area < min_area:
        continue
      coords = [[int(round(x - WEST)), int(round(y - SOUTH))] for x, y in g.exterior.coords]
      dedup = [coords[0]]
      for pt in coords[1:]:
        if pt != dedup[-1]:
          dedup.append(pt)
      if len(dedup) >= 4:
        if dedup[0] != dedup[-1]:
          dedup.append(dedup[0])
        out.append(dedup)
    return out

  rings = extract(poly.simplify(simplify_m, preserve_topology=True), 100.0)
  if not rings:
    rings = extract(poly.simplify(2.0, preserve_topology=True), 10.0)
  if not rings:
    rings = extract(poly, 0.0)
  return rings


def rasterize_polygon_mask(poly: Polygon | MultiPolygon, res: int = DEM_RES_M) -> tuple[np.ndarray, int, int]:
  """Rasterize polygon at DEM resolution inside its tight pixel bbox."""
  minx, miny, maxx, maxy = poly.bounds
  c0 = max(0, int(math.floor((minx - WEST) / res)))
  c1 = min(DEM_SIZE - 1, int(math.ceil((maxx - WEST) / res)))
  r0 = max(0, int(math.floor((NORTH - maxy) / res)))
  r1 = min(DEM_SIZE - 1, int(math.ceil((NORTH - miny) / res)))
  w = max(1, c1 - c0 + 1)
  h = max(1, r1 - r0 + 1)
  img = Image.new("L", (w, h), 0)
  draw = ImageDraw.Draw(img)
  geoms = list(poly.geoms) if isinstance(poly, MultiPolygon) else [poly]
  for g in geoms:
    ext = [((x - WEST) / res - c0, (NORTH - y) / res - r0) for x, y in g.exterior.coords]
    if len(ext) >= 3:
      draw.polygon(ext, fill=1)
    for interior in g.interiors:
      hole = [((x - WEST) / res - c0, (NORTH - y) / res - r0) for x, y in interior.coords]
      if len(hole) >= 3:
        draw.polygon(hole, fill=0)
  mask = np.array(img, dtype=bool)
  return mask, r0, c0


def steepest_descent_path(
  dem_smooth: np.ndarray,
  dem_raw: np.ndarray,
  mask: np.ndarray,
  r0: int,
  c0: int,
) -> tuple[list[list[float]], float, float]:
  """Compute an interior downhill centerline from highest to lowest cell using Dijkstra."""
  h, w = mask.shape
  sub = dem_smooth[r0 : r0 + h, c0 : c0 + w]
  ys, xs = np.where(mask)
  if len(ys) == 0:
    return [], 0.0, 0.0
  elevs = sub[ys, xs]
  top_idx = int(np.argmax(elevs))
  bot_idx = int(np.argmin(elevs))
  start = (int(ys[top_idx]), int(xs[top_idx]))
  goal = (int(ys[bot_idx]), int(xs[bot_idx]))
  if start == goal:
    gx = WEST + (c0 + start[1] + 0.5) * DEM_RES_M
    gy = NORTH - (r0 + start[0] + 0.5) * DEM_RES_M
    gz = float(dem_raw[r0 + start[0], c0 + start[1]])
    return [[round(gx - WEST, 1), round(gy - SOUTH, 1), round(gz, 1)]], 0.0, 0.0

  # Fast Dijkstra favoring steep downhill descent and strongly penalizing uphill climbs
  # (so paths never get trapped in minor flat spots or bumps inside the polygon).
  dist = np.full((h, w), np.inf, dtype=np.float64)
  parent = np.full((h, w), -1, dtype=np.int32)
  dist[start] = 0.0
  pq: list[tuple[float, int, int]] = [(0.0, start[0], start[1])]
  neighbors = (
    (-1, 0, DEM_RES_M), (1, 0, DEM_RES_M), (0, -1, DEM_RES_M), (0, 1, DEM_RES_M),
    (-1, -1, DEM_RES_M * 1.41421356), (-1, 1, DEM_RES_M * 1.41421356),
    (1, -1, DEM_RES_M * 1.41421356), (1, 1, DEM_RES_M * 1.41421356),
  )
  goal_r, goal_c = goal
  while pq:
    d, r, c = heapq.heappop(pq)
    if d > dist[r, c]:
      continue
    if r == goal_r and c == goal_c:
      break
    zr = float(sub[r, c])
    for dr, dc, step_m in neighbors:
      nr, nc = r + dr, c + dc
      if 0 <= nr < h and 0 <= nc < w and mask[nr, nc]:
        zn = float(sub[nr, nc])
        drop = zr - zn
        if drop >= 0:
          # Steeper descent yields lower cost per meter
          slope_ratio = drop / step_m
          cost = step_m / (0.35 + slope_ratio * 2.2)
        else:
          # Strong penalty for climbing out of small depressions
          cost = step_m * 3.5 + (-drop) * 18.0
        nd = d + cost
        if nd < dist[nr, nc]:
          dist[nr, nc] = nd
          parent[nr, nc] = r * w + c
          heapq.heappush(pq, (nd, nr, nc))

  if not np.isfinite(dist[goal]):
    # Disconnected multi-part polygon fallback: straight line between top and bottom
    pts_rc = [start, goal]
  else:
    pts_rc = []
    cur = goal_r * w + goal_c
    while cur >= 0:
      pts_rc.append((cur // w, cur % w))
      cur = int(parent[cur // w, cur % w])
    pts_rc.reverse()

  # Convert to world-local meters and raw 10 m DEM elevations
  full_pts: list[tuple[float, float, float]] = []
  for r, c in pts_rc:
    px = WEST + (c0 + c + 0.5) * DEM_RES_M - WEST
    py = NORTH - (r0 + r + 0.5) * DEM_RES_M - SOUTH
    pz = float(dem_raw[r0 + r, c0 + c])
    full_pts.append((px, py, pz))

  # Compute total horizontal and slope length along the unsmoothed centerline
  horiz_m = 0.0
  slope_len_m = 0.0
  for i in range(1, len(full_pts)):
    dh = math.hypot(full_pts[i][0] - full_pts[i - 1][0], full_pts[i][1] - full_pts[i - 1][1])
    dv = full_pts[i][2] - full_pts[i - 1][2]
    horiz_m += dh
    slope_len_m += math.hypot(dh, dv)

  # Subsample cleanly to at most 36 evenly spaced points, keeping exact start & end
  target = min(len(full_pts), max(12, min(36, int(round(horiz_m / 60.0)) + 2)))
  if len(full_pts) <= target:
    chosen = full_pts
  else:
    idxs = [int(round(i * (len(full_pts) - 1) / (target - 1))) for i in range(target)]
    chosen = [full_pts[i] for i in idxs]

  return (
    [[round(p[0], 1), round(p[1], 1), round(p[2], 1)] for p in chosen],
    horiz_m,
    slope_len_m,
  )


def clip_linestring_to_box(geom: LineString | MultiLineString, bbox_geom: Polygon, simplify_m: float = 8.0) -> list[list[list[int]]]:
  clipped = geom.intersection(bbox_geom)
  if clipped.is_empty:
    return []
  merged = linemerge(clipped) if isinstance(clipped, MultiLineString) else clipped
  parts = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
  out: list[list[list[int]]] = []
  for part in parts:
    if not isinstance(part, LineString) or part.length < 15:
      continue
    s = part.simplify(simplify_m, preserve_topology=True)
    coords = [[int(round(x - WEST)), int(round(y - SOUTH))] for x, y in s.coords]
    if len(coords) >= 2:
      out.append(coords)
  return out


def fetch_roads(bbox_geom: Polygon) -> tuple[dict[str, list[list[list[int]]]], LineString | MultiLineString, LineString | MultiLineString]:
  print("Fetching UGRC SR-210 and SR-190 road centerlines...")
  data = fetch_json(
    f"{URLS['roads_ugrc']}/query",
    {
      "where": "DOT_RTNAME IN ('0210P','0190P')",
      "geometry": f"{WEST},{SOUTH},{EAST},{NORTH}",
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "FULLNAME,DOT_RTNAME,DOT_HWYNAM,CARTOCODE",
      "returnGeometry": "true",
      "f": "json",
    },
  )
  sr210_lines: list[LineString] = []
  sr190_lines: list[LineString] = []
  for feat in data.get("features", []):
    rt = feat["attributes"].get("DOT_RTNAME")
    for path in feat.get("geometry", {}).get("paths", []):
      if len(path) >= 2:
        ls = LineString([(p[0], p[1]) for p in path])
        if rt == "0210P":
          sr210_lines.append(ls)
        elif rt == "0190P":
          sr190_lines.append(ls)
  sr210_union = unary_union(sr210_lines)
  sr190_union = unary_union(sr190_lines)
  assert not sr210_union.is_empty and not sr190_union.is_empty
  print(f"  SR-210 segments: {len(sr210_lines)}, SR-190 segments: {len(sr190_lines)}")
  return (
    {
      "SR-210": clip_linestring_to_box(sr210_union, bbox_geom, simplify_m=8.0),
      "SR-190": clip_linestring_to_box(sr190_union, bbox_geom, simplify_m=8.0),
    },
    sr210_union,
    sr190_union,
  )


def fetch_udot_layers(bbox_geom: Polygon) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
  print("Fetching UDOT Slide Zones and No Parking Zones...")
  pts_data = fetch_json(
    f"{URLS['udot_slide_zones']}/query",
    {
      "where": "1=1",
      "outSR": 26912,
      "outFields": "Name",
      "returnGeometry": "true",
      "f": "json",
    },
  )
  slide_zones = []
  for feat in pts_data.get("features", []):
    nm = " ".join((feat["attributes"].get("Name") or "").replace("\xa0", " ").split())
    g = feat.get("geometry") or {}
    x, y = float(g["x"]), float(g["y"])
    if WEST <= x <= EAST and SOUTH <= y <= NORTH:
      slide_zones.append({"name": nm, "x": round(x - WEST, 1), "y": round(y - SOUTH, 1), "utm_x": x, "utm_y": y})

  lines_data = fetch_json(
    f"{URLS['udot_no_parking']}/query",
    {
      "where": "1=1",
      "outSR": 26912,
      "outFields": "Name",
      "returnGeometry": "true",
      "f": "json",
    },
  )
  no_parking = []
  for feat in lines_data.get("features", []):
    nm = " ".join((feat["attributes"].get("Name") or "").replace("\xa0", " ").split())
    paths = feat.get("geometry", {}).get("paths", [])
    if not paths:
      continue
    ml = unary_union([LineString([(p[0], p[1]) for p in path]) for path in paths if len(path) >= 2])
    clipped = clip_linestring_to_box(ml, bbox_geom, simplify_m=4.0)
    if clipped:
      no_parking.append({"name": nm, "lines": clipped})
  print(f"  Slide zones: {len(slide_zones)}, No parking zones: {len(no_parking)}")
  return slide_zones, no_parking


def fetch_resorts(bbox_geom: Polygon) -> list[dict[str, Any]]:
  print("Fetching UGRC ski resort boundaries...")
  data = fetch_json(
    f"{URLS['ski_areas_ugrc']}/query",
    {
      "where": "NAME IN ('Alta Ski Area','Snowbird Ski and Summer Resort','Solitude Mountain Resort','Brighton Ski Resort')",
      "outSR": 26912,
      "outFields": "NAME",
      "returnGeometry": "true",
      "f": "json",
    },
  )
  short_names = {
    "Alta Ski Area": "Alta",
    "Snowbird Ski and Summer Resort": "Snowbird",
    "Solitude Mountain Resort": "Solitude",
    "Brighton Ski Resort": "Brighton",
  }
  resorts = []
  for feat in data.get("features", []):
    raw_name = feat["attributes"]["NAME"]
    poly = arcgis_poly_to_shapely(feat["geometry"])
    if not poly:
      continue
    poly = poly.intersection(bbox_geom)
    rep = poly.representative_point()
    resorts.append({
      "name": short_names.get(raw_name, raw_name),
      "full_name": raw_name,
      "label": [round(rep.x - WEST, 1), round(rep.y - SOUTH, 1)],
      "rings": polygon_to_local_rings(poly, simplify_m=20.0),
    })
  print(f"  Resorts: {[r['name'] for r in resorts]}")
  return resorts


def fetch_peaks(dem_10m: np.ndarray) -> list[dict[str, Any]]:
  print("Fetching UGRC GNIS summits...")
  data = fetch_json(
    f"{URLS['gnis_ugrc']}/query",
    {
      "where": "TYPE='Summit'",
      "geometry": f"{WEST},{SOUTH},{EAST},{NORTH}",
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "NAME,ELEVATION,ELEVATION_METERS",
      "returnGeometry": "true",
      "f": "json",
    },
  )
  by_name: dict[str, list[dict[str, Any]]] = {}
  for feat in data.get("features", []):
    a = feat["attributes"]
    g = feat["geometry"]
    by_name.setdefault(a["NAME"], []).append({
      "name": a["NAME"],
      "x": float(g["x"]),
      "y": float(g["y"]),
      "gnis_ft": a.get("ELEVATION"),
      "gnis_m": a.get("ELEVATION_METERS"),
    })

  peaks = []
  for gnis_name, display_name, area_note in CURATED_PEAKS:
    matches = by_name.get(gnis_name, [])
    if not matches:
      continue
    # Disambiguate Twin Peaks: keep the western Broad Fork Twin Peaks (x ~ 438988)
    if gnis_name == "Twin Peaks":
      matches.sort(key=lambda m: m["x"])
      chosen = matches[0]
    else:
      chosen = matches[0]
    x, y = chosen["x"], chosen["y"]
    if not (WEST <= x <= EAST and SOUTH <= y <= NORTH):
      continue
    dem_m = sample_dem_point(dem_10m, x, y)
    peaks.append({
      "name": display_name,
      "gnis_name": gnis_name,
      "area": area_note,
      "x": round(x - WEST, 1),
      "y": round(y - SOUTH, 1),
      "elev_m": round(dem_m, 1),
      "gnis_ft": chosen["gnis_ft"],
    })
  print(f"  Verified peaks: {len(peaks)}")
  return peaks


def fetch_avalanche_polygons(bbox_geom: Polygon) -> tuple[list[dict[str, Any]], int]:
  print("Fetching Utah DNR Updated_Avalanche_Paths...")
  data = fetch_json(
    f"{URLS['avalanche_paths']}/query",
    {
      "where": "1=1",
      "outSR": 26912,
      "outFields": "*",
      "returnGeometry": "true",
      "resultRecordCount": 1000,
      "f": "json",
    },
  )
  kept = []
  excluded_outside = 0
  for feat in data.get("features", []):
    attrs = feat["attributes"]
    poly = arcgis_poly_to_shapely(feat["geometry"])
    if not poly or poly.is_empty:
      continue
    if not bbox_geom.contains(poly):
      # Exclude the southern Provo Canyon cluster outside Central Wasatch bounds
      if not bbox_geom.intersects(poly):
        excluded_outside += 1
        continue
      poly = poly.intersection(bbox_geom)
      if poly.is_empty or poly.area < 100:
        excluded_outside += 1
        continue
    kept.append({"attrs": attrs, "geom": poly})
  print(f"  Kept {len(kept)} Central Wasatch polygons, excluded {excluded_outside} outside bounds (Provo Canyon)")
  return kept, excluded_outside


def main() -> None:
  OUT_DIR.mkdir(parents=True, exist_ok=True)
  bbox_geom = box(WEST, SOUTH, EAST, NORTH)

  dem_10m = fetch_dem()
  slope_deg_10m, aspect_deg_10m = compute_slope_aspect(dem_10m)
  dem_smooth = ndimage.gaussian_filter(dem_10m, sigma=1.4)

  sr_roads, sr210_geom, sr190_geom = fetch_roads(bbox_geom)
  slide_zones, no_parking = fetch_udot_layers(bbox_geom)
  resorts = fetch_resorts(bbox_geom)
  peaks = fetch_peaks(dem_10m)
  raw_paths, excluded_count = fetch_avalanche_polygons(bbox_geom)

  # Build road buffers for highway intersection checks
  sr210_buf = sr210_geom.buffer(HIGHWAY_BUFFER_M)
  sr190_buf = sr190_geom.buffer(HIGHWAY_BUFFER_M)

  print("Computing deterministic DEM metrics and steepest-descent paths...")
  records: list[dict[str, Any]] = []
  dist_stats = {"sr210_0m": 0, "sr210_30m": 0, "sr190_0m": 0, "sr190_30m": 0}
  # Also count unnamed/named polygons
  for rec in raw_paths:
    attrs = rec["attrs"]
    poly: Polygon | MultiPolygon = rec["geom"]
    mask, r0, c0 = rasterize_polygon_mask(poly, DEM_RES_M)
    if mask.sum() == 0:
      continue
    h, w = mask.shape
    sub_z = dem_10m[r0 : r0 + h, c0 : c0 + w][mask]
    sub_s = slope_deg_10m[r0 : r0 + h, c0 : c0 + w][mask]
    sub_a = aspect_deg_10m[r0 : r0 + h, c0 : c0 + w][mask]

    top_m = float(np.max(sub_z))
    bot_m = float(np.min(sub_z))
    drop_m = max(0.0, top_m - bot_m)
    assert 1300.0 <= bot_m <= top_m <= 3650.0, f"Bad elev range {bot_m}..{top_m}"

    # Upper third by elevation defines the starting zone
    sz_thresh = bot_m + (2.0 / 3.0) * drop_m
    sz_mask = sub_z >= sz_thresh
    if sz_mask.sum() < 3:
      sz_mask = np.ones_like(sub_z, dtype=bool)
    sz_slopes = sub_s[sz_mask]
    sz_aspects_rad = np.radians(sub_a[sz_mask])

    start_slope_mean = float(np.mean(sz_slopes))
    start_slope_p90 = float(np.percentile(sz_slopes, 90))
    overall_slope_mean = float(np.mean(sub_s))
    assert np.isfinite(start_slope_mean) and np.isfinite(start_slope_p90)

    # Circular mean of starting-zone downslope aspect
    sin_m = float(np.mean(np.sin(sz_aspects_rad)))
    cos_m = float(np.mean(np.cos(sz_aspects_rad)))
    aspect_deg = (math.degrees(math.atan2(sin_m, cos_m)) + 360.0) % 360.0
    aspect_cardinal = COMPASS_8[int(((aspect_deg + 22.5) % 360.0) // 45.0)]

    centerline, horiz_m, slope_len_m = steepest_descent_path(dem_smooth, dem_10m, mask, r0, c0)
    alpha_deg = math.degrees(math.atan2(drop_m, max(horiz_m, 1.0)))

    d210 = float(poly.distance(sr210_geom))
    d190 = float(poly.distance(sr190_geom))
    if d210 == 0:
      dist_stats["sr210_0m"] += 1
    if d210 <= HIGHWAY_BUFFER_M:
      dist_stats["sr210_30m"] += 1
    if d190 == 0:
      dist_stats["sr190_0m"] += 1
    if d190 <= HIGHWAY_BUFFER_M:
      dist_stats["sr190_30m"] += 1

    hits_210 = bool(poly.intersects(sr210_buf))
    hits_190 = bool(poly.intersects(sr190_buf))
    if hits_210 and not hits_190:
      highway = "SR-210"
      canyon = "Little Cottonwood"
    elif hits_190 and not hits_210:
      highway = "SR-190"
      canyon = "Big Cottonwood"
    elif hits_210 and hits_190:
      highway = "SR-210" if d210 <= d190 else "SR-190"
      canyon = "Little Cottonwood" if d210 <= d190 else "Big Cottonwood"
    else:
      highway = None
      # Assign canyon deterministically by nearest major highway corridor
      canyon = "Little Cottonwood" if d210 <= d190 else "Big Cottonwood"

    # Cross-reference nearest UDOT slide zone marker within 250 m of polygon
    best_zone = None
    best_zd = 250.0
    for sz in slide_zones:
      zd = float(poly.distance(Point(sz["utm_x"], sz["utm_y"])))
      if zd < best_zd and "parking" not in sz["name"].lower():
        best_zd = zd
        best_zone = sz["name"]

    raw_name = (attrs.get("name") or "").strip()
    clean_name = title_name(raw_name)
    size_raw = (attrs.get("size_of_slidepath") or "").strip()
    ret_raw = (attrs.get("return_interval") or "").strip()

    rep = poly.representative_point()
    records.append({
      "source_xid": int(attrs.get("xid") or 0),
      "source_name": clean_name or None,
      "named": bool(clean_name),
      "canyon": canyon,
      "highway": highway,
      "dist_hw_m": round(min(d210, d190), 0),
      "top_m": round(top_m, 1),
      "bottom_m": round(bot_m, 1),
      "drop_m": round(drop_m, 1),
      "top_ft": int(round(top_m * M_TO_FT)),
      "bottom_ft": int(round(bot_m * M_TO_FT)),
      "drop_ft": int(round(drop_m * M_TO_FT)),
      "horiz_m": round(horiz_m, 0),
      "slope_len_m": round(slope_len_m, 0),
      "area_ha": round(poly.area / 10000.0, 2),
      "area_m2": float(poly.area),
      "start_slope_mean": round(start_slope_mean, 1),
      "start_slope_p90": round(start_slope_p90, 1),
      "overall_slope_mean": round(overall_slope_mean, 1),
      "alpha_deg": round(alpha_deg, 1),
      "aspect_deg": round(aspect_deg, 1),
      "aspect": aspect_cardinal,
      "size_class": title_name(size_raw) if size_raw else None,
      "return_interval": title_name(ret_raw) if ret_raw else None,
      "udot_zone": best_zone,
      "label": [round(rep.x - WEST, 1), round(rep.y - SOUTH, 1)],
      "rings": polygon_to_local_rings(poly, simplify_m=10.0),
      "centerline": centerline,
      "_poly": poly,
    })

  # Sort deterministically: highway-hitting named paths first, then descending vertical drop
  records.sort(
    key=lambda r: (
      0 if r["highway"] else 1,
      0 if r["named"] else 1,
      r["canyon"],
      -r["drop_m"],
      r["source_xid"],
    )
  )

  # Assign stable IDs 1..N and clean display names
  for idx, r in enumerate(records, start=1):
    r["id"] = idx
    code = "LCC" if r["canyon"] == "Little Cottonwood" else "BCC"
    r["name"] = r["source_name"] if r["source_name"] else f"Unnamed path {code}-{idx}"

  print(f"  Highway intersections: {dist_stats}")
  print(f"  Total paths: {len(records)} | LCC: {sum(r['canyon']=='Little Cottonwood' for r in records)} | BCC: {sum(r['canyon']=='Big Cottonwood' for r in records)}")
  print(f"  Hits SR-210: {sum(r['highway']=='SR-210' for r in records)} | Hits SR-190: {sum(r['highway']=='SR-190' for r in records)}")
  print(f"  Named: {sum(r['named'] for r in records)} | With DNR size_class: {sum(bool(r['size_class']) for r in records)}")

  # 1) Build terrain-mesh.bin (gzipped uint16 elevations, 30 m grid, row 0 = north)
  # Sample exact 10 m DEM at 30 m intervals (every 3rd cell + bilinear endpoint coverage)
  ys_m = np.linspace(NORTH, SOUTH, MESH_SIZE)
  xs_m = np.linspace(WEST, EAST, MESH_SIZE)
  rows_f = np.clip((NORTH - ys_m) / DEM_RES_M - 0.5, 0.0, DEM_SIZE - 1.0001)
  cols_f = np.clip((xs_m - WEST) / DEM_RES_M - 0.5, 0.0, DEM_SIZE - 1.0001)
  r_grid, c_grid = np.meshgrid(rows_f, cols_f, indexing="ij")
  mesh_dem = ndimage.map_coordinates(dem_10m, [r_grid, c_grid], order=1, mode="nearest")
  mesh_u16 = np.rint(mesh_dem).astype("<u2")
  assert mesh_u16.shape == (MESH_SIZE, MESH_SIZE)
  assert mesh_u16.min() > 1300 and mesh_u16.max() < 3650
  mesh_path = OUT_DIR / "terrain-mesh.bin"
  mesh_bytes = gzip.compress(mesh_u16.tobytes(), compresslevel=9, mtime=0)
  mesh_path.write_bytes(mesh_bytes)
  print(f"Wrote {mesh_path.name}: {len(mesh_bytes)/1024:.1f} KB ({MESH_SIZE}x{MESH_SIZE})")

  # 2) Build relief-shade.webp (2048 x 2048 Arctic winter-alpine shaded relief)
  relief_img = build_relief_rgb(dem_10m, slope_deg_10m)
  relief_path = OUT_DIR / "relief-shade.webp"
  relief_img.save(relief_path, format="WEBP", quality=86, method=6)
  print(f"Wrote {relief_path.name}: {relief_path.stat().st_size/1024:.1f} KB")

  # 3) Build slope-deg.png (2048 x 2048 lossless single-channel uint8: integer degrees 0..90)
  slope_tex = ndimage.zoom(slope_deg_10m, TEX_SIZE / DEM_SIZE, order=1)
  slope_u8 = np.clip(np.rint(slope_tex), 0, 90).astype(np.uint8)
  slope_path = OUT_DIR / "slope-deg.png"
  Image.fromarray(slope_u8, mode="L").save(slope_path, format="PNG", optimize=True)
  print(f"Wrote {slope_path.name}: {slope_path.stat().st_size/1024:.1f} KB")

  # 4) Build paths-id.png (2048 x 2048 lossless RGB PNG: R=id_lo, G=id_hi, B=overlap_depth)
  # Draw largest-area polygons first so smaller overlapping polygons sit on top.
  id_grid = np.zeros((TEX_SIZE, TEX_SIZE), dtype=np.uint16)
  overlap_grid = np.zeros((TEX_SIZE, TEX_SIZE), dtype=np.uint8)
  draw_order = sorted(records, key=lambda r: -r["area_m2"])
  scale_tex = TEX_SIZE / SPAN_M
  for r in draw_order:
    poly = r["_poly"]
    minx, miny, maxx, maxy = poly.bounds
    c0 = max(0, int(math.floor((minx - WEST) * scale_tex)))
    c1 = min(TEX_SIZE - 1, int(math.ceil((maxx - WEST) * scale_tex)))
    r0 = max(0, int(math.floor((NORTH - maxy) * scale_tex)))
    r1 = min(TEX_SIZE - 1, int(math.ceil((NORTH - miny) * scale_tex)))
    bw, bh = max(1, c1 - c0 + 1), max(1, r1 - r0 + 1)
    tile = Image.new("L", (bw, bh), 0)
    tdraw = ImageDraw.Draw(tile)
    geoms = list(poly.geoms) if isinstance(poly, MultiPolygon) else [poly]
    for g in geoms:
      ext = [((x - WEST) * scale_tex - c0, (NORTH - y) * scale_tex - r0) for x, y in g.exterior.coords]
      if len(ext) >= 3:
        tdraw.polygon(ext, fill=1)
      for interior in g.interiors:
        hole = [((x - WEST) * scale_tex - c0, (NORTH - y) * scale_tex - r0) for x, y in interior.coords]
        if len(hole) >= 3:
          tdraw.polygon(hole, fill=0)
    pmask = np.array(tile, dtype=bool)
    id_slice = id_grid[r0 : r0 + bh, c0 : c0 + bw]
    ov_slice = overlap_grid[r0 : r0 + bh, c0 : c0 + bw]
    id_slice[pmask] = r["id"]
    ov_slice[pmask] = np.minimum(255, ov_slice[pmask].astype(np.uint16) + 1).astype(np.uint8)

  rgb_id = np.stack(
    [
      (id_grid & 0xFF).astype(np.uint8),
      ((id_grid >> 8) & 0xFF).astype(np.uint8),
      np.minimum(255, overlap_grid.astype(np.uint16) * 51).astype(np.uint8),
    ],
    axis=-1,
  )
  id_path = OUT_DIR / "paths-id.png"
  Image.fromarray(rgb_id, mode="RGB").save(id_path, format="PNG", optimize=True)
  print(f"Wrote {id_path.name}: {id_path.stat().st_size/1024:.1f} KB")

  # Strip internal shapely geometry before serializing
  public_paths = []
  for r in records:
    p = {k: v for k, v in r.items() if k not in ("_poly", "area_m2")}
    # Sanity checks required by specification
    assert len(p["rings"]) > 0, f"Empty rings for path {p['id']}"
    assert len(p["centerline"]) >= 2, f"Short centerline for path {p['id']}"
    for ring in p["rings"]:
      for px, py in ring:
        assert 0 <= px <= SPAN_M and 0 <= py <= SPAN_M, f"Vertex out of bounds for path {p['id']}"
    for cx, cy, cz in p["centerline"]:
      assert 0 <= cx <= SPAN_M and 0 <= cy <= SPAN_M and 1300 <= cz <= 3650
    public_paths.append(p)

  paths_payload = {
    "meta": {
      "crs": CRS,
      "west": WEST,
      "south": SOUTH,
      "east": EAST,
      "north": NORTH,
      "spanM": SPAN_M,
      "meshSize": MESH_SIZE,
      "meshResM": MESH_RES_M,
      "texSize": TEX_SIZE,
      "demResM": DEM_RES_M,
      "elevMinM": int(mesh_u16.min()),
      "elevMaxM": int(mesh_u16.max()),
      "highwayBufferM": HIGHWAY_BUFFER_M,
      "count": len(public_paths),
    },
    "paths": public_paths,
  }
  paths_json = OUT_DIR / "paths.json"
  paths_json.write_text(json.dumps(paths_payload, separators=(",", ":")), encoding="utf-8")
  print(f"Wrote {paths_json.name}: {paths_json.stat().st_size/1024:.1f} KB")

  # Write context.json (strip utm coords from slide zones)
  public_zones = [{k: v for k, v in z.items() if k in ("name", "x", "y")} for z in slide_zones]
  context_payload = {
    "roads": sr_roads,
    "slideZones": public_zones,
    "noParking": no_parking,
    "resorts": resorts,
    "peaks": peaks,
  }
  context_json = OUT_DIR / "context.json"
  context_json.write_text(json.dumps(context_payload, separators=(",", ":")), encoding="utf-8")
  print(f"Wrote {context_json.name}: {context_json.stat().st_size/1024:.1f} KB")

  # Write sources.json manifest
  sources_payload = {
    "accessDate": dt.date.today().isoformat(),
    "crs": CRS,
    "boundsUtm12N": {"west": WEST, "south": SOUTH, "east": EAST, "north": NORTH},
    "grid": {
      "demResM": DEM_RES_M,
      "demPixels": DEM_SIZE,
      "meshResM": MESH_RES_M,
      "meshVertices": MESH_SIZE,
      "texturePixels": TEX_SIZE,
    },
    "counts": {
      "avalanchePathsCentralWasatch": len(public_paths),
      "avalanchePathsExcludedProvoCanyon": excluded_count,
      "namedPaths": sum(p["named"] for p in public_paths),
      "littleCottonwoodPaths": sum(p["canyon"] == "Little Cottonwood" for p in public_paths),
      "bigCottonwoodPaths": sum(p["canyon"] == "Big Cottonwood" for p in public_paths),
      "hitsSr210Within30m": sum(p["highway"] == "SR-210" for p in public_paths),
      "hitsSr190Within30m": sum(p["highway"] == "SR-190" for p in public_paths),
      "udotSlideZones": len(public_zones),
      "udotNoParkingZones": len(no_parking),
      "skiResorts": len(resorts),
      "gnisPeaks": len(peaks),
    },
    "highwayIntersectionStats": dist_stats,
    "sources": [
      {
        "name": "Utah DNR Updated Avalanche Paths",
        "url": URLS["avalanche_paths"],
        "notes": (
          "319 total polygons in EPSG:26912 across the Wasatch Front. "
          "Filtered to the 276 Central Wasatch polygons inside Little & Big Cottonwood bounds "
          "(matching the Salt Lake County / UGRC extent); 43 Provo Canyon polygons south of "
          "40.50 deg N are excluded. Original DNR name, size_of_slidepath, and return_interval "
          "attributes are preserved where populated."
        ),
      },
      {
        "name": "UDOT Avalanche Slide Paths and No Parking Zones",
        "url": "https://central.udot.utah.gov/central/rest/services/UDOT/Avalanche_Slide_Paths_and_No_Parking_Zones/MapServer",
        "notes": "Layer 0 (16 slide zone points) and Layer 1 (15 no-parking polylines) along SR-210 and SR-190.",
      },
      {
        "name": "USGS 3DEP Bare Earth DEM (1/3 arc-second)",
        "url": URLS["dem_3dep"],
        "notes": "Exported directly in EPSG:26912 at 10 m pixel spacing (2280 x 2280) for slope, aspect, hillshade, and path metrics; resampled to 30 m (761 x 761) for the browser terrain mesh.",
      },
      {
        "name": "UGRC Utah Roads (SR-210 and SR-190)",
        "url": URLS["roads_ugrc"],
        "notes": "State route centerlines filtered by DOT_RTNAME IN ('0210P','0190P'). Overpass API mirrors timed out or returned 502 during acquisition; UGRC statewide roads and GNIS provide authoritative Utah coverage.",
      },
      {
        "name": "UGRC Utah Ski Area Boundaries",
        "url": URLS["ski_areas_ugrc"],
        "notes": "Alta, Snowbird, Solitude, and Brighton resort boundaries.",
      },
      {
        "name": "UGRC Utah GNIS Place Names",
        "url": URLS["gnis_ugrc"],
        "notes": "Summit locations (TYPE='Summit'). GNIS spells Kessler Peak as 'Kesler Peak'; elevations in the scene are sampled from the 10 m 3DEP DEM.",
      },
    ],
    "knownOmissions": [
      "No snowshed polygon or tunnel vector was available from UGRC UtahRoads or reachable Overpass API mirrors; none were fabricated."
    ],
  }
  sources_json = OUT_DIR / "sources.json"
  sources_json.write_text(json.dumps(sources_payload, indent=2), encoding="utf-8")
  print(f"Wrote {sources_json.name}: {sources_json.stat().st_size/1024:.1f} KB")

  # Verify total & per-file sizes comfortably under 4 MB
  total = 0
  for p in sorted(OUT_DIR.iterdir()):
    if p.is_file() and p.name != "prepare.py":
      sz = p.stat().st_size
      total += sz
      assert sz < 4 * 1024 * 1024, f"{p.name} exceeds 4 MB ({sz} bytes)"
  print(f"ALL ASSERTIONS PASSED. Total generated asset size: {total/1024/1024:.2f} MB")


if __name__ == "__main__":
  try:
    main()
  except Exception as exc:
    print(f"ERROR: {exc}", file=sys.stderr)
    raise
