"""Pack the grids for the page into data/, in three files so that each stays under 5 MB.

  uv run --python 3.13 --with numpy --with scipy --with geopandas --with pyogrio python build.py WORK
"""
import gzip
import json
from pathlib import Path
import sys

import numpy as np
from scipy.ndimage import distance_transform_edt, map_coordinates

from fold import LAST, STEP, nx, ny, steepness, trend
from frame import EAST, GROUPS, LOOSE, NORTH, SOUTH, WEST, WIDE

CELL, COARSE, FINE = 25, 250, .4   # m: ground cells, cells of the rock surfaces, step of the stored heights
work, target = Path(sys.argv[1]), Path(__file__).parents[1] / "data"
target.mkdir(exist_ok=True)


def pack(values):
  """Whole numbers as the error of a guess from three neighbors, high bytes first. See unpack in lake-bonneville/model.js."""
  d = values.astype("i4")
  d[:, 1:] = np.diff(d, axis=1)
  d[1:] = np.diff(d, axis=0)
  code = (d << 1) ^ (d >> 31)
  assert code.max() < 65536
  return (code >> 8).astype("u1").tobytes() + (code & 255).astype("u1").tobytes()


rows, cols = (NORTH - SOUTH) // CELL, (EAST - WEST) // CELL
top, left = round((WIDE[3] - NORTH) / 12.5), round((WEST - WIDE[0]) / 12.5)
cut = np.s_[top:top + rows * 2, left:left + cols * 2]
z = np.load(work / "z.npy")[cut].reshape(rows, 2, cols, 2).mean((1, 3))
rock = np.load(work / "rock.npy")[cut][::2, ::2]
gap = rock == 255
rock = rock[tuple(distance_transform_edt(gap, return_distances=False, return_indices=True))]
base = float(np.floor(z.min()))

# Each surface is the reference plus a thickness across the dip. A cubic curve between the 500 m nodes keeps it smooth.
saved = np.load(work / "fold.npz")
R, C = saved["R"], saved["C"]
gr, gc = int(np.ceil((NORTH - SOUTH) / COARSE)) + 1, (EAST - WEST) // COARSE + 1
xs, ys = WEST + np.arange(gc) * COARSE, NORTH - np.arange(gr) * COARSE
at = np.stack(np.meshgrid(xs, ys), -1).reshape(-1, 2)
spot = [(WIDE[3] - at[:, 1]) / STEP, (at[:, 0] - WIDE[0]) / STEP]
shape = map_coordinates(R.reshape(ny, nx), spot, order=3, mode="nearest")
lean = map_coordinates(steepness(R).reshape(ny, nx), spot, order=1, mode="nearest")
thick = trend(0, at) @ C.T
tops = shape[:, None] + thick * lean[:, None]
tops = np.maximum.accumulate(tops, axis=1)
flat = thick - thick[:, 12:13]      # laid flat, with the top of the Mancos Shale at sea level
tops, flat = (np.rint(a.T.reshape(LAST + 1, gr, gc)).astype("i4") for a in (tops, flat))

LOW = -4000
ground, half = np.rint((z - base) / FINE), rows // 2
files = {
  "north.gz": pack(ground[:half]), "south.gz": pack(ground[half:]),
  "rock.gz": pack(rock.astype("i4")) + pack((tops - LOW).reshape(-1, gc)) + pack((flat - LOW).reshape(-1, gc)),
}
for name, body in files.items():
  with (target / name).open("wb") as f:
    with gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0, compresslevel=9) as stream:
      stream.write(body)
  print(name, round((target / name).stat().st_size / 1e6, 2), "MB")

# How much rock the fold model puts between today's ground and two of its surfaces.
r, c = np.mgrid[0:rows, 0:cols].astype("f4")
where = [(r + .5) * CELL / COARSE, (c + .5) * CELL / COARSE]
gone = {}
for k in range(13):
  lost = np.maximum(map_coordinates(tops[k].astype("f4"), where, order=1) - z, 0)
  gone[k] = {"cubicMiles": round(float(lost.sum()) * CELL * CELL / 1609.344 ** 3), "most": round(float(lost.max())), "share": round(float((lost > 0).mean()), 3)}
info = dict(cols=cols, rows=rows, half=half, cell=CELL, gridCols=gc, gridRows=gr, grid=COARSE, base=base, fine=FINE, low=LOW, layers=LAST + 1,
            west=WEST, north=NORTH, epsg=26912, names=[g[0] for g in GROUPS], thickness=np.rint(np.diff(C[:, 0])).astype(int).tolist(),
            gone=gone, tests=json.loads((work / "tests.json").read_text()))
(target / "swell.json").write_text(json.dumps(info, separators=(",", ":")) + "\n")
print(rows, cols, gr, gc, "ground", base, z.max(), "loose", round(float((rock == LOOSE).mean()), 2))
print("tops range", [(GROUPS[k][0], int(tops[k].min()), int(tops[k].max())) for k in range(LAST + 1)])
print(gone, info["thickness"])
