"""Model the 2011 Tohoku tsunami for Beneath Japan and check it against deep-ocean buoys.

Usage: python prepare_tsunami.py DATA_DIR
DATA_DIR holds products/<Tohoku id>/ffm_FFM.geojson, gmrt_wide/wide.asc and dart/<buoy>.txt.

The USGS finite fault model gives the slip on each patch of the fault. Okada (1985) turns the
slip into movement of the seafloor, and the linear long-wave equations carry the water from
there. The grid is 1 arc-minute. It is far too coarse for flooding on land, so the coast is a
wall and the page shows only the open sea.
"""
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from numba import njit
from PIL import Image
from scipy import ndimage as ndi

sys.stdout.reconfigure(line_buffering=True)
src = Path(sys.argv[1])
out = Path(__file__).resolve().parent
EVENT = "official20110311054624120_30"
ORIGIN = datetime(2011, 3, 11, 5, 46, 24, tzinfo=UTC)
KM = 111.195
G = 9.81

# ---------------------------------------------------------------- Okada (1985), surface only


def okada(e, n, depth, strike, dip, length, width, rake, slip, nu=0.25):
    """East, north and up movement of the surface for one rectangle. Distances in km."""
    s, d = np.radians(strike), np.radians(dip)
    ss, cs, sd, cd = np.sin(s), np.cos(s), np.sin(d), np.cos(d)
    u1, u2 = np.cos(np.radians(rake)) * slip, np.sin(np.radians(rake)) * slip
    bottom = depth + sd * width / 2
    ec, nc = e + cs * cd * width / 2, n - ss * cd * width / 2
    x = cs * nc + ss * ec + length / 2
    y = ss * nc - cs * ec + cd * width
    p, q = y * cd + bottom * sd, y * sd - bottom * cd
    k = 1 - 2 * nu

    def corner(xi, eta):
        r = np.sqrt(xi**2 + eta**2 + q**2)
        yt, db = eta * cd + q * sd, eta * sd - q * cd
        big = np.sqrt(xi**2 + q**2)
        safe = np.where(np.abs(xi) < 1e-9, 1e-9, xi)
        i5 = k * 2 / cd * np.arctan((eta * (big + q * cd) + big * (r + big) * sd) / (safe * (r + big) * cd))
        i4 = k / cd * (np.log(r + db) - sd * np.log(r + eta))
        i3 = k * (yt / (cd * (r + db)) - np.log(r + eta)) + sd / cd * i4
        i2 = k * -np.log(r + eta) - i3
        i1 = k * (-xi / (cd * (r + db))) - sd / cd * i5
        angle = np.arctan(xi * eta / (q * r))
        a, b = 1 / (r * (r + eta)), 1 / (r * (r + xi))
        ss_x = xi * q * a + angle + i1 * sd
        ss_y = yt * q * a + q * cd / (r + eta) + i2 * sd
        ss_z = db * q * a + q * sd / (r + eta) + i4 * sd
        ds_x = q / r - i3 * sd * cd
        ds_y = yt * q * b + cd * angle - i1 * sd * cd
        ds_z = db * q * b + sd * angle - i5 * sd * cd
        return np.stack([u1 * ss_x + u2 * ds_x, u1 * ss_y + u2 * ds_y, u1 * ss_z + u2 * ds_z])

    ux, uy, uz = -(corner(x, p) - corner(x, p - width) - corner(x - length, p) + corner(x - length, p - width)) / (2 * np.pi)
    return ss * ux - cs * uy, cs * ux + ss * uy, uz


patches = []
for f in json.loads((src / "products" / EVENT / "ffm_FFM.geojson").read_text())["features"]:
    ring = np.array(f["geometry"]["coordinates"][0][:4], float)
    pr = f["properties"]
    lon0, lat0, dep0 = ring.mean(0)
    dep0 /= 1000
    xyz = np.stack([(ring[:, 0] - lon0) * KM * np.cos(np.radians(lat0)), (ring[:, 1] - lat0) * KM, ring[:, 2] / 1000], -1)
    order = np.argsort(xyz[:, 2])
    top, low = xyz[order[:2]], xyz[order[2:]]
    down = low.mean(0) - top.mean(0)
    width = np.linalg.norm(down)
    dip = np.degrees(np.arcsin(down[2] / width))
    strike = (np.degrees(np.arctan2(down[0], down[1])) - 90) % 360
    length = np.linalg.norm(top[1] - top[0])
    patches.append((lon0, lat0, dep0, strike, dip, length, width, pr["rake"], pr["slip"], pr["trup"], pr["rise"]))
P = np.array(patches)
print("patches", len(P), "strike", np.unique(P[:, 3].round()), "dip", np.unique(P[:, 4].round()), "length", np.unique(P[:, 5].round(1)), "width", np.unique(P[:, 6].round(1)))
moment = (P[:, 5] * P[:, 6] * 1e6 * P[:, 8]).sum() * 4.0e10
print("magnitude at 40 GPa", round((np.log10(moment) - 9.1) / 1.5, 2))


def movement(lon, lat, patch):
    lon0, lat0, dep, strike, dip, length, width, rake, slip = patch[:9]
    e, n = (lon - lon0) * KM * np.cos(np.radians(lat0)), (lat - lat0) * KM
    return np.stack(okada(e + 1e-4, n + 1e-4, dep, strike, dip, length, width, rake, slip))


# USGS publishes its own surface movement for this model on a coarse grid, so compare.
check = np.loadtxt(src / "products" / EVENT / "ffm_surface_deformation.disp")
mine = sum(movement(check[:, 0], check[:, 1], p) for p in P)
for k, name in enumerate(("east", "north", "up")):
    print("USGS surface check", name, "largest", *(check[:, 3 + j].__abs__().max().round(2) for j in range(3)), "mine", np.abs(mine[k]).max().round(2))
np.save(src / "okada_check.npy", np.column_stack([check, mine.T]))

# ---------------------------------------------------------------- grid
W, E, S, N, D = 128.0, 158.0, 26.0, 48.0, 1 / 60
nx, ny = round((E - W) / D), round((N - S) / D)
lon, lat = W + (np.arange(nx) + 0.5) * D, S + (np.arange(ny) + 0.5) * D
# The source grid is about half an arc-minute. Average it row by row, so it never sits in memory whole.
with open(src / "gmrt_wide" / "wide.asc") as f:
    head = {k: float(v) for k, v in (f.readline().split() for _ in range(6))}
    size, nc, nr = head["cellsize"], int(head["ncols"]), int(head["nrows"])
    x = head["xllcorner"] + (np.arange(nc) + 0.5) * size
    col = np.floor((x - W) / D).astype(int)
    ok = (col >= 0) & (col < nx)
    total, seen = np.zeros((ny, nx), np.float32), np.zeros((ny, nx), np.float32)
    for r in range(nr):
        row = np.fromstring(f.readline(), np.float32, sep=" ")
        assert len(row) == nc and row.min() > -12000
        j = int(np.floor((head["yllcorner"] + (nr - r - 0.5) * size - S) / D))
        if 0 <= j < ny:
            total[j] += np.bincount(col[ok], row[ok], nx).astype(np.float32)
            seen[j] += np.bincount(col[ok], minlength=nx)
print("bathymetry cells with no source value", int((seen == 0).sum()))
near_index = ndi.distance_transform_edt(seen == 0, return_distances=False, return_indices=True)
topo = (total / np.maximum(seen, 1))[tuple(near_index)]
del total, seen, near_index
print("depths from", topo.min(), "to", topo.max())

# ---------------------------------------------------------------- movement of the seafloor in time
# Every third cell is enough: the sea is 7 km deep there and smooths out anything smaller.
LON, LAT = np.meshgrid(lon[1::3], lat[1::3])
hy, hx = (g[1::3, 1::3] for g in np.gradient(topo / 1000, D * KM, D * KM * np.cos(np.radians(38))))
STEP = 10.0  # s
bins = int(np.ceil((P[:, 9] + P[:, 10]).max() / STEP))
lift = np.zeros((bins,) + LON.shape, np.float32)
for p in P:
    ue, un, uz = movement(LON, LAT, p)
    # A slope that moves sideways also pushes water up (Tanioka and Satake, 1996).
    up = uz - ue * hx - un * hy
    t0, rise = p[9], max(p[10], 1.0)
    share = np.clip((np.arange(1, bins + 1) * STEP - t0) / rise, 0, 1)
    share = np.diff(np.concatenate([[0], share]))
    for b in np.flatnonzero(share):
        lift[b] += (up * share[b]).astype(np.float32)
total = lift.sum(0)
print("seafloor up", total.max().round(2), "down", total.min().round(2), "bins", bins)

# ---------------------------------------------------------------- long waves
depth = np.where(topo < -10, -topo, 0).astype(np.float32)
wet = depth > 0
cos_c = np.cos(np.radians(lat)).astype(np.float32)[:, None]
cos_f = np.cos(np.radians(lat[:-1] + D / 2)).astype(np.float32)[:, None]
R = 6371000 * np.radians(D)
dt = 2.0
print("CFL", round(float((np.sqrt(G * depth) * dt / (R * cos_c)).max() * np.sqrt(2)), 2))
# A wall stands wherever a face touches land. kx and ky hold g dt h / dx on the open faces.
open_x, open_y = wet[:, 1:] & wet[:, :-1], wet[1:] & wet[:-1]
kx = (G * dt / R / cos_c * np.minimum(depth[:, 1:], depth[:, :-1]) * open_x).astype(np.float32)
ky = (G * dt / R * np.minimum(depth[1:], depth[:-1]) * open_y).astype(np.float32)
# The open edges soak up the waves that reach them.
ix, iy = np.minimum(np.arange(nx), np.arange(nx)[::-1]), np.minimum(np.arange(ny), np.arange(ny)[::-1])
edge = np.minimum(ix[None, :], iy[:, None])
sponge = np.where(edge < 60, np.exp(-(((60 - edge) / 60.0) ** 2) * 0.06), 1).astype(np.float32)
eta, peak = np.zeros((ny, nx), np.float32), np.zeros((ny, nx), np.float32)
M, Q = np.zeros((ny, nx - 1), np.float32), np.zeros((ny - 1, nx), np.float32)


@njit(fastmath=True, cache=False)
def advance(eta, M, Q, kx, ky, sponge, peak, wet, cos_c, cos_f, k):
    ny, nx = eta.shape
    for j in range(ny):
        for i in range(nx - 1):
            M[j, i] -= kx[j, i] * (eta[j, i + 1] - eta[j, i])
    for j in range(ny - 1):
        for i in range(nx):
            Q[j, i] -= ky[j, i] * (eta[j + 1, i] - eta[j, i])
    for j in range(ny):
        c = k / cos_c[j, 0]
        for i in range(nx):
            if not wet[j, i]:
                continue
            d = np.float32(0)
            if i < nx - 1:
                d += M[j, i]
            if i > 0:
                d -= M[j, i - 1]
            if j < ny - 1:
                d += Q[j, i] * cos_f[j, 0]
            if j > 0:
                d -= Q[j - 1, i] * cos_f[j - 1, 0]
            v = (eta[j, i] - c * d) * sponge[j, i]
            eta[j, i] = v
            peak[j, i] = max(peak[j, i], v)


buoys = {"21418": (148.694, 38.711), "21401": (152.583, 42.617), "21413": (152.117, 30.515), "21419": (155.736, 44.455)}
# A GPS buoy off Kamaishi in 204 m of water. The page does not use it, but it is the nearest check to the coast.
near_shore = {"iwate-south": (142.097, 39.259)}
spot = {k: (int((la - S) / D), int((lo - W) / D)) for k, (lo, la) in {**buoys, **near_shore}.items()}
HOURS, FRAME = 2.75, 30.0
VC, VR = 285, 255  # cells of the page grid, about 6 to 7 km
vlon, vlat = 128 + (np.arange(VC) + 0.5) * 19 / VC, 46 - (np.arange(VR) + 0.5) * 17 / VR
pick = np.meshgrid((vlat - S) / D - 0.5, (vlon - W) / D - 0.5, indexing="ij")
weight = ndi.gaussian_filter(wet.astype(np.float32), 1.3)
frames, series = [], {k: [] for k in spot}
clock = time.time()
steps = int(HOURS * 3600 / dt)
FRAMES = 224
now = -1
for n in range(steps + 1):
    t = n * dt
    if t % FRAME == 0 and len(frames) < FRAMES:
        h = ndi.gaussian_filter(np.where(wet, eta, 0), 1.3) / np.maximum(weight, 0.05)
        frames.append(ndi.map_coordinates(h, pick, order=1, mode="nearest").astype(np.float32))
    if n % 5 == 0:
        for k, (j, i) in spot.items():
            series[k].append((t, float(eta[j, i])))
    b = int(t // STEP)
    if b < bins:
        if b != now:
            now, push = b, ndi.zoom(lift[b], 3, order=1, mode="nearest", grid_mode=True) * np.float32(dt / STEP) * wet
        eta += push
    advance(eta, M, Q, kx, ky, sponge, peak, wet, cos_c, cos_f, np.float32(dt / R))
print("model", round(time.time() - clock), "s, steps", steps, "highest at sea deeper than 100 m", float(peak[depth > 100].max().round(2)))

for k, (j, i) in ((k, spot[k]) for k in near_shore):
    model = np.array(series[k])
    best = model[:, 1].argmax()
    print(k, "model crest", model[best, 1].round(2), "m at", round(model[best, 0] / 60, 1), "min in", float(depth[j, i]), "m of water")

# ---------------------------------------------------------------- buoys
report, crests = {}, {}
for k in buoys:
    rows = np.array([list(map(float, s.split())) for s in (src / "dart" / f"{k}.txt").read_text().splitlines() if s.startswith("2011 03 1")])
    when = np.array([datetime(*map(int, r[:6]), tzinfo=UTC).timestamp() - ORIGIN.timestamp() for r in rows[(rows[:, 1] == 3) & (rows[:, 2] >= 10) & (rows[:, 2] <= 12)]])
    level = rows[(rows[:, 1] == 3) & (rows[:, 2] >= 10) & (rows[:, 2] <= 12)][:, 7]
    ok = level < 9000
    when, level = when[ok], level[ok]
    order = np.argsort(when, kind="stable")
    when, level = when[order], level[order]
    # Remove the tide: harmonics fitted to the quiet hours before the earthquake and the day after.
    calm = (np.abs(when) < 26 * 3600) & ((when < -600) | (when > 14 * 3600))
    hours = lambda t: np.column_stack([np.ones_like(t), t / 86400] + [g(2 * np.pi * t / 3600 / p) for p in (12.4206, 12.0, 23.9345, 25.8193) for g in (np.sin, np.cos)])
    fit = np.linalg.lstsq(hours(when[calm]), level[calm], rcond=None)[0]
    left = level - hours(when) @ fit
    span = (when > -1800) & (when < HOURS * 3600)
    model = np.array(series[k])
    report[k] = {"seen": np.column_stack([when[span], left[span]]).round(3).tolist(), "model": model.round(3).tolist()}
    # The seafloor under a buoy shakes first, so the search starts once the tsunami can be there.
    first = model[np.argmax(model[:, 1] > 0.25 * model[:, 1].max()), 0]
    w = (when > first - 900) & (when < first + 3600)
    a, b = when[w][left[w].argmax()], model[model[:, 1].argmax(), 0]
    crests[k] = [round(float(left[w].max()), 2), round(float(a / 60), 1), round(float(model[:, 1].max()), 2), round(float(b / 60), 1)]
    print(k, "crest seen", left[w].max().round(2), "m at", round(a / 60, 1), "min; model", model[:, 1].max().round(2), "m at", round(b / 60, 1), "min; samples", int(w.sum()))
(src / "dart_check.json").write_text(json.dumps(report))
np.savez_compressed(src / "tsunami.npz", frames=np.array(frames), peak=peak.astype(np.float16), total=total)

# ---------------------------------------------------------------- frames for the page
TOP = 12.0  # m
minutes = np.arange(0, FRAMES / 2)
lines = {}
for k, (lo, la) in buoys.items():
    seen, model = (np.array(report[k][key]) for key in ("seen", "model"))
    away = KM * np.hypot((lo - 142.373) * np.cos(np.radians((la + 38.297) / 2)), la - 38.297)
    # One value a minute from the model. The buoy keeps its own times, from the start on.
    use = (seen[:, 0] >= 0) & (seen[:, 0] <= minutes[-1] * 60)
    lines[k] = {"lon": lo, "lat": la, "km": round(away), "crest": crests[k], "seen": [[round(t / 60, 2), round(v, 2)] for t, v in seen[use]], "model": np.interp(minutes * 60, model[:, 0], model[:, 1]).round(2).tolist()}
page = {"cols": VC, "rows": VR, "frames": FRAMES, "step": FRAME, "across": 14, "down": 8, "top": TOP, "up": round(float(total.max()), 2), "drop": round(float(total.min()), 2), "buoys": lines}
(out / "tsunami.json").write_text(json.dumps(page, separators=(",", ":")) + "\n", newline="\n")
F = np.array(frames)
code = np.clip(127.5 + 127 * np.sign(F) * np.sqrt(np.minimum(np.abs(F), TOP) / TOP), 0, 255).round().astype(np.uint8)
for part in range(2):
    sheet = np.full((8 * VR, 14 * VC), 128, np.uint8)
    for m, img in enumerate(code[part * 112 : part * 112 + 112]):
        r, c = divmod(m, 14)
        sheet[r * VR : r * VR + VR, c * VC : c * VC + VC] = img
    name = out / f"tsunami-{part + 1}.webp"
    Image.fromarray(sheet).save(name, quality=90, method=6)
    print(name.name, sheet.shape, name.stat().st_size)
print("frames", len(F), "every", FRAME, "s; crest by half hour", [float(F[k].max().round(2)) for k in (4, 20, 60, 120, 180, 223)])
