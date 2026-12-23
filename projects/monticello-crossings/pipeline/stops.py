# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["laspy[lazrs]","numpy","scipy","pillow","pyproj","requests","rasterio"]
# ///
"""Life-size ground at one crossing: stops.py NAME, then stops.py join

Writes data/stop-NAME.webp (aerial photo), stop-NAME.bin (10 m heights), fine-NAME.bin (lidar ground every meter) and
$MONTICELLO/lidar/NAME.json. join puts the three together in data/close.json. The points come from lidar_fetch.py.
"""
import io, json, os, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np, requests
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, maximum_filter
from lidar_fetch import SITES, SIZE
D = Path(os.environ["MONTICELLO"]); OUT = Path(__file__).parent.parent / "data"; CX, CY = 638_000, 4_194_000; N, FINE, TX = SIZE, 321, 2048; FT = .3048
# floors that are estimates. The box and about 5 ft of cover fit under the road at this height, with the ground a little
# lower on both sides. The culvert is set to the wash on its west side, where the deer come from
FLOOR = dict(elk=2175.6, culvert=2095.9)
LL = Transformer.from_crs(4326, 26912, always_xy=True); BACK = Transformer.from_crs(26912, 4326, always_xy=True)
# where each structure lies, in meters east and south of the point in the DWR layer, and the way its barrel runs (east,
# south). The arch shows in the lidar. The old culvert has no point in the layer, so it is set where the wash
# meets the road, near the arch built at the same milepost in 2019. The elk crossing is at its DWR point.
SHAPES = dict(
    arch=dict(at=(-2.2, 0), way=(1, 0), kind="arch", rise=10 * FT, span=15 * FT, length=59 * FT, bevel=1.75, collar=[1, .5], straw=0),
    culvert=dict(at=(-14.8, 70), way=(.968, .25), kind="pipe", rise=7 * FT, span=7.5 * FT, length=60 * FT, bevel=1.5, straw=0),
    elk=dict(at=(0, 0), way=(.37, .929), kind="box", rise=14.5 * FT, span=26 * FT, length=54 * FT, straw=0))
# road, rail and fence. length above is at the crown and the ends lean out by bevel, so the floor of the arch is 94 ft long and
# that of the culvert 81. The report says a wing fence led deer to the west side of the culvert. How far it ran, the length
# of each guardrail and the distance to the fence are estimates
ROADS = dict(
    arch=dict(setback=24, rail=76.2, post="#a8a396", bay=1.524, bar=True, skirt=True),
    culvert=dict(setback=22, rail=45.72, wings=dict(to=[-1, 0], long=22, wide=.6), skirt=True),
    elk=dict(setback=24, rail=83.8, post="#a8a396", bay=9.144, skirt=True))
def grab(url, p):
    for k in range(5):
        if p.exists(): return np.asarray(Image.open(p).convert("RGB"))
        try:
            r = requests.get(url, timeout=60)
            if r.ok: p.write_bytes(r.content); continue
        except requests.RequestException: pass
        time.sleep(2 * k + 1)
    raise SystemExit(p.name)
def photo(name, x, y):
    e, n = np.meshgrid(x - SIZE / 2 + (np.arange(TX) + .5) * SIZE / TX, y + SIZE / 2 - (np.arange(TX) + .5) * SIZE / TX); lo, la = BACK.transform(e, n); W = 2**16 * 256
    px, py = (lo + 180) / 360 * W, (1 - np.arcsinh(np.tan(np.radians(la))) / np.pi) / 2 * W; i0, i1, j0, j1 = (int(v // 256) for v in (px.min(), px.max(), py.min(), py.max())); big = np.zeros(((j1 - j0 + 1) * 256, (i1 - i0 + 1) * 256, 3), "uint8"); C = D / "img16"; C.mkdir(exist_ok=True)
    with ThreadPoolExecutor(8) as ex:
        for (i, j), a in ex.map(lambda q: (q, grab(f"https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/16/{q[1]}/{q[0]}", C / f"{q[1]}_{q[0]}.jpg")), [(i, j) for i in range(i0, i1 + 1) for j in range(j0, j1 + 1)]): big[(j - j0) * 256:(j - j0 + 1) * 256, (i - i0) * 256:(i - i0 + 1) * 256] = a
    im = np.stack([map_coordinates(big[..., c].astype("float32"), [py - j0 * 256 - .5, px - i0 * 256 - .5], order=1) for c in range(3)], -1); Image.fromarray(im.clip(0, 255).astype("uint8")).save(OUT / f"stop-{name}.webp", quality=80, method=6); return im.reshape(-1, 3).mean(0).round().tolist()
def ground(name):
    import laspy
    x, y = (round(v / 10) * 10 for v in LL.transform(*SITES[name])); mean = photo(name, x, y); L = laspy.read(D / "lidar" / f"{name}.laz"); X, Y, Z, c = (np.asarray(v) for v in (L.x, L.y, L.z, L.classification)); k = (abs(X - x) < N / 2) & (abs(Y - y) < N / 2); X, Y, Z, c = X[k], Y[k], Z[k], c[k]
    i, j = (X - x + N / 2).astype(int).clip(0, N - 1), (y + N / 2 - Y).astype(int).clip(0, N - 1); g = c == 2; q = j[g] * N + i[g]; w = np.bincount(q, minlength=N * N).reshape(N, N); G = np.bincount(q, Z[g], N * N).reshape(N, N) / np.maximum(w, 1); near = distance_transform_edt(w == 0, return_distances=False, return_indices=True); G = gaussian_filter(G[tuple(near)], .7)
    post = lambda px, pz: map_coordinates(G, np.array([np.atleast_1d(pz), np.atleast_1d(px)]) + N / 2 - .5, order=1, mode="nearest").squeeze(); n = SIZE // 10 + 1; v = (np.arange(n) - (n - 1) / 2) * 10; wide = gaussian_filter(G, 2.5); dem = map_coordinates(wide, np.array(np.meshgrid(v, v, indexing="ij")) + N / 2 - .5, order=1, mode="nearest"); np.round(dem * 10).astype("<u2").tofile(OUT / f"stop-{name}.bin")
    S = SHAPES[name]; e, n_ = LL.transform(*SITES[name]); ax, az = np.array(S["way"]) / np.hypot(*S["way"]); mx, mz = round(e - x + S["at"][0], 2), round(y - n_ + S["at"][1], 2); fx, fz = (int(round(v / 10) * 10) for v in (mx, mz)); q = np.arange(FINE) - FINE // 2; h = post(*np.meshgrid(q + fx, q + fz)); low = np.floor(h.min()); np.round((h - low) * 100).astype("<u2").tofile(OUT / f"fine-{name}.bin")
    s = np.arange(-60, 61, 4); line = post(mx + ax * s, mz + az * s); print(name, "ground along the barrel", dict(zip(s.tolist(), line.round(1).tolist())))
    H = np.zeros(N * N); hh = Z - G[j, i]; k = (c != 7) & (c != 18) & (hh < 30); np.maximum.at(H, (j * N + i)[k], hh[k]); H = H.reshape(N, N); F = gaussian_filter(H, .8); yy, xx = np.nonzero((maximum_filter(F, 5) == F) & (maximum_filter(H, 3) > 1.2)); top = maximum_filter(H, 3)[yy, xx]; R = np.zeros(len(xx)); live = np.ones((8, len(xx)), bool)
    for step in np.arange(.5, 5.1, .5):
        for a in range(8): live[a] &= map_coordinates(F, [yy + step * np.sin(a * np.pi / 4), xx + step * np.cos(a * np.pi / 4)], order=1, mode="nearest") > F[yy, xx] * .35; R += live[a] * .5 / 8
    R = np.clip(R + .4, .7, 5); tx, tz = xx + .5 - N / 2, yy + .5 - N / 2; d = np.hypot(tx - mx, tz - mz); o = np.argsort(d); far = o[d[o] >= 350]; keep = np.r_[o[d[o] < 350][:3000], far[np.argsort(-top[far])][:2200]]; T = np.round(np.stack([tx, tz, R, top], 1)[keep], 1)
    print(name, "trees", len(xx), "kept", len(keep), "within 150 m", int((d < 150).sum()), "height p10 p50 p90", np.percentile(top, [10, 50, 90]).round(1), "photo", mean)
    json.dump(dict(name=name, x=(x - CX) / 1000, z=(CY - y) / 1000, size=SIZE, n=n, mean=mean, fine=dict(cx=fx, cz=fz, n=FINE, low=float(low)), arch=dict(x=mx, z=mz, ax=round(float(ax), 4), az=round(float(az), 4), **{k: (round(v, 3) if isinstance(v, float) else v) for k, v in S.items() if k not in ("at", "way")}), line=[s.tolist(), line.round(2).tolist()], trees=T.ravel().tolist()), open(D / "lidar" / f"{name}.json", "w"))
# the walks are drawn in, in meters along the barrel and across it. At the arch and the elk crossing the animals head for
# the mountains, as in spring. At the culvert one deer goes through and the others do not. Just over half of the passes
# the cameras saw there did not go through.
WALKS = dict(
    arch=dict(start=19, clear=[(15, -3, 2.8), (19, -4.5, 2.6), (26.5, -2.6, 2), (29.5, -2.2, 2)], bed=[(46, 5), (38, 3.2), (30, 1.2), (22, .3), (14, 0), (0, .1), (-14, 0), (-22, -.6), (-32, -2.5), (-44, -3), (-56, -6)]),
    culvert=dict(start=13, lush=.13, wait=[13.5, 5], bed=[(-44, 7), (-36, 4.4), (-28, 1.8), (-21, .5), (-16.6, .3), (-15.1, 1.1), (-14.8, 2.7), (-15.6, 4.6), (-18, 6.6), (-24, 9.5), (-34, 14), (-48, 20)],
        others=[dict(gap=-9, side=0, at=.31, path=[(-44, 7), (-36, 4.4), (-28, 1.8), (-21, .4), (-14, 0), (0, 0), (13, 0), (22, .6), (34, 3), (50, 6)]),
                dict(gap=2.4, side=0, at=.83, stop=24.2, path=[(-46, 3), (-38, .8), (-30, -1.8), (-23, -3.1), (-19, -2.6), (-16, -1.6), (-10, 0)]),
                dict(gap=5.2, side=0, at=.6, stop=24.6, path=[(-46, 9), (-38, 7), (-31, 5), (-25, 4), (-20, 3.4), (-14, 2)])],
        clear=[(-36, 0, 3), (-31, 0, 3.4), (-26, .5, 4), (-21, .5, 3.6), (-16, .5, 3.2)]),
    elk=dict(start=22, pace=1.25, team="elk", bed=[(52, -8), (42, -5), (32, -2), (22, -.4), (12, .3), (0, .4), (-12, .2), (-22, 1.2), (-34, 4), (-46, 6), (-60, 9)]))
def join():
    stops = []
    for name in ("arch", "culvert", "elk"):
        s = json.load(open(D / "lidar" / f"{name}.json")); a = s["arch"]; a.update({k: round(v, 3) if isinstance(v, float) else v for k, v in SHAPES[name].items() if k not in ("at", "way")}); on = lambda u, v: [round(a["x"] + a["ax"] * u - a["az"] * v, 2), round(a["z"] + a["az"] * u + a["ax"] * v, 2)]; w = json.loads(json.dumps(WALKS[name])); u, h = map(np.array, s.pop("line")); foot = a["length"] / 2 + a.get("bevel", 0) * a["rise"]
        w["bed"] = [on(*p) for p in w["bed"]]
        for q in w.get("others", []): q["path"] = [on(*p) for p in q["path"]]
        if "clear" in w: w["open"] = [[*on(a_, b_), r_] for a_, b_, r_ in w.pop("clear")]  # no shrubs between the camera and the mouth
        ends = [round(float(np.interp(k * (foot + 2), u, h)), 2) for k in (-1, 1)]; a["floor"] = [FLOOR[name]] * 2 if name in FLOOR else ends; im = np.asarray(Image.open(OUT / f"stop-{name}.webp").convert("RGB")).astype(float); T = np.array(s["trees"]).reshape(-1, 4); i, j = (np.clip((T[:, k] / SIZE + .5) * TX, 0, TX - 1).astype(int) for k in (0, 1)); f = np.stack([gaussian_filter(im[..., k], 1.2) for k in range(3)], -1)[j, i]; lum = f @ [.3, .59, .11]
        # junipers are the dark crowns in the photo. The rest of the tall plants near these crossings are mostly scrub oak
        oak = lum > np.percentile(lum, 38); s["oak"] = "".join("01"[int(b)] for b in oak); s["t"] = 0; s["road"] = ROADS[name]; stops.append({**s, **w}); print(name, a, "oak share", oak.mean().round(2))
    json.dump(dict(stops=stops), open(OUT / "close.json", "w"), separators=(",", ":")); print(round((OUT / "close.json").stat().st_size / 1e6, 2), "MB")
if __name__ == "__main__": join() if sys.argv[1] == "join" else ground(sys.argv[1])
