# Pack what grows and what the ground is like where Grand Wash meets Highway 24 and the Fremont River.
# Heights of plants are USGS lidar (2020). Green, tone and the painted line on the road are read from the NAIP aerial photo of
# September 13, 2021. Both are public domain. Frame: meters from 482000, 4235800, 1600, x east, y north, z up.
#   source/trail/8336.laz        USGS_LPC_UT_StatewideSouth_2020_A20_12SVH8336.laz from rockyweb.usgs.gov
#   source/laz/8236.laz         the tile west of it
#   source/trail/mouth_rgb.png   USGSNAIPImagery export, raster 195909, 482900 4236460 483420 4236980, 1040 px, bands 0,1,2
#   source/trail/mouth_nir.png   the same with bands 3,0,1
from paths import W, O
import numpy as np, json, laspy
from PIL import Image
from scipy.ndimage import map_coordinates, gaussian_filter, gaussian_filter1d, maximum_filter, median_filter

E0, N0, Z0 = 482000, 4235800, 1600
X0, Y1, N = 900, 1180, 520  # the west and north edge, and meters across and down
D = np.load(W + "work/dem1.npz")
dem, dx0, dy1 = D["z"], float(D["x0"]), float(D["y1"])
ground = lambda x, y: map_coordinates(dem, [dy1 - (y + N0) - 0.5, (x + E0) - dx0 - 0.5], order=1, mode="nearest") - Z0

rgb = np.asarray(Image.open(W + "source/trail/mouth_rgb.png").convert("RGB")).astype(float)
nir = np.asarray(Image.open(W + "source/trail/mouth_nir.png").convert("RGB")).astype(float)
ndvi = (nir[..., 0] - rgb[..., 0]) / (nir[..., 0] + rgb[..., 0] + 1)
px = lambda a, x, y: map_coordinates(a, [(Y1 - y) * 2 - 0.5, (x - X0) * 2 - 0.5], order=1, mode="nearest")

# plants: how far the highest return in each half meter stands above the ground
P = [laspy.read(W + f) for f in ("source/laz/8236.laz", "source/trail/8336.laz")]
x, y, z = [np.concatenate([np.asarray(p[k]) for p in P]) - o for k, o in (("x", E0), ("y", N0), ("z", Z0))]
c = np.concatenate([np.asarray(p.classification) for p in P])
m = (x > X0) & (x < X0 + N) & (y < Y1) & (y > Y1 - N) & (c != 7) & (c != 18) & (c != 2)
x, y, z = x[m], y[m], z[m]
h = z - ground(x, y)
M = 2 * N
tall = np.zeros(M * M)
np.maximum.at(tall, ((Y1 - y) * 2).astype(int).clip(0, M - 1) * M + ((x - X0) * 2).astype(int).clip(0, M - 1), h)
tall = tall.reshape(M, M)
tall[tall > 25] = 0
yy, xx = np.mgrid[0:M, 0:M]
xm, ym = X0 + (xx + 0.5) / 2, Y1 - (yy + 0.5) / 2
gz = ground(xm, ym)
slope = np.hypot(ground(xm + 1, ym) - ground(xm - 1, ym), ground(xm, ym + 1) - ground(xm, ym - 1)) / 2
green = maximum_filter(gaussian_filter(ndvi, 0.8), 5)

# the painted center line: the yellowest place within 2.5 m of the mapped line
J = json.load(open(O + "trail.json"))
r = np.array(J["road"])
s = np.r_[0, np.cumsum(np.hypot(*np.diff(r[:, :2], axis=0).T))]
t = np.arange(0, s[-1], 2.0)
p = np.c_[np.interp(t, s, r[:, 0]), np.interp(t, s, r[:, 1])]
p = p[(p[:, 0] > X0 + 6) & (p[:, 0] < X0 + N - 6) & (p[:, 1] < Y1 - 6) & (p[:, 1] > Y1 - N + 6)]
d = np.gradient(gaussian_filter1d(p, 4, axis=0, mode="nearest"), axis=0)
d /= np.hypot(*d.T)[:, None]
left = np.c_[-d[:, 1], d[:, 0]]
o = np.arange(-2.5, 2.51, 0.25)
yellow = np.array([[px(rgb[..., 0] - rgb[..., 2], *(p + left * k).T)] for k in o])[:, 0]
yellow = gaussian_filter1d(yellow, 8, axis=1, mode="nearest")
off = gaussian_filter1d(median_filter(o[yellow.argmax(0)], 15, mode="nearest"), 8, mode="nearest")
road = p + left * off[:, None]
rz = gaussian_filter1d(ground(*road.T), 3, mode="nearest")
far = np.full((M, M), 99.0)
for a, b in road:
    i, j = int((a - X0) * 2), int((Y1 - b) * 2)
    q = np.s_[max(0, j - 40) : j + 40, max(0, i - 40) : i + 40]
    far[q] = np.minimum(far[q], np.hypot(xm[q] - a, ym[q] - b))

# trees and shrubs: the highest place within reach, green in the photo, and not a car
list_ = []
low = gaussian_filter(tall, 0.6)
flat = gaussian_filter((ndvi > 0.06).astype(float), 5) > 0.45  # thick growth along the river, filled in by the page
for reach, lo, hi in ((5, 6.0, 25), (3, 3.0, 6.0), (2, 0.5, 3.0)):
    top = maximum_filter(tall, 2 * reach * 2 // 2 * 2 + 1)
    ok = (tall == top) & (tall >= lo) & (tall < hi) & (far > 5.5) & (green > (0.0 if hi > 3 else -0.03)) & (slope < 1.6)
    if hi <= 3:
        ok &= ~flat
    for j, i in np.argwhere(ok):
        a, b, k = xm[j, i], ym[j, i], tall[j, i]
        if np.hypot(a - 1160, b - 920) > 252 or any(np.hypot(a - u, b - v) < reach * 0.7 for u, v, *_ in list_):
            continue
        list_.append((a, b, k, green[j, i]))
A = np.array(list_)
print("plants", len(A), "over 6 m", (A[:, 2] > 6).sum(), "3 to 6 m", ((A[:, 2] > 3) & (A[:, 2] <= 6)).sum(), "tallest %.1f" % A[:, 2].max())

# the cover: green, height of growth, and tone, one below the other at 1 m
half = lambda a: a.reshape(N, 2, N, 2).mean((1, 3))
tone = half(rgb.mean(2))
cover = np.concatenate(
    [
        np.clip((half(ndvi) + 0.2) / 0.7, 0, 1) * 255,
        np.clip(half(gaussian_filter(np.where(far > 5.5, tall, 0), 1.2)) * 30, 0, 255),
        tone,
    ]
)
Image.fromarray(cover.round().astype("u1")).save(O + "trail_mouth.webp", quality=88, method=6)
json.dump(
    dict(
        box=[X0, Y1, N],
        road=np.round(np.c_[road, rz], 2).tolist(),
        plants=np.round(np.c_[A[:, :3], A[:, 3] * 100], 1).tolist(),
    ),
    open(O + "trail_mouth.json", "w"),
    separators=(",", ":"),
)
print("road", len(road), "offset %.2f to %.2f" % (off.min(), off.max()))
