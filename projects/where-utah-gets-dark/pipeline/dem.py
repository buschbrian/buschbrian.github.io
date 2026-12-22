"""Read open terrain tiles (AWS Terrain Tiles, Terrarium encoding) as elevation mosaics in metres."""
import io
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT

TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
CACHE = ROOT / "dem"


def to_pixel(lat, lon, z):
    """Web Mercator pixel coordinates at zoom z."""
    n = 256 * 2 ** z
    s = np.sin(np.radians(lat))
    return (np.asarray(lon) + 180) / 360 * n, (0.5 - np.log((1 + s) / (1 - s)) / (4 * np.pi)) * n


def _tile(zxy):
    z, x, y = zxy
    path = CACHE / str(z) / f"{x}_{y}.png"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        for attempt in range(5):
            try:
                raw = urllib.request.urlopen(TILES.format(z=z, x=x, y=y), timeout=40).read()
                break
            except OSError:
                if attempt == 4:
                    raise
        path.write_bytes(raw)
    a = np.asarray(Image.open(io.BytesIO(path.read_bytes())).convert("RGB")).astype("f4")
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def mosaic(west, south, east, north, z):
    """Elevation array and the pixel coordinates of its top left corner."""
    x0, y0 = (int(v // 256) for v in to_pixel(north, west, z))
    x1, y1 = (int(v // 256) for v in to_pixel(south, east, z))
    keys = [(z, x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
    with ThreadPoolExecutor(24) as pool:
        tiles = list(pool.map(_tile, keys))
    w, h = x1 - x0 + 1, y1 - y0 + 1
    out = np.empty((h * 256, w * 256), "f4")
    for (_, x, y), t in zip(keys, tiles):
        out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = t
    return out, x0 * 256, y0 * 256
