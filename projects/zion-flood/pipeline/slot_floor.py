# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["laspy[lazrs]", "numpy", "pyproj"]
# ///
"""Lowest LiDAR return per 1 m cell within 60 m of the river, to test the terrain model in the slot."""
import os, json
from pathlib import Path
import laspy, numpy as np
from pyproj import CRS, Transformer

ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
d = np.load(ROOT / "work/sections.npz")
xy = d["xy"]
pad = 80
x0, y0 = np.floor(xy.min(0) - pad)
x1, y1 = np.ceil(xy.max(0) + pad)
W, H = int(x1 - x0), int(y1 - y0)
near = np.zeros((H, W), bool)
for a, b in zip(xy[:-1], xy[1:]):
    for t in np.linspace(0, 1, 6):
        cx, cy = a + (b - a) * t
        c, r = int(cx - x0), int(cy - y0)
        near[max(r - 60, 0):r + 61, max(c - 60, 0):c + 61] = True
lo = np.full(H * W, np.inf, "f4")
second = np.full(H * W, np.inf, "f4")
count = np.zeros(H * W, "i4")
for f in sorted((ROOT / "source/lidar").glob("*/*.copc.laz")):
    with laspy.open(f) as r:
        h = r.header
        crs = h.parse_crs()
        horiz = crs.sub_crs_list[0] if crs and crs.is_compound else crs
        if h.maxs[0] < x0 or h.mins[0] > x1 or h.maxs[1] < y0 or h.mins[1] > y1:
            print(f.name, "outside", horiz.to_epsg() if horiz else None)
            continue
        kept = 0
        for p in r.chunk_iterator(5_000_000):
            x, y = np.asarray(p.x), np.asarray(p.y)
            c, q = (x - x0).astype(int), (y - y0).astype(int)
            k = (c >= 0) & (c < W) & (q >= 0) & (q < H)
            k[k] = near[q[k], c[k]]
            k &= ~np.isin(np.asarray(p.classification), (7, 18))
            i, z = q[k] * W + c[k], np.asarray(p.z)[k].astype("f4")
            kept += k.sum()
            o = np.lexsort((z, i))
            i, z = i[o], z[o]
            u, s, n = np.unique(i, return_index=True, return_counts=True)
            a, b = z[s], np.where(n > 1, z[np.minimum(s + 1, len(z) - 1)], np.inf)
            both = np.sort(np.stack([lo[u], second[u], a, b]), 0)
            lo[u], second[u] = both[0], both[1]
            count[u] += n
        print(f.name, horiz.to_epsg() if horiz else None, f"{kept/1e6:.1f}M kept", flush=True)
# second-lowest return resists a single stray low point
floor = np.where(np.isfinite(second), second, lo).reshape(H, W)
np.savez_compressed(ROOT / "work/slot_floor.npz", floor=floor, count=count.reshape(H, W), x0=x0, y0=y0)
print("cells with returns near river:", f"{(count.reshape(H, W)[near] > 0).mean():.0%}")
