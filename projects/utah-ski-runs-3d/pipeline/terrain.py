"""Get the Mapterhorn z15 terrain for each resort and write it as one raw float32 grid with a JSON header.

uv run --python 3.13 --with numpy,pillow,pyproj terrain.py CACHE
Writes CACHE/grids/<slug>.f32 and .json, and CACHE/resorts.json with each resort's origin.
"""
import json
import math
import os
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

from posted import load

ZOOM, SIZE, MARGIN = 15, 512, 700
WORLD = 2 * math.pi * 6378137
PIXEL = WORLD / 2**ZOOM / SIZE
CACHE = Path(sys.argv[1])


def mercator(lon, lat):
    lon, lat = np.radians(lon), np.radians(lat)
    return 6378137 * lon, 6378137 * np.log(np.tan(np.pi / 4 + lat / 2))


def fetch(tile):
    x, y = tile
    path = CACHE / f"mapterhorn/{ZOOM}/{x}/{y}.webp"
    if not path.exists():
        request = urllib.request.Request(
            f"https://tiles.mapterhorn.com/{ZOOM}/{x}/{y}.webp", headers={"User-Agent": "ski-map-measure/1.0"})
        with urllib.request.urlopen(request, timeout=40) as response:
            body = response.read()
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix(".part")
        part.write_bytes(body)
        os.replace(part, path)
    rgb = np.asarray(Image.open(BytesIO(path.read_bytes())).convert("RGB"), np.float32)
    return rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768


def save(path, body):
    part = path.with_name(path.name + ".part")
    part.write_bytes(body)
    os.replace(part, path)


runs, lifts, resorts, _, _ = load()
(CACHE / "grids").mkdir(parents=True, exist_ok=True)
index = []
for slug, resort in resorts.items():
    lines = [part for run in runs if run["slug"] == slug for part in run["parts"]]
    lines += [lift["line"] for lift in lifts if lift["slug"] == slug]
    lon, lat = np.concatenate(lines).T
    lon0, lat0 = round((lon.min() + lon.max()) / 2, 5), round((lat.min() + lat.max()) / 2, 5)
    scale = math.cos(math.radians(lat0))
    mx, my = mercator(lon, lat)
    pad = MARGIN / scale
    tx0, tx1 = (int((v + WORLD / 2) / PIXEL // SIZE) for v in (mx.min() - pad, mx.max() + pad))
    ty0, ty1 = (int((WORLD / 2 - v) / PIXEL // SIZE) for v in (my.max() + pad, my.min() - pad))
    tiles = [(x, y) for y in range(ty0, ty1 + 1) for x in range(tx0, tx1 + 1)]
    try:
        with ThreadPoolExecutor(8) as pool:
            blocks = list(pool.map(fetch, tiles))
    except urllib.error.HTTPError as error:
        sys.exit(f"{slug}: {error} {error.url}")
    wide = tx1 - tx0 + 1
    z = np.vstack([np.hstack(blocks[k:k + wide]) for k in range(0, len(blocks), wide)])
    ox, oy = mercator(lon0, lat0)
    header = {
        "slug": slug, "label": resort["label"], "lon0": lon0, "lat0": lat0,
        "cols": z.shape[1], "rows": z.shape[0], "cell": PIXEL * scale,
        "x0": (tx0 * SIZE * PIXEL - WORLD / 2 + PIXEL / 2 - ox) * scale,
        "y0": (WORLD / 2 - ty0 * SIZE * PIXEL - PIXEL / 2 - oy) * scale,
        "min": float(z.min()), "max": float(z.max()), "zoom": ZOOM,
    }
    save(CACHE / f"grids/{slug}.f32", z.astype("<f4").tobytes())
    save(CACHE / f"grids/{slug}.json", json.dumps(header, indent=1).encode())
    index.append({k: header[k] for k in ("slug", "label", "lon0", "lat0")})
    print(slug, len(tiles), "tiles", z.shape, round(header["min"]), round(header["max"]), flush=True)
save(CACHE / "resorts.json", json.dumps(index, indent=1).encode())
