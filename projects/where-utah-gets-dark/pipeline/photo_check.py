"""Use the stars in a night photo to find the exact bearing of the glow it shows, then compare the model.

Run: uv run --no-project --with rawpy --with numpy --with scipy --with opencv-python-headless --with ephem --with pillow python photo_check.py frames.json
Each frame needs: file, utc, lat, lon. The photo is only read. The solved camera pose goes to photos/poses.json.
"""
import gzip
import json
import math
import os
import pathlib
import sys

import cv2
import ephem
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial import cKDTree

ROOT = pathlib.Path(os.environ.get("UTAH_DARK", "D:/GIS/utah-dark"))
OUT = ROOT / "photos"


def catalog(limit=4.6):
    """Yale Bright Star Catalog: magnitude, right ascension and declination in degrees (J2000)."""
    stars = []
    for line in gzip.open(ROOT / "data" / "bsc5.dat.gz", "rt", errors="ignore"):
        try:
            m = float(line[102:107])
            ra = (int(line[75:77]) + int(line[77:79]) / 60 + float(line[79:83]) / 3600) * 15
            de = (-1 if line[83] == "-" else 1) * (int(line[84:86]) + int(line[86:88]) / 60 + int(line[88:90]) / 3600)
        except ValueError:
            continue
        if m < limit:
            stars.append((m, ra, de))
    return stars


def sky_vectors(stars, lat, lon, utc, elevation=1800):
    ob = ephem.Observer()
    ob.lat, ob.lon, ob.elevation, ob.date, ob.pressure = math.radians(lat), math.radians(lon), elevation, utc, 800
    out = []
    for m, ra, de in stars:
        b = ephem.FixedBody()
        b._ra, b._dec, b._epoch = math.radians(ra), math.radians(de), ephem.J2000
        b.compute(ob)
        if b.alt > math.radians(1.5):
            out.append((float(b.az), float(b.alt), m))
    return np.array(out), ob


def unit(az, alt):
    return np.stack([np.sin(az) * np.cos(alt), np.cos(az) * np.cos(alt), np.sin(alt)], -1)


def project(q, v, w, h):
    """Unit vectors to pixels for a pose: azimuth, altitude, roll, focal length in pixels, radial term."""
    az, al, ro, f, k = q
    fwd = np.array([math.sin(az) * math.cos(al), math.cos(az) * math.cos(al), math.sin(al)])
    right = np.array([math.cos(az), -math.sin(az), 0])
    up = np.cross(right, fwd)
    r2, u2 = right * math.cos(ro) + up * math.sin(ro), -right * math.sin(ro) + up * math.cos(ro)
    z = v @ fwd
    z = np.where(z > 0.2, z, np.nan)
    x, y = v @ r2 / z, v @ u2 / z
    s = 1 + k * (x * x + y * y)
    return np.stack([w / 2 + f * x * s, h / 2 - f * y * s], -1)


def rays(q, px, py, w, h):
    """Azimuth and altitude (degrees) of pixels: the inverse of project."""
    az, al, ro, f, k = q
    xd, yd = (np.asarray(px, float) - w / 2) / f, (h / 2 - np.asarray(py, float)) / f
    x, y = xd, yd
    for _ in range(12):
        s = 1 + k * (x * x + y * y)
        x, y = xd / s, yd / s
    fwd = np.array([math.sin(az) * math.cos(al), math.cos(az) * math.cos(al), math.sin(al)])
    right = np.array([math.cos(az), -math.sin(az), 0])
    up = np.cross(right, fwd)
    r2, u2 = right * math.cos(ro) + up * math.sin(ro), -right * math.sin(ro) + up * math.cos(ro)
    v = fwd + x[..., None] * r2 + y[..., None] * u2
    v = v / np.linalg.norm(v, axis=-1, keepdims=True)
    return np.degrees(np.arctan2(v[..., 0], v[..., 1])) % 360, np.degrees(np.arcsin(v[..., 2]))


def load(path):
    """Linear RGB, float, half size for raw files."""
    if path.lower().endswith((".arw", ".dng", ".nef")):
        import rawpy

        with rawpy.imread(path) as r:
            return r.postprocess(half_size=True, no_auto_bright=True, output_bps=16, gamma=(1, 1), use_camera_wb=True).astype("f4") / 65535
    a = cv2.cvtColor(cv2.imdecode(np.fromfile(path, "u1"), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB).astype("f4") / 255
    a = cv2.resize(a, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    return a ** 2.2


def solve(img, aa, top=0.72, crop=1.0):
    h, w = img.shape[:2]
    g = np.sqrt(np.clip(img.mean(2), 0, 1))
    dog = cv2.GaussianBlur(g, (0, 0), 1.3) - cv2.GaussianBlur(g, (0, 0), 7)
    dog = dog[: int(h * top)]
    peak = dog == cv2.dilate(dog, np.ones((25, 25)))
    ys, xs = np.nonzero(peak & (dog > np.percentile(dog, 99.5)))
    order = np.argsort(-dog[ys, xs])[:170]
    pts = np.stack([xs[order], ys[order]], -1).astype(float)
    tree = cKDTree(pts)
    v = unit(aa[:, 0], aa[:, 1])
    bright = aa[:, 2] < 3.2
    f0 = 20 / 35.8 * max(w, h) * 0.985 * crop  # crop above 1: a trimmed copy of the frame
    scale = max(w, h) / 3000
    inside = lambda u: np.isfinite(u[:, 0]) & (u[:, 0] > 0) & (u[:, 0] < w) & (u[:, 1] > 0) & (u[:, 1] < h * top)
    found = []
    for az in np.arange(0, 360, 1.5):
        for al in np.arange(2, 62, 1.5):
            for ro in (-0.05, 0, 0.05):
                q = (math.radians(az), math.radians(al), ro, f0, 0.0)
                u = project(q, v[bright], w, h)
                ok = inside(u)
                if ok.sum() < 8:
                    continue
                d, _ = tree.query(u[ok])
                found.append((np.exp(-((d / (22 * scale)) ** 2)).sum() / ok.sum() ** 0.5, q))
    found.sort(key=lambda t: -t[0])
    best = None
    for _, q in found[:12]:
        q = np.array(q)
        try:
            for tol in (60, 30, 15, 8, 5):
                u = project(q, v, w, h)
                ok = np.nonzero(inside(u))[0]
                d, j = tree.query(u[ok])
                k = d < tol * scale
                fit = least_squares(lambda p: (project(p, v[ok[k]], w, h) - pts[j[k]]).ravel(), q, x_scale=[0.01, 0.01, 0.01, 30, 0.01], loss="soft_l1", f_scale=2)
                q = fit.x
            u = project(q, v, w, h)
            ok = np.nonzero(inside(u))[0]
            d, j = tree.query(u[ok])
            k = d < 5 * scale
            r = dict(pose=q.tolist(), matched=int(k.sum()), of=int(ok.size), rms=float(np.sqrt((d[k] ** 2).mean())))
        except (ValueError, np.linalg.LinAlgError):
            continue
        if best is None or r["matched"] / r["of"] > best["matched"] / best["of"]:
            best = r
    return best


def main():
    frames = json.load(open(sys.argv[1], encoding="utf-8"))
    path = OUT / "poses.json"
    poses = json.load(open(path)) if path.exists() else {}
    stars = catalog()
    for fr in frames:
        img = load(fr["file"])
        aa, ob = sky_vectors(stars, fr["lat"], fr["lon"], fr["utc"])
        r = max((solve(img, aa, crop=c) for c in fr.get("crops", [1.0])), key=lambda s: s["matched"] / s["of"])
        moon, sun = ephem.Moon(ob), ephem.Sun(ob)
        h, w = img.shape[:2]
        q = r["pose"]
        corner = rays(q, np.array([0, w / 2, w]), np.array([h / 2] * 3), w, h)
        r.update(fr, width=w, height=h, left=round(float(corner[0][0]), 1), centre=round(float(corner[0][1]), 1), right=round(float(corner[0][2]), 1),
                 moon=[round(math.degrees(moon.az), 1), round(math.degrees(moon.alt), 1)], sun_alt=round(math.degrees(sun.alt), 1))
        poses[fr["id"]] = r
        print(f'{fr["id"]:8} matched {r["matched"]}/{r["of"]} rms {r["rms"]:.2f} px  az {math.degrees(q[0]) % 360:.2f} alt {math.degrees(q[1]):.2f} roll {math.degrees(q[2]):.2f} f {q[3]:.0f} k {q[4]:.3f}'
              f'  view {r["left"]}-{r["right"]}  moon {r["moon"]}  sun {r["sun_alt"]}', flush=True)
        json.dump(poses, open(path, "w"), indent=1)


if __name__ == "__main__":
    main()
