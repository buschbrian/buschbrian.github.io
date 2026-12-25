"""Draw the map on /projects/beneath/: every packed earthquake of the Beneath maps, colored by depth.

python scripts/beneath/locator.py LAND OUT
LAND is ne_110m_land.shp from Natural Earth (public domain) and OUT is the JPG to write. Run it from the
root of the repository. It needs numpy and pillow, and prints the counts that the page quotes.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

WEST, EAST, SOUTH, NORTH = 100, 235, -32, 69  # longitude counts on past 180; the page has the same window
SCALE = 16  # pixels for each degree
LEAST = 4.5  # Alaska has smaller earthquakes too, which would make it look busier than the rest
RAMP = [(0, "#a53f1a"), (35, "#cc5b22"), (110, "#ec8734"), (225, "#fbad58"), (375, "#ffd08c"), (525, "#fff1de")]
PLACES = ["japan", "eastern-indonesia", "solomon-sea", "tonga", "alaska"]


def rings(path):
    data = Path(path).read_bytes()
    at = 100
    while at < len(data):
        size = struct.unpack(">i", data[at + 4:at + 8])[0] * 2
        body = data[at + 8:at + 8 + size]
        at += 8 + size
        if struct.unpack("<i", body[:4])[0] != 5:
            continue
        parts, points = struct.unpack("<2i", body[36:44])
        starts = list(struct.unpack(f"<{parts}i", body[44:44 + 4 * parts])) + [points]
        xy = np.frombuffer(body, "<f8", points * 2, 44 + 4 * parts).reshape(-1, 2)
        for a, b in zip(starts, starts[1:]):
            yield xy[a:b]


def quakes(place):
    folder = Path("projects/beneath-" + place)
    scene = json.loads((folder / "scene.json").read_text())
    n = scene["count"]
    lon, lat, depth, mag = np.frombuffer((folder / "quakes.bin").read_bytes(), "<f4", 4 * n).reshape(4, n).astype(float)
    if place == "alaska":  # undo the projection, as geo does in assets/js/beneath/data.mjs
        west, east, south, north = scene["window"]
        km, lon0, lat0 = 111.195, (west + east) / 2, np.radians((south + north) / 2)
        x, y = (lon - lon0) * km * np.cos(lat0), (lat - np.degrees(lat0)) * km
        r = np.maximum(np.hypot(x, y), 1e-9)
        a = 2 * np.arcsin(r / 2 / (km * 180 / np.pi))
        lon = lon0 + np.degrees(np.arctan2(x * np.sin(a), r * np.cos(lat0) * np.cos(a) - y * np.sin(lat0) * np.sin(a)))
        lat = np.degrees(np.arcsin(np.cos(a) * np.sin(lat0) + y * np.sin(a) * np.cos(lat0) / r))
    keep = mag >= LEAST - 1e-4
    return lon[keep] % 360, lat[keep], depth[keep]


land, out = sys.argv[1:]
image = Image.new("RGB", ((EAST - WEST) * SCALE, (NORTH - SOUTH) * SCALE), "#0d1a26")
draw = ImageDraw.Draw(image)
for ring in rings(land):
    for turn in (0, 360):
        draw.polygon([((x + turn - WEST) * SCALE, (NORTH - y) * SCALE) for x, y in ring], fill="#2b3c49")
sets = [quakes(place) for place in PLACES]
for place, (lon, lat, depth) in zip(PLACES, sets):
    print(place, len(lon), f"{lon.min():.1f} to {lon.max():.1f}, {lat.min():.1f} to {lat.max():.1f}, deepest {depth.max():.0f} km")
lon, lat, depth = np.concatenate(sets, axis=1)
print("all", len(lon))
stops = [d for d, _ in RAMP]
colors = np.array([[int(c[k:k + 2], 16) for k in (1, 3, 5)] for _, c in RAMP])
shade = np.stack([np.interp(depth, stops, colors[:, k]) for k in range(3)], axis=1).round().astype(int)
for k in np.argsort(depth, kind="stable"):  # the deepest go on top, because they are the fewest
    x, y = (lon[k] - WEST) * SCALE, (NORTH - lat[k]) * SCALE
    draw.ellipse([x - 1.6, y - 1.6, x + 1.6, y + 1.6], fill=tuple(shade[k]))
image.save(out, quality=88)
