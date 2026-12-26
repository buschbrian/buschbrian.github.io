"""Reads the roads out of the OpenStreetMap extracts into roads.pickle in the work folder.
Usage: python -I run.py graph <work folder>"""
import json
import math
import pickle

import osmium

from common import REPO, work_folder


MAIN = {"motorway", "trunk", "primary", "secondary", "tertiary"}
LOCAL = {"unclassified", "residential", "living_street"}
TAGS = ("highway", "ref", "name", "oneway", "junction", "maxspeed", "surface", "access", "motor_vehicle", "seasonal",
        "access:conditional", "motor_vehicle:conditional", "tracktype", "smoothness", "winter_service", "4wd_only")
CLOSED = {"no", "private", "agricultural", "forestry", "delivery", "customers", "permit", "official"}
ALWAYS_SHUT = {"bollard", "block", "jersey_barrier", "log", "debris"}
SERVICE_KM = 3  # service roads count only this close to a visitor center

centers = [f["geometry"]["coordinates"] for f in json.loads((REPO / "assets/data/day-13-origins.geojson").read_text())["features"]]


def near_center(lon, lat):
    return any(math.hypot((lon - a) * 88, (lat - b) * 111) < SERVICE_KM for a, b in centers)


ways, blocked = {}, {}
for path in sorted((work_folder() / "osm").glob("*.osm.*")):
    utah = path.name.startswith("utah")
    before = len(ways)
    reader = osmium.FileProcessor(str(path)).with_locations().with_filter(osmium.filter.KeyFilter("highway", "barrier"))
    for item in reader:
        tags = item.tags
        if item.is_node():
            barrier = tags.get("barrier")
            shut = barrier in ALWAYS_SHUT or tags.get("motor_vehicle", tags.get("access")) in CLOSED
            seasonal = "seasonal" in tags or "access:conditional" in tags or "motor_vehicle:conditional" in tags
            if barrier and (shut or seasonal):
                blocked[item.id] = dict(tags)
        elif item.is_way() and item.id not in ways:
            kind = tags.get("highway")
            base = (kind or "").removesuffix("_link")
            if base not in MAIN and not (utah and (kind in LOCAL or kind in ("service", "track"))):
                continue
            nodes = [(n.ref, n.lon, n.lat) for n in item.nodes if n.location.valid()]
            if len(nodes) < 2 or (kind in ("service", "track") and not near_center(*nodes[0][1:])):
                continue
            ways[item.id] = ({k: tags[k] for k in TAGS if k in tags}, nodes)
    print(f"{path.name}: {len(ways) - before:,} ways", flush=True)

with open(work_folder() / "roads.pickle", "wb") as f:
    pickle.dump({"ways": ways, "blocked": blocked}, f)
