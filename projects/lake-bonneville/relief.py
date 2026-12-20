import numpy as np


# Fixed northwest sun. Bake horizon occlusion and terrain shadows at source resolution.
def lighting(elevation, step, basin):
  z = np.maximum(elevation, 0) * (3 / step)
  rows, cols = z.shape
  if basin:
    for axis in (1, 0):
      edge = np.pad(z, ((1, 1), (1, 1)), mode="edge")
      z = (edge[:-2, 1:-1] + z + edge[2:, 1:-1]) / 3 if axis == 0 else (
          edge[1:-1, :-2] + z + edge[1:-1, 2:]) / 3
  steps = [1, 2, 3, 4, 6, 8, 11, 16, 22, 32]
  if basin:
    steps += [45, 64, 90, 128]
  pad = steps[-1]
  edge = np.pad(z, pad, mode="edge")

  def sample(x, y):
    return edge[pad + y:pad + y + rows, pad + x:pad + x + cols]

  sky = np.ones_like(z)
  for sx, sy in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1)]:
    slope = np.zeros_like(z)
    for distance in steps:
      k = round(distance / np.hypot(sx, sy))
      np.maximum(slope, (sample(sx * k, sy * k) - z) / distance, out=slope)
    sky -= slope / np.sqrt(1 + slope * slope) / 8

  # The native sun gains one unit of height for each unit west.
  obstruction = np.zeros_like(z)
  for i in range(1, 29 if basin else 12):
    j = i * 38 / 62
    a = sample(-i, -int(j))
    b = sample(-i, -int(j) - 1)
    np.maximum(obstruction, a + (b - a) * (j % 1) - z - i, out=obstruction)
  shadow = 1 - (.48 if basin else 1) * np.clip((obstruction - .10) / .40, 0, 1)
  dy, dx = np.gradient(z)
  up = 1 / np.sqrt(1 + dx * dx + dy * dy)
  sun = np.maximum(0, (.62 * dx + .38 * dy + .62) * up / np.sqrt(.62**2 * 2 + .38**2))
  ambient, diffuse, direct = (.12, .40, .70) if basin else (.10, .36, .78)
  intensity = ambient + diffuse * (.5 + .5 * up) * sky + direct * sun * shadow
  return np.rint(np.clip(intensity * 200, 0, 255)).astype("u1")
