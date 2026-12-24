"""Pack the grids, rock layers, plants, sheets and photo for the page.

  python build.py SOURCE

Run fetch.py, layers.py, plants.py and inks.py first.
"""
from pathlib import Path
import gzip
import json
import math
import sys

import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import maximum_filter, minimum_filter

from frame import GRIDS, LIDAR, SHEETS, STAND, Ground

source, out = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "data"
east, north = STAND
ground = Ground(source)
# Names on the page, with how far around the mapped position to look for the summit. 0 keeps the mapped position.
PLACES = {"Shiva Temple": 400, "Isis Temple": 200, "Osiris Temple": 150, "Confucius Temple": 150, "Mencius Temple": 150, "Dragon Head": 150, "Humphreys Peak": 600, "Kendrick Peak": 600, "Sitgreaves Mountain": 600, "Bill Williams Mountain": 600,
  "Mount Floyd": 600, "Mount Trumbull": 600, "Mount Emma": 600, "Marsh Butte": 150, "Scylla Butte": 150, "Geikie Peak": 150, "Pollux Temple": 150, "Castor Temple": 150, "Scorpion Ridge": 150, "Sagittarius Ridge": 150, "Mount Huethawali": 150,
  "Fossil Mountain": 150, "Fan Island": 150, "Havasupai Point": 0, "Grand Scenic Divide": 0, "Steamboat Mountain": 150, "Dutton Point": 0, "Holy Grail Temple": 150, "Diana Temple": 150, "Tiyo Point": 0, "Cope Butte": 100, "The Colonnade": 100}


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

rocks = np.load(source / "layers.npy")
(out / "layers.gz").write_bytes(squeeze(halves(np.round(rocks))))
layers = dict(x=GRIDS["core"][0] - 320 - east, y=north - GRIDS["core"][1] - 320, cell=800, cols=rocks.shape[2], rows=rocks.shape[1], count=len(rocks))

mapped, turn, places = json.loads((source / "names.json").read_text()), Transformer.from_crs(4326, 26912, always_xy=True), []
for name, r in PLACES.items():
  if name not in mapped:
    print("not on the map:", name)
    continue
  x0, y0 = turn.transform(*mapped[name])
  x, y = (q.ravel() for q in np.meshgrid(np.arange(x0 - r, x0 + r + 1, 5.), np.arange(y0 - r, y0 + r + 1, 5.)))
  z = ground(x, y)
  i = np.nanargmax(z)
  places.append(dict(name=name, x=round(x[i] - east), y=round(north - y[i]), z=round(float(z[i]), 1)))

river = [[[round(x - east), round(north - y)] for x, y, *_ in line[::2] + line[-1:]] for line in json.loads((source / "river.json").read_text()) if len(line) > 3]

Image.open(source / "photo.png").resize((2048, 2048), Image.LANCZOS).save(out / "today.webp", quality=60, method=6)
# The three drawings, one above another, each at 2400 by 1360.
stack = Image.new("RGB", (2400, 4080))
for i, s in enumerate(SHEETS):
  stack.paste(Image.open(source / f"sheet{i + 1}.jpg").convert("RGB").crop(s["box"]).resize((2400, 1360), Image.LANCZOS), (0, 1360 * i))
stack.save(out / "sheets.webp", quality=74, method=6)
sheets = []
for s in SHEETS:
  left, top, right, bottom = s["box"]
  # Bearings of the left and right edges, then angles of the top and bottom edges at true height, in degrees.
  sheets.append([round(v, 3) for v in (s["start"] + left / s["scale"], s["start"] + right / s["scale"], (s["horizon"] - top) / s["scale"] / s["stretch"], (s["horizon"] - bottom) / s["scale"] / s["stretch"])])

# A strip of the skyline all the way around, for finding the way: 83 to 343 degrees, 4 above level to 10 below.
strip = Image.new("RGB", (2080, 112), (243, 217, 168))
for i, (left, right, top, bottom) in enumerate(sheets):
  image = stack.crop((0, 1360 * i, 2400, 1360 * (i + 1)))
  rows = [1360 * (top - a) / (top - bottom) for a in (4, -10)]
  strip.paste(image.crop((0, round(rows[0]), 2400, round(rows[1]))).resize((round((right - left) * 8), 112), Image.LANCZOS), (round((left - 83) * 8), 0))
strip.save(out / "strip.webp", quality=72, method=6)

near, wide = (np.load(source / f"plants-{n}.npz") for n in ("near", "wide"))
west, right, south, top, _ = LIDAR["near"]
outside = (wide["x"] < west) | (wide["x"] > right) | (wide["y"] < south) | (wide["y"] > top)
x, y, h, r = (np.concatenate([near[k], wide[k][outside]]) for k in "xyhr")
# On cliffs, returns above the ground model are often rock.
x0, y0, cell, cols, rows, _ = GRIDS["near4"]
a = np.load(source / "near4.npy")
relief = maximum_filter(a, 5) - minimum_filter(a, 5)
rough = relief[((y0 - y) / cell).astype(int).clip(0, rows - 1), ((x - x0) / cell).astype(int).clip(0, cols - 1)]
x, y = x - east, north - y
far = np.hypot(x, y)
keep = (h >= 1.2) & (rough < 17) & (far > 7)
print("left out:", int(((h >= 1.2) & (rough >= 17)).sum()), "on cliffs,", int(((h >= 1.2) & (far <= 7)).sum()), "within 7 m of the viewpoint")
x, y, h, r, far = (q[keep] for q in (x, y, h, r, far))
# With distance, only a sample is kept, and tall plants are kept more often.
some = np.random.default_rng(6).random(len(x)) < np.clip(1.25 - far / 2100, 0, 1) * np.clip(.35 + h / 5, 0, 1)
some &= (abs(x) < 1990) & (abs(y) < 1990)
order = np.argsort(far[some], kind="stable")
x, y, h, r = (q[some][order] for q in (x, y, h, r))
place = [np.round((q + 2000) * 10).astype("<u2").view("u1").reshape(-1, 2).T for q in (x, y)]
(out / "plants.gz").write_bytes(squeeze(b"".join(q.tobytes() for q in place) + np.round(h * 10).clip(0, 255).astype("u1").tobytes() + np.round(r * 10).clip(0, 255).astype("u1").tobytes()))

inks = json.loads((source / "inks.json").read_text())
lon, lat = Transformer.from_crs(26912, 4326, always_xy=True).transform(east, north)
scene = dict(station=dict(lat=round(lat, 5), lon=round(lon, 5), ground=round(float(ground([east], [north])[0]), 2)), grids=grids, plants=len(x), layers=layers, sheets=sheets, inks=inks["tones"], sky=inks["sky"], places=places, river=river)
(out / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))
print(len(x), "plants")
for p in places:
  print(p["name"], round(p["z"] * 3.28084), "feet,", round(math.hypot(p["x"], p["y"]) / 1609.344, 1), "miles, bearing", round(math.degrees(math.atan2(p["x"], -p["y"])) % 360))
