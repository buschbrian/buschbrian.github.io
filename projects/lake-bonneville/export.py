"""Build every file in data/ from the frozen model pack. The site itself needs no build.

Run from this folder:
  uv run --python 3.13 --with numpy --with scipy --with numba --with rasterio --with pillow \
    python export.py PACK NATIVE DEM90 RING_DIR

PACK is the frozen Bonneville pack and NATIVE is the lake-bonneville-cpp checkout.
DEM90 is the 90 m terrain of the basin. RING_DIR holds the output of ring.py.

Two kinds of file come out. Grids that feed a number (.gz) are lossless.
Pictures of light (.webp) only change how the page looks.
"""
import gzip
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
import rasterio

from relief import lighting

pack, native, dem90, ring_dir = map(Path, sys.argv[1:5])
target = Path(__file__).with_name("data")
target.mkdir(exist_ok=True)


def save(name, array):
  with (target / (name + ".gz")).open("wb") as f:
    with gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0, compresslevel=9) as stream:
      stream.write(array.tobytes())


def save_grid(name, values):
  """Store whole numbers as the error of a simple guess: left + above - above left.

  Neighbors in a landscape are alike, so most errors are tiny. Splitting each one into a high
  byte and a low byte puts long runs of zeros together, which gzip likes. model.js undoes it.
  """
  d = values.astype("i4")
  if d.ndim == 3:
    d[1:] = np.diff(d, axis=0)
  d[..., 1:] = np.diff(d, axis=-1)
  d[..., 1:, :] = np.diff(d, axis=-2)
  code = (d << 1) ^ (d >> 31)
  assert code.max() < 65536
  save(name, np.concatenate([(code >> 8).astype("u1").ravel(), (code & 255).astype("u1").ravel()]))


def picture(name, light, quality):
  Image.fromarray(np.rint(light * 255).astype("u1")).save(target / (name + ".webp"), quality=quality, method=6)


def read(name):
  return json.loads((pack / name).read_text(encoding="utf-8"))


# The water model: 270 m terrain in tenths of a meter, reference masks, uplift and connection levels.
grid = read("grid.json")
rows, cols = (grid["terrain"][key] for key in ("rows", "cols"))
dem = np.fromfile(pack / "terrain.u16", "<u2").reshape(rows, cols)
save_grid("ground", dem)
save("threshold", np.fromfile(pack / "threshold.u8", "u1"))

# Preserve the endpoints when reducing the smooth elastic uplift field.
r = grid["rebound"]
w = np.fromfile(pack / "rebound.f16", "<f2").reshape(r["levels"], r["rows"], r["cols"])
for axis, key in ((1, "rows"), (2, "cols")):
  n = r[key]
  r[key] = (n - 1 + 3) // 4 + 1
  x = np.linspace(0, n - 1, r[key])
  shape = [1, 1, 1]
  shape[axis] = -1
  t = (x % 1).reshape(shape).astype("f4")
  w = w.take(x.astype(int), axis) * (1 - t) + w.take(np.ceil(x).astype(int), axis) * t
save_grid("uplift", np.rint(w * 1000))

# The C++ threshold and the web grids both start at the northwest corner.
threshold = np.load(native / "out/threshold.npy")
assert threshold.shape == dem.shape
save("connection", np.where(threshold > 1e20, 0, threshold).astype("<f4"))

timeline = read("timeline.json")
hydro = np.loadtxt(native / "inputs/hydrograph.csv", delimiter=",", skiprows=1)
places = {}
for line in (native / "inputs/places.txt").read_text().splitlines():
  x, y, name = line.split(" ", 2)
  places[name] = [int(float(x)), int(float(y))]

# The rest of the West, in steps of two meters. Only the picture uses it.
west = np.load(native / "inputs/west.npy")
bounds = json.loads((native / "inputs/west.json").read_text())
save_grid("west", np.rint(west / 2))
picture("light-west", lighting(west, bounds["res_m"], 6000, 60000), 78)
ring = np.load(ring_dir / "ring.npy")
frame = json.loads((ring_dir / "ring.json").read_text())
picture("light-ring", lighting(ring, frame["cell"], 2600, 45000), 72)

# Light at 90 m, and a small copy so the first view does not wait for it.
with rasterio.open(dem90) as src:
  assert src.res == (90, 90) and src.bounds.left == -200000 and src.bounds.top == 340000
  fine = src.read(1)
fine = fine[:rows * 3, :cols * 3]
light = lighting(fine, 90, 1400)
picture("light-basin", light, 72)
small = light[:light.shape[0] // 3 * 3].reshape(-1, 3, light.shape[1] // 3, 3).mean((1, 3))
picture("light-basin-small", small, 74)

# What the 270 m grid misses, in half meters, for ground the lake could reach. It sharpens the
# drawn shoreline to 90 m. Areas, volumes and local histories never read it.
h = dem.astype("f4") / 10


def spread(n, count):
  at = np.clip((np.arange(count) + .5) / 3 - .5, 0, n - 1)
  low = np.minimum(at.astype(int), n - 2)
  return low, (at - low).astype("f4")


i, ti = spread(rows, fine.shape[0])
j, tj = spread(cols, fine.shape[1])
upper = h[i][:, j] * (1 - tj) + h[i][:, j + 1] * tj
lower = h[i + 1][:, j] * (1 - tj) + h[i + 1][:, j + 1] * tj
rest = fine - (upper * (1 - ti[:, None]) + lower * ti[:, None])
band = (fine > 1266) & (fine < 1650)
code = np.where(band, np.clip(np.rint(rest * 2), -127, 127), 0) + 128
Image.fromarray(code.astype("u1")).save(target / "detail.webp", lossless=True, method=6)

info = dict(rows=rows, cols=cols, cell=grid["terrain"]["cell_km"],
            west=grid["terrain"]["x0_km"], north=grid["terrain"]["y1_km"],
            sites=places, hydro=hydro.tolist(),
            region=[west.shape[1], west.shape[0], bounds["x0"] / 1000, bounds["y1"] / 1000, bounds["res_m"] / 1000],
            ring=[frame["cols"], frame["rows"], frame["left"] / 1000, frame["top"] / 1000, frame["cell"] / 1000],
            nx=r["cols"], ny=r["rows"], levels=read("levels.json")["H"],
            points=timeline["keypoints"], steps=[[s["age"], s["H"], s["L"]] for s in timeline["steps"]])
(target / "lake.json").write_text(json.dumps(info, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
for path in sorted(target.iterdir()):
  print(f"{path.stat().st_size / 1e6:6.2f} MB  {path.name}")
