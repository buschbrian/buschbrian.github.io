"""Check the baked file against sources that the bake did not use."""
import json, sys, zlib, urllib.request, os
import numpy as np
from scipy.spatial import cKDTree
raw = zlib.decompress(open(sys.argv[1], "rb").read())
n = int.from_bytes(raw[:4], "little"); H = json.loads(raw[4:4 + n]); at = 4 + n; C = {}
for name, (kind, size) in H["columns"].items():
    w = int(kind[1]); b = np.frombuffer(raw[at:at + size * w], np.uint8).reshape(w, size).T; at += size * w
    C[name] = np.cumsum(b.copy().view("<i" + kind[1]).ravel().astype(np.int64)).astype("<i" + kind[1]).astype(np.int64)
V = lambda k: np.stack([C[f"{k}.{i}"] for i in range(3)], 1) / 32767
R = np.stack([C[f"rot.{k}"] for k in range(4)], -1).reshape(-1, H["times"], 4) / 32767
S = H["step"]
def qm(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz], -1)
def turn(q, v):
    u = 2 * np.cross(q[:, :3], v); return v + q[:, 3:] * u + np.cross(q[:, :3], u)
def carry(p, plate, base, t): return turn(qm(R[plate, t // S], R[plate, base // S] * [-1, -1, -1, 1]), p)
unit = lambda v: v / np.linalg.norm(v, axis=1, keepdims=True)
def xyz(lon, lat): lo, la = np.radians(lon), np.radians(lat); return np.stack([np.cos(la)*np.cos(lo), np.cos(la)*np.sin(lo), np.sin(la)], -1)
ll = lambda v: (np.degrees(np.arctan2(v[:, 1], v[:, 0])), np.degrees(np.arcsin(np.clip(v[:, 2], -1, 1))))

print("== continents against the GPlates Web Service")
for t in (50, 100, 200):
    f = json.load(urllib.request.urlopen(f"https://gws.gplates.org/reconstruct/coastlines/?time={t}&model=MULLER2022", timeout=90))
    pts = [p for g in f["features"] for poly in ([g["geometry"]["coordinates"]] if g["geometry"]["type"] == "Polygon" else g["geometry"]["coordinates"]) for p in poly[0]]
    pts = np.array(pts); tree = cKDTree(xyz(pts[:, 0], pts[:, 1]))
    e = np.unique(C["land.edge"]); e = e[C["land.from"][e] > t]
    d = tree.query(carry(V("land.at")[e], C["land.plate"][e], np.zeros(len(e), int), t))[0] * 6371
    print(t, "Ma: median", round(np.median(d), 1), "km, 95%", round(np.percentile(d, 95), 1), "km, max", round(d.max()))

print("== seafloor")
fa, fb, fd = V("floor.a"), V("floor.b"), V("floor.d")
start = np.where(C["floor.base"] == C["floor.birth"], C["floor.birth"] + H["floorStep"], C["floor.base"])
g = np.array([(lo, la) for la in np.arange(-88, 89, 2.0) for lo in np.arange(-179, 180, 2.0)]); G = xyz(g[:, 0], g[:, 1]); wt = np.cos(np.radians(g[:, 1]))
def ages(t):
    k = np.flatnonzero((start >= t) & (C["floor.end"] < t))
    a, b, d = (carry(x[k], C["floor.plate"][k], C["floor.base"][k], t) for x in (fa, fb, fd))
    out = np.full(len(G), np.nan); mid = unit(a + b + d); tree = cKDTree(mid)
    for i, near in enumerate(tree.query_ball_point(G, 0.055)):
        near = np.array(near, int)
        if not len(near): continue
        e1, e2, w = (b - a)[near], d[near], G[i] - a[near]
        A11, A12, A22 = (e1*e1).sum(1), (e1*e2).sum(1), (e2*e2).sum(1); b1, b2 = (w*e1).sum(1), (w*e2).sum(1)
        D = A11*A22 - A12**2 + 1e-18; u, v = (A22*b1 - A12*b2)/D, (A11*b2 - A12*b1)/D
        ok = (u >= 0) & (u <= 1) & (v >= 0) & (v <= 1)
        if ok.any(): j = near[ok][-1]; out[i] = C["floor.birth"][k[j]] - t + v[ok][-1] * H["floorStep"]
    return out
def on_land(t, key):
    e = C[key + ".tri"].reshape(-1, 3); p = carry(V(key + ".at"), C[key + ".plate"], np.zeros(len(C[key + ".plate"]), int), t)
    T = p[e]; tree = cKDTree(unit(T.mean(1))); hit = np.zeros(len(G), bool)
    for i, near in enumerate(tree.query_ball_point(G, 0.06)):
        t3 = T[near]
        if len(t3):
            s = np.stack([(np.cross(t3[:, j], t3[:, (j + 1) % 3]) @ G[i]) for j in range(3)], 1)
            hit[i] = ((s >= 0).all(1) | (s <= 0).all(1)).any()
    return hit
for t in (250, 200, 100, 0):
    A = ages(t); sea = ~on_land(t, "crust")
    print(t, "Ma: share of ocean with modelled crust", round(np.average(~np.isnan(A[sea]), weights=wt[sea]), 3), "ocean share of globe", round(np.average(sea, weights=wt), 3), "median age", round(np.nanmedian(A[sea])))
if len(sys.argv) > 2 and os.path.exists(sys.argv[2]):
    import netCDF4
    d = netCDF4.Dataset(sys.argv[2]); v = [x for x in d.variables if d.variables[x].ndim == 2][0]; print(v, d.variables[v].shape)
    Z = np.ma.filled(d.variables[v][:].astype(float), np.nan); lat = np.linspace(-90, 90, Z.shape[0]); lon = np.linspace(-180, 180, Z.shape[1])
    ref = Z[np.abs(lat[:, None] - g[:, 1]).argmin(0), np.abs(lon[:, None] - g[:, 0]).argmin(0)]
    ok = ~np.isnan(ref) & ~np.isnan(A); e = A[ok] - ref[ok]
    print("against age grid:", ok.sum(), "cells, median abs diff", round(np.median(abs(e)), 1), "Myr, within 10 Myr", round((abs(e) < 10).mean(), 3), "bias", round(np.median(e), 1), "r", round(np.corrcoef(A[ok], ref[ok])[0, 1], 3), "covered", round(ok.sum() / (~np.isnan(ref)).sum(), 3))

print("== slabs today, sinking 50 km/Myr to 660 km and then 13")
age = C["slab.time"].astype(float); z = np.where(age < 13.2, age * 50, 660 + (age - 13.2) * 13)
az = C["slab.az0"] / 32767 * np.pi; p = V("slab.a"); e = unit(np.cross([0, 0, 1.0], p)); nn = np.cross(p, e)
dirn = np.sin(az)[:, None] * e + np.cos(az)[:, None] * nn; off = np.minimum(z, 660) / np.tan(np.radians(50)) / 6371      # same slope as the page
q = p * np.cos(off)[:, None] + dirn * np.sin(off)[:, None]; tree = cKDTree(q)
for name, lo, la in (("Virginia", -78, 38), ("Kansas", -98, 38), ("Utah", -111.8, 40.7), ("India, Nagpur", 79, 21), ("Sea of Japan", 134, 40), ("Bolivia", -64, -20), ("Central Pacific", -150, 0), ("South Atlantic", -15, -25)):
    k = [i for i in tree.query_ball_point(xyz(lo, la), 0.05) if z[i] < 2890]
    print(f"{name:16}", "none" if not k else f"{len(k)} pieces, depth {z[k].min():.0f} to {z[k].max():.0f} km, went under {age[k].min():.0f} to {age[k].max():.0f} Ma")
