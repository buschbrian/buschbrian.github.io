#!/usr/bin/env python3
"""Rebuild the canyon buildings with real roof shapes, using Roofer and lidar.

Reads the footprints in buildings.json, reads the USGS 3DEP lidar points over
each one from the public Entwine store, and runs Roofer
(https://github.com/3DBAG/roofer, tested with 1.0.0) to build LoD 2.2 roofs.
The roof faces go back into buildings.json. Run it after prepare.py has
refreshed the footprints.

Needs the pdal and roofer commands, plus numpy, scipy, shapely, pyproj and
laspy[lazrs].

  python roofs.py --roofer path/to/roofer --with-2020
"""

from __future__ import annotations

import argparse
import json
import pathlib
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

import laspy
import numpy as np
from pyproj import Transformer
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import MultiPolygon, Polygon, box
from shapely.ops import unary_union

HERE = pathlib.Path(__file__).resolve().parent
CACHE = HERE / ".cache" / "roofs"
WEST, SOUTH = 432600.0, 4484200.0
TILE = 300.0
GROUND, ROOF = 2, 6
MAX_RMSE = 1.0  # meters; a worse fit is usually trees over the roof
MIN_SHOWN = 2.5  # meters of roof kept above the uphill corner, so no building is buried
EPT = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{}/ept.json"
# The newer survey comes first. It labels roofs as class 6. The 2018 survey
# does not, so its roofs are the unlabeled points that stand above the ground.
SURVEYS = [
  (2023, "NV_USFSR4_2_D23", "Classification == 2 || Classification == 6"),
  (2018, "USGS_LPC_UT_Central_QL1_B1_2018_LAS_2019",
   "Classification == 2 || (Classification == 1 && ReturnNumber == NumberOfReturns)"),
  (2020, None, None),
]
FILES_2020 = ("https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/UT_StatewideNCentral_2020_A20/"
              "UT_StatewideNCentral_2_2020/LAZ/USGS_LPC_UT_StatewideNCentral_2020_A20_{}.laz")


def fetch_tile(year: int, name: str, keep: str, tx: int, ty: int) -> pathlib.Path:
  """Save one tile of lidar points in UTM 12N and return its path."""
  out = CACHE / f"{year}-{tx}-{ty}.laz"
  if out.exists():
    return out
  x0, y0 = WEST + tx * TILE - 15, SOUTH + ty * TILE - 15
  x1, y1 = x0 + TILE + 30, y0 + TILE + 30
  mx, my = Transformer.from_crs(26912, 3857, always_xy=True).transform([x0, x1, x0, x1], [y0, y0, y1, y1])
  part = out.with_suffix(".part.laz")
  pipe = {"pipeline": [
    {"type": "readers.ept", "filename": EPT.format(name),
     "bounds": f"([{min(mx)},{max(mx)}],[{min(my)},{max(my)}])"},
    {"type": "filters.expression", "expression": keep},
    {"type": "filters.reprojection", "out_srs": "EPSG:26912"},
    {"type": "writers.las", "filename": str(part), "a_srs": "EPSG:26912",
     "offset_x": 440000, "offset_y": 4490000, "scale_x": 0.01, "scale_y": 0.01, "scale_z": 0.01},
  ]}
  for _ in range(4):  # the public store drops a read now and then
    done = subprocess.run(["pdal", "pipeline", "--stdin"], input=json.dumps(pipe), text=True, capture_output=True)
    if done.returncode == 0:
      part.replace(out)
      return out
  raise RuntimeError(f"pdal failed on {year} tile {tx},{ty}: {done.stderr[-400:]}")


def fetch_files(todo) -> None:
  """Cut the 2020 survey, which is only published as whole 1 km files, down to the tiles still needed."""
  want = defaultdict(list)
  for tx, ty in todo:
    if (CACHE / f"2020-{tx}-{ty}.laz").exists():
      continue
    x0, y0 = WEST + tx * TILE - 15, SOUTH + ty * TILE - 15
    for east in {int(x0 // 1000), int((x0 + TILE + 30) // 1000)}:
      for north in {int(y0 // 1000), int((y0 + TILE + 30) // 1000)}:
        want[(east, north)].append((tx, ty, x0, y0))
  parts = defaultdict(list)

  def cut(item) -> None:
    (east, north), cuts = item
    square = "12TV" + ("K" if north < 4500 else "L")
    url = FILES_2020.format(f"{square}{east % 100:02d}{north % 100:02d}")
    with tempfile.TemporaryDirectory() as tmp:
      whole = pathlib.Path(tmp) / "whole.laz"
      for tries in range(5):
        try:
          urllib.request.urlretrieve(url, whole)
          break
        except urllib.error.HTTPError as err:
          if err.code == 404:
            break
        except OSError:
          if tries == 4:
            raise
      if not whole.exists():
        print(f"  no 2020 file {square}{east % 100:02d}{north % 100:02d}", flush=True)
        return
      with laspy.open(whole) as src:
        for chunk in src.chunk_iterator(500_000):
          kind = np.asarray(chunk.classification)
          last = np.asarray(chunk.return_number) == np.asarray(chunk.number_of_returns)
          keep = (kind == GROUND) | (kind == ROOF) | ((kind == 1) & last)
          points = np.column_stack([chunk.x[keep], chunk.y[keep], chunk.z[keep], kind[keep]]).astype(np.float64)
          for tx, ty, x0, y0 in cuts:
            inside = ((points[:, 0] >= x0) & (points[:, 0] < x0 + TILE + 30)
                      & (points[:, 1] >= y0) & (points[:, 1] < y0 + TILE + 30))
            if inside.any():
              parts[(tx, ty)].append(points[inside])
    print(f"  read 2020 file {square}{east % 100:02d}{north % 100:02d}", flush=True)

  print(f"  {len(want)} files from the 2020 survey", flush=True)
  with ThreadPoolExecutor(6) as pool:
    list(pool.map(cut, sorted(want.items())))
  for tx, ty in {(c[0], c[1]) for cuts in want.values() for c in cuts}:
    write_las(CACHE / f"2020-{tx}-{ty}.laz", np.vstack(parts.get((tx, ty)) or [np.empty((0, 4))]))


def near(points: np.ndarray, foot: Polygon, reach: float) -> np.ndarray:
  x0, y0, x1, y1 = foot.bounds
  return points[(points[:, 0] > x0 - reach) & (points[:, 0] < x1 + reach)
                & (points[:, 1] > y0 - reach) & (points[:, 1] < y1 + reach)]


def unmapped_roofs(tile: tuple[int, int], points: np.ndarray, known: Polygon | MultiPolygon) -> list[list[list[float]]]:
  """Outline labeled roofs of at least 40 square meters that no county footprint covers."""
  cell, n = 0.5, int(TILE / 0.5)
  x0, y0 = WEST + tile[0] * TILE, SOUTH + tile[1] * TILE
  roof = points[points[:, 3] == ROOF]
  col, row = ((roof[:, 0] - x0) / cell + 30).astype(int), ((roof[:, 1] - y0) / cell + 30).astype(int)
  size = n + 60
  ok = (col >= 0) & (row >= 0) & (col < size) & (row < size)
  grid = np.zeros((size, size), bool)
  grid[row[ok], col[ok]] = True
  grid = ndimage.binary_opening(ndimage.binary_closing(grid, iterations=2), iterations=3)
  gx = x0 + (np.arange(size) - 29.5) * cell
  gy = y0 + (np.arange(size) - 29.5) * cell
  grid &= ~contains_xy(known, *np.meshgrid(gx, gy))
  grid = ndimage.binary_opening(grid, iterations=3)
  labels, count = ndimage.label(grid)
  rings = []
  for k in range(1, count + 1):
    rows, cols = np.nonzero(labels == k)
    if len(rows) * cell * cell < 40:
      continue
    # Neighboring tiles overlap, so a roof belongs to the tile that holds its center
    if not (x0 <= gx[cols].mean() < x0 + TILE and y0 <= gy[rows].mean() < y0 + TILE):
      continue
    shape = unary_union([box(gx[c] - cell / 2, gy[r] - cell / 2, gx[c] + cell / 2, gy[r] + cell / 2)
                         for r, c in zip(rows, cols)]).simplify(0.8)
    if isinstance(shape, Polygon):
      rings.append([[round(x - WEST, 1), round(y - SOUTH, 1)] for x, y in shape.exterior.coords[:-1]])
  return rings


def write_las(path: pathlib.Path, points: np.ndarray) -> None:
  las = laspy.create(point_format=6, file_version="1.4")
  las.header.offsets, las.header.scales = [440000, 4490000, 0], [0.01, 0.01, 0.01]
  las.x, las.y, las.z = points[:, 0], points[:, 1], points[:, 2]
  las.classification = points[:, 3].astype(np.uint8)
  las.write(path)


def gather(year: int, group: list[dict], tile: pathlib.Path):
  """Return the ground and roof points around one tile's buildings, and which buildings have enough."""
  las = laspy.read(tile)
  points = np.column_stack([las.x, las.y, las.z, np.asarray(las.classification)]).astype(np.float64)
  ready, keep = [], []
  for b in group:
    ring = np.array(b["r"]) + [WEST, SOUTH]
    foot = Polygon(ring).buffer(0)
    around = near(points, foot, 12)
    ground = around[around[:, 3] == GROUND]
    if not isinstance(foot, Polygon) or len(ground) < 10:
      continue
    tree = cKDTree(ground[:, :2])
    roof = around[around[:, 3] != GROUND]
    if (contains_xy(foot, ground[:, 0], ground[:, 1]).sum() > foot.area
        and contains_xy(foot, roof[:, 0], roof[:, 1]).sum() < 0.5 * foot.area):
      b["e"] = 1  # the survey shows bare ground here, so there is nothing to draw
      continue
    b.pop("e", None)
    if len(roof):
      above = roof[:, 2] - ground[tree.query(roof[:, :2])[1], 2]
      roof = roof[(above > 1.8) & contains_xy(foot.buffer(0.5), roof[:, 0], roof[:, 1])]
    if len(roof) < max(30, 2 * foot.area):
      continue
    # Heights are kept above the ground at the uphill corner, where the map sets each building.
    corners = np.median(ground[tree.query(ring, k=5)[1], 2], axis=1)
    b["base"] = float(corners.max())
    roof[:, 3] = ROOF
    keep += [ground, roof]
    ready.append(b)
  return ready, (np.unique(np.vstack(keep), axis=0) if keep else None)


def run_roofer(roofer: str, year: int, ready: list[dict]) -> dict[int, dict]:
  work = CACHE / f"run-{year}"
  feats = [{"type": "Feature", "properties": {"bid": b["id"]}, "geometry": {
    "type": "Polygon", "coordinates": [[[x + WEST, y + SOUTH] for x, y in b["r"] + b["r"][:1]]]}} for b in ready]
  (work / "footprints.geojson").write_text(json.dumps({
    "type": "FeatureCollection", "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:EPSG::26912"}},
    "features": feats}))
  subprocess.run([roofer, "--id-attribute", "bid", "--srs", "EPSG:26912", "--lod22", str(work / "points"),
                  str(work / "footprints.geojson"), str(work / "out")], check=True, cwd=work)
  found = {}
  for path in sorted((work / "out").rglob("*.jsonl")):
    head = None
    for line in path.read_text(encoding="utf-8").splitlines():
      item = json.loads(line)
      if item["type"] == "CityJSON":
        head = item["transform"]
      elif item["type"] == "CityJSONFeature":
        verts = np.array(item["vertices"]) * head["scale"] + head["translate"] if item["vertices"] else None
        faces, attrs = [], {}
        for obj in item["CityObjects"].values():
          attrs.update(obj.get("attributes") or {})
          for geom in obj.get("geometry") or []:
            if str(geom.get("lod")) != "2.2":
              continue
            kinds = geom["semantics"]["surfaces"]
            for shell, values in zip(geom["boundaries"], geom["semantics"]["values"]):
              faces += [[verts[r] for r in face] for face, v in zip(shell, values)
                        if v is not None and kinds[v]["type"] == "RoofSurface"]
        found[int(attrs["bid"])] = {"faces": faces, "attrs": attrs}
  return found


def cite(entries: list[dict]) -> None:
  """Record these sources in sources.json, replacing earlier entries of the same name."""
  path = HERE / "sources.json"
  src = json.loads(path.read_text(encoding="utf-8"))
  names = {e["name"] for e in entries}
  src["sources"] = [s for s in src["sources"] if s["name"] not in names] + entries
  path.write_text(json.dumps(src, indent=2), encoding="utf-8", newline="\n")


def main() -> None:
  parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
  parser.add_argument("--roofer", default="roofer", help="path to the roofer command")
  parser.add_argument("--with-2020", action="store_true", help="also read the 2020 survey (a 7 GB download)")
  args = parser.parse_args()
  roofer, with_2020 = args.roofer, args.with_2020
  CACHE.mkdir(parents=True, exist_ok=True)
  path = HERE / "buildings.json"
  data = json.loads(path.read_text(encoding="utf-8"))
  buildings = [b for b in data["buildings"] if "x" not in b]
  known = [Polygon(np.array(b["r"]) + [WEST, SOUTH]).buffer(1.0) for b in buildings]
  slides = unary_union([Polygon(ring).buffer(0) for p in json.loads((HERE / "paths.json").read_text(encoding="utf-8"))["paths"]
                        for ring in p["rings"]])
  todo = defaultdict(list)
  for i, b in enumerate(buildings):
    # h0 keeps the footprint-based height, so the script can run again.
    b["h"] = b.pop("h0", b["h"])
    for key in ("f", "y", "e"):
      b.pop(key, None)
    b["id"] = i
    ring = np.array(b["r"])
    todo[(int(ring[:, 0].mean() // TILE), int(ring[:, 1].mean() // TILE))].append(b)

  misses, modes = [], Counter()
  for year, name, keep in SURVEYS:
    points_dir = CACHE / f"run-{year}" / "points"
    shutil.rmtree(points_dir.parent, ignore_errors=True)
    points_dir.mkdir(parents=True)
    if year == 2020:
      if not with_2020:
        break
      fetch_files(todo)
      files = {t: CACHE / f"2020-{t[0]}-{t[1]}.laz" for t in todo}
    else:
      with ThreadPoolExecutor(8) as pool:
        files = dict(zip(todo, pool.map(lambda t: fetch_tile(year, name, keep, *t), todo)))
    if year == 2023:
      for t in todo:
        las = laspy.read(files[t])
        points = np.column_stack([las.x, las.y, las.z, np.asarray(las.classification)]).astype(np.float64)
        frame = box(WEST + t[0] * TILE - 20, SOUTH + t[1] * TILE - 20, WEST + t[0] * TILE + 320, SOUTH + t[1] * TILE + 320)
        covered = unary_union([k for k in known if k.intersects(frame)])
        for ring in unmapped_roofs(t, points, covered) if len(points) else []:
          # x marks an outline taken from the lidar; the county counts leave it out
          b = {"r": ring, "h": 5.5, "in": int(Polygon(ring).buffer(0).intersects(slides)), "x": 1, "id": len(buildings)}
          buildings.append(b)
          todo[t].append(b)
    ready = []
    for t, group in todo.items():
      enough, points = gather(year, group, files[t])
      if enough:
        write_las(points_dir / f"{t[0]}-{t[1]}.las", points)
        ready += enough
    found = run_roofer(roofer, year, ready)
    for b in ready:
      made = found.get(b["id"])
      base = b.pop("base")
      rmse = made["attrs"].get("rf_rmse_lod22") if made else None
      if not made or not made["faces"] or rmse is None or rmse > MAX_RMSE:
        continue
      base -= max(0.0, MIN_SHOWN - (max(v[2] for face in made["faces"] for v in face[0]) - base))
      modes[made["attrs"].get("rf_extrusion_mode")] += 1
      b["f"] = [[[[round(x - WEST, 1), round(y - SOUTH, 1), round(z - base, 1)] for x, y, z in ring]
                 for ring in face] for face in made["faces"]]
      b["h0"], b["h"] = b["h"], round(max(v[2] for face in b["f"] for v in face[0]), 1)
      b["y"] = year
      misses.append(rmse)
    todo = {t: [b for b in group if "f" not in b] for t, group in todo.items()}
    todo = {t: group for t, group in todo.items() if group}
    print(f"{year}: {len(ready)} buildings had enough points, {sum(b.get('y') == year for b in buildings)} roofs built")

  # A lidar outline that Roofer could not build has no other source, so it goes
  buildings = [b for b in buildings if "f" in b or "x" not in b]
  for b in buildings:
    b.pop("id")
    if "f" in b:
      b.pop("e", None)
  data["buildings"] = buildings
  data["stats"].update({
    "roofs_unmapped": sum("x" in b for b in buildings),
    "footprints_bare": sum("e" in b for b in buildings),
    "roofs_2023": sum(b.get("y") == 2023 for b in buildings),
    "roofs_2020": sum(b.get("y") == 2020 for b in buildings),
    "roofs_2018": sum(b.get("y") == 2018 for b in buildings),
    "roofs_schematic": sum("f" not in b and "e" not in b for b in buildings),
    "roof_faces": sum(len(b.get("f", [])) for b in buildings),
    "roof_rmse_median_m": round(float(np.median(misses)), 3),
  })
  path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
  stats = data["stats"]
  cite([{
    "name": "USGS 3DEP lidar point clouds (building roofs)",
    "url": "https://registry.opendata.aws/usgs-lidar/",
    "notes": (
      f"Roof shapes built with Roofer 1.0.0 (https://github.com/3DBAG/roofer): {stats['roofs_2023']} from the 2023 USFS survey, "
      f"{stats['roofs_2020']} from the 2020 statewide survey and {stats['roofs_2018']} from the 2018 Utah Central survey. "
      f"{stats['roofs_unmapped']} of them have no county footprint and use an outline traced from the lidar. "
      f"{stats['footprints_bare']} county footprints sit on bare ground in the lidar and are not drawn. "
      f"{stats['roofs_schematic']} buildings keep a schematic box."
    ),
  }])
  print(json.dumps(data["stats"], indent=2))
  print("extrusion modes:", dict(modes))
  print("RMSE percentiles 50/75/95 (m):", np.percentile(misses, [50, 75, 95]).round(2))


if __name__ == "__main__":
  main()
