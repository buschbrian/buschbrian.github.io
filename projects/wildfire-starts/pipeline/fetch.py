"""Get the source files for the wildfire starts scene. Run first, then build.py.

python fetch.py WORK [records] [burns] [lines] [land] [color] [strikes] [radar]
With no part named, it gets them all. Each part skips files that are already in WORK, so parts can run at the same time.
"""
import datetime as dt
import gzip
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

work = Path(sys.argv[1])
work.mkdir(parents=True, exist_ok=True)
plan = json.loads((Path(__file__).parent / "plan.json").read_text())
W, S, E, N = plan["lonlat"]
FIRES = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_FireOccurrenceCurrentEdition_01/MapServer/0"
BURNS = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MTBS_01/MapServer"
UTAH = "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahStateBoundary/FeatureServer/0"
TIGER = "https://www2.census.gov/geo/tiger/TIGER2024"
USGS = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/current"
MRMS = "https://noaa-mrms-pds.s3.amazonaws.com"
BOX = {"geometry": f"{W},{S},{E},{N}", "geometryType": "esriGeometryEnvelope", "inSR": 4326, "spatialRel": "esriSpatialRelIntersects"}


def read(url, ask=None, tries=5):
  if ask:
    url += "?" + urllib.parse.urlencode(ask)
  for k in range(tries):
    try:
      with urllib.request.urlopen(url, timeout=90) as reply:
        return reply.read()
    except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
      if k == tries - 1 or getattr(error, "code", 0) in (403, 404):
        raise
      time.sleep(2 + k)


def keep(name, make):
  path = work / name
  if not path.exists():
    part = path.with_name(path.name + ".part")
    part.write_bytes(make())
    part.rename(path)
    print(name, path.stat().st_size, flush=True)
  return path


def records():
  """Every fire record near Utah from the Forest Service map service of the FPA FOD, 7th edition."""
  def make():
    ask = {"f": "json", "where": "1=1", **BOX}
    n = json.loads(read(FIRES + "/query", {**ask, "returnCountOnly": "true"}))["count"]
    page = lambda o: [f["attributes"] for f in json.loads(read(FIRES + "/query", {**ask, "outFields": "*", "returnGeometry": "false", "orderByFields": "objectid", "resultOffset": o, "resultRecordCount": 2000}))["features"]]
    with ThreadPoolExecutor(4) as pool:
      rows = [r for part in pool.map(page, range(0, n, 2000)) for r in part]
    assert len(rows) == n
    return json.dumps(rows).encode()
  keep("records.json", make)
  keep("utah.geojson", lambda: read(UTAH + "/query", {"where": "1=1", "outFields": "*", "outSR": 4326, "f": "geojson"}))


def burns():
  """Mapped edges of the large fires, from Monitoring Trends in Burn Severity."""
  def make():
    layers = [f["id"] for f in json.loads(read(BURNS, {"f": "json"}))["layers"] if f["name"].endswith(" Burned Area Boundaries") and 1992 <= int(f["name"][:4]) <= 2024]
    assert len(layers) == 33
    def one(layer):
      ask = {"f": "geojson", "where": "1=1", **BOX, "outSR": 4326, "outFields": "fire_id,fire_name,year,startmonth,startday,fire_type,acres", "resultRecordCount": 100, "geometryPrecision": 5}
      out = []
      while True:
        got = json.loads(read(f"{BURNS}/{layer}/query", {**ask, "resultOffset": len(out)}))["features"]
        out += got
        if len(got) < 100:
          return out
    with ThreadPoolExecutor(6) as pool:
      return json.dumps({"type": "FeatureCollection", "features": [f for part in pool.map(one, layers) for f in part]}).encode()
  keep("burns.geojson", make)


def lines():
  """Highways and town centers from the U.S. Census Bureau."""
  keep("roads.zip", lambda: read(f"{TIGER}/PRISECROADS/tl_2024_49_prisecroads.zip"))
  keep("towns.zip", lambda: read(f"{TIGER}/PLACE/tl_2024_49_place.zip"))
  keep("water.zip", lambda: read("https://naciscdn.org/naturalearth/10m/physical/ne_10m_lakes.zip"))


def warp(sources, step, out, how):
  if (work / out).exists():
    return
  part = work / (out + ".part.tif")
  x0, y0, x1, y1 = plan["box"]
  subprocess.run(["gdalwarp", "-q", "-overwrite", "-t_srs", plan["crs"], "-te", *map(str, (x0, y0, x1, y1)), "-tr", str(step), str(step), "-r", how, "-multi",
                  "-wo", "NUM_THREADS=ALL_CPUS", "-co", "COMPRESS=DEFLATE", *sources, str(part)], check=True,
                 env={**os.environ, "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": "5", "VSI_CACHE": "TRUE", "GDAL_HTTP_MULTIPLEX": "YES", "GDAL_NUM_THREADS": "ALL_CPUS"})
  part.rename(work / out)
  print(out, flush=True)


def land():
  """USGS 3DEP elevation, 1 arc-second, averaged. The tiles hold small copies, so this reads only part of each."""
  tiles = [f"/vsicurl/{USGS}/n{n}w{w}/USGS_1_n{n}w{w}.tif" for n in range(37, 44) for w in range(109, 116)]
  warp(tiles, plan["cell"], "land.tif", "average")


def color():
  """NASA Blue Marble, about 500 m, for the color of the ground."""
  ask = {"SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.1.1", "LAYERS": "BlueMarble_NextGeneration", "STYLES": "", "SRS": "EPSG:4326", "BBOX": f"{W},{S},{E},{N}",
         "WIDTH": round((E - W) * 240), "HEIGHT": round((N - S) * 240), "FORMAT": "image/png", "TIME": "2004-08-01"}
  raw = keep("color.png", lambda: read("https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi", ask))
  subprocess.run(["gdal_translate", "-q", "-of", "VRT", "-a_srs", "EPSG:4326", "-a_ullr", *map(str, (W, N, E, S)), str(raw), str(work / "color.vrt")], check=True)
  warp([str(work / "color.vrt")], plan["cell"] * 2, "color.tif", "cubic")


def times(step):
  t, end = (dt.datetime.fromisoformat(v) for v in plan["storm"]["utc"])
  while t <= end:
    yield t
    t += dt.timedelta(minutes=step)


def names(product):
  """Every file of one MRMS product in the hours of the storm, with its time."""
  def hour(t):
    text = read(MRMS, {"list-type": 2, "prefix": f"CONUS/{product}/{t:%Y%m%d}/MRMS_{product}_{t:%Y%m%d-%H}", "max-keys": 1000}).decode()
    return [k.split("<")[0] for k in text.split("<Key>")[1:]]
  with ThreadPoolExecutor(8) as pool:
    keys = [k for part in pool.map(hour, times(60)) for k in part]
  return [(dt.datetime.strptime(k[-24:-9], "%Y%m%d-%H%M%S"), k) for k in keys]


def strikes():
  """Ground lightning counted in each 0.01 degree cell in each minute, from NOAA MRMS. The counts come from the National Lightning Detection Network."""
  folder = work / "strikes"
  folder.mkdir(exist_ok=True)
  first, last = (dt.datetime.fromisoformat(v) for v in plan["storm"]["utc"])
  files = [(t, k) for t, k in names("NLDN_CG_001min_AvgDensity_00.00") if first <= t <= last]
  def one(item):
    path = folder / item[1].split("/")[-1]
    if not path.exists():
      path.write_bytes(read(f"{MRMS}/{item[1]}"))
  with ThreadPoolExecutor(24) as pool:
    list(pool.map(one, files))
  print(len(files), "minutes of", len(list(times(1))), flush=True)


def slice_of_air(job):
  import numpy as np
  import rasterio
  from rasterio.windows import from_bounds
  path, key = job
  if not path.exists():
    with rasterio.MemoryFile(gzip.decompress(read(f"{MRMS}/{key}")), ext=".grib2") as memory, memory.open() as f:
      a = f.read(1, window=from_bounds(W, S, E, N, f.transform).round_offsets().round_lengths())
    np.save(path, np.clip(a, 0, 80).astype("f2"))


def radar():
  """Radar echoes on level slices of the air, from NOAA MRMS. Only the part over Utah is kept."""
  folder = work / "radar"
  folder.mkdir(exist_ok=True)
  jobs = []
  for level in plan["storm"]["levels"]:
    files = names(f"MergedReflectivityQC_{level}")
    for t in times(plan["storm"]["step"]):
      gap, key = min((abs((s - t).total_seconds()), k) for s, k in files)
      assert gap < 300, (level, t)
      jobs.append((folder / f"{t:%Y%m%d-%H%M}_{level}.npy", key))
  with ProcessPoolExecutor(8) as pool:
    for n, _ in enumerate(pool.map(slice_of_air, jobs, chunksize=4)):
      if n % 200 == 0:
        print("radar", n, "of", len(jobs), flush=True)


if __name__ == "__main__":
  for part in sys.argv[2:] or ["records", "burns", "lines", "land", "color", "strikes", "radar"]:
    globals()[part]()
