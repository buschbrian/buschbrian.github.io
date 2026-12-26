"""routes.json (3D scene) and day-13-routes.json (2D map): the likely drive from each town to each visitor center.
The minutes modeled here only choose the road and are compared with the posted rings. They are never written out.
Usage: python -I run.py routes <work folder>"""
import csv
import json
import pickle
import re

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from shapely.geometry import LineString

from common import ASSETS, DATA, PARKS, REPO, to_explorer, to_flat, work_folder, write_json

TOLERANCE = 50  # meters
MPH = {"motorway": 72, "trunk": 60, "primary": 54, "secondary": 46, "tertiary": 36, "unclassified": 25,
       "residential": 20, "living_street": 10, "service": 12, "track": 8}
PAVED = re.compile(r"paved|asphalt|concrete|chipseal|paving_stones|bricks")
CLOSED = {"no", "private", "agricultural", "forestry", "delivery", "customers", "permit", "official"}


def speed(tags):
    """Miles an hour, or 0 where a visitor cannot drive all year."""
    kind = tags["highway"]
    if tags.get("motor_vehicle", tags.get("access")) in CLOSED:
        return 0
    if tags.get("seasonal", "no") != "no" or tags.get("winter_service") == "no" or tags.get("4wd_only") == "yes":
        return 0
    if any(re.search(r"\bno\b", tags.get(k, "")) for k in ("access:conditional", "motor_vehicle:conditional")):
        return 0
    base = kind.removesuffix("_link")
    mph = MPH[base]
    posted = re.fullmatch(r"(\d+) mph", tags.get("maxspeed", ""))
    if kind.endswith("_link"):
        mph = 35
    elif posted:
        mph = int(posted[1]) * (.95 if base == "motorway" else .97 if int(posted[1]) >= 50 else .85)
    surface = tags.get("surface")
    if (surface and not PAVED.match(surface)) or (surface is None and base in ("unclassified", "track")):
        mph = min(mph, 15)
    return mph


with open(work_folder() / "roads.pickle", "rb") as f:
    roads = pickle.load(f)
index, lonlat = {}, []
tail, head, minutes, info = [], [], [], []
start_ok = set()
shut = []
for way, (tags, nodes) in roads["ways"].items():
    mph = speed(tags)
    if not mph:
        shut.append((way, tags))
        continue
    ids = []
    for ref, lon, lat in nodes:
        if ref not in index:
            index[ref] = len(lonlat)
            lonlat.append((lon, lat))
        ids.append(index[ref])
    one = tags.get("oneway", "yes" if tags.get("junction") in ("roundabout", "circular") or tags["highway"] == "motorway" else "no")
    if tags["highway"] in ("primary", "secondary", "tertiary", "residential", "unclassified"):
        start_ok.update(ids)
    xy = np.radians([(lon, lat) for _, lon, lat in nodes])
    step = np.hypot(np.diff(xy[:, 0]) * np.cos(xy[:-1, 1]), np.diff(xy[:, 1])) * 6371.0 / 1.609344 / mph * 60
    for i, (a, b) in enumerate(zip(ids, ids[1:])):
        if nodes[i][0] in roads["blocked"] or nodes[i + 1][0] in roads["blocked"]:
            continue
        for u, v, open_ in ((a, b, one != "-1"), (b, a, one not in ("yes", "1", "true"))):
            if open_:
                tail.append(u); head.append(v); minutes.append(step[i]); info.append(way)

lonlat = np.array(lonlat)
xy = np.column_stack(to_explorer(lonlat[:, 0], lonlat[:, 1]))
n = len(xy)
tail, head, minutes, info = np.array(tail), np.array(head), np.maximum(np.array(minutes), 1e-6), np.array(info)
order = np.lexsort((minutes, tail, head))
tail, head, minutes, info = (a[order] for a in (tail, head, minutes, info))
first = np.r_[True, (np.diff(tail) != 0) | (np.diff(head) != 0)]
tail, head, minutes, info = (a[first] for a in (tail, head, minutes, info))
way_of = dict(zip(zip(tail.tolist(), head.tolist()), info.tolist()))
print(f"{n:,} nodes, {len(tail):,} edges, {len(shut):,} closed ways, {len(roads['blocked']):,} closed gates")
backward = csr_matrix((minutes, (head, tail)), shape=(n, n))

centers = {f["properties"]["park"]: f["geometry"]["coordinates"]
           for f in json.loads((REPO / "assets/data/day-13-origins.geojson").read_text())["features"]}
towns = json.loads((ASSETS / "day-13-towns.json").read_text())
# Start only from roads that are part of the main network.
everywhere = cKDTree(xy)
reach = dijkstra(backward, indices=[everywhere.query(to_explorer(*centers["Zion"]), 40)[1][0]])[0]
main = np.flatnonzero(np.isfinite(reach))
goals = []
for park in PARKS:
    away, i = cKDTree(xy[main]).query(to_explorer(*centers[park]))
    goals.append(main[i])
    print(f"{park}: the road ends {away:.0f} m from the visitor center")
time, toward = dijkstra(backward, indices=goals, return_predecessors=True)
ok = np.array(sorted(start_ok.intersection(np.flatnonzero(np.isfinite(time).all(0)).tolist())))
starts = [ok[i] for i in cKDTree(xy[ok]).query(np.column_stack(to_explorer([t[2] for t in towns], [t[1] for t in towns])))[1]]

paths, report = [], []
for t, (name, lat, lon, people, posted) in enumerate(towns):
    paths.append([])
    for k, park in enumerate(PARKS):
        path = [starts[t]]
        while path[-1] != goals[k]:
            path.append(toward[k, path[-1]])
        paths[-1].append(path)
        modeled = time[k, starts[t]]
        miles, rough, names = 0, 0, []
        for a, b in zip(path, path[1:]):
            tags = roads["ways"][way_of[a, b]][0]
            d = np.hypot(*(xy[a] - xy[b])) / 1609.344
            miles += d
            if tags.get("surface") and not PAVED.match(tags["surface"]) or "surface" not in tags and tags["highway"] in ("unclassified", "track"):
                rough += d
            label = tags.get("ref") or tags.get("name") or tags["highway"]
            if not names or names[-1][0] != label:
                names.append([label, 0])
            names[-1][1] += d
        report.append([name, park, posted[k], round(modeled, 1), round(miles, 1), round(rough, 1),
                       " > ".join(f"{a} {b:.0f}" for a, b in names if b > 2)])
with open(work_folder() / "compare.csv", "w", newline="") as f:
    csv.writer(f).writerows([["town", "park", "posted", "modeled", "miles", "unpaved", "roads"], *report])
gap = np.array([r[3] - (r[2] - 7.5) for r in report if r[2]])
print(f"{len(gap)} pairs with a posted ring: modeled minus the middle of the ring: median {np.median(gap):.1f}, "
      f"10th to 90th percentile {np.percentile(gap, 10):.1f} to {np.percentile(gap, 90):.1f}, worst {gap.min():.1f} and {gap.max():.1f} minutes")
over = [r[3] for r in report if not r[2]]
print(f"{len(over)} pairs over 5 hours: shortest modeled {min(over):.0f} minutes")

# Cut the paths where they part or meet, so every stretch of road is stored once.
links = {}
ends = set()
for town in paths:
    for path in town:
        ends.update((path[0], path[-1]))
        for a, b in zip(path, path[1:]):
            links.setdefault(a, set()).add(b)
            links.setdefault(b, set()).add(a)
joint = ends | {i for i, near in links.items() if len(near) != 2}
number, segments, routes = {}, [], []
for town in paths:
    routes.append([])
    for path in town:
        ids, piece = [], [path[0]]
        for node in path[1:]:
            piece.append(node)
            if node in joint:
                key = tuple(piece)
                if key in number:
                    ids.append(number[key])
                elif key[::-1] in number:
                    ids.append(~number[key[::-1]])
                else:
                    number[key] = len(segments)
                    ids.append(len(segments))
                    segments.append(key)
                piece = [node]
        routes[-1].append(ids)

lines = []
for s in segments:
    line = LineString(xy[list(s)]).simplify(TOLERANCE)
    lookup = {tuple(xy[i]): i for i in s}
    lines.append([lookup[p] for p in line.coords])


def out(path, project, scale, digits):
    x, y = project(lonlat[:, 0], lonlat[:, 1])
    place = lambda a, b: (np.round(np.column_stack([a, b]) / scale, digits)).astype(float if digits else int)
    where = place(x, y)
    home = place(*project([t[2] for t in towns], [t[1] for t in towns])).tolist()
    write_json(path, {
        "towns": [{"name": t[0], "x": p[0], "y": p[1], "people": t[3], "times": t[4]} for t, p in zip(towns, home)],
        "segments": [where[i].ravel().tolist() for i in lines],
        "routes": routes,
    })


print(f"{len(lines)} segments, {sum(map(len, lines)):,} points")
out(DATA / "routes.json", to_explorer, 1000, 2)
out(ASSETS / "day-13-routes.json", to_flat, 1, 0)
