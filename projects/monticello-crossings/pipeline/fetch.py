# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["requests","numpy","rasterio","pillow"]
# ///
"""Elevation and aerial photos for the wide map, from USGS public services. EPSG:26912, saved in $MONTICELLO.

fetch.py dem      3DEP elevation at 20 m
fetch.py photo    USGS National Map imagery tiles, warped to 10 m
"""
import concurrent.futures as cf, io, os, sys, time
from pathlib import Path
import numpy as np, rasterio, requests
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
D = Path(os.environ["MONTICELLO"]); B = (602_000, 4_162_000, 678_000, 4_226_000)  # 2 km wider than the scene on every side
S = requests.Session()
def get(url, params, p, ok):
    for k in range(6):
        if p.exists(): return p
        try:
            r = S.get(url, params=params, timeout=120)
            if r.ok and ok(r): p.write_bytes(r.content); return p
        except requests.RequestException: pass
        time.sleep(2 * (k + 1))
    raise SystemExit(f"failed {p.name}")
def save(a, res, name, dtype):
    with rasterio.open(D / name, "w", driver="GTiff", width=a.shape[2], height=a.shape[1], count=a.shape[0], dtype=dtype, crs=26912, transform=from_origin(B[0], B[3], res, res), compress="deflate", tiled=True) as d: d.write(a)
def dem(res=20, T=1600):
    C = D / "dem"; C.mkdir(parents=True, exist_ok=True); nx, ny = (B[2] - B[0]) // res, (B[3] - B[1]) // res; a = np.zeros((1, ny, nx), "float32")
    J = [(r, c, min(T, nx - c), min(T, ny - r)) for r in range(0, ny, T) for c in range(0, nx, T)]
    def one(j):
        r, c, w, h = j; x, y = B[0] + c * res, B[3] - r * res
        return j, get("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage", dict(bbox=f"{x},{y - h * res},{x + w * res},{y}", bboxSR=26912, imageSR=26912, size=f"{w},{h}", format="tiff", pixelType="F32", interpolation="RSP_BilinearInterpolation", f="image"), C / f"{r}_{c}.tif", lambda v: v.content[:2] in (b"II", b"MM"))
    with cf.ThreadPoolExecutor(4) as ex:
        for (r, c, w, h), p in ex.map(one, J): a[0, r:r + h, c:c + w] = rasterio.open(p).read(1)
    assert a.min() > 900 and a.max() < 3700, (a.min(), a.max()); save(a, res, "dem20.tif", "float32"); print("dem", a.shape, a.min(), a.max())
def photo(Z=14, res=10):
    C = D / f"img{Z}"; C.mkdir(parents=True, exist_ok=True); R = 20037508.342789244; T = 2 * R / 2**Z; w, s, e, n = transform_bounds(26912, 3857, *B)
    c0, c1, r0, r1 = int((w + R) // T), int((e + R) // T), int((R - n) // T), int((R - s) // T); a = np.zeros((3, (r1 - r0 + 1) * 256, (c1 - c0 + 1) * 256), "uint8")
    one = lambda q: (q, get(f"https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{Z}/{q[0]}/{q[1]}", {}, C / f"{q[0]}_{q[1]}.jpg", lambda v: v.headers.get("content-type", "").startswith("image")))
    with cf.ThreadPoolExecutor(12) as ex:
        for (r, c), p in ex.map(one, [(r, c) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1)]): a[:, (r - r0) * 256:(r - r0 + 1) * 256, (c - c0) * 256:(c - c0 + 1) * 256] = np.asarray(Image.open(p).convert("RGB")).transpose(2, 0, 1)
    o = np.zeros((3, (B[3] - B[1]) // res, (B[2] - B[0]) // res), "uint8"); reproject(a, o, src_transform=from_origin(c0 * T - R, R - r0 * T, T / 256, T / 256), src_crs=3857, dst_transform=from_origin(B[0], B[3], res, res), dst_crs=26912, resampling=Resampling.average)
    save(o, res, "photo10.tif", "uint8"); print("photo", o.shape, "empty", int((o.sum(0) == 0).sum())); Image.fromarray(o.transpose(1, 2, 0)).resize((1140, 960)).save(D / "photo-preview.jpg")
{"dem": dem, "photo": photo}[sys.argv[1]]()
