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
cliffs = {}
with open("../day27/gnis/Text/DomesticNames_UT.txt", encoding="utf-8-sig") as file:
    for row in csv.DictReader(file, delimiter="|"):
        name = row["feature_name"]
        if row["feature_class"] == "Cliff" and name.endswith(" Cliffs"):
            lon, lat = float(row["prim_long_dec"]), float(row["prim_lat_dec"])
            i, j = cell(transform.TransformPoint(lon, lat))
            if 0 <= i <= 2388 and 0 <= j <= 747:
                cliffs[name] = [i, j]

ranges = {}
means = {}
for key, counts in bands.items():
    total = sum(counts.values())
    means[key] = round(sum((ft+50)*area for ft, area in counts.items()) / total, 2)
    cumulative = 0
    for ft, area in sorted(counts.items()):
        cumulative += area
        if cumulative >= total * 0.1:
            ranges.setdefault(key, [ft])
        if cumulative >= total * 0.9:
            ranges[key].append(ft + 100)
            break
print(json.dumps(dict(places={k: places[k] for k in ("Kanab", "Rainbow Point", "Bryce Canyon City")},
                      cliffs=cliffs, means=means, rings=rings, ranges=ranges,
                      north=[grid["u"][1], grid["v"][1]])))
