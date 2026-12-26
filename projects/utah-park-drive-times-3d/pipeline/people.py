"""people.gz and day-13-people.json: 2020 Census residents of Utah, each block counted at its internal point.
Usage: python -I run.py people <work folder>"""
import numpy as np
import pyogrio

from common import ASSETS, DATA, GRID, H, W, X0, YTOP, to_explorer, to_flat, work_folder, write_gzip, write_json

FLAT_CELL = 2500  # meters

zipped = next((work_folder() / "census").glob("*.zip"))
blocks = pyogrio.read_dataframe(f"/vsizip/{zipped}", columns=["POP20", "INTPTLON20", "INTPTLAT20"], read_geometry=False)
assert blocks.POP20.sum() == GRID["population"], blocks.POP20.sum()
print(f"{len(blocks):,} blocks, {(blocks.POP20 > 0).sum():,} with residents")
blocks = blocks[blocks.POP20 > 0]
lon, lat = blocks.INTPTLON20.astype(float).to_numpy(), blocks.INTPTLAT20.astype(float).to_numpy()
count = blocks.POP20.to_numpy()

x, y = to_explorer(lon, lat)
col, row = np.floor(x / 1000 - X0).astype(int), np.floor(YTOP - y / 1000).astype(int)
assert col.min() >= 0 and row.min() >= 0 and col.max() < W and row.max() < H
cells = np.bincount(row * W + col, weights=count, minlength=W * H).astype("<u4")
used = np.flatnonzero(cells)
write_gzip(DATA / "people.gz", b"".join([np.array([len(used)], "<u4").tobytes(), (used % W).astype("<u2").tobytes(),
                                         (used // W).astype("<u2").tobytes(), cells[used].tobytes()]))

# The 2D map: the center of a cell is ((col + 0.5) * cell, (row + 0.5) * cell) meters. Most people first.
x, y = to_flat(lon, lat)
cells = {}
for c, r, n in zip(np.floor(x / FLAT_CELL).astype(int).tolist(), np.floor(y / FLAT_CELL).astype(int).tolist(), count.tolist()):
    cells[c, r] = cells.get((c, r), 0) + n
ranked = sorted(cells.items(), key=lambda item: (-item[1], item[0]))
write_json(ASSETS / "day-13-people.json", {
    "cell": FLAT_CELL, "total": int(count.sum()),
    "col": [c for (c, _), _ in ranked], "row": [r for (_, r), _ in ranked], "people": [p for _, p in ranked],
})
