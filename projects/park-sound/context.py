# /// script
# dependencies = ["numpy", "pyproj", "rasterio", "shapely"]
# ///
"""Add the land around a park, its main roads and its place names.

Run from this folder: uv run context.py, with park codes such as ZION to build only those.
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
from shapely import STRtree, points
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

# Most coordinates come from GNIS. It still lists some old or rough positions, so visitor centers and
# viewpoints use NPS coordinates, and Delicate Arch uses the end of its trail in the UGRC trails layer.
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
    "BRCA": {
        "column": 3462, "row": 5265,
        "stops": [
            ("Tropic", -112.0821359, 37.6252615),
            ("Bryce Canyon Visitor Center", -112.16964, 37.64039),
            ("Sunset Point", -112.16599, 37.62257),
            ("Natural Bridge", -112.26025, 37.53182),
            ("Rainbow Point", -112.24064, 37.47602),
            ("Fairyland Point", -112.1473, 37.64922),
            ("Sunrise Point", -112.16296, 37.62822),
            ("Hat Shop", -112.1440822, 37.5922056),
            ("Bryce Point", -112.15751, 37.60566),
            ("Riggs Spring", -112.2414221, 37.4500026),
        ],
        "labels": [
            ("Bryce Canyon City", "town", -112.1569444, 37.6738889),
            ("Cannonville", "town", -112.0538005, 37.5669286),
            ("Sinking Ship", "peak", -112.1166643, 37.6402088),
            ("Swamp Canyon Butte", "peak", -112.2159106, 37.5698668),
            ("Noon Canyon Butte", "peak", -112.2288616, 37.5528571),
            ("Bristlecone Point", "peak", -112.1335751, 37.6243827),
            ("Emery Valley", "valley", -112.1835296, 37.6980376),
        ],
        "road_labels": [
            ("SR-12", "HWY 12", 0.75),
            ("Park road", "MAIN PARK RD", 0.6),
            ("East Fork Road", "EAST FORK RD", 0.5),
        ],
    },
    "ARCH": {
        "column": 4363, "row": 4915,
        "stops": [
            ("Moab Canyon", -109.6024394, 38.6049371),
            ("Arches Visitor Center", -109.62004, 38.61657),
            ("Park Avenue", -109.59971, 38.62483),
            ("The Windows", -109.53683, 38.68714),
            ("Tower Arch", -109.6870659, 38.7899768),
            ("Fiery Furnace Viewpoint", -109.56596, 38.7432),
            ("Delicate Arch", -109.49976, 38.74405),
            ("Landscape Arch", -109.6067871, 38.7905337),
            ("Balanced Rock", -109.56595, 38.70175),
            ("Wolfe Ranch", -109.52026, 38.7358),
        ],
        "labels": [
            ("Elephant Butte", "peak", -109.5401075, 38.695808),
            ("Dark Angel", "peak", -109.6265097, 38.8016442),
            ("Courthouse Towers", "peak", -109.6023407, 38.6316477),
            ("Salt Valley", "valley", -109.5246402, 38.7305231),
            ("Castle Valley", "valley", -109.4367415, 38.6618336),
            ("Yellow Cat Flat", "valley", -109.5840096, 38.8374775),
        ],
        "road_labels": [
            ("US-191", "HWY 191", 0.12),
            ("SR-128", "HWY 128", 0.5),
            ("Park road", "ARCHES NATIONAL PARK RD", 0.6),
            ("SR-313", "HWY 313", 0.6),
        ],
    },
    "CARE": {
        "column": 3797, "row": 4964,
        "stops": [
            ("Torrey", -111.4190654, 38.2988691),
            ("Capitol Reef Visitor Center", -111.26204, 38.29147),
            ("Hickman Bridge", -111.2346135, 38.2913688),
            ("Panorama Point", -111.29549, 38.30735),
            ("Capitol Gorge", -111.1692, 38.20959),
            ("Temple of the Sun", -111.19234, 38.45074),
            ("Goosenecks Overlook", -111.2976714, 38.2988688),
            ("Cedar Mesa Campground", -111.0846, 38.0073),
            ("Brimhall Bridge", -110.9490419, 37.7152682),
            ("Cathedral Valley", -111.35612, 38.48176),
        ],
        "labels": [
            ("Fruita", "town", -111.246836, 38.2855355),
            ("Grover", "town", -111.3498957, 38.2280366),
            ("Notom", "town", -111.1184994, 38.233314),
            ("Caineville", "town", -111.0187738, 38.3330359),
            ("Golden Throne", "peak", -111.1846136, 38.2191092),
            ("Wagon Box Mesa", "peak", -111.0768434, 37.8244844),
            ("Swap Mesa", "peak", -110.9488491, 37.8332027),
            ("Hall Mesa", "peak", -110.8653426, 37.6330517),
            ("Muley Twist Canyon", "valley", -110.9662648, 37.7649902),
        ],
        "road_labels": [
            ("SR-24", "HWY 24", 0.7),
            ("SR-12", "HWY 12", 0.4),
            ("Burr Trail", "BURR TRAIL RD", 0.4),
            ("Notom Road", "NOTOM RD", 0.6),
        ],
    },
    "CANY": {
        "column": 4173, "row": 5042,
        "stops": [
            ("Dead Horse Point", -109.7395623, 38.478039),
            ("Island in the Sky Visitor Center", -109.82099, 38.45991),
            ("Druid Arch", -109.8331807, 38.0883207),
            ("The Confluence", -109.8862361, 38.1888752),
            ("Mesa Arch", -109.8636644, 38.3878595),
            ("Grand View Point", -109.85673, 38.31014),
            ("Great Gallery", -110.2201315, 38.4449825),
            ("Upheaval Dome", -109.92709, 38.42487),
            ("Needles Visitor Center", -109.75941, 38.1681),
            ("The Maze", -110.0006834, 38.2083182),
        ],
        "labels": [
            ("Island in the Sky", "valley", -109.889567, 38.397206),
            ("The Needles", "valley", -109.8617924, 38.1041538),
            ("Junction Butte", "peak", -109.8730615, 38.2865453),
            ("Ekker Butte", "peak", -109.9847359, 38.2866751),
            ("Elaterite Butte", "peak", -110.0374139, 38.2171506),
            ("Cleopatras Chair", "peak", -110.079511, 38.3031178),
            ("North Sixshooter Peak", "peak", -109.6681427, 38.1375419),
            ("Cathedral Butte", "peak", -109.6985546, 37.9529477),
        ],
        "road_labels": [
            ("SR-313", "HWY 313", 0.12),
            ("Grand View Point Road", "GRAND VIEW POINT RD", 0.5),
            ("Needles Overlook Road", "NEEDLES OVERLOOK RD", 0.5),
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
    # Reach past the block, so a park cell near its edge still finds its nearest road.
    roads = fetch_roads(frame.buffer(12000).bounds)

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
        assert lines, full + " does not cross this block"
        target, run = share * sum(line.length for line in lines), 0
        for line in sorted(lines, key=lambda line: (line.centroid.x, line.centroid.y)):
            if run + line.length >= target:
                labels.append({"name": name, "kind": "road", "at": place(*line.interpolate(target - run).coords[0])})
                break
            run += line.length
    stops = [{"name": name, "at": place(*ALBERS.transform(lon, lat))} for name, lon, lat in park["stops"]]

    # Share of loud cells, and of all park cells, whose center is within 1 km of a drawn road.
    y, x = np.nonzero(inside)
    centers = points(left + 270 * (x + 0.5), top - 270 * (y + 0.5))
    _, away = STRtree([line for _, _, line in roads]).query_nearest(centers, return_distance=True, all_matches=False)
    rise = existing - natural
    loud, near = rise >= 6, away < 1000
    stats = {"loud": round(float(near[loud].mean()), 3) if loud.any() else None, "all": round(float(near.mean()), 3),
             "peakKm": round(float(away[rise.argmax()]) / 1000, 1)}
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
