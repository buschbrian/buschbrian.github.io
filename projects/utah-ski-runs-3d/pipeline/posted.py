"""The runs as posted, from the current Day 21 scene, moved from its map frame to longitude and latitude."""
import gzip
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[3]
EXPLORE = ROOT / "projects/30-day-map-challenge-explorer/assets/explore"
TO_DEGREES = Transformer.from_crs("EPSG:26912", "EPSG:4326", always_xy=True)
COLUMNS = ("slug", "name", "rating", "length_ft", "drop_ft", "pitch")


def load():
    scene = json.loads((EXPLORE / "day21.json").read_text())
    points = np.frombuffer(gzip.decompress((EXPLORE / "day21-runs.bin").read_bytes()), "<f4").reshape(-1, 4)
    patch_of = {slug: patch for patch in scene["patches"] for slug in patch["resorts"]}

    def degrees(slug, xy):
        # Each patch has a fitted affine map from UTM metres to the scene's kilometres; this runs it backwards.
        patch = patch_of[slug]
        matrix = np.array(patch["affine"], float)
        east, north = np.linalg.solve(matrix[:, :2], (np.asarray(xy, float) - matrix[:, 2]).T)
        return np.column_stack(TO_DEGREES.transform(east + patch["utm"][0], north + patch["utm"][1]))

    runs = [dict(zip(COLUMNS, row), parts=[]) for row in scene["runs"]]
    for run, start, count in scene["parts"]:
        runs[run]["parts"].append(degrees(runs[run]["slug"], points[start:start + count, :2]))
    lifts = [
        {"slug": lift["resort"], "name": lift["name"], "type": lift["type"],
         "line": degrees(lift["resort"], np.array(lift["p"]).reshape(-1, 3)[:, :2])}
        for lift in scene["lifts"]
    ]
    resorts = {resort["slug"]: resort for resort in scene["resorts"]}
    return runs, lifts, resorts, scene["peaks"], degrees
