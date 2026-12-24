# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rasterio", "numpy", "numba", "shapely", "pyproj", "requests", "planetary-computer", "pystac-client"]
# ///
"""Watershed grids at 90 m (or 'basin.py 30'): conditioned terrain, D8 drainage, soils and bare rock."""
import os, heapq, json, sys
from pathlib import Path
import numpy as np, planetary_computer, pystac_client, rasterio, requests
from numba import njit
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import reproject
from shapely.geometry import mapping, shape
from shapely.ops import transform as tf

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
RES = int(sys.argv[1]) if len(sys.argv) > 1 else 90
K = RES // 10
geo = shape(json.loads((HERE / "lines/watershed.geojson").read_text())["features"][0]["geometry"])
P = Transformer.from_crs(4326, 26912, always_xy=True).transform
b = tf(P, geo)
x0, y0, x1, y1 = b.buffer(1500).bounds
x0, y1 = np.floor(x0 / RES) * RES, np.ceil(y1 / RES) * RES
W, H = int((x1 - x0) / RES), int((y1 - y0) / RES)

# 10 m terrain, then the LOWEST 10 m cell in each model cell, so slots stay open
T10 = from_origin(x0, y1, 10, 10)
z10 = np.full((H * K, W * K), np.nan, "f4")
for f in sorted((ROOT / "source/dem10").glob("*.tif")):
    with rasterio.open(f) as r:
        a = np.full_like(z10, np.nan)
        reproject(rasterio.band(r, 1), a, dst_transform=T10, dst_crs=26912, dst_nodata=np.nan, resampling=Resampling.bilinear)
        z10 = np.where(np.isfinite(z10), z10, a)
assert np.isfinite(z10).all(), "terrain has holes"
z = z10.reshape(H, K, W, K).min((1, 3)).astype("f8")
TR = from_origin(x0, y1, RES, RES)


@njit
def condition(z):
    """Priority-flood fill; returns flow direction to the cell that was flooded from, and fill order."""
    H, W = z.shape
    f = z.copy()
    to = np.full((H, W), -1, np.int64)
    seen = np.zeros((H, W), np.bool_)
    heap = [(0.0, 0)]
    heap.pop()
    order = np.empty(H * W, np.int64)
    n = 0
    for r in range(H):
        for c in range(W):
            if r in (0, H - 1) or c in (0, W - 1):
                heapq.heappush(heap, (f[r, c], r * W + c))
                seen[r, c] = True
    while heap:
        v, i = heapq.heappop(heap)
        order[n] = i
        n += 1
        r, c = i // W, i % W
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr, cc = r + dr, c + dc
                if 0 <= rr < H and 0 <= cc < W and not seen[rr, cc]:
                    seen[rr, cc] = True
                    if f[rr, cc] <= v:
                        f[rr, cc] = v + 1e-4
                    to[rr, cc] = i
                    heapq.heappush(heap, (f[rr, cc], rr * W + cc))
    return f, to, order


@njit
def steepest(f, to, order):
    """Steepest descent on the filled surface, falling back to the flood path."""
    H, W = f.shape
    out = to.copy()
    for i in order:
        r, c = i // W, i % W
        if to[r, c] < 0:
            continue
        best = 0.0
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr, cc = r + dr, c + dc
                if (dr or dc) and 0 <= rr < H and 0 <= cc < W:
                    s = (f[r, c] - f[rr, cc]) / (dr * dr + dc * dc) ** 0.5
                    if s > best:
                        best, out[r, c] = s, rr * W + cc
    return out


@njit
def accumulate(to, order):
    a = np.ones(to.size)
    t = to.ravel()
    for i in order[::-1]:
        if t[i] >= 0:
            a[t[i]] += a[i]
    return a


f, to, order = condition(z)
to = steepest(f, to, order)
acc = accumulate(to, order).reshape(H, W)
gx, gy = P(-112.9785512, 37.2097046)
gr, gc = int((y1 - gy) / RES), int((gx - x0) / RES)
N = 240 // RES
win = acc[gr - N:gr + N + 1, gc - N:gc + N + 1]
dr, dc = np.unravel_index(win.argmax(), win.shape)
out = (gr - N + dr) * W + gc - N + dc


@njit
def upstream(to, order, out):
    m = np.zeros(to.size, np.bool_)
    m[out] = True
    t = to.ravel()
    for i in order:
        if t[i] >= 0 and m[t[i]]:
            m[i] = True
    return m


m = upstream(to, order, out).reshape(H, W)
ref = geometry_mask([mapping(b)], (H, W), TR, invert=True)
print(f"drainage above gauge {m.sum() * RES**2 / 2.59e6:.0f} sq mi (USGS 344); overlap with USGS basin {(m & ref).sum() / (m | ref).sum():.1%}")

# soils: map unit raster, then hydrologic group and rock outcrop share per unit
cat = pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1", modifier=planetary_computer.sign_inplace)
mk = np.zeros((H, W), "f8")
for it in cat.search(collections=["gnatsgo-rasters"], bbox=geo.bounds).items():
    with rasterio.open(it.assets["mukey"].href) as r:
        a = np.zeros((H, W), "f8")
        reproject(rasterio.band(r, 1), a, dst_transform=TR, dst_crs=26912, dst_nodata=0, resampling=Resampling.nearest)
        mk = np.where(mk > 0, mk, a)
keys = [int(k) for k in np.unique(mk[m]) if 0 < k < 2**31 - 1]
q = ("SELECT m.mukey, m.muname, a.hydgrpdcd, (SELECT SUM(c.comppct_r) FROM component c WHERE c.mukey=m.mukey AND "
     "(c.compname LIKE '%rock outcrop%' OR c.compname LIKE '%rock land%' OR c.compname LIKE '%rockland%' OR c.compname LIKE '%badland%')) AS rock "
     "FROM mapunit m LEFT JOIN muaggatt a ON a.mukey=m.mukey WHERE m.mukey IN (" + ",".join(map(str, keys)) + ")")
tab = requests.post("https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest", json={"query": q, "format": "JSON"}, timeout=120).json()["Table"]
hsg, rock = np.full((H, W), 3, "i1"), np.zeros((H, W), "f4")
area = []
for k, name, g, rk in tab:
    s = mk == int(k)
    hsg[s] = {"A": 0, "B": 1, "C": 2, "D": 3}.get((g or "D")[0], 3)
    rock[s] = float(rk or 0) / 100
    area.append(((s & m).sum(), name, g, rk))
for n, name, g, rk in sorted(area, reverse=True)[:14]:
    print(f"  {n / m.sum():5.1%}  group {g}, rock {rk}%  {name[:70]}")
gy_, gx_ = np.gradient(z10, 10)
sl = np.hypot(gx_, gy_)
cliff = (sl > 1.0).reshape(H, K, W, K).mean((1, 3)).astype("f4")   # share steeper than 45 degrees
print(f"soil mapped {np.isin(mk[m], keys).mean():.0%}; rock share {rock[m].mean():.0%}; cliffs {cliff[m].mean():.0%}; groups A-D {[round(float((hsg[m] == i).mean()), 2) for i in range(4)]}")

d = np.where((np.abs(to // W - np.arange(H)[:, None]) + np.abs(to % W - np.arange(W)[None])) == 2, RES * 2**0.5, RES)
drop = np.where(to >= 0, z - z.ravel()[to], 0)
np.savez_compressed(ROOT / f"work/basin{RES}.npz", z=z, zf=f, to=to, order=order, acc=acc, mask=m, out=out, dist=d, slope=np.maximum(drop / d, 0), hsg=hsg, rock=rock, cliff=cliff, x0=x0, y1=y1, res=RES)
print("grid", H, W)
