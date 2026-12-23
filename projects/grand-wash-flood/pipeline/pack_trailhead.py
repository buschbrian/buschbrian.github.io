# Ground, plants and masks for the trailhead scene. Meters from 481000 E, 4235000 N, 1600 m.
# The shape is USGS lidar. The finer ledges and joints on the cliffs are drawn in: up to about half a metre, in or out.
from paths import W, O
import numpy as np, json, gzip, os, sys, io, requests, laspy
from openness import sky
from PIL import Image
from scipy.ndimage import map_coordinates, gaussian_filter, distance_transform_edt, maximum_filter, minimum_filter

EX, EY = 481000, 4235000
rng = np.random.default_rng(5)
T = "plants" not in sys.argv
D = np.load(W + "work/dem1.npz")
X0, Y1 = int(D["x0"]) - EX, int(D["y1"]) - EY
dem = D["z"] - 1600


def crop(x0, x1, y0, y1):
    return dem[Y1 - y1 : Y1 - y0, x0 - X0 : x1 - X0].astype("f8")


B = (-400, 640, -399, 620)
G = crop(*B)
Gmn, Gmx = minimum_filter(G, 3), maximum_filter(G, 3)
rc = lambda x, y: np.array([B[3] - y - 0.5, x - B[0] - 0.5])
Gz = lambda x, y, o=3: np.clip(
    map_coordinates(G, rc(x, y), order=o, mode="nearest"),
    map_coordinates(Gmn, rc(x, y), order=1, mode="nearest"),
    map_coordinates(Gmx, rc(x, y), order=1, mode="nearest"),
)
AO = sky(G[::-1].astype("f4"), 1.0, 32, 600.0)[::-1]
R = (-260, 440, -230, 400)
L = json.load(open(W + "work/osm_lines.json"))
line = lambda n: np.array(L[n]) - [EX, EY]
gx, gy = np.meshgrid(np.arange(R[0], R[1]) + 0.5, R[3] - np.arange(R[3] - R[2]) - 0.5)


def dist(P, w=0):
    m = np.ones(gx.shape, bool)
    for a, b in zip(P[:-1], P[1:]):
        n = int(np.hypot(*(b - a)) * 2) + 2
        q = a + (b - a) * np.linspace(0, 1, n)[:, None]
        i = (R[3] - q[:, 1]).astype(int)
        j = (q[:, 0] - R[0]).astype(int)
        k = (i >= 0) & (j >= 0) & (i < m.shape[0]) & (j < m.shape[1])
        m[i[k], j[k]] = False
    return distance_transform_edt(m)


path = line("Grand Wash")
core = dist(path)


def size(x, y):
    d = core[
        np.clip((R[3] - y).astype(int), 0, core.shape[0] - 1), np.clip((x - R[0]).astype(int), 0, core.shape[1] - 1)
    ]
    t = np.clip((d - 70) / 130, 0, 1)
    return t * t * (3 - 2 * t)


def noise(p, seed):
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    o = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                h = (
                    (i[:, 0] + a) * 374761393
                    + (i[:, 1] + b) * 668265263
                    + (i[:, 2] + c) * 2147483647
                    + seed * 974634777
                )
                h = (h ^ (h >> 13)) * 1274126177
                h = ((h ^ (h >> 16)) & 0xFFFF) / 65535.0
                o = o + h * np.where(a, f[:, 0], 1 - f[:, 0]) * np.where(b, f[:, 1], 1 - f[:, 1]) * np.where(
                    c, f[:, 2], 1 - f[:, 2]
                )
    return o


if T:
    s = 3.0
    nx = int((R[1] - R[0]) / s) + 1
    ny = int((R[3] - R[2]) / s) + 1
    x, y = np.meshgrid(R[0] + np.arange(nx) * s, R[2] + np.arange(ny) * s)
    V = np.c_[x.ravel(), y.ravel()]
    V = np.c_[V, Gz(V[:, 0], V[:, 1])]
    a = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)).ravel()
    F = np.r_[np.c_[a, a + 1, a + nx], np.c_[a + 1, a + nx + 1, a + nx]]
    for it in range(14):
        E = np.sort(np.stack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]], 1).reshape(-1, 2), 1)
        key = E[:, 0] * len(V) + E[:, 1]
        ue, inv = np.unique(key, return_inverse=True)
        e0, e1 = ue // len(V), ue % len(V)
        ln = np.linalg.norm(V[e0] - V[e1], axis=1)
        hz = np.hypot(*(V[e0] - V[e1])[:, :2].T)
        mp = (V[e0] + V[e1]) / 2
        t = size(mp[:, 0], mp[:, 1])
        er = np.abs(Gz(mp[:, 0], mp[:, 1]) - mp[:, 2])
        rise = np.abs(V[e0, 2] - V[e1, 2]) / np.maximum(hz, 0.01)
        mk = ((ln > 1.9 + 4 * t) & (rise > 1.2) | (er > 0.15 + 0.8 * t) & (ln > 1.2 + 2 * t)) & (hz > 0.05)
        inv = inv.reshape(-1, 3)
        lg = ln[inv].argmax(1)
        r = np.arange(len(F))
        if mk.sum() < 50:
            break
        for _ in range(12):
            need = mk[inv].any(1) & ~mk[inv[r, lg]]
            if not need.any():
                break
            mk[inv[need, lg[need]]] = True
        ni = np.cumsum(mk) - 1 + len(V)
        mid = (V[e0[mk]] + V[e1[mk]]) / 2
        mid[:, 2] = Gz(mid[:, 0], mid[:, 1])
        V = np.r_[V, mid]
        c = (lg[:, None] + np.arange(3)) % 3
        f = np.take_along_axis(F, c, 1)
        e = np.take_along_axis(inv, c, 1)
        m = mk[e]
        A, b_, C = f.T
        n0, n1, n2 = np.where(m, ni[e], -1).T
        out = [f[~m[:, 0]]]
        k = m[:, 0] & ~m[:, 1] & ~m[:, 2]
        out += [np.c_[A, n0, C][k], np.c_[n0, b_, C][k]]
        k = m[:, 0] & m[:, 1] & ~m[:, 2]
        out += [np.c_[A, n0, C][k], np.c_[n0, b_, n1][k], np.c_[n0, n1, C][k]]
        k = m[:, 0] & ~m[:, 1] & m[:, 2]
        out += [np.c_[n0, b_, C][k], np.c_[A, n0, n2][k], np.c_[n0, C, n2][k]]
        k = m.all(1)
        out += [np.c_[A, n0, n2][k], np.c_[n0, b_, n1][k], np.c_[n2, n1, C][k], np.c_[n0, n1, n2][k]]
        F = np.concatenate(out)
        print("pass", it, len(V), len(F), flush=True)
    # ledges and joints on steep rock
    Gs = gaussian_filter(G, 1.3)
    dy, dx = np.gradient(Gs)
    sx = map_coordinates(dx, rc(V[:, 0], V[:, 1]), order=1, mode="nearest")
    sy = -map_coordinates(dy, rc(V[:, 0], V[:, 1]), order=1, mode="nearest")
    sl = np.hypot(sx, sy)
    k = np.clip((sl - 1.0) / 1.3, 0, 1)
    k = k * k * (3 - 2 * k)
    nh = np.c_[-sx, -sy] / np.maximum(sl, 1e-6)[:, None]
    th = np.exp(rng.normal(0.45, 0.65, 260))
    zb = np.cumsum(th) - 20
    of = rng.uniform(-1, 1, 261)
    zz = np.arange(-20, zb[-1], 0.1)
    st = gaussian_filter(of[np.searchsorted(zb, zz)], 1.6)
    zw = V[:, 2] + 3.0 * noise(np.c_[V[:, :2] / 45, V[:, 2] * 0], 1) + 0.5 * noise(V / 6, 2)
    led = np.interp(zw, zz, st)
    jt = (
        noise(np.c_[V[:, :2] / 4.2, V[:, 2] / 16], 3) - 0.5 + 0.6 * (noise(np.c_[V[:, :2] / 1.7, V[:, 2] / 5], 4) - 0.5)
    )
    d = k * (led * 0.42 + jt * 1.0)
    V[:, :2] += nh * d[:, None]
    V[:, 2] += (1 - k) * 0.10 * (noise(np.c_[V[:, :2] / 1.3, V[:, 2] * 0], 6) - 0.5) * np.clip(sl * 3, 0, 1)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros_like(V)
    for c in range(3):
        np.add.at(N, F[:, c], fn)
    N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
    ao = map_coordinates(AO, rc(V[:, 0] + nh[:, 0] * 1.5 * k, V[:, 1] + nh[:, 1] * 1.5 * k), order=1, mode="nearest")
    cx = V[F].mean(1)
    cell = ((cx[:, 1] - R[2]) // 70).astype(int) * 20 + ((cx[:, 0] - R[0]) // 70).astype(int)
    o = np.argsort(cell, kind="stable")
    F = F[o]
    cell = cell[o]
    u, s0, ct = np.unique(cell, return_index=True, return_counts=True)
    # reorder points by first use, so the file packs small
    first = np.full(len(V), len(F) * 3)
    np.minimum.at(first, F.ravel(), np.arange(F.size))
    od = np.argsort(first)
    inv = np.empty(len(V), int)
    inv[od] = np.arange(len(V))
    V, N, ao = V[od], N[od], ao[od]
    F = inv[F]
    zlo, zhi = V[:, 2].min() - 1, V[:, 2].max() + 1
    q = np.c_[
        (V[:, 0] - R[0] + 3) / (R[1] - R[0] + 6),
        (V[:, 1] - R[2] + 3) / (R[3] - R[2] + 6),
        (V[:, 2] - zlo) / (zhi - zlo),
    ]
    dl = np.diff(np.r_[0, F.ravel()]).astype("<i4")
    raw = (
        (q * 65535).round().astype("<u2").T.tobytes()
        + (N * 127).round().astype("i1").T.tobytes()
        + (ao * 255).astype("u1").tobytes()
    )
    raw += b"\0" * (-len(raw) % 4) + dl.tobytes()
    open(O + "lot_mesh.bin.gz", "wb").write(gzip.compress(raw, 9, mtime=0))
    M = dict(
        nv=len(V),
        nf=len(F),
        box=[R[0] - 3, R[1] + 3, R[2] - 3, R[3] + 3, zlo, zhi],
        parts=[[int(a), int(b)] for a, b in zip(s0, ct)],
    )
    json.dump(M, open(W + "work/lot_mesh.json", "w"))
    print("mesh", M["nv"], M["nf"], os.path.getsize(O + "lot_mesh.bin.gz") / 1e6, "MB")
    # far ground, 8 m
    d2 = np.load(W + "work/dem2.npz")
    r = int(d2["r"])
    fx = np.arange(-760, 2700, 8.0)
    fy = np.arange(1500, -2100, -8.0)
    zz2 = gaussian_filter(d2["z"].astype("f8"), 1.5) - 1600
    XX, YY = np.meshgrid(fx, fy)
    fz = map_coordinates(zz2, [(d2["y1"] - EY - YY) / r - 0.5, (XX + EX - d2["x0"]) / r - 0.5], order=1, mode="nearest")
    fa = sky(fz[::-1].astype("f4"), 8.0, 24, 2500.0)[::-1]
    fz.astype("<f4").tofile(O + "lotfar_z.bin")
    (fa * 255).astype("u1").tofile(O + "lotfar_ao.bin")
    json.dump(dict(x0=float(fx[0]), y1=float(fy[0]), s=8, nx=len(fx), ny=len(fy)), open(W + "work/lot_far.json", "w"))
    q = requests.get(
        "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export",
        params=dict(
            bbox=f"{EX + fx[0]},{EY + fy[-1]},{EX + fx[-1]},{EY + fy[0]}",
            bboxSR=26912,
            imageSR=26912,
            size="1970,2048",
            format="jpg",
            f="image",
        ),
        timeout=200,
    )
    im = Image.open(io.BytesIO(q.content)).convert("RGB")
    im.save(O + "lotfar.webp", quality=82)
    print("far", len(fx), len(fy), im.size)
# worn ground: the road, the lot, and how far each spot stands above the wash
road = dist(line("Grand Wash Road"))
tr = dist(line("Cassidy Arch Trail"))
tr2 = dist(line("Grand Wash Trail"))
P = np.array(
    [
        (72, 112),
        (84, 117),
        (97, 119),
        (112, 118),
        (124, 113),
        (134, 106),
        (135, 97),
        (126, 89),
        (114, 89),
        (104, 91),
        (96, 97),
        (84, 102),
    ]
)
from matplotlib.path import Path

lot = Path(P).contains_points(np.c_[gx.ravel(), gy.ravel()]).reshape(gx.shape)
lot = gaussian_filter(lot.astype(float), 1.6)
g = G[B[3] - R[3] : B[3] - R[2], R[0] - B[0] : R[1] - B[0]]
bed = dist(path)
i, j = np.where(bed == 0)
ii = distance_transform_edt(bed > 0, return_distances=False, return_indices=True)
up = g - gaussian_filter(g[ii[0], ii[1]], 3)
rd = np.maximum(np.clip((5.2 - road) / 2.2, 0, 1), lot)
tl = np.maximum(np.clip((1.6 - tr) / 1.0, 0, 1), np.clip((1.6 - tr2) / 1.0, 0, 1))
Image.fromarray(np.stack([rd * 255, np.clip(up / 8, 0, 1) * 255, tl * 255], -1).astype("u1")).save(O + "lot_plan.png")
json.dump(dict(R=R), open(W + "work/lot_plan.json", "w"))
# plants: lidar returns standing above the ground
Q = []
for t in ("8135_ok", "8035", "8034", "8134"):
    p = W + f"source/laz/{t}.laz"
    try:
        l = laspy.read(p)
    except Exception as e:
        print("no", t, e)
        continue
    x, y, zz = np.asarray(l.x) - EX, np.asarray(l.y) - EY, np.asarray(l.z) - 1600
    k = (np.asarray(l.classification) == 1) & (x > R[0] + 4) & (x < R[1] - 4) & (y > R[2] + 4) & (y < R[3] - 4)
    Q.append(np.stack([x[k], y[k], zz[k]], 1))
    print(t, k.sum())
Q = np.concatenate(Q)
h = Q[:, 2] - Gz(Q[:, 0], Q[:, 1], 1)
dy, dx = np.gradient(gaussian_filter(G, 1.5))
sl = map_coordinates(np.hypot(dx, dy), rc(Q[:, 0], Q[:, 1]), order=1)
k = (h > 0.5) & (h < 7) & (sl < 1.0)
V = np.c_[Q[k, :2], h[k]]
V = V[np.argsort(-V[:, 2])]
keep = []
C = {}
for v in V:
    r = max(0.8, 0.5 * v[2])
    c = (int(v[0] // 4), int(v[1] // 4))
    if any(
        np.hypot(v[0] - w[0], v[1] - w[1]) < max(r, w[3])
        for i in (-1, 0, 1)
        for j in (-1, 0, 1)
        for w in C.get((c[0] + i, c[1] + j), ())
    ):
        continue
    C.setdefault(c, []).append((*v, r))
    keep.append(v)
keep = np.array(keep)
ri = (R[3] - keep[:, 1]).astype(int)
rj = (keep[:, 0] - R[0]).astype(int)
keep = keep[(rd[ri, rj] < 0.3)]
json.dump(np.round(keep, 1).tolist(), open(W + "work/lot_plants.json", "w"))
print(
    "plants",
    len(keep),
    np.percentile(keep[:, 2], [10, 50, 90, 99]),
    "by quarter",
    [(int(((keep[:, 0] < 0) == a).sum()), int(((keep[:, 1] < 0) == a).sum())) for a in (True, False)],
)
