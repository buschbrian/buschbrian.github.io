"""Find the OpenStreetMap ways behind each posted run, and write runs, lifts and peaks in each resort's local metres.

uv run --python 3.13 --with numpy,pyproj,shapely match.py CACHE
Reads CACHE/osm-pistes.json (Overpass, as of 2 November 2026) and CACHE/resorts.json. Writes CACHE/matched.json.
"""
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import LineString, MultiLineString

from posted import load

CACHE = Path(sys.argv[1])
RATING = {"novice": "easy", "easy": "easy", "intermediate": "intermediate", "advanced": "advanced",
          "expert": "expert", "freeride": "expert", "extreme": "expert"}
KEEP = ("piste:grooming", "gladed", "oneway", "piste:oneway", "area", "highway", "tunnel", "bridge")
NEAR = 6  # metres between a posted point and the way it came from
R = 6378137


def frame(resort):
    scale = math.cos(math.radians(resort["lat0"]))
    x0 = R * math.radians(resort["lon0"])
    y0 = R * math.log(math.tan(math.pi / 4 + math.radians(resort["lat0"]) / 2))

    def local(points):
        lon, lat = np.radians(np.asarray(points, float)).T
        return np.column_stack([R * lon - x0, R * np.log(np.tan(np.pi / 4 + lat / 2)) - y0]) * scale
    return local


runs, lifts, _, peaks, degrees = load()
elements = [e for e in json.loads((CACHE / "osm-pistes.json").read_text())["elements"] if e["type"] == "way"]
ways = [e for e in elements if "downhill" in e["tags"].get("piste:type", "")]
cables = [e for e in elements if "aerialway" in e["tags"]]
out, notes = [], Counter()
for resort in json.loads((CACHE / "resorts.json").read_text()):
    slug, local = resort["slug"], frame(resort)

    def shapes(items):
        lines = [LineString(local([(p["lon"], p["lat"]) for p in w["geometry"]])) for w in items]
        near = [k for k, line in enumerate(lines) if line.distance(shapely.Point(0, 0)) < 12000]
        return [items[k] for k in near], [lines[k] for k in near]

    near, lines = shapes(ways)
    tree = shapely.STRtree(lines)
    result = {**resort, "runs": [], "lifts": [], "peaks": []}
    for index, run in enumerate(runs):
        if run["slug"] != slug:
            continue
        posted = MultiLineString([LineString(local(part)) for part in run["parts"]])
        zone = posted.buffer(NEAR)
        found = []
        for k in tree.query(zone):
            tags = near[k]["tags"]
            same = RATING.get(tags.get("piste:difficulty")) == run["rating"]
            if same and lines[k].intersection(zone).length > .9 * lines[k].length:
                found.append(k)
        exact = [k for k in found if near[k]["tags"].get("name") == run["name"]]
        found = exact
        joined = shapely.line_merge(MultiLineString([lines[k] for k in found])) if found else None
        want, got = run["length_ft"] * .3048, sum(lines[k].length for k in found)
        gap = shapely.hausdorff_distance(shapely.segmentize(joined, 10), shapely.segmentize(posted, 10)) if found else None
        ok = bool(found) and bool(abs(got - want) < max(15, .02 * want) and gap < 25)
        notes["matched" if ok else "kept as posted"] += 1
        if not ok:
            print(slug, repr(run["name"]), run["rating"], "want", round(want), "got", round(got), "gap", gap and round(gap), [near[k]["id"] for k in found])
        shape = joined if ok else posted
        tags = {key: sorted({near[k]["tags"][key] for k in found if key in near[k]["tags"]}) for key in KEEP}
        result["runs"].append({
            "index": index, **{key: run[key] for key in ("name", "rating", "length_ft", "drop_ft", "pitch")},
            "matched": ok, "error": [round(got - want, 1), round(gap, 1)] if ok else None, "ways": [near[k]["id"] for k in found] if ok else [],
            "wayLines": [np.round(shapely.get_coordinates(lines[k]), 2).tolist() for k in found] if ok else [],
            "tags": {key: value for key, value in tags.items() if value},
            "parts": [np.round(shapely.get_coordinates(g), 2).tolist() for g in getattr(shape, "geoms", [shape])],
            "postedParts": len(run["parts"]),
        })
    near, lines = shapes(cables)
    for lift in lifts:
        if lift["slug"] != slug:
            continue
        line = LineString(local(lift["line"]))
        hits = [k for k, other in enumerate(lines) if other.hausdorff_distance(line) < 10]
        notes["lift matched" if hits else "lift not matched"] += 1
        result["lifts"].append({"name": lift["name"], "type": lift["type"], "way": near[hits[0]]["id"] if hits else None,
                                "line": np.round(shapely.get_coordinates(lines[hits[0]] if hits else line), 1).tolist()})
    shape = shapely.union_all([LineString(part) for run in result["runs"] for part in run["parts"]])
    for name, x, y, height in peaks:
        # A peak in another part of the state lands far outside this resort.
        spot = local(degrees(slug, [[x, y]]))[0]
        if shape.distance(shapely.Point(spot)) < 1500:
            result["peaks"].append([name, *np.round(spot).astype(int).tolist(), height])
    out.append(result)
    print(slug, len(result["runs"]), "runs", len(result["lifts"]), "lifts", flush=True)

print(dict(notes))
(CACHE / "matched.json").write_text(json.dumps(out))
