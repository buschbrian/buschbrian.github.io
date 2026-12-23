"""Get the source grids for the Moab exposure scene. Run first, then build.py.

python fetch.py WORK
Reads USGS 3DEP elevation and USGS NAIP imagery over the network and writes GeoTIFFs to WORK.
All grids are UTM zone 12N (EPSG:26912), in meters.
"""
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

from pyproj import Transformer

work = Path(sys.argv[1])
work.mkdir(parents=True, exist_ok=True)
here = Path(__file__).parent
plan = json.loads((here / "places.json").read_text())
S3 = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation"
API = "https://tnmaccess.nationalmap.gov/api/v1/products"
CLOUD = "https://planetarycomputer.microsoft.com/api"
QUIET = {**os.environ, "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": "5", "VSI_CACHE": "TRUE", "GDAL_HTTP_MULTIPLEX": "YES", "GDAL_NUM_THREADS": "ALL_CPUS"}


def warp(sources, box, step, out, how="average"):
  if out.exists():
    return
  part = out.with_suffix(".part.tif")
  subprocess.run(["gdalwarp", "-q", "-overwrite", "-t_srs", "EPSG:26912", "-te", *map(str, box), "-tr", str(step), str(step),
                  "-r", how, "-multi", "-wo", "NUM_THREADS=ALL_CPUS", "-ot", "Float32", "-dstnodata", "-9999",
                  "-co", "COMPRESS=DEFLATE", *sources, str(part)], check=True,
                 env=QUIET)
  part.rename(out)
  print(out.name, flush=True)


def lidar(x, y, half):
  """1 meter tiles over a square, in the order of plan["surveys"], so the first survey ends up on top."""
  names = []
  for survey in reversed(plan["surveys"]):
    for e in range(int((x - half) // 10000), int((x + half) // 10000) + 1):
      for n in range(int((y - half) // 10000) + 1, int((y + half) // 10000) + 2):
        name = f"USGS_1M_12_x{e}y{n}_{survey}.tif"
        url = f"{S3}/1m/Projects/{survey}/TIFF/{name}"
        try:
          urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30)
          names.append("/vsicurl/" + url)
        except urllib.error.HTTPError as error:
          if error.code not in (403, 404):
            raise
  return names


def naip(box, step, out, since=plan["naip"]):
  """USDA NAIP from the public copy on Microsoft Planetary Computer. Its files hold small copies, so wide views are quick."""
  if out.exists():
    return
  corners = Transformer.from_crs(26912, 4326, always_xy=True).transform_bounds(*box)
  ask = {"collections": "naip", "bbox": ",".join(map(str, corners)), "datetime": f"{since}-01-01/{plan['naip']}-12-31", "limit": 1000}
  with urllib.request.urlopen(f"{CLOUD}/stac/v1/search?" + urllib.parse.urlencode(ask), timeout=60) as reply:
    files = sorted(f["assets"]["image"]["href"] for f in json.load(reply)["features"])
  with urllib.request.urlopen(f"{CLOUD}/sas/v1/token/naip", timeout=60) as reply:
    token = json.load(reply)["token"]
  signed = ["/vsicurl/" + f + "?" + token for f in files]
  part = out.with_suffix(".part.tif")
  subprocess.run(["gdalwarp", "-q", "-overwrite", "-t_srs", "EPSG:26912", "-te", *map(str, box), "-tr", str(step), str(step), "-r", "bilinear" if step < 1 else "average",
                  "-b", "1", "-b", "2", "-b", "3", "-b", "4", "-multi", "-wo", "NUM_THREADS=ALL_CPUS", *signed, str(part)], check=True, env=QUIET)
  part.rename(out)
  print(out.name, len(files), "photographs", flush=True)


def far_color(box, out):
  """NASA Blue Marble, 500 m, for the land beyond the map. It is only seen through haze."""
  if out.exists():
    return
  w, s, e, n = -112.2, 36.8, -107.4, 40.2
  ask = {"SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.1.1", "LAYERS": "BlueMarble_NextGeneration", "STYLES": "", "SRS": "EPSG:4326",
         "BBOX": f"{w},{s},{e},{n}", "WIDTH": 1440, "HEIGHT": 1020, "FORMAT": "image/png", "TIME": "2004-09-01"}
  raw = out.with_suffix(".png")
  with urllib.request.urlopen("https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?" + urllib.parse.urlencode(ask), timeout=120) as reply:
    raw.write_bytes(reply.read())
  placed = out.with_suffix(".vrt")
  subprocess.run(["gdal_translate", "-q", "-of", "VRT", "-a_srs", "EPSG:4326", "-a_ullr", *map(str, (w, n, e, s)), str(raw), str(placed)], check=True)
  subprocess.run(["gdalwarp", "-q", "-overwrite", "-t_srs", "EPSG:26912", "-te", *map(str, box), "-tr", "400", "400", "-r", "cubic", str(placed), str(out)], check=True)
  print(out.name, flush=True)


thirds = [f"/vsicurl/{S3}/13/TIFF/historical/{t}/USGS_13_{t}_20260630.tif" for t in ("n39w110", "n39w111")]
warp(thirds, plan["region"], 10, work / "region.tif", "bilinear")
ones = [f"/vsicurl/{S3}/1/TIFF/current/n{n}w{w}/USGS_1_n{n}w{w}.tif" for n in range(37, 42) for w in range(108, 113)]
warp(ones, plan["far"], 200, work / "far.tif")
far_color(plan["far"], work / "far-color.tif")
for p in plan["places"]:
  x, y = p["center"]
  square = lambda half: (x - half, y - half, x + half, y + half)
  if not (work / f"{p['id']}-1m.tif").exists():
    tiles = lidar(x, y, 5100)
    print(p["id"], [t.split("/")[-1] for t in tiles], flush=True)
    warp(tiles, square(5100), 2, work / f"{p['id']}-2m.tif")
    warp(tiles, square(1100 + p.get("within", 0)), 1, work / f"{p['id']}-1m.tif", "bilinear")
  naip(square(4096), 4, work / f"{p['id']}-mid-naip.tif")
  naip(square(768), 0.75, work / f"{p['id']}-near-naip.tif")
naip(plan["region"], 30, work / "region-naip.tif", 2021)  # an older photograph shows only where 2024 has a gap
