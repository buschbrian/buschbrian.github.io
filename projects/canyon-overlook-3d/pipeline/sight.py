"""What each point on the trail sees, worked out with gdal_viewshed. Run after fetch.py.

python sight.py WORK
The method is the one behind the posted Day 5 map: 155 places on the trail, an eye 1.7 m above the lidar ground and a
reach of 8 km. The surface is better here, because lidar covers the far walls too and not only the ground near the trail.
Writes WORK/first.npy (the place on the walk where each 2 m cell first comes into view, 255 for never) and WORK/sight.json.
"""
import json
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from scipy import ndimage

work, here = Path(sys.argv[1]), Path(__file__).parent
day = json.loads((here.parent.parent / "30-day-map-challenge-explorer/assets/explore/day05.json").read_text())
CELL, EYE, REACH, BEND, RIM = 2, 1.7, 8000, 0.85714, 15

with rasterio.open(work / "sight-10m.tif") as f:
  coarse, place, shape = f.read(1), f.transform, f.profile
with rasterio.open(work / "sight-lidar.tif") as f:
  fine = f.read(1)
have = fine > -9000
# Lidar fades in over the 30 m inside its edge, so the two surfaces meet without a step.
share = np.clip(ndimage.distance_transform_edt(have) * CELL / 30, 0, 1).astype("f4")
z = np.where(have, fine * share + coarse * (1 - share), coarse).astype("f4")
print("lidar covers", round(float(have.mean()) * 100, 1), "% of the box", flush=True)
raster = work / "sight.tif"
shape.update(compress=None, tiled=True, blockxsize=512, blockysize=512, nodata=None)
with rasterio.open(raster, "w", **shape) as f:
  f.write(z, 1)

west, north = place.c, place.f
walk = [(p["s"], p["x"] + day["grid"]["x0"], p["y"] + day["grid"]["y0"], p["ground"]) for p in day["walk"]]


def seen(at):
  s, x, y, ground = at
  above = ground + EYE - float(z[int((north - y) // CELL), int((x - west) // CELL)])
  with tempfile.TemporaryDirectory(dir=work) as folder:
    out = Path(folder) / "v.tif"
    subprocess.run(["gdal_viewshed", "-q", "-ox", str(x), "-oy", str(y), "-oz", str(above), "-tz", "0", "-md", str(REACH), "-cc", str(BEND),
                    "-vv", "1", "-iv", "0", "-ov", "0", "-co", "COMPRESS=LZW", str(raster), str(out)], check=True)
    with rasterio.open(out) as f:
      row, col = round((north - f.transform.f) / CELL), round((f.transform.c - west) / CELL)
      return row, col, np.packbits(f.read(1) == 1, axis=1), f.width


first = np.full(z.shape, 255, "u1")
area = []
with ThreadPoolExecutor(8) as pool:
  for i, (row, col, bits, wide) in enumerate(pool.map(seen, walk)):
    v = np.unpackbits(bits, axis=1, count=wide).astype(bool)
    part = first[row:row + v.shape[0], col:col + wide]
    part[v & (part == 255)] = i
    new = v & (part >= next(k for k, w in enumerate(walk) if w[0] >= walk[-1][0] - RIM))
    area.append([int(v.sum()) * CELL * CELL, int(new.sum()) * CELL * CELL])
rim = next(k for k, w in enumerate(walk) if w[0] >= walk[-1][0] - RIM)
union, only = int((first < 255).sum()) * CELL * CELL, int(((first < 255) & (first >= rim)).sum()) * CELL * CELL
np.save(work / "first.npy", first)
(work / "sight.json").write_text(json.dumps({"west": west, "north": north, "rim": rim, "union": union, "rim_only": only, "walk": walk, "area": area}))
posted = day["posted"]
print(f"whole walk {union / 1e6:.3f} km2, posted {posted['union_km2']}")
print(f"only in the last 15 m {only / 1e6:.3f} km2 ({only / union:.1%}), posted {posted['rim_only_km2']} ({posted['rim_only_km2'] / posted['union_km2']:.1%})")
print(f"at the overlook {area[-1][0] / 1e6:.3f} km2, posted {posted['hybrid_2m_8km']}")
