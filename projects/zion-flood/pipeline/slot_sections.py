# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy"]
# ///
"""Left and right wall of the slot at each height, from raw laser returns only.

At each height the returns are grouped into walls and the widest opening next to the river floor is kept.
Below the lowest seen wall there are two limits: a straight line down to the edge of the seen floor, and
a vertical drop (a sloping bank would have been seen from above). The section uses the middle of the two.
A section with no returns near river level is a void: the laser never reached the floor.
"""
from pathlib import Path
import os, numpy as np

ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
q = np.load(ROOT / "work/slot_points.npz")
ids, at, P = q["ids"], q["at"], q["p"]
STEP = 1.0
H = np.arange(0, 45, STEP)
FLOOR = 0.7


def runs(o, gap, least):
    o = np.sort(o)
    return [(r[0], r[-1]) for r in np.split(o, np.nonzero(np.diff(o) > gap)[0] + 1) if len(r) >= least]


def section(p):
    """Per height: seen left wall, seen right wall (nan where unseen). First row is the seen floor."""
    p = p[np.abs(p[:, 1]) <= 3]
    f = [r for r in runs(p[np.abs(p[:, 2]) <= FLOOR, 0], 6, 4) if r[0] < 15 and r[1] > -15]
    if not f:
        return None
    f = min(f, key=lambda r: max(r[0], -r[1], 0))
    L, R = np.full(len(H), np.nan), np.full(len(H), np.nan)
    L[0], R[0] = f
    solid = p[(p[:, 3] == 2) | (p[:, 4] == 1)]      # a pulse with several returns outside the ground class is a plant
    bands = [runs(solid[(solid[:, 2] > h) & (solid[:, 2] <= h + STEP), 0], 1.5, 2) for h in H]
    bands = [[r for r in b if r[0] < f[0] + 3 or r[1] > f[1] - 3] for b in bands]       # boulders out on the floor
    wide = [max(((b[0] - a[1], (a[1] + b[0]) / 2) for a, b in zip(c[:-1], c[1:]) if a[1] < f[1] + 4 and b[0] > f[0] - 4), default=(0, 0)) for c in bands[1:25]]
    wide = [w[1] for w in wide if w[0] >= 2]
    mid = (f[0] + f[1]) / 2 if f[1] - f[0] >= 5 or not wide else float(np.median(wide))
    for j in range(1, len(H)):
        c = bands[j]
        gaps = [(a[1], b[0]) for a, b in zip(c[:-1], c[1:]) if a[1] < mid + 1 and b[0] > mid - 1]
        gaps = [g for g in gaps if g[1] - g[0] >= 2]
        if gaps:
            L[j], R[j] = max(gaps, key=lambda g: g[1] - g[0])
    for j in range(1, len(H)):
        if np.isfinite(L[j]) or not bands[j]:
            continue
        lefts = [r[1] for r in bands[j] if r[0] + r[1] < 2 * mid]
        rights = [r[0] for r in bands[j] if r[0] + r[1] >= 2 * mid]
        L[j], R[j] = max(lefts, default=np.nan), min(rights, default=np.nan)
    return L, R


def side(a, sign):
    """Narrow, middle and wide position of one wall at every height. sign is -1 for left, +1 for right."""
    s = np.nonzero(np.isfinite(a[1:]))[0] + 1
    if not len(s):
        return np.full(len(H), a[0]), np.full(len(H), a[0]), np.full(len(H), a[0]), np.inf
    line = np.interp(H, H[np.r_[0, s]], a[np.r_[0, s]])
    drop = line.copy()
    drop[:s[0]] = sign * max(sign * a[s[0]], sign * a[0])
    return line, (line + drop) / 2, drop, H[s[0]]


n = len(ids)
left, right = np.full((3, n, len(H)), np.nan), np.full((3, n, len(H)), np.nan)      # narrow, middle, wide
low_l, low_r = np.full(n, np.nan), np.full(n, np.nan)
for j in range(n):
    w = section(P[at[j]:at[j + 1]])
    if w is None:
        continue
    *a, low_l[j] = side(w[0], -1)
    *b, low_r[j] = side(w[1], 1)
    left[:, j], right[:, j] = a, b
shut = (right[1] - left[1])[:, 1:10].min(1) < 1          # walls that cross: unreadable, so also a void
low_l[shut] = np.nan
np.savez_compressed(ROOT / "work/slot_sections.npz", ids=ids, H=H, left=left, right=right, low_l=low_l, low_r=low_r, seen=np.isfinite(low_l))
print("sections", n, "floor seen", int(np.isfinite(low_l).sum()))
