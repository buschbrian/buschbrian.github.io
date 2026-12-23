# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["requests","numpy","rasterio"]
# ///
"""USGS 3DEP elevation: 20 m for the whole map, 10 m for the highway close-up. EPSG:26912."""
import concurrent.futures as cf, os, time, numpy as np, rasterio, requests
from pathlib import Path
from rasterio.transform import from_origin
D = Path(os.environ["MULE_DEER"]) / "data"; T = 1800
U = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
def get(j):
    p, x, y, w, h, res = j
    for k in range(7):
        if p.exists(): return
        try:
            v = requests.get(U, params=dict(bbox=f"{x},{y - h * res},{x + w * res},{y}", bboxSR=26912, imageSR=26912, size=f"{w},{h}", format="tiff", pixelType="F32", interpolation="RSP_BilinearInterpolation", f="image"), timeout=180)
            if v.ok and v.content[:2] in (b"II", b"MM"): p.write_bytes(v.content); return
        except requests.RequestException: pass
        time.sleep(4 * (k + 1))
    raise SystemExit(f"failed {p.name}")
for name, res, (x0, y0, x1, y1) in (("dem20", 20, (254000, 4058000, 454000, 4196000)), ("dem10", 10, (366000, 4088000, 420000, 4122000))):
    C = D / name; C.mkdir(parents=True, exist_ok=True); nx, ny = int((x1 - x0) / res), int((y1 - y0) / res)
    J = [(C / f"{r}_{c}.tif", x0 + c * res, y1 - r * res, min(T, nx - c), min(T, ny - r), res) for r in range(0, ny, T) for c in range(0, nx, T)]
    with cf.ThreadPoolExecutor(4) as ex: list(ex.map(get, J))
    a = np.zeros((ny, nx), "float32")
    for p, x, y, w, h, _ in J:
        with rasterio.open(p) as d: t = d.read(1); assert t.shape == (h, w); r, c = round((y1 - y) / res), round((x - x0) / res); a[r:r + h, c:c + w] = t
    assert a.min() > 500 and a.max() < 4500, (a.min(), a.max())
    with rasterio.open(D / f"{name}.tif", "w", driver="GTiff", width=nx, height=ny, count=1, dtype="float32", crs=26912, transform=from_origin(x0, y1, res, res), compress="deflate", predictor=3, tiled=True) as d: d.write(a, 1)
    print(name, a.shape, a.min(), a.max())
