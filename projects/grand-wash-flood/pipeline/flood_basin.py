# Rain-on-ground flood model of the whole Grand Wash basin, 6 m cells.
# flood_basin.py scale tag threads ia_m loss_mm_h roughness [smooth]
# "smooth" damps the sloshing in steep one-cell channels, but it also slows and lowers the flood. The scene does not use it.
# For tests, any of these can follow: avg=0.2 cfl=0.5 limit=1.2 sets one difference between the two kinds of run on its own,
# and books keeps the water account: work/books_{tag}.npz has rain, water soaked in, stored and out, and the flow summed over
# time through the sections and through the edges of the reaches in work/trail_zone.npz.
# Slots narrower than a cell are kept open by cutting the drainage path down through them.
# Local inertial form of the shallow water equations (Bates and others, 2010; de Almeida, 2012).
from paths import W
import numpy as np, sys, time
from numba import njit, set_num_threads
from swe import core, spans
from scipy.ndimage import map_coordinates, binary_dilation
from pyproj import Transformer

set_num_threads(int(sys.argv[3]) if len(sys.argv) > 3 else 10)
scale = float(sys.argv[1])
tag = sys.argv[2]
IA = float(sys.argv[4])
FR = float(sys.argv[5])
RN = float(sys.argv[6])
SHARP = "smooth" not in sys.argv[7:]
own = dict(a.split("=") for a in sys.argv[7:] if "=" in a)
AVG = float(own.get("avg", 0.0 if SHARP else 0.2))
CFL = float(own.get("cfl", 0.6 if SHARP else 0.5))
LIM = float(own.get("limit", 1.5 if SHARP else 1.2))
BOOKS = "books" in sys.argv[7:]
D = np.load(W + "work/dem2.npz")
z2 = D["z"]
x0, y1 = float(D["x0"]), float(D["y1"])
F = 3
dx = 2.0 * F
blk = z2[: z2.shape[0] // F * F, : z2.shape[1] // F * F].reshape(z2.shape[0] // F, F, z2.shape[1] // F, F)
z = blk.mean((1, 3)).astype("f4")
zlo = blk.min((1, 3)).astype("f4")
ny, nx = z.shape
B = np.load(W + "work/basin10.npz")
m = B["mask"]
yy = y1 - (np.arange(ny) + 0.5) * dx
xx = x0 + (np.arange(nx) + 0.5) * dx
mi = ((B["y1"] - yy) / 10).astype(int)
mj = ((xx - B["x0"]) / 10).astype(int)
mask = binary_dilation(m, iterations=4)[np.ix_(mi, mj)]
import heapq


@njit
def drainpath(z):
    ny, nx = z.shape
    par = -np.ones(ny * nx, np.int64)
    done = np.zeros(ny * nx, np.bool_)
    f = z.ravel().copy()
    order = np.empty(ny * nx, np.int64)
    n = 0
    h = [(f[0], 0)]
    done[0] = True
    for i in range(ny):
        for j in range(nx):
            if (i == 0 or j == 0 or i == ny - 1 or j == nx - 1) and not done[i * nx + j]:
                heapq.heappush(h, (f[i * nx + j], i * nx + j))
                done[i * nx + j] = True
    while len(h) > 0:
        e, k = heapq.heappop(h)
        order[n] = k
        n += 1
        i = k // nx
        j = k % nx
        for a, b in ((i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1)):
            if a >= 0 and b >= 0 and a < ny and b < nx and not done[a * nx + b]:
                q = a * nx + b
                done[q] = True
                par[q] = k
                f[q] = max(f[q], e)
                heapq.heappush(h, (f[q], q))
    return par, order


@njit
def carve(z, zlo, par, order, amin):
    acc = np.ones(z.size)
    s = z.ravel()
    lo = zlo.ravel()
    for t in range(order.size - 1, -1, -1):
        k = order[t]
        if par[k] >= 0:
            acc[par[k]] += acc[k]
    for k in range(s.size):
        if acc[k] > amin:
            s[k] = lo[k]
    for t in range(order.size - 1, -1, -1):
        k = order[t]
        p = par[k]
        if p >= 0 and acc[k] > amin and s[p] > s[k]:
            s[p] = s[k]
    return acc


par, order = drainpath(zlo)
zb = z.copy()
acc = carve(z, zlo, par, order, 300.0)
acc = acc.reshape(z.shape)
print("cells cut", int((zb - z > 0.5).sum()), "deepest cut", float((zb - z)[mask].max()))
# keep the river side open: cells below the mouth drain away
R = np.load(W + "work/rain2.npz")
a, c, e, f = R["t"]
cube = R["cube"] * scale
times = R["times"]
gx, gy = np.meshgrid(xx[::25], yy[::25])
lo, la = Transformer.from_crs(26912, 4326, always_xy=True).transform(gx, gy)
rc = np.stack([(la - f) / e - 0.5, (lo - c) / a - 0.5])
kmap = np.arange(ny) / 25.0
kj = np.arange(nx) / 25.0
ki = np.minimum(kmap.astype(int), gx.shape[0] - 1)[:, None]
kk = np.minimum(kj.astype(int), gx.shape[1] - 1)[None, :]


def rainfield(k):
    return map_coordinates(cube[k], rc, order=1).astype("f4")


h = np.zeros_like(z)
qx = np.zeros_like(z)
qy = np.zeros_like(z)
ox = np.zeros_like(z)
oy = np.zeros_like(z)
cum = np.zeros_like(z)
hmax = np.zeros_like(z)
tarr = np.full(z.shape, np.nan, "f4")


def at(x, y):
    return int((y1 - y) / dx), int((x - x0) / dx)


# cross-sections: total flow through a box edge normal to the wash
secs = {"trailhead": (481340, 4235350), "narrows": None, "mouth": (483100, 4236700)}
# drain: cells at the lowest edge near the mouth
mo = at(483170, 4236740)
w = acc[mo[0] - 20 : mo[0] + 20, mo[1] - 20 : mo[1] + 20] * mask[mo[0] - 20 : mo[0] + 20, mo[1] - 20 : mo[1] + 20]
print("basin km2 at mouth", w[w < 1.05e6].max() * dx * dx / 1e6)
drain = np.zeros_like(mask)
drain[max(mo[0] - 30, 0) : mo[0] + 30, mo[1] - 6 : mo[1] + 30] = True
drain &= mask
print("grid", z.shape, "cells", int(mask.sum()), "mouth z", z[mo], flush=True)
t0 = 11 * 60 + 36
T = 0.0
end = (15 * 60 + 30 - t0) * 60.0
dt = 0.2
hist = []
SQ = []
fr = []
ft = []
nexth = 0
nextf = 0
hm = 0.1
vin = 0
vout = 0
W0 = time.time()
k = -1


def sec(ax, x, y0_, y1_):
    if ax == "x":
        j = int((x - x0) / dx)
        a, b = at(0, y1_)[0], at(0, y0_)[0]
        return lambda: float(qx[a:b, j].sum() * dx)
    i = at(0, x)[0]
    a, b = at(y0_, 0)[1], at(y1_, 0)[1]
    return lambda: float(-qy[i, a:b].sum() * dx)


S_ = [
    sec("y", 4234960, 480860, 481000),
    sec("x", 480885, 4235060, 4235220),
    sec("y", 4235090, 481225, 481285),
    sec("x", 481340, 4235200, 4235520),
    sec("x", 482340, 4235940, 4236110),
]


def flows():
    return [f() for f in S_]


cr = (slice(*sorted((at(0, 4237450)[0], at(0, 4234500)[0]))), slice(at(480300, 0)[1], at(483500, 0)[1]))
np.savez(
    W + "work/crop_%s.npz" % tag,
    i0=cr[0].start,
    j0=cr[1].start,
    x0=x0 + cr[1].start * dx,
    y1=y1 - cr[0].start * dx,
    dx=dx,
    z=z[cr],
)
sp = spans(np.ones_like(mask))
lost = np.zeros(len(sp))
soaked = 0.0
if BOOKS:
    lab = np.load(W + "work/trail_zone.npz")["lab6"].astype(int)
    lab[drain] = -2
    fx = np.argwhere(mask[:, :-1] & mask[:, 1:] & (lab[:, :-1] != lab[:, 1:]))
    fy = np.argwhere(mask[:-1] & mask[1:] & (lab[:-1] != lab[1:]))
    ax, ay = tuple(fx.T), tuple(fy.T)
    sx, sy, ssec = np.zeros(len(fx)), np.zeros(len(fy)), np.zeros(5)
    BK = []
    print("reach edges", len(fx), len(fy), "zone cells", int((lab >= 0).sum()))
while T < end:
    kn = int(((t0 + T / 60) - (9 * 60)) // 2)
    if kn != k:
        k = kn
        rain = rainfield(min(k, len(cube) - 1))
    dt = min(CFL * dx / np.sqrt(9.81 * max(hm, 0.05)), 1.0)
    ox[:] = qx
    oy[:] = qy
    hm = core(z, h, qx, qy, ox, oy, mask, rain, ki, kk, cum, dt, dx, RN, IA, FR, AVG, LIM, sp, lost)
    if BOOKS:
        soaked += lost.sum()
        sx += qx[ax] * (dt * dx)
        sy += qy[ay] * (dt * dx)
        ssec += np.array(flows()) * dt
    if T >= nexth or True:
        o = h[drain].sum() * dx * dx
        h[drain] = 0
        vout += o
    T += dt
    if T >= nexth:
        nexth += 30
        i, j = at(481340, 4235350)
        # flow past a square ring 60 m round the trailhead cell, downstream (east) side
        q = qx[i - 45 : i + 45, j + 8].sum() * dx
        hist.append(
            (
                T,
                q,
                vout,
                h[mask].sum() * dx * dx,
                h[i - 8 : i + 8, j - 8 : j + 8].max(),
                qx[i - 45 : i + 45, j - 150].sum() * dx,
            )
        )
        SQ.append((T, *flows()))
        hmax = np.maximum(hmax, h)
        tarr[np.isnan(tarr) & (h > 0.3)] = T
        if BOOKS:
            sto = np.bincount(lab.ravel() + 2, h.ravel(), 130) * dx * dx
            BK.append((T, float(cum[mask].sum(dtype="f8")) * dx * dx, soaked * dx * dx, vout, sto, sx.copy(), sy.copy(), ssec.copy()))
    if T >= nextf:
        nextf += 30
        fr.append(h[cr].astype("f2"))
        ft.append(T)
    if len(hist) % 40 == 0 and T - dt < nexth - 30:
        print(
            "%.0f min  hmax %.1f  q %.0f  out %.0f  wall %.0f" % (T / 60, hm, hist[-1][1], vout, time.time() - W0),
            flush=True,
        )
H = np.array(hist)
np.savez_compressed(
    W + "work/flood_%s.npz" % tag,
    hist=H,
    sq=np.array(SQ),
    scale=scale,
    ia=IA,
    loss=FR,
    rough=RN,
    frames=np.array(fr),
    ft=np.array(ft),
    hmax=hmax,
    tarr=tarr,
    t0=t0,
)
if BOOKS:
    np.savez_compressed(
        W + "work/books_%s.npz" % tag,
        **{k: np.array([b[i] for b in BK]) for i, k in enumerate(("T", "rain", "lost", "out", "stored", "sx", "sy", "secs"))},
        fx=fx,
        fy=fy,
        lab6=lab,
        x0=x0,
        y1=y1,
        dx=dx,
        t0=t0,
        avg=AVG,
        cfl=CFL,
        limit=LIM,
        scale=scale,
        ia=IA,
        loss=FR,
        rough=RN,
    )
    b = BK[-1]
    print("books m3: rain %.0f = soaked in %.0f + out %.0f + stored %.0f, residual %.0f" % (b[1], b[2], b[3], H[-1, 3], b[1] - b[2] - b[3] - H[-1, 3]))
Qm = np.diff(H[:, 2]) / np.diff(H[:, 0])
clock = lambda s: "%02d:%02d" % divmod(int(t0 + s / 60), 60)
print("rain m3", (cum[mask].sum() * dx * dx), "out", vout, "left", H[-1, 3])
print(
    "trailhead peak m3/s %.0f (%.0f cfs) at %s, first >1 m3/s at %s"
    % (H[:, 1].max(), H[:, 1].max() * 35.3, clock(H[H[:, 1].argmax(), 0]), clock(H[np.argmax(H[:, 1] > 1), 0]))
)
print(
    "mouth peak m3/s %.0f (%.0f cfs) at %s, first >1 at %s"
    % (Qm.max(), Qm.max() * 35.3, clock(H[Qm.argmax() + 1, 0]), clock(H[np.argmax(Qm > 1) + 1, 0]))
)
Z = np.array(SQ)
for k, nm in enumerate(("upper wash", "Cassidy Canyon", "Bear Canyon fall", "below the lot", "narrows")):
    q = Z[:, k + 1]
    print(
        "%-17s peak %.0f m3/s at %s, over 1 at %s, over 15 at %s, at 13:45 %.0f, 14:30 %.0f, 15:20 %.0f"
        % (
            nm,
            q.max(),
            clock(Z[q.argmax(), 0]),
            clock(Z[np.argmax(q > 1), 0]),
            clock(Z[np.argmax(q > 15), 0]) if q.max() > 15 else "-",
            *[q[np.argmin(abs(Z[:, 0] - (m - t0) * 60))] for m in (825, 870, 920)],
        )
    )
P = np.argwhere((h > 2) & mask)
print(
    "deep water left:",
    [(int(x0 + b * dx), int(y1 - a * dx), round(float(h[a, b]), 1)) for a, b in P[:: max(1, len(P) // 12)]],
)
print("trailhead max depth near", H[:, 4].max())
print("canyon hmax p99", np.percentile(hmax[cr][hmax[cr] > 0.3], [50, 90, 99]))
