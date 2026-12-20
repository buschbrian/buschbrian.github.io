"""Run from the archived Day 19 folder. Save stdout as geography.json."""
import csv
import json
from collections import defaultdict
from pathlib import Path

from osgeo import ogr, osr

folder = Path("staircase-bryce-east")
grid = json.loads((folder / "block.json").read_text())
places = json.loads((folder / "places.json").read_text())
parks = ogr.Open("../day11/source/nps_boundary_utah_parks.geojson")
layer = parks.GetLayer()
target = osr.SpatialReference()
target.ImportFromEPSG(grid["epsg"])
source = layer.GetSpatialRef()
source.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
transform = osr.CoordinateTransformation(source, target)


def cell(point):
    return [round(sum((x - a) * b for x, a, b in zip(point, grid["A"], grid[key]))
                  / grid["step"], 2) for key in ("u", "v")]


park = next(p for p in layer if p["UNIT_CODE"] == "BRCA")
shape = park.GetGeometryRef().Clone()
shape.Transform(transform)
boundary = json.loads(shape.SimplifyPreserveTopology(30).ExportToJson())
polygons = boundary["coordinates"]
if boundary["type"] == "Polygon":
    polygons = [polygons]
rings = [[cell(pt) for pt in ring] for polygon in polygons for ring in polygon]

bands = defaultdict(lambda: defaultdict(float))
with open("utah5/park-band-profiles.csv") as file:
    for row in csv.DictReader(file):
        bands[row["key"]][int(row["band"])] += float(row["acres"])
ranges = {}
for key, counts in bands.items():
    total = sum(counts.values())
    cumulative = 0
    for ft, area in sorted(counts.items()):
        cumulative += area
        if cumulative >= total * 0.1:
            ranges.setdefault(key, [ft])
        if cumulative >= total * 0.9:
            ranges[key].append(ft + 100)
            break
print(json.dumps(dict(places={k: places[k] for k in ("Kanab", "Rainbow Point", "Bryce Canyon City")},
                      rings=rings, ranges=ranges, north=[grid["u"][1], grid["v"][1]])))
