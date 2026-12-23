# Pack the 1 m canyon flood for the "In the wash" view: water level every 2 minutes on a 3 m grid, and the downstream direction.
from paths import W, O
import numpy as np, json, sys
from scipy.ndimage import gaussian_filter, distance_transform_edt, label

d = np.load(W + f"work/nest_wash_{sys.argv[1]}.npz")
H = d["h"].astype("f4")
U = d["u"].astype("f4")
V = d["v"].astype("f4")
t = d["t"]
z = d["z"].astype("f4")
z = z - 1600 if z.max() > 1000 else z
x0, y1 = float(d["x0"]), float(d["y1"])
x0 -= 482000 * (x0 > 1e5)
y1 -= 4235800 * (y1 > 1e5)
print(H.shape, x0, y1, "t", t[0], t[-1], "z", z.min(), z.max())
ever = H.max(0) > 0.10
L, n = label(ever, np.ones((3, 3)))
ct = np.bincount(L.ravel())
ct[0] = 0
ever = L == ct.argmax()
_, (ia, ib) = distance_transform_edt(~ever, return_indices=True)
bed = gaussian_filter(np.where(ever, z, 0), 3) / np.maximum(gaussian_filter(ever.astype("f4"), 3), 1e-3)
want = np.arange(715, 859.1, 2.0)
out = []
S = 3
for w in want:
    i = int(np.argmin(abs(t - w)))
    h = H[max(i - 2, 0) : i + 3].mean(0)
    on = ever & (h > 0.05)
    q = np.where(on, h**1.5, 0) + np.where(ever, 1e-4, 0)
    lev = np.where(on, z + h, z - 1.5)
    g = gaussian_filter(np.where(ever, lev * q, 0), 2.5) / np.maximum(gaussian_filter(q, 2.5), 1e-8)
    g = g[ia, ib]
    g = gaussian_filter(g, 1.0)
    ny, nx = [v // S * S for v in g.shape]
    out.append(g[:ny, :nx].reshape(ny // S, S, nx // S, S).mean((1, 3)))
out = np.array(out)
(out * 100).clip(0, 65535).round().astype("<u2").tofile(O + "level.bin")
u = np.where(ever, (U * H).sum(0), 0)
v = np.where(ever, (V * H).sum(0), 0)
u, v = [gaussian_filter(a[ia, ib], 3) for a in (u, v)]
ny, nx = [k // S * S for k in u.shape]
u, v = [a[:ny, :nx].reshape(ny // S, S, nx // S, S).mean((1, 3)) for a in (u, v)]
m = np.hypot(u, v) + 1e-6
np.stack([u / m, v / m]).astype("<f4").tofile(O + "flow.bin")
me = json.load(open(O + "meta.json"))
me["water"] = dict(nx=out.shape[2], ny=out.shape[1], n=len(want), s=S, x0=x0, y1=y1, times=want.tolist())
json.dump(me, open(O + "meta.json", "w"), separators=(",", ":"))
print("water", {k: v for k, v in me["water"].items() if k != "times"}, "lot kept", "lot" in me)
for X in (-100, -38, 0, 40, 80, 120, 160, 190):
    c = int(X - x0)
    col = np.where(ever[:, c], z[:, c], 999)
    r = int(col.argmin())
    print(
        X,
        "y",
        round(y1 - r),
        "bed",
        round(float(z[r, c]), 2),
        "depth",
        [
            (int(a), round(float(H[int(np.argmin(abs(t - a))), r, c]), 2))
            for a in (720, 735, 750, 765, 780, 795, 820, 840, 859)
        ],
        "packed top",
        round(float(out[:, r // S, c // S].max()), 2),
        "model top",
        round(float((z[r, c] + H[:, r, c]).max()), 2),
    )
