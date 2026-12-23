from paths import W
import json, numpy as np
from pyproj import Transformer

T = Transformer.from_crs(4326, 26912, always_xy=True)
j = json.load(open(W + "source/osm_lot.json"))
D = np.load(W + "work/dem1.npz")
z = D["z"]
x0, y1 = float(D["x0"]), float(D["y1"])
g = lambda x, y: round(float(z[int(y1 - y), int(x - x0)]), 1)
L = {}
for e in j["elements"]:
    if e["id"] in (10203395, 27164173, 322036089, 324801218, 1002816362):
        P = [T.transform(p["lon"], p["lat"]) for p in e["geometry"]]
        L[e["tags"]["name"]] = [[round(a, 1), round(b, 1)] for a, b in P]
        print(
            e["tags"]["name"],
            [
                (round(a - 481000), round(b - 4235000), g(a, b))
                for a, b in P
                if 480850 < a < 481480 and 4234750 < b < 4235420
            ],
        )
json.dump(L, open(W + "work/osm_lines.json", "w"))
P = np.array(L["Bear Canyon"])
s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
t = np.arange(s[-1] - 260, s[-1], 4)
X = np.interp(t, s, P[:, 0])
Y = np.interp(t, s, P[:, 1])
print("Bear canyon lowest ground within 8 m, every 4 m to the wash")
for x, y in zip(X, Y):
    i, k = int(y1 - y), int(x - x0)
    b = z[i - 8 : i + 9, k - 8 : k + 9]
    a = np.unravel_index(b.argmin(), b.shape)
    print((round(x - 481000 + a[1] - 8), round(y - 4235000 + 8 - a[0]), round(float(b.min()), 1)), end=" ")
i, k = int(y1 - 4235160), int(241)
print()
for r in range(int(y1 - 4235150), int(y1 - 4234980), 6):
    print(int(y1 - r - 4235000), np.round(z[r, int(481190 - x0) : int(481400 - x0) : 7] - 1600).astype(int))
