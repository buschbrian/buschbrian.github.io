# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rasterio", "numpy", "shapely", "pyproj", "scipy", "scikit-image", "numba"]
# ///
"""Flood height along the North Fork, as one continuous water surface per flow.

Standard-step backwater from the gauge upstream, critical depth where the step has
no subcritical solution. Roughness is Jarrett (1984) times one factor fitted to the
Springdale gauge. Heights are rise above water at LOW cfs, since LiDAR cannot see the bed.
Flow is flow AT THE SECTION. The gauge is downstream and can read more or less.
"""
import os, csv, glob, json
from pathlib import Path
import numpy as np, rasterio, rasterio.windows
from pyproj import Transformer
from shapely.geometry import LineString, Point, shape
from shapely.ops import linemerge, unary_union
from scipy.ndimage import minimum_filter
from skimage.graph import MCP_Geometric
from waterline import DO, HS, conveyance, march, table

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
T = Transformer.from_crs(4326, 26912, always_xy=True)
CFS = 0.0283168
LOW = 40
FLOWS = [141, 700, 1560, 2520, 3560, 5920, 9150]
HALF = 60

m = linemerge(unary_union([shape(f["geometry"]) for f in json.loads((HERE / "lines/north_fork.geojson").read_text())["features"]]))
xy = np.array([T.transform(*c[:2]) for c in m.coords])
L = LineString(xy)
GAUGE = Point(T.transform(-112.9785512, 37.2097046))
if L.project(GAUGE) > L.length / 2:
    L = LineString(xy[::-1])
TEMPLE = L.project(Point(T.transform(-112.9477, 37.2852)))
dems = [rasterio.open(f) for pat in ("*ZionNP*", "*Kane*") for f in sorted(glob.glob(str(ROOT / "source/dem" / (pat + ".tif"))))]


def z(x, y):
    out = np.full(len(x), np.nan)
    for d in dems:
        b = d.bounds
        i = np.isnan(out) & (x > b.left + 1) & (x < b.right - 1) & (y > b.bottom + 1) & (y < b.top - 1)
        if i.any():
            v = np.array([q[0] for q in d.sample(np.c_[x[i], y[i]])], float)
            v[v < -1e3] = np.nan
            out[i] = v
    return out


def normal(line, s, w):
    a, b = line.interpolate(max(s - w, 0)), line.interpolate(min(s + w, line.length))
    d = np.array([b.x - a.x, b.y - a.y]) / np.hypot(b.x - a.x, b.y - a.y)
    return np.array([-d[1], d[0]])


def section(line, s, half, w):
    p, n = line.interpolate(s), normal(line, s, w)
    o = np.arange(-half, half + DO / 2, DO)
    return o, z(p.x + o * n[0], p.y + o * n[1]), p, n


# 1. pull the mapped river line onto the lowest ground, then smooth it
S0, S1 = max(L.project(GAUGE) - 300, 0), TEMPLE + 14000
pts = []
for s in np.arange(S0, S1, 10):
    o, zz, p, n = section(L, s, HALF, 20)
    if np.isfinite(zz).any():
        k = np.nanargmin(zz)
        pts.append((p.x + o[k] * n[0], p.y + o[k] * n[1]))
pts = np.array(pts)

# follow the channel floor between anchors 600 m apart, so tight bends stay off the walls
g = np.load(ROOT / "work/slot_floor.npz")
fl = g["floor"]


def floor_grid(x0, y0, x1, y1):
    x, y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
    a = np.full(x.shape, np.nan)
    for d in dems:
        if np.isfinite(a).all():
            break
        b = d.bounds
        if b.left < x1 and b.right > x0 and b.bottom < y1 and b.top > y0:
            v = d.read(1, window=rasterio.windows.from_bounds(x0, y0, x1, y1, d.transform), out_shape=x.shape, boundless=True, fill_value=-9999)[::-1].astype(float)
            a = np.where(np.isfinite(a) | (v < -1e3), a, v)
    c, r = (x - g["x0"]).astype(int), (y - g["y0"]).astype(int)
    ok = (c >= 0) & (r >= 0) & (c < fl.shape[1]) & (r < fl.shape[0])
    v = np.full(x.shape, np.inf)
    v[ok] = fl[r[ok], c[ok]]
    a = np.where(np.isfinite(a), a, 1e4)
    return np.where(v > a - 1.5, np.minimum(a, v), a)


bedp = z(pts[:, 0], pts[:, 1])
path = []
anchors = [0]
while anchors[-1] < len(pts) - 1:
    t = min(anchors[-1] + 60, len(pts) - 1)
    lo_, hi_ = max(t - 15, anchors[-1] + 10), min(t + 16, len(pts))
    anchors.append(t if t == len(pts) - 1 or lo_ >= hi_ else lo_ + int(np.argmin(bedp[lo_:hi_] - np.linspace(0, 0.012 * 10 * (hi_ - lo_), hi_ - lo_))))
for a, b in zip(anchors[:-1], anchors[1:]):
    seg = pts[a:b + 1]
    x0, y0 = np.floor(seg.min(0) - 120)
    x1, y1 = np.ceil(seg.max(0) + 120)
    G = floor_grid(x0, y0, x1, y1)
    cost = 0.05 + np.minimum((G - minimum_filter(G, 81)) ** 2, 1e4)
    cell = lambda p: (int(p[1] - y0), int(p[0] - x0))
    mcp = MCP_Geometric(cost)
    mcp.find_costs([cell(pts[a])], [cell(pts[b])])
    path += [(x0 + c + 0.5, y0 + r + 0.5) for r, c in mcp.traceback(cell(pts[b]))][(1 if path else 0):]
path = np.array(path)
ker = np.ones(9) / 9
sm = np.c_[np.convolve(path[:, 0], ker, "valid"), np.convolve(path[:, 1], ker, "valid")][::3]
R = LineString(sm)
temple, gauge = R.project(L.interpolate(TEMPLE)), R.project(GAUGE)

# 2. sections, local slope, normal depth
st = np.arange(25, R.length - 25, 25.0)
secs, bed = [], []
for s in st:
    o, zz, p, n = section(R, s, 120, 15)
    zz = np.where(np.isfinite(zz), zz, np.inf)
    c = len(o) // 2
    win = slice(c - 16, c + 17)
    k = win.start + int(np.argmin(zz[win]))
    secs.append((o, zz, k, p, n))
    bed.append(zz[k])
bed = np.array(bed)
mono = np.minimum.accumulate(bed[::-1])[::-1]
slope = np.array([max(np.polyfit(st[max(i - 12, 0):i + 13], mono[max(i - 12, 0):i + 13], 1)[0], 0.002) for i in range(len(st))])


# lowest LiDAR return replaces the terrain model where it is lower (terrain bridges undercut walls)
old = [s[1].copy() for s in secs]
for i, (o, zz, k, p, n) in enumerate(secs):
    c, r = (p.x + o * n[0] - g["x0"]).astype(int), (p.y + o * n[1] - g["y0"]).astype(int)
    ok = (c >= 0) & (r >= 0) & (c < fl.shape[1]) & (r < fl.shape[0])
    v = np.full(len(o), np.inf)
    v[ok] = fl[r[ok], c[ok]]
    v = np.where(v > zz[k] - 1.0, v, np.inf)
    secs[i] = (o, np.minimum(zz, v), k, p, n)


tabs = [table(s[1], s[2], b) for s, b in zip(secs, mono)]
width = lambda t, ft: t[2][int(round(ft * 0.3048 / 0.05))]
old_tabs = [table(z_, s[2], b) for z_, s, b in zip(old, secs, mono)]
w_new, w_old = (np.array([width(t, 6) for t in T_]) for T_ in (tabs, old_tabs))
# a floor under 6 m wide, or perched above its neighbors, is a wall the LiDAR could not see past
raw = np.array([s[1][s[2]] for s in secs])
good = (w_new >= 6) & (raw - mono < 1.0)

# those sections are rebuilt from raw returns (slot_sections.py). Where the laser never reached the floor they stay blank
np.savez_compressed(ROOT / "work/river_line.npz", km=(st - temple) / 1000, xy=[(s[3].x, s[3].y) for s in secs], n=[s[4] for s in secs], bed=mono)
pts_file, slot_file = ROOT / "work/slot_points.npz", ROOT / "work/slot_sections.npz"
if not slot_file.exists() or not np.array_equal(np.load(pts_file)["bed"].round(3), mono.round(3)):
    raise SystemExit("River line is new. Run slot_points.py, then slot_sections.py, then this again.")
slot = np.load(slot_file)


def slot_table(l, r):
    l, r = np.interp(HS, slot["H"], l), np.interp(HS, slot["H"], r)
    w, dh = r - l, HS[1]
    A = np.r_[0, np.cumsum((w[1:] + w[:-1]) / 2 * dh)]
    P_ = w[0] + np.r_[0, np.cumsum(np.hypot(np.diff(l), dh) + np.hypot(np.diff(r), dh))]
    return A, P_, w, np.zeros(len(HS), bool), A


redo = {int(i): j for j, i in enumerate(slot["ids"]) if not good[i] and slot["seen"][j]}
slot_tabs = [{i: slot_table(slot["left"][v, j], slot["right"][v, j]) for i, j in redo.items()} for v in range(3)]  # narrow, middle, wide
for i, t in slot_tabs[1].items():
    tabs[i] = t
    w_new[i] = width(t, 6)
known = good.copy()
known[list(redo)] = True
USE = np.nonzero(known)[0]


def geometry():
    return conveyance([tabs[i] for i in USE], slope[USE])


GEO = geometry()


def profile(Q, f, step=1.0):
    A, W, K = GEO
    return np.interp(st, st[USE], march(Q, A, W, K / f, mono[USE], st[USE], slope[USE[0]], HS, step))


def speeds(Q, f):
    """Flow over the area that carries it, in m/s."""
    A, W, K = GEO
    h = march(Q, A, W, K / f, mono[USE], st[USE], slope[USE[0]], HS, 1.0)
    return np.interp(st, st[USE], [Q / np.interp(v, HS, a) for v, a in zip(h, A)])


# roughness factor from the gauge's own readings, one datum only (2014-09-27 on)
obs = []
for p in sorted(glob.glob(str(ROOT / "source/gauge/09405500_*.json"))):
    if Path(p).stem[-8:] < "20140927":
        continue
    d = {}
    for s in json.loads(Path(p).read_text())["value"]["timeSeries"]:
        for b in s["values"]:
            for v in b["value"]:
                d.setdefault(v["dateTime"], {})[s["variable"]["variableCode"][0]["value"]] = float(v["value"])
    obs += [(v["00060"], v["00065"], Path(p).stem[-8:]) for v in d.values() if len(v) == 2 and v["00060"] > 20]
q_o, h_o = np.array([o[0] for o in obs]), np.array([o[1] for o in obs])
base = np.median(h_o[(q_o > LOW - 8) & (q_o < LOW + 8)])
band = lambda q: (q_o > q * 0.93) & (q_o < q * 1.07)
fitq = [q for q in (150, 300, 700, 1200, 1800, 2500, 4000, 5400) if band(q).sum() >= 2]
seen = {q: float(np.median(h_o[band(q)]) - base) for q in fitq}
ig = int(np.argmin(np.abs(st - gauge)))
at = slice(max(ig - 3, 0), ig + 4)


def rise_at_gauge(q, f):
    return float(np.median((profile(q * CFS, f) - profile(LOW * CFS, f))[at]) / 0.3048)


grid = np.arange(0.3, 1.61, 0.05)
err = [np.sqrt(np.mean([(rise_at_gauge(q, f) - seen[q]) ** 2 for q in fitq])) for f in grid]
F = float(grid[int(np.argmin(err))])
print(f"fitted roughness factor {F:.2f}, gauge misfit {min(err):.2f} ft")
for q in fitq:
    print(f"  gauge {q:5d} cfs: measured +{seen[q]:.1f} ft, model +{rise_at_gauge(q, F):.1f} ft")

lowp = {f: profile(LOW * CFS, f) for f in (F * 0.7, F, F * 1.4)}
res = {q: {f: (profile(q * CFS, f) - lowp[f]) / 0.3048 for f in lowp} for q in FLOWS}
lims = {q: [] for q in FLOWS}
for v in (0, 2):
    for i, t in slot_tabs[v].items():
        tabs[i] = t
    GEO = geometry()
    a = profile(LOW * CFS, F)
    for q in FLOWS:
        lims[q].append((profile(q * CFS, F) - a) / 0.3048)
for i, t in slot_tabs[1].items():
    tabs[i] = t
GEO = geometry()
fine = np.concatenate([np.abs((profile(q * CFS, F, 0.5) - profile(LOW * CFS, F, 0.5)) / 0.3048 - res[q][F])[USE] for q in FLOWS])
print(f"halving the step changes the rise by {np.percentile(fine, 95):.3f} ft at 95% of sections, {fine.max():.2f} ft at most, over 0.5 ft at {(fine > 0.5).sum()} of {len(fine)} heights")
for d in (*res.values(), lowp):
    for f in d:
        d[f][~known] = np.nan
km = (st - temple) / 1000
fast = {q: speeds(q * CFS, F) for q in FLOWS}
rows = []
for i in range(len(st)):
    lon, lat = T.transform(secs[i][3].x, secs[i][3].y, direction="INVERSE")
    row = dict(km_above_temple=round(km[i], 3), lat=round(lat, 6), lon=round(lon, 6), low_water_m=round(mono[i], 2), slope=round(slope[i], 4), width_6ft_m=w_new[i], width_6ft_dem_m=w_old[i], floor_seen=int(known[i]), rebuilt=int(i in redo))
    for q in FLOWS:
        if not known[i]:
            row |= {f"{k}_{q}": "" for k in ("rise_ft", "lo_ft", "hi_ft", "spill")}
            continue
        a, b, c = (res[q][f][i] for f in lowp)
        a, c = min(a, c, *(x[i] for x in lims[q])), max(a, c, *(x[i] for x in lims[q]))
        h = lowp[F][i] + b * 0.3048
        row |= {f"rise_ft_{q}": round(b, 2), f"lo_ft_{q}": round(min(a, c), 2), f"hi_ft_{q}": round(max(a, c), 2), f"spill_{q}": int(tabs[i][3][int(round(h / 0.05))])}
    row |= {f"speed_mps_{q}": round(v[i], 2) if known[i] else "" for q, v in fast.items()}
    rows.append(row)
with open(ROOT / "work/flush_line.csv", "w", newline="") as fh:
    w = csv.DictWriter(fh, rows[0].keys())
    w.writeheader()
    w.writerows(rows)
np.savez_compressed(ROOT / "work/sections.npz", o=secs[0][0], z=np.array([s[1] for s in secs]), z_dem=np.array(old), k=[s[2] for s in secs], km=km, bed=mono, low=lowp[F], xy=[(s[3].x, s[3].y) for s in secs], n=[s[4] for s in secs], flows=FLOWS, rise=np.array([res[q][F] for q in FLOWS]), good=good, known=known, width6=w_new)
for a, b in ((-99, 0), (0, 1.6), (1.6, 6), (6, 14)):
    k_ = (km >= a) & (km < b)
    print(f"  km {a}..{b}: floor seen at {known[k_].mean():.0%} of sections, {len([i for i in redo if k_[i]])} rebuilt, {(~known[k_]).sum()} blank; widest gap {max(np.diff(st[k_ & known]), default=0):.0f} m; narrowest seen {w_new[k_ & known].min():.0f} m")
print(f"slot width at 6 ft, Narrows 1.6-14 km: under 5 m at {(w_old[km > 1.6] < 5).sum()} sections in the terrain model, {(w_new[km > 1.6] < 5).sum()} using raw points; median {np.median(w_old[km > 1.6]):.0f} -> {np.median(w_new[km > 1.6]):.0f} m")
for name, a, b in (("Main canyon", -99, 0), ("Riverside Walk 0-1.6 km", 0, 1.6), ("Lower Narrows 1.6-6 km", 1.6, 6), ("Upper reach 6-14 km", 6, 14)):
    k = (km >= a) & (km < b) & known
    print(f"{name}: {k.sum()} sections, median width at 6 ft {np.median(w_new[k]):.0f} m")
    for q in FLOWS:
        x = res[q][F][k]
        l, h = np.median(res[q][F * 0.7][k]), np.median(res[q][F * 1.4][k])
        sp = np.mean([r[f"spill_{q}"] for r in np.array(rows)[k]])
        print(f"  {q:5d} cfs: +{np.median(x):4.1f} ft (10-90% of sections {np.percentile(x, 10):.1f}-{np.percentile(x, 90):.1f}; roughness range {min(l, h):.1f}-{max(l, h):.1f}) spill {sp:.0%}")
