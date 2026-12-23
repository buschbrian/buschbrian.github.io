# Pack the flood along the whole trail: water level, current and the minute water arrives, on 2 m nodes in the 64 m tiles of pack_trail.py.
# pack_trail_water.py tag         reads work/nest_trail_{tag}.npz, the 1 m model from the trailhead to the river
# pack_trail_water.py tag coarse  stands in with the 6 m model until that one has run
# File: for each tile, level in cm above 1600 m [frames, 33, 33] int16, then east and north current in 1/16 m/s int8, each as the
# change since the frame before; then the arrival minute times 10 [33, 33] uint16, 65535 where it never comes.
from paths import W, O
import numpy as np, json, gzip, sys
from scipy.ndimage import map_coordinates, median_filter, distance_transform_edt, gaussian_filter

E0, N0, Z0 = 482000, 4235800, 1600
tag, coarse = sys.argv[1], "coarse" in sys.argv[2:]
J = json.load(open(O + "trail.json"))
X0, Y1, NX, NY, T = J["box"]
times = np.arange(715, 860.1, 2.5)
if coarse:
    c, f = np.load(W + f"work/crop_{tag}.npz"), np.load(W + f"work/flood_{tag}.npz")
    dx, gx0, gy1, bed = float(c["dx"]), float(c["x0"]) - E0, float(c["y1"]) - N0, c["z"] - Z0
    t = f["t0"] + f["ft"] / 60
    h = median_filter(f["frames"].astype("f4"), size=(9, 1, 1))
    gy, gx = np.gradient(gaussian_filter(bed, 2), dx)
    s = np.hypot(gx, gy) + 1e-6
    way = -gx / s, gy / s
else:
    c = np.load(W + f"work/nest_trail_{tag}.npz")
    dx, gx0, gy1, bed = float(c["dx"]), float(c["x0"]) - E0, float(c["y1"]) - N0, c["z"] - Z0
    t, h = c["t"], c["h"].astype("f4")
    U, V = c["u"], c["v"]
ever = h.max(0) > 0.08
arrive = np.where(ever, t[np.argmax(h > 0.08, axis=0)], np.nan)
_, (ia, ib) = distance_transform_edt(~ever, return_indices=True)
F = []
for m in times:
    i = int(np.argmin(abs(t - m)))
    a = h[max(0, i - 1) : i + 2].mean(0)
    on = a > 0.03
    lev = np.where(on, bed + a, bed - 0.6)[ia, ib]
    if coarse:
        v = np.where(on, np.minimum(6, a**0.667 * np.sqrt(np.clip(s, 0.002, 0.035)) / 0.035), 0)
        u, v = way[0] * v, way[1] * v
    else:
        u, v = U[i].astype("f4"), V[i].astype("f4")
    F.append((lev, u[ia, ib], v[ia, ib]))
k = np.arange(0, T + 1, 2.0)
keep, out, arr = [], [], []
for i, j in J["tiles"]:
    x, y = np.meshgrid(X0 + i * T + k, Y1 - j * T - k)
    at = [(gy1 - y) / dx - 0.5, (x - gx0) / dx - 0.5]
    if at[0].max() < 0 or at[1].min() > ever.shape[1] or at[0].min() > ever.shape[0] or at[1].max() < 0:
        continue
    if map_coordinates(ever.astype("f4"), at, order=0, mode="constant").max() < 0.5:
        continue
    get = lambda a, o=1: map_coordinates(a, at, order=o, mode="nearest")
    L = np.array([(get(f[0]) * 100).round() for f in F]).astype("<i2")
    C = np.array([[(get(f[n]) * 16).round().clip(-127, 127) for f in F] for n in (1, 2)]).astype("i1")
    L[1:] -= L[:-1].copy()
    C[:, 1:] -= C[:, :-1].copy()
    keep.append([i, j])
    out.append(L.tobytes() + C.tobytes())
    a = get(np.nan_to_num(arrive[ia, ib], nan=6553.5), 0)
    arr.append((a * 10).round().clip(0, 65535).astype("<u2").tobytes())
open(O + "trail_water.bin.gz", "wb").write(gzip.compress(b"".join(out) + b"".join(arr), 9, mtime=0))
J["water"] = dict(tiles=keep, times=times.tolist(), run=tag + (" 6 m stand-in" if coarse else ""))
json.dump(J, open(O + "trail.json", "w"), separators=(",", ":"))
print("water tiles", len(keep), "frames", len(times))
