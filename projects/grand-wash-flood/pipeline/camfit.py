# Find where a photo was taken: slide a camera until the lidar skyline lands on the photo's skyline.
from paths import W
import numpy as np, sys, json
from numba import njit, prange
from scipy.optimize import least_squares
from scipy.ndimage import label, median_filter
from PIL import Image, ImageDraw

P = np.load(W + "work/points.npy")
P = P[P[:, 3] < 7]
d1 = np.load(W + "work/dem1.npz")
d2 = np.load(W + "work/dem2.npz")
# surface at 1 m: bare ground, raised to the highest point in each cell
X0, Y0, NX, NY = 481700, 4235500, 1700, 1200


def samp(d, E, N):
    r = int(d["r"])
    z = d["z"]
    i = ((d["y1"] - N) / r).astype(int)
    j = ((E - d["x0"]) / r).astype(int)
    ok = (i >= 0) & (j >= 0) & (i < z.shape[0]) & (j < z.shape[1])
    o = np.full(E.shape, np.nan)
    o[ok] = z[i[ok], j[ok]]
    return o


E, N = np.meshgrid(X0 + np.arange(NX) + 0.5, Y0 + np.arange(NY) + 0.5)
H = samp(d1, E, N)
H2 = samp(d2, E, N)
H = np.where(np.isfinite(H) & (H > 1000), H, H2) - 1600
H = np.nan_to_num(H, nan=0).astype("f4")
top = H.copy()
i = (P[:, 1] + 300).astype(int)
j = (P[:, 0] + 300).astype(int)
np.maximum.at(top, (i, j), P[:, 2])
top = np.where(top > H + 25, H, top)  # stray returns


@njit(parallel=True)
def horizon(T, x, y, e, az0, az1, n, q=1.0):
    o = np.zeros((n, 3))
    for k in prange(n):
        a = az0 + (az1 - az0) * k / (n - 1)
        dx = np.sin(a)
        dy = np.cos(a)
        best = -9.0
        s = 4.0
        while s < 1250:
            i = int(y + dy * s + 300)
            j = int(x + dx * s + 300)
            if i < 0 or j < 0 or i >= T.shape[0] or j >= T.shape[1]:
                break
            t = (T[i, j] - e) / s
            if t > best:
                best = t
                o[k, 0] = x + dx * s
                o[k, 1] = y + dy * s
                o[k, 2] = T[i, j]
            s += 0.5 * q if s < 150 else 1.0 * q
    return o


def proj(p, c, w, h):
    x, y, e, yaw, pit, rol, f = c
    q = p - np.array([x, y, e])
    cw, sw, cp, sp = np.cos(yaw), np.sin(yaw), np.cos(pit), np.sin(pit)
    fw = q[:, 0] * sw + q[:, 1] * cw
    rt = q[:, 0] * cw - q[:, 1] * sw
    dd = fw * cp + q[:, 2] * sp
    up = -fw * sp + q[:, 2] * cp
    cr, sr = np.cos(rol), np.sin(rol)
    u, v = rt / dd, up / dd
    return w / 2 + (u * cr - v * sr) * f * h, h / 2 - (u * sr + v * cr) * f * h, dd


def skyline(path):
    im = Image.open(path).convert("RGB")
    s = 840 / im.size[1]
    im = im.resize((int(im.size[0] * s), 840))
    a = np.asarray(im).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    sky = (b > r + 4) & (b > 150) | ((r + g + b) > 690) & (b >= r - 6)
    L, n = label(sky)
    keep = np.unique(L[0][sky[0]])
    keep = keep[keep > 0]
    cnt = np.bincount(L.ravel())
    keep = [k for k in keep if cnt[k] > 800]
    m = np.isin(L, keep)
    h, w = m.shape
    v = np.where(m.any(0), h - 1 - np.argmax(m[::-1], 0), -1).astype(float)
    return im, median_filter(v, 5), m


def fit(path, starts, floor=1.65, tag="a"):
    im, v, m = skyline(path)
    w, h = im.size
    best = None
    cols = np.arange(4, w - 4, 3)

    def res(q):
        x, y, yaw, pit, rol, f, eye = q
        g = H[int(np.clip(y, -290, 890)) + 300, int(np.clip(x, -295, 1300)) + 300]
        c = (x, y, g + eye, yaw, pit, rol, f)
        hf = np.arctan(0.5 * w / h / f) + 0.12
        p = horizon(top, x, y, c[2], yaw - hf, yaw + hf, 500)
        u, vv, dd = proj(p, c, w, h)
        o = np.argsort(u)
        pv = np.interp(cols, u[o], vv[o])
        t = v[cols]
        r = np.where(t < 0, np.maximum(pv, 0) * 0.5, np.where(pv < 0, np.minimum(t + 20, 150), pv - t))
        return np.concatenate([np.clip(r, -150, 150), [(eye - floor) * 25, rol * 150]])

    for s in starts:
        q = np.array([s[0], s[1], np.radians(s[2]), np.radians(s[3]), 0, s[4], floor])
        r = least_squares(
            res,
            q,
            diff_step=[0.02, 0.01, 0.004, 0.02, 0.02, 0.01, 0.05],
            x_scale=[10, 5, 0.1, 0.1, 0.05, 0.1, 0.3],
            loss="soft_l1",
            f_scale=6,
            max_nfev=120,
        )
        if best is None or r.cost < best.cost:
            best = r
            print("start", s, "cost", round(r.cost, 1), np.round(r.x, 3))
    q = best.x
    g = H[int(q[1]) + 300, int(q[0]) + 300]
    c = [q[0], q[1], g + q[6], q[2], q[3], q[4], q[5]]
    hf = np.arctan(0.5 * w / h / q[5]) + 0.1
    u, vv, dd = proj(horizon(top, c[0], c[1], c[2], c[3] - hf, c[3] + hf, 900), c, w, h)
    D = ImageDraw.Draw(im)
    D.line([(a, b) for a, b in zip(u, vv) if -50 < b < h], fill=(255, 0, 0), width=2)
    e = res(q)[:-2]
    print(tag, "median skyline miss px of 840:", np.median(np.abs(e)), "90%", np.percentile(np.abs(e), 90))
    # raw points drawn over the photo as a second check
    A = P[(np.random.default_rng(1).random(len(P)) < 0.5)]
    u2, v2, d = proj(A[:, :3], c, w, h)
    return im, c, (w, h)


if __name__ == "__main__":
    out = sys.argv[1]
    r = []
    for tag, path, st in (
        (
            "NP01",
            W + "source/photos/Capitol_Reef_NP01.jpg",
            [(x, y, ya, 12, f) for x in (15, 35, 55) for y in (160, 170) for ya in (88, 96) for f in (0.75, 0.95)],
        ),
        (
            "NP11",
            sys.argv[2],
            [(x, y, ya, 12, f) for x in (0, 25, 50) for y in (155, 170) for ya in (88, 96) for f in (0.75, 0.95)],
        ),
    ):
        im, c, s = fit(path, st, tag=tag)
        r.append(im)
        json.dump({"cam": [float(k) for k in c], "size": s}, open(W + f"work/cam_{tag}.json", "w"))
        print(tag, np.round(c, 3))
    s = Image.new("RGB", (sum(i.size[0] for i in r), 840))
    x = 0
    for i in r:
        s.paste(i, (x, 0))
        x += i.size[0]
    s.save(out)
