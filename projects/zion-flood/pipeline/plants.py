# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["laspy[lazrs]", "numpy", "numba", "pillow", "rasterio", "scipy"]
# ///
"""Where plants stand along the river and Pine Creek, and how tall they are, for the 3D view.

Places, heights and widths come from the points the USGS 2016 lidar survey marked as vegetation, above the 1 m terrain. The kind at each
place is a guess from height, slope and height above the stream, among plants the National Park Service lists for the park's
canyons (nps.gov/zion/learn/nature/treesandshrubs.htm and the 2021 plant list linked from plants.htm):
Fremont cottonwood and willow by the water, cottonwood for other tall trees on the canyon floor, Gambel oak and Utah juniper on
the slopes, ponderosa pine for tall trees more than 90 m above the streams, and sagebrush and rabbitbrush for low growth. Run build_web_terrain.py first.
"""
import os, glob, gzip, hashlib, json
from pathlib import Path
import laspy, numpy as np, rasterio
from numba import njit
from PIL import Image
from rasterio.merge import merge
from scipy.ndimage import gaussian_filter, maximum_filter, uniform_filter
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
OUT = HERE.parent / "data"
KINDS = ["cottonwood", "willow", "oak", "juniper", "pine", "brush"]

meta = json.loads((OUT / "meta.json").read_text())
X0, W, H, T = meta["x0"], meta["width"], meta["height"], meta["tile"]
Y1 = meta["y0"] + H
tiles = np.array(meta["tiles"])
fine = np.zeros((H // T, W // T), bool)
fine[tiles[:, 1], tiles[:, 0]] = True

dem, _ = merge([rasterio.open(f) for f in sorted(glob.glob(str(ROOT / "source/dem/*Zion*.tif")) or glob.glob(str(ROOT / "source/dem/*.tif")))], bounds=(X0, Y1 - H, X0 + W, Y1), res=1)
dem = np.where(dem[0] < -1e3, np.nan, dem[0]).astype("f4")
print("terrain", dem.shape, f"{np.isnan(dem).mean():.1%} empty", flush=True)

# the highest vegetation point in each square meter
cache = ROOT / "work/plant_tops.npz"
top = np.full(W * H, -np.inf, "f4")
off = []
for f in [] if cache.exists() else sorted(glob.glob(str(ROOT / "source/lidar/*/*.copc.laz"))):
    with laspy.open(f) as r:
        h = r.header
        if h.maxs[0] < X0 or h.mins[0] > X0 + W or h.maxs[1] < Y1 - H or h.mins[1] > Y1:
            continue
        n = 0
        for p in r.chunk_iterator(6_000_000):
            c = np.asarray(p.classification)
            x, y = np.asarray(p.x) - X0, Y1 - np.asarray(p.y)
            k = (x >= 0) & (x < W) & (y >= 0) & (y < H)
            k[k] = fine[(y[k] // T).astype(int), (x[k] // T).astype(int)]
            g = k & (c == 2)
            g[g] = np.arange(g.sum()) % 200 == 0
            z = np.asarray(p.z)
            off.append(z[g] - dem[y[g].astype(int), x[g].astype(int)])
            k &= (c >= 3) & (c <= 5)
            np.maximum.at(top, y[k].astype(int) * W + x[k].astype(int), z[k].astype("f4"))
            n += int(k.sum())
        print(Path(f).name[-29:-18], f"{n / 1e6:.1f}M vegetation points", flush=True)
if not cache.exists():
    off = np.concatenate(off)
    off = off[np.isfinite(off)]
    print("ground points against the terrain: middle %.2f m, 5 to 95%% %.2f to %.2f" % (np.median(off), *np.percentile(off, [5, 95])))
    np.savez_compressed(cache, top=top.reshape(H, W), off=np.median(off))
top = np.load(cache)["top"] - dem - np.float32(np.load(cache)["off"])

# rock faces: a point beside a cliff is not a tree on top of it
s = gaussian_filter(np.nan_to_num(dem, nan=float(np.nanmedian(dem))), 1.0)
gy, gx = np.gradient(s)
slope = np.hypot(gx, gy)
cliff = maximum_filter(s, 7) - s
ok = np.isfinite(top) & (top > 0.6 + 0.5 * slope) & (top < 32) & (slope < 1.0) & ((top < 2) | (cliff < 5)) & (cliff < 9)

# the aerial photo: pavement and bridges are gray or blue, and growth on pale sand has gone since the survey
photo = np.zeros((H, W, 3), "f4")
for c, r in tiles:
    f = ROOT / "source/naip/tiles" / f"{X0 + c * T}_{Y1 - r * T}.png"
    photo[r * T:(r + 1) * T, c * T:(c + 1) * T] = np.asarray(Image.open(f).convert("RGB"))
photo = np.stack([uniform_filter(photo[..., n], 3) for n in range(3)], -1)
light = photo.mean(-1)
bare = ((photo[..., 1] - photo[..., 2] < 3) & (light > 58)) | (light > 158)
print(f"{ok.sum()} squares with growth, {(ok & bare).sum()} of them on pavement, bridges or pale sand", flush=True)
ok &= ~bare
soft = gaussian_filter(np.where(ok, top, 0), 0.8)
i, j = np.nonzero(ok)
Q = np.c_[j + 0.5, i + 0.5, soft[i, j], top[i, j]]
Q = Q[np.argsort(-Q[:, 2], kind="stable")]


@njit
def crowns(Q, nx, ny, cell):
    """Tallest first. A square near a taller plant's top belongs to that plant."""
    head = np.full((ny, nx), -1, np.int64)
    nxt = np.full(len(Q), -1, np.int64)
    keep = np.zeros(len(Q), np.uint8)
    for n in range(len(Q)):
        x, y = Q[n, 0], Q[n, 1]
        i, j = int(y / cell), int(x / cell)
        clear = True
        for a in range(max(0, i - 1), min(ny, i + 2)):
            for b in range(max(0, j - 1), min(nx, j + 2)):
                k = head[a, b]
                while k >= 0 and clear:
                    if np.hypot(x - Q[k, 0], y - Q[k, 1]) < min(max(2.0, 0.9 + 0.5 * Q[k, 2]), cell):
                        clear = False
                    k = nxt[k]
        if clear:
            keep[n] = 1
            nxt[n] = head[i, j]
            head[i, j] = n
    return keep


P = Q[crowns(Q, W // 8, H // 8, 8.0) > 0]
# each square goes to the nearest plant: their number gives the crown's width, and their middle its place and usual height
d, own = cKDTree(P[:, :2]).query(Q[:, :2])
near = d < np.minimum(np.maximum(2.0, 0.9 + 0.5 * P[own, 2]), 8.0) + 0.8
own, Q = own[near], Q[near]
n = np.bincount(own, minlength=len(P)).astype(float)
x, y, mean = (np.bincount(own, v, len(P)) / np.maximum(n, 1) for v in (Q[:, 0], Q[:, 1], Q[:, 3]))
h = np.zeros(len(P))
np.maximum.at(h, own, Q[:, 3])
h = np.minimum(h, 2.0 * mean)  # one high point over low growth is a wire, a bird or the rock above
wide = 2 * np.sqrt(n / np.pi)
k = (n >= 3) | ((n >= 2) & (h < 2.5))
x, y, h, wide = x[k], y[k], h[k], wide[k]
streams = [np.array([[q[1], H - q[2], q[3]] for q in v]) for v in (meta["stations"], meta["creek"]["stations"])]
line = np.concatenate([v[:-1] + (v[1:] - v[:-1]) * t for v in streams for t in np.linspace(0, 1, 10, endpoint=False)])
d, near = cKDTree(line[:, :2]).query(np.c_[x, y])
up = dem[y.astype(int), x.astype(int)] - line[near, 2]
sl = slope[y.astype(int), x.astype(int)]
u = np.random.default_rng(831).random(len(x))
low = (up < 7) & (d < 170) & (sl < 0.5)
kind = np.where(h < 1.5, 5, np.where(h > 8.5, np.where(up > 90, 4, 0), np.where(u < np.where((up < 60) & (h > 2), 0.45, 0.15), 2, 3)))
kind = np.where(low & (h >= 4.5), 0, np.where(low & (up < 3.5) & (h < 4.5) & (u < 0.75), 1, kind))
# low growth far from the streams is left to the aerial photo. Tall points over mid channel are footbridges, and the few
# plants over 28 m are probably rock
k = ((h >= 1.8) | (d < 200)) & (d > 6) & (h < 28)
print(f"left out: {(d <= 6).sum()} over the channel, {(h >= 28).sum()} over 28 m")
x, y, h, wide, kind = x[k], y[k], h[k], wide[k], kind[k]
ti = (y // T).astype(int) * (W // T) + (x // T).astype(int)
where = {int(r * (W // T) + c): n for n, (c, r) in enumerate(tiles)}
k = np.isin(ti, list(where))
x, y, h, wide, kind = x[k], y[k], h[k], wide[k], kind[k]
ti = np.array([where[t] for t in ti[k]])
o = np.lexsort((kind, ti))
x, y, h, wide, kind, ti = x[o], y[o], h[o], wide[o], kind[o], ti[o]
count = np.bincount(ti, minlength=len(tiles)).astype("<u2")
assert np.bincount(ti).max() < 65536
raw = count.tobytes() + b"".join(a.astype("u1").tobytes() for a in (x % T, y % T, np.clip(h * 8, 1, 255).round(), np.clip(wide * 10, 1, 255).round(), kind))
z = gzip.compress(raw, 9, mtime=0)
(OUT / "plants.gz").write_bytes(z)
meta["plants"] = dict(v=hashlib.md5(z).hexdigest()[:8], count=len(x))  # the page adds v to the file's name, as for the terrain
(OUT / "meta.json").write_text(json.dumps(meta, separators=(",", ":")))
print(f"{len(x)} plants, {len(z) / 1e6:.2f} MB")
for n, name in enumerate(KINDS):
    v = h[kind == n]
    if len(v):
        print(f"  {name:10s} {len(v):7d}  height 10/50/90%: {np.percentile(v, 10):.1f} {np.percentile(v, 50):.1f} {np.percentile(v, 90):.1f} m")
print("tallest", np.sort(h)[-8:].round(1))
