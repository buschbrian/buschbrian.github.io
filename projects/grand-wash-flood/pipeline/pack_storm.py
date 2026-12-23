# The storm as a volume: cloud tops from GOES-17, rain and hail from KICX. 60 km square, 0.5 km cells, one volume per radar scan.
from paths import W, O
import numpy as np, json, gzip, rasterio
from numba import njit, prange
from scipy.ndimage import map_coordinates, gaussian_filter
from PIL import Image

E0, N0 = 482000.0, 4235800.0
import sys

sys.path.insert(0, W + "scripts")
from pyproj import Transformer
from storm_grid import fwd

R = np.load(W + "work/radar3d.npz")
V = R["v"].astype("f4")
T = R["t"]
k = (T > 705) & (T < 862)
V = V[k]
T = T[k]
n = 120
X = (np.arange(n) - n / 2 + 0.5) * 500.0
Z = 1500.0 + np.arange(30) * 500.0
gx, gy = np.meshgrid(X, X)
lo, la = Transformer.from_crs(26912, 4326, always_xy=True).transform(gx + E0, gy + N0)
p = [q for q in json.load(open(W + "source/raob_202206240000.json")) if q["tmpc"] is not None and q["hght"] < 17000]
h = np.array([q["hght"] for q in p])
t = np.array([q["tmpc"] for q in p])
m = np.minimum.accumulate(t)
o = np.r_[True, np.diff(m) < 0]
hT = lambda c: np.interp(-(c - 273.15), -m[o], h[o])
# cloud base from the Torrey station at noon
rows = [r.split() for r in open(W + "source/crn_torrey_2022.txt")]
q = [r for r in rows if r[3] == "20220623" and 1030 <= int(r[4]) <= 1100]
tc = np.mean([float(r[8]) for r in q])
rh = np.mean([float(r[15]) for r in q])
g = np.log(rh / 100) + 17.62 * tc / (243.12 + tc)
td = 243.12 * g / (17.62 - g)
base = 2000 + 125 * (tc - td)
print("Torrey 11:30-12:00 daylight: %.1f C, %.0f%% humidity, cloud base about %.0f m above sea" % (tc, rh, base))
A = np.load(W + "work/abi_13.npz")
B = np.load(W + "work/abi_02.npz")


def pix(D, hh):
    x, y = fwd(lo, la, D["g"], hh)
    return (y - D["y"][0]) / (D["y"][1] - D["y"][0]), (x - D["x"][0]) / (D["x"][1] - D["x"][0])


tops = []
vis = []
for i in range(len(A["t"])):
    H = np.full(lo.shape, 11000.0)
    for _ in range(8):
        H = 0.5 * H + 0.5 * hT(map_coordinates(A["d"][i], pix(A, H), order=1, mode="nearest"))
    tops.append(H)
    j = int(np.abs(B["t"] - A["t"][i]).argmin())
    vis.append(map_coordinates(B["d"][j], pix(B, H), order=1, mode="nearest"))
tops = np.stack(tops)
vis = np.stack(vis)
at = lambda S, tt: np.stack(
    [
        map_coordinates(
            S, [np.full(lo.shape, np.interp(tt, A["t"], np.arange(len(A["t"])))), *np.indices(lo.shape)], order=1
        )
    ]
)[0]
print(
    "highest cloud top km",
    tops.max() / 1e3,
    "over wash by time",
    [(round(float(a)), round(float(b / 1e3), 1)) for a, b in zip(A["t"], tops[:, 58:62, 58:62].mean((1, 2)))][::3],
)
sun = lambda m: (
    lambda ha, l=np.radians(38.26), d=np.radians(23.42): (
        np.arcsin(np.sin(l) * np.sin(d) + np.cos(l) * np.cos(d) * np.cos(ha)),
        np.arctan2(np.sin(ha), np.cos(ha) * np.sin(l) - np.tan(d) * np.cos(l)) + np.pi,
    )
)(np.radians((m - 807) / 4))


@njit(parallel=True)
def light(D, sx, sy, sz):
    nz, ny, nx = D.shape
    o = np.zeros_like(D)
    for k in prange(nz):
        for i in range(ny):
            for j in range(nx):
                s = 0.0
                x = j
                y = i
                z = k
                for _ in range(60):
                    x += sx
                    y += sy
                    z += sz
                    a = int(z)
                    b = int(y + 0.5)
                    c = int(x + 0.5)
                    if a >= nz - 1 or b < 0 or c < 0 or b >= ny or c >= nx:
                        break
                    f = z - a
                    s += D[a, b, c] * (1 - f) + D[a + 1, b, c] * f
                o[k, i, j] = s
    return o


raw = []
ix = X / 1000 + 50
I, J = np.meshgrid(ix, ix, indexing="ij")
mv = []
for f in range(len(T)):
    dbz = np.stack([map_coordinates(np.clip(V[f, kk], -20, 70), [I, J], order=1) for kk in range(30)])
    top = at(tops, T[f])
    vs = at(vis, T[f])
    ec = dbz.max(0)
    zz = Z[:, None, None]
    core = np.clip((dbz - 2) / 16, 0, 1)
    col = np.clip((gaussian_filter(ec, 1.5) - 20) / 16, 0, 1)
    cloudy = np.clip((vs - 0.30) / 0.25, 0, 1) * np.clip((top - base - 300) / 900, 0, 1)
    under = np.maximum(base, top - 2400) * (1 - col) + base * col
    c = np.clip((top - zz) / 2000 + 0.5, 0, 1) * np.clip((zz - under) / 500 + 0.5, 0, 1) * cloudy
    c = np.maximum(
        c * (0.45 + 0.55 * np.maximum(col, 0.3)),
        core * np.clip((zz - base) / 500 + 0.5, 0, 1) * np.clip((top - zz) / 2000 + 0.5, 0, 1),
    )
    c = gaussian_filter(c, (0.6, 1.8, 1.8))
    rain = np.where(zz < base + 600, np.clip((dbz - 18) / 42, 0, 1), 0)
    rain = np.stack([gaussian_filter(q, 0.7) for q in rain])
    al, az = sun(T[f])
    L = light((c * 1.0 + rain * 0.25).astype("f4"), np.sin(az) / np.tan(al), np.cos(az) / np.tan(al), 1.0)
    L = np.exp(-L * 0.16)
    raw.append(np.stack([c, rain, L, np.clip(dbz / 70, 0, 1)], -1))
# how the storm moved between scans, so the picture can slide instead of fade
for f in range(len(T) - 1):
    a = np.clip(V[f].max(0), 10, 60) - 10
    b = np.clip(V[f + 1].max(0), 10, 60) - 10
    F = np.fft.fft2
    cc = np.fft.fftshift(np.real(np.fft.ifft2(np.conj(F(a - a.mean())) * F(b - b.mean()))))
    c0 = cc.shape[0] // 2
    w = cc[c0 - 7 : c0 + 8, c0 - 7 : c0 + 8]
    w = np.clip(w - w.max() * 0.93, 0, None)
    yy, xx = np.mgrid[-7:8, -7:8]
    mv.append([float((w * xx).sum() / w.sum()), float((w * yy).sum() / w.sum())])
mv = np.array(mv)
mv = gaussian_filter(mv, (1.5, 0))
print("storm motion km/h, east north", np.round(np.median(mv / np.diff(T)[:, None] * 60, 0), 0))
a = (np.stack(raw) * 255).clip(0, 255).astype("u1")
open(O + "storm.bin.gz", "wb").write(gzip.compress(a.tobytes(), 9, mtime=0))
print(a.shape, "gz MB", round(__import__("os").path.getsize(O + "storm.bin.gz") / 1e6, 1))
# noise for the cloud edges: billows at two sizes, repeating
rng = np.random.default_rng(4)


def worley(N, c):
    P = rng.random((c, c, c, 3))
    g = (np.arange(N) + 0.5) / N * c
    o = np.full((N, N, N), 9.0)
    z, y, x = np.meshgrid(g, g, g, indexing="ij")
    iz, iy, ix_ = z.astype(int), y.astype(int), x.astype(int)
    for dz in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                q = P[(iz + dz) % c, (iy + dy) % c, (ix_ + dx) % c]
                o = np.minimum(
                    o,
                    np.sqrt(
                        (iz + dz + q[..., 0] - z) ** 2
                        + (iy + dy + q[..., 1] - y) ** 2
                        + (ix_ + dx + q[..., 2] - x) ** 2
                    ),
                )
    return 1 - np.clip(o, 0, 1)


N = 72
lowN = 0.55 * worley(N, 4) + 0.30 * worley(N, 8) + 0.15 * worley(N, 16)
hi = 0.6 * worley(N, 9) + 0.4 * worley(N, 18)
s = lambda q: ((q - q.min()) / (q.max() - q.min()) * 255).astype("u1")
np.stack([s(lowN), s(hi)], -1).tofile(O + "billow.bin")
# land
z = rasterio.open(W + "source/wide_dem.tif").read(1)
m_ = 700
zs = gaussian_filter(z, 1.0)
q = np.linspace(0, 1999, m_)
zz = map_coordinates(zs, np.meshgrid(q, q, indexing="ij"), order=1)
(zz * 10).astype("<u2").tofile(O + "wide_z.bin")
Image.open(W + "source/wide_img.jpg").save(O + "wide.webp", quality=86)
gy_, gx_ = np.gradient(gaussian_filter(z, 0.7), 40.0)
nrm = np.stack([-gx_, gy_, np.ones_like(z)], -1)
nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype("u1")).save(O + "wide_n.webp", quality=92)
from skimage.measure import find_contours

b = np.load(W + "work/basin10.npz")
c = max(find_contours(gaussian_filter(b["mask"].astype(float), 2), 0.5), key=len)
ring = np.c_[float(b["x0"]) + c[:, 1] * 10 - E0, float(b["y1"]) - c[:, 0] * 10 - N0][::6]
G = np.load(W + "work/lightning.npy")
x, y = Transformer.from_crs(4326, 26912, always_xy=True).transform(G[:, 1], G[:, 2])
fl = []
key = np.round(G[:, 4]).astype(int) * 1000 + (G[:, 0] // 2).astype(int) % 1000
for u in np.unique(key):
    r = key == u
    e = G[r, 3]
    X_, Y_ = (x[r] * e).sum() / e.sum() - E0, (y[r] * e).sum() / e.sum() - N0
    if abs(X_) < 30e3 and abs(Y_) < 30e3:
        fl.append(
            [
                round(float(G[r, 0].min()), 3),
                round(X_ / 1e3, 2),
                round(Y_ / 1e3, 2),
                round(float(np.log10(e.sum() + 1)), 2),
            ]
        )
fl.sort()
shade = [round(float(r[1, 58:62, 58:62, 2].mean()), 3) for r in raw]
print("sun reaching the wash", list(zip(np.round(T).astype(int).tolist(), shade)))
tx, ty = Transformer.from_crs(4326, 26912, always_xy=True).transform(-111.29, 38.30)
a_, b_ = int((ty - N0) / 500 + 60), int((tx - E0) / 500 + 60)
sr = {int(r[4][:2]) * 60 + int(r[4][2:]) + 60: float(r[10]) for r in rows if r[3] == "20220623"}
print(
    "Torrey: model light, measured sunlight W/m2",
    [
        (
            int(t),
            round(float(r[1, b_ * 0 + a_, b_, 2]), 2) if 0 <= a_ < n and 0 <= b_ < n else None,
            sr.get(int(round(t / 5) * 5)),
        )
        for t, r in zip(T, raw)
    ],
)
json.dump(
    dict(
        shade=shade,
        n=n,
        nz=30,
        z0=1500,
        dz=500,
        cell=500,
        times=[round(float(q), 2) for q in T],
        move=np.round(mv, 3).tolist(),
        base=round(float(base)),
        wide=dict(n=m_, half=40000, cx=0, cy=0),
        ring=np.round(ring).astype(int).tolist(),
        flashes=fl,
    ),
    open(O + "storm.json", "w"),
)
d = np.array(fl)
print("flashes in the square", len(fl), "before 11:55", int((d[:, 0] < 715).sum()))
S = np.array([V[f].max(0)[46:55, 46:55].max() for f in range(len(T))])
print("peak echo over wash", list(zip(np.round(T).astype(int).tolist(), S.round().tolist())))
