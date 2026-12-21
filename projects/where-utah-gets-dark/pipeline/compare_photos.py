"""Compare the bearing of each glow in the star-solved photos with the bearing the model gives."""
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, RADIUS_KM, grid, lit, polar, weight
from photo_check import OUT, load, rays


def model_bearings(lat, lon):
    z = np.load(DATA / "lights.npz")
    light, _ = lit(z["median"])
    la, lo, area = grid(light.shape, tuple(z["tr"]))
    d, b = polar(lat, lon, la, lo)
    use = (light > 0) & (d < RADIUS_KM)
    w = (light * weight(d) * area)[use]
    return np.histogram(b[use], 360, (0, 360), weights=w)[0], w, b[use], d[use]


def main():
    poses = json.load(open(OUT / "poses.json"))
    checks = json.load(open(OUT / "checks.json"))
    out = []
    for c in checks:
        p = poses[c["id"]]
        img = load(p["file"])
        h, w = img.shape[:2]
        s = np.load(OUT / f'skyline-{c["id"]}.npz')
        soft = cv2.GaussianBlur(img, (0, 0), 14)
        warm = soft[..., 0] - soft[..., 2]
        az, alt, val, lum = [], [], [], []
        for x, y in zip(s["x"], s["y"]):
            r = int(np.clip(y - 26, 0, h - 1))
            az.append(x), alt.append(r), val.append(warm[r, x]), lum.append(soft[r, x].sum())
        a, e = rays(p["pose"], np.array(az), np.array(alt), w, h)
        val = np.array(val)
        val = val - np.interp(a, [a.min(), a.max()], [np.percentile(val[:80], 30), np.percentile(val[-80:], 30)])
        lo, hi = c["within"]
        k = (a > lo) & (a < hi)
        i = np.argmax(np.where(k, val, -1))
        hist, ww, bb, dd = model_bearings(c["lat"], c["lon"])
        smooth = np.convolve(np.r_[hist[-3:], hist, hist[:3]], np.ones(3) / 3, "same")[3:-3]
        j = int(lo) + int(np.argmax(smooth[int(lo):int(hi)]))
        near = np.abs(bb - (j + 0.5)) < 1.5
        r = dict(id=c["id"], place=c["place"], photo_bearing=round(float(a[i]), 1), photo_alt=round(float(e[i]), 1), model_bearing=round(float((bb[near] * ww[near]).sum() / ww[near].sum()), 1),
                 model_km=round(float((dd[near] * ww[near]).sum() / ww[near].sum()), 0), total=round(float(ww.sum()), 3),
                 top=[(int(q), round(float(smooth[q] / ww.sum()), 3)) for q in np.argsort(-smooth)[:400] if smooth[q] >= max(smooth[(q - 4) % 360], smooth[(q + 4) % 360]) and smooth[q] == max(smooth[(q + v) % 360] for v in range(-4, 5))][:8])
        out.append(r)
        np.savez(OUT / f'profile-{c["id"]}.npz', az=a, warm=val, lum=np.array(lum), model=hist)
        print(r)
    json.dump(out, open(OUT / "compare.json", "w"), indent=1)


if __name__ == "__main__":
    main()
