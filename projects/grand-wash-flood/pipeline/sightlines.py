# Where near the trail can a person see the lot, the fall and the parked trucks at once?
from paths import W
import numpy as np, json
from numba import njit

D = np.load(W + "work/dem1.npz")
z = D["z"].astype("f8")
x0, y1 = float(D["x0"]) - 481000, float(D["y1"]) - 4235000


@njit
def g(z, x, y, x0, y1):
    b = x - x0 - 0.5
    a = y1 - y - 0.5
    i = int(a)
    j = int(b)
    f = a - i
    h = b - j
    return (z[i, j] * (1 - h) + z[i, j + 1] * h) * (1 - f) + (z[i + 1, j] * (1 - h) + z[i + 1, j + 1] * h) * f


@njit
def see(z, x, y, e, tx, ty, te, x0, y1):
    L = np.hypot(tx - x, ty - y)
    n = int(L / 0.5)
    for k in range(4, n - 6):
        t = k / n
        if g(z, x + (tx - x) * t, y + (ty - y) * t, x0, y1) > e + (te - e) * t:
            return False
    return True


if __name__ == "__main__":
    T = {
        "lip": (249, 94, None, 0.5),
        "foot": (251, 107, None, 1.5),
        "lotN": (105, 107, None, 1),
        "lotS": (108, 96, None, 1),
        "lotE": (125, 98, None, 1),
        "tr1": (-52, 78, None, 1.5),
        "tr2": (-54, 68, None, 1.5),
        "tr3": (-56, 56, None, 1.5),
        "road": (-61, 84, None, 0.5),
        "wash": (170, 85, None, 0.5),
    }
    R = []
    for x in range(-400, -90, 3):
        for y in range(20, 330, 3):
            h = g(z, x, y, x0, y1)
            s = (
                np.hypot(
                    g(z, x + 1.5, y, x0, y1) - g(z, x - 1.5, y, x0, y1),
                    g(z, x, y + 1.5, x0, y1) - g(z, x, y - 1.5, x0, y1),
                )
                / 3
            )
            if h < 1700 or s > 0.5:
                continue
            v = [see(z, x, y, h + 1.7, a, b, g(z, a, b, x0, y1) + u, x0, y1) for a, b, _, u in T.values()]
            R.append((sum(v), x, y, round(h, 1), "".join("X" if k else "." for k in v)))
    R.sort(reverse=True)
    print(list(T))
    L = [(a - 481000, b - 4235000) for a, b in json.load(open(W + "work/osm_lines.json"))["Cassidy Arch Trail"]]
    L = np.array(L)
    for r in R[:45]:
        print(r, "trail %.0f m away" % np.hypot(L[:, 0] - r[1], L[:, 1] - r[2]).min())
    for y in range(110, -40, -10):
        print(y, "x -120..0 by 6:", [round(g(z, x, y, x0, y1) - 1650, 1) for x in range(-120, 1, 6)])
