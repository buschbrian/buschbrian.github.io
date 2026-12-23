# What the drawn water needs to know about the flood along the trail, worked out from the page's own files: run it again after each
# pack_trail_water.py. It reads trail.json, trail_water.bin.gz and trail_z.bin.gz, and writes trail_stream.bin.gz.
# For each 64 m water tile, on the same 2 m nodes as the water:
#   along, across   two distances in meters that follow the current around every bend, so waves and streaks can
#   way             the usual direction of the current
#   come, pace      the minute water arrives, and how fast its edge moves there. The model saves arrivals in half-minute steps, about
#                   50 m apart in the canyon. The edge's place between two steps is drawn in: it runs evenly from one to the next. At each
#                   half-minute step the same nodes are wet as in the model, and levels and currents are not touched
#   mud             the minute brown water from the wash has replaced the river's own water, followed back through the model's current
#   near            0 on the cliffs, where nothing is drawn. 1 where the node gets wet or touches one that does. Up to 127 in the narrow tongue
#                   that arrives first, before the water spreads sideways
#   sky             on 8 m nodes, how high the ground stands on the skyline in eight directions
from paths import O
import numpy as np, json, gzip
from numba import njit
from scipy.ndimage import binary_dilation, gaussian_filter, distance_transform_edt, label, map_coordinates
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve

J = json.load(open(O + "trail.json"))
W = J["water"]
X0, Y1, NX, NY, T = J["box"]
G, N = T + 1, T // 2 + 1
times = np.array(W["times"])
n, F, n2 = len(W["tiles"]), len(times), N * N
raw = gzip.open(O + "trail_water.bin.gz").read()
zraw = gzip.open(O + "trail_z.bin.gz").read()
ny, nx = NY * (N - 1) + 1, NX * (N - 1) + 1
STEP = 0.5  # minutes between the model's saved states

# the ground on 1 m nodes, 8 m ones farther out
wx, wy, ws = J["wide"]
c = len(J["tiles"])
wide = np.frombuffer(zraw, "<i2", wx * wy, c * G * G * 2).reshape(wy, wx) / 10
v, u = np.meshgrid(np.arange(NY * T + 1) / ws, np.arange(NX * T + 1) / ws, indexing="ij")
Z = map_coordinates(wide, [v, u], order=1, mode="nearest").astype("f4")
for t, (i, j) in enumerate(J["tiles"]):
    z = np.frombuffer(zraw, "<i2", G * G, t * G * G * 2).reshape(G, G).astype(int)
    z[:, 0] = z[:, 0].cumsum()
    Z[j * T : j * T + G, i * T : i * T + G] = z.cumsum(1) / 100
z2 = Z[::2, ::2]

# the water on one 2 m sheet
on = np.zeros((ny, nx), bool)
D, U, V = (np.zeros((F, ny, nx), "f4") for _ in range(3))
come = np.full((ny, nx), 9999.0)
at = lambda i, j: (slice(j * (N - 1), j * (N - 1) + N), slice(i * (N - 1), i * (N - 1) + N))
for t, (i, j) in enumerate(W["tiles"]):
    s = at(i, j)
    o = t * F * n2 * 4
    D[(slice(None), *s)] = np.frombuffer(raw, "<i2", F * n2, o).reshape(F, N, N).astype(int).cumsum(0) / 100
    q = np.frombuffer(raw, "i1", 2 * F * n2, o + F * n2 * 2).reshape(2, F, N, N).astype(int).cumsum(1) / 16
    U[(slice(None), *s)], V[(slice(None), *s)] = q
    come[s] = np.frombuffer(raw, "<u2", n2, n * F * n2 * 4 + t * n2 * 2).reshape(N, N) / 10
    on[s] = True
D -= z2
D[:, ~on] = -1
top = D.max(0)
wet = on & (top > 0.05)


# spread values a little way past the water's edge, weighing by w
def soft(a, w, r):
    return gaussian_filter(a * w, r) / (gaussian_filter(w.astype("f8"), r) + 1e-9)


m = np.clip(D, 0, None) * (D > 0.04)
fx, fy = (m * U).sum(0), (m * V).sum(0)
l = np.hypot(fx, fy)
w = wet * np.minimum(l, 20.0) ** 0.5
near = distance_transform_edt(~(l > 0.05), return_indices=True)[1]
fx, fy = fx / (l + 1e-9), fy / (l + 1e-9)
for r in (1.2, 1.2, 1.2):
    fx, fy = soft(fx, w, r), soft(fy, w, r)
fx, fy = np.where(l > 0.05, fx, fx[tuple(near)]), np.where(l > 0.05, fy, fy[tuple(near)])
l = np.hypot(fx, fy) + 1e-9
fx, fy = np.where(on, fx / l, 1), np.where(on, fy / l, 0)

# distances along and across: the smooth fields whose slopes best match that direction
idn = np.full((ny, nx), -1)
idn[on] = np.arange(on.sum())
k = on.sum()
g = np.where(wet, 1.0, 0.03)


def field(ex, ny_):
    R, C, A, b = [], [], [], np.zeros(k)
    for a_, b_, step in (
        ((slice(None), slice(0, -1)), (slice(None), slice(1, None)), ex),
        ((slice(0, -1), slice(None)), (slice(1, None), slice(None)), -ny_),
    ):
        ok = on[a_] & on[b_]
        p, q, e = idn[a_][ok], idn[b_][ok], np.minimum(g[a_], g[b_])[ok]
        v = e * (step[a_] + step[b_])[ok]  # 2 m apart, so half the sum times 2
        np.add.at(b, p, -v)
        np.add.at(b, q, v)
        R += [p, q, p, q]
        C += [p, q, q, p]
        A += [e, e, -e, -e]
    M = coo_matrix((np.concatenate(A), (np.concatenate(R), np.concatenate(C))), (k, k)).tocsc()
    M += coo_matrix((np.full(k, 1e-7), (np.arange(k), np.arange(k))), (k, k)).tocsc()
    o = np.zeros((ny, nx))
    o[on] = spsolve(M, b)
    return o


along, across = field(fx, fy), field(-fy, fx)


# an even edge inside each half-minute step. The first water is a narrow tongue in the lowest channel that widens as the level rises, so a
# node only leans on neighbors up and down the stream that got wet at nearly the same time
@njit(cache=True)
def relax(a, on, fx, fy, step, its):
    u = a - step * 0.5
    h, w_ = a.shape
    ks = [(j, i) for j in range(1, h - 1) for i in range(1, w_ - 1) if on[j, i]]
    for it in range(its):
        for j, i in ks if it % 2 else ks[::-1]:
            s = 0.0
            c = 0.0
            for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                q = (j + dj, i + di)
                if on[q] and abs(a[q] - a[j, i]) < 0.6:
                    e = (0.12 if abs(a[q] - a[j, i]) < 0.1 else 0.002) + ((di * fx[j, i] - dj * fy[j, i]) ** 2 / (dj * dj + di * di)) ** 6
                    s += e * u[q]
                    c += e
            if c:
                v = u[j, i] + 1.7 * (s / c - u[j, i])
                u[j, i] = min(a[j, i], max(a[j, i] - step + 0.02, v))
    return u


# minutes the tip takes to move a meter down the stream, from the arrivals in the tongue within 24 m
@njit(cache=True)
def slow(u, on, s, r):
    h, w_ = u.shape
    o = np.zeros((h, w_))
    for j in range(r, h - r):
        for i in range(r, w_ - r):
            if not on[j, i]:
                continue
            n = x = y = xx = xy = 0.0
            for b in range(j - r, j + r + 1):
                for a in range(i - r, i + r + 1):
                    p, q = s[b, a] - s[j, i], u[b, a] - u[j, i]
                    if on[b, a] and abs(q) < 2.0 and abs(p) < 26:
                        n += 1
                        x += p
                        y += q
                        xx += p * p
                        xy += p * q
            o[j, i] = min(max((n * xy - x * y) / (n * xx - x * x + 1e-6), 1 / 300), 1 / 12)
    return o


ever = on & (come < 6000)  # nodes the model never wets hold 6553.5
flat = relax(come, ever, fx, fy, STEP, 900)
print("largest change to an arrival: %.2f minutes earlier; nodes on the other side of a half-minute step: %d" % (
    (come - flat)[ever].max(), (np.ceil(flat[ever] / STEP - 1e-6) != np.round(come[ever] / STEP)).sum()))


# 1 in the tongue that comes first, 0 where the water only spreads sideways later as it rises. r: nodes to look around
@njit(cache=True)
def first(u, on, s, r):
    h, w_ = u.shape
    o = np.zeros((h, w_))
    for j in range(r, h - r):
        for i in range(r, w_ - r):
            if on[j, i]:
                low = u[j, i]
                for b in range(j - r, j + r + 1):
                    for a in range(i - r, i + r + 1):
                        if on[b, a] and abs(s[b, a] - s[j, i]) < 3:
                            low = min(low, u[b, a])
                o[j, i] = 1 - min(max((u[j, i] - low - 0.5) / 1.5, 0.0), 1.0)
    return o


lead = first(flat, ever, along, 4)
tongue = soft(lead, ever, 0.8) * ever
lead = lead > 0.4
pace = 1 / (soft(slow(flat, lead, along, 12), lead, 3) + 2e-3)
# past the water's edge the arrival goes on from the nearest wet node, so nothing blends with 6553.5
near = tuple(distance_transform_edt(~ever, return_indices=True)[1])
flat, pace = flat[near], np.clip(pace, 10, 500)[near]

# where the river's water has given way to the wash's: carry a dye with the model's current, second by second. Water from the wash is 1, and
# the water in the river before the flood and all that follows it from upstream is 0. The culvert under Highway 24 is not in the saved currents,
# so its two outlets give off wash water from the minute the flood reaches its upstream end
@njit(cache=True)
def dye(c, D, U, V, times, mix, outs, start):
    F, h, w_ = D.shape
    o = np.full((h, w_), 9999.0)
    ks = [(j, i) for j in range(1, h - 1) for i in range(1, w_ - 1) if D[:, j, i].max() > 0.05]
    for f in range(F - 1):
        n = int((times[f + 1] - times[f]) * 60)
        for q in range(n):
            k = q / n
            if times[f] + k * (times[f + 1] - times[f]) > start:
                for j, i in outs:
                    c[j, i] = 1
            old = c.copy()
            for j, i in ks:
                if (1 - k) * D[f, j, i] + k * D[f + 1, j, i] < 0.05:  # a dry bank takes the color of the water beside it
                    s = m = 0.0
                    for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                        if (1 - k) * D[f, j + dj, i + di] + k * D[f + 1, j + dj, i + di] > 0.05:
                            s += old[j + dj, i + di]
                            m += 1
                    if m:
                        c[j, i] = s / m
                    if c[j, i] > 0.5 and o[j, i] > 9000:
                        o[j, i] = times[f] + (q + 1) / 60
                    continue
                x = i - ((1 - k) * U[f, j, i] + k * U[f + 1, j, i]) / 2
                y = j + ((1 - k) * V[f, j, i] + k * V[f + 1, j, i]) / 2
                a, b = int(np.floor(x)), int(np.floor(y))
                t = e = 0.0
                for dj, di, g in ((0, 0, (1 - x + a) * (1 - y + b)), (0, 1, (x - a) * (1 - y + b)), (1, 0, (1 - x + a) * (y - b)), (1, 1, (x - a) * (y - b))):
                    v, u = b + dj, a + di
                    if 0 <= v < h and 0 <= u < w_ and (1 - k) * D[f, v, u] + k * D[f + 1, v, u] > 0.03:
                        t += g * old[v, u]
                        e += g
                if e > 1e-3:
                    r = t / e
                    s = m = 0.0
                    for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                        if (1 - k) * D[f, j + dj, i + di] + k * D[f + 1, j + dj, i + di] > 0.05:
                            s += old[j + dj, i + di]
                            m += 1
                    c[j, i] = r + mix * (s / m - r) if m else r
                if c[j, i] > 0.5 and o[j, i] > 9000:
                    o[j, i] = times[f] + (q + 1) / 60
    o[:, 0], o[:, -1] = o[:, 1], o[:, -2]
    o[0], o[-1] = o[1], o[-2]
    return o


river = on & (D[0] > 0.03) & (come < 1)
y, x = np.nonzero(river)
zone = (slice(max(y.min() - 60, 0), y.max() + 60), slice(max(x.min() - 60, 0), x.max() + 60))
mud = np.full((ny, nx), 715.0)
spot = lambda e, v: ((Y1 - v) / 2 - zone[0].start, (e - X0) / 2 - zone[1].start)
j, i = np.mgrid[: zone[0].stop - zone[0].start, : zone[1].stop - zone[1].start]
outs = np.argwhere(np.minimum(*(np.hypot(j - b, i - a) for b, a in (spot(1161.0, 929.4), spot(1166.0, 923.1)))) < 1.6)
b, a = (int(round(q)) for q in spot(1152, 914))
start = float(come[zone][b - 2 : b + 3, a - 2 : a + 3].min())
print("wash water reaches the culvert at minute", start)
# the river's own: all it reaches before that, and its banks
parts = label(on & ((come < start) | river), np.ones((3, 3)))[0]
own = (distance_transform_edt(~np.isin(parts, np.unique(parts[river]))) < 5)[zone]
mud[zone] = np.minimum(dye(np.where(own, 0.0, 1.0), D[:, zone[0], zone[1]], U[:, zone[0], zone[1]], V[:, zone[0], zone[1]], times.astype("f8"), 0.05, outs, start), 865)
mud[zone] = np.where(own, mud[zone], 715)
wets = on & (D.max(0) > 0.15)  # thinner films take the color of the nearest deeper water
mud = np.where(river | wets, mud, mud[tuple(distance_transform_edt(~(river | wets), return_indices=True)[1])])
b = mud[river]
print("river nodes %d, of these brown by the end %d, from minute %.1f, half of those by %.1f" % (river.sum(), (b < 865).sum(), b.min(), np.median(b[b < 865])))

# the skyline
hz = []
r = 4 * 1.25 ** np.arange(21)
base = np.where(on, np.maximum(z2, z2 + top), z2) + 0.5
for i, j in W["tiles"]:
    y, x = np.meshgrid(j * T + np.arange(9) * 8.0, i * T + np.arange(9) * 8.0, indexing="ij")
    b = map_coordinates(base, [y / 2, x / 2], order=1, mode="nearest")
    for q in range(8):
        a = q * np.pi / 4
        h = map_coordinates(Z, [y[..., None] - np.sin(a) * r, x[..., None] + np.cos(a) * r], order=1, mode="nearest")
        t = np.clip(((h - b[..., None]) / r).max(-1), 0, None)
        hz.append((255 * t / np.hypot(1, t)).round().astype("u1"))

# 16 m patches that ever hold water, so the page draws only those: west and south edge, first minute wet, lowest ground and highest water
Q = 8
patches = []
for i, j in W["tiles"]:
    for b in range((N - 1) // Q):
        for a in range((N - 1) // Q):
            s = (slice(j * (N - 1) + b * Q, j * (N - 1) + b * Q + Q + 1), slice(i * (N - 1) + a * Q, i * (N - 1) + a * Q + Q + 1))
            k = top[s] > 0.03
            if k.any():
                lo, hi = z2[s][k].min(), (z2 + top)[s][k].max()
                patches.append([X0 + i * T + a * 16, Y1 - j * T - (b + 1) * 16, round(float(flat[s][k].min()), 2), round(float(lo), 1), round(float(hi), 1)])

# water is only drawn between nodes that get wet or lie right beside one that does. On a cliff the levels farther out mean nothing
close = binary_dilation(ever & (top > 0.03), np.ones((3, 3))) & on

U4 = 0.04  # meters in a step of the two distances
head, body = [], [b"", b"", b"", b"", b""]
for i, j in W["tiles"]:
    s = at(i, j)
    b0 = []
    for a in (along, across):
        q = (a[s] / U4).round().astype(int)
        b0.append(int(q[0, 0]))
        q -= q[0, 0]
        d = q.copy()
        d[:, 1:] -= q[:, :-1]
        d[1:, 0] -= q[:-1, 0]
        body[0] += np.clip(d, -32767, 32767).astype("<i2").tobytes()
    head.append(b0)
    body[1] += np.clip(((flat[s] - 600) * 100).round(), 0, 65535).astype("<u2").tobytes()
    body[2] += np.clip(((mud[s] - 600) * 100).round(), 0, 65535).astype("<u2").tobytes()
    body[3] += b"".join((a[s] * 127).round().astype("i1").tobytes() for a in (fx, fy)) + (pace[s] / 2).round().astype("u1").tobytes() + (close[s] * (1 + 126 * tongue[s])).round().astype("u1").tobytes()
body[4] = b"".join(h.tobytes() for h in hz)
h = json.dumps(dict(run=W["run"], tiles=len(head), unit=U4, base=head, patches=patches), separators=(",", ":")).encode()
h += b" " * (-len(h) % 4)
out = np.array([len(h)], "<u4").tobytes() + h + b"".join(body)
open(O + "trail_stream.bin.gz", "wb").write(gzip.compress(out, 9, mtime=0))
p = pace[lead & (top > 0.5)]
print("tiles", n, "patches", len(patches), "nodes", on.sum(), "edge pace m/s", np.percentile(p / 60, [10, 50, 90]).round(2), "bytes", len(gzip.compress(out, 9)))
if "map" in __import__("sys").argv:
    from PIL import Image
    a = np.where((river | wets)[zone], (mud[zone] - 715) / 150 * 255, 0).astype("u1")
    Image.fromarray(np.dstack([a, np.where(river[zone], 200, 0).astype("u1"), np.where((river | wets)[zone], 90, 0).astype("u1")])).resize((a.shape[1] * 3, a.shape[0] * 3), 0).save("local/mud.png")
