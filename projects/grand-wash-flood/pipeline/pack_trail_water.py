# Pack the flood along the whole trail: water level, current and the minute water arrives, on 2 m nodes in the 64 m tiles of pack_trail.py.
# pack_trail_water.py tag   reads work/nest_trail_{tag}.npz, the 1 m model from the trailhead to the river (flood_trail.py)
# File: for each tile, level in cm above 1600 m [frames, 33, 33] int16, then east and north current in 1/16 m/s int8, each as the
# change since the frame before; then the arrival minute times 10 [33, 33] uint16. 0 is the river, wet before the flood. 65535 is ground
# that stays dry and is not beside water.
# A node is where four cells of the model meet. It takes the mean of those that are wet. A dry node within EDGE meters of water takes the
# level of that water, so the drawn surface runs into the bank and meets it at the shore, but it stays LOW under the lowest dry ground
# within 2 m, so that no water shows in a hollow or at the foot of a cliff where the model has none. Farther out it lies 0.6 m under.
from paths import W, O
import numpy as np, json, gzip, sys
from scipy.ndimage import distance_transform_edt, label, minimum_filter

tag = sys.argv[1]
EDGE, LOW, PAD = 6, 0.03, 8
J = json.load(open(O + "trail.json"))
X0, Y1, NX, NY, T = J["box"]
times = np.arange(715, 860.1, 2.5)
c = np.load(W + f"work/nest_trail_{tag}.npz")
gx0, gy1, bed, t = int(c["x0"]) - 482000, int(c["y1"]) - 4235800, c["z"], c["t"]
h, U, V, cells = c["h"], c["u"], c["v"], c["cells"]
ever = np.zeros(bed.size, bool)
ever[cells] = h.max(0) > 0.08
L, _ = label(ever.reshape(bed.shape), np.ones((3, 3)))
size = np.bincount(L.ravel())
size[0] = 0
main = L == size.argmax()  # only water that joins the wash. Puddles up on ledges are left out
print("wet at some time %d cells, joined to the wash %d" % (ever.sum(), main.sum()))
join = main.ravel()[cells]
come = np.full(bed.size, np.inf)
come[cells] = np.where(join, np.where(h[0] > 0.08, 0, t[np.argmax(h > 0.08, axis=0)]), np.inf)
come = come.reshape(bed.shape)
A = []
for m in times:
    i = int(np.argmin(abs(t - m)))
    A.append(np.where(join, h[max(0, i - 1) : i + 2].astype("f4").mean(0), 0))
    A[-1] = A[-1], U[i], V[i]
place = np.full(bed.size, -1)
place[cells] = np.arange(len(cells))
place = np.pad(place.reshape(bed.shape), PAD + 1, constant_values=-1)
bedp, comep = np.pad(bed, PAD + 1, mode="edge"), np.pad(come, PAD + 1, constant_values=np.inf)
four = lambda a: (a[:-1, :-1] + a[1:, :-1] + a[:-1, 1:] + a[1:, 1:])[::2, ::2]
keep, out, arr = [], [], []
for i, j in J["tiles"]:
    r, q = gy1 - (Y1 - j * T) - 1 + 1, X0 + i * T - gx0 - 1 + 1  # padded row and column of the window's first cell
    if r < 0 or q < 0 or r + T + 2 * PAD + 2 > bedp.shape[0] or q + T + 2 * PAD + 2 > bedp.shape[1]:
        continue
    s = slice(r, r + T + 2 * PAD + 2), slice(q, q + T + 2 * PAD + 2)
    b, w, p = bedp[s], comep[s], place[s]
    if not np.isfinite(w[PAD : -PAD, PAD : -PAD]).any():
        continue
    d, (ia, ib) = distance_transform_edt(~np.isfinite(w), return_indices=True)
    near = np.where(d < EDGE, w[ia, ib], np.inf)
    cut = lambda a: a[PAD:-PAD, PAD:-PAD]
    n4 = cut(near)
    first = np.minimum(np.minimum(n4[:-1, :-1], n4[1:, :-1]), np.minimum(n4[:-1, 1:], n4[1:, 1:]))[::2, ::2]
    lev, cur = [], []
    for a, u, v in A:
        h1, u1, v1 = [np.where(p >= 0, x[p], 0).astype("f4") for x in (a, u, v)]
        on = h1 > 0.03
        n = four(cut(on).astype("f4"))
        m = np.maximum(n, 1)
        low = cut(minimum_filter(np.where(on, 99.0, b), 4))[1:, 1:][::2, ::2]  # the lowest dry ground within 2 m of the node
        l, cu, cv = low - 0.6, 0 * low, 0 * low
        if on.any():
            d, (ia, ib) = distance_transform_edt(~on, return_indices=True)
            ia, ib, by = [cut(x)[1:, 1:][::2, ::2] for x in (ia, ib, d < EDGE)]
            wet = b + h1
            l = np.where(n > 0, four(cut(np.where(on, wet, 0))) / m, np.where(by, np.minimum(wet[ia, ib], low - LOW), l))
            cu, cv = [np.where(n > 0, four(cut(np.where(on, x, 0))) / m, np.where(by, x[ia, ib], 0)) for x in (u1, v1)]
        lev.append(l)
        cur.append((cu, cv))
    K = (np.array(lev) * 100).round().astype("<i2")
    C = (np.array(cur).transpose(1, 0, 2, 3) * 16).round().clip(-127, 127).astype("i1")
    assert K.shape[1:] == (T // 2 + 1, T // 2 + 1)
    K[1:] -= K[:-1].copy()
    C[:, 1:] -= C[:, :-1].copy()
    keep.append([i, j])
    out.append(K.tobytes() + C.tobytes())
    arr.append((np.minimum(first, 6553.5) * 10).round().astype("<u2").tobytes())
raw = gzip.compress(b"".join(out) + b"".join(arr), 9, mtime=0)
open(O + "trail_water.bin.gz", "wb").write(raw)
J["water"] = dict(tiles=keep, times=times.tolist(), run=tag)
json.dump(J, open(O + "trail.json", "w"), separators=(",", ":"))
print("water tiles", len(keep), "frames", len(times), "MB %.2f" % (len(raw) / 1e6))
