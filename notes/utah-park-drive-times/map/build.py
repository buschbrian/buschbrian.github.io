# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Pack the map's drive-time areas and relief: uv run --script build.py

Writes to assets/data/:
  day-13-map-rings.gz     both polygon files, every shape kept to within 1 m
  day-13-map-relief.webp  the dark hillshade, same size, smaller file

rings.gz is one stream of variable-length integers. First the "parks within reach" areas, then the "one park" areas:
  number of areas, then for each: step (minutes / 15), key (parks in reach 1-5, or park index 0-4), number of rings,
  then for each ring: number of points and each point as the difference from the one before it (zigzag, 300 m cells).
The closing point of a ring is left out. The first point of a ring follows the last point of the ring before it.
"""
import gzip
import json
from pathlib import Path

from PIL import Image

DATA = Path(__file__).resolve().parents[3] / "assets/data"
PARKS = ["Arches", "Bryce Canyon", "Canyonlands", "Capitol Reef", "Zion"]
CELL, X0, Y0 = 300, 77, 38  # the areas were drawn on this grid, meters


def varint(out, n):
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)


def pack(out, rows):
    varint(out, len(rows))
    px = py = 0
    for step, key, rings in rows:
        for n in (step, key, len(rings)):
            varint(out, n)
        for ring in rings:
            assert ring[0] == ring[-1]
            cells = [(round((x - X0) / CELL), round((y - Y0) / CELL)) for x, y in ring[:-1]]
            assert all(abs(X0 + c * CELL - x) <= 1 and abs(Y0 + r * CELL - y) <= 1 for (c, r), (x, y) in zip(cells, ring))
            varint(out, len(cells))
            for x, y in cells:
                for d in (x - px, y - py):
                    varint(out, 2 * d if d >= 0 else -2 * d - 1)
                px, py = x, y


out = bytearray()
counts = json.loads((DATA / "day-13-reach-by-count.json").read_text())["rows"]
parks = json.loads((DATA / "day-13-park-reach.json").read_text())["rows"]
pack(out, [(minutes // 15, k, rings) for minutes, k, rings in counts])
pack(out, [(minutes // 15, PARKS.index(park), rings) for park, minutes, rings in parks])
(DATA / "day-13-map-rings.gz").write_bytes(gzip.compress(bytes(out), 9, mtime=0))
Image.open(DATA / "day-13-relief-dark.jpg").convert("L").save(DATA / "day-13-map-relief.webp", quality=72, method=6)
for name in ("day-13-map-rings.gz", "day-13-map-relief.webp"):
    print(name, (DATA / name).stat().st_size)
