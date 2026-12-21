"""Turn the light layers into the print colors: indigo where natural night sky leads, pale gold where towns lead."""
import json
import os
import sys

import geopandas as gpd
import numpy as np
import rasterio.features
from affine import Affine
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, ROOT
from relief import CELL, H, RES, W, X0, Y0, glow

STOPS = [(0.00, "#10162e"), (0.20, "#1f2850"), (0.40, "#454477"), (0.55, "#835c80"), (0.68, "#c0776a"), (0.82, "#eaae63"), (1.00, "#fff3d6")]
LOW, HIGH = -2.0, 1.7  # log10 of town light over natural night sky: 1/100 to 50 times


def srgb(hexcode):
    c = np.array([int(hexcode[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])


def ramp(n=1024):
    """Even steps in OKLab between the stops, returned as linear RGB."""
    lab = np.array([M2 @ np.cbrt(M1 @ srgb(c)) for _, c in STOPS])
    x = np.linspace(0, 1, n)
    q = np.stack([np.interp(x, [s for s, _ in STOPS], lab[:, i]) for i in range(3)], -1)
    return np.clip(((q @ np.linalg.inv(M2).T) ** 3) @ np.linalg.inv(M1).T, 0, 1).astype("f4")


def encode(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)


def masks(step):
    tr = Affine(RES * step, 0, X0, 0, -RES * step, Y0)
    shape = (H // step, W // step)
    st = gpd.read_file(f"zip://{DATA}/cb_state.zip")
    ut = st[st["STUSPS"] == "UT"].to_crs(26912)
    water = gpd.read_file(DATA / "water.geojson").to_crs(26912)
    water = water[water["FTYPE"].isin([390, 436])]
    return (rasterio.features.rasterize([(g, 1) for g in ut.geometry], shape, transform=tr, dtype="u1").astype("f4"),
            rasterio.features.rasterize([(g, 1) for g in water.geometry], shape, transform=tr, dtype="u1").astype("f4"))


def main(step):
    z = np.load(ROOT / "work" / "print_light.npz")
    take = lambda a: a[: H // step * step, : W // step * step].reshape(H // step, step, W // step, step).mean((1, 3)) if step > 1 else a
    natural, town, total = take(z["natural"]), take(z["town"]), take(z["total"])
    utah, water = masks(step)
    soft = gaussian_filter(utah, 1.2 / step)
    _, lights, _ = glow()
    shape = natural.shape
    lights = zoom(lights, (shape[0] / lights.shape[0], shape[1] / lights.shape[1]), order=1)
    middle = np.median(town[::7, ::7] / np.maximum(total[::7, ::7], 1e-6))
    lut = ramp()
    out = np.empty((*shape, 3), "u1")
    for r in range(0, shape[0], 1000):
        k = slice(r, r + 1000)
        t = np.clip((np.log10(np.maximum(total[k], 1e-3)) - LOW) / (HIGH - LOW), 0, 1)
        nat = (natural[k] / 0.93) ** 2.1
        by_town = 0.22 + 0.78 * np.clip(town[k] / np.maximum(total[k], 1e-6) / middle, 0, 3.6) ** 1.15
        w = np.clip(0.55 + 0.4 * t, 0, 0.88)
        s = nat * (1 - w) + nat ** 0.45 * by_town * w
        s = np.where(water[k] > 0.5, 0.62, s)
        colour = lut[(t * 0.97 * 1023).astype("u2")] * (0.10 + 0.98 * s)[..., None]
        core = 0.95 * np.maximum(lights[k] - 1.5, 0) / (lights[k] + 34)
        colour = colour * (1 - core[..., None]) + np.array([1.0, 0.93, 0.78], "f4") * core[..., None]
        grey = colour @ np.array([0.2126, 0.7152, 0.0722], "f4")
        outside = (colour * 0.55 + grey[..., None] * np.array([0.42, 0.46, 0.62], "f4")) * 0.42
        out[k] = (encode(outside + (colour - outside) * soft[k][..., None]) * 255 + 0.5).astype("u1")
    path = ROOT / "print" / ("base.png" if step == 1 else f"base-preview{step}.png")
    Image.fromarray(out).save(path, dpi=(300 / step, 300 / step))
    print(path, out.shape, "utah median", np.median(out[::5, ::5][utah[::5, ::5] > 0.5], 0))


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 1)
