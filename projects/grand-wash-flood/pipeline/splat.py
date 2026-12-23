# Draw the raw points from a hiker's eye, to find where the reference photos were taken.
from paths import W
import numpy as np, sys
from numba import njit
from PIL import Image

P = np.load(W + "work/points.npy")
P = P[P[:, 3] < 7]
d = np.load(W + "work/dem1.npz")
z = d["z"]
r = int(d["r"])
g = lambda x, y: z[int((d["y1"] - (4235800 + y)) / r), int((482000 + x - d["x0"]) / r)] - 1600


@njit
def draw(X, Y, Z, I, cx, cy, cz, yaw, pit, f, w, h):
    im = np.zeros((h, w), np.float32)
    db = np.full((h, w), 1e9, np.float32)
    cw, sw = np.cos(yaw), np.sin(yaw)
    cp, sp = np.cos(pit), np.sin(pit)
    for k in range(len(X)):
        dx = X[k] - cx
        dy = Y[k] - cy
        dz = Z[k] - cz
        fw = dx * sw + dy * cw
        rt = dx * cw - dy * sw
        dd = fw * cp + dz * sp
        up = -fw * sp + dz * cp
        if dd < 2:
            continue
        u = w / 2 + rt / dd * f
        v = h / 2 - up / dd * f
        s = max(1, min(14, int(0.28 / dd * f)))
        a0 = int(u - s / 2)
        b0 = int(v - s / 2)
        for b in range(max(b0, 0), min(b0 + s, h)):
            for a in range(max(a0, 0), min(a0 + s, w)):
                if dd < db[b, a]:
                    db[b, a] = dd
                    im[b, a] = I[k]
    return im, db


def shot(x, y, yaw, pit=12, fov=62, w=420, h=630, eye=1.7):
    c = g(x, y) + eye
    im, db = draw(
        P[:, 0],
        P[:, 1],
        P[:, 2],
        np.clip(P[:, 4] / 7000, 0, 1) ** 0.7,
        x,
        y,
        c,
        np.radians(yaw),
        np.radians(pit),
        h / 2 / np.tan(np.radians(fov / 2)),
        w,
        h,
    )
    a = np.stack([im * 255] * 3, -1)
    a[db > 1e8] = (120, 170, 220)
    a = a * np.where(db > 1e8, 1, np.clip(1.25 - db / 900, 0.5, 1))[..., None]
    return Image.fromarray(a.clip(0, 255).astype("u1"))


if __name__ == "__main__":
    # floor line: lowest ground across the canyon, south to north
    pts = []
    sub = z[
        int((d["y1"] - 4236480) / r) : int((d["y1"] - 4235800) / r),
        int((482000 - d["x0"]) / r) : int((482620 - d["x0"]) / r),
    ]
    im = Image.fromarray((np.clip((sub - sub.min()) / 140, 0, 1) ** 0.6 * 255).astype("u1")).convert("RGB")
    im.save(sys.argv[1])
    print(sub.shape, sub.min(), sub.max())
