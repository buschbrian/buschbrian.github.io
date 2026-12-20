"""Run outlet.py dem90_3dep.tif streams.json mouth.json to bake relief and route data.

Use NHD MapServer/6/query on hydro.nationalmap.gov/arcgis/rest/services/nhd
with envelope -112.75,42.30,-111.95,43.08, inSR=outSR=4326, f=geojson,
outFields=gnis_name, where gnis_name IN ('Marsh Creek','Portneuf River','Snake River').
For mouth.json use the same service with envelope -112.705,42.944,-112.56,43.008
and where ftype=558 to include the artificial paths through American Falls Reservoir.
"""
import gzip
import json
from pathlib import Path
import sys

import numpy as np
import rasterio
from rasterio.warp import transform
from scipy.ndimage import distance_transform_edt, gaussian_filter1d, minimum_filter

from relief import lighting

target = Path(__file__).with_name("data")
features = [f for file in sys.argv[2:4] for f in json.loads(Path(file).read_text())["features"]]
lines = {tuple(f["geometry"]["coordinates"][0]): f["geometry"]["coordinates"] for f in features}
# Follow connected downstream reaches from Marsh Creek to the Snake.
start = min(lines, key=lambda p: np.hypot(p[0]+112.05839, p[1]-42.37310))
route = [start]
while tuple(route[-1]) in lines:
  route.extend(lines.pop(tuple(route[-1]))[1:])
assert np.allclose(route[-1], [-112.75959, 42.93823], atol=.001)

left, top, width, height = 2040, 0, 1080, 1380
with rasterio.open(sys.argv[1]) as src:
  assert src.res == (90, 90) and src.bounds.left == -200000 and src.bounds.top == 340000
  dem = src.read(1, window=rasterio.windows.Window(left, top, width, height))
  x, y = transform("EPSG:4326", src.crs, *zip(*route))
  cols, rows = (~src.transform) * (np.array(x), np.array(y))
assert np.isfinite(dem).all()

# Connect the pass to Marsh Creek along the local valley floor.
r = np.arange(1140, round(rows[0]), -1)
c = 2840 + dem[r, 2840-left:2900-left].argmin(axis=1)
path = np.array([np.r_[c,cols] - left - .5, np.r_[r,rows] - top - .5])
length = np.r_[0, np.cumsum(np.hypot(*np.diff(path)))]
stations = np.arange(0, length[-1], .5)
# Remove small modern meanders. This is a locator, with illustrative width.
col, row = [gaussian_filter1d(np.interp(stations, length, axis), 6) for axis in path]
i, j = np.rint(row).astype(int), np.rint(col).astype(int)
assert min(i) >= 0 and min(j) >= 0 and max(i) < height and max(j) < width
channel = np.zeros_like(dem, dtype="f4")
channel[i,j] = np.linspace(.001, 1, len(i))
distance, nearest = distance_transform_edt(channel == 0, return_indices=True)
progress = channel[tuple(nearest)]
floor = minimum_filter(dem, size=9)[tuple(nearest)]
bank = np.maximum(0, dem - floor)
ink = np.exp(-.5*(distance/10)**2 - bank/21)
ink = np.maximum(ink, np.clip(1-distance/5,0,1))
# Taper both ends where the locator meets the lake and continues off the route.
ink *= np.clip((1140 - np.arange(height)[:,None]) / 21,0,1)
ink *= np.clip((1-progress)*25,0,1)
rgba = np.empty((*dem.shape,4), "u1")
rgba[:,:,0] = np.clip(np.rint((dem-1150)/9),0,255)
rgba[:,:,1] = lighting(dem, 90, True)
rgba[:,:,2] = np.where(distance < 34, np.rint(progress*255),0)
rgba[:,:,3] = np.rint(ink*255)
with (target / "outlet.gz").open("wb") as f:
  with gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0) as stream:
    stream.write(rgba.transpose(2,0,1).tobytes())

def anchor(k):
  return [int((left+j[k])//3), int(2517-(top+i[k])//3)]

sites = {name: anchor(np.argmin(abs(row - r))) for name,r in [
    ("Zenda area",1087), ("Marsh Creek",791), ("Portneuf River",522)]}
sites["Snake River"] = anchor(-100)
meta = dict(cols=width, rows=height, left=left, top=top, sites=sites)
(target / "outlet.json").write_text(json.dumps(meta)+"\n")
print(meta, len(route), len(i), "max sampled rise over nearby floor", np.max((dem[i,j]-floor[i,j])))
