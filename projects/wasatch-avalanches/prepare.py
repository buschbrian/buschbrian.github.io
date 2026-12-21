"""Build compact browser assets for the Central Wasatch avalanche scene.

Reproducible pipeline using public authoritative services (no local cache or
raw GeoTIFFs committed). Requires: numpy, scipy, pillow, shapely, pyproj.

Run with a Python environment that has those packages, for example:
  python3 projects/wasatch-avalanches/prepare.py

This writes buildings.json with plain boxes. Run roofs.py afterward to put the
lidar roofs back.
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import heapq
import io
import json
import math
import pathlib
import sys
import time
import urllib.parse
import urllib.request
from typing import Any

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import linemerge, substring, unary_union

OUT_DIR = pathlib.Path(__file__).resolve().parent
USER_AGENT = "buschbrian-wasatch-avalanches/1.0 (https://buschbrian.github.io)"

# UTM Zone 12N (EPSG:26912) bounding box covering Little & Big Cottonwood Canyons,
# Mount Olympus, Lone Peak, Twin Peaks, Gobblers Knob, and Brighton/Alta crests.
CRS = "EPSG:26912"
WEST, SOUTH, EAST, NORTH = 432600, 4484200, 455400, 4507000
SPAN_M = EAST - WEST  # 22,800 m square
assert NORTH - SOUTH == SPAN_M

# Everything starts from the 1 m 3DEP lidar surface, area-averaged to three grids:
DEM_RES_M = 5  # analysis grid: slope, aspect, sky view, path statistics, centerlines
DEM_SIZE = SPAN_M // DEM_RES_M  # 4560 x 4560
SURFACE_RES_M = 3  # browser textures: relief, normals, slope, path outlines
SURFACE_SIZE = SPAN_M // SURFACE_RES_M  # 7600 x 7600
ALBEDO_SIZE = SURFACE_SIZE // 2  # snow, forest and rock colors are smooth at 6 m
MESH_RES_M = 12
MESH_SIZE = SPAN_M // MESH_RES_M + 1  # 1901 x 1901 vertices
MESH_OFFSET_M = 1000.0  # mesh elevations stored as (z - 1000) * 20 in uint16, 5 cm steps
MESH_SCALE = 20.0
TEX_SIZE = SURFACE_SIZE  # path ID and signed edge-distance textures
EDGE_PX_SCALE = 8  # signed distance to a path outline: 128 + px * 8, inside above 128
EDGE_REACH_PX = 4  # outside pixels this close to a path carry its ID for outlines
LITE_FACTOR = 2  # "-lite" textures for GPUs whose texture limit is below SURFACE_SIZE
CANOPY_YEAR = 2025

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
  "watersheds_usgs": "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/6",
  "ski_areas_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "SkiAreaBoundaries/FeatureServer/0"
  ),
  "canopy_usfs": (
    "https://imagery.geoplatform.gov/iipp/rest/services/Vegetation/"
    "USFS_EDW_NLCD_TCC_CONUS/ImageServer"
  ),
  "gnis_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "UtahGNISPlaceNames/FeatureServer/0"
  ),
  "buildings_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "Buildings/FeatureServer/0"
  ),
  "buildings_osm": (
    "https://services6.arcgis.com/Do88DoK2xjTUCXd1/arcgis/rest/services/"
    "OSM_NA_Buildings/FeatureServer/0"
  ),
  "ski_lifts_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "UtahSkiLifts/FeatureServer/0"
  ),
  "lakes_ugrc": (
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
    "UtahLakesNHD/FeatureServer/0"
  ),
}

HIGHWAY_BUFFER_M = 30.0

# UGRC tags Guardsman Pass Road as SR-190. No mapped path crosses it and it closes at the
# winter gate, so the scene follows SR-190 around the Brighton loop instead.
SR190_EXCLUDED_ROADS = {"GUARDSMAN PASS RD"}
MILL_CREEK_ROAD = "Mill Creek Canyon Road"

# Canyons follow USGS watersheds, not the nearest highway. The two outlet units take the name
# of the side canyon that holds their mapped paths.
CANYON_BY_HUC12 = {
  "160202040202": "Little Cottonwood",
  "160202040201": "Big Cottonwood",
  "160202040301": "Mill Creek",
  "160202040205": "Neffs Canyon",
  "160202040302": "Parleys Canyon",
}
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


LIDAR_TILE_M = 2280  # 10 x 10 requests; larger ones time out at the service gateway
LIDAR_CACHE = pathlib.Path.home() / "GIS" / "wasatch-avalanches-lidar"


def fetch_lidar_tiles(cache: pathlib.Path = LIDAR_CACHE) -> list[pathlib.Path]:
  """Download the 1 m 3DEP surface once as 16 GeoTIFF-sized tiles; reuse them on later runs."""
  cache.mkdir(parents=True, exist_ok=True)
  n = SPAN_M // LIDAR_TILE_M
  paths = []
  for row in range(n):
    for col in range(n):
      x0 = WEST + col * LIDAR_TILE_M
      y1 = NORTH - row * LIDAR_TILE_M
      p = cache / f"dem1m_r{row}c{col}.tif"
      paths.append(p)
      if p.exists() and p.stat().st_size > 1_000_000:
        continue
      params = {
        "bbox": f"{x0},{y1 - LIDAR_TILE_M},{x0 + LIDAR_TILE_M},{y1}",
        "bboxSR": 26912,
        "imageSR": 26912,
        "size": f"{LIDAR_TILE_M},{LIDAR_TILE_M}",
        "format": "tiff",
        "pixelType": "F32",
        "compression": "LZ77",
        "noData": -9999,
        "interpolation": "RSP_BilinearInterpolation",
        "f": "image",
      }
      url = f"{URLS['dem_3dep']}?{urllib.parse.urlencode(params)}"
      for attempt in range(4):
        try:
          raw = fetch_bytes(url, timeout=300)
          break
        except Exception as exc:
          if attempt == 3:
            raise
          print(f"  lidar tile r{row}c{col}: {exc}; retrying")
          time.sleep(5 * (attempt + 1))
      tmp = p.with_suffix(".part")
      tmp.write_bytes(raw)
      tmp.rename(p)
      print(f"  lidar tile r{row}c{col}: {len(raw)/1e6:.1f} MB")
  return paths


def load_lidar_dem(res_m: int, cache: pathlib.Path = LIDAR_CACHE) -> np.ndarray:
  """Area-average the cached 1 m tiles to res_m cells, row 0 = north."""
  assert LIDAR_TILE_M % res_m == 0
  paths = fetch_lidar_tiles(cache)
  n = SPAN_M // LIDAR_TILE_M
  k = LIDAR_TILE_M // res_m
  out = np.zeros((n * k, n * k), dtype=np.float32)
  for idx, p in enumerate(paths):
    row, col = divmod(idx, n)
    a = np.array(Image.open(p), dtype=np.float32)
    assert a.shape == (LIDAR_TILE_M, LIDAR_TILE_M), f"{p.name}: {a.shape}"
    assert (a > 1000).all(), f"{p.name} has nodata cells"
    out[row * k : (row + 1) * k, col * k : (col + 1) * k] = a.reshape(k, res_m, k, res_m).mean(axis=(1, 3))
  assert 1300 < out.min() and out.max() < 3600, f"Unexpected DEM range {out.min()}..{out.max()}"
  return out


def fetch_canopy() -> np.ndarray:
  """USFS NLCD tree canopy cover (percent) on the 30 m mesh grid, row 0 = north."""
  print(f"Fetching USFS NLCD tree canopy cover {CANOPY_YEAR}...")
  query = fetch_json(
    f"{URLS['canopy_usfs']}/query",
    {
      "where": f"beginyear = {CANOPY_YEAR}",
      "outFields": "objectid,name,beginyear",
      "returnGeometry": "false",
      "f": "json",
    },
  )
  ids = [f["attributes"]["objectid"] for f in query.get("features", [])]
  assert len(ids) == 1, f"Expected one canopy raster for {CANOPY_YEAR}, got {ids}"
  size = SPAN_M // MESH_RES_M
  params = {
    "bbox": f"{WEST},{SOUTH},{EAST},{NORTH}",
    "bboxSR": 26912,
    "imageSR": 26912,
    "size": f"{size},{size}",
    "format": "tiff",
    "pixelType": "U8",
    "interpolation": "RSP_NearestNeighbor",
    "mosaicRule": json.dumps({"mosaicMethod": "esriMosaicLockRaster", "lockRasterIds": ids}),
    "f": "image",
  }
  raw = fetch_bytes(f"{URLS['canopy_usfs']}/exportImage?{urllib.parse.urlencode(params)}", timeout=120)
  arr = np.array(Image.open(io.BytesIO(raw)), dtype=np.float32)
  assert arr.shape == (size, size), f"Unexpected canopy shape {arr.shape}"
  # 254 = outside the processing area, 255 = background
  arr[arr > 100] = 0.0
  print(f"  canopy {size}x{size}: mean {arr.mean():.1f}%, max {arr.max():.0f}%")
  return arr


def compute_sky_view(dem_5m: np.ndarray) -> np.ndarray:
  """Sky-view factor from horizon angles in 16 directions out to 1.28 km."""
  steps = [1, 2, 3, 4, 6, 8, 11, 16, 22, 32, 45, 64, 90, 128, 181, 256]
  pad = steps[-1] + 1
  n = dem_5m.shape[0]
  zp = np.pad(dem_5m, pad, mode="edge")
  svf = np.zeros_like(dem_5m)
  for k in range(16):
    az = 2.0 * math.pi * k / 16.0
    max_tan = np.zeros_like(dem_5m)
    for s in steps:
      dc = int(round(math.sin(az) * s))
      dr = int(round(-math.cos(az) * s))
      if dc == 0 and dr == 0:
        continue
      shifted = zp[pad + dr : pad + dr + n, pad + dc : pad + dc + n]
      np.maximum(max_tan, (shifted - dem_5m) / (math.hypot(dc, dr) * DEM_RES_M), out=max_tan)
    svf += 1.0 - max_tan / np.sqrt(1.0 + max_tan * max_tan)
  svf /= 16.0
  assert np.isfinite(svf).all()
  return svf


def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
  t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
  return t * t * (3.0 - 2.0 * t)


def build_relief_shade(dem_3m: np.ndarray, svf: np.ndarray) -> np.ndarray:
  """Soft, light shaded relief (0..1) for a winter look: flats near white, shadows lifted."""
  z = ndimage.gaussian_filter(dem_3m, sigma=0.8)
  dz_dsouth, dz_deast = np.gradient(z, SURFACE_RES_M)
  norm = np.sqrt(1.0 + dz_deast * dz_deast + dz_dsouth * dz_dsouth)

  def shade(az_deg: float, alt_deg: float) -> np.ndarray:
    az, alt = math.radians(az_deg), math.radians(alt_deg)
    east, north, up = math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)
    # Surface normal is (-dz/deast, -dz/dnorth, 1) / norm, and dz/dnorth = -dz/dsouth
    return np.clip((-dz_deast * east + dz_dsouth * north + up) / norm, 0.0, 1.0)

  light = 0.62 * shade(315.0, 45.0) + 0.18 * shade(250.0, 35.0) + 0.20 / norm
  flat = 0.62 * math.sin(math.radians(45.0)) + 0.18 * math.sin(math.radians(35.0)) + 0.20
  tone = np.clip(light / flat, 0.0, 1.1)
  # Canyon floors sink a little so the 3D form reads without dark shadows
  tone *= 0.86 + 0.14 * np.clip((svf - 0.5) / 0.45, 0.0, 1.0)
  return np.clip(0.26 + 0.76 * tone ** 1.1, 0.0, 1.0)


def load_eduard_relief(path: pathlib.Path) -> np.ndarray:
  """An Eduard 8-bit grey export on the DEM's pixel grid, as 0..1."""
  img = Image.open(path)
  arr = np.array(img.convert("L"), dtype=np.float32) / 255.0
  assert arr.shape == (SURFACE_SIZE, SURFACE_SIZE), f"Eduard export must be {SURFACE_SIZE} x {SURFACE_SIZE}, got {arr.shape}"
  print(f"  Eduard relief {path.name}: mean {arr.mean() * 255:.0f} / 255")
  return arr


def area_mean(a: np.ndarray, k: int) -> np.ndarray:
  n = a.shape[0] // k
  return a[: n * k, : n * k].reshape(n, k, n, k, *a.shape[2:]).mean(axis=(1, 3))


def save_texture(
  out_dir: pathlib.Path, name: str, arr: np.ndarray, mode: str, lite: str | None = "mean", **save_opts: Any
) -> None:
  """Write a texture and, for big ones, a half-size "-lite" copy for smaller GPUs.

  lite: "mean" area-averages, "nearest" keeps every other pixel (IDs), "edge" also halves the
  signed distances stored around 128, None skips the lite copy.
  """
  path = out_dir / name
  img = Image.fromarray(arr, mode=mode)
  img.save(path, **save_opts)
  # Lossy files step down in quality until they fit the repo's 5 MB limit
  while "quality" in save_opts and path.stat().st_size > 4.9 * 1024 * 1024 and save_opts["quality"] > 60:
    save_opts = {**save_opts, "quality": save_opts["quality"] - 2}
    img.save(path, **save_opts)
  if "quality" in save_opts:
    name_q = f"q{save_opts['quality']}, "
  else:
    name_q = ""
  note = f"{arr.shape[1]}x{arr.shape[0]}, {name_q}{path.stat().st_size/1024/1024:.1f} MB"
  if lite:
    f = LITE_FACTOR
    if lite == "mean":
      small = np.clip(np.rint(area_mean(arr.astype(np.float32), f)), 0, 255).astype(np.uint8)
    elif lite == "nearest":
      small = arr[::f, ::f]
    else:
      small = np.clip(np.rint(128.0 + (arr[::f, ::f].astype(np.float32) - 128.0) / f), 0, 255).astype(np.uint8)
    lite_path = out_dir / name.replace(".", "-lite.", 1)
    Image.fromarray(small, mode=mode).save(lite_path, **save_opts)
    note += f"; lite {lite_path.stat().st_size/1024/1024:.1f} MB"
  print(f"Wrote {name}: {note}")


def build_surface_textures(
  dem_5m: np.ndarray,
  dem_3m: np.ndarray,
  canopy_30m: np.ndarray,
  out_dir: pathlib.Path,
  eduard_relief: pathlib.Path | None = None,
) -> str:
  """Write the browser's surface textures from the lidar grids.

  The relief texture is the default shading. Normals and sky view serve the optional live sun.
  Returns a short description of the relief source for sources.json.
  """
  webp_q = lambda q: {"format": "WEBP", "quality": q, "method": 6}

  # 1) Object-space normal components (x = east, z = south) at 3 m, one texture each so
  # mipmaps never mix them. The shader rebuilds y.
  dem_n = ndimage.gaussian_filter(dem_3m, sigma=0.7)
  dz_dsouth, dz_deast = np.gradient(dem_n, SURFACE_RES_M)
  norm = np.sqrt(dz_deast * dz_deast + dz_dsouth * dz_dsouth + 1.0)
  for name, comp in (("terrain-nx.webp", -dz_deast / norm), ("terrain-nz.webp", -dz_dsouth / norm)):
    u8 = np.clip(np.rint((comp * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    # Quality 78 keeps each file under the repo's 5 MB limit
    save_texture(out_dir, name, u8, "L", **webp_q(78))
  del dem_n, dz_dsouth, dz_deast, norm

  # 2) Sky view at 5 m as ambient occlusion: open ridges 1.0, deep canyon floors darker
  svf = compute_sky_view(dem_5m)
  ao = 0.22 + 0.78 * np.clip((svf - 0.55) / 0.42, 0.0, 1.0) ** 1.35
  save_texture(out_dir, "terrain-ao.webp", np.clip(np.rint(ao * 255.0), 0, 255).astype(np.uint8), "L", **webp_q(85))
  print(f"  sky view {svf.min():.2f}..{svf.max():.2f}")

  # 3) Baked relief at 3 m: an Eduard export when given, otherwise the computed soft relief
  if eduard_relief:
    relief = load_eduard_relief(eduard_relief)
    digest = hashlib.sha256(eduard_relief.read_bytes()).hexdigest()
    relief_source = f"Eduard export {eduard_relief.name} (sha256 {digest})"
  else:
    svf_3m = ndimage.zoom(svf, SURFACE_SIZE / DEM_SIZE, order=1)
    relief = build_relief_shade(dem_3m, svf_3m)
    del svf_3m
    relief_source = "Computed soft relief from 1 m lidar at 3 m (prepare.py build_relief_shade)"
  relief_u8 = np.clip(np.rint(relief * 255.0), 0, 255).astype(np.uint8)
  save_texture(out_dir, "terrain-relief.webp", relief_u8, "L", **webp_q(90))
  print(f"  relief mean {relief_u8.mean():.0f}, {relief_source}")
  del relief, relief_u8

  # 4) Slope layer at 6 m (rock-scale 3 m slopes read as noise), 0..90 degrees over 0..255
  slope_3m, _ = compute_slope_aspect(ndimage.gaussian_filter(dem_3m, sigma=1.0), SURFACE_RES_M)
  slope_6m = area_mean(slope_3m, 2)
  save_texture(out_dir, "slope.webp", np.clip(np.rint(slope_6m * (255.0 / 90.0)), 0, 255).astype(np.uint8), "L", **webp_q(90))
  del slope_6m

  # 5) Albedo at 6 m: snow, conifer canopy, wind-scoured rock, and the valley floor
  canopy = ndimage.zoom(canopy_30m, ALBEDO_SIZE / canopy_30m.shape[0], order=1)
  canopy = ndimage.gaussian_filter(canopy, sigma=2.0)
  forest = smoothstep(6.0, 55.0, canopy)[..., None]
  rock = smoothstep(40.0, 54.0, area_mean(ndimage.gaussian_filter(slope_3m, sigma=1.5), 2))[..., None]
  valley = smoothstep(1720.0, 1480.0, area_mean(dem_3m, 2))[..., None]
  del slope_3m
  # Light winter palette: frosted conifers read as soft sage, not black
  snow = np.array([0.97, 0.98, 1.0], dtype=np.float32)
  conifer = np.array([0.55, 0.62, 0.62], dtype=np.float32)
  granite = np.array([0.70, 0.71, 0.73], dtype=np.float32)
  bench = np.array([0.84, 0.82, 0.78], dtype=np.float32)
  rgb = snow + (conifer - snow) * forest * 0.72
  rgb = rgb + (granite - rgb) * rock * (1.0 - forest) * 0.78
  rgb = rgb + (bench - rgb) * valley * 0.5
  albedo_u8 = np.clip(np.rint(rgb * 255.0), 0, 255).astype(np.uint8)
  save_texture(out_dir, "terrain-albedo.webp", albedo_u8, "RGB", lite=None, **webp_q(90))
  print(f"  forest share {float((forest > 0.5).mean()):.2f}")
  return relief_source


def compute_slope_aspect(dem: np.ndarray, res_m: float = DEM_RES_M) -> tuple[np.ndarray, np.ndarray]:
  # Row 0 is north, col 0 is west
  dz_dsouth, dz_deast = np.gradient(dem, res_m)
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
    raise ValueError("No connected route through the path mask")
  pts_rc = []
  cur = goal_r * w + goal_c
  while cur >= 0:
    pts_rc.append((cur // w, cur % w))
    cur = int(parent[cur // w, cur % w])
  pts_rc.reverse()

  # Convert to world-local meters and raw 5 m elevations
  full_pts: list[tuple[float, float, float]] = []
  for r, c in pts_rc:
    px = WEST + (c0 + c + 0.5) * DEM_RES_M - WEST
    py = NORTH - (r0 + r + 0.5) * DEM_RES_M - SOUTH
    pz = float(dem_raw[r0 + r, c0 + c])
    full_pts.append((px, py, pz))

  # Preserve cumulative distance when subsampling the profile.
  horiz_m = 0.0
  slope_len_m = 0.0
  distances = [0.0]
  for i in range(1, len(full_pts)):
    dh = math.hypot(full_pts[i][0] - full_pts[i - 1][0], full_pts[i][1] - full_pts[i - 1][1])
    dv = full_pts[i][2] - full_pts[i - 1][2]
    horiz_m += dh
    distances.append(horiz_m)
    slope_len_m += math.hypot(dh, dv)

  # Subsample cleanly to at most 36 evenly spaced points, keeping exact start & end
  target = min(len(full_pts), max(12, min(36, int(round(horiz_m / 60.0)) + 2)))
  if len(full_pts) <= target:
    idxs = range(len(full_pts))
  else:
    idxs = [int(round(i * (len(full_pts) - 1) / (target - 1))) for i in range(target)]

  return (
    [[*(round(v, 1) for v in full_pts[i]), round(distances[i], 1)] for i in idxs],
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


def local_rings_to_geom(rings: list[list[list[int]]]) -> Polygon | MultiPolygon:
  parts = [Polygon([(x + WEST, y + SOUTH) for x, y in ring]).buffer(0) for ring in rings if len(ring) >= 4]
  return unary_union(parts)


def local_lines_to_geom(lines: list[list[list[int]]]) -> MultiLineString:
  return MultiLineString([[(x + WEST, y + SOUTH) for x, y in line] for line in lines if len(line) >= 2])


def reconcile_display_crossings(records: list[dict], sr_roads: dict, source_roads: dict) -> int:
  """Make the simplified display rings agree with the source crossing result.

  A recorded crossing whose display ring misses the display road gains a sliver along the
  road where the source polygon reaches it; a path that does not cross loses a 1.5 m strip
  along the display road. Returns the number of rings adjusted.
  """
  display_roads = {hw: local_lines_to_geom(sr_roads[hw]) for hw in source_roads}
  adjusted = 0
  for r in records:
    poly = r["_poly"]
    for hw, road in display_roads.items():
      crosses_src = poly.distance(source_roads[hw]) == 0
      disp = local_rings_to_geom(r["rings"])
      if disp.intersects(road) == crosses_src:
        continue
      if crosses_src:
        disp = disp.union(poly.buffer(3.0).intersection(road.buffer(1.5)))
      else:
        disp = disp.difference(road.buffer(1.5))
      r["rings"] = polygon_to_local_rings(disp, simplify_m=0.5)
      adjusted += 1
  for r in records:
    disp = local_rings_to_geom(r["rings"])
    for hw, road in display_roads.items():
      assert disp.intersects(road) == (r["_poly"].distance(source_roads[hw]) == 0), (
        f"display crossing mismatch: path {r.get('id')} {hw}"
      )
  return adjusted


def fetch_roads(bbox_geom: Polygon) -> tuple[dict[str, list[list[list[int]]]], LineString | MultiLineString, LineString | MultiLineString]:
  print("Fetching UGRC SR-210, SR-190 and Mill Creek Canyon Road centerlines...")
  data = fetch_json(
    f"{URLS['roads_ugrc']}/query",
    {
      "where": "DOT_RTNAME IN ('0210P','0190P','2192P')",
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
  mill_creek_lines: list[LineString] = []
  for feat in data.get("features", []):
    rt = feat["attributes"].get("DOT_RTNAME")
    for path in feat.get("geometry", {}).get("paths", []):
      if len(path) >= 2:
        ls = LineString([(p[0], p[1]) for p in path])
        if rt == "0210P":
          sr210_lines.append(ls)
        elif rt == "2192P":
          mill_creek_lines.append(ls)
        elif feat["attributes"].get("FULLNAME") not in SR190_EXCLUDED_ROADS:
          sr190_lines.append(ls)
  sr210_union = unary_union(sr210_lines)
  sr190_union = unary_union(sr190_lines)
  mill_creek_union = unary_union(mill_creek_lines)
  assert not sr210_union.is_empty and not sr190_union.is_empty and not mill_creek_union.is_empty
  print(f"  SR-210 segments: {len(sr210_lines)}, SR-190 segments: {len(sr190_lines)}")
  return (
    {
      "SR-210": clip_linestring_to_box(sr210_union, bbox_geom, simplify_m=1.0),
      "SR-190": clip_linestring_to_box(sr190_union, bbox_geom, simplify_m=1.0),
      MILL_CREEK_ROAD: clip_linestring_to_box(mill_creek_union, bbox_geom, simplify_m=1.0),
    },
    sr210_union,
    sr190_union,
  )


def build_drive(paths: list[tuple[int, Polygon | MultiPolygon]]) -> dict[str, Any]:
  """SR-210 as one line from the canyon mouth to its end at Alta, with every path crossing measured on it.

  The mouth is the SR-209 junction. The Bypass Road at Snowbird also carries the SR-210 tag; the
  drive stays on the main road, so paths that only reach the bypass are not on it.
  """
  print("Building the Little Cottonwood drive...")
  data = fetch_json(
    f"{URLS['roads_ugrc']}/query",
    {
      "where": "DOT_RTNAME IN ('0210P','0209P')",
      "geometry": f"{WEST},{SOUTH},{EAST},{NORTH}",
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "FULLNAME,DOT_RTNAME",
      "returnGeometry": "true",
      "f": "json",
    },
  )
  lines: dict[str, list[LineString]] = {"0210P": [], "0209P": []}
  for feat in data.get("features", []):
    if feat["attributes"].get("FULLNAME") == "BYPASS RD":
      continue
    for path in feat["geometry"]["paths"]:
      lines[feat["attributes"]["DOT_RTNAME"]].append(LineString([(p[0], p[1]) for p in path]))
  main = linemerge(unary_union(lines["0210P"]))
  assert isinstance(main, LineString), "SR-210 without the bypass is not one continuous line"
  junction = main.intersection(unary_union(lines["0209P"]))
  assert isinstance(junction, Point), f"Expected one SR-209 junction, got {junction.geom_type}"
  # Alta is the east end of SR-210
  if main.coords[0][0] > main.coords[-1][0]:
    main = LineString(list(main.coords)[::-1])
  route = substring(main, main.project(junction), main.length)

  crossings = []
  for path_id, poly in paths:
    hit = route.intersection(poly)
    parts = [g for g in getattr(hit, "geoms", [hit]) if isinstance(g, LineString) and g.length > 0]
    merged = linemerge(parts) if len(parts) > 1 else (parts[0] if parts else None)
    for part in getattr(merged, "geoms", [merged] if merged is not None else []):
      a, b = sorted((route.project(Point(part.coords[0])), route.project(Point(part.coords[-1]))))
      crossings.append([path_id, round(a, 1), round(b, 1)])
  crossings.sort(key=lambda c: (c[1], c[2], c[0]))
  inside, reach = 0.0, 0.0
  for _, a, b in crossings:
    inside += max(0.0, b - max(a, reach))
    reach = max(reach, b)

  display = route.simplify(1.0, preserve_topology=True)
  drive = {
    "highway": "SR-210",
    "canyon": "Little Cottonwood",
    "length_m": round(route.length, 1),
    "inside_m": round(inside, 1),
    "points": [[round(x - WEST, 1), round(y - SOUTH, 1), round(route.project(Point(x, y)), 1)] for x, y in display.coords],
    "crossings": crossings,
  }
  print(f"  {route.length:.0f} m, {len({c[0] for c in crossings})} paths crossed, {inside:.0f} m inside a mapped path")
  return drive


def fetch_canyons() -> dict[str, Polygon | MultiPolygon]:
  """USGS HUC12 watersheds that hold mapped paths, keyed by the canyon name on the map."""
  print("Fetching USGS HUC12 watersheds...")
  codes = ",".join(f"'{c}'" for c in CANYON_BY_HUC12)
  data = fetch_json(
    f"{URLS['watersheds_usgs']}/query",
    {"where": f"huc12 IN ({codes})", "outSR": 26912, "outFields": "huc12", "returnGeometry": "true", "f": "json"},
  )
  canyons = {
    CANYON_BY_HUC12[f["attributes"]["huc12"]]: arcgis_poly_to_shapely(f["geometry"]).buffer(0)
    for f in data.get("features", [])
  }
  assert set(canyons) == set(CANYON_BY_HUC12.values()), f"Missing watersheds: {sorted(canyons)}"
  return canyons


def canyon_for(poly: Polygon | MultiPolygon, canyons: dict[str, Polygon | MultiPolygon]) -> str:
  """The watershed that holds most of the polygon."""
  shares = {name: poly.intersection(basin).area / poly.area for name, basin in canyons.items()}
  best = max(shares, key=shares.get)
  assert shares[best] > 0.5, f"No watershed holds most of this path: {shares}"
  return best


def path_name(source_name: str | None, path_id: int) -> str:
  return source_name or f"Unnamed path {path_id}"


def canyon_counts(paths: list[dict[str, Any]]) -> dict[str, int]:
  return {
    "littleCottonwoodPaths": sum(p["canyon"] == "Little Cottonwood" for p in paths),
    "bigCottonwoodPaths": sum(p["canyon"] == "Big Cottonwood" for p in paths),
    "millCreekPaths": sum(p["canyon"] == "Mill Creek" for p in paths),
    "neffsCanyonPaths": sum(p["canyon"] == "Neffs Canyon" for p in paths),
    "parleysCanyonPaths": sum(p["canyon"] == "Parleys Canyon" for p in paths),
  }


def road_and_canyon_sources() -> list[dict[str, str]]:
  return [
    {
      "name": "UGRC Utah Roads (SR-210, SR-190 and Mill Creek Canyon Road)",
      "url": URLS["roads_ugrc"],
      "notes": (
        "Centerlines filtered by DOT_RTNAME IN ('0210P','0190P','2192P'). UGRC tags Guardsman Pass Road "
        "as SR-190; it is left out because no mapped path crosses it and it closes at the winter gate. "
        "Mill Creek Canyon Road is drawn for orientation and is not part of the highway crossing counts."
      ),
    },
    {
      "name": "USGS Watershed Boundary Dataset (HUC12)",
      "url": URLS["watersheds_usgs"],
      "notes": (
        "Each path takes the canyon of the HUC12 watershed that holds most of its area. The nine paths in "
        "Outlet Big Cottonwood Creek are labeled Neffs Canyon, and the two in Headwaters Parleys Creek "
        "are labeled Parleys Canyon."
      ),
    },
  ]


def refresh_canyons(bbox_geom: Polygon) -> None:
  """Update roads, canyon names and highway distances in place, without lidar or textures.

  Path IDs are baked into paths-id.png, so this keeps the ID of every source polygon.
  """
  roads, sr210_geom, sr190_geom = fetch_roads(bbox_geom)
  canyons = fetch_canyons()
  raw_paths, _ = fetch_avalanche_polygons(bbox_geom)
  polys = {int(rec["attrs"]["xid"]): rec["geom"] for rec in raw_paths}

  paths_file = OUT_DIR / "paths.json"
  payload = json.loads(paths_file.read_text(encoding="utf-8"))
  paths = payload["paths"]
  assert len(polys) == len(raw_paths) and set(polys) == {p["source_xid"] for p in paths}, "Source paths changed"
  for p in paths:
    poly = polys[p["source_xid"]]
    assert abs(poly.area / 10000.0 - p["area_ha"]) < 0.011, f"Source polygon changed: path {p['id']}"
    d210, d190 = float(poly.distance(sr210_geom)), float(poly.distance(sr190_geom))
    near = min(d210, d190)
    p["canyon"] = canyon_for(poly, canyons)
    p["name"] = path_name(p["source_name"], p["id"])
    p["highway"] = ("SR-210" if d210 <= d190 else "SR-190") if near <= HIGHWAY_BUFFER_M else None
    p["intersects_highway"] = near == 0
    p["dist_hw_m"] = round(near, 2)
  paths_file.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")

  ctx_path = OUT_DIR / "context.json"
  ctx = json.loads(ctx_path.read_text(encoding="utf-8"))
  ctx["roads"] = roads
  ctx["drive"] = build_drive([(p["id"], polys[p["source_xid"]]) for p in paths])
  ctx_path.write_text(json.dumps(ctx, separators=(",", ":")), encoding="utf-8")

  src_path = OUT_DIR / "sources.json"
  src = json.loads(src_path.read_text(encoding="utf-8"))
  src["counts"].update(canyon_counts(paths))
  for road in ("210", "190"):
    near_road = [p for p in paths if p["highway"] == f"SR-{road}"]
    src["counts"][f"within30mSr{road}"] = len(near_road)
    src["highwayIntersectionStats"][f"sr{road}_30m"] = len(near_road)
    src["highwayIntersectionStats"][f"sr{road}_0m"] = sum(p["intersects_highway"] for p in near_road)
  kept = [s for s in src["sources"] if not s["name"].startswith(("UGRC Utah Roads", "USGS Watershed"))]
  src["sources"] = kept + road_and_canyon_sources()
  src_path.write_text(json.dumps(src, indent=2), encoding="utf-8")
  print(f"CANYON UPDATE PASSED: {canyon_counts(paths)} {src['highwayIntersectionStats']}")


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


def fetch_peaks(dem_5m: np.ndarray) -> list[dict[str, Any]]:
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
    dem_m = sample_dem_point(dem_5m, x, y)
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


def fetch_json_paged(base: str, params: dict[str, Any], timeout: int = 45) -> list[dict[str, Any]]:
  feats: list[dict[str, Any]] = []
  offset = 0
  while True:
    batch_params = {**params, "resultOffset": offset, "resultRecordCount": 2000, "f": "json"}
    data = fetch_json(base, batch_params, timeout=timeout)
    batch = data.get("features", [])
    feats.extend(batch)
    if not data.get("exceededTransferLimit") or not batch:
      break
    offset += len(batch)
  return feats


def parse_height_m(raw_height: Any, raw_levels: Any, area_m2: float) -> tuple[float, int]:
  """Return (height_m, from_osm_flag). Uses OSM height/levels when numeric; else footprint area."""
  if raw_height is not None:
    text = str(raw_height).strip().lower()
    if text:
      try:
        if text.endswith("ft") or text.endswith("'"):
          val = float(text.rstrip("ft' ").strip()) * 0.3048
        else:
          val = float(text.rstrip("m ").strip())
        if 2.5 <= val <= 60.0:
          return round(val, 1), 1
      except ValueError:
        pass
  if raw_levels is not None:
    text = str(raw_levels).strip()
    if text:
      try:
        lvl = float(text.split(";")[0])
        if 1.0 <= lvl <= 18.0:
          return round(min(45.0, max(3.8, lvl * 3.4)), 1), 1
      except ValueError:
        pass
  # Deterministic schematic height estimate from footprint area (documented in Map notes)
  if area_m2 < 90:
    return 5.5, 0
  if area_m2 < 220:
    return 8.0, 0
  if area_m2 < 550:
    return 11.5, 0
  if area_m2 < 1300:
    return 16.0, 0
  return 22.5, 0


def fetch_buildings(
  bbox_geom: Polygon,
  dem_5m: np.ndarray,
  avalanche_polys: list[Polygon | MultiPolygon],
) -> tuple[list[dict[str, Any]], dict[str, int]]:
  """Fetch Salt Lake County canyon building footprints from UGRC and enrich with OSM names/heights."""
  print("Fetching UGRC canyon building footprints and OSM attributes...")
  suburbs = {"SANDY", "COTTONWOOD HEIGHTS", "DRAPER", "MILLCREEK", "HOLLADAY"}
  canyon_env = f"434800,{SOUTH},{EAST},{NORTH}"
  ugrc_feats = fetch_json_paged(
    f"{URLS['buildings_ugrc']}/query",
    {
      "where": "COUNTY='SALT LAKE'",
      "geometry": canyon_env,
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "OBJECTID,NAME,TYPE,CITY,Shape__Area",
      "returnGeometry": "true",
    },
  )
  osm_feats = fetch_json_paged(
    f"{URLS['buildings_osm']}/query",
    {
      "where": "name IS NOT NULL OR height IS NOT NULL OR building_levels IS NOT NULL",
      "geometry": canyon_env,
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "name,height,building_levels,building",
      "returnGeometry": "true",
    },
  )

  osm_index: list[tuple[tuple[float, float, float, float], Polygon | MultiPolygon, dict[str, Any]]] = []
  for f in osm_feats:
    poly = arcgis_poly_to_shapely(f.get("geometry") or {})
    if poly and not poly.is_empty:
      osm_index.append((poly.bounds, poly, f.get("attributes") or {}))

  av_union = unary_union(avalanche_polys)
  av_buf = av_union.buffer(30.0)

  buildings: list[dict[str, Any]] = []
  stats = {"total": 0, "in_path": 0, "within_30m": 0, "osm_heights": 0, "osm_named": 0}
  for f in ugrc_feats:
    attrs = f.get("attributes") or {}
    city = (attrs.get("CITY") or "").strip().upper()
    if city in suburbs:
      continue
    poly = arcgis_poly_to_shapely(f.get("geometry") or {})
    if not poly or poly.is_empty:
      continue
    poly = poly.intersection(bbox_geom)
    if poly.is_empty or poly.area < 24.0:
      continue
    rep = poly.representative_point()
    elev = sample_dem_point(dem_5m, rep.x, rep.y)
    # Exclude low valley bench structures below the canyon mouths
    if elev < 1620.0:
      continue

    # Match overlapping OSM building for height/levels/name
    bbounds = poly.bounds
    osm_name = None
    osm_height = None
    osm_levels = None
    best_ov = 0.0
    for ob, op, oa in osm_index:
      if ob[2] < bbounds[0] or ob[0] > bbounds[2] or ob[3] < bbounds[1] or ob[1] > bbounds[3]:
        continue
      ov = poly.intersection(op).area
      if ov > best_ov:
        best_ov = ov
        osm_name = (oa.get("name") or "").strip() or None
        osm_height = oa.get("height")
        osm_levels = oa.get("building_levels")

    h_m, from_osm = parse_height_m(osm_height, osm_levels, poly.area)
    in_path = bool(poly.intersects(av_union))
    near_path = (not in_path) and bool(poly.intersects(av_buf))

    geoms = list(poly.geoms) if isinstance(poly, MultiPolygon) else [poly]
    main_g = max(geoms, key=lambda g: g.area).simplify(0.6, preserve_topology=True)
    if main_g.is_empty or not isinstance(main_g, Polygon):
      continue
    pts = [[round(x - WEST, 1), round(y - SOUTH, 1)] for x, y in main_g.exterior.coords[:-1]]
    dedup = [pts[0]]
    for pt in pts[1:]:
      if pt != dedup[-1]:
        dedup.append(pt)
    if len(dedup) < 3:
      continue

    rec: dict[str, Any] = {
      "r": dedup,
      "h": h_m,
      "in": 1 if in_path else 0,
    }
    if from_osm:
      rec["s"] = 1
      stats["osm_heights"] += 1
    if osm_name:
      rec["n"] = osm_name
      stats["osm_named"] += 1
    buildings.append(rec)
    stats["total"] += 1
    if in_path:
      stats["in_path"] += 1
    elif near_path:
      stats["within_30m"] += 1

  print(
    f"  Canyon buildings: {stats['total']} (in paths: {stats['in_path']}, within 30 m: {stats['within_30m']}, "
    f"OSM heights/levels: {stats['osm_heights']}, named: {stats['osm_named']})"
  )
  return buildings, stats


def fetch_lifts(bbox_geom: Polygon) -> list[dict[str, Any]]:
  print("Fetching UGRC Cottonwood ski lifts...")
  data = fetch_json(
    f"{URLS['ski_lifts_ugrc']}/query",
    {
      "where": "RESORT IN ('Alta Ski Area','Snowbird Ski and Summer Resort','Solitude Mountain Resort','Brighton Ski Resort')",
      "geometry": f"{WEST},{SOUTH},{EAST},{NORTH}",
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "RESORT,LIFT_NAME,TYPE",
      "returnGeometry": "true",
      "f": "json",
    },
  )
  lifts = []
  for feat in data.get("features", []):
    a = feat.get("attributes") or {}
    paths = feat.get("geometry", {}).get("paths", [])
    if not paths:
      continue
    ml = unary_union([LineString([(p[0], p[1]) for p in path]) for path in paths if len(path) >= 2])
    clipped = clip_linestring_to_box(ml, bbox_geom, simplify_m=3.0)
    if clipped:
      lifts.append({
        "name": (a.get("LIFT_NAME") or "").strip(),
        "resort": (a.get("RESORT") or "").strip(),
        "type": (a.get("TYPE") or "").strip(),
        "lines": clipped,
      })
  print(f"  Cottonwood ski lifts: {len(lifts)}")
  return lifts


def fetch_lakes(bbox_geom: Polygon, dem_5m: np.ndarray) -> list[dict[str, Any]]:
  print("Fetching UGRC NHD alpine lakes...")
  feats = fetch_json_paged(
    f"{URLS['lakes_ugrc']}/query",
    {
      "where": "FType_Text='Lake/Pond'",
      "geometry": f"{WEST},{SOUTH},{EAST},{NORTH}",
      "geometryType": "esriGeometryEnvelope",
      "inSR": 26912,
      "outSR": 26912,
      "outFields": "GNIS_Name,FCode_Text,Shape__Area",
      "returnGeometry": "true",
    },
  )
  lakes = []
  for f in feats:
    a = f.get("attributes") or {}
    if (a.get("Shape__Area") or 0) < 5000:
      continue
    if "Intermittent" in (a.get("FCode_Text") or ""):
      continue
    poly = arcgis_poly_to_shapely(f.get("geometry") or {})
    if not poly or poly.is_empty:
      continue
    poly = poly.intersection(bbox_geom)
    if poly.is_empty or poly.area < 4000:
      continue
    rings = polygon_to_local_rings(poly, simplify_m=4.0)
    if not rings:
      continue
    rep = poly.representative_point()
    elev = sample_dem_point(dem_5m, rep.x, rep.y)
    lakes.append({
      "name": (a.get("GNIS_Name") or "").strip() or None,
      "elev_m": round(elev, 1),
      "rings": rings,
    })
  print(f"  Perennial alpine lakes >= 5,000 m^2: {len(lakes)}")
  return lakes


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


def main(
  eduard_relief: pathlib.Path | None = None, context_only: bool = False, canyons_only: bool = False
) -> None:
  OUT_DIR.mkdir(parents=True, exist_ok=True)
  bbox_geom = box(WEST, SOUTH, EAST, NORTH)

  if canyons_only:
    refresh_canyons(bbox_geom)
    return

  print("Loading the 1 m 3DEP lidar surface (downloads once into the local cache)...")
  dem_5m = load_lidar_dem(DEM_RES_M)

  if context_only:
    # Preserve existing lidar/Eduard textures and avalanche path metrics; refresh buildings, lifts, lakes
    raw_paths, _ = fetch_avalanche_polygons(bbox_geom)
    av_polys = [rec["geom"] for rec in raw_paths]
    buildings, bstats = fetch_buildings(bbox_geom, dem_5m, av_polys)
    lifts = fetch_lifts(bbox_geom)
    lakes = fetch_lakes(bbox_geom, dem_5m)

    bpath = OUT_DIR / "buildings.json"
    bpath.write_text(json.dumps({"stats": bstats, "buildings": buildings}, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {bpath.name}: {bpath.stat().st_size/1024:.1f} KB")

    ctx_path = OUT_DIR / "context.json"
    ctx = json.loads(ctx_path.read_text(encoding="utf-8"))
    ctx["lifts"] = lifts
    ctx["lakes"] = lakes
    ctx_path.write_text(json.dumps(ctx, separators=(",", ":")), encoding="utf-8")
    print(f"Updated {ctx_path.name}: {ctx_path.stat().st_size/1024:.1f} KB")

    src_path = OUT_DIR / "sources.json"
    src = json.loads(src_path.read_text(encoding="utf-8"))
    src["counts"]["canyonBuildings"] = bstats["total"]
    src["counts"]["canyonBuildingsInPaths"] = bstats["in_path"]
    src["counts"]["canyonBuildingsWithin30m"] = bstats["within_30m"]
    src["counts"]["canyonBuildingsOsmHeight"] = bstats["osm_heights"]
    src["counts"]["cottonwoodSkiLifts"] = len(lifts)
    src["counts"]["alpineLakes"] = len(lakes)
    existing_names = {s["name"] for s in src["sources"]}
    extra_sources = [
      {
        "name": "UGRC Utah Buildings (Salt Lake County canyons)",
        "url": URLS["buildings_ugrc"],
        "notes": (
          f"{bstats['total']} canyon building footprints in Salt Lake County above 1,620 m elevation "
          f"(excluding valley cities); {bstats['in_path']} intersect mapped avalanche path polygons and "
          f"{bstats['within_30m']} sit within 30 m."
        ),
      },
      {
        "name": "OpenStreetMap North America Buildings (names and heights)",
        "url": URLS["buildings_osm"],
        "notes": (
          f"Cross-referenced by footprint overlap to supply building names ({bstats['osm_named']}) and "
          f"tagged heights or floor counts ({bstats['osm_heights']}). Buildings without a lidar roof use "
          "schematic heights scaled from footprint area."
        ),
      },
      {
        "name": "UGRC Utah Ski Lifts",
        "url": URLS["ski_lifts_ugrc"],
        "notes": f"{len(lifts)} lifts across Alta, Snowbird, Solitude, and Brighton.",
      },
      {
        "name": "UGRC Utah Lakes (NHD)",
        "url": URLS["lakes_ugrc"],
        "notes": f"{len(lakes)} perennial lakes and reservoirs of at least 5,000 m^2.",
      },
    ]
    src["sources"] = [s for s in src["sources"] if s["name"] not in {e["name"] for e in extra_sources}] + extra_sources
    src_path.write_text(json.dumps(src, indent=2), encoding="utf-8")
    print(f"Updated {src_path.name}")
    for p in sorted(OUT_DIR.iterdir()):
      if p.is_file() and p.name != "prepare.py":
        assert p.stat().st_size < 5 * 1024 * 1024, f"{p.name} exceeds 5 MB"
    print("CONTEXT-ONLY UPDATE PASSED.")
    return

  slope_deg_5m, aspect_deg_5m = compute_slope_aspect(dem_5m)
  dem_smooth = ndimage.gaussian_filter(dem_5m, sigma=1.4)
  canopy_30m = fetch_canopy()

  sr_roads, sr210_geom, sr190_geom = fetch_roads(bbox_geom)
  canyons = fetch_canyons()
  slide_zones, no_parking = fetch_udot_layers(bbox_geom)
  resorts = fetch_resorts(bbox_geom)
  peaks = fetch_peaks(dem_5m)
  raw_paths, excluded_count = fetch_avalanche_polygons(bbox_geom)
  buildings, bstats = fetch_buildings(bbox_geom, dem_5m, [rec["geom"] for rec in raw_paths])
  lifts = fetch_lifts(bbox_geom)
  lakes = fetch_lakes(bbox_geom, dem_5m)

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
    sub_z = dem_5m[r0 : r0 + h, c0 : c0 + w][mask]
    sub_s = slope_deg_5m[r0 : r0 + h, c0 : c0 + w][mask]
    sub_a = aspect_deg_5m[r0 : r0 + h, c0 : c0 + w][mask]

    top_m = float(np.max(sub_z))
    bot_m = float(np.min(sub_z))
    drop_m = max(0.0, top_m - bot_m)
    assert 1300.0 <= bot_m <= top_m <= 3600.0, f"Bad elev range {bot_m}..{top_m}"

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

    centerline, horiz_m, slope_len_m = steepest_descent_path(dem_smooth, dem_5m, mask, r0, c0)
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

    # The nearest highway only orders the IDs, so they stay stable; the watershed names the canyon
    corridor = "Little Cottonwood" if d210 <= d190 else "Big Cottonwood"
    highway = None
    if min(d210, d190) <= HIGHWAY_BUFFER_M:
      highway = "SR-210" if d210 <= d190 else "SR-190"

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
      "canyon": canyon_for(poly, canyons),
      "_corridor": corridor,
      "highway": highway,
      "intersects_highway": min(d210, d190) == 0,
      "dist_hw_m": round(min(d210, d190), 2),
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

  adjusted = reconcile_display_crossings(records, sr_roads, {"SR-210": sr210_geom, "SR-190": sr190_geom})
  print(f"Display rings adjusted to match source highway crossings: {adjusted}")

  # Sort deterministically: nearby named paths first, then descending vertical drop
  records.sort(
    key=lambda r: (
      0 if r["highway"] else 1,
      0 if r["named"] else 1,
      r["_corridor"],
      -r["drop_m"],
      r["source_xid"],
    )
  )

  # Assign stable IDs 1..N and clean display names
  for idx, r in enumerate(records, start=1):
    r["id"] = idx
    r["name"] = path_name(r["source_name"], idx)

  print(f"  Highway intersections: {dist_stats}")
  print(f"  Total paths: {len(records)} | {canyon_counts(records)}")
  print(f"  Within 30 m of SR-210: {sum(r['highway']=='SR-210' for r in records)} | SR-190: {sum(r['highway']=='SR-190' for r in records)}")
  print(f"  Named: {sum(r['named'] for r in records)} | With DNR size_class: {sum(bool(r['size_class']) for r in records)}")

  # 1) Build terrain-mesh.bin on the 12 m grid, row 0 = north. Heights are uint16
  # (z - 1000 m) * 20; each row stores differences from its west neighbor (mod 2^16), split
  # into a low-byte plane then a high-byte plane, and gzipped. The browser sums them back.
  dem_3m = load_lidar_dem(SURFACE_RES_M)
  ys_m = np.linspace(NORTH, SOUTH, MESH_SIZE)
  xs_m = np.linspace(WEST, EAST, MESH_SIZE)
  rows_f = np.clip((NORTH - ys_m) / SURFACE_RES_M - 0.5, 0.0, SURFACE_SIZE - 1.0001)
  cols_f = np.clip((xs_m - WEST) / SURFACE_RES_M - 0.5, 0.0, SURFACE_SIZE - 1.0001)
  r_grid, c_grid = np.meshgrid(rows_f, cols_f, indexing="ij")
  mesh_dem = ndimage.map_coordinates(dem_3m, [r_grid, c_grid], order=1, mode="nearest")
  del r_grid, c_grid
  mesh_u16 = np.rint((mesh_dem - MESH_OFFSET_M) * MESH_SCALE).astype("<u2")
  assert mesh_u16.shape == (MESH_SIZE, MESH_SIZE)
  assert 1300 < mesh_dem.min() and mesh_dem.max() < 3600
  mesh_path = OUT_DIR / "terrain-mesh.bin"
  m32 = mesh_u16.astype(np.int32)
  delta = (np.concatenate([m32[:, :1], np.diff(m32, axis=1)], axis=1) & 0xFFFF).astype(np.uint16)
  planes = np.concatenate([(delta & 0xFF).astype(np.uint8).ravel(), (delta >> 8).astype(np.uint8).ravel()])
  mesh_bytes = gzip.compress(planes.tobytes(), compresslevel=9, mtime=0)
  del m32, delta, planes
  mesh_path.write_bytes(mesh_bytes)
  print(f"Wrote {mesh_path.name}: {len(mesh_bytes)/1024:.1f} KB ({MESH_SIZE}x{MESH_SIZE})")

  # 2) Build the surface textures the browser lights live
  relief_source = build_surface_textures(dem_5m, dem_3m, canopy_30m, OUT_DIR, eduard_relief)
  del dem_3m

  # 4) Build paths-id.png (lossless RGB PNG: R=id_lo, G=id_hi, B=inside flag) and paths-edge.webp
  # Draw largest-area polygons first so smaller overlapping polygons sit on top.
  id_grid = np.zeros((TEX_SIZE, TEX_SIZE), dtype=np.uint16)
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
    id_slice[pmask] = r["id"]

  # Outside pixels within EDGE_REACH_PX of a path take the nearest path's ID, so the shader
  # can draw outlines on both sides of the edge. R = id low byte, G = id high byte.
  near_dist, near_idx = ndimage.distance_transform_edt(id_grid == 0, return_indices=True)
  near_id = id_grid[near_idx[0], near_idx[1]]
  del near_idx
  near_id[near_dist > EDGE_REACH_PX] = 0
  del near_dist
  rgb_id = np.stack(
    [(near_id & 0xFF).astype(np.uint8), ((near_id >> 8) & 0xFF).astype(np.uint8), np.zeros(near_id.shape, np.uint8)],
    axis=-1,
  )
  del near_id
  save_texture(OUT_DIR, "paths-id.png", rgb_id, "RGB", lite="nearest", format="PNG", optimize=True)
  del rgb_id

  # Signed distance to the nearest polygon outline in texture pixels, drawn from the vector
  # rings: 128 + d * EDGE_PX_SCALE inside a path, 128 - d * EDGE_PX_SCALE outside.
  line_img = Image.new("L", (TEX_SIZE, TEX_SIZE), 0)
  ldraw = ImageDraw.Draw(line_img)
  for r in records:
    poly = r["_poly"]
    for g in (list(poly.geoms) if isinstance(poly, MultiPolygon) else [poly]):
      for ring in [g.exterior, *g.interiors]:
        pts = [((x - WEST) * scale_tex, (NORTH - y) * scale_tex) for x, y in ring.coords]
        if len(pts) >= 2:
          ldraw.line(pts, fill=1, width=1)
  edge_px = ndimage.distance_transform_edt(np.array(line_img, dtype=np.uint8) == 0).astype(np.float32)
  del line_img
  edge_px = ndimage.gaussian_filter(edge_px, sigma=0.6)
  signed = np.where(id_grid > 0, edge_px, -edge_px)
  del edge_px
  edge_u8 = np.clip(np.rint(128.0 + signed * EDGE_PX_SCALE), 0, 255).astype(np.uint8)
  del signed
  save_texture(OUT_DIR, "paths-edge.webp", edge_u8, "L", lite="edge", format="WEBP", lossless=True, method=6)
  del edge_u8, id_grid

  # Strip internal shapely geometry before serializing
  public_paths = []
  for r in records:
    assert r["_poly"].is_valid and not r["_poly"].is_empty
    p = {k: v for k, v in r.items() if k not in ("_poly", "_corridor", "area_m2")}
    # Sanity checks required by specification
    assert len(p["rings"]) > 0, f"Empty rings for path {p['id']}"
    assert len(p["centerline"]) >= 2, f"Short centerline for path {p['id']}"
    for ring in p["rings"]:
      for px, py in ring:
        assert 0 <= px <= SPAN_M and 0 <= py <= SPAN_M, f"Vertex out of bounds for path {p['id']}"
    assert p["centerline"][0][2] > p["centerline"][-1][2]
    for cx, cy, cz, _ in p["centerline"]:
      assert 0 <= cx <= SPAN_M and 0 <= cy <= SPAN_M and 1300 <= cz <= 3600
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
      "meshOffsetM": MESH_OFFSET_M,
      "meshScale": MESH_SCALE,
      "texSize": TEX_SIZE,
      "surfaceResM": SURFACE_RES_M,
      "liteFactor": LITE_FACTOR,
      "edgePxScale": EDGE_PX_SCALE,
      "demResM": DEM_RES_M,
      "elevMinM": int(math.floor(mesh_dem.min())),
      "elevMaxM": int(math.ceil(mesh_dem.max())),
      "highwayBufferM": HIGHWAY_BUFFER_M,
      "count": len(public_paths),
    },
    "paths": public_paths,
  }
  paths_json = OUT_DIR / "paths.json"
  paths_json.write_text(json.dumps(paths_payload, separators=(",", ":")), encoding="utf-8")
  print(f"Wrote {paths_json.name}: {paths_json.stat().st_size/1024:.1f} KB")

  # Write buildings.json
  bpath = OUT_DIR / "buildings.json"
  bpath.write_text(json.dumps({"stats": bstats, "buildings": buildings}, separators=(",", ":")), encoding="utf-8")
  print(f"Wrote {bpath.name}: {bpath.stat().st_size/1024:.1f} KB")

  # Write context.json (strip utm coords from slide zones)
  public_zones = [{k: v for k, v in z.items() if k in ("name", "x", "y")} for z in slide_zones]
  context_payload = {
    "roads": sr_roads,
    "drive": build_drive([(r["id"], r["_poly"]) for r in records]),
    "slideZones": public_zones,
    "noParking": no_parking,
    "resorts": resorts,
    "peaks": peaks,
    "lifts": lifts,
    "lakes": lakes,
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
      "surfaceResM": SURFACE_RES_M,
      "surfacePixels": SURFACE_SIZE,
      "albedoPixels": ALBEDO_SIZE,
      "sourceResM": 1,
      "canopyResM": MESH_RES_M,
    },
    "counts": {
      "avalanchePathsCentralWasatch": len(public_paths),
      "avalanchePathsExcludedProvoCanyon": excluded_count,
      "namedPaths": sum(p["named"] for p in public_paths),
      **canyon_counts(public_paths),
      "within30mSr210": sum(p["highway"] == "SR-210" for p in public_paths),
      "within30mSr190": sum(p["highway"] == "SR-190" for p in public_paths),
      "udotSlideZones": len(public_zones),
      "udotNoParkingZones": len(no_parking),
      "skiResorts": len(resorts),
      "gnisPeaks": len(peaks),
      "canyonBuildings": bstats["total"],
      "canyonBuildingsInPaths": bstats["in_path"],
      "canyonBuildingsWithin30m": bstats["within_30m"],
      "canyonBuildingsOsmHeight": bstats["osm_heights"],
      "cottonwoodSkiLifts": len(lifts),
      "alpineLakes": len(lakes),
    },
    "highwayIntersectionStats": dist_stats,
    "reliefShading": relief_source,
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
        "name": "USGS 3DEP elevation service (1 m lidar)",
        "url": URLS["dem_3dep"],
        "notes": "Exported in EPSG:26912 at 1 m from the 3DEP lidar projects covering the area (UT Central QL1 2018, UT Statewide North Central 2020, USFS R4 2023), then area-averaged: 5 m (4560 x 4560) for slope, aspect, sky view and path statistics; 3 m (7600 x 7600) for relief, surface normals and path outlines; 6 m for the slope layer; and sampled at 12 m (1901 x 1901 vertices) for the browser terrain mesh.",
      },
      {
        "name": f"USFS NLCD Tree Canopy Cover {CANOPY_YEAR} (v2025-6)",
        "url": URLS["canopy_usfs"],
        "notes": "Percent tree canopy cover at 30 m, exported in EPSG:26912 on the mesh grid. It sets where the terrain shows forest. Snow and bare rock in the scene are drawn from elevation and slope rules, not observed snow cover.",
      },
      *road_and_canyon_sources(),
      {
        "name": "UGRC Utah Ski Area Boundaries",
        "url": URLS["ski_areas_ugrc"],
        "notes": "Alta, Snowbird, Solitude, and Brighton resort boundaries.",
      },
      {
        "name": "UGRC Utah GNIS Place Names",
        "url": URLS["gnis_ugrc"],
        "notes": "Summit locations (TYPE='Summit'). GNIS spells Kessler Peak as 'Kesler Peak'; elevations in the scene are sampled from the 5 m lidar grid.",
      },
      {
        "name": "UGRC Utah Buildings (Salt Lake County canyons)",
        "url": URLS["buildings_ugrc"],
        "notes": (
          f"{bstats['total']} canyon building footprints in Salt Lake County above 1,620 m elevation "
          f"(excluding valley cities); {bstats['in_path']} intersect mapped avalanche path polygons and "
          f"{bstats['within_30m']} sit within 30 m."
        ),
      },
      {
        "name": "OpenStreetMap North America Buildings (names and heights)",
        "url": URLS["buildings_osm"],
        "notes": (
          f"Cross-referenced by footprint overlap to supply building names ({bstats['osm_named']}) and "
          f"tagged heights or floor counts ({bstats['osm_heights']}). Buildings without a lidar roof use "
          "schematic heights scaled from footprint area."
        ),
      },
      {
        "name": "UGRC Utah Ski Lifts",
        "url": URLS["ski_lifts_ugrc"],
        "notes": f"{len(lifts)} lifts across Alta, Snowbird, Solitude, and Brighton.",
      },
      {
        "name": "UGRC Utah Lakes (NHD)",
        "url": URLS["lakes_ugrc"],
        "notes": f"{len(lakes)} perennial lakes and reservoirs of at least 5,000 m^2.",
      },
    ],
    "knownOmissions": [
      "No snowshed polygon or tunnel vector was available from UGRC UtahRoads or reachable Overpass API mirrors; none were fabricated."
    ],
  }
  sources_json = OUT_DIR / "sources.json"
  sources_json.write_text(json.dumps(sources_payload, indent=2), encoding="utf-8")
  print(f"Wrote {sources_json.name}: {sources_json.stat().st_size/1024:.1f} KB")

  # The repo's pre-commit hook rejects files over 5 MB
  total = 0
  for p in sorted(OUT_DIR.iterdir()):
    if p.is_file() and p.name != "prepare.py":
      sz = p.stat().st_size
      total += sz
      assert sz < 5 * 1024 * 1024, f"{p.name} exceeds 5 MB ({sz} bytes)"
  print(f"ALL ASSERTIONS PASSED. Total generated asset size: {total/1024/1024:.2f} MB")


if __name__ == "__main__":
  import argparse

  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument(
    "--eduard-relief",
    type=pathlib.Path,
    help="8-bit grey Eduard export on the 7600 x 7600 (3 m) surface grid; replaces the computed relief",
  )
  parser.add_argument(
    "--context-only",
    action="store_true",
    help="Refresh canyon buildings, ski lifts, and alpine lakes without rebuilding lidar/Eduard textures",
  )
  parser.add_argument(
    "--canyons-only",
    action="store_true",
    help="Refresh roads, canyon names, and highway distances without lidar or textures",
  )
  args = parser.parse_args()
  try:
    main(args.eduard_relief, args.context_only, args.canyons_only)
  except Exception as exc:
    print(f"ERROR: {exc}", file=sys.stderr)
    raise
