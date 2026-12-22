# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["requests","numpy","rasterio","pillow"]
# ///
"""USGS National Map imagery tiles (public domain), mosaicked and warped to UTM 12N at 20 m."""
import os
import io, math, sys, concurrent.futures as cf, numpy as np, rasterio, requests, time
from pathlib import Path
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import reproject, Resampling, transform_bounds
Z = 13; B = (254000, 4058000, 454000, 4196000); D = Path(os.environ["MULE_DEER"]) / "data"
U = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/%d/%d/%d"
n = 2 ** Z; R = 20037508.342789244; T = 2 * R / n
w, s, e, no = transform_bounds(26912, 3857, *B)
c0, c1, r0, r1 = int((w + R) // T), int((e + R) // T), int((R - no) // T), int((R - s) // T)
C = D / f"img{Z}"; C.mkdir(parents=True, exist_ok=True); S = requests.Session()
def get(rc):
    r, c = rc; p = C / f"{r}_{c}.jpg"
    for k in range(5):
        if p.exists(): return rc, np.asarray(Image.open(p).convert("RGB"))
        try:
            v = S.get(U % (Z, r, c), timeout=60)
            if v.ok and v.headers.get("content-type", "").startswith("image"): Image.open(io.BytesIO(v.content)).verify(); p.write_bytes(v.content); continue
        except Exception: pass
        time.sleep(2 * (k + 1))
    raise SystemExit(f"tile {rc}")
a = np.zeros((3, (r1 - r0 + 1) * 256, (c1 - c0 + 1) * 256), "uint8")
with cf.ThreadPoolExecutor(10) as ex:
    for (r, c), t in ex.map(get, [(r, c) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1)]):
        a[:, (r - r0) * 256:(r - r0 + 1) * 256, (c - c0) * 256:(c - c0 + 1) * 256] = t.transpose(2, 0, 1)
st = from_origin(c0 * T - R, R - r0 * T, T / 256, T / 256); H, W = int((B[3] - B[1]) / 20), int((B[2] - B[0]) / 20)
o = np.zeros((3, H, W), "uint8"); dt = from_origin(B[0], B[3], 20, 20)
reproject(a, o, src_transform=st, src_crs=3857, dst_transform=dt, dst_crs=26912, resampling=Resampling.average)
with rasterio.open(D / "img20.tif", "w", driver="GTiff", width=W, height=H, count=3, dtype="uint8", crs=26912, transform=dt, compress="deflate") as d: d.write(o)
Image.fromarray(o.transpose(1, 2, 0)).resize((W // 8, H // 8), Image.LANCZOS).save(sys.argv[1]); print(a.shape, o.shape, "zero px", int((o.sum(0) == 0).sum()))
