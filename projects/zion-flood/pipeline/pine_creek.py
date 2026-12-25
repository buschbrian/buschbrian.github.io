# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rasterio", "numpy", "shapely", "pyproj", "scipy", "scikit-image", "numba"]
# ///
"""Flood height along the lowest 3.3 km of Pine Creek, for the 3D view.

Same method as flush_line.py, with the roughness factor fitted on the main river. Nothing on Pine Creek is measured:
no gauge, no high-water mark, and the bed is steeper than the roughness formula was made for. Heights are above the
channel floor. The line stops below the slot canyon, which 1 m terrain cannot show.
"""
import os, csv, glob, json
from pathlib import Path
import numpy as np, rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.merge import merge
from scipy.ndimage import map_coordinates, minimum_filter
from shapely.geometry import LineString, Point, shape
from shapely.ops import linemerge, unary_union
from skimage.graph import MCP_Geometric
from waterline import DO, HS, conveyance, march, table

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
T = Transformer.from_crs(4326, 26912, always_xy=True)
CFS, F, LENGTH, STEP = 0.0283168, 0.85, 3300, 10.0
TOP = 3350                          # m along the channel; from 3,360 m the walls close to 2-4 m (the slot canyon)
FLOWS = [10, 50, 141, 700, 1560, 2520, 3560, 5920, 9150]

river = [(float(r["lon"]), float(r["lat"])) for r in csv.DictReader(open(ROOT / "work/flush_line.csv"))]
river = LineString([T.transform(*c) for c in river])
nhd = [shape(f["geometry"]) for f in json.loads((HERE / "lines/pine_creek.geojson").read_text())["features"]
       if f["properties"].get("gnis_name", f["properties"].get("GNIS_NAME")) == "Pine Creek"]
m = linemerge(unary_union(nhd))
L = LineString([T.transform(*c[:2]) for c in m.coords])
if river.distance(Point(L.coords[0])) > river.distance(Point(L.coords[-1])):
    L = LineString(L.coords[::-1])
L = LineString([L.interpolate(s) for s in np.arange(0, LENGTH + 1, 5)])

b = [round(v) for v in L.buffer(150).bounds]
dem, tf = merge([rasterio.open(f) for f in sorted(glob.glob(str(ROOT / "source/dem/*ZionNP*.tif")))], bounds=b)
g = np.where(dem[0] < -1e3, 1e4, dem[0]).astype(float)


def rc(x, y):
    return (tf.f - np.asarray(y)) / -tf.e - 0.5, (np.asarray(x) - tf.c) / tf.a - 0.5


# follow the lowest ground near the mapped line, from the river up
def lowest(p, r):
    i, j = (int(round(float(v))) for v in rc(p.x, p.y))
    w = g[i - r:i + r + 1, j - r:j + r + 1]
    a, c = np.unravel_index(np.argmin(w), w.shape)
    return i - r + a, j - r + c


near = rasterize([L.buffer(45)], out_shape=g.shape, transform=tf).astype(bool)
cost = np.where(near, 0.05 + np.minimum((g - minimum_filter(g, 41)) ** 2, 1e4), 1e6)
mcp = MCP_Geometric(cost)
start = tuple(int(round(float(v))) for v in rc(*river.interpolate(river.project(Point(L.coords[0]))).coords[0]))
end = lowest(Point(L.coords[-1]), 15)
mcp.find_costs([start], [end])
path = np.array([tf * (c + 0.5, r + 0.5) for r, c in mcp.traceback(end)])
k = np.ones(7) / 7
path = np.r_[path[:1], np.c_[np.convolve(path[:, 0], k, "valid"), np.convolve(path[:, 1], k, "valid")][::3]]
R = LineString(path)

st = np.arange(0, TOP + 1, STEP)
o = np.arange(-60, 60 + DO / 2, DO)
xy, secs, bed = [], [], []
for s in st:
    p, a, c = R.interpolate(s), R.interpolate(max(s - 10, 0)), R.interpolate(min(s + 10, R.length))
    d = np.array([c.x - a.x, c.y - a.y]) / np.hypot(c.x - a.x, c.y - a.y)
    zz = map_coordinates(g, rc(p.x - d[1] * o, p.y + d[0] * o), order=1, mode="nearest")
    mid = len(o) // 2
    i = mid - 12 + int(np.argmin(zz[mid - 12:mid + 13]))
    xy.append((p.x - d[1] * o[i], p.y + d[0] * o[i]))
    secs.append((zz, i))
    bed.append(zz[i])
bed = np.minimum.accumulate(np.array(bed)[::-1])[::-1]
slope = np.array([max(np.polyfit(st[max(i - 5, 0):i + 6], bed[max(i - 5, 0):i + 6], 1)[0], 0.002) for i in range(len(st))])
tabs = [table(zz, i, z0) for (zz, i), z0 in zip(secs, bed)]
A, W, K = conveyance(tabs, slope)
h = {q: march(q * CFS, A, W, K / F, bed, st, slope[0], HS, 1.0) for q in FLOWS}
fine = max(np.percentile(np.abs(march(q * CFS, A, W, K / F, bed, st, slope[0], HS, 0.5) - h[q]), 95) for q in FLOWS)
with open(ROOT / "work/pine_creek.csv", "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["m_above_mouth", "lat", "lon", "low_water_m", "slope"] + [f"rise_ft_{q}" for q in FLOWS] + [f"speed_mps_{q}" for q in FLOWS])
    for i, s in enumerate(st):
        lon, lat = T.transform(*xy[i], direction="INVERSE")
        w.writerow([round(s, 1), round(lat, 6), round(lon, 6), round(bed[i], 2), round(slope[i], 4)] + [round(h[q][i] / 0.3048, 2) for q in FLOWS] + [round(q * CFS / np.interp(h[q][i], HS, A[i]), 2) for q in FLOWS])
off = [L.distance(Point(p)) for p in xy]
print(f"{len(st)} sections over {st[-1]:.0f} m, bed {bed[0]:.1f} to {bed[-1]:.1f} m, median slope {np.median(slope):.3f}, steepest {slope.max():.2f}")
print(f"distance from the USGS line: median {np.median(off):.0f} m, most {max(off):.0f} m; halving the step moves depths by {fine / 0.3048:.2f} ft at 95% of sections")
for q in FLOWS:
    v = h[q] / 0.3048
    wid = [t[2][int(round(x / 0.05))] for t, x in zip(tabs, h[q])]
    print(f"  {q:5d} cfs: median depth {np.median(v):.1f} ft (10-90% {np.percentile(v, 10):.1f}-{np.percentile(v, 90):.1f}), width {np.median(wid):.0f} m, sides reached {np.mean([t[3][int(round(x / 0.05))] for t, x in zip(tabs, h[q])]):.0%}")
print("  a bigger flood lower than a smaller one at", sum((h[b_][i] < h[a_][i] - 0.05) for i in range(len(st)) for a_, b_ in zip(FLOWS, FLOWS[1:])), "places")
