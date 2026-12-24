"""Coarser copy of the published San Rafael Swell grids for the explorer's Day 27 world.

Run from this folder: uv run --with numpy python day27_grid.py
"""

import gzip
import json
from pathlib import Path

import numpy as np

PROJECTS = Path(__file__).resolve().parents[2] / "projects"
SOURCE = PROJECTS / "san-rafael-swell/data"
OUT = PROJECTS / "30-day-map-challenge-explorer/assets/explore/day27.bin"
GROUND, TOPS = 4, 2  # 25 m cells to 100 m, 250 m rock surfaces to 500 m, the spacing of the fit


def read(name):
    return np.frombuffer(gzip.decompress((SOURCE / name).read_bytes()), np.uint8)


def unpack(raw, cols, rows, layers=1):
    n = cols * rows * layers
    code = raw[:n].astype(np.int64) << 8 | raw[n:]
    error = (code >> 1 ^ -(code & 1)).reshape(layers, rows, cols)
    return error.cumsum(axis=1).cumsum(axis=2)


def pack(grid):
    error = np.diff(np.diff(grid.astype(np.int64), axis=1, prepend=0), axis=2, prepend=0)
    code = ((error << 1) ^ (error >> 63)).ravel()
    assert code.max() < 65536
    return (code >> 8).astype(np.uint8).tobytes() + (code & 255).astype(np.uint8).tobytes()


info = json.loads((SOURCE / "swell.json").read_text())
cols, rows, half = info["cols"], info["rows"], info["half"]
height = np.concatenate([unpack(read("north.gz"), cols, half)[0], unpack(read("south.gz"), cols, rows - half)[0]])
height = info["base"] + height * info["fine"]

w, h = cols // GROUND, rows // GROUND
blocks = height[: h * GROUND, : w * GROUND].reshape(h, GROUND, w, GROUND)
ground = np.rint(blocks.mean(axis=(1, 3)) - info["base"]).astype(np.int64)

stored = read("rock.gz")
rock = unpack(stored[: cols * rows * 2], cols, rows)[0].astype(np.uint8)
# The most common rock in each block, so that thin bands keep their share.
share = np.stack([(rock[: h * GROUND, : w * GROUND] == k).reshape(h, GROUND, w, GROUND).sum(axis=(1, 3)) for k in range(rock.max() + 1)])
rock = share.argmax(axis=0).astype(np.uint8)

gc, gr, layers = info["gridCols"], info["gridRows"], info["layers"]
at = cols * rows * 2
tops = unpack(stored[at : at + gc * gr * layers * 2], gc, gr, layers)[:, ::TOPS, ::TOPS]

OUT.write_bytes(gzip.compress(pack(ground[None]) + rock.tobytes() + pack(tops), 9, mtime=0))
print(f"ground {w} x {h}, rock surfaces {tops.shape[2]} x {tops.shape[1]} x {layers}, {OUT.stat().st_size / 1e6:.2f} MB")
