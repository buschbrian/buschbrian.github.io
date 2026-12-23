"""One time step of the flood model: the local inertial form of the shallow water equations
(Bates and others, 2010; de Almeida and others, 2012)."""

import numpy as np
from numba import njit, prange


def spans(mask, longest=1 << 30):
    """The runs of cells to work on in each row, so that a model can skip the ground that never floods."""
    out = []
    for i in range(1, mask.shape[0] - 1):
        e = np.flatnonzero(np.diff(np.r_[False, mask[i, 1:-1], False].astype("i1"))) + 1
        for a, b in zip(e[::2], e[1::2]):
            out += [(i, c, min(c + longest, b)) for c in range(a, b, longest)]
    return np.array(out, np.int64)


@njit(parallel=True, fastmath=True)
def core(z, h, qx, qy, ox, oy, mask, rain, ki, kk, cum, dt, dx, n, ia, fr, avg, lim, sp, lost):
    """avg is the share of a face's flow taken from the two faces beside it, lim the most flow in units of depth times wave speed.
    lost takes the water soaked in during the step, in meters of depth, for each run of cells."""
    g = 9.81
    m = len(sp)
    top = np.zeros(m)
    for s in prange(m):
        i = sp[s, 0]
        for j in range(sp[s, 1], sp[s, 2]):
            if not mask[i, j]:
                continue
            for d in range(2):
                a, b = (i, j + 1) if d == 0 else (i + 1, j)
                q0 = ox[i, j] if d == 0 else oy[i, j]
                if avg == 0:
                    q = q0
                else:  # q-centered smoothing keeps steep reaches from sloshing
                    q = (
                        (1 - avg) * ox[i, j] + avg / 2 * (ox[i, j - 1] + ox[i, j + 1])
                        if d == 0
                        else (1 - avg) * oy[i, j] + avg / 2 * (oy[i - 1, j] + oy[i + 1, j])
                    )
                if not mask[a, b]:
                    if d == 0:
                        qx[i, j] = 0.0
                    else:
                        qy[i, j] = 0.0
                    continue
                e0 = z[i, j] + h[i, j]
                e1 = z[a, b] + h[a, b]
                hf = max(e0, e1) - max(z[i, j], z[a, b])
                if hf < 1e-4:
                    q = 0.0
                else:
                    q = (q - g * hf * dt * (e1 - e0) / dx) / (1 + g * dt * n * n * abs(q0) / hf ** (7.0 / 3.0))
                    c = lim * hf * np.sqrt(g * hf)
                    q = min(max(q, -c), c)
                if d == 0:
                    qx[i, j] = q
                else:
                    qy[i, j] = q
    for s in prange(m):
        i = sp[s, 0]
        for j in range(sp[s, 1], sp[s, 2]):
            if not mask[i, j]:
                continue
            out = max(qx[i, j], 0) + max(-qx[i, j - 1], 0) + max(qy[i, j], 0) + max(-qy[i - 1, j], 0)
            f = out * dt / dx
            if f > h[i, j]:
                r = h[i, j] / f
                if qx[i, j] > 0:
                    qx[i, j] *= r
                if qx[i, j - 1] < 0:
                    qx[i, j - 1] *= r
                if qy[i, j] > 0:
                    qy[i, j] *= r
                if qy[i - 1, j] < 0:
                    qy[i - 1, j] *= r
    for s in prange(m):
        i = sp[s, 0]
        w = 0.0
        soak = 0.0
        for j in range(sp[s, 1], sp[s, 2]):
            if not mask[i, j]:
                continue
            p = rain[ki[i, 0], kk[0, j]] / 3.6e6 * dt
            cum[i, j] += p
            u = h[i, j] + dt / dx * (qx[i, j - 1] - qx[i, j] + qy[i - 1, j] - qy[i, j]) + p
            loss = dt * fr / 3.6e6 if cum[i, j] > ia else p + dt * fr / 3.6e6
            v = max(u - loss, 0.0)
            soak += u - v
            h[i, j] = v
            if v > w:
                w = v
        top[s] = w
        lost[s] = soak
    deep = 0.0
    for k in range(m):
        deep = max(deep, top[k])
    return deep


@njit(parallel=True)
def keep(a, b, sp):
    """Copy b into a, over the runs of cells only."""
    for s in prange(len(sp)):
        i = sp[s, 0]
        for j in range(sp[s, 1] - 1, sp[s, 2] + 1):
            a[i, j] = b[i, j]


def step(z, h, qx, qy, ox, oy, mask, rain, ki, kk, cum, dt, dx, n, ia, fr, sharp=False):
    """The two settings of the published runs: sharp for the 6 m model, smooth for the 1 m models."""
    ny, nx = z.shape
    sp = np.stack([np.arange(1, ny - 1), np.ones(ny - 2, np.int64), np.full(ny - 2, nx - 1)], 1)
    a, l = (0.0, 1.5) if sharp else (0.2, 1.2)
    return core(z, h, qx, qy, ox, oy, mask, rain, ki, kk, cum, dt, dx, n, ia, fr, a, l, sp, np.zeros(ny - 2))
