"""Pass the Day 10 USGS GeoJSON and the Natural Earth shapefile folder."""
import json
import sys
from pathlib import Path

import shapefile
from shapely.geometry import box, shape

catalog = json.loads(Path(sys.argv[1]).read_text())
events = []
for feature in catalog["features"]:
    p = feature["properties"]
    lon, lat, depth = feature["geometry"]["coordinates"]
    assert 128 <= lon <= 147 and 29 <= lat <= 46 and 0 <= depth <= 600
    assert p["type"] == "earthquake" and p["status"] == "reviewed" and p["mag"] >= 4.5
    assert 1735689600000 <= p["time"] < 1767225600000
    events.append(dict(id=feature["id"], time=p["time"], place=p["place"], mag=p["mag"],
                       kind=p["magType"], lon=lon, lat=lat, depth=depth))
events.sort(key=lambda e: e["time"])
assert len(events) == len({e["id"] for e in events}) == catalog["metadata"]["count"] == 515
assert sum(e["depth"] >= 300 for e in events) == 14
assert sum(36 <= e["lat"] <= 40 for e in events) == 165

window = box(128, 29, 147, 46)


def paths(name):
    rings = []
    with shapefile.Reader(str(Path(sys.argv[2]) / ("ne_10m_" + name + ".shp"))) as reader:
        for obj in reader.iterShapes(bbox=window.bounds):
            region = shape(obj).intersection(window).simplify(0.012)
            for poly in getattr(region, "geoms", [region]):
                if poly.geom_type != "Polygon" or poly.area < 0.0008:
                    continue
                rings.append([[[round(x, 4), round(y, 4)] for x, y in ring.coords]
                              for ring in [poly.exterior, *poly.interiors]])
    return rings


layers = {str(d): paths(f"bathymetry_{k}_{d}") for k, d in zip("JHFDB", range(1000, 10000, 2000))}
layers["land"] = paths("land")
print({k: len(v) for k, v in layers.items()})
Path("japan.json").write_text(json.dumps(dict(events=events, layers=layers), separators=(",", ":")))
