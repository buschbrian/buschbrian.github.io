"""roads.json (3D scene) and day-13-roads-west.json (2D map): interstates and main highways as single lines.
Usage: python -I run.py roads <work folder>"""
import json
import pickle
import re
from collections import defaultdict

import numpy as np
from shapely import STRtree, box, union_all
from shapely.geometry import LineString
from shapely.ops import linemerge, transform

from pyproj import Transformer

from common import ASSETS, DATA, EXPLORER, FLAT, H, W, X0, YTOP, to_explorer, work_folder, write_json

APART = 400  # meters: two lines of one road closer than this are its two directions
STUB = 3000  # meters: shorter leftovers are dropped
SHORTEST = {"interstate": 8, "us": 8, "state": 20}  # km: city streets with a state number drop out
TOLERANCE = 100  # meters

explorer_to_flat = Transformer.from_crs(EXPLORER, FLAT, always_xy=True).transform
grid_box = box(X0 * 1000, (YTOP - H) * 1000, (X0 + W) * 1000, YTOP * 1000)
relief = json.loads((ASSETS / "day-13-relief.json").read_text())
# The relief and the drive times both stop short of Los Angeles.
flat_box = box(-520000, relief["ymin"], relief["xmax"], relief["ymax"])


def identify(tags):
    """The class and the one name of a road, or None. A shared stretch belongs to its most important road."""
    if tags["highway"].endswith("_link"):
        return None
    refs = [r.strip() for r in tags.get("ref", "").replace("Highway ", "").split(";")]
    refs = [r for r in refs if r and not re.search(r"bus|spur|loop|alt|hist|old", r, re.I)]
    interstates = sorted((r for r in refs if re.fullmatch(r"I[ -]?\d+", r)), key=lambda r: int(re.search(r"\d+", r)[0]))
    if interstates and tags["highway"] == "motorway":
        return "interstate", interstates[0].replace("-", " ")
    us = sorted((r for r in refs if re.fullmatch(r"US[ -]?\d+", r)), key=lambda r: int(re.search(r"\d+", r)[0]))
    if us and tags["highway"] != "tertiary":
        return "us", us[0].replace("-", " ")
    if refs and tags["highway"] in ("motorway", "trunk", "primary"):
        return "state", refs[0]
    named = [r for r in refs if re.fullmatch(r"(SR|SH|U|NV|AZ|CO|NM|WY|ID|CA)[ -]?\d+", r)]
    if named and tags["highway"] == "secondary":
        return "state", named[0]
    return None


def single(lines):
    """Joins the pieces of a road and keeps one line where its two directions run side by side."""
    merged = linemerge(lines) if len(lines) > 1 else lines[0]
    chains = sorted(getattr(merged, "geoms", [merged]), key=lambda g: -g.length)
    kept, shapes = [], []
    for chain in chains:
        near = [shapes[i] for i in STRtree(shapes).query(chain)] if shapes else []
        rest = chain.difference(union_all(near)) if near else chain
        pieces = [chain] if rest.length > .6 * chain.length else [p for p in getattr(rest, "geoms", [rest]) if p.length > STUB]
        kept += pieces
        shapes += [p.buffer(APART, cap_style="flat") for p in pieces]
    return kept


def inside(line, frame):
    part = line.intersection(frame)
    return [p for p in getattr(part, "geoms", [part]) if p.length > 500]


roads = defaultdict(list)
with open(work_folder() / "roads.pickle", "rb") as f:
    ways = pickle.load(f)["ways"]
for tags, nodes in ways.values():
    found = identify(tags)
    if found:
        x, y = to_explorer([n[1] for n in nodes], [n[2] for n in nodes])
        roads[found].append(LineString(np.column_stack([x, y])))

scene, flat = {"interstate": [], "highway": []}, []
for (kind, ref), lines in sorted(roads.items()):
    kept = single(lines)
    if sum(g.length for g in kept) < SHORTEST[kind] * 1000:
        continue
    merged = linemerge(kept) if len(kept) > 1 else kept[0]
    kept = [g.simplify(TOLERANCE) for g in getattr(merged, "geoms", [merged])]
    paths = []
    for line in kept:
        for part in inside(line, grid_box):
            scene["interstate" if kind == "interstate" else "highway"].append(np.round(np.array(part.coords) / 1000, 1).ravel().tolist())
        for part in inside(transform(explorer_to_flat, line), flat_box):
            paths.append(np.round(np.array(part.coords)).astype(int).tolist())
    if paths:
        flat.append([kind, ref, paths])

for name, lines in scene.items():
    print(name, len(lines), "lines", sum(len(l) for l in lines) // 2, "points")
write_json(DATA / "roads.json", scene)
write_json(ASSETS / "day-13-roads-west.json", {"geometry": "polyline", "fields": ["cls", "ref"], "rows": flat})
