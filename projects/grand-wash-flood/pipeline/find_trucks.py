# From the solved camera spot, which part of the road or wash has a boulder slope and then a sheer wall just behind it, as in the video?
from paths import W
import numpy as np, json
from sightlines import g, see, x0, y1, z

G = lambda a, b: g(z, float(a), float(b), x0, y1)
J = json.load(open(W + "work/osm_lines.json"))
N = np.load(W + "work/nest_lot_a50.npz")
nx0, ny1 = float(N["x0"]), float(N["y1"])
t = N["t"]


def dep(x, y, m):
    i, j = int(ny1 - y), int(x - nx0)
    H = N_h
    return float(H[int(np.argmin(abs(t - m))), i, j]) if 0 <= i < H.shape[1] and 0 <= j < H.shape[2] else -1


N_h = N["h"]
for name in ("Grand Wash Road", "Grand Wash"):
    L = np.array([(a - 481000, b - 4235000) for a, b in J[name]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(L, axis=0).T))]
    q = np.arange(0, s[-1], 6.0)
    P = np.c_[np.interp(q, s, L[:, 0]), np.interp(q, s, L[:, 1])]
    print(name)
    for k, (x, y) in enumerate(P):
        if not (-150 < x < 140 and 20 < y < 230):
            continue
        o = []
        for cx, cy in ((-335, 92), (-344, 114), (-320, 62)):
            e = G(cx, cy) + 1.7
            d = np.hypot(x - cx, y - cy)
            h = G(x, y)
            v = see(z, cx, cy, e, x, y, h + 1.2, x0, y1)
            ux, uy = (x - cx) / d, (y - cy) / d
            r = np.arange(0, 90, 1.0)
            p = np.array([G(x + ux * a, y + uy * a) for a in r])
            st = np.diff(p)
            w = np.where(st > 1.6)[0]
            w = [a for a in w if p[min(a + 8, 89)] - p[a] > 9]
            w0 = w[0] if w else -1
            ang = (
                np.degrees(
                    np.arctan2(P[min(k + 1, len(P) - 1)][0] - P[k - 1][0], P[min(k + 1, len(P) - 1)][1] - P[k - 1][1])
                    - np.arctan2(ux, uy)
                )
                % 180
            )
            o.append(
                (
                    bool(v),
                    round(d),
                    "wall starts",
                    int(w0),
                    "m back,",
                    round(float(p[w0] - h), 1),
                    "m up; top",
                    round(float(p.max() - h)),
                    "px/5.4m",
                    round(7400 * 5.4 / d),
                    "road angle",
                    round(float(ang)),
                )
            )
        print(
            (round(x), round(y)),
            "depth 12:30 %.2f 12:45 %.2f 13:06 %.2f" % tuple(dep(x, y, m) for m in (750, 765, 786)),
            o[0],
            "|",
            o[1][:6],
            "|",
            o[2][:6],
        )
