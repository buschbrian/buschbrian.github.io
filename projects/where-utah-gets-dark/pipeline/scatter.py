"""Shape of the glow of one town on the sky, from single scattering in a clean atmosphere.

The published function (common.weight) gives the hemisphere average for a town at a distance. It does not say where
on the sky the light sits. This module spreads that same total over elevation and azimuth. It uses the emission
function and ground values in the paper (Garstang: ground reflection 0.15, direct uplight 0.10).
"""
import numpy as np

EARTH = 6371.0
G, F = 0.15, 0.10
H_AIR, H_DUST = 8.0, 1.5  # scale heights, km
TAU_AIR, TAU_DUST = 0.09, 0.05  # vertical optical depth near 2 km elevation, clean desert air
ELEV = np.concatenate([np.arange(0.25, 10, 0.5), np.arange(10.5, 30, 1.0), np.arange(32, 91, 4.0)])
AZIM = np.arange(0, 181, 1.0)
RINGS = np.geomspace(0.45, 300, 41)  # ring edges, km


def _tau(h1, h2, length, tau, scale):
    """Optical depth on a straight path between heights h1 and h2."""
    dh = h2 - h1
    flat = np.abs(dh) < 1e-3
    mean = np.where(flat, np.exp(-h1 / scale), scale * (np.exp(-h1 / scale) - np.exp(-h2 / scale)) / np.where(flat, 1, dh))
    return tau / scale * mean * length


def shape(distance):
    """Relative sky brightness, [elevation, azimuth offset], for a source at distance (km)."""
    e = np.radians(ELEV)[:, None, None]
    a = np.radians(AZIM)[None, :, None]
    s = np.geomspace(0.05, 600, 260)[None, None, :]
    x, y, z = s * np.cos(e) * np.cos(a), s * np.cos(e) * np.sin(a), s * np.sin(e)
    t = distance / EARTH
    sx, sz = EARTH * np.sin(t), EARTH * (np.cos(t) - 1)
    height = np.sqrt(x ** 2 + y ** 2 + (z + EARTH) ** 2) - EARTH
    dx, dy, dz = x - sx, y, z - sz
    r = np.sqrt(dx ** 2 + dy ** 2 + dz ** 2)
    up = (dx * np.sin(t) + dz * np.cos(t)) / r  # cosine of the zenith angle at the source
    psi = np.arccos(np.clip(up, -1, 1))
    emit = np.where(up > 0, 2 * G * (1 - F) * up + 0.554 * F * psi ** 4, 0)
    cos_scatter = -(dx * x + dy * y + dz * z) / (r * s)  # light leaves the source along d and reaches the eye along -s
    rayleigh = 3 / (16 * np.pi) * (1 + cos_scatter ** 2)
    g = 0.75
    dust = (1 - g * g) / (4 * np.pi * (1 + g * g - 2 * g * cos_scatter) ** 1.5)
    beta = TAU_AIR / H_AIR * np.exp(-height / H_AIR) * rayleigh + TAU_DUST / H_DUST * np.exp(-height / H_DUST) * dust
    path = _tau(0, height, s, TAU_AIR, H_AIR) + _tau(0, height, s, TAU_DUST, H_DUST)
    path = path + _tau(0, height, r, TAU_AIR, H_AIR) + _tau(0, height, r, TAU_DUST, H_DUST)
    f = emit * beta * np.exp(-path) / (r ** 2 + 0.05)
    out = np.trapezoid(f, s[0, 0], axis=-1)
    return out


def kernels():
    """Per ring, the brightness in units of the natural average sky for an ALR of 1 from that ring."""
    mids = np.sqrt(RINGS[1:] * RINGS[:-1])
    de = np.gradient(ELEV)
    out = []
    for d in mids:
        k = shape(d)
        full = np.concatenate([k, k[:, -2:0:-1]], axis=1)  # 360 one-degree azimuth steps
        mean = (full.mean(1) * np.cos(np.radians(ELEV)) * np.radians(de)).sum()
        out.append(full / mean)
    return mids, np.array(out, "f4")
