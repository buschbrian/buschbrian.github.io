"""Render the print base: Utah relief at night, lit by the modeled sky glow. UTM zone 12N, 300 dots per inch."""
import os
import sys

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from pyproj import Transformer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, ROOT, grid, lit
from dem import mosaic, to_pixel

DEV = "cuda"
SCALE = 850000
INCHES = (24.0, 36.0)
BLEED = 0.125
CENTRE = (451500.0, 4316000.0)  # places the state in the upper part of the sheet
DPI = 300
RES = SCALE * 0.0254 / DPI  # metres per pixel
W, H = (int(round((v + 2 * BLEED) * DPI)) for v in INCHES)
X0, Y0 = CENTRE[0] - W * RES / 2, CENTRE[1] + H * RES / 2
SECTORS = 16
CELL = 450.0
EXAG = 1.9
Image.MAX_IMAGE_PIXELS = None


def terrain(pad):
    """Elevation on the sheet grid with a margin, metres."""
    w, h = W + 2 * pad, H + 2 * pad
    path = ROOT / "work" / f"terrain_{w}x{h}.npy"
    if path.exists():
        return np.load(path)
    inv = Transformer.from_crs(26912, 4326, always_xy=True)
    ex, ny = X0 - pad * RES, Y0 + pad * RES
    ring_x = np.r_[np.linspace(ex, ex + w * RES, 40), np.linspace(ex, ex + w * RES, 40), np.full(40, ex), np.full(40, ex + w * RES)]
    ring_y = np.r_[np.full(40, ny), np.full(40, ny - h * RES), np.linspace(ny, ny - h * RES, 40), np.linspace(ny, ny - h * RES, 40)]
    lo, la = inv.transform(ring_x, ring_y)
    dem, ox, oy = mosaic(lo.min() - 0.02, la.min() - 0.02, lo.max() + 0.02, la.max() + 0.02, 11)
    out = np.empty((h, w), "f4")
    src = torch.from_numpy(dem)[None, None]
    # a coarse lattice of exact positions, then linear between: the error is far below one pixel
    gy, gx = np.arange(0, h + 64, 64), np.arange(0, w + 64, 64)
    mx, my = np.meshgrid(ex + (gx + 0.5) * RES, ny - (gy + 0.5) * RES)
    lo, la = inv.transform(mx, my)
    px, py = to_pixel(la, lo, 11)
    lattice = torch.from_numpy(np.stack([px - ox, py - oy])[None]).double()
    full = F.interpolate(lattice, size=((len(gy) - 1) * 64 + 1, (len(gx) - 1) * 64 + 1), mode="bilinear", align_corners=True)[0, :, :h, :w]
    for r in range(0, h, 1024):
        q = full[:, r:r + 1024]
        g = torch.stack([(2 * q[0]) / dem.shape[1] - 1, (2 * q[1]) / dem.shape[0] - 1], -1).float()[None]
        out[r:r + 1024] = F.grid_sample(src, g, mode="bicubic", align_corners=False)[0, 0].numpy()
    np.save(path, out)
    return out


def glow(pad_cells=700):
    """Town light reaching each 450 m cell from 16 directions, and the lights themselves."""
    path = ROOT / "work" / "glow_field.npz"
    if path.exists():
        z = np.load(path)
        return z["field"], z["lights"], pad_cells
    z = np.load(DATA / "lights.npz")
    light, _ = lit(z["median"])
    tr = z["tr"]
    w, h = int(np.ceil(W * RES / CELL)) + 2 * pad_cells, int(np.ceil(H * RES / CELL)) + 2 * pad_cells
    inv = Transformer.from_crs(26912, 4326, always_xy=True)
    mx, my = np.meshgrid(X0 + (np.arange(w) - pad_cells + 0.5) * CELL, Y0 - (np.arange(h) - pad_cells + 0.5) * CELL)
    lo, la = inv.transform(mx, my)
    gx, gy = (lo - tr[2]) / tr[0], (la - tr[5]) / tr[4]
    g = torch.from_numpy(np.stack([2 * gx / light.shape[1] - 1, 2 * gy / light.shape[0] - 1], -1).astype("f4"))[None]
    r = F.grid_sample(torch.from_numpy(light)[None, None], g, mode="bilinear", align_corners=False)[0, 0].to(DEV)
    fy, fx = (torch.fft.fftfreq(n, 1 / n, device=DEV) for n in (h, w))
    dy, dx = torch.meshgrid(fy, fx, indexing="ij")
    d = (torch.hypot(dx, dy) * CELL / 1000).clamp(min=CELL / 1000)
    k = torch.where(d <= 300, d ** -(2.3 * (d / 350) ** 0.28), torch.zeros_like(d)) / 562.72
    bearing = torch.atan2(-dx, dy) % (2 * np.pi)  # direction from the ground cell back to the source
    rf = torch.fft.rfft2(r)
    field = []
    for s in range(SECTORS):
        c = 2 * np.pi * s / SECTORS
        off = torch.remainder(bearing - c + np.pi, 2 * np.pi) - np.pi
        part = (1 - off.abs() / (2 * np.pi / SECTORS)).clamp(min=0)
        part[0, 0] = 1 / SECTORS
        out = torch.fft.irfft2(rf * torch.fft.rfft2(k * part), s=(h, w))
        field.append(out[pad_cells:-pad_cells, pad_cells:-pad_cells].clamp(min=0).cpu().numpy().astype("f4"))
    field = np.stack(field)
    lights = r[pad_cells:-pad_cells, pad_cells:-pad_cells].cpu().numpy()
    np.savez(path, field=field, lights=lights)
    return field, lights, pad_cells


def shade(pad=256, tile=1536):
    """Two light layers: even night sky, and town light by direction with cast shadow."""
    z = terrain(pad)
    field, _, _ = glow()
    fld = torch.from_numpy(field).to(DEV)
    steps = np.unique(np.round(np.geomspace(1, pad - 8, 26)).astype(int))
    natural, town, total = (np.empty((H, W), "f4") for _ in range(3))
    for r in range(0, H, tile):
        for c in range(0, W, tile):
            rh, cw = min(tile, H - r), min(tile, W - c)
            e = torch.from_numpy(z[r:r + rh + 2 * pad, c:c + cw + 2 * pad] * EXAG).to(DEV)
            core = e[pad:pad + rh, pad:pad + cw]
            gy, gx = torch.gradient(e, spacing=RES)
            gx, gy = gx[pad:pad + rh, pad:pad + cw], -gy[pad:pad + rh, pad:pad + cw]
            n = 1 / torch.sqrt(1 + gx ** 2 + gy ** 2)
            ys = (torch.arange(r, r + rh, device=DEV) + 0.5) * RES / CELL
            xs = (torch.arange(c, c + cw, device=DEV) + 0.5) * RES / CELL
            my, mx = torch.meshgrid(2 * ys / fld.shape[1] - 1, 2 * xs / fld.shape[2] - 1, indexing="ij")
            f = F.grid_sample(fld[None], torch.stack([mx, my], -1)[None], mode="bicubic", align_corners=False)[0].clamp(min=0)
            sky = torch.zeros_like(core)
            lit_by = torch.zeros_like(core)
            for a in range(32):
                b = 2 * np.pi * a / 32
                sx, sy = np.sin(b), -np.cos(b)
                hor = torch.zeros_like(core)
                for s in steps:
                    ox, oy = int(round(sx * s)), int(round(sy * s))
                    dist = np.hypot(ox, oy) * RES
                    if dist == 0:
                        continue
                    hor = torch.maximum(hor, (e[pad + oy:pad + oy + rh, pad + ox:pad + ox + cw] - core) / dist)
                sky += 1 - hor / torch.sqrt(1 + hor ** 2)
                amount = f[a // 2] if a % 2 == 0 else (f[a // 2] + f[(a // 2 + 1) % SECTORS]) / 2
                for elev, share in ((5, 0.3), (14, 0.4), (32, 0.3)):
                    t = np.tan(np.radians(elev))
                    facing = (n * ((gy * sy - gx * sx) * np.cos(np.radians(elev)) + np.sin(np.radians(elev)))).clamp(min=0)
                    clear = ((t - hor) / (0.35 * t) + 0.5).clamp(0, 1)
                    lit_by += share * amount * facing * clear / np.sin(np.radians(20))
            natural[r:r + rh, c:c + cw] = (sky / 32).cpu().numpy()
            town[r:r + rh, c:c + cw] = (lit_by / 2).cpu().numpy()
            total[r:r + rh, c:c + cw] = f.sum(0).cpu().numpy()
    return natural, town, total


if __name__ == "__main__":
    n, t, a = shade()
    np.savez(ROOT / "work" / "print_light.npz", natural=n, town=t, total=a)
    print("sheet", W, H, "metres per pixel", round(RES, 2), "ALR", float(a.min()), float(np.median(a)), float(a.max()))
