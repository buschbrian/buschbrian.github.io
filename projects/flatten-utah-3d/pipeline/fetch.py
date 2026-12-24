"""Download the source data into a working folder outside the repository.

  python3 fetch.py SOURCE

It needs the GDAL command line tools. The whole download is about 30 MB.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import subprocess
import sys
import urllib.parse
import urllib.request

UGRC = "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
NGS = "https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/"
LAYERS = {
  "local": (UGRC + "cadastre_spcs2022_low_distortion_zones/FeatureServer/0", "1=1"),
  "regional": (UGRC + "cadastre_spcs2022_regional_zones/FeatureServer/0", "1=1"),
  "statewide": (NGS + "Alpha_SPCS2022_Statewide_Zones_Feature_Layer_View/FeatureServer/0", "StateAbrv='UT'"),
  "counties": (UGRC + "UtahCountyBoundaries/FeatureServer/0", "1=1"),
  "lakes": (UGRC + "UtahMajorLakes/FeatureServer/0", "SQ_KM > 5"),
}
DEM = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/USGS_Seamless_DEM_1.vrt"
ALBERS = "+proj=aea +lat_1=37.5 +lat_2=41.5 +lat_0=39.5 +lon_0=-111.5 +datum=NAD83 +units=m"
source = Path(sys.argv[1])


def layer(name):
  url, where = LAYERS[name]
  query = dict(where=where, outFields="*", outSR=4269, f="geojson")
  with urllib.request.urlopen(url + "/query?" + urllib.parse.urlencode(query), timeout=120) as response:
    data = json.load(response)
  assert data.get("features") and not (data.get("properties") or {}).get("exceededTransferLimit"), (name, str(data)[:200])
  (source / f"{name}.geojson").write_text(json.dumps(data))
  return name, len(data["features"])


def elevation():
  out = source / "dem200.tif"
  if not out.exists():
    subprocess.run(["gdalwarp", "-q", "-multi", "--config", "GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR", "-t_srs", ALBERS,
                    "-te", "-240000", "-300000", "240000", "300000", "-tr", "200", "200", "-r", "average", "-ot", "Float32",
                    "-co", "COMPRESS=DEFLATE", DEM, str(out)], check=True)
  return out.name


if __name__ == "__main__":
  source.mkdir(parents=True, exist_ok=True)
  with ThreadPoolExecutor(6) as pool:
    for job in [pool.submit(elevation), *(pool.submit(layer, name) for name in LAYERS)]:
      print(job.result(), flush=True)
