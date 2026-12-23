# Outline the Grand Wash drainage from USGS 10 m elevation, then sum radar rain over it.
from paths import W
import numpy as np, rasterio, glob, heapq
from rasterio.windows import from_bounds
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_origin
from pyproj import Transformer

src = rasterio.open(
    "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/n39w112/USGS_13_n39w112.tif"
)
b = (-111.40, 38.14, -111.13, 38.34)
win = from_bounds(*b, src.transform)
a = src.read(1, window=win)
x0, y0, x1, y1 = 464000, 4222000, 488000, 4243000
r = 10
nx, ny = (x1 - x0) // r, (y1 - y0) // r
T = from_origin(x0, y1, r, r)
z = np.zeros((ny, nx), "f4")
reproject(
    a,
    z,
    src_transform=src.window_transform(win),
    src_crs=src.crs,
    dst_transform=T,
    dst_crs="EPSG:26912",
    resampling=Resampling.bilinear,
)
print("dem", z.shape, z.min(), z.max())


# priority flood with flow directions
def pf(z):
    ny, nx = z.shape
    par = -np.ones(ny * nx, "i8")
    done = np.zeros(ny * nx, bool)
    h = []
    f = z.ravel().copy()
    order = []
    for i in range(ny):
        for j in range(nx):
            if i in (0, ny - 1) or j in (0, nx - 1):
                k = i * nx + j
                heapq.heappush(h, (f[k], k))
                done[k] = True
    while h:
        e, k = heapq.heappop(h)
        order.append(k)
        i, j = divmod(k, nx)
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                a, b = i + di, j + dj
                if 0 <= a < ny and 0 <= b < nx:
                    q = a * nx + b
                    if not done[q]:
                        done[q] = True
                        par[q] = k
                        f[q] = max(f[q], e)
                        heapq.heappush(h, (f[q], q))
    return par, np.array(order)


par, order = pf(z)
acc = np.ones(z.size)
for k in order[::-1]:
    if par[k] >= 0:
        acc[par[k]] += acc[k]
acc2 = acc.reshape(z.shape) * r * r / 1e6
to = Transformer.from_crs(4326, 26912, always_xy=True)


def snap(lon, lat, rad, lim=1e9):
    x, y = to.transform(lon, lat)
    j = int((x - x0) / r)
    i = int((y1 - y) / r)
    s = acc2[i - rad : i + rad, j - rad : j + rad].copy()
    s[s > lim] = 0
    q = np.unravel_index(s.argmax(), s.shape)
    return i - rad + q[0], j - rad + q[1]


for nm, lo, la, rad in [("mouth at SR-24", -111.190, 38.280, 60), ("trailhead", -111.2157, 38.2637, 25)]:
    i, j = snap(lo, la, rad, 120)
    print(
        nm,
        i,
        j,
        "UTM",
        x0 + j * r,
        y1 - i * r,
        "area km2",
        round(acc2[i, j], 1),
        "sq mi",
        round(acc2[i, j] / 2.59, 1),
        "z",
        z[i, j],
    )
    if nm.startswith("mouth"):
        m = (i, j)
out = m[0] * z.shape[1] + m[1]
mask = np.zeros(z.size, bool)
mask[out] = True
for k in order:
    if par[k] >= 0 and mask[par[k]]:
        mask[k] = True
mask = mask.reshape(z.shape)
np.savez_compressed(W + "work/basin10.npz", z=z, mask=mask, acc=acc2.astype("f4"), x0=x0, y1=y1, r=r)
ii, jj = np.where(mask)
print(
    "basin bounds",
    x0 + jj.min() * r,
    x0 + jj.max() * r,
    y1 - ii.max() * r,
    y1 - ii.min() * r,
    "km2",
    mask.sum() * r * r / 1e6,
)
back = Transformer.from_crs(26912, 4326, always_xy=True)
lo, la = back.transform(x0 + jj * r + 5.0, y1 - ii * r - 5.0)
import gzip, os


def grib(p):
    q = p[:-3]
    if not os.path.exists(q):
        open(q, "wb").write(gzip.open(p).read())
    return rasterio.open(q)


rows = []
cube = []
times = []
B = (-111.75, 37.95, -110.95, 38.55)
for p in sorted(glob.glob(W + "source/mrms/*.gz")):
    d = grib(p)
    w = (
        from_bounds(*[c + (360 if (d.bounds.left > 0 and n % 2 == 0) else 0) for n, c in enumerate(B)], d.transform)
        .round_offsets()
        .round_lengths()
    )
    g = d.read(1, window=w)
    g = np.where(g < 0, 0, g)
    t = d.window_transform(w)
    off = 360 if d.bounds.left > 0 else 0
    J = ((lo + off - t.c) / t.a).astype(int)
    I = ((la - t.f) / t.e).astype(int)
    v = g[I, J]
    hhmm = p.split("-")[-1][:4]
    times.append(hhmm)
    cube.append(g)
    rows.append((hhmm, v.mean(), v.max()))
cube = np.array(cube, "f4")
np.savez_compressed(W + "work/rain.npz", cube=cube, times=times, t=[t.a, t.c - off, t.e, t.f])
c = 0
for h, mn, mx in rows:
    c += mn / 30
    if mn > 0.3:
        print("%02d:%s MDT" % ((int(h[:2]) - 6) % 24, h[2:]), "mean %.1f max %.1f mm/h  cum %.2f mm" % (mn, mx, c))
tot = cube.sum(0) / 30
print("radar total over basin mm: mean %.1f max %.1f" % (tot[I, J].mean(), tot[I, J].max()), " box max", tot.max())
for p in sorted(glob.glob(W + "source/qpe1h/*.gz")):
    d = grib(p)
    off = 360 if d.bounds.left > 0 else 0
    w = from_bounds(B[0] + off, B[1], B[2] + off, B[3], d.transform).round_offsets().round_lengths()
    g = d.read(1, window=w)
    t = d.window_transform(w)
    v = g[((la - t.f) / t.e).astype(int), ((lo + off - t.c) / t.a).astype(int)]
    print("gauge-corrected hour ending", p[-11:-9], "Z  mean %.1f max %.1f mm" % (v.mean(), v.max()))
