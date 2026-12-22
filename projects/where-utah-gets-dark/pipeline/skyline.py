"""Trace the land seen from a viewpoint in every direction, and light it with the modeled sky."""
import csv
import json
import os
import sys

import numpy as np
import torch
import torch.nn.functional as F

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import DATA, WORK
from dem import mosaic, to_pixel
from scatter import ELEV

DEV = "cuda" if torch.cuda.is_available() else "cpu"
EARTH = 6371000.0
LEVELS = [(15, 1800.0), (13, 11000.0), (11, 48000.0), (9, 200000.0)]  # tile zoom, used out to (m)
LOW, HIGH = -40.0, 35.0  # degrees above the level horizon
EYE = 1.8


def stand(lat, lon, reach):
    """Move an overlook to the highest ground within reach (m), so a mapped point on a cliff face is on the rim."""
    if not reach:
        return lat, lon
    dlat, dlon = np.degrees(reach / EARTH), np.degrees(reach / EARTH / np.cos(np.radians(lat)))
    dem, ox, oy = mosaic(lon - dlon, lat - dlat, lon + dlon, lat + dlat, 15)
    la, lo = np.meshgrid(np.linspace(lat - dlat, lat + dlat, 41), np.linspace(lon - dlon, lon + dlon, 41), indexing="ij")
    px, py = to_pixel(la, lo, 15)
    z = dem[(py - oy).astype(int), (px - ox).astype(int)]
    z = np.where(np.hypot((la - lat) / dlat, (lo - lon) / dlon) <= 1, z, -1e9)
    i = np.unravel_index(z.argmax(), z.shape)
    return float(la[i]), float(lo[i])


def trace(lat, lon, width=4096, eye=EYE, step=0.0022, near=6.0):
    """Return distance (km), surface normal (east, north, up) and skyline angle per bearing."""
    per_deg = width / 360
    rows = int(round((HIGH - LOW) * per_deg))
    angles = HIGH - (torch.arange(rows, device=DEV) + 0.5) / per_deg
    az = torch.deg2rad((torch.arange(width, device=DEV) + 0.5) / per_deg)
    dist = torch.tensor(near * (1 + step) ** np.arange(int(np.log(200000 / near) / np.log(1 + step))), device=DEV, dtype=torch.float32)
    ground = None
    elevations, slopes = [], []
    start = 0.0
    for z, reach in LEVELS:
        m = reach * 1.06
        dlat, dlon = np.degrees(m / EARTH), np.degrees(m / EARTH / np.cos(np.radians(lat)))
        dem, ox, oy = mosaic(lon - dlon, lat - dlat, lon + dlon, lat + dlat, z)
        t = torch.from_numpy(dem).to(DEV)[None, None]
        h, w = dem.shape
        res = 156543.034 * np.cos(np.radians(lat)) / 2 ** z

        def sample(img, la, lo):
            s = torch.sin(torch.deg2rad(la))
            n = 256 * 2 ** z
            px = (lo + 180) / 360 * n - ox - 0.5
            py = (0.5 - torch.log((1 + s) / (1 - s)) / (4 * np.pi)) * n - oy - 0.5
            g = torch.stack([(2 * px + 1) / w - 1, (2 * py + 1) / h - 1], -1).float()
            return F.grid_sample(img, g[None], mode="bilinear", align_corners=False, padding_mode="border")[0]

        if ground is None:
            here = torch.tensor([[lat]], device=DEV, dtype=torch.float64), torch.tensor([[lon]], device=DEV, dtype=torch.float64)
            ground = float(sample(t, *here)[0, 0, 0])
        gy, gx = torch.gradient(t[0, 0], spacing=res)
        grad = torch.stack([gx, -gy])[None]
        d = dist[(dist > start) & (dist <= reach)].double()
        start = reach
        c = d[:, None] / EARTH
        la0 = np.radians(lat)
        sla = np.sin(la0) * torch.cos(c) + np.cos(la0) * torch.sin(c) * torch.cos(az)[None].double()
        la = torch.asin(sla)
        lo = np.radians(lon) + torch.atan2(torch.sin(az)[None].double() * torch.sin(c) * np.cos(la0), torch.cos(c) - np.sin(la0) * sla)
        la, lo = torch.rad2deg(la), torch.rad2deg(lo)
        elevations.append(sample(t, la, lo)[0])
        slopes.append(sample(grad, la, lo).half())
        del t, grad, gx, gy
        torch.cuda.empty_cache()
    height = torch.cat(elevations)
    slope = torch.cat(slopes, 1)
    dist = dist[:height.shape[0]]
    drop = dist ** 2 * (1 - 0.13) / (2 * EARTH)
    angle = torch.rad2deg(torch.atan2(height - drop[:, None] - ground - eye, dist[:, None]))
    seen = torch.cummax(angle, 0).values  # [distance, bearing]
    skyline = seen[-1]
    hit = torch.searchsorted(seen.T.contiguous(), angles.flip(0)[None].expand(width, -1).contiguous()).T.flip(0)  # [row, bearing]
    sky = hit >= dist.numel()
    hit = hit.clamp(max=dist.numel() - 1)
    normal = torch.stack([-slope[0].gather(0, hit).float(), -slope[1].gather(0, hit).float(), torch.ones_like(hit, dtype=torch.float32)])
    normal = normal / normal.norm(dim=0)
    far = dist[hit] / 1000
    far[sky] = float("inf")
    return dict(distance=far, normal=normal, skyline=skyline, eye=ground + eye, angles=angles)


def light(normal, sky):
    """Light on each surface from the sky array [elevation, bearing]; and from an even natural sky."""
    e = torch.tensor(ELEV, device=DEV, dtype=torch.float32)
    keep = np.gradient(ELEV)
    s = torch.tensor(sky, device=DEV) * torch.cos(torch.deg2rad(e))[:, None] * torch.tensor(np.radians(keep), device=DEV, dtype=torch.float32)[:, None]
    bands = torch.tensor(np.digitize(ELEV, [3, 8, 16, 30, 55]), device=DEV)
    centre = torch.deg2rad(torch.tensor([1.5, 5.5, 12, 23, 42, 72.0], device=DEV))
    town = torch.zeros(normal.shape[1:], device=DEV)
    for b in range(6):
        ring = s[bands == b].sum(0).reshape(36, 10).sum(1) * np.radians(1.0)
        for k in range(36):
            a = np.radians(k * 10 + 5)
            v = torch.stack([torch.cos(centre[b]) * np.sin(a), torch.cos(centre[b]) * np.cos(a), torch.sin(centre[b])])
            town += ring[k] * (normal * v[:, None, None]).sum(0).clamp(min=0)
    natural = 0.5 * (1 + normal[2])
    return town / np.pi, natural


def main(only=None):
    out = json.load(open(DATA / "skylines.json")) if (DATA / "skylines.json").exists() else {}
    for p in csv.DictReader(open(os.path.join(HERE, "places.csv"), encoding="utf-8")):
        if only and p["id"] not in only:
            continue
        at = stand(float(p["lat"]), float(p["lon"]), float(p["snap_m"]))
        r = trace(*at)
        sky = np.load(WORK / f'sky-{p["id"]}.npy')
        town, natural = light(r["normal"], sky)
        line = r["skyline"].cpu().numpy()
        per = line.reshape(-1)[(np.arange(360 * 8) + 0.5).astype(int) * len(line) // (360 * 8)].reshape(360, 8).max(1)
        solid = np.cos(np.radians(ELEV)) * np.radians(np.gradient(ELEV))
        above = (ELEV[:, None] > per[None])
        hidden = 1 - float((sky * above * solid[:, None]).sum() / (sky * solid[:, None]).sum())
        np.savez_compressed(WORK / f'pano-{p["id"]}.npz', distance=r["distance"].cpu().numpy().astype("f2"),
                            town=town.cpu().numpy().astype("f4"), natural=natural.cpu().numpy().astype("f2"), skyline=line.astype("f4"))
        out[p["id"]] = dict(lat=round(at[0], 5), lon=round(at[1], 5), eye=round(r["eye"], 1), hidden=round(hidden, 3), skyline=[round(float(v), 2) for v in per])
        print(f'{p["name"][:32]:33} eye {r["eye"]:6.0f} m  skyline {per.min():5.1f} to {per.max():5.1f}  glow behind land {hidden:4.0%}', flush=True)
        json.dump(out, open(DATA / "skylines.json", "w"))


if __name__ == "__main__":
    main(set(sys.argv[1:]))
