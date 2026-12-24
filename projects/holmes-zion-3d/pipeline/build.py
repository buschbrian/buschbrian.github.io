"""Pack the grids, plants, plate and photo for the page.

  python build.py SOURCE
"""
from pathlib import Path
import gzip
import json
import math
import sys

import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import maximum_filter, median_filter, minimum_filter

from frame import BOTTOM, CENTER, GRIDS, HORIZON, LEFT, LIDAR, MIDDLE, PER_DEGREE, RIGHT, STAND, TOP, Ground

source, here = Path(sys.argv[1]), Path(__file__).resolve().parent
out, explorer = here.parent / "data", here.parents[1] / "30-day-map-challenge-explorer/assets/explore/day06.json"
east, north = STAND
ground = Ground(source)


def squeeze(data):
  return gzip.compress(data, 9, mtime=0)


def halves(a):
  # High bytes, then low bytes, which pack better than pairs.
  a = np.asarray(a, "<u2")
  return (a >> 8).astype("u1").tobytes() + (a & 255).astype("u1").tobytes()


def pack(a):
  d = a.astype("i4")
  d[:, 1:] = np.diff(d, axis=1)
  d[1:] = np.diff(d, axis=0)
  d = (d << 1) ^ (d >> 31)
  assert d.max() < 65536
  return squeeze(halves(d))


grids = []
for name, (x, y, cell, cols, rows, step) in GRIDS.items():
  a = np.load(source / f"{name}.npy")
  base = float(np.floor(a.min()))
  (out / f"{name}.gz").write_bytes(pack(np.round((a - base) / step)))
  grids.append(dict(name=name, x=x - east, y=north - y, cell=cell, cols=cols, rows=rows, base=base, step=step))

# Each summit is the highest point near the published position of its name. The East Temple's lies farther from its top.
places, turn = [], Transformer.from_crs(4326, 32612, always_xy=True)
for name, (lon, lat) in json.loads((source / "names.json").read_text()).items():
  x0, y0 = turn.transform(lon, lat)
  r = 0 if name in ("Parunuweap Canyon", "Zion Canyon", "Rockville", "Springdale", "Grafton") else 900 if name == "The East Temple" else 200
  x, y = (q.ravel() for q in np.meshgrid(np.arange(x0 - r, x0 + r + 1, 5.), np.arange(y0 - r, y0 + r + 1, 5.)))
  z = ground(x, y)
  i = np.nanargmax(z)
  places.append(dict(name=name, x=round(x[i] - east), y=round(north - y[i]), z=round(float(z[i]), 1)))

old = json.loads(explorer.read_text())
river = [[[round(old["grid"]["x0"] + line[i] - east), round(north - old["grid"]["y0"] - line[i + 1])] for i in range(0, len(line), 2)] for line in old["river"]]

d = np.load(source / "skyline.npz")
use = (d["x"] > 214) & (d["x"] < 4612)
sky = [[round(CENTER + (x - MIDDLE) / PER_DEGREE, 2), round((HORIZON - y) / PER_DEGREE, 3)] for x, y in zip(d["x"][use][::3], median_filter(d["y"][use], 5)[::3])]

Image.open(source / "photo.png").save(out / "today.webp", quality=62, method=6)
drawing = Image.open(source / "plate.jpg").crop((LEFT, TOP, RIGHT, BOTTOM))
drawing.resize((3000, round(3000 * drawing.height / drawing.width)), Image.LANCZOS).save(out / "plate.webp", quality=80, method=6)

near, wide = (np.load(source / f"plants-{n}.npz") for n in ("near", "wide"))
west, right, south, top, _ = LIDAR["near"]
outside = (wide["x"] < west) | (wide["x"] > right) | (wide["y"] < south) | (wide["y"] > top)
x, y, h, r = (np.concatenate([near[k], wide[k][outside]]) for k in "xyhr")
# On cliffs, returns above the ground model are often rock.
x0, y0, _, cols, rows, _ = GRIDS["near1"]
a = np.load(source / "near1.npy")
relief = maximum_filter(a, 15) - minimum_filter(a, 15)
u, v = (x - x0).astype(int), (y0 - y).astype(int)
inside = (u >= 0) & (v >= 0) & (u < cols) & (v < rows)
rough = np.zeros(len(u))
rough[inside] = relief[v[inside], u[inside]]
x, y = x - east, north - y
far = np.hypot(x, y)
keep = (h >= 1.2) & (rough < 13) & (far > 9)
print("left out:", int(((h >= 1.2) & (rough >= 13)).sum()), "on cliffs,", int(((h >= 1.2) & (far <= 9)).sum()), "within 9 m of the viewpoint")
x, y, h, r, far = (q[keep] for q in (x, y, h, r, far))
# With distance, only a sample is kept, and tall plants are kept more often.
some = np.random.default_rng(6).random(len(x)) < np.clip(1.25 - far / 2100, 0, 1) * np.clip(.35 + h / 5, 0, 1)
order = np.argsort(far[some], kind="stable")
x, y, h, r = (q[some][order] for q in (x, y, h, r))
place = [np.round((q + 2000) * 10).astype("<u2").view("u1").reshape(-1, 2).T for q in (x, y)]
(out / "plants.gz").write_bytes(squeeze(b"".join(q.tobytes() for q in place) + np.round(h * 10).clip(0, 255).astype("u1").tobytes() + np.round(r * 10).clip(0, 255).astype("u1").tobytes()))

lon, lat = Transformer.from_crs(32612, 4326, always_xy=True).transform(east, north)
frame = dict(left=CENTER + (LEFT - MIDDLE) / PER_DEGREE, right=CENTER + (RIGHT - MIDDLE) / PER_DEGREE, top=(HORIZON - TOP) / PER_DEGREE, bottom=(HORIZON - BOTTOM) / PER_DEGREE)
scene = dict(station=dict(lat=round(lat, 5), lon=round(lon, 5), ground=round(float(ground([east], [north])[0]), 2)), grids=grids, plants=len(x), frame={k: round(v, 3) for k, v in frame.items()}, sky=sky, places=places, river=river)
(out / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))
for p in places[:4]:
  print(p["name"], round(p["z"] * 3.28084), "feet,", round(math.hypot(p["x"], p["y"]) / 1609.344, 1), "miles")
