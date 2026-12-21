# /// script
# dependencies = ["numpy", "pyproj", "rasterio", "shapely"]
# ///
"""Add the land around a park, its main roads and its place names.

Run from this folder: uv run context.py ZION
Reads the NPS grids over HTTP, so there is no need to download the full rasters.
Writes [code]-around.bin, [code]-context.json and spread.json.
"""
import gzip
import json
import pathlib
import sys
import urllib.parse
import urllib.request

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.windows import Window
from shapely.geometry import LineString, box

HERE = pathlib.Path(__file__).parent
SOUND = "/vsicurl/https://irmaservices.nps.gov/datastore/v7/rest/DownloadFile/"
NATURAL, EXISTING = SOUND + "519895", SOUND + "576975"
UGRC = "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
ALBERS = Transformer.from_crs(4326, 5070, always_xy=True)
CODES = ("ZION", "BRCA", "ARCH", "CARE", "CANY")

# UGRC road classes. Class 11 (other local roads) and 12 (other) stay out.
ROADS = {"1": "interstate", "2": "highway", "3": "highway", "4": "highway", "5": "highway",
         "7": "ramp", "8": "main", "9": "main", "10": "main"}

# Coordinates come from GNIS, except the visitor center: GNIS still lists its old site,
# so that one uses the coordinates on the park's directions page.
PARKS = {
    "ZION": {
        "column": 3155, "row": 5284,
        "stops": [
            ("Springdale", -112.9985515, 37.1888714),
            ("Zion Canyon Visitor Center", -112.987139, 37.200190),
            ("Kolob Canyons Visitor Center", -113.2255051, 37.4535914),
            ("East Entrance", -112.8760487, 37.2333161),
            ("Zion Lodge", -112.956329, 37.2508155),
            ("Angels Landing", -112.9479248, 37.2691731),
            ("The Narrows", -112.9493854, 37.3047034),
            ("Lava Point", -113.0383098, 37.3860694),
            ("Kolob Arch", -113.1577256, 37.4235911),
        ],
        "labels": [
            ("Rockville", "town", -113.0382745, 37.1610939),
            ("Virgin", "town", -113.1882792, 37.2083160),
            ("The West Temple", "peak", -113.0206473, 37.2109084),
            ("Horse Ranch Mountain", "peak", -113.1597475, 37.4782964),
            ("North Guardian Angel", "peak", -113.0582788, 37.3162922),
            ("Checkerboard Mesa", "peak", -112.8800819, 37.2157555),
            ("Hop Valley", "valley", -113.1446719, 37.4167610),
        ],
        "road_labels": [
            ("I-15", "I-15 NB FWY", 0.5), ("SR-9", "HWY 9", 0.82),
            ("Scenic Drive", "ZION CANYON SCENIC DR", 0.45), ("Kolob Terrace Road", "KOLOB RD", 0.45),
        ],
    },
}


def read_park(code):
    raw = (HERE / (code + "-f32.bin")).read_bytes()
    w, h = (int(v) for v in np.frombuffer(raw, "<u2", 2))
    n = w * h
    inside = np.unpackbits(np.frombuffer(raw[-((n + 7) // 8):], "u1"))[:n].reshape(h, w).astype(bool)
    natural, existing = np.frombuffer(raw, "<f4", 2 * inside.sum(), 4 + 2 * n).reshape(2, -1)
    return inside, natural, existing


def fetch_roads(bounds):
    codes = " OR ".join(f"CARTOCODE='{c}'" for c in ROADS)
    query = {"where": codes, "geometry": ",".join(map(str, bounds)), "geometryType": "esriGeometryEnvelope",
             "inSR": 5070, "outSR": 5070, "outFields": "FULLNAME,CARTOCODE", "geometryPrecision": 1,
             "f": "json", "resultRecordCount": 2000}
    with urllib.request.urlopen(UGRC + "UtahRoads/FeatureServer/0/query?" + urllib.parse.urlencode(query), timeout=90) as reply:
        result = json.load(reply)
    assert not result.get("exceededTransferLimit")
    return [(ROADS[f["attributes"]["CARTOCODE"]], f["attributes"]["FULLNAME"], LineString([p[:2] for p in path]))
            for f in result["features"] for path in f["geometry"]["paths"]]


def build(code):
    park = PARKS[code]
    inside, natural, existing = read_park(code)
    h, w = inside.shape
    with rasterio.Env(CPL_VSIL_CURL_USE_HEAD="NO", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
        window = Window(park["column"], park["row"], w, h)
        with rasterio.open(NATURAL) as a, rasterio.open(EXISTING) as b:
            grid = a.transform
            assert grid == b.transform
            nat, exi = a.read(1, window=window), b.read(1, window=window)
    # The window must repeat the published park cells exactly before its outer cells can join them.
    assert np.array_equal(nat[inside], natural) and np.array_equal(exi[inside], existing)
    assert nat.min() > 0 and (exi >= nat).all()
    around = np.stack((nat[~inside], exi[~inside])).astype("<f4")
    (HERE / (code + "-around.bin")).write_bytes(gzip.compress(around.tobytes(), mtime=0))

    left, top = grid.c + 270 * park["column"], grid.f - 270 * park["row"]
    frame = box(left, top - 270 * h, left + 270 * w, top)
    roads = fetch_roads(frame.bounds)

    # Terrain grid coordinates: 32 steps per 90 m mesh cell, as in [code]-edge.bin.
    def place(x, y):
        return [round((x - left) / 90 * 32), round((top - y) / 90 * 32)]

    drawn = []
    for kind, name, line in roads:
        part = line.intersection(frame).simplify(12)
        for piece in getattr(part, "geoms", [part]):
            if piece.length > 0:
                drawn.append({"kind": kind, "path": [v for xy in piece.coords for v in place(*xy)]})

    labels = [{"name": name, "kind": kind, "at": place(*ALBERS.transform(lon, lat))}
              for name, kind, lon, lat in park["labels"]]
    for name, full, share in park["road_labels"]:
        lines = [line.intersection(frame) for _, other, line in roads if other == full]
        lines = [line for line in lines if line.length]
        target, run = share * sum(line.length for line in lines), 0
        for line in sorted(lines, key=lambda line: (line.centroid.x, line.centroid.y)):
            if run + line.length >= target:
                labels.append({"name": name, "kind": "road", "at": place(*line.interpolate(target - run).coords[0])})
                break
            run += line.length
    stops = [{"name": name, "at": place(*ALBERS.transform(lon, lat))} for name, lon, lat in park["stops"]]

    # Share of loud cells, and of all park cells, whose center is within 1 km of a drawn road.
    points = np.concatenate([[line.interpolate(s).coords[0] for s in np.arange(0, line.length + 45, 45)]
                             for _, _, line in roads])
    y, x = np.nonzero(inside)
    centers = np.stack((left + 270 * (x + 0.5), top - 270 * (y + 0.5)), 1)
    near = np.array([((points - c) ** 2).sum(1).min() < 1e6 for c in centers])
    loud = existing - natural >= 6
    stats = {"loud": round(float(near[loud].mean()), 3), "all": round(float(near.mean()), 3)}
    print(code, "roads", len(drawn), "near road", stats, "outside max rise", (exi - nat)[~inside].max())
    context = {"stops": stops, "labels": labels, "roads": drawn, "nearRoad": stats}
    (HERE / (code + "-context.json")).write_text(json.dumps(context, separators=(",", ":")) + "\n")


def spread():
    """Share of each park's cells in 0.25 dB steps of rise."""
    parks = {}
    for code in CODES:
        _, natural, existing = read_park(code)
        counts, _ = np.histogram(existing - natural, np.arange(0, 15.01, 0.25))
        assert counts.sum() == len(natural)
        parks[code] = [round(v / len(natural), 5) for v in counts.tolist()]
    (HERE / "spread.json").write_text(json.dumps({"step": 0.25, "parks": parks}, separators=(",", ":")) + "\n")


for name in sys.argv[1:] or PARKS:
    build(name)
spread()
