"""Print the numbers in story.js that the page does not work out itself.

  measure.py <plates.bin> <Slab2Distribute_Mar2018 folder> <age grid.nc>

Compares the inferred slabs with USGS Slab2 today, and reads the age of today's ocean floor.
Slab2: Hayes et al. (2018), doi:10.5066/F7PV6JNV, public domain. Needs numpy, scipy, netCDF4.
"""
import glob, json, os, sys, zlib
import netCDF4
import numpy as np
from scipy.spatial import cKDTree
KM = 6371.0
NAMES = dict(alu="Alaska and the Aleutians", cal="Calabria", cam="Central America", car="Caribbean", cas="Cascadia", cot="Cotabato", hal="Halmahera", hel="Greece", him="Himalaya", hin="Hindu Kush", izu="Izu, Bonin and Mariana", ker="Tonga and Kermadec", kur="Japan and the Kurils", mak="Makran", man="Manila", mue="Muertos", pam="Pamir", phi="Philippines", png="New Guinea", puy="Puysegur", ryu="Ryukyu", sam="South America", sco="Scotia", sol="Solomon Islands", sul="Sulawesi", sum="Sumatra and Java", van="Vanuatu")
def read(path):
    raw = zlib.decompress(open(path, "rb").read()); n = int.from_bytes(raw[:4], "little"); head = json.loads(raw[4:4 + n]); at = 4 + n; col = {}
    for name, (kind, size) in head["columns"].items():
        w = int(kind[1]); b = np.frombuffer(raw[at:at + size * w], np.uint8).reshape(w, size).T; at += size * w
        col[name] = np.cumsum(b.copy().view("<i" + kind[1]).ravel().astype(np.int64)).astype("<i" + kind[1]).astype(float)
    return head, col
unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
def ball(lon, lat): lo, la = np.radians(lon), np.radians(lat); return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)

head, C = read(sys.argv[1])
P = [np.stack([C[f"slab.{c}.{k}"] for k in range(3)], 1) / 32767 for c in "abcd"]
az = np.stack([C[f"slab.az{k}"] for k in range(4)], 1) / 32767 * np.pi; time = C["slab.time"]
def sheet(speed):
    """The inferred slabs today, as points close together. The same rule as the page."""
    out, depth, went = [], [], []
    for x in np.linspace(0, 1, 6)[:-1]:
        for y in (0, .33, .67):
            w = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y]; p = unit(sum(a * q for a, q in zip(w, P)))
            s, c = (sum(a * f(az[:, k]) for k, a in enumerate(w)) for f in (np.sin, np.cos)); r = np.hypot(s, c)
            e = unit(np.cross([0, 0, 1.0], p)); d = (s / r)[:, None] * e + (c / r)[:, None] * np.cross(p, e)
            t = time - y * head["step"]; z = np.where(t < 13.2, t * 50, 660 + (t - 13.2) * speed); off = np.minimum(z, 660) / np.tan(np.radians(50)) / KM
            out.append(p * np.cos(off)[:, None] + d * np.sin(off)[:, None]); depth.append(z); went.append(t)
    return np.concatenate(out), np.concatenate(depth), np.concatenate(went)
U, Z, WENT = sheet(13)
near = Z < 720; tree = cKDTree(U[near] * (KM - Z[near])[:, None])

rows, every, weight = [], [], []
for path in sorted(glob.glob(os.path.join(sys.argv[2], "*_slab2_dep_*.grd"))):
    code = os.path.basename(path)[:3]; d = netCDF4.Dataset(path)
    lon, lat, z = np.array(d["x"][:]), np.array(d["y"][:]), -np.ma.filled(d["z"][:].astype(float), np.nan)
    gx, gy = np.meshgrid(lon[::3], lat[::3]); g = z[::3, ::3]; ok = np.isfinite(g) & (g >= 100)
    if ok.sum() < 20: rows.append((code, 0, float(np.nanmax(z)), None, None)); continue
    far = tree.query(ball(gx[ok], gy[ok]) * (KM - g[ok])[:, None])[0]; w = np.cos(np.radians(gy[ok]))
    order = np.argsort(far); med = far[order][np.searchsorted(np.cumsum(w[order]), w.sum() / 2)]
    rows.append((code, int(ok.sum()), float(np.nanmax(z)), float(med), float((w * (far < 100)).sum() / w.sum()))); every.append(far); weight.append(w)
far, w = np.concatenate(every), np.concatenate(weight); order = np.argsort(far); total = np.cumsum(w[order]) / w.sum()
print("region, cells at 100 km or deeper, deepest, median distance to the inferred slab, share within 100 km")
for r in sorted(rows, key=lambda r: (r[3] is None, r[3])): print(NAMES[r[0]].ljust(26), r[1], round(r[2]), r[3] and round(r[3]), r[4] is not None and round(r[4], 2))
part = {k: float((w * (far < k)).sum() / w.sum()) for k in (50, 100, 150, 200, 300)}
print("all: median", round(far[order][np.searchsorted(total, .5)]), part)
for name, lo, la in (("Virginia", -78, 38), ("Kansas", -98, 38), ("Utah", -111.8, 40.7), ("Mumbai", 72.9, 19.1), ("Nagpur", 79.1, 21.1)):
    k = np.flatnonzero((U @ ball(lo, la) > np.cos(0.05)) & (Z < 2890)); print(name, len(k), "depth", *np.percentile(Z[k], [5, 50, 95]).round(), "went under", *np.percentile(WENT[k], [5, 50, 95]).round()) if len(k) else print(name, "none")
a = netCDF4.Dataset(sys.argv[3]); lat = np.array(a["lat"][:]); age = np.ma.filled(a["z"][:].astype(float), np.nan)
w = np.cos(np.radians(lat))[:, None] * np.isfinite(age); ok = w > 0; age, w = age[ok], w[ok]; order = np.argsort(age)
print("ocean floor: half younger than", age[order][np.searchsorted(np.cumsum(w[order]), w.sum() / 2)].round(1), "million years, younger than 180:", (w[age < 180].sum() / w.sum()).round(4))
