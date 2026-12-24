"""Download the source data for ground.py into a working folder outside the repository.

  python3 fetch.py SOURCE

It needs the GDAL command line tools. The geologic maps are 880 MB and the elevation windows 330 MB.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys
import urllib.request
import zipfile

from frame import MAPS

UGS = "https://ugspub.nr.utah.gov/publications/"
USGS = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/{0}/USGS_13_{0}.tif"
WINDOWS = {  # west, north, east, south in degrees
  "n39w111": (-111.0006, 39.0006, -110.1, 38.35), "n39w112": (-111.35, 39.0006, -110.9994, 38.35),
  "n40w111": (-111.0006, 39.42, -110.1, 38.9994), "n40w112": (-111.35, 39.42, -110.9994, 38.9994),
}
source = Path(sys.argv[1])


def geology(path):
  file = source / Path(path).name
  if not file.exists():
    part = file.with_suffix(".part")
    urllib.request.urlretrieve(UGS + path, part)
    part.rename(file)
  with zipfile.ZipFile(file) as z:
    z.extractall(source / "x" / file.stem)
  return file.name


def elevation(tile):
  out = source / "dem" / f"{tile}.tif"
  out.parent.mkdir(parents=True, exist_ok=True)
  if not out.exists():
    window = [str(v) for v in WINDOWS[tile]]
    subprocess.run(["gdal_translate", "-q", "--config", "GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR", "-projwin", *window,
                    "-co", "COMPRESS=DEFLATE", "-co", "PREDICTOR=3", USGS.format(tile), str(out)], check=True)
  return out.name


source.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(8) as pool:
  jobs = [pool.submit(geology, path) for path, _ in MAPS.values()] + [pool.submit(elevation, tile) for tile in WINDOWS]
  for job in jobs:
    print(job.result(), flush=True)
