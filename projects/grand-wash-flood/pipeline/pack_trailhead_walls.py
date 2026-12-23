# Evenly lit pieces of the rock walls by the trailhead, from photos by bobistraveling on Wikimedia Commons (CC BY 2.0).
from paths import W, O
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

P = W + "source/trail/full/"
# file, crop, size in meters on the wall (by eye), target mean color, how much of the photo's own light to take out
C = [
    ("202059080", (1775, 0, 2860, 185), (12, 7), (0.40, 0.185, 0.125), 0.7),
    ("203302350", (20, 1760, 2080, 2760), (40, 20), (0.52, 0.31, 0.215), 0.6),
    ("203302350", (2760, 1700, 3640, 2300), (20, 14), (0.37, 0.175, 0.12), 0.75),
    ("223139966", (1130, 1230, 1960, 1525), (56, 20), (0.45, 0.215, 0.155), 0.7),
    ("202158461", (1540, 40, 2760, 1380), (12, 13), (0.50, 0.255, 0.17), 0.7),
]
out = []
for f, b, s, m, k in C:
    a = (
        np.asarray(Image.open(P + f + ".jpg").convert("RGB").crop(b).resize((1024, 512), Image.LANCZOS)).astype(float)
        / 255
    )
    a = np.where(a < 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    l = a @ [0.3, 0.59, 0.11]
    g = np.stack([gaussian_filter(l, (70, 110), mode="reflect")], -1)
    a = a * (l.mean() / g) ** k
    l = a @ [0.3, 0.59, 0.11]
    # the phone sharpened these hard: soften deep blacks and halos
    l2 = l.mean() * (np.clip(l / l.mean(), 0.02, None)) ** 0.72
    a = a * (l2 / np.maximum(l, 1e-4))[..., None]
    a = a / a.mean((0, 1)) * np.array(m)
    a = np.clip(a, 0, 1)
    out.append(np.where(a < 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055))
Image.fromarray((np.concatenate(out) * 255).astype("u1")).save(O + "lot_walls.webp", quality=86)
print([c[2] for c in C])
