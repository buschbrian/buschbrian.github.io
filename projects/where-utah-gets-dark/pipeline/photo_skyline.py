"""Trace the skyline and the sky brightness just above it in star-solved photos."""
import json
import sys

import cv2
import numpy as np

from photo_check import OUT, load, rays


def trace(img):
    """Row of the sky and land edge in each column, by the strongest continuous drop in brightness."""
    h, w = img.shape[:2]
    g = np.log(np.maximum(cv2.GaussianBlur(cv2.medianBlur((img.mean(2)).astype("f4"), 5), (0, 0), 2), 1e-5))
    k = max(6, h // 220)
    above = cv2.blur(g, (3, k), anchor=(1, k - 1))
    below = np.roll(cv2.blur(g, (3, k), anchor=(1, 0)), -1, axis=0)
    edge = np.clip(above - below, 0, 0.9)
    edge[: int(h * 0.35)] = 0
    edge[-k - 2:] = 0
    s = 4
    e = edge[:, ::s]
    cost = np.zeros_like(e)
    back = np.zeros(e.shape, "i4")
    cost[:, 0] = e[:, 0]
    reach = 14
    kern = np.arange(-reach, reach + 1)
    for c in range(1, e.shape[1]):
        opts = np.stack([np.roll(cost[:, c - 1], -j) - 0.008 * abs(j) for j in kern])
        b = opts.argmax(0)
        cost[:, c] = e[:, c] + opts[b, np.arange(h)]
        back[:, c] = kern[b]
    r = int(cost[:, -1].argmax())
    rows = np.zeros(e.shape[1], "i4")
    for c in range(e.shape[1] - 1, -1, -1):
        rows[c] = r
        r = int(np.clip(r + back[r, c], 0, h - 1))
    return np.arange(0, w, s)[: len(rows)], rows


def main(ids):
    poses = json.load(open(OUT / "poses.json"))
    for i in ids:
        p = poses[i]
        img = load(p["file"])
        h, w = img.shape[:2]
        x, y = trace(img)
        az, alt = rays(p["pose"], x, y, w, h)
        np.savez(OUT / f"skyline-{i}.npz", x=x, y=y, az=az, alt=alt)
        v = (np.clip(img / np.percentile(img, 99.6), 0, 1) ** 0.42 * 255).astype("u1")[..., ::-1].copy()
        for a, b in zip(x, y):
            cv2.circle(v, (int(a), int(b)), 2, (80, 255, 80), -1)
        cv2.imwrite(str(OUT / f"skyline-{i}.jpg"), cv2.resize(v, None, fx=0.33, fy=0.33, interpolation=cv2.INTER_AREA), [1, 82])
        print(i, "skyline alt", round(float(alt.min()), 1), "to", round(float(alt.max()), 1))


if __name__ == "__main__":
    main(sys.argv[1:])
