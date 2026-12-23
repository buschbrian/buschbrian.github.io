# Which ground the trail flood model works on: everything low enough to flood along Grand Wash and the Fremont River.
# The wash is cut into reaches of about 100 m, so the 6 m and 1 m models can be compared flow by flow at the same places.
# Writes work/trail_zone.npz. Meters x east, y north, z up from 482000 E 4235800 N 1600 m.
from paths import W, O
import numpy as np, json
from scipy.ndimage import label, minimum_filter
from scipy.spatial import cKDTree

X0, X1, Y0, Y1 = -1216, 1950, -1024, 1792
D = np.load(W + "work/dem1.npz")
J = json.load(open(O + "trail.json"))
i0, j0 = int(D["y1"] - 4235800 - Y1), int(X0 + 482000 - D["x0"])
z = (D["z"][i0 : i0 + Y1 - Y0, j0 : j0 + X1 - X0] - 1600).astype("f4")
low = minimum_filter(z, 21)
bed = lambda p: low[(Y1 - p[:, 1]).astype(int), (p[:, 0] - X0).astype(int)]
wash, river = [np.array(J[k])[:, :2] for k in ("wash", "river")]
P = np.r_[wash, river]
high = np.r_[np.full(len(wash), 7.0), np.full(len(river), 5.0)]  # this far above the nearest bed counts as low
y, x = np.mgrid[0 : z.shape[0], 0 : z.shape[1]]
d, k = cKDTree(P).query(np.c_[x.ravel() + X0 + 0.5, Y1 - y.ravel() - 0.5], workers=6)
d, k = d.reshape(z.shape), k.reshape(z.shape)
zone = (z - bed(P)[k] < high[k]) & (d < 260)
L, _ = label(zone)
zone = L == L[int(Y1 - wash[500, 1]), int(wash[500, 0] - X0)]
lab = np.where(zone, np.where(k < len(wash), k // 25, 120), -1).astype("i2")  # wash points are 4 m apart. 120 is the river, 121 the highway
B = np.load(W + "work/dem2.npz")
gi = ((float(B["y1"]) - 4235800 - (Y1 - y - 0.5)) // 6).astype(int)
gj = ((x + X0 + 0.5 - (float(B["x0"]) - 482000)) // 6).astype(int)
shape = B["z"].shape[0] // 3, B["z"].shape[1] // 3
flat = gi * shape[1] + gj
share = np.bincount(flat[zone], minlength=shape[0] * shape[1]).reshape(shape) / 36
lab6 = np.full(shape, -1, "i2")
mid = np.bincount(flat[zone], lab[zone], minlength=shape[0] * shape[1]).reshape(shape) / np.maximum(share * 36, 1)
on = share >= 0.3
lab6[on] = np.where(mid[on] > 100, 120, mid[on].round())
road = np.array(J["road"])[:, :2]
lab[zone & (cKDTree(road).query(np.c_[x.ravel() + X0 + 0.5, Y1 - y.ravel() - 0.5], workers=6)[0].reshape(z.shape) < 5.5)] = 121  # Highway 24
np.savez_compressed(W + "work/trail_zone.npz", z=z, zone=zone, lab=lab, lab6=lab6, x0=X0, y1=Y1, dx=1.0)
print("cells", zone.sum(), "of", zone.size, "6 m cells", on.sum(), "reaches", lab[lab < 100].max() + 1)
