"""Bake sunlight and skylight into gray textures for the terrain.

A hillshade looks at one slope and one lamp, so valley floors come out as bright as summits.
This bake asks a better question for every cell: how much of the sky can it see?
For 32 compass directions it walks outward and finds the horizon angle. Everything above the
horizon is open sky and adds light. One more walk toward the sun gives soft cast shadows.
The page only has to read the result, so a phone gets the same light as a workstation.
"""
import math

import numba
import numpy as np
from scipy.ndimage import gaussian_filter

RELIEF = 3  # The page draws heights at three times their true size, so the light must match.
SUN = (315, 40)  # Degrees: from the northwest, 40 above the horizon.


@numba.njit(parallel=True, fastmath=True, cache=True)
def _light(z, coarse, nx, ny, nz, cell, reach, sun_az, sun_alt):
  rows, cols = z.shape
  out = np.zeros((rows, cols, 2), np.float32)
  turns = 32
  steps = np.array([d for d in (1, 2, 3, 5, 7, 10, 14, 20, 28, 40, 56, 80, 112, 160, 224) if d * cell <= reach], np.float32)

  def walk(r, c, dx, dy, distances):
    best = 0.0
    for d in distances:
      y, x = r + dy * d, c + dx * d
      if y < 0 or x < 0 or y > rows - 1 or x > cols - 1:
        break
      # Far steps read a smoothed copy, so a thin ridge between two steps is not missed.
      grid = coarse if d > 24 else z
      best = max(best, (grid[int(y + .5) if y + .5 < rows else rows - 1, int(x + .5) if x + .5 < cols else cols - 1] - z[r, c]) / (d * cell))
    return math.atan(best)

  fine = np.array([1 + i * .8 + i * i * .028 for i in range(80)], np.float32)
  fine = fine[fine * cell <= reach]
  for r in numba.prange(rows):
    for c in range(cols):
      sky = 0.0
      weight = 0.0
      for k in range(turns):
        az = k * 2 * math.pi / turns
        dx, dy = math.sin(az), -math.cos(az)
        h = walk(r, c, dx, dy, steps)
        # Light from one slice of sky on a tilted surface, from the horizon to straight up.
        facing = nx[r, c] * dx + ny[r, c] * dy
        slice_ = ((math.pi / 2 - h) / 2 - math.sin(2 * h) / 4) * facing + math.cos(h) ** 2 / 2 * nz[r, c]
        glow = 1 + .55 * math.cos(az - sun_az)  # The sky is brighter near the sun.
        sky += glow * max(slice_, 0)
        weight += glow * .5
      dx, dy = math.sin(sun_az), -math.cos(sun_az)
      h = walk(r, c, dx, dy, fine)
      lit = max(0.0, (nx[r, c] * dx + ny[r, c] * dy) * math.cos(sun_alt) + nz[r, c] * math.sin(sun_alt))
      edge = min(1.0, max(0.0, (sun_alt - h) / .22 + .35))
      out[r, c, 0] = lit * edge * edge * (3 - 2 * edge)
      out[r, c, 1] = sky / weight
  return out


def lighting(elevation, cell, broad, reach=30000):
  """Return light from 0 to 1. Flat open ground is about 0.6. broad is the size in meters of the large forms."""
  z = np.maximum(elevation, 0).astype("f4") * RELIEF

  def normals(surface):
    gy, gx = np.gradient(surface, cell)
    length = 1 / np.sqrt(gx * gx + gy * gy + 1)
    return -gx * length, -gy * length, length

  sun_az, sun_alt = (math.radians(v) for v in SUN)
  smooth = gaussian_filter(z, .6)
  nx, ny, nz = normals(smooth)
  baked = _light(smooth, gaussian_filter(z, 4), nx.astype("f4"), ny.astype("f4"), nz.astype("f4"), cell, reach, sun_az, sun_alt)
  # A second hillshade of the smoothed land keeps whole mountain ranges readable from far away.
  bx, by, bz = normals(gaussian_filter(z, broad / cell))
  form = (bx * math.sin(sun_az) - by * math.cos(sun_az)) * math.cos(sun_alt) + bz * math.sin(sun_alt)
  flat = math.sin(sun_alt)
  light = .50 * baked[..., 0] / flat + .50 * baked[..., 1] ** 1.25 + .26 * (form / flat - 1)
  return np.clip(.6 * light, 0, 1)
