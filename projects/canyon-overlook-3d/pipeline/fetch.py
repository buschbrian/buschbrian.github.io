"""Get the source grids for the Canyon Overlook scene. Run this first.

python fetch.py WORK
Reads USGS 3DEP elevation, USGS lidar points and USDA NAIP photographs over the network. Needs GDAL.
All grids are UTM zone 12N (EPSG:26912), in meters.
"""
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from pyproj import Transformer

work = Path(sys.argv[1])
work.mkdir(parents=True, exist_ok=True)
plan = json.loads((Path(__file__).parent / "plan.json").read_text())
S3 = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation"
CLOUD = "https://planetarycomputer.microsoft.com/api"
QUIET = {**os.environ, "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": "5", "VSI_CACHE": "TRUE", "GDAL_HTTP_MULTIPLEX": "YES", "GDAL_NUM_THREADS": "ALL_CPUS"}


def warp(sources, box, step, out, how, extra=()):
  if out.exists():
    return
  part = out.with_suffix(".part.tif")
  subprocess.run(["gdalwarp", "-q", "-overwrite", "-t_srs", "EPSG:26912", "-te", *map(str, box), "-tr", str(step), str(step),
                  "-r", how, "-multi", "-wo", "NUM_THREADS=ALL_CPUS", "-co", "COMPRESS=DEFLATE", *extra, *sources, str(part)], check=True, env=QUIET)
  part.rename(out)
  print(out.name, flush=True)


def lidar(box):
  """1 meter tiles over a box. The first survey in plan.json ends up on top."""
  names = []
  for survey in reversed(plan["surveys"]):
    for e in range(box[0] // 10000, box[2] // 10000 + 1):
      for n in range(box[1] // 10000 + 1, box[3] // 10000 + 2):
        for name in (f"USGS_one_meter_x{e}y{n}_{survey}.tif", f"USGS_1M_12_x{e}y{n}_{survey}.tif"):
          url = f"{S3}/1m/Projects/{survey}/TIFF/{name}"
          try:
            urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30)
            names.append("/vsicurl/" + url)
          except urllib.error.HTTPError as error:
            if error.code not in (403, 404):
              raise
  return names


def token(name):
  with urllib.request.urlopen(f"{CLOUD}/sas/v1/token/{name}", timeout=60) as reply:
    return json.load(reply)["token"]


def search(collection, box, when=None):
  corners = Transformer.from_crs(26912, 4326, always_xy=True).transform_bounds(*box)
  ask = {"collections": collection, "bbox": ",".join(map(str, corners)), "limit": 500}
  if when:
    ask["datetime"] = when
  with urllib.request.urlopen(f"{CLOUD}/stac/v1/search?" + urllib.parse.urlencode(ask), timeout=60) as reply:
    return json.load(reply)["features"]


def naip(box, step, out):
  """USDA NAIP from the public copy on Microsoft Planetary Computer: the newest photograph of each quarter quad, read side by side."""
  if out.exists():
    return
  newest = {}
  for f in sorted(search("naip", box, f"{plan['naip'] - 3}-01-01/{plan['naip']}-12-31"), key=lambda f: f["properties"]["datetime"]):
    newest["_".join(f["id"].split("_")[2:4])] = f["assets"]["image"]["href"]
  key = token("naip")
  how = "bilinear" if step < 1 else "average"

  def one(item):
    quad, url = item
    piece = work / f"{out.stem}-{quad}.piece.tif"
    warp(["/vsicurl/" + url + "?" + key], box, step, piece, how, ["-b", "1", "-b", "2", "-b", "3", "-b", "4", "-dstnodata", "0"])
    return piece

  with ThreadPoolExecutor(6) as pool:
    pieces = list(pool.map(one, sorted(newest.items())))
  warp([str(p) for p in pieces], box, step, out, "near", ["-srcnodata", "0"])
  for p in pieces:
    p.unlink()


def points(box):
  """The lidar points of the 2016 Zion survey over a box, in strips 500 m wide. They are used for the trees.

  The denser part of the survey (QL1) ends at 327,285 m east. The other part (QL2) fills in from there.
  Long reads of a whole tile tend to stall, so each strip is its own download.
  """
  key = token("usgslidareuwest/usgs-3dep-copc")
  west, south, east, north = box

  def one(job):
    f, left = job
    out = work / f"{f['id']}.{left}.laz"
    if out.exists():
      return
    part = out.with_suffix(".part")
    steps = [{"type": "readers.copc", "filename": f["assets"]["data"]["href"] + "?" + key, "requests": 6, "bounds": f"([{left},{min(left + 500, east)}],[{south},{north}])/EPSG:26912"},
             {"type": "writers.las", "filename": str(part), "compression": "lazrs", "forward": "all"}]
    subprocess.run(["pdal", "pipeline", "--stdin"], input=json.dumps(steps), text=True, check=True)
    part.rename(out)
    print(out.name, flush=True)

  jobs = []
  for f in search("3dep-lidar-copc", box):
    if "ZionNP_QL1" in f["id"] or "ZionNP_QL2_2016_12SUG270" in f["id"]:
      w, _, e, _ = Transformer.from_crs(4326, 26912, always_xy=True).transform_bounds(*(f["bbox"] if len(f["bbox"]) == 4 else f["bbox"][:2] + f["bbox"][3:5]))
      jobs += [(f, left) for left in range(west, east, 500) if left < e and left + 500 > w]
  with ThreadPoolExecutor(5) as pool:
    list(pool.map(one, jobs))


HEIGHTS = ["-ot", "Float32", "-dstnodata", "-9999"]


def ground():
  tiles = lidar(plan["mid"])
  print([t.split("/")[-1] for t in tiles], flush=True)
  warp(tiles, plan["near"], 1, work / "near.tif", "bilinear", HEIGHTS)
  warp(tiles, plan["mid"], 2, work / "mid.tif", "average", HEIGHTS)


def sight():
  """The surface for the viewsheds: 2 m cells out to 5 miles from the whole trail, lidar over the 10 m model."""
  thirds = [f"/vsicurl/{S3}/13/TIFF/current/n38w{w}/USGS_13_n38w{w}.tif" for w in (113, 114)]
  warp(thirds, plan["sight"], 2, work / "sight-10m.tif", "bilinear", HEIGHTS)
  warp(lidar(plan["sight"]), plan["sight"], 2, work / "sight-lidar.tif", "average", HEIGHTS)


def around():
  thirds = [f"/vsicurl/{S3}/13/TIFF/current/n{n}w{w}/USGS_13_n{n}w{w}.tif" for n in (38, 37) for w in (113, 114)]
  warp(thirds[:2], plan["mid"], 10, work / "mid-10m.tif", "bilinear", HEIGHTS)
  warp(thirds, plan["region"], 20, work / "region.tif", "average", HEIGHTS)
  ones = [f"/vsicurl/{S3}/1/TIFF/current/n{n}w{w}/USGS_1_n{n}w{w}.tif" for n in range(36, 40) for w in range(112, 116)]
  warp(ones, plan["far"], 200, work / "far.tif", "average", HEIGHTS)


# The sources do not depend on each other, and most of the time is spent waiting for the network.
with ThreadPoolExecutor(7) as jobs:
  waiting = [jobs.submit(ground), jobs.submit(sight), jobs.submit(around), jobs.submit(points, plan["near"]), jobs.submit(naip, plan["near"], 0.9, work / "near-naip.tif"),
             jobs.submit(naip, plan["mid"], 3, work / "mid-naip.tif"), jobs.submit(naip, plan["region"], 15, work / "region-naip.tif")]
  for job in waiting:
    job.result()
