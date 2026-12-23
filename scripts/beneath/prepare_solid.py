"""Build a slab that turns past vertical as a solid, for a Beneath map.

Usage: python prepare_solid.py PLACE DATA_DIR SLAB2_DIR
Needs numpy, scipy and contourpy. Run it after prepare_layers.py. It reads the files of that script and
does not change them. region.mjs names the slab under "solid".

A depth grid has one depth for each place, so it cannot hold a slab that hangs back under itself. Slab2
gives such a part as contour lines instead: many depths, each with its line on the map. This script joins
the grid and the lines into one surface. Then it fills a box of cells with the distance to that surface, and
the page takes both the solid and the face of any cut from the same box.

It writes solid.bin, solid.json and gaps.bin (how far each earthquake began from the top of the slab).
"""
import gzip
import json
import sys
from pathlib import Path

import numpy as np
from contourpy import contour_generator
from scipy import ndimage as ndi
from scipy.interpolate import LinearNDInterpolator
from scipy.spatial import cKDTree

out, src, slab2 = (Path(a) for a in sys.argv[1:4])
region = json.loads((out / "region.mjs").read_text(encoding="utf-8").split("export default", 1)[1])
layers = json.loads((out / "layers.json").read_text(encoding="utf-8"))
W, E, S, N = (float(v) for v in region["window"])
KM = 111.195
EAST = KM * np.cos(np.radians((S + N) / 2))
spec = region["solid"]
key, SEAM = spec["slab"], spec["seam"]  # below the seam depth the surface comes from the sheet, not from the grid
plate = next(p for p in region["plates"] if key in p["slabs"])["key"]


def flat(lon, lat):
    """Kilometers east and north of the southwest corner."""
    return (np.asarray(lon) - W) * EAST, (np.asarray(lat) - S) * KM


# ---------------------------------------------------------------- the grid part, down to the seam
info = layers["plates"]
PC, PR = info["cols"], info["rows"]
raw = (out / "plates.bin").read_bytes()
at = info[plate]["offset"]
top = np.frombuffer(raw, "<i2", PC * PR, at).reshape(PR, PC) / 10
cover = np.frombuffer(raw, "u1", PC * PR, at + 4 * PC * PR).reshape(PR, PC) / 255
sure = np.frombuffer(raw, "u1", PC * PR, at + 5 * PC * PR).reshape(PR, PC) / 255
PAD = 16
# Past the window the surface goes on in a straight line, so that the solid is right up to the edge.
top = ndi.gaussian_filter(np.pad(top, PAD, mode="reflect", reflect_type="odd"), 0.7)
cover, sure = (np.pad(v, PAD, mode="edge") for v in (cover, sure))
FINE = 4
jj, ii = np.meshgrid(np.arange((PR + 2 * PAD - 1) * FINE + 1) / FINE, np.arange((PC + 2 * PAD - 1) * FINE + 1) / FINE, indexing="ij")
near = {k: ndi.map_coordinates(v, [jj, ii], order=1) for k, v in (("z", top), ("cover", cover), ("sure", sure))}
gx, gy = (ii - PAD) * 0.1 * EAST, (jj - PAD) * 0.1 * KM
dy, dx = np.gradient(near["z"], 0.1 * KM / FINE, 0.1 * EAST / FINE)

thick_file = np.genfromtxt(next(slab2.rglob(f"{key}_slab2_thk_*.xyz")), delimiter=",")
thick_file = thick_file[np.isfinite(thick_file[:, 2])]
thick_tree = cKDTree(np.stack(flat(thick_file[:, 0], thick_file[:, 1]), -1))


def thickness(x, y):
    d, k = thick_tree.query(np.stack([x, y], -1), k=6, workers=-1)
    return thick_file[k, 2].mean(-1)


# ---------------------------------------------------------------- the sheet, from the seam to the lower end
grid = np.genfromtxt(next(slab2.rglob(f"{key}_slab2_dep_*.xyz")), delimiter=",")
lon, lat = np.unique(grid[:, 0]), np.unique(grid[:, 1])
depth = np.full((len(lat), len(lon)), np.nan)
depth[np.searchsorted(lat, grid[:, 1]), np.searchsorted(lon, grid[:, 0])] = -grid[:, 2]
lines = np.genfromtxt(next(slab2.rglob(f"{key}_slab2_sup_*.csv")), delimiter=",", skip_header=1)
# The seam line on the map, from west to east. Distance along it and distance from it are the two
# directions in which the sheet is never folded.
seam = max(contour_generator(lon, lat, np.ma.masked_invalid(depth)).lines(SEAM), key=lambda p: np.ptp(p[:, 0]))
if seam[0, 0] > seam[-1, 0]:
    seam = seam[::-1]
curve = np.stack(flat(seam[:, 0], seam[:, 1]), -1)


def even(line, step):
    run = np.r_[0, np.hypot(*np.diff(line, axis=0).T).cumsum()]
    t = np.arange(0, run[-1], step)
    return np.stack([np.interp(t, run, line[:, k]) for k in (0, 1)], -1)


curve = even(ndi.gaussian_filter1d(even(curve, 2.0), 14, axis=0, mode="nearest"), 1.0)
tangent = np.gradient(curve, axis=0)
tangent /= np.hypot(*tangent.T)[:, None]
side = np.stack([-tangent[:, 1], tangent[:, 0]], -1)  # to the left of the way east: toward the volcanoes
curve_tree = cKDTree(curve)


def unroll(x, y):
    """Distance along the seam line and distance to its left."""
    p = np.stack([x, y], -1)
    k = curve_tree.query(p)[1]
    d = p - curve[k]
    return k + (d * tangent[k]).sum(-1), (d * side[k]).sum(-1)


glon, glat = np.meshgrid(lon, lat)
x, y = flat(glon, glat)
s, away = unroll(x, y)
# Only the limb that belongs to the seam line, not another limb of the same slab.
own = np.isfinite(depth) & (depth > SEAM - 40) & (away > -60) & (s > 0) & (s < len(curve) - 1)
parts = ndi.label(own)[0]
own &= parts == np.bincount(parts[own]).argmax()
sx, sy = flat(lines[:, 0], lines[:, 1])
ss, sa = unroll(sx, sy)
nodes = np.r_[np.c_[s[own], depth[own], away[own]], np.c_[ss, lines[:, 2], sa]]
print("sheet nodes", int(own.sum()), "from the grid and", len(lines), "from the lines; seam line", len(curve), "km; largest distance from it", float(np.abs(nodes[:, 2]).max().round()))

STEP = 5.0
ts, td = np.arange(0, len(curve) - 1, STEP), np.arange(SEAM - 40, nodes[:, 1].max() + 60, STEP)
TS, TD = np.meshgrid(ts, td, indexing="ij")
filled = np.zeros(TS.shape, bool)
filled[np.clip(np.round(nodes[:, 0] / STEP).astype(int), 0, len(ts) - 1), np.clip(np.round((nodes[:, 1] - td[0]) / STEP).astype(int), 0, len(td) - 1)] = True
# The lines begin up to 50 km below the end of the grid. Closing bridges that gap and nothing wider.
GAP = 6
mask = ndi.binary_closing(np.pad(filled, 2 * GAP, mode="edge"), ndi.generate_binary_structure(2, 1), iterations=GAP)[2 * GAP:-2 * GAP, 2 * GAP:-2 * GAP]
mask = ndi.binary_opening(np.pad(mask, 8, mode="edge"), iterations=3)[8:-8, 8:-8]
guess = LinearNDInterpolator(nodes[:, :2], nodes[:, 2])(TS, TD)
known = mask & np.isfinite(guess)
fill = ndi.distance_transform_edt(~known, return_distances=False, return_indices=True)
sheet = np.where(known, guess, guess[tuple(fill)])
for _ in range(80):
    sheet = np.where(known, np.where(known, guess, 0), ndi.uniform_filter(sheet, 3, mode="nearest"))
sheet = ndi.gaussian_filter(sheet, 1.6, mode="nearest")
miss = np.abs(ndi.map_coordinates(sheet, [nodes[:, 0] / STEP, (nodes[:, 1] - td[0]) / STEP], order=1, mode="nearest") - nodes[:, 2])
print("sheet against its nodes, km: median", float(np.median(miss).round(2)), "95%", float(np.percentile(miss, 95).round(1)), "most", float(miss.max().round(1)))
print("cells", int(mask.sum()), "of which bridged", int((mask & ~ndi.binary_dilation(filled, iterations=1)).sum()))
inside = np.pad(mask, ((8, 8), (8, 8)), mode="edge")  # the side edges and the seam are not the end of the slab
inside[:, -8:] = False
rim = (ndi.distance_transform_edt(inside) - ndi.distance_transform_edt(~inside))[8:-8, 8:-8] * STEP - STEP / 2
rim = ndi.gaussian_filter(rim, 1.5, mode="nearest")
mu, md = np.meshgrid(np.arange((len(ts) - 1) * 2 + 1) / 2, np.arange((len(td) - 1) * 2 + 1) / 2, indexing="ij")
off, rim_fine = (ndi.map_coordinates(v, [mu, md], order=1) for v in (sheet, rim))
along, down = mu * STEP, md * STEP + td[0]
smooth_side = ndi.gaussian_filter1d(side, 6, axis=0, mode="nearest")
smooth_side /= np.hypot(*smooth_side.T)[:, None]


def on_curve(v, t):
    return np.stack([np.interp(t, np.arange(len(v)), v[:, k]) for k in (0, 1)], -1)


base = on_curve(curve, along) + on_curve(side, along) * off[..., None]
surface = np.concatenate([base, down[..., None]], -1)
a, b = np.gradient(surface, axis=0), np.gradient(surface, axis=1)
turn = np.cross(a, b)
turn /= np.linalg.norm(turn, axis=-1)[..., None]
lean = (turn[..., :2] * on_curve(smooth_side, along)).sum(-1)
turn *= np.where(lean < 0, -1, 1)[..., None]  # out of the slab, toward the volcanoes

# ---------------------------------------------------------------- one cloud of points on the surface
gs, ga = unroll(gx.ravel(), gy.ravel())
column = np.clip(np.round(gs / STEP).astype(int), 0, len(ts) - 1)
# Below the seam the sheet takes over, but only where the sheet really has that place.
z = near["z"].ravel()
row = np.clip(np.round((np.minimum(z, td[-1]) - td[0]) / STEP).astype(int), 0, len(td) - 1)
theirs = (z > SEAM) & (gs > 0) & (gs < len(curve) - 1) & (ga > -60)
reach = ndi.distance_transform_edt(np.pad((near["cover"] > 0.5), 1, constant_values=False))[1:-1, 1:-1].ravel() * 0.1 * KM / FINE
use = (near["cover"].ravel() > 0.5) & ~theirs
up = np.stack([dx.ravel(), dy.ravel(), -np.ones(z.size)], -1)
up /= np.linalg.norm(up, axis=1)[:, None]  # depth grows downward, so up is negative
pick = (rim_fine > 0) & (down >= SEAM)
points = np.r_[np.c_[gx.ravel()[use], gy.ravel()[use], z[use]], surface[pick]]
normals = np.r_[up[use], turn[pick]]
edge = np.r_[reach[use], rim_fine[pick]]
known_top = np.r_[near["sure"].ravel()[use], np.ones(int(pick.sum()))]
slab = np.r_[thickness(gx.ravel()[use], gy.ravel()[use]), thickness(surface[pick][:, 0], surface[pick][:, 1])]
tree = cKDTree(points)
print("surface points", len(points), "thickness", np.percentile(slab, [0, 50, 100]).round().tolist(), "lowest", float(points[:, 2].max().round(1)))


def measure(p):
    """Distance above (-) or below (+) the top, distance past the edge, and the nearest surface point."""
    d, k = tree.query(p, workers=-1)
    v = p - points[k]
    f = -(v * normals[k]).sum(-1)
    return f, np.sqrt(np.maximum(d ** 2 - f ** 2, 0)), k, d


# ---------------------------------------------------------------- the box of cells
DZ = 10.0
cols, rows, deep = PC, PR, int(region["floor"] // DZ)
vz, vy, vx = np.meshgrid(np.arange(deep) * DZ, np.linspace(0, (N - S) * KM, rows), np.linspace(0, (E - W) * EAST, cols), indexing="ij")
f, beyond, k, _ = measure(np.stack([vx.ravel(), vy.ravel(), vz.ravel()], -1))
shape = vx.shape
f = ndi.gaussian_filter(f.reshape(shape), 0.6)
t = ndi.gaussian_filter(slab[k].reshape(shape), 2)
cap = ndi.gaussian_filter((np.minimum(edge[k], 40) - np.where(beyond > 3, beyond, 0)).reshape(shape), 0.6)
body = np.minimum(np.minimum(f, t - f), cap)
# Close the solid at the edges of the window.
for face in (np.s_[:, 0], np.s_[:, -1], np.s_[:, :, 0], np.s_[:, :, -1]):
    body[face] = np.minimum(body[face], -1)
code = [np.clip(np.round(v * 4 + 128), 0, 255) for v in (f, body)] + [np.clip(np.round(f / t * 255), 0, 255), np.round(ndi.gaussian_filter(known_top[k].reshape(shape), 0.6) * 255)]
# Values that no cut can show are set to zero, which gzip likes.
far = body < -31
code[2][far], code[3][far] = 0, 0
blob = b"".join(c.astype("u1").tobytes() for c in code)
(out / "solid.bin").write_bytes(blob)
(out / "solid.json").write_text(json.dumps({"cols": cols, "rows": rows, "deep": deep, "step": DZ, "plate": plate, "thickness": [round(float(v)) for v in np.percentile(slab, [0, 100])], "steepest": float(np.nanmax(lines[:, 4])), "past": round(float((lines[:, 4] > 90).mean()), 3)}))
print("solid.bin", len(blob), "gzip", len(gzip.compress(blob, 6)), "share of the box", float((body > 0).mean().round(3)))

# ---------------------------------------------------------------- how many times a column meets the solid
solid = body > 0
starts = (solid & ~np.r_[np.zeros((1, rows, cols), bool), solid[:-1]]).sum(0)
turned = (surface[pick][:, 0], surface[pick][:, 1], turn[pick][:, 2])
print("columns that meet the solid once, twice", int((starts == 1).sum()), int((starts > 1).sum()))
print("past vertical", float((turned[2] > 0).mean().round(3)), "of the sheet, steepest lean", float(np.degrees(np.arcsin(turned[2].max())).round(1)), "degrees")

# ---------------------------------------------------------------- earthquakes
scene = json.loads((out / "scene.json").read_text())
n = scene["count"]
q = np.frombuffer((out / "quakes.bin").read_bytes(), "<f4", 3 * n).reshape(3, n).astype(float)
qx, qy = flat(q[0], q[1])
f, beyond, k, d = measure(np.stack([qx, qy, q[2]], -1))
past = beyond > 12
(out / "gaps.bin").write_bytes(np.round(np.minimum(d, 3000) * 10).astype("<u2").tobytes() + np.where(past, 2, np.where(f > slab[k], 3, f > 0)).astype("u1").tobytes())
for lo, hi in ((70, 150), (150, 300), (300, 700)):
    m = (q[2] >= lo) & (q[2] < hi)
    print(f"{lo}-{hi} km: {int(m.sum())}, within 50 km of the top {(d[m] <= 50).mean():.2f}, inside the slab {((f > -5) & (f < slab[k]) & ~past)[m].mean():.2f}, past an edge {past[m].mean():.2f}")
np.savez(src / "surface.npz", points=points, normals=normals, edge=edge, body=body.astype("f4"))
