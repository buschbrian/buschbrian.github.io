# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["pyshp","numpy","pyproj","rasterio","scipy","pillow","shapely"]
# ///
"""Terrain, texture and deer tracks for the 3D scene. Local km from the frame centre: x east, z south."""
import io, json, os, zipfile
from datetime import datetime as D
from pathlib import Path
import numpy as np, rasterio, shapefile
from PIL import Image
from pyproj import CRS, Transformer
from rasterio.enums import Resampling as RS
from rasterio.windows import from_bounds
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from shapely.geometry import LineString, shape
from shapely.ops import unary_union
H_ = Path(os.environ["MULE_DEER"]) / "3d"; P_ = H_.parent; OUT = H_ / "data"; WALL = Path(os.environ["UTAH_WALL_MAP"])
X0, Y1, WM, HM = 258_500, 4_190_500, 190_800, 127_200; CX, CY = X0 + WM / 2, Y1 - HM / 2; STEP = 200
LL = Transformer.from_crs(4326, 26912, always_xy=True)
loc = lambda x, y: np.round(np.stack([(np.asarray(x, float) - CX) / 1000, -(np.asarray(y, float) - CY) / 1000], -1), 3)
def read(p, w, h, b=1, how=RS.average, pad=0):
    with rasterio.open(p) as d: return d.read(b, window=from_bounds(X0 - pad, Y1 - HM - pad, X0 + WM + pad, Y1 + pad, d.transform), out_shape=(h, w), resampling=how, boundless=True, fill_value=0).astype("float32")

# mesh heights: vertices sit on grid corners, so read cells centred on them
gw, gh = WM // STEP + 1, HM // STEP + 1
e = read(P_ / "data/dem20.tif", gw, gh, pad=STEP / 2); print("mesh", gw, gh, "elev", e.min(), e.max(), "cells under 500 m", int((e < 500).sum())); assert e.min() > 500
np.round(e * 10).astype("<u2").tofile(OUT / "heights.bin")

# texture: imagery lit by a low western sun, warm on the lit slopes and cool in shade
w, h = 6144, 4096; res = WM / w
dem = read(P_ / "data/dem20.tif", w, h, how=RS.bilinear)
def shade(a, az, alt, ex): gy, gx = np.gradient(a * ex, res); q, l = np.radians(az), np.radians(alt); return np.clip((np.sin(l) - np.cos(l) * (gx * np.sin(q) - gy * np.cos(q))) / np.sqrt(1 + gx**2 + gy**2), 0, 1).astype("float32")
sun = .7 * shade(dem, 250, 28, 2.4) + .3 * shade(gaussian_filter(dem, 8), 250, 28, 4); sky = shade(dem, 20, 55, 1.6)
ll = np.linspace(-114.4, -110.6, 500); lx, ly = LL.transform(ll, np.full(500, 37.0)); sy = (Y1 - np.interp(X0 + (np.arange(w) + .5) * res, lx, ly)) / res; m = 2100 / res
rows = np.arange(h)[:, None] - sy[None]; band = slice(int(sy.min() - m), int(sy.max() + m)); wt = np.clip((rows + 1) / 2, 0, 1).astype("float32")
wat = read(WALL / "water/utah_water_mask_46m.tif", w, h, how=RS.nearest) > 0; out = np.empty((h, w, 3), "uint8"); C = []
for k in (1, 2, 3):
    c = read(P_ / "data/img20.tif", w, h, k, RS.bilinear); r = rows[band]; u, d = (np.where(t, c[band], 0).sum(0) / t.sum(0) for t in ((r < -4) & (r > -m), (r > 4) & (r < m)))
    g = (gaussian_filter1d(u, 4800 / res) / gaussian_filter1d(d, 4800 / res)).astype("float32"); C.append(np.clip(c * (1 - wt + wt * g[None]) / 255, 0, 1) ** np.float32(.8))
G = (C[0] + C[1] + C[2]) / 3
for i, (warm, cool) in enumerate(((1.62, .30), (1.18, .36), (.82, .52))):
    v = np.clip(G + (C[i] - G) * 1.55, 0, 1) * (warm * sun + cool * (.45 + .8 * sky)); v = np.where(wat, (.13, .21, .33)[i] + .10 * sun, v); out[..., i] = np.clip(v / (1 + .28 * v) * 1.12, 0, 1) * 255
Image.fromarray(out).save(OUT / "ground.jpg", quality=88); Image.fromarray(out).resize((1536, 1024), Image.LANCZOS).save(OUT / "ground-preview.jpg", quality=88)

# tracks, with fixes spread evenly between each trip's two published dates
z = zipfile.ZipFile(P_ / "raw/v2/a.zip"); b = "FnlRecordsFromScienceBase/MD_UT_Paunsaugunt_Routes_Ver3_2021"
r = shapefile.Reader(**{k: io.BytesIO(z.read(f"{b}.{k}")) for k in ("shp", "dbf", "shx")}); tf = Transformer.from_crs(CRS.from_wkt(z.read(b + ".prj").decode()), 26912, always_xy=True)
doy = lambda t: (t.replace(year=2019, day=min(t.day, 28) if t.month == 2 else t.day) - D(2019, 1, 1)).total_seconds() / 86400
gj = json.load(open(P_ / "raw/us89_3.json"))["features"]; road = unary_union([shape(f["geometry"]) for f in gj if not f["properties"]["NAME"].endswith("89A")])
mp = {}
for f in json.load(open(P_ / "data/mileposts.json"))["features"]:
    q = f["properties"]
    if q["ROUTE_ID"] == "0089PM" and f["geometry"]: mp[round(q["MEASURE"], 2)] = f["geometry"]["coordinates"]
ms = np.array(sorted(mp)); mxy = np.array([mp[m] for m in ms]); dm = np.arange(ms.min(), ms.max(), .01); dxy = np.c_[np.interp(dm, ms, mxy[:, 0]), np.interp(dm, ms, mxy[:, 1])]
kan = dm[np.hypot(*(dxy - np.array(LL.transform(-112.5263, 37.0475))).T).argmin()]
R, hits, ids = [], [], {}
for s, a in zip(r.iterShapes(), r.iterRecords()):
    a = a.as_dict()
    if not 2018 <= int(a["year"]) <= 2020: continue
    x, y = tf.transform(*np.array(s.points).T); t0, t1 = (doy(D.strptime(a[k][:19], "%Y-%m-%d %H:%M:%S")) for k in ("firstdate", "lastdate")); P = np.c_[x, y]; t = np.linspace(t0, t1, len(x)); i = len(R)
    R.append(dict(f=int(a["season"] == "fa"), d=ids.setdefault(a["id"], len(ids)), a=round(t0, 3), b=round(t1, 3), p=loc(x, y).ravel().tolist()))
    g = LineString(P).intersection(road); D_ = P[1:] - P[:-1]
    for q in ([g] if g.geom_type == "Point" else [q for q in getattr(g, "geoms", []) if q.geom_type == "Point"]):
        c = np.array([q.x, q.y]); mile = dm[np.hypot(*(dxy - c).T).argmin()]
        if mile >= kan: continue
        u = np.clip(((c - P[:-1]) * D_).sum(1) / np.maximum((D_**2).sum(1), 1e-9), 0, 1); k = np.hypot(*(P[:-1] + u[:, None] * D_ - c).T).argmin(); hits.append([round(float(t[k] + u[k] * (t[k + 1] - t[k])), 3), round(float(mile), 2), R[i]["f"], i])
print("routes", len(R), "deer", len(ids), "crossings east of Kanab", len(hits)); assert (len(R), len(ids), len(hits)) == (280, 79, 191)
span = lambda a, b, s=12: loc(*dxy[(dm >= a) & (dm <= b)][::s].T).tolist()
und = np.array([f["geometry"]["coordinates"][:2] for f in json.load(open(P_ / "data/crossings.json"))["features"]])
inside = lambda c: (abs(c[:, 0]) < WM / 2000) & (abs(c[:, 1]) < HM / 2000)
roads = [q for q in (loc(*np.array(g.coords)[:, :2].T) for g in (road.geoms if hasattr(road, "geoms") else [road])) if len(q) > 1]; roads = [q[inside(q)].tolist() for q in roads if inside(q).sum() > 1]
sl = loc(lx, ly); sl = sl[inside(sl)].tolist()
place = {n: loc(*LL.transform(lo, la)).tolist() for n, lo, la in (("Kanab", -112.5263, 37.0475), ("Panguitch", -112.4358, 37.8228), ("Big Water", -111.6643, 37.0825), ("Bryce Canyon", -112.168, 37.628), ("Paunsaugunt Plateau", -112.30, 37.55), ("Buckskin Mountain", -112.09, 36.94), ("Johnson Canyon", -112.3592, 37.0644))}
json.dump(dict(gw=gw, gh=gh, step=STEP / 1000, w=WM / 1000, h=HM / 1000, routes=R, hits=hits, miles={int(m_): loc(*dxy[np.abs(dm - m_ - .5).argmin()]).tolist() for m_ in range(28, 64)}, fence=span(36.0, 48.6), planned=span(48.6, 55.8), under=loc(*und.T).tolist(), roads=roads, state=sl, places=place), open(OUT / "scene.json", "w"), separators=(",", ":"))
for f in sorted(OUT.iterdir()): print(f.name, round(f.stat().st_size / 1e6, 2), "MB")
