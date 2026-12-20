"""Build the Beneath Japan scene files.

Usage: python prepare.py DATA_DIR
DATA_DIR holds usgs/<year>.geojson, etopo/gmrt_med.asc and slab2/.../Slab2_TXT.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent
W, E, S, N = 128.0, 147.0, 29.0, 46.0

# Earthquakes, 2000-2025, M 4.5+
rows, ids, kinds = [], [], []
kind_codes = ["mb", "mww", "mwc", "mwr", "mwb", "ms", "mw", "m"]
for year in range(2000, 2026):
    data = json.loads((src / "usgs" / f"{year}.geojson").read_text())
    assert data["metadata"]["count"] == len(data["features"]) < 20000
    for f in data["features"]:
        p = f["properties"]
        lon, lat, depth = f["geometry"]["coordinates"]
        assert W <= lon <= E and S <= lat <= N and p["mag"] >= 4.5
        assert p["type"] == "earthquake" and p["status"] == "reviewed"
        rows.append((lon, lat, max(depth, 0.0), p["mag"], p["time"] / 1000 - 946684800))
        ids.append(f["id"])
        kinds.append(kind_codes.index(p["magType"].lower()))
order = sorted(range(len(rows)), key=lambda i: rows[i][4])
rows = np.array([rows[i] for i in order])
ids = [ids[i] for i in order]
kinds = np.array([kinds[i] for i in order], dtype=np.uint8)
assert len(set(ids)) == len(ids)
n = len(rows)
quakes = b"".join([
    rows[:, 0].astype("<f4").tobytes(), rows[:, 1].astype("<f4").tobytes(),
    rows[:, 2].astype("<f4").tobytes(), rows[:, 3].astype("<f4").tobytes(),
    rows[:, 4].astype("<u4").tobytes(), kinds.tobytes(),
])
(out / "quakes.bin").write_bytes(quakes)

# GMRT relief, esri ascii, rows north to south
with open(src / "etopo" / "gmrt_med.asc") as fh:
    head = dict(next(fh).split() for _ in range(6))
    z = np.loadtxt(fh, dtype=np.float32)
cols, nrows = int(head["ncols"]), int(head["nrows"])
cell = float(head["cellsize"])
x0, y0 = float(head["xllcorner"]), float(head["yllcorner"])
assert z.shape == (nrows, cols)
lons = x0 + cell * (np.arange(cols) + 0.5)
lats = y0 + cell * (nrows - np.arange(nrows) - 0.5)
keep_c = (lons >= W) & (lons <= E)
keep_r = (lats >= S) & (lats <= N)
z = z[keep_r][:, keep_c]
lons, lats = lons[keep_c], lats[keep_r]
assert np.isfinite(z).all() and z.min() > -11000 and z.max() < 4000

lat_m = np.radians(lats)[:, None]
dy = cell * 111320.0
dx = cell * 111320.0 * np.cos(lat_m)
gy, gx = np.gradient(z)
sx, sy = gx / dx, -gy / dy
exag = np.where(z > 0, 4.0, 6.0)
az, alt = np.radians(315), np.radians(40)
slope = np.arctan(exag * np.hypot(sx, sy))
aspect = np.arctan2(-sx, sy)
shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
shade = np.clip(shade, 0, 1)

def ramp(stops, v):
    xs = [s[0] for s in stops]
    return np.stack([np.interp(v, xs, [s[1][k] for s in stops]) for k in range(3)], -1)

land = ramp([(0, (226, 219, 199)), (500, (214, 204, 180)), (1500, (196, 184, 160)), (3000, (232, 228, 220))], z)
sea = ramp([(-10000, (28, 42, 56)), (-7000, (40, 58, 74)), (-4000, (62, 84, 102)), (-1500, (96, 120, 136)), (-200, (138, 160, 172)), (0, (160, 180, 190))], z)
base = np.where((z > 0)[..., None], land, sea)
light = 0.55 + 0.6 * shade[..., None]
rgb = np.clip(base * light, 0, 255).astype(np.uint8)
Image.fromarray(rgb).save(out / "relief.png")

step = 2
mesh = np.round(z[::step, ::step]).astype("<i2")
(out / "terrain.bin").write_bytes(mesh.tobytes())

# Slab2 depth grids, resampled to 0.1 degrees
slabs = {}
blob = bytearray()
names = {"kur": "Pacific plate (Kuril-Japan)", "izu": "Pacific plate (Izu-Bonin)", "ryu": "Philippine Sea plate (Ryukyu-Nankai)"}
for key in ["kur", "izu", "ryu"]:
    path = next((src / "slab2").rglob(f"{key}_slab2_dep_*.xyz"))
    a = np.genfromtxt(path, delimiter=",")
    a[:, 0] = np.where(a[:, 0] > 180, a[:, 0] - 360, a[:, 0])
    tenth = (np.abs(a[:, 0] * 10 - np.round(a[:, 0] * 10)) < 1e-3) & (np.abs(a[:, 1] * 10 - np.round(a[:, 1] * 10)) < 1e-3)
    a = a[tenth & (a[:, 0] >= W) & (a[:, 0] <= E) & (a[:, 1] >= S) & (a[:, 1] <= N) & np.isfinite(a[:, 2])]
    a = a[-a[:, 2] <= 700]
    i = np.round(a[:, 0] * 10).astype(int)
    j = np.round(a[:, 1] * 10).astype(int)
    i0, j0 = i.min(), j.min()
    grid = np.full((j.max() - j0 + 1, i.max() - i0 + 1), -32768, dtype="<i2")
    grid[j - j0, i - i0] = np.round(-a[:, 2] * 10)
    slabs[key] = dict(name=names[key], lon0=i0 / 10, lat0=j0 / 10, cols=grid.shape[1], rows=grid.shape[0], offset=len(blob))
    blob += grid.tobytes()
(out / "slab.bin").write_bytes(bytes(blob))

scene = dict(
    window=[W, E, S, N],
    count=n,
    ids=",".join(ids),
    kinds=kind_codes,
    terrain=dict(cols=mesh.shape[1], rows=mesh.shape[0], lon0=float(lons[0]), lon1=float(lons[::step][-1]),
                 lat0=float(lats[0]), lat1=float(lats[::step][-1])),
    texture=dict(lon0=float(lons[0]), lon1=float(lons[-1]), lat0=float(lats[0]), lat1=float(lats[-1])),
    slabs=slabs,
    retrieved=(src / "usgs" / "retrieval_time_utc.txt").read_text().strip(),
)
(out / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))
deep = rows[:, 2] >= 300
print(n, "events;", int(deep.sum()), "at 300 km or deeper; terrain", mesh.shape, "; texture", rgb.shape[:2])
print({k: (v["cols"], v["rows"]) for k, v in slabs.items()})
