# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy","rasterio","shapely","pyproj","pillow","scipy","scikit-image"]
# ///
"""The wide map: heights, ground picture, corridor bands, road, crossings and drawn deer paths. Local km, x east, z south.

$MONTICELLO holds dem20.tif and photo10.tif from fetch.py, and in dwr/ the public layers of Utah DWR and UDOT as GeoJSON:
corridors.json, crossings.json and mileposts.json.
"""
import json, os
from pathlib import Path
import numpy as np, rasterio, shapely
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling as RS
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.windows import from_bounds
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d
from shapely.geometry import LineString, shape
from skimage.graph import MCP_Geometric
D = Path(os.environ["MONTICELLO"]); OUT = Path(__file__).parent.parent / "data"
X0, Y1, WM, HM, STEP = 606_000, 4_224_000, 64_000, 60_000, 100; CX, CY = X0 + WM / 2, Y1 - HM / 2
LL = Transformer.from_crs(4326, 26912, always_xy=True); utm = lambda c: np.c_[LL.transform(c[:, 0], c[:, 1])]
loc = lambda p: np.round(np.stack([(np.asarray(p)[..., 0] - CX) / 1000, (CY - np.asarray(p)[..., 1]) / 1000], -1), 3)
layer = lambda n: json.load(open(D / "dwr" / f"{n}.json"))["features"]
def read(p, w, h, b=1, how=RS.average, pad=0):
    with rasterio.open(D / p) as d: return d.read(b, window=from_bounds(X0 - pad, Y1 - HM - pad, X0 + WM + pad, Y1 + pad, d.transform), out_shape=(h, w), resampling=how).astype("float32")

gw, gh = WM // STEP + 1, HM // STEP + 1; e = read("dem20.tif", gw, gh, pad=STEP / 2); assert e.min() > 1000
np.round(e * 10).astype("<u2").tofile(OUT / "heights.bin"); print("mesh", gw, gh, e.min(), e.max())

# aerial photo lit by the scene's low western sun
w, h = 6144, 5760; res = WM / w; dem = read("dem20.tif", w, h, how=RS.bilinear)
def shade(a, az, alt, ex): gy, gx = np.gradient(a * ex, res); q, l = np.radians(az), np.radians(alt); return np.clip((np.sin(l) - np.cos(l) * (gx * np.sin(q) - gy * np.cos(q))) / np.sqrt(1 + gx**2 + gy**2), 0, 1).astype("float32")
sun = .7 * shade(dem, 250, 28, 2.4) + .3 * shade(gaussian_filter(dem, 8), 250, 28, 4); sky = shade(dem, 20, 55, 1.6)
C = [np.clip(read("photo10.tif", w, h, k, RS.bilinear) / 255, 0, 1) ** np.float32(.8) for k in (1, 2, 3)]; G = sum(C) / 3; out = np.empty((h, w, 3), "uint8")
for i, (warm, cool) in enumerate(((1.62, .30), (1.18, .36), (.82, .52))):
    v = np.clip(G + (C[i] - G) * 1.45, 0, 1) * (warm * sun + cool * (.45 + .8 * sky)); out[..., i] = np.clip(v / (1 + .28 * v) * 1.12, 0, 1) * 255
P = Image.fromarray(out); P.save(OUT / "ground.webp", quality=74, method=6); P.resize((3072, 2880), Image.LANCZOS).save(OUT / "ground-lite.webp", quality=74, method=6)

# corridor bands, one color channel for each level of use or more
bw, bh = 1280, 1200; grid = from_origin(X0, Y1, WM / bw, HM / bh); names = ("low use", "medium use", "high use")
cor = [[(shapely.transform(shape(f["geometry"]), utm), 1) for f in layer("corridors") if f["properties"]["area_name"] == "San Juan" and f["properties"]["migratType"] == n] for n in names]
own = [rasterize(g, (bh, bw), transform=grid) > 0 for g in cor]; band = [own[0] | own[1] | own[2], own[1] | own[2], own[2]]
Image.fromarray(np.stack([gaussian_filter(b.astype("float32"), .7) * 255 for b in band], -1).astype("uint8")).save(OUT / "corridors.webp", quality=82, method=6)

# US 191 by milepost, and the other highways
route = lambda k: np.array(sorted((f["properties"]["Measure"], *LL.transform(*f["geometry"]["coordinates"][:2])) for f in layer("mileposts") if f["properties"]["ROUTE_ID"] == k and f["geometry"]))
R = route("0191PM"); R = R[np.r_[True, np.diff(R[:, 0]) > 0]]; at = lambda m: np.c_[np.interp(m, R[:, 0], R[:, 1]), np.interp(m, R[:, 0], R[:, 2])]
inside = lambda c: (abs(c[:, 0]) < WM / 2000) & (abs(c[:, 1]) < HM / 2000); span = lambda a, b, s=.05: loc(at(np.arange(a, b + 1e-6, s)))
road = span(40, 100); road = road[inside(road)]; side = []
for k in ("0491PM", "0211PM"): q = loc(route(k)[:, 1:]); side.append(q[inside(q)].tolist())
near_mile = lambda p: float(np.arange(50, 95, .01)[np.hypot(*(at(np.arange(50, 95, .01)) - p).T).argmin()])
FT = .3048; under = []
for f in layer("crossings"):
    p = f["properties"]; q = utm(np.array([f["geometry"]["coordinates"][:2]]))[0]
    if p["CrossingName"] in ("Halfway Hollow", "Montezuma", "Dodge", "Dude Ranch", "Devil's Canyon North", "Devil's Canyon South"): under.append(dict(name=p["CrossingName"], mile=round(near_mile(q), 1), xz=loc(q).tolist(), box=p["UnderpassType"] == "Culvert_box"))
under.sort(key=lambda u: -u["mile"]); print([(u["name"], u["mile"]) for u in under])

# miles of US 191 inside the medium and high use corridor, and how far each tenth is from a crossing
ms = np.arange(58, 90, .1); xy = at(ms); ij = ((xy - [X0, Y1]) / [WM / bw, -HM / bh]).astype(int); busy = band[1][ij[:, 1], ij[:, 0]]; far = np.min([np.abs(ms - u["mile"]) for u in under], 0) > 1
print("busy miles", round(busy.sum() / 10, 1), "far from a crossing", round((busy & far).sum() / 10, 1), "north of 72:", round((busy & (ms > 72)).sum() / 10, 1))
runs = []
for m, b in zip(ms, busy):
    if b and runs and m - runs[-1][1] < .15: runs[-1][1] = round(float(m) + .1, 1)
    elif b: runs.append([round(float(m), 1), round(float(m) + .1, 1)])
print("runs", runs)

# deer paths are drawn in: the easiest way through the mapped corridor from high ground west of the road, under it at one
# of the two crossings the cameras watched, and on to winter ground in the east. They are not tracks of real deer.
rng = np.random.default_rng(191); n = 600; cell = WM / n; m = round(HM / cell); g2 = from_origin(X0, Y1, cell, cell); use = sum(rasterize([(a, 1) for a, _ in g], (m, n), transform=g2, fill=0, all_touched=False).astype("float32") * v for g, v in zip(cor, (1, 2, 4)))
z = read("dem20.tif", n, m); gy, gx = np.gradient(z, cell); steep = np.hypot(gx, gy); rc = lambda p: (int((Y1 - p[1]) / cell), int((p[0] - X0) / cell))
bar = rasterize([(LineString(at(np.arange(46, 96, .05))).buffer(cell * .8), 1)], (m, n), transform=g2, all_touched=True) > 0; east = np.arange(n)[None] * cell + X0 > np.interp(Y1 - (np.arange(m) + .5) * cell, *at(np.arange(46, 96, .05))[::1].T[::-1])[:, None]
def paths(door, count, reach):
    d = np.array(door); noise = lambda: np.exp(gaussian_filter(rng.standard_normal((m, n)), 6) * 9); got = []
    Y, X = np.mgrid[:m, :n]; dist = np.hypot(X * cell + X0 - d[0], Y1 - Y * cell - d[1]); half = [[], []]
    for s in (0, 1):
        for _ in range(8):
            cost = (1 / (.12 + use) + 14 * np.maximum(0, steep - .15)) * noise(); cost[bar & (dist > 220)] = 1e4; cost[(east != bool(s)) & (dist > 400)] = 1e4
            M = MCP_Geometric(cost); M.find_costs([rc(d)]); ok = np.argwhere((use >= 2) & (east == bool(s)) & (dist > reach[0]) & (dist < reach[1]) & ((z > 2300) | (s == 1)))
            for r, c in ok[rng.choice(len(ok), count // 8 + 1)]:
                q = np.array(M.traceback((r, c)), float) + rng.uniform(.25, .75, 2); p = np.c_[X0 + q[:, 1] * cell, Y1 - q[:, 0] * cell]; k = np.minimum(1, np.arange(len(p)) / 5)[:, None]; p = d + (p - d) * k
                half[s].append(gaussian_filter1d(p, 1.6, axis=0, mode="nearest") * np.minimum(1, k) + d * (1 - np.minimum(1, k)))
    for a, b in zip(rng.permutation(len(half[0]))[:count], rng.permutation(len(half[1]))[:count]): got.append(loc(np.r_[half[0][a][::-1], half[1][b][1:]])[::1].tolist())
    return got
arch, culvert = (np.array([u["xz"][0] * 1000 + CX, CY - u["xz"][1] * 1000]) for u in (under[0], under[1]))
ways = dict(arch=paths(arch, 72, (3000, 15000)), culvert=paths(culvert, 32, (3000, 13000))); print("paths", {k: (len(v), round(np.mean([len(p) for p in v]))) for k, v in ways.items()})
places = {k: loc(utm(np.array([v]))[0]).tolist() for k, v in {"Monticello": (-109.3429, 37.8714), "Abajo Peak": (-109.4626, 37.8397), "Blanding": (-109.4782, 37.6242), "Peters Hill": (-109.374, 37.985)}.items()}
json.dump(dict(gw=gw, gh=gh, step=STEP / 1000, w=WM / 1000, h=HM / 1000, road=road.tolist(), side=side, fence=span(62.6, 69.4).tolist(), wanted=span(72, 89).tolist(), miles={int(q): span(q, q)[0].tolist() for q in range(56, 92)}, under=under, busy=runs, ways=ways, places=places), open(OUT / "scene.json", "w"), separators=(",", ":"))
for f in sorted(OUT.iterdir()): print(f.name, round(f.stat().st_size / 1e6, 2), "MB")
