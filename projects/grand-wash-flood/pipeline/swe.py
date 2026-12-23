"""One time step of the flood model: the local inertial form of the shallow water equations
(Bates and others, 2010; de Almeida and others, 2012)."""

import numpy as np
from numba import njit, prange


@njit(parallel=True, fastmath=True)
def step(z, h, qx, qy, ox, oy, mask, rain, ki, kk, cum, dt, dx, n, ia, fr, sharp=False):
    g = 9.81
    ny, nx = z.shape
    for i in prange(1, ny - 1):
        for j in range(1, nx - 1):
            if not mask[i, j]:
                continue
            for d in range(2):
                a, b = (i, j + 1) if d == 0 else (i + 1, j)
                q0 = ox[i, j] if d == 0 else oy[i, j]
                if sharp:
                    q = q0
                else:  # q-centered smoothing keeps steep reaches from sloshing
                    q = (
                        0.8 * ox[i, j] + 0.1 * (ox[i, j - 1] + ox[i, j + 1])
                        if d == 0
                        else 0.8 * oy[i, j] + 0.1 * (oy[i - 1, j] + oy[i + 1, j])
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
                    lim = (1.5 if sharp else 1.2) * hf * np.sqrt(g * hf)
                    q = min(max(q, -lim), lim)
                if d == 0:
                    qx[i, j] = q
                else:
                    qy[i, j] = q
    rm = np.zeros(ny)
    for i in prange(1, ny - 1):
        for j in range(1, nx - 1):
            if not mask[i, j]:
                continue
            out = max(qx[i, j], 0) + max(-qx[i, j - 1], 0) + max(qy[i, j], 0) + max(-qy[i - 1, j], 0)
            s = out * dt / dx
            if s > h[i, j]:
                r = h[i, j] / s
                if qx[i, j] > 0:
                    qx[i, j] *= r
                if qx[i, j - 1] < 0:
                    qx[i, j - 1] *= r
                if qy[i, j] > 0:
                    qy[i, j] *= r
                if qy[i - 1, j] < 0:
                    qy[i - 1, j] *= r
    for i in prange(1, ny - 1):
        w = 0.0
        for j in range(1, nx - 1):
            if not mask[i, j]:
                continue
            p = rain[ki[i, 0], kk[0, j]] / 3.6e6 * dt
            cum[i, j] += p
            v = h[i, j] + dt / dx * (qx[i, j - 1] - qx[i, j] + qy[i - 1, j] - qy[i, j]) + p
            loss = dt * fr / 3.6e6 if cum[i, j] > ia else p + dt * fr / 3.6e6
            v = max(v - loss, 0.0)
            h[i, j] = v
            if v > w:
                w = v
        rm[i] = w
    return rm.max()
