# The flood on 1 m ground along the whole of Grand Wash in one piece: from above the upper trailhead, through the Narrows,
# over and under Highway 24, and into the Fremont River, downstream to 483950 E. Run flood_zone.py first.
# flood_trail.py basin_tag threads [culvert=1] [river=1.2] [avg=0] [out=name]
# culvert is the share of the two boxes under the road that is open. river is the steady flow of the Fremont in cubic meters a second.
# avg is the averaging between cells (see swe.py). flood_local.py uses 0.2, which makes channels that cross the grid too deep
# (flood_test.py, case 4), so this model leaves it out.
# Water comes in at the same three places as flood_local.py uses for the trailhead, and from the side canyons, reach by reach,
# as the 6 m model gave it (work/books_{basin_tag}.npz, from flood_basin.py with "books"). Both are averaged over 10 minutes.
# Meters x east, y north, z up from 482000 E 4235800 N 1600 m.
from paths import W
import numpy as np, sys, time
from pathlib import Path
from numba import njit, prange, set_num_threads, set_parallel_chunksize
from scipy.ndimage import uniform_filter1d
from swe import core, keep, spans

tag = sys.argv[1]
set_num_threads(int(sys.argv[2]))
own = dict(a.split("=") for a in sys.argv[3:])
OPEN, RIVER, NAME = float(own.get("culvert", 1)), float(own.get("river", 1.2)), own.get("out", tag)
AVG = float(own.get("avg", 0))
START, FIRST, END, EVERY = 515.0, 715.0, float(own.get("end", 861)), 0.5  # minutes after midnight. The river fills its bed before the flood
FAST = 575.0  # until then the river gets 6 m3/s, so that its pools fill sooner
N, DX = 0.045, 1.0
D = np.load(W + "work/trail_zone.npz")
z, zone, lab = D["z"], D["zone"], D["lab"].astype(int)
X0, Y1 = int(D["x0"]), int(D["y1"])
ny, nx = z.shape
yy, xx = np.nonzero(zone)
xx, yy = xx + X0 + 0.5, Y1 - yy - 0.5
flat = np.flatnonzero(zone)
zf = z.ravel()[flat]


def cells(x, y, r, slack=0.8):
    k = flat[np.hypot(xx - x, yy - y) < r]
    return k[z.ravel()[k] < z.ravel()[k].min() + slack]


# the three inflows at the trailhead, as flood_local.py takes them
S = np.load(W + f"work/flood_{tag}.npz")["sq"]
clock = 696 + S[:, 0] / 60
three = np.clip(uniform_filter1d(S[:, 1:4], 21, axis=0), 0, None)
src = [(cells(-1108, -928, 7), three[:, 0]), (cells(-1128, -649, 6), three[:, 1]), (cells(-749, -693, 4), three[:, 2])]


def sides():
    """What each 100 m reach of the 6 m model gained from its sides and from rain, less what soaked in, and where most of it came in."""
    B = np.load(W + f"work/books_{tag}.npz")
    L, R = B["lab6"], B["stored"][:, 2:46]  # reaches 0 to 43. Below that the 6 m model drains away
    gain, best = np.diff(R, axis=0, prepend=0).T.copy(), {}
    for F, C, down in ((B["fx"], B["sx"], (0, 1)), (B["fy"], B["sy"], (1, 0))):
        p, r = L[tuple(F.T)], L[F[:, 0] + down[0], F[:, 1] + down[1]]
        flow = np.diff(C, axis=0, prepend=0)
        for k in range(len(F)):
            for me, other, way in ((p[k], r[k], -1), (r[k], p[k], 1)):
                if 0 <= me < 44:
                    if other >= 0 or other == -2:  # what passes on to or comes from the next reach is not a gain
                        gain[me] -= way * flow[:, k]
                    elif way * C[-1, k] > best.get(me, (0,))[0]:
                        i, j = F[k] + (np.array(down) if way < 0 else 0)
                        best[me] = way * C[-1, k], B["x0"] + (j + 0.5) * 6 - 482000, B["y1"] - (i + 0.5) * 6 - 4235800
    out = []
    for r in sorted(best):
        q = gain[r] / 30
        v = np.clip(uniform_filter1d(q, 21), 0, None)
        v *= max(q.sum(), 0) / max(v.sum(), 1e-9)
        x, y = best[r][1:]
        near = np.argmin(np.hypot(xx - x, yy - y))
        out.append((r, xx[near], yy[near], v))
    return out


for r, x, y, q in sides():
    if r not in (0, 3, 7):  # these three reaches hold the three inflows above
        src.append((cells(x, y, 2.5 if q.max() < 1 else 4.0), q))
        print("reach %d at %.0f, %.0f: %.0f m3, peak %.2f m3/s" % (r, x, y, q.sum() * 30, q.max()))
src.append((cells(790, 1702, 5), np.full(len(clock), RIVER)))
who = np.concatenate([np.full(len(k), i) for i, (k, _) in enumerate(src)])
where = np.concatenate([k for k, _ in src])
size = np.array([len(k) for k, _ in src], float)
Q = np.array([q for _, q in src])
print("sources", len(src), "cells", int(size.sum()), "peak m3/s", Q.max(1).round(1).tolist())

# Two box culverts, each 70 by 70 inches (UDOT inventory, surveyed 2010). Their places and floors are read from the lidar beside the road.
BOX = 70 * 0.0254
PIPES = [((1153.0, 923.9, -15.0), (1161.0, 929.4, -15.2)), ((1157.7, 917.4, -15.6), (1166.0, 923.1, -15.75))]
mouth_of = lambda p: flat[(np.hypot(xx - p[0], yy - p[1]) < 3.2) & (zf < p[2] + 0.5)]
inlets, outlets = [mouth_of(a) for a, _ in PIPES], [mouth_of(b) for _, b in PIPES]
floors = np.array([(a[2], b[2]) for a, b in PIPES])
for a, b in zip(inlets, outlets):
    print("culvert cells in", len(a), "ground", z.ravel()[a].min(), "out", len(b), "ground", z.ravel()[b].min())


@njit
def culvert(head, tail, lo, end, share):
    """The most a box passes with water at these levels: the least of a weir at the inlet, a full inlet and a full barrel."""
    H = head - lo
    if share <= 0 or H <= 0.02 or head <= tail:
        return 0.0
    w, g = BOX * share, 9.81
    q = 1.7 * w * H**1.5
    if H > BOX:
        q = min(q, 0.6 * w * BOX * np.sqrt(2 * g * (H - BOX / 2)))
    d = head - max(tail, end + 0.75 * min(H, BOX))
    return min(q, 0.725 * w * min(H, BOX) * np.sqrt(2 * g * d)) if d > 0 else 0.0


@njit
def feed(h, z, q, who, where, size, dt, edge, fed):
    hf = h.ravel()
    for k in range(len(where)):
        a = q[who[k]] * dt / size[who[k]]
        hf[where[k]] += a
        fed[who[k]] += a
    o = 0.0
    for k in edge:
        o += hf[k]
        hf[k] = 0
    return o


@njit
def under(h, z, inlet, outlet, lo, end, share, dt, pipe, eased, c):
    """Take water in at one side of the road and let it out at the other."""
    hf, zf = h.ravel(), z.ravel()
    got, lev, wet, low = 0.0, 0.0, 0, 0.0
    for k in inlet:
        got += hf[k]
        if hf[k] > 0.02:
            lev += zf[k] + hf[k]
            wet += 1
    for k in outlet:
        low += zf[k] + hf[k]
    q = culvert(lev / wet, low / len(outlet), lo, end, share) if wet > 0 else 0.0
    eased[c] += (q - eased[c]) * min(1.0, dt / 2)  # over 2 seconds, so that it does not chatter
    v = min(eased[c] * dt, 0.5 * got)
    if v > 0:
        for k in inlet:
            hf[k] -= hf[k] * v / got
        for k in outlet:
            hf[k] += v / len(outlet)
        pipe[c] += v


@njit(parallel=True)
def awake(h, sp):
    """Which runs of cells have water in them or within 16 m of them. Water moves one cell a step at most, so the rest can wait."""
    ny, nx = h.shape
    f = np.zeros(((ny >> 4) + 3, (nx >> 4) + 3), np.bool_)
    on = np.zeros(len(sp), np.bool_)
    for s in prange(len(sp)):
        i = sp[s, 0]
        for j in range(sp[s, 1], sp[s, 2]):
            if h[i, j] > 0:
                f[(i >> 4) + 1, (j >> 4) + 1] = True
    for s in prange(len(sp)):
        i = sp[s, 0] >> 4
        on[s] = f[i : i + 3, sp[s, 1] >> 4 : (sp[s, 2] >> 4) + 3].any()
    return on


@njit
def pass_by(qx, qy, ex, ey, sx, sy, dt):
    a, b = qx.ravel(), qy.ravel()
    for k in range(len(ex)):
        sx[k] += a[ex[k]] * dt
    for k in range(len(ey)):
        sy[k] += b[ey[k]] * dt


@njit
def note(h, qx, qy, flat, ah, au, av, nx):
    h, qx, qy = h.ravel(), qx.ravel(), qy.ravel()
    for i in range(len(flat)):
        k = flat[i]
        ah[i] += h[k]
        au[i] += (qx[k] + qx[k - 1]) / 2
        av[i] -= (qy[k] + qy[k - nx]) / 2


# the reaches, with the road apart, so that flow onto and off the road can be told
ex = np.flatnonzero(zone[:, :-1] & zone[:, 1:] & (lab[:, :-1] != lab[:, 1:]))
ex = ex // (nx - 1) * nx + ex % (nx - 1)
ey = np.flatnonzero(zone[:-1] & zone[1:] & (lab[:-1] != lab[1:]))
sx, sy = np.zeros(len(ex)), np.zeros(len(ey))
edge = flat[xx > X0 + nx - 4]
h, qx, qy, ox, oy = [np.zeros_like(z) for _ in range(5)]
cum = np.ones_like(z)
rain, ki, kk = np.zeros((1, 1), "f4"), np.zeros((ny, 1), np.int64), np.zeros((1, nx), np.int64)
every, river = spans(zone, 64), spans(zone & (lab >= 120), 64)
fed, pipe, eased, out = np.zeros(len(src)), np.zeros(2), np.zeros(2), 0.0
ah, au, av, n = [np.zeros(len(flat)) for _ in range(3)] + [0]
F, TM, BK = [], [], []
T, step, hm, nxt, W0 = START, 0, 0.1, FIRST + EVERY, time.time()
sp = river
live = sp
lost = np.zeros(len(every))
set_parallel_chunksize(24)
only = np.zeros(len(src))
only[-1] = 1
full = Path(W + f"work/river_{RIVER}.npz")  # the river just before the flood, kept from an earlier run
if full.exists():
    k = np.load(full)
    h[:], qx[:], qy[:], T, early, out = k["h"], k["qx"], k["qy"], FIRST, k["early"], k["out"]
while T < END:
    if T >= FIRST and sp is river:
        if not full.exists():
            np.savez_compressed(full, h=h, qx=qx, qy=qy, early=early, out=out)
        sp = every
        only[:] = 1
        print("river flows out at %.2f m3/s in its last 10 minutes alone" % ((out - early) / 600))
        fed[:], pipe[:], out, begin = 0, 0, 0.0, h.sum(dtype="f8")
        print("river wet: %.0f m3, %.2f m deep, wall %.0f" % (begin, hm, time.time() - W0), flush=True)
    dt = min(0.45 * DX / np.sqrt(9.81 * max(hm, 0.05)), 0.25)
    q = np.array([np.interp(T, clock, a) for a in Q]) * only if step % 8 == 0 or T < FIRST + 0.1 else q
    if T < FAST:
        q[-1] = max(RIVER, 6.0)
    if step % 8 == 0 or sp is every and T < FIRST + 0.1:
        live = sp[awake(h, sp)]
    keep(ox, qx, live)
    keep(oy, qy, live)
    hm = core(z, h, qx, qy, ox, oy, zone, rain, ki, kk, cum, dt, DX, N, -1.0, 0.0, AVG, 1.2, live, lost)
    out += feed(h, z, q, who, where, size, dt, edge, fed)
    for c in range(2):
        under(h, z, inlets[c], outlets[c], *floors[c], OPEN, dt, pipe, eased, c)
    pass_by(qx, qy, ex, ey, sx, sy, dt)
    if T < FIRST - 10:
        early = out
    T += dt / 60
    step += 1
    if T > FIRST and step % 4 == 0:
        note(h, qx, qy, flat, ah, au, av, nx)
        n += 1
    if T >= nxt:
        a = ah / n
        F.append(np.array([a, np.where(a > 0.03, au / n / np.maximum(a, 0.05), 0), np.where(a > 0.03, av / n / np.maximum(a, 0.05), 0)], "f2"))
        TM.append(nxt)
        BK.append((fed.sum(), pipe.copy(), out, h.sum(dtype="f8"), sx.copy(), sy.copy(), np.bincount(lab[zone], h[zone], 122)))
        ah[:], au[:], av[:], n = 0, 0, 0, 0
        nxt += EVERY
        if len(TM) % 20 == 0:
            i = fed.sum() + begin - out - BK[-1][3]
            print("%d:%02d" % divmod(int(T), 60), "deepest %.1f in %.0f out %.0f culvert %.1f residual %.1f wall %.0f" % (hm, q.sum(), out, eased.sum(), i, time.time() - W0), flush=True)
F = np.array(F)
ever = F[:, 0].max(0) > 0.01
print("wet cells", ever.sum(), "steps", step)
books = {k: np.array([b[i] for b in BK]) for i, k in enumerate(("fed", "pipe", "out", "stored", "sx", "sy", "reach"))}
np.savez_compressed(
    W + f"work/nest_trail_{NAME}.npz", h=F[:, 0][:, ever], u=F[:, 1][:, ever], v=F[:, 2][:, ever], cells=flat[ever], t=np.array(TM), z=z,
    x0=X0 + 482000, y1=Y1 + 4235800, dx=DX, n=N, culvert=OPEN, avg=AVG, river=RIVER, ex=ex, ey=ey, begin=begin, each=fed, **books,
)
