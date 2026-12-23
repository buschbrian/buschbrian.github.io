# Small made-up cases for the flood solver, to see what the averaging between cells does on its own. Not the real ground.
# The time step factor and the flow limit are held fixed while the averaging changes, then each of those is changed alone.
import numpy as np
from swe import core, keep, spans

NONE = np.zeros((1, 1), "f4")
CASES = [  # name, averaging, time step factor, flow limit
    ("sharp, as published", 0.0, 0.6, 1.5),
    ("sharp, averaging only", 0.2, 0.6, 1.5),
    ("smooth, as published", 0.2, 0.5, 1.2),
    ("smooth, no averaging", 0.0, 0.5, 1.2),
    ("sharp, short step only", 0.0, 0.5, 1.5),
    ("sharp, low limit only", 0.0, 0.6, 1.2),
]


def run(z, h, seconds, avg, cfl, lim, dx=6.0, n=0.035, feed=None, Q=0.0, gate=None, drain=None):
    """Q cubic meters a second go in at the cells feed. gate is a list of (axis, i, j) faces whose flow is recorded each step."""
    z, h = z.astype("f4"), h.astype("f4").copy()
    ny, nx = z.shape
    qx, qy, ox, oy, cum = [np.zeros_like(z) for _ in range(5)]
    cum += 1
    mask = np.ones(z.shape, bool)
    sp = spans(mask)
    lost = np.zeros(len(sp))
    ki, kk = np.zeros((ny, 1), np.int64), np.zeros((1, nx), np.int64)
    T, hm, fed, out, rec, t = 0.0, float(h.max()), 0.0, 0.0, [], []
    begin = h.sum(dtype="f8") * dx * dx
    while T < seconds:
        dt = min(cfl * dx / np.sqrt(9.81 * max(hm, 0.05)), 1.0)
        if feed is not None:
            h[feed] += Q * dt / (dx * dx) / feed[0].size
            fed += Q * dt
        keep(ox, qx, sp)
        keep(oy, qy, sp)
        hm = core(z, h, qx, qy, ox, oy, mask, NONE, ki, kk, cum, dt, dx, n, -1.0, 0.0, avg, lim, sp, lost)
        if drain is not None:
            out += h[drain].sum(dtype="f8") * dx * dx
            h[drain] = 0
        T += dt
        if gate is not None:
            rec.append(sum((qx if a == 0 else qy)[i, j] for a, i, j in gate) * dx)
            t.append(T)
    left = h.sum(dtype="f8") * dx * dx
    return dict(h=h, qx=qx, qy=qy, t=np.array(t), q=np.array(rec), fed=fed, out=out, left=left, off=begin + fed - out - left)


def normal(Q, w, s, n):
    """The depth of steady flow in a channel w wide with friction on the bed only, as the solver has it."""
    return (Q * n / (w * np.sqrt(s))) ** 0.6


def level_pool():
    print("\n1. Level pool: rough bed, flat water, no way in or out, 20 minutes")
    r = np.random.default_rng(3)
    z = r.random((40, 60)) * 3
    z[0] = z[-1] = z[:, 0] = z[:, -1] = 20
    h = np.maximum(2.0 - z, 0)
    for nm, *c in CASES:
        a = run(z, h, 1200, *c)
        wet = a["h"] > 0.001
        print("  %-24s surface %.4f to %.4f m, fastest flow %.6f m2/s, water gained or lost %.3f of %.0f m3" % (nm, (z + a["h"])[wet].min(), (z + a["h"])[wet].max(), max(abs(a["qx"]).max(), abs(a["qy"]).max()), -a["off"], a["left"]))


def channel(kind, slope, Q=40.0, dx=6.0, n=0.035, wide=1, length=200):
    """A slot wide cells across, straight along the rows or in steps like a drainage path that runs diagonally."""
    if kind == "straight":
        ny, nx = wide + 4, length
        z = np.full((ny, nx), 60.0)
        for j in range(1, nx - 1):
            z[2 : 2 + wide, j] = 40 - slope * dx * j
        path = [(2, j) for j in range(1, nx - 1)]
        gate = [(0, 2 + k, length // 2) for k in range(wide)]
        feed = (np.arange(2, 2 + wide), np.full(wide, 2))
        drain = (np.arange(2, 2 + wide), np.full(wide, nx - 2))
    else:
        m = length // 2 + 4
        z = np.full((m, m), 60.0)
        i = j = 2
        path = []
        for k in range(length):
            path.append((i, j))
            i, j = (i, j + 1) if k % 2 == 0 else (i + 1, j)
        for k, (i, j) in enumerate(path):
            z[i, j] = 40 - slope * dx * k
        i, j = path[length // 2]
        gate = [(0, i, j)]
        feed, drain = tuple(np.array([path[1]]).T), tuple(np.array([path[-1]]).T)
    return z, path, gate, feed, drain


def steep(kind, slope):
    Q, dx, n = 40.0, 6.0, 0.035
    z, path, gate, feed, drain = channel(kind, slope)
    d = normal(Q, dx, slope, n)
    print("\n2. One-cell %s channel, slope %.1f %%, 40 m3/s for an hour. Steady flow should be %.2f m deep at %.1f m/s" % (kind, slope * 100, d, Q / dx / d))
    for nm, *c in CASES:
        a = run(z, z * 0, 3600, *c, feed=feed, Q=Q, gate=gate, drain=drain)
        late = a["t"] > 2400
        h = np.array([a["h"][p] for p in path[60:140]])
        q = a["q"]
        first = a["t"][np.argmax(q > 1)] / 60 if q.max() > 1 else np.nan
        print("  %-24s depth %.2f (%.2f to %.2f), flow mean %.1f swing %.1f, first water halfway at %.1f min, residual %.2f m3" % (nm, h.mean(), h.min(), h.max(), q[late].mean(), q[late].std(), first, a["off"]))


def front():
    print("\n3. Wetting front: 40 m3/s for 10 minutes onto a dry valley 5 cells wide that falls 1.5 %, nothing leaves. 24,000 m3 in all")
    dx = 6.0
    z, path, gate, feed, drain = channel("straight", 0.015, wide=5, length=500)
    for nm, *c in CASES:
        a = run(z, z * 0, 600, *c, feed=feed, Q=40.0)
        wet = np.flatnonzero((a["h"] > 0.05).any(0))
        print("  %-24s in %.0f, stored %.0f, residual %.2f m3, front %.0f m down the valley" % (nm, a["fed"], a["left"], a["off"], wet.max() * dx))


def diagonal():
    """The 1 m models: a channel 8 m wide that runs along the grid or across it at 45 degrees."""
    print("\n4. A channel 8 m wide on 1 m cells, slope 1.5 %%, 60 m3/s, roughness 0.045. Steady flow should be %.2f m deep" % normal(60, 8, 0.015, 0.045))
    m, end = 170, 150
    y, x = np.mgrid[0:m, 0:m] + 0.0
    for way in ("along the grid", "at 45 degrees"):
        s, o = ((x + y) / np.sqrt(2) - 20, (y - x) / np.sqrt(2)) if way == "at 45 degrees" else (x - 5, y - m / 2 + 0.5)
        run_, lane = (s > 0) & (s < end), abs(o) < 4
        z = np.where(lane & run_, 10 - 0.015 * s, 40)
        feed, drain = np.nonzero(lane & (s > 0) & (s < 6)), np.nonzero(lane & (s > end - 5) & (s < end))
        for avg in (0.0, 0.05, 0.2):
            a = run(z, z * 0, 500, avg, 0.45, 1.2, dx=1.0, n=0.045, feed=feed, Q=60.0, drain=drain)
            h = a["h"][lane & (s > 55) & (s < 100)].mean()
            print("  %-15s averaging %.2f: depth %.2f m, mean speed %.1f m/s, residual %.2f m3" % (way, avg, h, 60 / 8 / h, a["off"]))


if __name__ == "__main__":
    level_pool()
    steep("straight", 0.03)
    steep("stepped", 0.03)
    steep("stepped", 0.01)
    front()
    diagonal()
