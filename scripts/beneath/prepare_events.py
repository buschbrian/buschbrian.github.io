"""Pack what USGS publishes about each large earthquake for a Beneath map.

Usage: python prepare_events.py PLACE DATA_DIR
DATA_DIR holds products/<event id>/, with ShakeMap grids, PAGER files and finite fault models from
fetch_events.py. Run it after prepare.py and prepare_layers.py. It reads their files and does not
change them.
"""
import gzip
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi

from window import turner

sys.stdout.reconfigure(encoding="utf-8")
out, src = Path(sys.argv[1]), Path(sys.argv[2]) / "products"
region = json.loads((out / "region.mjs").read_text(encoding="utf-8").split("export default", 1)[1])
W, E, S, N = (float(v) for v in region["window"])
turn = turner(W, E)
STEP = 0.05  # degrees
LEAST = 2.5  # intensities below this are not drawn, so the grids stop there

scene = json.loads((out / "scene.json").read_text())
layers = json.loads((out / "layers.json").read_text(encoding="utf-8"))
index = json.loads((src / "index.json").read_text())
ids, count = scene["ids"].split(","), scene["count"]
raw = (out / "quakes.bin").read_bytes()
depth = np.frombuffer(raw, "<f4", count, 8 * count)
cols, rows = layers["terrain"]["cols"], layers["terrain"]["rows"]
code = np.frombuffer((out / "terrain.bin").read_bytes(), "u1").reshape(2, rows, cols).astype("i4")
code = code[0] << 8 | code[1]
land = ((code >> 1) ^ -(code & 1)).cumsum(0).cumsum(1)  # undoes pack in prepare_layers.py


def height(lo, la):
    y, x = (N - la) / (N - S) * (land.shape[0] - 1), (lo - W) / (E - W) * (land.shape[1] - 1)
    return ndi.map_coordinates(land.astype(np.float32), [y, x], order=1, mode="nearest")


def shaking(event):
    """Intensity grid with rows from south to north, and its first and last longitude and latitude."""
    folder = src / event
    if (folder / "shake.covjson").exists():
        c = json.loads((folder / "shake.covjson").read_text())
        r = c["ranges"]["MMI"]
        assert r["axisNames"] == ["y", "x"]
        x, y = c["domain"]["axes"]["x"], c["domain"]["axes"]["y"]
        grid = np.array([np.nan if v is None else v for v in r["values"]], np.float32).reshape(r["shape"])
        return grid, (x["start"], x["stop"], y["start"], y["stop"])
    text = (folder / "shake.xml").read_text(encoding="utf-8", errors="replace")
    spec = dict(re.findall(r'(\w+)="([^"]*)"', re.search(r"<grid_specification[^>]*>", text)[0]))
    fields = {m[1]: int(m[0]) - 1 for m in re.findall(r'<grid_field index="(\d+)" name="(\w+)"', text)}
    data = np.array(text.split("<grid_data>")[1].split("</grid_data>")[0].split(), np.float32).reshape(-1, len(fields))
    shape = (int(spec["nlat"]), int(spec["nlon"]))
    grid = data[:, fields["MMI"]].reshape(shape)[::-1]  # the file starts in the north
    la = data[:, fields["LAT"]].reshape(shape)
    assert la[0, 0] > la[-1, 0]
    return grid, tuple(float(spec[k]) for k in ("lon_min", "lon_max", "lat_min", "lat_max"))


def exposure(event):
    """People by intensity, 1 to 10, as PAGER estimates it."""
    folder = src / event
    if (folder / "pager_exposures.json").exists():
        e = json.loads((folder / "pager_exposures.json").read_text())["population_exposure"]
        assert e["mmi"] == list(range(1, 11))
        return [int(v) for v in e["aggregated_exposure"]]
    if (folder / "pager_pager.xml").exists():
        root = ET.fromstring((folder / "pager_pager.xml").read_bytes())
        people = [0] * 10
        for x in root.iter("exposure"):
            if x.get("dmin") is None:
                continue
            level = round((float(x.get("dmin")) + float(x.get("dmax"))) / 2)
            people[min(max(level, 1), 10) - 1] += int(x.get("exposure"))
        return people
    return None


def turned(grid, x0, x1, y0, y1):
    """True if the grid fits the coast better upside down, None if it has too little coast to tell.

    Soft ground near the shore shakes harder than the sea floor in a ShakeMap, so the values jump
    along the coastline.
    """
    lo, la = np.meshgrid(np.linspace(x0, x1, grid.shape[1]), np.linspace(y0, y1, grid.shape[0]))
    inside = (lo > W) & (lo < E) & (la > S) & (la < N)
    dry = (height(lo, la) > 0).astype(float)
    if not 0.15 < dry[inside].mean() < 0.85:
        return None
    coast = ndi.gaussian_gradient_magnitude(dry, 0.7)[inside]
    up, down = (np.corrcoef(np.abs(g - ndi.gaussian_filter(g, 2))[inside], coast)[0, 1] for g in (grid, grid[::-1]))
    return down > up


events, blob, turns, offs = {}, bytearray(), [], []
for i, event in enumerate(ids):
    if event not in index:
        continue
    info, item = index[event], {}
    if "shakemap" in info:
        grid, (x0, x1, y0, y1) = shaking(event)
        x0, x1 = turn(x0), turn(x1)
        assert np.isfinite(grid).all() and x0 < x1 and y0 < y1, event
        # The grid values are rounded to 0.1. A light blur takes the steps out of the contours.
        soft = ndi.gaussian_filter(grid, 0.9)
        cols = np.arange(np.ceil(max(x0, W) / STEP - 1e-6), np.floor(min(x1, E) / STEP + 1e-6) + 1) * STEP
        rows = np.arange(np.ceil(max(y0, S) / STEP - 1e-6), np.floor(min(y1, N) / STEP + 1e-6) + 1) * STEP
        lo, la = np.meshgrid(cols, rows)
        v = ndi.map_coordinates(soft, [(la - y0) / (y1 - y0) * (grid.shape[0] - 1), (lo - x0) / (x1 - x0) * (grid.shape[1] - 1)], order=1, mode="nearest")
        turns.append(turned(grid, x0, x1, y0, y1))
        dry = height(lo, la) > 0
        most = info["shakemap"]["maxmmi"]
        item["mmi"] = round(float(most), 1) if most not in (None, "None") else None
        # In two automatic files the published value is far below the grid and the PAGER counts.
        if dry.any() and item["mmi"] and float(v[dry].max()) > item["mmi"] + 1:
            print("published intensity too low", event, item["mmi"], "grid", round(float(v[dry].max()), 1))
            item["mmi"] = round(float(v[dry].max()), 1)
        if dry.any() and item["mmi"]:
            offs.append((round(item["mmi"] - float(v[dry].max()), 2), event))
        keep = np.argwhere(v >= LEAST)
        if len(keep):
            (j0, i0), (j1, i1) = np.maximum(keep.min(0) - 1, 0), keep.max(0) + 2
            v = v[j0:j1, i0:i1]
            # A code stands for 1 + (code + 0.5) / 24. The edges between classes are at x.5, halfway
            # between two codes, so no flat area ever lies exactly on a contour.
            code = np.clip(np.floor((v - 1) * 24), 0, 255).astype("u1")
            item["shake"] = [round(float(cols[i0]), 2), round(float(rows[j0]), 2), code.shape[1], code.shape[0], len(blob)]
            blob += code.tobytes()
        item["shakemap"] = [info["shakemap"]["source"], info["shakemap"]["version"]]
    if "losspager" in info:
        item["people"] = exposure(event)
    if item:
        events[event] = item

print("events", len(events), "with shaking", sum("shake" in e for e in events.values()), "with people", sum(bool(e.get("people")) for e in events.values()))
print("coastline fits as read", turns.count(False), "upside down", turns.count(True), "too little coast", turns.count(None))
offs.sort()
print("USGS land maximum minus ours: median", np.median([o[0] for o in offs]), "ends", offs[:3], offs[-6:])
(out / "shake.bin").write_bytes(bytes(blob))
print("shake.bin", len(blob), "gzip", len(gzip.compress(bytes(blob), 6)))

# ---------------------------------------------------------------- slip on the faults
faults = {}
for event in ids:
    path = src / event / "ffm_FFM.geojson"
    if not path.exists():
        continue
    model = json.loads(path.read_text())
    rows = []
    for f in model["features"]:
        ring, p = f["geometry"]["coordinates"][0], f["properties"]
        assert len(ring) == 5 and ring[0] == ring[4]
        rows.append([round(v, 4) for x, y, z in ring[:4] for v in (turn(x), y, max(z, 0) / 1000)] + [round(p["slip"], 2), round(p["trup"], 1), round(p["rise"], 1)])
    start = model["metadata"]["epicenter"]
    # The "maximum-slip" field of older models holds something else, so take the largest patch.
    slip = np.array([r[12] for r in rows])
    ends = np.array([r[13] + r[14] for r in rows])
    i = ids.index(event)
    faults[event] = {"start": [turn(start["lon"]), start["lat"], start["depth"]], "slip": float(slip.max()), "ends": float(ends[slip > 0.2 * slip.max()].max()), "patches": rows}
    print(event, "patches", len(rows), "slip", slip.max(), "over by", faults[event]["ends"], "model depth", start["depth"], "catalog depth", round(float(depth[i]), 1))
text = json.dumps({"retrieved": (src / "retrieved.txt").read_text(), "step": STEP, "events": events, "faults": faults}, separators=(",", ":"))
(out / "events.json").write_text(text)
print("events.json", len(text), "gzip", len(gzip.compress(text.encode(), 6)))
