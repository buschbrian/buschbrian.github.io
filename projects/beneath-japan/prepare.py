"""Build the earthquake and Slab2 depth files for Beneath Japan.

Usage: python prepare.py DATA_DIR
DATA_DIR holds usgs/<year>.geojson and slab2/.../Slab2_TXT.
Run prepare_layers.py afterward for the relief, plates, volcanoes and rupture.
"""
import json
import sys
from pathlib import Path

import numpy as np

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
    slabs=slabs,
    retrieved=(src / "usgs" / "retrieval_time_utc.txt").read_text().strip(),
)
(out / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))
deep = rows[:, 2] >= 300
print(n, "events;", int(deep.sum()), "at 300 km or deeper")
print({k: (v["cols"], v["rows"]) for k, v in slabs.items()})
