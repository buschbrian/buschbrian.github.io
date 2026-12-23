# What the trail's ground needs beyond its heights: the true face of the walls, where plants stand, where water runs, how much
# sky the floor sees, what can be seen from each part of the trail, and the hills past the edge. Run pack_trail.py first.
# Meters from 482000 E, 4235800 N, 1600 m (EPSG:26912), the frame of trail.json.
from paths import W, O
import gzip, heapq, io, json, sys
import laspy, numpy as np, rasterio
from numba import njit, prange
from scipy.ndimage import gaussian_filter, map_coordinates, maximum_filter
from openness import sky

J = json.load(open(O + "trail.json"))
X0, Y1, NX, NY, T = J["box"]
E0, N0, Z0 = 482000, 4235800, 1600
D = np.load(W + "work/dem1.npz")
z1, dx0, dy1 = D["z"] - Z0, float(D["x0"]) - E0, float(D["y1"]) - N0


def ground(x, y, order=1):
    return map_coordinates(z1, [dy1 - y - 0.5, x - dx0 - 0.5], order=order, mode="nearest")


tiles = np.array(J["tiles"])
fine = np.zeros((NY, NX), bool)
fine[tiles[:, 1], tiles[:, 0]] = True
line = np.array(J["line"])
far_from_line = lambda x, y: np.min(np.hypot(x[:, None] - line[::4, 0], y[:, None] - line[::4, 1]), 1)
H = np.pad(ground(*np.meshgrid(X0 + np.arange(NX * T + 1.0), Y1 - np.arange(NY * T + 1.0))).astype("f4"), 0)
print("heights", H.shape, flush=True)

# ---- height above the nearest channel, and how much ground drains through each place, on a 2 m grid
A2 = H[::2, ::2].astype("f8")
chan = np.zeros(A2.shape, bool)
for k in ("line", "river", "wash"):
    p = np.array(J[k])
    p = np.concatenate([p[:-1] + (p[1:] - p[:-1]) * t for t in (0, 0.33, 0.67)])
    i, j = ((Y1 - p[:, 1]) / 2).round().astype(int), ((p[:, 0] - X0) / 2).round().astype(int)
    m = (i >= 0) & (j >= 0) & (i < A2.shape[0]) & (j < A2.shape[1])
    chan[i[m], j[m]] = True


@njit
def drain(z, chan, least):
    # water leaves each cell by the way the flood of the grid from its edges came in
    ny, nx = z.shape
    to = np.full(ny * nx, -1, np.int64)
    done = np.zeros(ny * nx, np.uint8)
    order = np.empty(ny * nx, np.int64)
    q = [(0.0, 0)]
    q.pop()
    for i in range(ny):
        for j in range(nx):
            if i == 0 or j == 0 or i == ny - 1 or j == nx - 1:
                heapq.heappush(q, (z[i, j], i * nx + j))
                done[i * nx + j] = 1
    n = 0
    while q:
        h, k = heapq.heappop(q)
        order[n] = k
        n += 1
        i, j = k // nx, k % nx
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                u, v = i + a, j + b
                if u < 0 or v < 0 or u >= ny or v >= nx:
                    continue
                w = u * nx + v
                if done[w]:
                    continue
                done[w] = 1
                to[w] = k
                heapq.heappush(q, (max(h, z[u, v]), w))
    acc = np.ones(ny * nx)
    for o in range(n - 1, -1, -1):
        k = order[o]
        if to[k] >= 0:
            acc[to[k]] += acc[k]
    up = np.zeros(ny * nx)
    base = np.zeros(ny * nx)
    for o in range(n):
        k = order[o]
        i, j = k // nx, k % nx
        if chan[i, j] or acc[k] > least or to[k] < 0:
            base[k] = z[i, j]
        else:
            base[k] = base[to[k]]
        up[k] = max(0.0, z[i, j] - base[k])
    return acc.reshape(ny, nx), up.reshape(ny, nx)


acc, up = drain(A2 + 0.02 * gaussian_filter(np.random.default_rng(3).normal(size=A2.shape), 1.2), chan, 6000)
up = gaussian_filter(np.minimum(up, 14), 0.7)
rill = gaussian_filter(np.clip((np.log2(acc) - 4.5) / 8, 0, 1), 0.6)
cut = lambda g, n: np.array([g[b * n : b * n + n + 1, a * n : a * n + n + 1] for a, b in tiles])
lay = np.stack([cut(np.clip(up * 20, 0, 255), 32), cut(rill * 255, 32)]).round().astype("u1")
print("channels", lay.shape, flush=True)

# ---- open sky at the ground, 4 m apart
AO = sky(H[::2, ::2][::-1], 2.0, 32, 600.0)[::-1]
open_ = cut((AO[::2, ::2] * 255).round(), 16).astype("u1")

# ---- lidar points: the 1 m heights leave out the points on sheer and hanging rock. Bring the walls out to where the points are
P = []
for t in ("8135_ok", "8235", "8236"):
    l = laspy.read(W + f"source/laz/{t}.laz")
    x, y, zz, c = np.asarray(l.x) - E0, np.asarray(l.y) - N0, np.asarray(l.z) - Z0, np.asarray(l.classification)
    i, j = ((Y1 - y) // T).astype(int), ((x - X0) // T).astype(int)
    k = (i >= 0) & (j >= 0) & (i < NY) & (j < NX) & (c < 3)
    k[k] = fine[i[k], j[k]]
    P.append(np.c_[x[k], y[k], zz[k], c[k]])
P = np.concatenate(P)
print("points", len(P), flush=True)
Hs = gaussian_filter(H, 1.0)
gy, gx = np.gradient(Hs)
gy = -gy
at = lambda g, x, y: map_coordinates(g, [Y1 - y, x - X0], order=1, mode="nearest")
VZ, VH = 4.0, 2.0  # wall cells: 2 m across, 4 m tall
nz = 110
key = lambda x, y, zz: (
    ((zz + 40) / VZ).round().astype(np.int64) * 4_000_000
    + ((Y1 - y) / VH).round().astype(np.int64) * 2000
    + ((x - X0) / VH).round().astype(np.int64)
)
# places on the walls: each step along the grid that crosses a level 4 m apart
walls = []
for ax in (0, 1):
    a = H[:-1] if ax == 0 else H[:, :-1]
    b = H[1:] if ax == 0 else H[:, 1:]
    lo, hi = np.minimum(a, b), np.maximum(a, b)
    s = np.argwhere(hi - lo > 1.6)
    for i, j in ((s[:, 0], s[:, 1]),):
        for n in range(int((lo.min() + 40) / VZ), int((hi.max() + 40) / VZ) + 1):
            lv = n * VZ - 40
            p, q = a[i, j], b[i, j]
            m = (np.minimum(p, q) <= lv) & (np.maximum(p, q) > lv)
            f = (lv - p[m]) / (q[m] - p[m])
            yy = Y1 - i[m] - (f if ax == 0 else 0)
            xx = X0 + j[m] + (f if ax == 1 else 0)
            walls.append(np.c_[xx, yy, np.full(m.sum(), lv)])
V = np.concatenate(walls)
i, j = ((Y1 - V[:, 1]) // T).astype(int).clip(0, NY - 1), ((V[:, 0] - X0) // T).astype(int).clip(0, NX - 1)
V = V[fine[i, j]]
g = np.c_[at(gx, V[:, 0], V[:, 1]), at(gy, V[:, 0], V[:, 1])]
steep = np.hypot(*g.T)
V, g = V[steep > 1.1], g[steep > 1.1]
N = -g / np.hypot(*g.T)[:, None]
print("wall places", len(V), flush=True)
o = np.lexsort((P[:, 0] // 2, P[:, 1] // 2))
P = P[o].astype("f8")
cell = ((P[:, 1] // 2) + 2000).astype(np.int64) * 4096 + ((P[:, 0] // 2) + 1000).astype(np.int64)


@njit(parallel=True)
def reach(V, N, P, cell):
    d = np.full(len(V), np.nan)
    for q in prange(len(V)):
        x, y, z = V[q]
        nx, ny = N[q]
        got = np.empty(400)
        n = 0
        for b in range(int((y - 7) // 2), int((y + 7) // 2) + 1):
            lo = np.searchsorted(cell, (b + 2000) * 4096 + int((x - 7) // 2) + 1000)
            hi = np.searchsorted(cell, (b + 2000) * 4096 + int((x + 7) // 2) + 1001)
            for k in range(lo, hi):
                if abs(P[k, 2] - z) > 2.2:
                    continue
                u, v = P[k, 0] - x, P[k, 1] - y
                s = u * nx + v * ny
                if abs(v * nx - u * ny) > 1.4 or s < -2.0 or s > 5.5 or n >= 400:
                    continue
                got[n] = s
                n += 1
        if n >= 4:
            e = np.sort(got[:n])
            d[q] = e[int(n * 0.6)]
    return d


d = reach(V, N, P, cell)
ok = np.isfinite(d)
print("measured", ok.mean().round(3), "offset percentiles", np.percentile(d[ok], [1, 10, 50, 90, 99]).round(2), flush=True)
K = key(V[:, 0], V[:, 1], V[:, 2])
uk, inv = np.unique(K, return_inverse=True)
num = np.bincount(inv[ok], d[ok], len(uk))
cnt = np.bincount(inv[ok], minlength=len(uk))
val = np.where(cnt > 0, num / np.maximum(cnt, 1), np.nan)
# smooth among neighbors, and fill where no point fell
hop = [a * 4_000_000 + b * 2000 + c for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1)]
near = np.stack([np.clip(np.searchsorted(uk, uk + h), 0, len(uk) - 1) for h in hop], 1)
hit = np.stack([uk[near[:, n]] == uk + h for n, h in enumerate(hop)], 1)
w = np.where(cnt > 0, np.minimum(cnt, 6) / 6, 0.02)
v = np.where(cnt > 0, val, 0.0)
q = v.copy()
for _ in range(6):
    s = (q[near] * hit * w[near]).sum(1) / (hit * w[near]).sum(1)
    q = np.where(cnt > 0, 0.55 * v + 0.45 * s, s * 0.95)
    w = np.where(cnt > 0, w, np.maximum(w, 0.3 * (hit * w[near]).max(1)))
# rock leans out over what is under it by degrees: 1.6 m more for each 4 m up, and 0.7 m where nothing is under it
lev = uk // 4_000_000
for n in range(lev.min(), lev.max() + 1):
    m = np.flatnonzero(lev == n)
    most = np.full(len(m), -9.0)
    for b in (-1, 0, 1):
        for c in (-1, 0, 1):
            k = uk[m] - 4_000_000 + b * 2000 + c
            i = np.clip(np.searchsorted(uk, k), 0, len(uk) - 1)
            most = np.maximum(most, np.where(uk[i] == k, q[i], -9.0))
    q[m] = np.minimum(q[m], np.where(most < -8, 0.7, np.maximum(most, 0) + 1.6))
off = np.clip((q * 25).round(), -127, 127).astype("i1")
keep = np.ones(len(uk), bool)
uk, off = uk[keep], off[keep]
step = np.diff(np.r_[0, uk])
print("wall cells", len(uk), "largest step", step.max(), flush=True)

# ---- plants: returns that stand above gentle ground
Q = P[P[:, 3] == 1]
h = Q[:, 2] - at(H, Q[:, 0], Q[:, 1])
sl = at(np.hypot(gx, gy), Q[:, 0], Q[:, 1])
cliff = at(maximum_filter(H, 7), Q[:, 0], Q[:, 1]) - at(H, Q[:, 0], Q[:, 1])
k = (h > 0.35) & (h < 9) & (sl < 0.85) & ((h < 2) | (cliff < 5)) & (cliff < 9)
Q = np.c_[Q[k, :2], h[k]]
Q = Q[np.argsort(-Q[:, 2])]


@njit
def thin(Q, x0, y1, nx, ny):
    head = np.full((ny, nx), -1, np.int64)
    nxt = np.full(len(Q), -1, np.int64)
    keep = np.zeros(len(Q), np.uint8)
    for n in range(len(Q)):
        x, y, h = Q[n]
        r = max(0.7, 0.45 * h)
        i, j = int((y1 - y) / 4), int((x - x0) / 4)
        clear = True
        for a in range(max(0, i - 1), min(ny, i + 2)):
            for b in range(max(0, j - 1), min(nx, j + 2)):
                k = head[a, b]
                while k >= 0 and clear:
                    if np.hypot(x - Q[k, 0], y - Q[k, 1]) < max(r, max(0.7, 0.45 * Q[k, 2])):
                        clear = False
                    k = nxt[k]
        if clear:
            keep[n] = 1
            nxt[n] = head[i, j]
            head[i, j] = n
    return keep


Q = Q[thin(Q, X0, Y1, NX * 16, NY * 16) > 0]
road = np.array(J["road"])
Q = Q[np.min(np.hypot(Q[:, None, 0] - road[:, 0], Q[:, None, 1] - road[:, 1]), 1) > 6]
ti = ((Y1 - Q[:, 1]) // T).astype(int) * NX + ((Q[:, 0] - X0) // T).astype(int)
Q = Q[np.argsort(ti, kind="stable")]
print("plants", len(Q), "heights", np.percentile(Q[:, 2], [10, 50, 90, 99]).round(2), flush=True)
plants = (
    (((Q[:, 0] - X0) * 16).round().astype("<u2")).tobytes()
    + (((Y1 - Q[:, 1]) * 16).round().astype("<u2")).tobytes()
    + ((Q[:, 2] * 25).clip(0, 255).round().astype("u1")).tobytes()
)

# ---- which tiles can be seen from the trail, for each 10 m of it, standing or lifted by the water, and a little to each side
slot = np.full((NY, NX), -1, np.int64)
slot[tiles[:, 1], tiles[:, 0]] = np.arange(len(tiles))


@njit(parallel=True)
def seen(eye, own, H, slot, n, m, x0, y1, T):
    out = np.zeros((m, n), np.uint8)
    ny, nx = H.shape
    for e in prange(len(eye)):
        x, y, z = eye[e]
        for a in range(1800):
            c, s = np.cos(a * np.pi / 900), np.sin(a * np.pi / 900)
            t, top = 1.0, -9.0
            while t < 1500:
                u, v = x + c * t - x0, y1 - y - s * t
                if u < 1 or v < 1 or u >= nx - 1 or v >= ny - 1:
                    break
                g = (H[int(v), int(u)] - z) / t
                if g >= top - 0.01:
                    k = slot[int(v / T), int(u / T)]
                    if k >= 0:
                        out[own[e], k] = 1
                    top = max(top, g)
                t += 0.7 if t < 120 else 1.0 if t < 400 else 1.6
    return out


sl_ = np.r_[0, np.cumsum(np.hypot(*np.diff(line[:, :2], axis=0).T))]
m = int(sl_[-1] // 10) + 1
eye, own = [], []
for n in range(m):
    for ds in (0, 5):
        s = min(n * 10 + ds, sl_[-1])
        x, y = np.interp(s, sl_, line[:, 0]), np.interp(s, sl_, line[:, 1])
        a, b = np.interp(s + 3, sl_, line[:, 0]) - np.interp(s - 3, sl_, line[:, 0]), np.interp(s + 3, sl_, line[:, 1]) - np.interp(s - 3, sl_, line[:, 1])
        q = np.hypot(a, b)
        g0 = ground(np.array([x]), np.array([y]))[0]
        for side, lift in ((0, 1.7), (0, 6.5), (-7, 4), (7, 4)):
            u, v = x - b / q * side, y + a / q * side
            g = ground(np.array([u]), np.array([v]))[0]
            if g - g0 < 3:
                eye.append((u, v, max(g + 1.7, g0 + lift)))
                own.append(n)
vis = seen(np.array(eye), np.array(own), H, slot, len(tiles), m, X0, Y1, T)
print("seen from a place: tiles", np.percentile(vis.sum(1), [0, 50, 100]), flush=True)

# ---- hills past the edge, 64 m apart, from the 40 m heights
r = rasterio.open(W + "source/wide_dem.tif")
wd = r.read(1).astype("f8")
fx, fy = np.arange(-7040, 7744 + 1, 64.0), np.arange(7552, -6784 - 1, -64.0)
xx, yy = np.meshgrid(fx, fy)
hill = map_coordinates(wd, [(r.bounds.top - N0 - yy) / 40 - 0.5, (xx + E0 - r.bounds.left) / 40 - 0.5], order=1, mode="nearest") - Z0

head = dict(
    lay=len(tiles),
    plants=len(Q),
    walls=len(uk),
    seen=list(vis.shape),
    hills=[float(fx[0]), float(fy[0]), len(fx), len(fy), 64],
)
steps = b"".join(((step >> s) & 255).astype("u1").tobytes() for s in (0, 8, 16, 24))
b = json.dumps(head, separators=(",", ":")).encode()
b += b" " * (-(len(b) + 4) % 4)
raw = np.uint32(len(b)).tobytes() + b
for part in (
    np.diff(lay.astype("i2"), axis=-1, prepend=0).astype("u1").tobytes(),
    np.diff(open_.astype("i2"), axis=-1, prepend=0).astype("u1").tobytes(),
    plants,
    steps,
    off.tobytes(),
    np.packbits(vis, axis=1, bitorder="little").tobytes(),
    (hill * 5).round().astype("<i2").view("u1").reshape(-1, 2).T.tobytes(),
):
    raw += part
    print("part", len(part), len(gzip.compress(part, 9)))
z = gzip.compress(raw, 9, mtime=0)
open(O + "trail_ground.bin.gz", "wb").write(z)
print("trail_ground.bin.gz", len(z))
if "aerial" in sys.argv:
    import requests
    from PIL import Image

    q = requests.get(
        "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export",
        params=dict(bbox=f"{E0 + X0},{N0 + Y1 - NY * T},{E0 + X0 + NX * T},{N0 + Y1}", bboxSR=26912, imageSR=26912, size="2048,1839", format="jpg", f="image"),
        timeout=120,
    )
    im = Image.open(io.BytesIO(q.content)).convert("RGB")
    im.save(O + "trail_aerial.webp", quality=72)
    print("aerial", im.size)
