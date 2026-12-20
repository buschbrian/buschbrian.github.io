"""Export the frozen Bonneville pack once. The static site needs no build."""
import gzip
import json
from pathlib import Path
import sys

import numpy as np

source = Path(sys.argv[1])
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

# Shade the full grid with light from the northwest and local horizon shadows.
z = dem.astype("f4") / 10
dy, dx = np.gradient(z / 270)
slope = np.sqrt(1 + 14 * (dx**2 + dy**2))
light = (0.68 + 2.1 * dx + 1.7 * dy) / slope
shadow = np.zeros_like(z)
for distance in (1, 2, 4, 8, 16, 32, 64):
  rise = (np.roll(z, (distance, distance), (0, 1)) - z) / (382 * distance)
  shadow = np.maximum(shadow, rise)
save("shade", np.clip(138 + 112 * (light - .68) - 165 * shadow, 0, 255).astype("u1"))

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
info = dict(rows=rows, cols=cols, cell=grid["terrain"]["cell_km"],
            west=grid["terrain"]["x0_km"], north=grid["terrain"]["y1_km"],
            places=grid["places_km"], nx=r["cols"], ny=r["rows"], levels=read("levels.json")["H"],
            points=timeline["keypoints"], steps=[[s["age"], s["H"], s["L"]] for s in timeline["steps"]])
(target / "lake.json").write_text(json.dumps(info, separators=(",", ":")) + "\n", encoding="utf-8")
print(w.min(), w.max())
