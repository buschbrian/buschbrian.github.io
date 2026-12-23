"""Turn the source grids from fetch.py into the files the Moab exposure scene loads.

python build.py WORK            write ../local/web and ../data/scene.json
python build.py WORK check      only compare the drops with the posted maps
"""
import gzip
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from numba import njit, prange
from PIL import Image
from pyproj import Transformer
from scipy import ndimage

work, here = Path(sys.argv[1]), Path(__file__).parent
out = here.parent / "local/web"
plan = json.loads((here / "places.json").read_text())
REACH = 50    # meters: the drop is measured to the lowest ground this close
STAND = 35    # degrees: steeper ground does not count as a place to stand
SHADE = 90    # of 255: photographs this dark are in the shadow of a cliff, where plants and rock look alike
CLOSE = 100   # meters: each posted figure is the largest drop this close to the named point


def read(name):
  with rasterio.open(work / name) as f:
    a = f.read(1).astype("f4")
    assert not (a == f.nodata).any(), f"{name} has holes"
    return a, f.transform


@njit(parallel=True)
def lowest(z, r):
  """The lowest value inside a circle of r cells. Each row of the circle is a run, and a run is two table reads."""
  h, w = z.shape
  k = 1
  while 2 ** k <= 2 * r + 1:
    k += 1
  t = np.empty((k, h, w), np.float32)
  t[0] = z
  for i in range(1, k):
    s = 2 ** (i - 1)
    for y in prange(h):
      for x in range(w):
        t[i, y, x] = min(t[i - 1, y, x], t[i - 1, y, min(x + s, w - 1)])
  low = np.empty((h, w), np.float32)
  for y in prange(h):
    for x in range(w):
      m = 1e9
      for d in range(-r, r + 1):
        yy = y + d
        if yy < 0 or yy >= h:
          continue
        half = int(np.sqrt(r * r - d * d))
        a, b = max(x - half, 0), min(x + half, w - 1)
        i = 0
        while 2 ** (i + 1) <= b - a + 1:
          i += 1
        m = min(m, t[i, yy, a], t[i, yy, b - 2 ** i + 1])
      low[y, x] = m
  return low


@njit(parallel=True)
def openness(z, step, reach):
  """Share of the sky each cell sees, from the horizon in 16 directions."""
  h, w = z.shape
  sky = np.zeros((h, w), np.float32)
  for y in prange(h):
    for x in range(w):
      total = 0.0
      for a in range(16):
        dx, dy = np.cos(a * np.pi / 8), np.sin(a * np.pi / 8)
        top, d = 0.0, 1.0
        while d * step < reach:
          i, j = int(x + dx * d + 0.5), int(y + dy * d + 0.5)
          if i < 0 or j < 0 or i >= w or j >= h:
            break
          top = max(top, (z[j, i] - z[y, x]) / (d * step))
          d = d * 1.18 + 0.6
        total += 1 - top * top / (1 + top * top)
      sky[y, x] = total / 16
  return sky


def standable(z, step):
  gy, gx = np.gradient(z, step)
  return np.hypot(gx, gy) < np.tan(np.radians(STAND))


def drop(z, step, only=True):
  d = z - lowest(z, round(REACH / step))
  return np.where(standable(z, step), d, 0) if only else d


def block(a, n, how=np.mean):
  h, w = a.shape[0] // n * n, a.shape[1] // n * n
  return how(a[:h, :w].reshape(h // n, n, w // n, n, *a.shape[2:]), axis=(1, 3))


def crop(a, n):
  m = (a.shape[0] - n) // 2
  return a[m:m + n, m:m + n]


def pack(name, data):
  (out / name).write_bytes(gzip.compress(data, 9, mtime=0))


def save_grid(name, z, base, unit):
  """Whole numbers as the error of a guess (left + above - above left), high bytes and then low bytes. scene.js undoes it."""
  v = np.rint((z - base) / unit).astype("i4")
  v[:, 1:] = np.diff(v, axis=1)
  v[1:] = np.diff(v, axis=0)
  code = (v << 1) ^ (v >> 31)
  assert code.max() < 65536
  pack(name, (code >> 8).astype("u1").tobytes() + (code & 255).astype("u1").tobytes())


def gray(name, a, quality=82):
  Image.fromarray(np.clip(np.rint(a), 0, 255).astype("u1")).save(out / name, quality=quality, method=6)


def color(name, source, quality=78):
  with rasterio.open(work / source) as f:
    rgb = f.read([1, 2, 3]).transpose(1, 2, 0)
  Image.fromarray(rgb).save(out / name, quality=quality, method=6)
  return rgb.shape


def plants(name, source, z):
  """Plants in the photograph: small spots that are greener in infrared and darker than the ground around them.

  Three numbers each: x and y from the northwest corner in 1/40 m, and width in cm.
  """
  with rasterio.open(work / source) as f:
    r, g, b, n = f.read().astype("f4")
  cell = z.shape[0] / r.shape[0]
  index = (n - r) / (n + r + 1)
  light = (r + g + b) / 3
  around = lambda a: ndimage.gaussian_filter(a, 9 / cell)
  green = index - around(index)
  spot = ndimage.gaussian_filter(((green > 0.045) & (light < around(light) * 0.9) & (around(light) > SHADE)).astype("f4"), 0.6)
  mask = spot > 0.42
  inner = ndimage.distance_transform_edt(mask)
  smooth = ndimage.gaussian_filter(inner, 0.7)
  tops = mask & (smooth == ndimage.maximum_filter(smooth, size=5)) & (smooth > 0.35)
  y, x = np.nonzero(tops)
  wide = np.clip((inner[y, x] * 2 + 0.2) * cell, 0.7, 6.5)
  gy, gx = np.gradient(z)
  steep = np.hypot(gx, gy)[np.clip((y * cell).astype(int), 0, z.shape[0] - 1), np.clip((x * cell).astype(int), 0, z.shape[1] - 1)]
  keep = steep < 0.85
  data = np.stack([(x + 0.5) * cell * 40, (y + 0.5) * cell * 40, wide * 100], 1)[keep]
  pack(name, np.rint(data).astype("<u2").tobytes())
  print("  plants", len(data), "trees", int((data[:, 2] >= 190).sum()), flush=True)


def level(z, x0, y1, step, unit, name):
  base = float(np.floor(z.min()))
  save_grid(name + ".gz", z, base, unit)
  return {"west": x0, "north": y1, "step": step, "cols": z.shape[1], "rows": z.shape[0], "base": base, "unit": unit}


info = {"reach": REACH, "stand": STAND, "places": {}}
if len(sys.argv) < 3:
  out.mkdir(parents=True, exist_ok=True)
  (x0, y0, x1, y1), (fx0, fy0, fx1, fy1) = plan["region"], plan["far"]
  far, _ = read("far.tif")
  info["far"] = level(far, fx0, fy1, 200, 2, "far")
  color("far-ground.webp", "far-color.tif", 80)
  z, _ = read("region.tif")
  ground = block(z, 3)
  info["region"] = level(ground, x0, y1, 30, 1, "region")
  color("region-ground.webp", "region-naip.tif", 74)
  d = drop(z, 10, only=False)
  info["largest_10m"] = round(float(d[:, :6800].max()), 1)
  gray("region-drop.webp", block(d, 2, np.max), 80)
  spot = Transformer.from_crs(4326, 26912, always_xy=True)
  info["names"] = [[name, *(round(v) for v in spot.transform(lon, lat))] for name, lon, lat in plan["names"]]
  gray("region-sky.webp", 255 * openness(ground, 30, 9000), 80)

for p in plan["places"]:
  x, y = p["center"]
  near, t = read(p["id"] + "-1m.tif")
  d = drop(near, 1)
  h, w = near.shape
  yy, xx = np.mgrid[0:h, 0:w]
  east, north = t.c + xx + 0.5, t.f - yy - 0.5
  px, py = p.get("point", p["center"])
  inside = np.hypot(east - px, north - py) <= p.get("within", CLOSE)
  best = np.unravel_index(np.argmax(np.where(inside, d, 0)), d.shape)
  top = float(d[best])
  print(f"{p['id']:10} {top:6.1f} m {top / 0.3048:5.0f} ft  posted {p.get('posted')}  at {east[best]:.0f} {north[best]:.0f}", flush=True)
  if len(sys.argv) > 2:
    continue
  mid2, _ = read(p["id"] + "-2m.tif")
  mid = crop(block(mid2, 2), 2048)
  dm = crop(block(drop(mid2, 2), 2, np.max), 2048)
  n = crop(near, 1536)
  one = {"mid": level(mid, x - 4096, y + 4096, 4, 0.25, p["id"] + "-mid"), "near": level(n, x - 768, y + 768, 1, 0.05, p["id"] + "-near"),
         "edge": [float(east[best]), float(north[best])], "drop": round(top, 2)}
  gray(p["id"] + "-mid-drop.webp", dm)
  gray(p["id"] + "-near-drop.webp", crop(d, 1536), 90)
  gray(p["id"] + "-mid-sky.webp", 255 * openness(mid, 4, 3000), 80)
  gray(p["id"] + "-near-sky.webp", 255 * crop(openness(near, 1, 500), 1536), 85)
  color(p["id"] + "-mid-ground.webp", p["id"] + "-mid-naip.tif")
  color(p["id"] + "-near-ground.webp", p["id"] + "-near-naip.tif", 80)
  plants(p["id"] + "-plants.gz", p["id"] + "-near-naip.tif", n)
  info["places"][p["id"]] = one

if len(sys.argv) < 3:
  (here.parent / "data/scene.json").write_text(json.dumps(info, separators=(",", ":")) + "\n")
  print("total", round(sum(f.stat().st_size for f in out.iterdir()) / 1e6, 1), "MB")
