# Pack the ground, sky openness, lidar plants and flood levels for the new scene. x east, y north, meters from 482000, 4235800, 1600.
from paths import W, O
from camfit import *
from scipy.ndimage import map_coordinates, gaussian_filter
import json, glob, laspy
from openness import sky

m = {}
x0, x1, y0, y1, s = -190, 260, 50, 330, 0.5
nx = int((x1 - x0) / s) + 1
ny = int((y1 - y0) / s) + 1
X, Y = np.meshgrid(x0 + np.arange(nx) * s, y0 + np.arange(ny) * s)
z = map_coordinates(H.astype("f8"), [Y + 299.5, X + 299.5], order=3, mode="nearest")
a = map_coordinates(sky(H, 1.0, 32, 500.0), [Y + 299.5, X + 299.5], order=1, mode="nearest")
(z * 100).clip(0, 65535).astype("<u2").tofile(O + "near_z.bin")
(a * 255).clip(0, 255).astype("u1").tofile(O + "near_ao.bin")
m["near"] = dict(x0=x0, y0=y0, s=s, nx=nx, ny=ny)
print("near", nx, ny, z.min(), z.max())
# far ground from the first version, 4 m
f = json.load(open(W + "work/far/meta.json"))["far"]
m["far"] = dict(x0=f["x0"] + 250, y1=f["y1"] + 200, s=f["s"], nx=f["nx"], ny=f["ny"])
import shutil

for n in ("far_z.bin", "far_ao.bin", "naip.jpg"):
    shutil.copy(W + "work/far/" + n, O + n)
# plants: lidar returns standing above the ground on slopes a plant can hold
Q = [P[:, [0, 1, 2, 3]]]
for t in glob.glob(W + "source/laz/8135_ok.laz"):
    l = laspy.read(t)
    x, y, zz = np.asarray(l.x) - 482000, np.asarray(l.y) - 4235800, np.asarray(l.z) - 1600
    k = (x > -190) & (x <= 0) & (y > 50) & (y < 330)
    Q.append(np.stack([x[k], y[k], zz[k], np.asarray(l.classification)[k]], 1))
Q = np.concatenate(Q)
Q = Q[Q[:, 3] == 1]
Q = Q[(Q[:, 0] > x0) & (Q[:, 0] < x1 - 1) & (Q[:, 1] > y0) & (Q[:, 1] < y1 - 1)]
g = map_coordinates(H.astype("f8"), [Q[:, 1] + 299.5, Q[:, 0] + 299.5], order=1)
sl = np.hypot(*np.gradient(gaussian_filter(H, 1.2)))
q = sl[(Q[:, 1] + 300).astype(int), (Q[:, 0] + 300).astype(int)]
h = Q[:, 2] - g
k = (h > 0.3) & (h < 6) & (q < 0.75)
V = np.c_[Q[k, :2], h[k]]
V = V[np.argsort(-V[:, 2])]
keep = []
G = {}
for v in V:
    r = max(0.55, 0.42 * v[2])
    c = (int(v[0] // 3), int(v[1] // 3))
    if any(
        np.hypot(v[0] - u[0], v[1] - u[1]) < max(r, u[3])
        for i in (-1, 0, 1)
        for j in (-1, 0, 1)
        for u in G.get((c[0] + i, c[1] + j), [])
    ):
        continue
    G.setdefault(c, []).append((*v, r))
    keep.append(v)
keep = np.array(keep)
m["plants"] = np.round(keep, 2).tolist()
print("plants", len(keep), "heights", np.percentile(keep[:, 2], [10, 50, 90]), "west of 0:", (keep[:, 0] < 0).sum())
# the flood levels are added by pack_canyon_water.py, and the trailhead by pack_trailhead_water.py
f0 = json.load(open(W + "work/far/meta.json"))
m["rain"] = f0["rain"]
j = json.load(open(O + "photos.json"))
m["photos"] = j
json.dump(m, open(O + "meta.json", "w"))
