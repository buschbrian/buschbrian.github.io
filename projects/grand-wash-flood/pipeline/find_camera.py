# Where on the Cassidy Arch trail was the lot-and-fall video shot? Matches angles measured in a frame: from the pickup in the lot up to the lip
# is 740 px, the lip is 190 px to its right, and the pickup is 95 px long.
from paths import W
import numpy as np, json
from sightlines import g, see, x0, y1, z

L = np.array([(a - 481000, b - 4235000) for a, b in json.load(open(W + "work/osm_lines.json"))["Cassidy Arch Trail"]])
print("trail x", L[:, 0].min(), L[:, 0].max(), "y", L[:, 1].min(), L[:, 1].max(), "dem", x0, y1, z.shape)
s = np.r_[0, np.cumsum(np.hypot(*np.diff(L, axis=0).T))]
q = np.arange(0, s[-1], 8.0)
TR = np.c_[np.interp(q, s, L[:, 0]), np.interp(q, s, L[:, 1])]
G = lambda a, b: g(z, float(a), float(b), x0, y1)
lip = (249.0, 94.0, G(249, 94) + 0.5)
R = []
ok = lambda x, y: x0 + 10 < x < x0 + z.shape[1] - 10 and y1 - z.shape[0] + 10 < y < y1 - 10
for i, (tx, ty) in enumerate(TR):
    for ox in range(-24, 25, 6):
        for oy in range(-24, 25, 6):
            x, y = tx + ox, ty + oy
            if not ok(x, y):
                continue
            h = G(x, y)
            if np.hypot(G(x + 2, y) - G(x - 2, y), G(x, y + 2) - G(x, y - 2)) / 4 > 0.8:
                continue
            e = h + 1.7
            for px, py in ((104.0, 97.0), (106.0, 110.0), (100.0, 104.0), (116.0, 104.0)):
                pz = G(px, py) + 1
                d1 = np.hypot(px - x, py - y)
                d2 = np.hypot(lip[0] - x, lip[1] - y)
                dp = np.arctan2(lip[2] - e, d2) - np.arctan2(pz - e, d1)
                if dp <= 0.01:
                    continue
                f = 740 / dp
                az = np.arctan2(lip[0] - x, lip[1] - y) - np.arctan2(px - x, py - y)
                az = (az + np.pi) % (2 * np.pi) - np.pi
                hx = az * f
                tp = f * 5.9 / d1
                if abs(hx - 190) > 90 or not 90 < tp < 150:
                    continue
                a, b = see(z, x, y, e, px, py, pz, x0, y1), see(z, x, y, e, lip[0], lip[1], lip[2], x0, y1)
                if not (a and b):
                    continue
                m = see(z, x, y, e, 250.0, 102.0, G(249, 94) - 14, x0, y1)
                R.append(
                    (
                        round(abs(hx - 190) / 60 + max(0, tp - 100) / 30 + (0 if m else 1), 2),
                        round(x),
                        round(y),
                        round(h - 1600),
                        round(np.hypot(ox, oy)),
                        round(q[i]),
                        (px, py),
                        "d",
                        round(d1),
                        round(d2),
                        "lip right",
                        round(hx),
                        "pickup",
                        round(tp),
                        "f",
                        round(f),
                        "midfall",
                        m,
                    )
                )
R.sort(key=lambda r: r[0])
print(len(R))
seen = []
for r in R:
    if all(np.hypot(r[1] - u[0], r[2] - u[1]) > 18 for u in seen):
        seen.append(r[1:3])
        print(r)
    if len(seen) > 25:
        break
