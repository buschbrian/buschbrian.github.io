"""Find where a camera stood by matching the skyline in star-solved photos to open terrain data.

Run with the Python that has torch: python find_camera.py job.json
A job has a search box, an elevation range and the frames that share one camera position.
"""
import json
import os
import sys

import numpy as np
import torch
import torch.nn.functional as F

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT
from dem import mosaic

DEV = "cuda" if torch.cuda.is_available() else "cpu"
EARTH = 6371000.0


class Terrain:
    def __init__(self, box, zooms):
        self.levels = []
        for z, margin in zooms:
            m = margin / 111000
            d, ox, oy = mosaic(box[0] - m * 1.3, box[1] - m, box[2] + m * 1.3, box[3] + m, z)
            self.levels.append((torch.from_numpy(d).to(DEV)[None, None], ox, oy, z))

    def __call__(self, la, lo, level):
        t, ox, oy, z = self.levels[level]
        h, w = t.shape[2:]
        n = 256 * 2 ** z
        s = torch.sin(la)
        px = (torch.rad2deg(lo) + 180) / 360 * n - ox - 0.5
        py = (0.5 - torch.log((1 + s) / (1 - s)) / (4 * np.pi)) * n - oy - 0.5
        g = torch.stack([(2 * px + 1) / w - 1, (2 * py + 1) / h - 1], -1).float()
        return F.grid_sample(t, g.reshape(1, 1, -1, 2), align_corners=False, padding_mode="border").reshape(la.shape)


def skylines(terrain, lat, lon, az, split, eye=1.7, batch=400):
    """Skyline angle in degrees, [candidate, bearing]."""
    out = []
    az = torch.deg2rad(torch.as_tensor(az, device=DEV, dtype=torch.float64))[None, None]
    for i in range(0, len(lat), batch):
        a = torch.deg2rad(torch.as_tensor(lat[i:i + batch], device=DEV, dtype=torch.float64))[:, None, None]
        o = torch.deg2rad(torch.as_tensor(lon[i:i + batch], device=DEV, dtype=torch.float64))[:, None, None]
        base = terrain(a, o, 0) + eye
        best = torch.full((a.shape[0], az.shape[2]), -90.0, device=DEV)
        for level, d in enumerate(split):
            d = torch.as_tensor(d, device=DEV, dtype=torch.float64)[None, :, None]
            c = d / EARTH
            sla = torch.sin(a) * torch.cos(c) + torch.cos(a) * torch.sin(c) * torch.cos(az)
            la = torch.asin(sla)
            lo = o + torch.atan2(torch.sin(az) * torch.sin(c) * torch.cos(a), torch.cos(c) - torch.sin(a) * sla)
            h = terrain(la, lo, level)
            ang = torch.rad2deg(torch.atan((h - base - (d ** 2 * 0.87 / (2 * EARTH)).float()) / d.float()))
            best = torch.maximum(best, ang.amax(1))
        out.append(best)
    return torch.cat(out)


def main():
    job = json.load(open(sys.argv[1]))
    az = np.concatenate([np.array(f["az"]) for f in job["profiles"]])
    alt = np.concatenate([np.array(f["alt"]) for f in job["profiles"]])
    w, s, e, n = job["box"]
    terrain = Terrain(job["box"], [(13, 9000), (11, 45000), (9, 150000)])
    split = [np.geomspace(25, 8000, 420), np.geomspace(8000, 40000, 160), np.geomspace(40000, 140000, 90)]
    step = job.get("step", 150) / 111000
    la, lo = np.meshgrid(np.arange(s, n, step), np.arange(w, e, step / np.cos(np.radians((s + n) / 2))), indexing="ij")
    la, lo = la.ravel(), lo.ravel()
    z = terrain(torch.deg2rad(torch.tensor(la, device=DEV)), torch.deg2rad(torch.tensor(lo, device=DEV)), 0).cpu().numpy()
    keep = (z > job["elevation"][0]) & (z < job["elevation"][1])
    la, lo = la[keep], lo[keep]
    obs = torch.tensor(alt, device=DEV, dtype=torch.float32)
    coarse = slice(None, None, 4)

    def miss(la, lo, sel):
        k = skylines(terrain, la, lo, az[sel], split)
        d = (k - obs[sel][None]).abs()
        return d.clamp(max=1.5).mean(1).cpu().numpy(), k

    m, _ = miss(la, lo, coarse)
    order = np.argsort(m)
    print("candidates", len(la), "best coarse", [(round(float(la[i]), 4), round(float(lo[i]), 4), round(float(m[i]), 3)) for i in order[:8]])
    for spacing in (40, 12):
        g = np.arange(-5, 6) * spacing / 111000
        near = [(la[i] + a, lo[i] + b / np.cos(np.radians(la[i]))) for i in order[:40 if spacing == 40 else 12] for a in g for b in g]
        la, lo = np.array(near).T
        m, k = miss(la, lo, slice(None))
        order = np.argsort(m)
    i = order[0]
    away = [j for j in order if np.hypot(la[j] - la[i], (lo[j] - lo[i]) * 0.78) * 111 > 1.0]
    out = dict(lat=round(float(la[i]), 5), lon=round(float(lo[i]), 5), mean_miss_deg=round(float(m[i]), 3), next_best_over_1km=round(float(m[away[0]]), 3) if away else None,
               az=az.tolist(), photo=alt.tolist(), terrain=k[i].cpu().numpy().round(3).tolist())
    json.dump(out, open(ROOT / "photos" / f'camera-{job["id"]}.json', "w"))
    print({k: v for k, v in out.items() if not isinstance(v, list)})


if __name__ == "__main__":
    main()
