"""Turn the grids from fetch.py and sight.py into the files the Canyon Overlook scene loads.

python build.py WORK               write ../local/web and ../data/scene.json
python build.py WORK trees trail   only these parts, out of far, region, mid, near, photos, trees and trail

The parts do not depend on each other, so they run side by side. trail comes last, because it also writes scene.json.
"""
import gzip
import json
import sys
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import laspy
import numpy as np
import rasterio
from numba import njit, prange
from PIL import Image
from scipy import ndimage

work, here = Path(sys.argv[1]), Path(__file__).parent
out = here.parent / "local/web"
out.mkdir(parents=True, exist_ok=True)
(here.parent / "data").mkdir(exist_ok=True)
plan = json.loads((here / "plan.json").read_text())
sight = json.loads((work / "sight.json").read_text())
day = json.loads((here.parent.parent / "30-day-map-challenge-explorer/assets/explore/day05.json").read_text())


def read(name, band=1):
  with rasterio.open(work / name) as f:
    a = f.read(band).astype("f4")
    a[a == f.nodata] = np.nan
    return a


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


def block(a, n):
  h, w = a.shape[0] // n * n, a.shape[1] // n * n
  return a[:h, :w].reshape(h // n, n, w // n, n).mean(axis=(1, 3))


def pack(name, data):
  (out / name).write_bytes(gzip.compress(data, 9, mtime=0))


def level(name, z, box, step, unit):
  """Whole numbers as the error of a guess (left + above - above left), high bytes and then low bytes. unpack() in model.js undoes it."""
  assert np.isfinite(z).all(), f"{name} has holes"
  base = float(np.floor(z.min()))
  v = np.rint((z - base) / unit).astype("i4")
  v[:, 1:] = np.diff(v, axis=1)
  v[1:] = np.diff(v, axis=0)
  code = (v << 1) ^ (v >> 31)
  assert code.max() < 65536
  pack(name + ".gz", (code >> 8).astype("u1").tobytes() + (code & 255).astype("u1").tobytes())
  if name != "far":  # the far land is only seen through haze
    Image.fromarray(np.rint(255 * openness(z, step, step * 700)).astype("u1")).save(out / f"{name}-sky.webp", quality=80, method=6)
  return {"west": box[0], "north": box[3], "step": step, "cols": z.shape[1], "rows": z.shape[0], "base": base, "unit": unit}


def color(name, source, quality):
  with rasterio.open(work / source) as f:
    rgb = f.read([1, 2, 3]).transpose(1, 2, 0)
  Image.fromarray(rgb).save(out / name, quality=quality, method=6)


def filled(fine, coarse):
  """Lidar where there is lidar, and the 10 m model where there is none."""
  have = np.isfinite(fine)
  share = np.clip(ndimage.distance_transform_edt(have) / 15, 0, 1)
  return np.where(have, np.nan_to_num(fine) * share + coarse * (1 - share), coarse).astype("f4")


def trees(z, box):
  """Plants that the lidar survey calls vegetation, with the height it measured.

  A plant is the highest vegetation return within about 1.5 m, at least 0.8 m above the ground, where the aerial photograph is
  also green in the infrared. Four numbers each: x and y from the northwest corner in 1/16 m, height and width in cm.
  """
  west, south, east, north = box
  cell = 0.5
  high = np.zeros((int((north - south) / cell), int((east - west) / cell)), np.float32)

  def one(path):
    """The vegetation returns of one tile, read in pieces so that it does not fill the memory."""
    found = []
    with laspy.open(path) as f:
      for p in f.chunk_iterator(5_000_000):
        x, y = np.asarray(p.x), np.asarray(p.y)
        keep = np.isin(np.asarray(p.classification), (3, 4, 5)) & (x > west) & (x < east) & (y > south) & (y < north)
        x, y, h = x[keep] - west, north - y[keep], np.asarray(p.z)[keep]
        h = h - ndimage.map_coordinates(z, [y - 0.5, x - 0.5], order=1, mode="nearest")
        ok = (h > 0.8) & (h < 26)
        found.append(((y[ok] / cell).astype("i4"), (x[ok] / cell).astype("i4"), h[ok].astype("f4")))
    return found

  with ThreadPoolExecutor(4) as pool:
    for found in pool.map(one, sorted(work.glob("USGS_LPC*.laz"))):
      for j, i, h in found:
        np.maximum.at(high, (j, i), h)
  r, n = read("near-naip.tif", 1), read("near-naip.tif", 4)
  green = ndimage.gaussian_filter((n - r) / (n + r + 1), 0.8)
  smooth = ndimage.gaussian_filter(high, 1.0)
  top = (high > 0.8) & (smooth == ndimage.maximum_filter(smooth, size=5))
  j, i = np.nonzero(top)
  tall = ndimage.maximum_filter(high, size=3)[j, i]
  crown = ndimage.uniform_filter((high > 0.8).astype("f4"), 9)[j, i]  # how full the 4.5 m around it is
  px = float(east - west) / r.shape[1]
  alive = green[np.minimum((j * cell / px).astype(int), r.shape[0] - 1), np.minimum((i * cell / px).astype(int), r.shape[1] - 1)]
  gy, gx = np.gradient(ndimage.gaussian_filter(z, 1.5))
  steep = np.hypot(gx, gy)[np.minimum((j * cell).astype(int), z.shape[0] - 1), np.minimum((i * cell).astype(int), z.shape[1] - 1)]
  keep = (alive > 0.02) & (steep < 1.6)
  wide = np.clip(0.6 + tall * 0.45 + crown * 1.2, 0.8, 5.5)
  data = np.stack([(i + 0.5) * cell * 16, (j + 0.5) * cell * 16, tall * 100, wide * 100], 1)[keep]
  pack("trees.gz", np.rint(data).astype("<u2").tobytes())
  print("trees", len(data), "of", len(i), "median height", np.median(tall[keep]), "alive quantiles", np.percentile(alive, [5, 25, 50, 75, 95]).round(3), flush=True)


def path(box, cell=0.5):
  """Distance to the trail, so the page can draw its tread: 255 on the line, 0 at 4 m."""
  west, south, east, north = box
  a = np.ones((int((north - south) / cell), int((east - west) / cell)), bool)
  line = np.array(day["trail"]) + [day["grid"]["x0"], day["grid"]["y0"]]
  for (x0, y0), (x1, y1) in zip(line, line[1:]):
    for t in np.linspace(0, 1, int(np.hypot(x1 - x0, y1 - y0) / 0.2) + 2):
      a[int((north - (y0 + (y1 - y0) * t)) / cell), int((x0 + (x1 - x0) * t - west) / cell)] = False
  d = ndimage.distance_transform_edt(a) * cell
  Image.fromarray(np.rint(255 * np.clip(1 - d / 4, 0, 1)).astype("u1")).save(out / "path.png", optimize=True)


def far():
  return level("far", read("far.tif"), plan["far"], 200, 2)


def region():
  return level("region", read("region.tif"), plan["region"], 20, 0.5)


def mid():
  down = ndimage.zoom(read("mid-10m.tif"), 5, order=1, grid_mode=True, mode="nearest")
  return level("mid", block(filled(read("mid.tif"), down), 2), plan["mid"], 4, 0.2)


def near():
  return level("near", read("near.tif"), plan["near"], 1, 0.1)


def photos():
  for name, quality in (("region", 72), ("mid", 78), ("near", 80)):
    color(f"{name}-ground.webp", f"{name}-naip.tif", quality)


def plants():
  trees(read("near.tif"), plan["near"])


def trail(info):
  line = np.array(day["trail"]) + [day["grid"]["x0"], day["grid"]["y0"]]
  low, high = np.floor(line.min(0) / 10) * 10 - 10, np.ceil(line.max(0) / 10) * 10 + 10
  info["path"] = [int(v) for v in (*low, *high)]
  path(info["path"])
  info["trail"] = line.round(2).tolist()
  first = np.load(work / "first.npy")
  # Four 2 m cells to one: the place where a second one of the four comes into view, or never.
  h, w = first.shape[0] // 2, first.shape[1] // 2
  f = np.sort(first[: h * 2, : w * 2].reshape(h, 2, w, 2).transpose(0, 2, 1, 3).reshape(h, w, 4), axis=2)[:, :, 1]
  ys, xs = np.nonzero(f < 255)
  top, bottom, left, right = ys.min() - 2, ys.max() + 3, xs.min() - 2, xs.max() + 3
  Image.fromarray(f[top:bottom, left:right]).save(out / "first.png", optimize=True)
  info["first"] = {"west": sight["west"] + float(left) * 4, "north": sight["north"] - float(top) * 4, "step": 4, "cols": int(right - left), "rows": int(bottom - top)}
  info["rim"], info["union"], info["rim_only"] = sight["rim"], sight["union"], sight["rim_only"]
  info["walk"] = [[s, round(x, 2), round(y, 2), g, a, only] for (s, x, y, g), (a, only) in zip(sight["walk"], sight["area"])]
  info["peaks"] = [[p["name"], round(p["x"] + day["grid"]["x0"], 1), round(p["y"] + day["grid"]["y0"], 1)] for p in day["summits"]]


if __name__ == "__main__":
  listing = here.parent / "data/scene.json"
  info = json.loads(listing.read_text()) if listing.exists() else {}
  parts = {"far": far, "region": region, "mid": mid, "near": near, "photos": photos, "trees": plants}
  asked = sys.argv[2:] or [*parts, "trail"]
  with ProcessPoolExecutor(4) as pool:
    jobs = {name: pool.submit(parts[name]) for name in asked if name != "trail"}
    for name, job in jobs.items():
      made = job.result()
      if made:
        info[name] = made
  if "trail" in asked:
    trail(info)
  listing.write_text(json.dumps(info, separators=(",", ":")) + "\n")
  print("total", round(sum(f.stat().st_size for f in out.iterdir()) / 1e6, 1), "MB")
