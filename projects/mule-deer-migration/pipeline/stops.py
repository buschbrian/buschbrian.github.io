# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy","rasterio","pyproj","scipy","pillow","requests"]
# ///
"""Life-size stops along one doe's trip: NAIP colour, 10 m heights and tree positions. USGS public services."""
import io, json, os, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np, rasterio, requests
from pyproj import Transformer
from PIL import Image
from scipy.ndimage import gaussian_filter, label, center_of_mass, map_coordinates, maximum_filter
H_ = Path(os.environ["MULE_DEER"]) / "3d"; OUT = H_ / "data"; RAW = H_.parent / "raw/close"; RAW.mkdir(parents=True, exist_ok=True)
S = json.load(open(OUT / "scene.json")); CX, CY = 258_500 + 95_400, 4_190_500 - 63_600; SIZE = 2400; TX = 2048; LL = Transformer.from_crs(26912, 4326, always_xy=True)
R = S["routes"]
def at(q, t):
    P = np.array(q["p"]).reshape(-1, 2); u = np.clip((t - q["a"]) / (q["b"] - q["a"]), 0, 1) * (len(P) - 1); i = min(int(u), len(P) - 2); return P[i] + (P[i + 1] - P[i]) * (u - i)
pace = lambda q, t: np.hypot(*(at(q, t + .04) - at(q, t - .04))) / .08
if sys.argv[1] == "pick":
    fence = np.array(S["fence"]); C = []
    for k, q in enumerate(R):
        if q["f"] != 1: continue
        P = np.array(q["p"]).reshape(-1, 2); h = [x for x in S["hits"] if x[2] == 1 and 36.5 < x[1] < 48 and q["a"] < x[0] < q["b"] and np.hypot(*(at(q, x[0]) - np.array(S["miles"][str(int(x[1]))])).T) < 1.5]
        if len(h) != 1: continue
        ts = np.linspace(q["a"] + .05, q["b"] - .05, 400); v = np.array([pace(q, t) for t in ts]); C.append((round(float(P[0][1]), 1), k, q["d"], round(q["b"] - q["a"], 1), len(P), h[0][:2], [round(float(x), 1) for x in P[-1]], round(float(np.median(v)), 1), round(float(pace(q, h[0][0])), 1), round(float(np.hypot(*np.diff(P, axis=0).T).sum()), 0)))
    for c in sorted(C)[:16]: print(c)
    sys.exit()
k = int(sys.argv[2]); q = R[k]; stops = []
base = np.array(Image.open(OUT / "ground.jpg")).astype("float32")
for name, t, turn in json.loads(sys.argv[3]):
    x, z = at(q, t); cx, cz = round(x / .2) * .2, round(z / .2) * .2; e0, n0 = CX + cx * 1000 - SIZE / 2, CY - cz * 1000 - SIZE / 2; bb = f"{e0},{n0},{e0+SIZE},{n0+SIZE}"
    def grab(url, params, f):
        f = RAW / f
        if not f.exists():
            for a in range(4):
                try: r = requests.get(url, params=params and params | {"bboxSR": 26912, "imageSR": 26912, "f": "image"}, timeout=90); r.raise_for_status(); break
                except requests.RequestException as ex_:
                    if a == 3: raise
                    time.sleep(4 * (a + 1))
            assert r.headers["content-type"].startswith("image"), r.text[:200]; f.write_bytes(r.content)
        return f
    # cached imagery tiles (web mercator, level 16), resampled to the local grid
    ee, nn = np.meshgrid(e0 + (np.arange(TX) + .5) * SIZE / TX, n0 + SIZE - (np.arange(TX) + .5) * SIZE / TX); lo, la = LL.transform(ee, nn)
    N = 2**16 * 256; px = (lo + 180) / 360 * N; py = (1 - np.arcsinh(np.tan(np.radians(la))) / np.pi) / 2 * N; i0, i1, j0, j1 = int(px.min() // 256), int(px.max() // 256), int(py.min() // 256), int(py.max() // 256); big = np.zeros(((j1 - j0 + 1) * 256, (i1 - i0 + 1) * 256, 3), "uint8")
    def tile(ij): return ij, np.array(Image.open(grab(f"https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/16/{ij[1]}/{ij[0]}", {}, f"t16_{ij[1]}_{ij[0]}.img")).convert("RGB"))
    with ThreadPoolExecutor(6) as ex:
        for (i, j), a in ex.map(tile, [(i, j) for i in range(i0, i1 + 1) for j in range(j0, j1 + 1)]): big[(j - j0) * 256:(j - j0 + 1) * 256, (i - i0) * 256:(i - i0 + 1) * 256] = a
    im = np.stack([map_coordinates(big[..., c].astype("float32"), [py - j0 * 256 - .5, px - i0 * 256 - .5], order=1) for c in range(3)], -1)
    n = SIZE // 10 + 1; p = 5; b2 = f"{e0-p},{n0-p},{e0+SIZE+p},{n0+SIZE+p}"
    dem = rasterio.open(grab("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage", {"bbox": b2, "size": f"{n},{n}", "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation"}, f"dem_{e0:.0f}_{n0:.0f}_{n}.tif")).read(1); assert dem.min() > 800, dem.min()
    # trees: dark, not-red blobs a few metres across
    m = SIZE / TX; g = im.mean(2); dark = gaussian_filter(g, .9) - gaussian_filter(g, 10); green = im[..., 1] - im[..., 0]; loc = gaussian_filter(g, 40)
    score = np.where((dark < -13) & (green > -14), -dark, 0); pk = (maximum_filter(score, 5) == score) & (score > 13); yy, xx = np.nonzero(pk); s = score[yy, xx]; area = gaussian_filter((score > 9).astype("float32"), 1.6)[yy, xx]
    r = 1.0 + 3.2 * np.clip(area, 0, 1) ** .7; tx, tz = (xx + .5) * m - SIZE / 2, (yy + .5) * m - SIZE / 2; hx, hz = (x - cx) * 1000, (z - cz) * 1000; d = np.hypot(tx - hx, tz - hz); o = np.argsort(d)[:5200]
    trees = np.round(np.stack([tx, tz, r], 1)[o], 1); mean = im.reshape(-1, 3).mean(0); print(name, "pace", round(float(pace(q, t)), 1), "elev", dem.min().round(), dem.max().round(), "trees", len(xx), "within 150 m", int((d < 150).sum()), "mean", mean.round())
    im8 = np.clip(im, 0, 255).astype("uint8"); Image.fromarray(im8).save(OUT / f"stop-{name}.jpg", quality=80); np.round(dem * 10).astype("<u2").tofile(OUT / f"stop-{name}.bin")
    stops.append(dict(name=name, t=t, turn=turn, x=round(float(cx), 3), z=round(float(cz), 3), size=SIZE, n=n, trees=trees.ravel().tolist(), mean=mean.round().tolist()))
json.dump(dict(route=k, stops=stops), open(OUT / "close.json", "w"), separators=(",", ":")); print({f.name: round(f.stat().st_size / 1e6, 2) for f in OUT.glob("stop-*")})
