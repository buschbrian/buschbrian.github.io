# Where a point on the ground, or in the air above it, lands in a GOES-17 picture.
import numpy as np


def fwd(lon, lat, g, z=0.0):
    H, a, b, l0 = g
    lon, lat = np.radians(lon), np.radians(lat)
    pc = np.arctan(b * b / a / a * np.tan(lat))
    e2 = (a * a - b * b) / a / a
    rc = b / np.sqrt(1 - e2 * np.cos(pc) ** 2) + z
    sx = H - rc * np.cos(pc) * np.cos(lon - l0)
    sy = -rc * np.cos(pc) * np.sin(lon - l0)
    sz = rc * np.sin(pc)
    return np.arcsin(-sy / np.sqrt(sx * sx + sy * sy + sz * sz)), np.arctan(sz / sx)
