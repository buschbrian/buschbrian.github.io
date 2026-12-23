# The water for the trailhead and canyon views, cut from the whole-trail run so that all three views show the same flood. It writes
# work/nest_lot_{tag}trail.npz and nest_wash_{tag}trail.npz, laid out as flood_local.py does, for the packing scripts.
# flood_from_trail.py trail_run
from paths import W
import numpy as np, sys
from scipy.ndimage import uniform_filter1d

tag = sys.argv[1]
T = np.load(W + f"work/nest_trail_{tag}.npz")
z, cells = T["z"], T["cells"]
X0, Y1 = int(T["x0"]), int(T["y1"])
parts = {k: T[k] for k in "huv"}
S = np.load(W + f"work/flood_{tag}.npz")["sq"]  # the three inflows, as flood_local.py takes them. The fall in the trailhead view follows the third
Q = np.c_[696 + S[:, 0] / 60, np.clip(uniform_filter1d(S[:, 1:4], 21, axis=0), 0, None)]
for site, ex, ey, x0, y1, nx, ny in (("lot", 481000, 4235000, -160, 420, 620, 560), ("wash", 482000, 4235800, -260, 350, 560, 320)):
    r, c = Y1 - (y1 + ey), x0 + ex - X0
    i, j = cells // z.shape[1] - r, cells % z.shape[1] - c
    k = (i >= 0) & (i < ny) & (j >= 0) & (j < nx)
    new = {name: np.zeros((len(T["t"]), ny, nx), "f2") for name in "huv"}
    for name in "huv":
        new[name][:, i[k], j[k]] = parts[name][:, k]
    np.savez_compressed(W + f"work/nest_{site}_{tag}trail.npz", **new, t=T["t"], z=z[r : r + ny, c : c + nx] + 1600, x0=x0, y1=y1, Q=Q, n=T["n"])
    print(site, "deepest", new["h"].max())
