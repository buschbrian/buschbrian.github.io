"""Export the frozen Bonneville pack once. The static site needs no build."""
import gzip
import json
from pathlib import Path
import sys

import numpy as np

from relief import lighting

source = Path(sys.argv[1])
native = Path(sys.argv[2])
target = Path(__file__).with_name("data")
target.mkdir(exist_ok=True)


def save(name, array):
  with (target / (name + ".gz")).open("wb") as f:
    with gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0, compresslevel=6) as stream:
      stream.write(array.tobytes())


def read(name):
  return json.loads((source / name).read_text(encoding="utf-8"))


grid = read("grid.json")
rows, cols = (grid["terrain"][key] for key in ("rows", "cols"))
dem = np.fromfile(source / "terrain.u16", "<u2").reshape(rows, cols)
mask = np.fromfile(source / "threshold.u8", "u1").reshape(rows, cols)
save("north", dem[:rows // 2])
save("south", dem[rows // 2:])
save("threshold", mask)

save("shade", lighting(dem.astype("f4") / 10, 270, True))

# Preserve the endpoints when reducing the smooth elastic uplift field.
r = grid["rebound"]
w = np.fromfile(source / "rebound.f16", "<f2").reshape(r["levels"], r["rows"], r["cols"])
for axis, key in ((1, "rows"), (2, "cols")):
  n = r[key]
  r[key] = (n - 1 + 3) // 4 + 1
  x = np.linspace(0, n - 1, r[key])
  shape = [1, 1, 1]
  shape[axis] = -1
  t = (x % 1).reshape(shape).astype("f4")
  w = w.take(x.astype(int), axis) * (1 - t) + w.take(np.ceil(x).astype(int), axis) * t
save("uplift", np.rint(w * 1000).astype("<i4"))
timeline = read("timeline.json")
# The C++ threshold and the web grids both start at the northwest corner.
threshold = np.load(native / "out/threshold.npy")
assert threshold.shape == dem.shape
save("connection", np.where(threshold > 1e20, 0, threshold).astype("<f4"))
hydro = np.loadtxt(native / "inputs/hydrograph.csv", delimiter=",", skiprows=1)
places = {}
for line in (native / "inputs/places.txt").read_text().splitlines():
  x, y, name = line.split(" ", 2)
  places[name] = [int(float(x)), int(float(y))]

# Preserve the native grid. Delta coding keeps the two-meter heights compact.
west = np.load(native / "inputs/west.npy")
bounds = json.loads((native / "inputs/west.json").read_text())
height = np.rint(west / 2).astype("<i2")
height[:, 1:] = np.diff(height, axis=1)
save("west", height)
save("west-light", lighting(west, bounds["res_m"], False))
region = [west.shape[1], west.shape[0], bounds["x0"] / 1000, bounds["y1"] / 1000, bounds["res_m"] / 1000]
info = dict(rows=rows, cols=cols, cell=grid["terrain"]["cell_km"],
            west=grid["terrain"]["x0_km"], north=grid["terrain"]["y1_km"],
            sites=places, hydro=hydro.tolist(), region=region,
            nx=r["cols"], ny=r["rows"], levels=read("levels.json")["H"],
            points=timeline["keypoints"], steps=[[s["age"], s["H"], s["L"]] for s in timeline["steps"]])
(target / "lake.json").write_text(json.dumps(info, separators=(",", ":")) + "\n", encoding="utf-8")
print(w.min(), w.max())
