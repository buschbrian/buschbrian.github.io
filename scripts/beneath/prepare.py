"""Build the earthquake and Slab2 depth files for a Beneath map.

Usage: python prepare.py PLACE DATA_DIR SLAB2_DIR
PLACE is the folder of the page, such as projects/beneath-eastern-indonesia. Its region.mjs has the
window and the slabs, and the output goes there.
DATA_DIR holds usgs/<year>.geojson. SLAB2_DIR is the unpacked Slab2 release.
Run prepare_layers.py afterward for the relief, plates, volcanoes and rupture.
"""
import json
import sys
from pathlib import Path

import numpy as np

from window import Frame

out, src, slab2 = (Path(a) for a in sys.argv[1:4])
region = json.loads((out / "region.mjs").read_text(encoding="utf-8").split("export default", 1)[1])
W, E, S, N = (float(v) for v in region["window"])
frame = Frame(region)
LEAST = region.get("least", 4.5)

# Earthquakes, from M 4.5 unless region.mjs says otherwise
rows, ids, kinds, skipped, below, outside = [], [], [], [], [], 0
kind_codes = ["mb", "mww", "mwc", "mwr", "mwb", "ms", "mw", "m", "ml", "md"]
for year in range(*region["years"]):
    data = json.loads((src / "usgs" / f"{year}.geojson").read_text(encoding="utf-8"))
    assert data["metadata"]["count"] == len(data["features"]) < 20000
    for f in data["features"]:
        p = f["properties"]
        lon, lat, depth = f["geometry"]["coordinates"]
        lon, lat = frame.to(lon, lat)
        # The query is a box of degrees. In a projection it is larger than the window.
        if frame.projected and not frame.holds(lon, lat):
            outside += 1
            continue
        if p["status"].lower() != "reviewed":
            skipped.append((f["id"], p["status"]))
            continue
        # The search also finds an event by a magnitude that USGS no longer prefers.
        if p["mag"] < LEAST:
            below.append((f["id"], p["mag"]))
            continue
        assert frame.holds(lon, lat)
        assert p["type"] == "earthquake"
        rows.append((lon, lat, max(depth, 0.0), p["mag"], p["time"] / 1000 - 946684800))
        ids.append(f["id"])
        kinds.append(kind_codes.index(p["magType"].lower().split("_")[0]))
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


def regrid(a):
    """A Slab2 grid at the nodes of the projected map, every 0.1 of its numbers. No value where a corner has none."""
    lon, lat = np.round(a[:, 0] * 20).astype(int), np.round(a[:, 1] * 20).astype(int)
    i0, j0 = lon.min(), lat.min()
    g = np.full((lat.max() - j0 + 1, lon.max() - i0 + 1), np.nan)
    g[lat - j0, lon - i0] = a[:, 2]
    u, v = np.meshgrid(np.arange(round(W * 10), round(E * 10) + 1) / 10, np.arange(round(S * 10), round(N * 10) + 1) / 10)
    x, y = frame.back(u, v)
    x, y = (np.where(x < 0, x + 360, x) * 20 - i0), y * 20 - j0
    ok = (x >= 0) & (y >= 0) & (x < g.shape[1] - 1) & (y < g.shape[0] - 1)
    i, j = np.where(ok, x, 0).astype(int), np.where(ok, y, 0).astype(int)
    p, q = x - i, y - j
    z = (g[j, i] * (1 - p) + g[j, i + 1] * p) * (1 - q) + (g[j + 1, i] * (1 - p) + g[j + 1, i + 1] * p) * q
    return np.column_stack([u.ravel(), v.ravel(), np.where(ok, z, np.nan).ravel()])


# Slab2 depth grids, resampled to 0.1 degrees
slabs = {}
blob = bytearray()
for key in [k for plate in region["plates"] for k in plate["slabs"]]:
    path = next(slab2.rglob(f"{key}_slab2_dep_*.xyz"))
    a = np.genfromtxt(path, delimiter=",")
    if frame.projected:
        # The nodes of the map lie between those of Slab2, which are 0.05 degrees apart.
        a = regrid(a)
    else:
        a[:, 0] = frame.turn(a[:, 0])
    tenth = (np.abs(a[:, 0] * 10 - np.round(a[:, 0] * 10)) < 1e-3) & (np.abs(a[:, 1] * 10 - np.round(a[:, 1] * 10)) < 1e-3)
    a = a[tenth & (a[:, 0] >= W) & (a[:, 0] <= E) & (a[:, 1] >= S) & (a[:, 1] <= N) & np.isfinite(a[:, 2])]
    assert -a[:, 2].min() < region["floor"]
    i = np.round(a[:, 0] * 10).astype(int)
    j = np.round(a[:, 1] * 10).astype(int)
    i0, j0 = i.min(), j.min()
    grid = np.full((j.max() - j0 + 1, i.max() - i0 + 1), -32768, dtype="<i2")
    grid[j - j0, i - i0] = np.round(-a[:, 2] * 10)
    slabs[key] = dict(lon0=i0 / 10, lat0=j0 / 10, cols=grid.shape[1], rows=grid.shape[0], offset=len(blob))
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
print("left out, not reviewed", skipped if len(skipped) < 40 else len(skipped))
if below:
    print("left out, below the smallest magnitude", below)
if frame.projected:
    print("outside the window", outside)
print(n, "events;", int(deep.sum()), "at 300 km or deeper")
print({k: (v["cols"], v["rows"]) for k, v in slabs.items()})
