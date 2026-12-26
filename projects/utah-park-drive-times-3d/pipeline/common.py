"""The time grid, the two projections and the output folders that every step shares."""
import gzip
import json
import sys
from pathlib import Path

from pyproj import CRS, Transformer

REPO = Path(__file__).resolve().parents[3]
DATA = REPO / "projects/utah-park-drive-times-3d/data"
ASSETS = REPO / "assets/data"
GRID = json.loads((REPO / "projects/30-day-map-challenge-explorer/assets/explore/day13.json").read_text())
W, H, X0, YTOP = GRID["w"], GRID["h"], GRID["x0"], GRID["ytop"]
PARKS = GRID["parks"]

EXPLORER = CRS.from_proj4("+proj=aea +lat_0=40 +lon_0=-112 +lat_1=34 +lat_2=46 +datum=NAD83 +units=m +no_defs")
FLAT = CRS.from_proj4("+proj=aea +lat_0=39.5 +lon_0=-111.5 +lat_1=37.5 +lat_2=41.5 +datum=NAD83 +units=m +no_defs")
# Longitude and latitude are read as NAD83. The WGS84 difference is about a meter, far below the 1 km grid.
to_explorer = Transformer.from_crs("EPSG:4269", EXPLORER, always_xy=True).transform
to_flat = Transformer.from_crs("EPSG:4269", FLAT, always_xy=True).transform


def write_gzip(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(data, 9, mtime=0))
    print(f"{path.name}: {len(data):,} bytes, {path.stat().st_size:,} compressed")


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    raw = path.read_bytes()
    print(f"{path.name}: {len(raw):,} bytes, {len(gzip.compress(raw, 9)):,} compressed")


def work_folder():
    return Path(sys.argv[1])
