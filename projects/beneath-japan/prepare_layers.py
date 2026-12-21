"""Build the relief, plate, volcano, focal mechanism and rupture layers for Beneath Japan.

Usage: python prepare_layers.py DATA_DIR
Needs numpy, scipy, pillow and contourpy. Run prepare.py first: this script reads
quakes.bin, scene.json and slab.bin and does not change them.

DATA_DIR holds:
  gmrt/gmrt.asc               GMRT GridServer, 127.9-147.1 E, 28.9-46.1 N, esriascii, mresolution=600
  slab2/Slab2Distribute_Mar2018/*_slab2_thk_*.xyz   Slab2 thickness grids (kur, izu, ryu)
  gvp/volcanoes.json          Smithsonian GVP Holocene volcanoes, WFS GeoJSON
  pb2002/boundaries.json, pb2002/plates.json        Bird (2003) as GeoJSON
  mt/<event id>.json          USGS event detail, one file for each event of M 6 and above
  ffm/FFM.geojson             USGS finite fault model of the 2011 Tohoku earthquake (usp000hvnu)
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent
W, E, S, N = 128.0, 147.0, 29.0, 46.0
KM = 111.195
EAST = KM * np.cos(np.radians(37.5))
scene = json.loads((out / "scene.json").read_text())
layers = {"window": [W, E, S, N]}


def ramp(values, stops):
    """Interpolate a color ramp in linear light. Stops are (value, "#rrggbb")."""
    at = [s[0] for s in stops]
    rgb = np.array([[int(s[1][i:i + 2], 16) / 255 for i in (1, 3, 5)] for s in stops]) ** 2.2
    return np.stack([np.interp(values, at, rgb[:, k]) for k in range(3)], -1).astype(np.float32)


# ---------------------------------------------------------------- relief
with open(src / "gmrt" / "gmrt.asc") as fh:
    head = dict(next(fh).split() for _ in range(6))
    raw = np.fromstring(fh.read(), dtype=np.float32, sep=" ")
ncols, nrows, cell = int(head["ncols"]), int(head["nrows"]), float(head["cellsize"])
raw = raw.reshape(nrows, ncols)
assert (raw > -12000).all() and (raw < 5000).all()
# A few seafloor cells are spikes from single soundings.
middle = ndi.median_filter(raw, 7)
spikes = (np.abs(raw - middle) > 450) & (raw < 0) & (middle < 0) & (ndi.uniform_filter((np.abs(raw - middle) > 450).astype(np.float32), 15) < 0.12)
raw = np.where(ndi.binary_dilation(spikes, iterations=2) & (middle < 0), middle, raw)
print("spikes", int(spikes.sum()))
x0 = float(head["xllcorner"]) + cell / 2
y0 = float(head["yllcorner"]) + cell * (nrows - 0.5)


def sample(cols, rows, blur):
    """Heights in meters on an even grid over the window, first row in the north, edges on the window."""
    lon = np.linspace(W, E, cols)
    lat = np.linspace(N, S, rows)
    g = ndi.gaussian_filter(raw, blur) if blur else raw
    jj, ii = np.meshgrid((y0 - lat) / cell, (lon - x0) / cell, indexing="ij")
    return ndi.map_coordinates(g, [jj, ii], order=1, mode="nearest").astype(np.float32)


GC, GR = 700, 788
grid = sample(GC, GR, 2.0)
(out / "terrain.bin").write_bytes(np.round(grid).astype("<i2").tobytes())
layers["terrain"] = {"cols": GC, "rows": GR}

# Light is baked into the texture. The sun is fixed to the map, so the shading is the same from
# every camera, and the page does no lighting work for 8.8 million cells.
TC, TR = 2800, 3154
PX = (E - W) * EAST / TC
z = sample(TC, TR, 0.6) / 1000
EX = 5.0


def lambert(h, az, alt):
    gy, gx = np.gradient(h * EX, PX)
    a, t = np.radians(az), np.radians(alt)
    lx, ly, lz = np.sin(a) * np.cos(t), np.cos(a) * np.cos(t), np.sin(t)
    # Rows run south, so the north component of the normal is +gy.
    return (-gx * lx + gy * ly + lz) / np.sqrt(gx ** 2 + gy ** 2 + 1)


def horizon(h, az, reach):
    """Tangent of the angle to the skyline in one direction."""
    a = np.radians(az)
    best = np.zeros_like(h)
    for d in reach:
        dx, dy = int(round(np.sin(a) * d)), int(round(-np.cos(a) * d))
        if dx == 0 and dy == 0:
            continue
        moved = ndi.shift(h, (-dy, -dx), order=0, mode="nearest")
        np.maximum(best, (moved - h) * EX / (np.hypot(dx, dy) * PX), out=best)
    return best


# Mixing the detail with two smoothed surfaces keeps the large landforms readable from far away.
shade = np.zeros_like(z)
for sigma, weight in ((0, 0.46), (3, 0.32), (11, 0.22)):
    h = ndi.gaussian_filter(z, sigma) if sigma else z
    shade += weight * (0.72 * lambert(h, 315, 42) + 0.16 * lambert(h, 270, 50) + 0.12 * lambert(h, 0, 50))
reach = [1, 2, 3, 5, 8, 12, 18, 27, 40, 60]
sky = np.zeros_like(z)
for az in range(0, 360, 30):
    t = horizon(z, az, reach)
    sky += 1 - t / np.sqrt(1 + t * t)
sky /= 12
sun = np.zeros_like(z)
for az in (303, 315, 327):
    t = horizon(z, az, list(range(1, 12)) + list(range(12, 90, 3)))
    sun += np.clip((np.tan(np.radians(46)) - t) / 0.55, 0, 1)
sun = ndi.gaussian_filter(sun / 3, 0.8)

land = ramp(z * 1000, [(0, "#99a088"), (150, "#a8a88e"), (500, "#b9ae92"), (1000, "#c6b79c"), (1700, "#d8ccb8"), (2600, "#f0ebe3"), (3700, "#ffffff")])
sea = ramp(-z * 1000, [(0, "#73a5ab"), (120, "#5592a3"), (500, "#3d7893"), (1500, "#2f6488"), (3000, "#234d72"), (4500, "#1a3c5f"), (6000, "#142f4f"), (7500, "#0d2140"), (9500, "#071430")])
wet = np.clip(0.5 - z * 1000 / 12, 0, 1)[..., None]
albedo = land * (1 - wet) + sea * wet
direct = np.clip(shade, 0, 1) * (0.35 + 0.65 * sun)
warm, cool = np.array([1.0, 0.95, 0.86], np.float32), np.array([0.62, 0.76, 1.0], np.float32)
lit = albedo * (1.42 * direct[..., None] * warm + 0.52 * (sky ** 1.6)[..., None] * cool)
rgb = np.clip(lit, 0, 1) ** (1 / 2.2)
image = Image.fromarray((rgb * 255 + 0.5).astype(np.uint8))
image.save(out / "relief.webp", quality=90, method=6)
image.resize((TC // 2, TR // 2), Image.LANCZOS).save(out / "relief-small.webp", quality=82, method=6)
print("relief", image.size, (out / "relief.webp").stat().st_size, (out / "relief-small.webp").stat().st_size)

# ---------------------------------------------------------------- coastline
from contourpy import contour_generator


def simplify(line, tolerance):
    """Douglas-Peucker, in km."""
    keep = np.zeros(len(line), bool)
    keep[[0, -1]] = True
    stack = [(0, len(line) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        p, q, mid = line[a], line[b], line[a + 1:b]
        d = q - p
        size = np.hypot(*d)
        off = np.abs(d[0] * (mid[:, 1] - p[1]) - d[1] * (mid[:, 0] - p[0])) / size if size > 1e-9 else np.hypot(*(mid - p).T)
        k = int(off.argmax())
        if off[k] > tolerance:
            keep[a + 1 + k] = True
            stack += [(a, a + 1 + k), (a + 1 + k, b)]
    return line[keep]


coast = []
for line in contour_generator(np.linspace(0, (E - W) * EAST, GC), np.linspace(0, (N - S) * KM, GR), ndi.gaussian_filter(grid, 0.7)).lines(0):
    if np.hypot(*np.diff(line, axis=0).T).sum() < 45:
        continue
    line = simplify(line, 1.2)
    coast.append(np.round(np.stack([W + line[:, 0] / EAST, N - line[:, 1] / KM], -1), 3).ravel().tolist())
layers["coast"] = coast
print("coast lines", len(coast), "points", sum(len(c) // 2 for c in coast))

# ---------------------------------------------------------------- plates
PC, PR = 191, 171  # 0.1 degree, first row in the south
glon, glat = np.meshgrid(np.linspace(W, E, PC), np.linspace(S, N, PR))
slab_bytes = (out / "slab.bin").read_bytes()
floor = -ndi.map_coordinates(ndi.gaussian_filter(grid, 4), [(N - glat) / (N - S) * (GR - 1), (glon - W) / (E - W) * (GC - 1)], order=1) / 1000


def slab_depth(key):
    s = scene["slabs"][key]
    g = np.frombuffer(slab_bytes, "<i2", s["cols"] * s["rows"], s["offset"]).reshape(s["rows"], s["cols"])
    full = np.full((PR, PC), np.nan)
    i, j = round((s["lon0"] - W) * 10), round((s["lat0"] - S) * 10)
    rows, cols = min(s["rows"], PR - j), min(s["cols"], PC - i)
    full[j:j + rows, i:i + cols] = np.where(g == -32768, np.nan, g / 10)[:rows, :cols]
    return full


def slab_thickness(key):
    path = next((src / "slab2").rglob(f"{key}_slab2_thk_*.xyz"))
    full = np.full((PR, PC), np.nan)
    data = np.genfromtxt(path, delimiter=",")
    lon = np.where(data[:, 0] > 180, data[:, 0] - 360, data[:, 0])
    i, j = (lon - W) * 10, (data[:, 1] - S) * 10
    ok = (np.abs(i - np.round(i)) < 0.01) & (np.abs(j - np.round(j)) < 0.01) & (i > -0.5) & (i < PC - 0.5) & (j > -0.5) & (j < PR - 0.5) & np.isfinite(data[:, 2])
    full[np.round(j[ok]).astype(int), np.round(i[ok]).astype(int)] = data[ok, 2]
    return full


def plate_polygon(code):
    k = 8
    mask = Image.new("L", (PC * k, PR * k))
    draw = ImageDraw.Draw(mask)
    for f in json.loads((src / "pb2002" / "plates.json").read_text())["features"]:
        if f["properties"]["Code"] != code:
            continue
        geometry = f["geometry"]
        for poly in [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]:
            draw.polygon([((x - W) * 10 * k + k / 2, (y - S) * 10 * k + k / 2) for x, y in poly[0]], fill=255)
    return np.asarray(mask.resize((PC, PR), Image.BOX)) > 127


def fill(values, known, rounds=400):
    """Spread known values into unknown cells: nearest value first, then relax to a smooth surface."""
    near = ndi.distance_transform_edt(~known, return_distances=False, return_indices=True)
    v = values[tuple(near)]
    for _ in range(rounds):
        v = np.where(known, values, ndi.uniform_filter(v, 3, mode="nearest"))
    return v


plates, blob = {}, b""
for name, keys, code, limit in (("pacific", ("kur", "izu"), "PA", 99), ("philippine", ("ryu",), "PS", 26)):
    top, thick = np.full((PR, PC), np.nan), np.full((PR, PC), np.nan)
    for key in keys:
        d, t = slab_depth(key), slab_thickness(key)
        both = np.isfinite(top) & np.isfinite(d)
        if both.any():
            print(name, "overlap cells", both.sum(), "median mismatch km", round(float(np.median(np.abs(top - d)[both])), 1))
        top = np.where(np.isfinite(top), top, d)
        thick = np.where(np.isfinite(thick), thick, t)
    modeled = np.isfinite(top)
    # Two Slab2 grids meet near 35 N. Smooth only the cells at that seam.
    if len(keys) > 1:
        soft = ndi.gaussian_filter(fill(np.nan_to_num(top), modeled, 40), 2.2)
        seam = np.clip(1 - np.abs(glat - 35) / 0.6, 0, 1)
        top = np.where(modeled, top * (1 - seam) + soft * seam, np.nan)
    away = ndi.distance_transform_edt(~modeled)
    ocean = plate_polygon(code) & ~modeled & (away <= limit)
    # East of the trench the plate is the seafloor, so the drawn body starts there.
    known = modeled | (ocean & (away > 3))
    base = np.where(modeled, np.nan_to_num(top), floor)
    body = ndi.binary_closing(np.pad(modeled | ocean, 8, mode="edge"), iterations=6)[8:-8, 8:-8] | modeled | ocean
    top_all = fill(base, known)
    thick_all = ndi.gaussian_filter(fill(np.nan_to_num(thick), np.isfinite(thick), 200), 1.5)
    gy, gx = np.gradient(ndi.gaussian_filter(top_all, 1.5), 0.1 * KM, 0.1 * EAST)
    bottom = top_all + thick_all * np.minimum(np.sqrt(1 + gx ** 2 + gy ** 2), 2.0)
    cover = ndi.gaussian_filter(body.astype(float), 1.0, mode="nearest")
    sure = np.clip(1 - away / limit, 0, 1) if limit < 99 else np.where(modeled, 1.0, 0.0)
    sure = ndi.gaussian_filter(sure, 1.2)
    edge = []
    for line in contour_generator(np.linspace(W, E, PC), np.linspace(S, N, PR), np.pad(cover[1:-1, 1:-1], 1)).lines(0.5):
        if len(line) > 40:
            edge.append([round(float(v), 3) for p in line for v in p])
    plates[name] = {"offset": len(blob), "edges": edge, "thickness": [round(float(np.nanpercentile(thick, q))) for q in (5, 50, 95)]}
    blob += np.round(top_all * 10).astype("<i2").tobytes() + np.round(bottom * 10).astype("<i2").tobytes()
    blob += np.round(cover * 255).astype("u1").tobytes() + np.round(sure * 255).astype("u1").tobytes()
    if len(blob) % 2:
        blob += b"\0"
    print(name, "cells", int(modeled.sum()), "ocean", int(ocean.sum()), "deepest", float(np.nanmax(top)), "thickness", plates[name]["thickness"], "edges", [len(e) // 2 for e in edge])
(out / "plates.bin").write_bytes(blob)
layers["plates"] = {"cols": PC, "rows": PR, **plates}

# ---------------------------------------------------------------- plate boundaries
lines = []
for f in json.loads((src / "pb2002" / "boundaries.json").read_text())["features"]:
    pts = np.array(f["geometry"]["coordinates"], float)
    dense = [pts[:1]]
    for a, b in zip(pts[:-1], pts[1:]):
        k = max(1, int(np.hypot((b - a)[0] * EAST, (b - a)[1] * KM) // 5))
        dense.append(a + (b - a) * np.linspace(0, 1, k + 1)[1:, None])
    pts = np.concatenate(dense)
    inside = (pts[:, 0] >= W) & (pts[:, 0] <= E) & (pts[:, 1] >= S) & (pts[:, 1] <= N)
    run = []
    for p, ok in zip(pts, inside):
        if ok:
            run.append(p)
        elif run:
            lines.append({"sub": f["properties"]["Type"] == "subduction", "line": np.round(run, 3).ravel().tolist()})
            run = []
    if run:
        lines.append({"sub": f["properties"]["Type"] == "subduction", "line": np.round(run, 3).ravel().tolist()})
layers["boundaries"] = [x for x in lines if len(x["line"]) > 4]

# ---------------------------------------------------------------- volcanoes
raw_slab = {k: slab_depth(k) for k in ("kur", "izu", "ryu")}


def under(key, lon, lat):
    i, j = (lon - W) * 10, (lat - S) * 10
    a, b = int(i), int(j)
    v = raw_slab[key][b:b + 2, a:a + 2]
    if v.shape != (2, 2) or np.isnan(v).any():
        return None
    fx, fy = i - a, j - b
    return float((v[0, 0] * (1 - fx) + v[0, 1] * fx) * (1 - fy) + (v[1, 0] * (1 - fx) + v[1, 1] * fx) * fy)


arcs = {"Northeast Japan Volcanic Arc": ("kur", "izu"), "Izu Volcanic Arc": ("izu", "kur"), "Kuril Volcanic Arc": ("kur",), "Nankai Volcanic Arc": ("ryu",), "Ryukyu Volcanic Arc": ("ryu",)}
volcanoes = []
for f in json.loads((src / "gvp" / "volcanoes.json").read_text(encoding="utf-8"))["features"]:
    p = f["properties"]
    lon, lat = p["Longitude"], p["Latitude"]
    if not (W <= lon <= E and S <= lat <= N):
        continue
    d = next((v for v in (under(k, lon, lat) for k in arcs.get(p["Subregion"], ())) if v), None)
    volcanoes.append([p["Volcano_Name"], round(lon, 3), round(lat, 3), p["Elevation"], p["Last_Eruption_Year"], None if d is None else round(d), p["Subregion"].replace(" Volcanic Arc", "")])
layers["volcanoes"] = volcanoes
for arc in sorted({v[6] for v in volcanoes}):
    d = [v[5] for v in volcanoes if v[6] == arc and v[5]]
    print("volcanoes", arc, sum(v[6] == arc for v in volcanoes), "over slab", len(d), "depth quartiles", np.percentile(d, [0, 25, 50, 75, 100]).round().tolist() if d else None)

# ---------------------------------------------------------------- focal mechanisms
ids = scene["ids"].split(",")
mags = np.frombuffer((out / "quakes.bin").read_bytes(), "<f4", scene["count"], 12 * scene["count"])
mechanisms, missing = [], 0
for i, event in enumerate(ids):
    if mags[i] < 5.95:
        continue
    products = json.loads((src / "mt" / f"{event}.json").read_text(encoding="utf-8"))["properties"]["products"]
    tensors = [t["properties"] for t in sorted(products.get("moment-tensor", []), key=lambda t: -t["preferredWeight"]) if "tensor-mrr" in t["properties"]]
    if not tensors:
        missing += 1
        continue
    rr, tt, pp, rt, rp, tp = (float(tensors[0]["tensor-" + k]) for k in ("mrr", "mtt", "mpp", "mrt", "mrp", "mtp"))
    # World axes of the page: x east (p), y up (r), z south (t).
    m = np.array([[pp, rp, tp], [rp, rr, rt], [tp, rt, tt]])
    m -= np.eye(3) * np.trace(m) / 3
    w, v = np.linalg.eigh(m)
    m /= np.abs(w).max()
    plunge = np.degrees(np.arcsin(np.abs(v[1])))  # P, B and T axes, in order of eigenvalue
    # Frohlich (1992) limits.
    kind = 0 if plunge[2] >= 50 else 1 if plunge[0] >= 60 else 2 if plunge[1] >= 60 else 3
    mechanisms.append([i, kind] + [round(float(x), 3) for x in (m[0, 0], m[1, 1], m[2, 2], m[0, 1], m[1, 2], m[0, 2])])
layers["mechanisms"] = mechanisms
print("mechanisms", len(mechanisms), "missing", missing, "thrust/normal/strike-slip/other", [sum(m[1] == k for m in mechanisms) for k in range(4)])

# ---------------------------------------------------------------- Tohoku rupture
patches = []
for f in json.loads((src / "ffm" / "FFM.geojson").read_text())["features"]:
    ring = f["geometry"]["coordinates"][0]
    assert len(ring) == 5 and ring[0] == ring[4]
    p = f["properties"]
    patches.append([round(v, 4) for lon, lat, depth in ring[:4] for v in (lon, lat, depth / 1000)] + [round(p["slip"], 2), round(p["trup"], 1), round(p["rise"], 1)])
layers["rupture"] = patches
slip = np.array([p[12] for p in patches])
when = np.array([p[13] for p in patches])
depth = np.array([p[k] for p in patches for k in (2, 5, 8, 11)])
print("rupture patches", len(patches), "max slip", slip.max(), "starts", when.min(), when.max(), "depth", depth.min(), depth.max(), "slip>10 m", int((slip > 10).sum()), "last start with slip>5 m", when[slip > 5].max())

(out / "layers.json").write_text(json.dumps(layers, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
for f in ("terrain.bin", "plates.bin", "layers.json", "relief.webp", "relief-small.webp"):
    print(f, (out / f).stat().st_size)
