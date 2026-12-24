"""Bake the ground color of Day 5, Canyon Overlook, from aerial photographs.

  python day05_ground.py WORK

WORK is the folder that projects/canyon-overlook-3d/pipeline/fetch.py filled. The script writes day05-ground.webp, 10 m cells
over the whole scene, and day05-inset-ground.webp, 1 m cells around the overlook. A photograph from above sees little of a cliff
and has shadows of its own, so steep rock takes the color of the ground around it, and dark shadows are lifted.
"""
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import reproject
from scipy import ndimage

work = Path(sys.argv[1])
assets = Path(__file__).parents[2] / "projects/30-day-map-challenge-explorer/assets/explore"
info = json.loads((assets / "day05.json").read_text())
grid, inset = info["grid"], info["shade"]["inset"]


def photo(names, west, north, cell, cols, rows):
  """The photographs on one grid, linear light. Later names go on top."""
  out = np.zeros((3, rows, cols), "f4")
  for name in names:
    with rasterio.open(work / name) as f:
      for b in range(3):
        layer = np.zeros((rows, cols), "f4")
        reproject(rasterio.band(f, b + 1), layer, dst_crs=f.crs, dst_transform=rasterio.transform.from_origin(west, north, cell, cell),
                  resampling=Resampling.average if cell > f.res[0] else Resampling.bilinear)
        out[b] = np.where(layer > 0, layer, out[b])
  return (out.transpose(1, 2, 0) / 255) ** 2.2


def light(c):
  return c @ np.array([0.3, 0.59, 0.11], "f4")


def step(a, b, x):
  t = np.clip((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)


def bake(name, rgb, heights, cell, quality):
  lum = light(rgb)
  broad = ndimage.gaussian_filter(rgb, (60 / cell, 60 / cell, 0))
  tone = broad / np.maximum(light(broad), 0.02)[..., None]
  warm = tone * 0.6 + np.array([1.42, 0.90, 0.62], "f4") * 0.4
  gy, gx = np.gradient(ndimage.gaussian_filter(heights, 12 / cell), cell)
  steep = step(0.75, 1.5, np.hypot(gx, gy))[..., None]
  rock = warm * np.clip(0.17 + lum * 0.55, 0.14, 0.42)[..., None]
  brush = np.array([0.075, 0.075, 0.036], "f4") * (0.8 + lum[..., None] * 8)
  c = lum[..., None] + (rgb - lum[..., None]) * 1.35
  c = c + (brush - c) * (step(0.05, 0.012, lum) * 0.8)[..., None]
  c = c + (rock - c) * steep * 0.85
  out = np.rint(255 * np.clip(c, 0, 1) ** (1 / 2.2)).astype("u1")
  Image.fromarray(out).save(assets / name, quality=quality, method=6)
  print(name, out.shape, round((assets / name).stat().st_size / 1e6, 2), "MB")


with rasterio.open(work / "sight-10m.tif") as f, rasterio.open(work / "region.tif") as r:
  def heights(sources, west, north, cell, cols, rows):
    out = np.zeros((rows, cols), "f4")
    for s in sources:
      layer = np.full((rows, cols), np.nan, "f4")
      reproject(rasterio.band(s, 1), layer, dst_crs=s.crs, dst_transform=rasterio.transform.from_origin(west, north, cell, cell), dst_nodata=np.nan, resampling=Resampling.bilinear)
      out = np.where(np.isfinite(layer), layer, out)
    return out

  west, north = grid["x0"], grid["y0"] + grid["rows"] * grid["cell"]
  place = (west, north, grid["cell"], grid["cols"], grid["rows"])
  bake("day05-ground.webp", photo(["region-naip.tif", "mid-naip.tif"], *place), heights([r, f], *place), grid["cell"], 76)
  place = (grid["x0"] + inset["xa"], grid["y0"] + inset["yt"], 1, *inset["tex"])
  with rasterio.open(work / "near.tif") as n:
    bake("day05-inset-ground.webp", photo(["mid-naip.tif", "near-naip.tif"], *place), heights([f, n], *place), 1, 80)
