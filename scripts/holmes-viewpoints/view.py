"""Draw what the terrain model shows from a point, as Holmes's plates do: equal steps across are equal bearings."""
import numpy as np

from ground import BEND

D = np.unique(np.concatenate([np.arange(60, 2000, 6), np.geomspace(2000, 150000, 2600)])).astype("f8")


def look(ground, x, y, z, center, width, ppd=20, up=3, down=-32, start=60):
  b = np.arange(center - width / 2, center + width / 2, 1 / ppd)
  d = D[D >= start]
  s, c = np.sin(np.radians(b)), np.cos(np.radians(b))
  X, Y = x + d[:, None] * s, y + d[:, None] * c
  H = ground(X, Y)
  high = np.maximum.accumulate(np.degrees(np.arctan2(H - z - BEND * d[:, None] ** 2, d[:, None])), 0)
  rows = up - np.arange(round((up - down) * ppd)) / ppd
  i = np.stack([np.searchsorted(high[:, j], rows) for j in range(len(b))], 1)
  sky, j = i >= len(d), np.arange(len(b))[None]
  i = i.clip(0, len(d) - 1)
  return d[i], sky, X[i, j], Y[i, j], H[i, j]


def shade(ground, d, sky, X, Y, sun=250):
  gx, gy = (ground(X + 20, Y) - ground(X - 20, Y)) / 40, (ground(X, Y + 20) - ground(X, Y - 20)) / 40
  a, t = np.radians(sun), np.radians(35)
  light = (np.sin(t) - np.cos(t) * (gx * np.sin(a) + gy * np.cos(a))) / np.sqrt(1 + gx * gx + gy * gy)
  haze = np.exp(-d / 45000)
  v = (60 + 150 * light.clip(0, 1)) * haze + 225 * (1 - haze)
  edge = np.zeros(d.shape, bool)
  edge[1:] = abs(np.diff(np.log(d), axis=0)) > .1
  return np.where(sky, 250, np.where(edge, 20, v)).clip(0, 255).astype("u1")
