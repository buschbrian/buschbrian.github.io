"""ground.gz: the mean height of each cell of the time grid, in meters. Usage: python -I run.py ground <work folder>"""
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject

from common import EXPLORER, H, W, X0, YTOP, DATA, work_folder, write_gzip

STEP = 4  # meters. Rounding to this keeps the file under 1 MB and cannot be seen at this scale.

halves = [rasterio.open(work_folder() / "ground" / f"{half}.tif") for half in ("west", "east")]
source = np.hstack([half.read(1) for half in halves])
height = np.empty((H, W), "f4")
reproject(source, height, src_transform=halves[0].transform, src_crs="EPSG:4269",
          dst_transform=from_origin(X0 * 1000, YTOP * 1000, 1000, 1000), dst_crs=EXPLORER.to_wkt(),
          resampling=Resampling.average, src_nodata=None, dst_nodata=-9999)
assert height.min() > -100 and height.max() < 4400, (height.min(), height.max())
height = (np.round(height / STEP) * STEP).astype("<i2")
delta = height.copy()
delta[:, 1:] -= height[:, :-1]
write_gzip(DATA / "ground.gz", delta.tobytes())
