# Pack the trailhead flood (every 2 minutes) and the Bear Canyon flow for the scene.
from paths import W, O
import numpy as np, json, gzip, sys
from scipy.ndimage import gaussian_filter, distance_transform_edt, binary_dilation, label

d = np.load(W + f"work/nest_lot_{sys.argv[1]}.npz")
H = d["h"].astype("f4")
U = d["u"].astype("f4")
V = d["v"].astype("f4")
t = d["t"]
z = d["z"].astype("f4") - 1600
x0, y1 = int(d["x0"]), int(d["y1"])
c = (20, 150, 600, 500)
H, U, V = [a[:, c[1] - 130 : c[3], c[0] - 20 : c[2]] for a in (H, U, V)]
z = z[c[1] - 130 : c[3], c[0] - 20 : c[2]]
x0 += c[0] - 20
y1 -= c[1] - 130  # drop nothing important: only the outer margin
want = np.arange(716, 860.1, 2.0)
idx = [int(np.argmin(abs(t - w))) for w in want]
ever = H.max(0) > 0.05
L, n = label(ever, np.ones((3, 3)))
ct = np.bincount(L.ravel())
ct[0] = 0
ever = np.isin(L, np.where(ct > 150)[0])
near = binary_dilation(ever, iterations=4)
_, (ia, ib) = distance_transform_edt(~ever, return_indices=True)
bed = gaussian_filter(np.where(ever, z, 0), 1.5) / np.maximum(gaussian_filter(ever.astype("f4"), 1.5), 1e-3)
bed = bed[ia, ib]
out = []
for i in idx:
    a = slice(max(i - 2, 0), i + 3)
    h = H[a].mean(0)
    w = h > 0.04
    q = np.where(w, h, 0) + np.where(ever, 2e-4, 0)
    lev = np.where(w, z + h, bed - 0.4)
    g = gaussian_filter(np.where(ever, lev * q, 0), 1.0) / np.maximum(gaussian_filter(q, 1.0), 1e-7)
    g = np.where(w, 0.7 * (z + h) + 0.3 * g, g)[ia, ib]
    g = gaussian_filter(g, 0.6)
    u = gaussian_filter(np.where(w, U[a].mean(0), 0), 1.0)
    v = gaussian_filter(np.where(w, V[a].mean(0), 0), 1.0)
    out.append(
        np.stack(
            [
                np.where(near, (g - bed + 1) * 50, 0).clip(0, 255),
                np.where(near, u * 16 + 128, 128).clip(0, 255),
                np.where(near, v * 16 + 128, 128).clip(0, 255),
            ]
        )
        .round()
        .astype("u1")
    )
out = np.array(out)
dl = out.copy()
dl[1:] = out[1:] - out[:-1]
raw = dl.tobytes() + (bed.astype("<f4")).tobytes() + near.astype("u1").tobytes()
open(O + "lot_water.bin.gz", "wb").write(gzip.compress(raw, 9, mtime=0))
ny, nx = z.shape
Q = d["Q"]
q = [
    [int(m), round(float(np.interp(m, Q[:, 0], Q[:, 1])), 1), round(float(np.interp(m, Q[:, 0], Q[:, 3])), 2)]
    for m in range(714, 861, 2)
]
me = json.load(open(O + "meta.json"))
me["lot"] = dict(
    water=dict(nx=nx, ny=ny, n=len(idx), x0=x0, y1=y1, times=want.tolist(), near=int(near.sum())),
    fall=q,
    mesh=json.load(open(W + "work/lot_mesh.json")),
    far=json.load(open(W + "work/lot_far.json")),
    plan=json.load(open(W + "work/lot_plan.json"))["R"],
    plants=json.load(open(W + "work/lot_plants.json")),
    trucks=[[30, 163, 138], [34.6, 159, 138], [40.2, 154, 137]],
)  # where: find_trucks.py
json.dump(me, open(O + "meta.json", "w"), separators=(",", ":"))
import os

print(
    nx,
    ny,
    len(idx),
    "x0",
    x0,
    "y1",
    y1,
    "wet cells",
    near.sum(),
    "MB",
    os.path.getsize(O + "lot_water.bin.gz") / 1e6,
    "top speed",
    np.hypot(U, V).max(),
    "fall",
    q[::6],
)
