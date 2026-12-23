# The flood on 1 m ground at two places: 'lot' (the trailhead, the parked trucks and the Bear Canyon fall) and 'wash' (the canyon view).
# Water comes in from the 6 m basin model, averaged over 10 minutes because that model sloshes in steep one-cell channels.
# flood_local.py site basin_tag threads [roughness] [leaky]
# Writes work/nest_{site}_{basin_tag}full.npz. The first version let water run out over the edge of the map beside its inlet, 37 percent of the
# main inflow at the trailhead and 26 percent in the canyon. "leaky" runs that version again and writes nest_{site}_{basin_tag}.npz, as
# published in v2. Only 'lot' has been run since the change. The edge near an inlet is now closed, neighboring flows are not
# averaged (see flood_test.py), and the run stops if more than 2 percent of the water is lost there.
from paths import W
import numpy as np, sys, time
from numba import set_num_threads
from swe import core, spans
from scipy.ndimage import uniform_filter1d

site, tag = sys.argv[1:3]
set_num_threads(int(sys.argv[3]))
LOT = site == "lot"
LEAKY = "leaky" in sys.argv[4:]
more = [a for a in sys.argv[4:] if a != "leaky"]

D = np.load(W + "work/dem1.npz")
(ex, ey, XW, YN, nx, ny) = (481000, 4235000, -160, 420, 620, 560) if LOT else (482000, 4235800, -260, 350, 560, 320)
X0, Y1 = ex + XW, ey + YN
dx = 1.0
z = D["z"][int(D["y1"] - Y1) : int(D["y1"] - Y1) + ny, int(X0 - D["x0"]) : int(X0 - D["x0"]) + nx].astype("f4").copy()
z0 = z.copy()
at = lambda x, y: (int(YN - y), int(x - XW))
# An early guess at where the trucks stood, kept for the printout. The scene uses the spots in pack_trailhead_water.py.
TR = [(-50.5, 82.0, -100), (-52.0, 72.5, -98), (-53.5, 60.0, -97)]
B = np.load(W + f"work/flood_{tag}.npz")
S = B["sq"]
m = 696 + S[:, 0] / 60
q = np.clip(uniform_filter1d(S[:, 1:4], 21, axis=0), 0, None)
print("peaks in", q.max(0).round(1))


def src_(x, y, r, dry=None):
    j, i = np.meshgrid(np.arange(nx) + XW + 0.5, YN - np.arange(ny) - 0.5)
    k = np.hypot(j - x, i - y) < r
    l = z[k]
    k &= z < l.min() + 0.8
    print("source", x, y, "cells", k.sum(), "ground", z[k].min(), z[k].max())
    return k


if LOT:
    K = [src_(-108, -128, 7), src_(-128, 151, 6), src_(251, 107, 4)]
else:
    j = 14
    col = z[90:300, j]
    i = 90 + int(col.argmin())
    K = [src_(XW + j + 0.5, YN - i - 0.5, 6)]
    q = q.sum(1, keepdims=True)
    m = m + 8.0  # all three streams together, 8 minutes farther down
mask = np.ones_like(z, bool)
h = np.zeros_like(z)
qx = np.zeros_like(z)
qy = np.zeros_like(z)
ox = np.zeros_like(z)
oy = np.zeros_like(z)
cum = np.ones_like(z)
rain = np.zeros((1, 1), "f4")
ki = np.zeros((ny, 1), np.int64)
kk = np.zeros((1, nx), np.int64)
edge = np.zeros_like(mask)
edge[:3] = edge[-3:] = True
edge[:, :3] = edge[:, -3:] = True
edge[0:6] = True
j, i = np.meshgrid(np.arange(nx) + XW + 0.5, YN - np.arange(ny) - 0.5)
away = np.min([np.hypot(j - j[k].mean(), i - i[k].mean()) for k in K], axis=0)  # distance to the nearest inlet
if not LEAKY:
    edge &= away > 45
    mask[0] = mask[-1] = mask[:, 0] = mask[:, -1] = False  # a wall, where the edge is not drained
beside = edge & (away < 90)  # water that leaves here counts as lost
sp = spans(np.ones_like(mask))
soaked = np.zeros(len(sp))
fed = lost = out_ = 0.0
Mn = float(more[0]) if more else 0.045
T = 715.0
end = 861.0
out = 715.5
H = []
U = []
V = []
TM = []
hm = 0.1
ah = np.zeros_like(z)
au = ah.copy()
av = ah.copy()
n = 0
W0 = time.time()
st = 0
while T < end:
    dt = min(0.45 * dx / np.sqrt(9.81 * max(hm, 0.05)), 0.25)
    f = [np.interp(T, m, q[:, k]) for k in range(len(K))]
    for k, Q in zip(K, f):
        h[k] += Q * dt / k.sum()
        fed += Q * dt
    ox[:] = qx
    oy[:] = qy
    hm = core(z, h, qx, qy, ox, oy, mask, rain, ki, kk, cum, dt, dx, Mn, -1.0, 0.0, 0.2 if LEAKY else 0.0, 1.2, sp, soaked)
    lost += h[beside].sum(dtype="f8")
    out_ += h[edge].sum(dtype="f8")
    h[edge] = 0
    T += dt / 60
    st += 1
    if st % 4 == 0:
        ah += h
        au += qx
        av += qy
        n += 1
    if T >= out:
        a = ah / n
        H.append(a.astype("f4"))
        U.append(np.where(a > 0.03, au / n / np.maximum(a, 0.05), 0).astype("f2"))
        V.append(np.where(a > 0.03, -av / n / np.maximum(a, 0.05), 0).astype("f2"))
        TM.append(out)
        ah[:] = 0
        au[:] = 0
        av[:] = 0
        n = 0
        out += 0.5
        if len(TM) % 40 == 0:
            print(
                "%d:%02d" % divmod(int(T), 60),
                "depth %.1f" % hm,
                "in",
                np.round(f, 1),
                "wall %.0f" % (time.time() - W0),
                flush=True,
            )
        if fed > 5000 and lost > 0.02 * fed and not LEAKY:
            sys.exit("too much water lost at the edge beside an inlet: %.0f of %.0f m3" % (lost, fed))
left = h.sum(dtype="f8")
print("water fed %.0f m3 = out at the far edges %.0f + lost beside an inlet %.0f + stored %.0f, residual %.1f" % (fed, out_ - lost, lost, left, fed - out_ - left))
H = np.array(H)
TM = np.array(TM)
np.savez_compressed(
    W + f"work/nest_{site}_{tag}{'' if LEAKY else 'full'}.npz",
    h=H.astype("f2"),
    u=np.array(U),
    v=np.array(V),
    t=TM,
    z=z0,
    x0=XW,
    y1=YN,
    Q=np.c_[m, q],
    trucks=TR,
    n=Mn,
)
if not LOT:
    w = H.max(0)
    print(
        "deepest",
        w.max(),
        "depth along the wash: ",
        [(x, round(float(H[:, :, int(x - XW)].max()), 2)) for x in range(-180, 270, 30)],
    )
    sys.exit()
ck = lambda a: "%d:%02d" % divmod(int(a), 60)
g = lambda x, y: H[:, at(x, y)[0], at(x, y)[1]]
for nm, P in (
    ("truck spot", [(a, b) for a, b, _ in TR]),
    ("road by trucks", [(-62, 75), (-61, 84)]),
    ("road to lot", [(12, 174), (48, 142), (60, 121)]),
    ("lot west end", [(74, 111), (84, 107)]),
    ("lot", [(99, 103), (107, 97), (118, 103), (108, 108)]),
    ("lot east end", [(124, 107), (128, 102)]),
    ("wash below lot", [(110, 48), (195, 100)]),
):
    print(
        nm,
        [
            (
                p,
                "ground %.1f" % z0[at(*p)],
                "max %.2f m at %s" % (g(*p).max(), ck(TM[g(*p).argmax()])),
                "12:15 %.2f 12:20 %.2f 12:25 %.2f 12:30 %.2f 12:45 %.2f 13:15 %.2f 14:00 %.2f"
                % tuple(np.interp([735, 740, 745, 750, 765, 795, 840], TM, g(*p))),
            )
            for p in P
        ],
    )
