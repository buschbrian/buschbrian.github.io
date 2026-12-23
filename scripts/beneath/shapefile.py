"""Read the lines and the attributes of an ESRI shapefile. Enough for plain polylines in degrees."""
import struct
from pathlib import Path

import numpy as np


def lines(path):
    """Each record as (attributes, [array of points, ...])."""
    path = Path(path)
    dbf = path.with_suffix(".dbf").read_bytes()
    count, head, size = struct.unpack("<IHH", dbf[4:12])
    fields, at = [], 32
    while dbf[at] != 13:
        fields.append((dbf[at:at + 11].split(b"\0")[0].decode("ascii"), dbf[at + 16]))
        at += 32
    rows = []
    for k in range(count):
        at, row = head + k * size + 1, {}
        for name, width in fields:
            row[name] = dbf[at:at + width].decode("latin-1").strip()
            at += width
        rows.append(row)
    shp, at, k = path.read_bytes(), 100, 0
    while at < len(shp):
        length = struct.unpack(">i", shp[at + 4:at + 8])[0] * 2
        body = shp[at + 8:at + 8 + length]
        kind = struct.unpack("<i", body[:4])[0]
        parts = []
        if kind:
            assert kind in (3, 13, 23), kind
            n, m = struct.unpack("<ii", body[36:44])
            first = [*struct.unpack(f"<{n}i", body[44:44 + 4 * n]), m]
            pts = np.frombuffer(body, "<f8", 2 * m, 44 + 4 * n).reshape(m, 2)
            parts = [pts[a:b] for a, b in zip(first[:-1], first[1:])]
        yield rows[k], parts
        at, k = at + 8 + length, k + 1
    assert k == count
