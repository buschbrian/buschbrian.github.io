# Pack the ground for the whole trail, from the upper trailhead to the Fremont River across Highway 24.
# x east, y north, z up, meters from 482000, 4235800, 1600. Tiles are 64 m: 1 m heights along the wash, the road and the river, 8 m farther out.
from paths import W, O
import numpy as np, json, gzip
from scipy.ndimage import map_coordinates, gaussian_filter1d
from pyproj import Transformer

E0, N0, Z0, T = 482000, 4235800, 1600, 64
D = np.load(W + "work/dem1.npz")
z, dx0, dy1 = D["z"], float(D["x0"]), float(D["y1"])
X0, Y1, NX, NY = -1216, 1792, 49, 44  # the west and north edge, and tiles across and down


def ground(x, y, order=1):
    return map_coordinates(z, [dy1 - (y + N0) - 0.5, (x + E0) - dx0 - 0.5], order=order, mode="nearest") - Z0


to = Transformer.from_crs(4326, 26912, always_xy=True)
osm = {
    e["id"]: np.array([to.transform(p["lon"], p["lat"]) for p in e["geometry"]]) - [E0, N0]
    for e in json.load(open(W + "source/trail/osm_mouth.json"))["elements"]
    if e["type"] == "way"
}
inside = lambda p: p[(p[:, 0] > X0) & (p[:, 0] < X0 + NX * T) & (p[:, 1] < Y1) & (p[:, 1] > Y1 - NY * T)]
trail = osm[1002816362][::-1]
road, river, wash = inside(osm[1016218090])[::-1], inside(osm[47199238]), inside(osm[322036089])


def even(p, step, smooth=0):
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    t = np.arange(0, s[-1], step)
    q = np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]
    return gaussian_filter1d(q, smooth, axis=0, mode="nearest") if smooth else q


line = even(trail, 2.0, 2)
# 1 m tiles: within 110 m of the trail, and 80 m of the road and river near the mouth
near = [(even(trail, 8), 110), (even(wash, 8), 110)]
mouth = np.array([1163, 925])
for p in (road, river):
    q = even(p, 8)
    near.append((q[np.hypot(*(q - mouth).T) < 750], 80))
fine = np.zeros((NY, NX), bool)
for p, r in near:
    for x, y in p:
        for j in range(max(0, int((Y1 - y - r) // T)), min(NY, int((Y1 - y + r) // T) + 1)):
            for i in range(max(0, int((x - r - X0) // T)), min(NX, int((x + r - X0) // T) + 1)):
                a, b = X0 + i * T, Y1 - j * T
                if np.hypot(x - np.clip(x, a, a + T), y - np.clip(y, b - T, b)) < r:
                    fine[j, i] = True
tiles = [[int(i), int(j)] for j, i in np.argwhere(fine)]
k = np.arange(T + 1.0)
out = []
for i, j in tiles:
    x, y = np.meshgrid(X0 + i * T + k, Y1 - j * T - k)
    a = (ground(x, y) * 100).round().astype("i4")
    d = a.copy()
    d[:, 1:] -= a[:, :-1]
    d[1:, 0] -= a[:-1, 0]
    out.append(d.astype("<i2"))
c = np.arange(0, NX * T + 1, 8.0), np.arange(0, NY * T + 1, 8.0)
x, y = np.meshgrid(X0 + c[0], Y1 - c[1])
wide = (ground(x, y) * 10).round().astype("<i2")
raw = np.array(out).tobytes() + wide.tobytes()
open(O + "trail_z.bin.gz", "wb").write(gzip.compress(raw, 9, mtime=0))
r1 = lambda p: np.round(p, 1).tolist()
g = lambda p: np.c_[p, ground(p[:, 0], p[:, 1])]
J = dict(
    box=[X0, Y1, NX, NY, T],
    tiles=tiles,
    wide=[len(c[0]), len(c[1]), 8],
    line=r1(g(line)),
    road=r1(g(even(road, 4))),
    river=r1(g(even(river, 4))),
    wash=r1(g(even(wash, 4))),
    culvert=r1(g(osm[322036088])),
    parking=[r1(g(osm[n])) for n in (731823121, 1476031031)],
)
json.dump(J, open(O + "trail.json", "w"), separators=(",", ":"))
s = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
print("tiles", len(tiles), "of", NX * NY, "trail %.0f m" % s[-1], "drop %.1f m" % (J["line"][0][2] - J["line"][-1][2]))
