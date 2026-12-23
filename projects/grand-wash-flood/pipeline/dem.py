from paths import W
import rasterio, numpy as np
from rasterio.merge import merge

B = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/UT_StatewideSouth_2020_A20/TIFF/USGS_1M_12_%s_UT_StatewideSouth_2020_A20.tif"
b = (473500, 4228500, 484000, 4237600)
ds = [rasterio.open("/vsicurl/" + B % t) for t in ("x47y423", "x47y424", "x48y423", "x48y424")]
for d in ds:
    print(d.bounds, d.nodata)
from rasterio.enums import Resampling

# 2 m over the whole basin; 1 m over the canyon
a, t = merge(ds, bounds=b, res=2, resampling=Resampling.average)
a = a[0]
print(a.shape, (a < 0).sum())
np.savez_compressed(W + "work/dem2.npz", z=a.astype("f4"), x0=b[0], y1=b[3], r=2)
c = (480400, 4234600, 484000, 4237600)
a, t = merge(ds, bounds=c, res=1)
a = a[0]
print(a.shape, (a < 0).sum())
np.savez_compressed(W + "work/dem1.npz", z=a.astype("f4"), x0=c[0], y1=c[3], r=1)
