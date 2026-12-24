"""Measure the colors and the light of the three sheets.

  python inks.py SOURCE

Every point of a sheet is matched to the ground it shows and so to a rock layer. The colors of each layer go into
three tones: shade, cliff and slope. Then the script asks which place of the sun best explains the dark parts of a sheet.
"""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, grey_closing, map_coordinates

from frame import BEND, EYE, GRIDS, SHEETS, STAND, Ground, rock

source = Path(sys.argv[1])
STEP = 6


def seen(k):
  """The ground behind a grid of points on sheet k: east, north, distance, layer and whether there is any."""
  ground, s = Ground(source), SHEETS[k]
  left, _, right, bottom = s["box"]
  column, row = np.arange(left + 30, right - 30, STEP), np.arange(round(s["horizon"]) - 60, bottom - 20, STEP)
  bearing = np.radians(s["start"] + column / s["scale"])
  reach = np.concatenate([np.arange(10, 400, 2.), np.arange(400, 3000, 5.), np.arange(3000, 14000, 10.), np.arange(14000, 40000, 30.)])
  x, y = STAND[0] + reach[:, None] * np.sin(bearing), STAND[1] + reach[:, None] * np.cos(bearing)
  z = ground(x, y)
  eye = ground([STAND[0]], [STAND[1]])[0] + EYE
  high = np.maximum.accumulate(np.degrees(np.arctan2(z - eye - BEND * reach[:, None] ** 2, reach[:, None])), 0)
  angle = (s["horizon"] - row) / s["scale"] / s["stretch"]
  i, c = np.stack([np.argmax(high >= a, 0) for a in angle]), np.arange(len(column))[None]
  layer = rock(np.load(source / "layers.npy"), x[i, c].ravel(), y[i, c].ravel(), z[i, c].ravel()).reshape(i.shape)
  return x[i, c], y[i, c], reach[i], layer, high[-1][None] >= angle[:, None], row, column


def tones(k, x, y, d, layer, ok, row, column):
  image = np.asarray(Image.open(source / f"sheet{k + 1}.jpg").convert("RGB"), "f4")
  # Closing takes out the thin black lines and leaves the tints.
  clean = np.stack([gaussian_filter(grey_closing(image[..., i], 9), 2) for i in range(3)], -1)[row[:, None], column[None]]
  light, out = clean @ [.3, .59, .11], []
  for n in range(11):
    m = ok & (layer == n) & (d > (1200 if n else 6000)) & (d < 16000)
    if m.sum() < 300:
      out.append(None)
      continue
    # Shade is the darkest part of a layer, slopes the lightest, and cliffs the reddest part in between.
    red, level = clean[..., 0] / clean[..., 1], np.percentile(light[m], [5, 20, 25, 85, 78, 96])
    middle = m & (light >= level[2]) & (light <= level[3])
    parts = m & (light >= level[0]) & (light <= level[1]), middle & (red >= np.percentile(red[middle], 82)), m & (light >= level[4]) & (light <= level[5])
    out.append([np.median(clean[p], 0).round().astype(int).tolist() for p in parts])
  return out


def sky(k):
  """Blurred colors of the sky, from the horizon to the top of the sheet, at eight places across it."""
  s = SHEETS[k]
  image = np.asarray(Image.open(source / f"sheet{k + 1}.jpg").convert("RGB"), "f4")
  left, top, right, _ = s["box"]
  rows = np.linspace(min(s["horizon"], 600) - 25, top + 25, 6).astype(int)
  columns = np.linspace(left + 200, right - 200, 8).astype(int)
  return [[np.median(image[r - 14:r + 14, c - 180:c + 180], (0, 1)).astype(int).tolist() for c in columns] for r in rows]


def sun(k, x, y, d, layer, ok, row, column):
  west, north, cell, cols, rows, _ = GRIDS["canyon"]
  land = np.load(source / "canyon.npy").reshape(640, 4, 640, 4).mean((1, 3))
  size = cell * 4
  gy, gx = np.gradient(land, size)
  normal = np.stack([-gx, gy, np.ones_like(land)], -1)
  normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
  r, c = (north - y) / size - .5, (x - west) / size - .5
  use = ok & (r > 1) & (r < 638) & (c > 1) & (c < 638) & (d > 1500)

  def detail(a):
    a = gaussian_filter(a, 1.5)
    return a - gaussian_filter(np.where(use, a, 0), 30) / np.maximum(gaussian_filter(use.astype(float), 30), .05)

  scan = gaussian_filter(np.asarray(Image.open(source / f"sheet{k + 1}.jpg").convert("L"), float), 5)
  plate, base = detail(scan[row[:, None], column[None]]), np.mgrid[:640, :640]
  # Take out the mean of each layer, so that the light is not confused with the color of the rock.
  for n in range(11):
    plate[use & (layer == n)] -= plate[use & (layer == n)].mean() if (use & (layer == n)).any() else 0
  best = []
  for a in range(0, 360, 15):
    for b in (8, 20, 35, 50):
      s, t = np.radians(a), np.radians(b)
      light = np.clip(normal @ np.array([np.sin(s) * np.cos(t), np.cos(s) * np.cos(t), np.sin(t)]), 0, 1)
      shade = np.zeros(land.shape, bool)
      for m in np.concatenate([np.arange(1.5, 20, 1.5), np.arange(20, 120, 5)]):
        v, u = np.round(base[0] - m * np.cos(s)).astype(int).clip(0, 639), np.round(base[1] + m * np.sin(s)).astype(int).clip(0, 639)
        shade |= land[v, u] > land + m * size * np.tan(t) + 4
      model = detail(map_coordinates(light * ~shade, [r.clip(0, 639), c.clip(0, 639)], order=1))
      best.append((round(float(np.corrcoef(model[use], plate[use])[0, 1]), 3), a, b))
  return sorted(best, reverse=True)


def sheet(k):
  found = seen(k)
  return tones(k, *found), sky(k), sun(k, *found)


if __name__ == "__main__":
  with ProcessPoolExecutor(3) as pool:
    result = list(pool.map(sheet, range(3)))
  for k, (_, _, best) in enumerate(result):
    print(f"sheet {k + 1}: best suns, as correlation, bearing and height", *best[:5], "worst", best[-1])
  # One set of tones for the page, the mean of the sheets that show a layer.
  all_ = [[r[0][n] for r in result if r[0][n]] for n in range(11)]
  mean = [np.mean(a, 0).round().astype(int).tolist() if a else None for a in all_]
  for n, m in enumerate(mean):
    print(n, m, "sheets", len(all_[n]))
  (source / "inks.json").write_text(json.dumps(dict(tones=mean, sheets=[r[0] for r in result], sky=[r[1] for r in result])))
