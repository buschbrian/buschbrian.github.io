"""Write the film inputs: a sharp view of the land from Sunrise Point, and the finished photo redrawn for a level camera."""
import json
import math
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import DATA, ROOT, WORK

FILM = ROOT / "film" / "data"
PLACE = "bryce-canyon"
AZ, ALT, WIDE = 153.0, 13.2, 66.0  # the film camera when the photo appears: bearing, height, field of view (degrees)


def panorama(width=12288):
    import scene_data
    from skyline import light, trace

    s = json.load(open(DATA / "skylines.json"))[PLACE]
    r = trace(s["lat"], s["lon"], width=width)
    town, natural = light(r["normal"], np.load(WORK / f"sky-{PLACE}.npy"))
    keep = WORK / f"pano-{PLACE}.npz"
    big = WORK / f"pano-{PLACE}-film.npz"
    np.savez(big, distance=r["distance"].cpu().numpy(), town=town.cpu().numpy(), natural=natural.cpu().numpy(), skyline=r["skyline"].cpu().numpy())
    np.save(WORK / f"sky-{PLACE}-film.npy", np.load(WORK / f"sky-{PLACE}.npy"))
    scene_data.view(f"{PLACE}-film", str(FILM), quality=92)


def photo():
    """The finished photo is a crop of its base frame. Match the two, then use the pose solved for the whole frame."""
    poses = json.load(open(ROOT / "photos" / "poses.json"))
    p = poses["0807"]
    read = lambda path: cv2.imdecode(np.fromfile(path, "u1"), cv2.IMREAD_COLOR)
    img, base = read(poses["final31"]["file"]), read(p["file"])
    small = [cv2.createCLAHE(4, (12, 12)).apply(cv2.cvtColor(cv2.resize(a, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)) for a in (base, img)]
    sift = cv2.SIFT_create(12000)
    (ka, da), (kb, db) = (sift.detectAndCompute(a, None) for a in small)
    good = [m for m, n in cv2.BFMatcher().knnMatch(da, db, k=2) if m.distance < 0.75 * n.distance]
    M, ok = cv2.estimateAffinePartial2D(np.float32([ka[m.queryIdx].pt for m in good]) * 2, np.float32([kb[m.trainIdx].pt for m in good]) * 2, ransacReprojThreshold=3, maxIters=20000)
    print("base", base.shape, "finished", img.shape, "matches", int(ok.sum()), "of", len(good), "scale", round(float(np.hypot(M[0, 0], M[1, 0])), 4), "shift", M[:, 2].round(1))
    W, H = 3840, 2160
    f = W / 2 / math.tan(math.radians(WIDE / 2))
    x, y = np.meshgrid((np.arange(W) + 0.5 - W / 2) / f, (H / 2 - np.arange(H) - 0.5) / f)

    def axes(az, al, ro=0.0):
        fwd = np.array([math.sin(az) * math.cos(al), math.cos(az) * math.cos(al), math.sin(al)])
        right = np.array([math.cos(az), -math.sin(az), 0])
        up = np.cross(right, fwd)
        return fwd, right * math.cos(ro) + up * math.sin(ro), -right * math.sin(ro) + up * math.cos(ro)

    fwd, right, up = axes(math.radians(AZ), math.radians(ALT))
    v = fwd + x[..., None] * right + y[..., None] * up
    a, b, c, g, k = p["pose"]
    fwd, right, up = axes(a, b, c)
    z = v @ fwd
    px, py = v @ right / z, v @ up / z
    s = 1 + k * (px * px + py * py)
    h, w = base.shape[:2]
    g *= w / p["width"]
    bx, by = w / 2 + g * px * s, h / 2 - g * py * s
    mx, my = M[0, 0] * bx + M[0, 1] * by + M[0, 2], M[1, 0] * bx + M[1, 1] * by + M[1, 2]
    print("source pixels", mx.min().round(), mx.max().round(), "of", img.shape[1], my.min().round(), my.max().round(), "of", img.shape[0])
    for name, a, u, t in (("photo", img, mx, my), ("frame", base, bx, by)):
        cv2.imwrite(str(FILM / f"{name}.jpg"), cv2.remap(a, u.astype("f4"), t.astype("f4"), cv2.INTER_LANCZOS4, borderValue=(0, 0, 255)), [cv2.IMWRITE_JPEG_QUALITY, 95])


if __name__ == "__main__":
    todo = sys.argv[1:] or ["photo", "panorama"]
    if "photo" in todo:
        photo()
    if "panorama" in todo:
        panorama()
