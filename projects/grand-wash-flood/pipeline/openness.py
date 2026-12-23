"""How much open sky each cell of a height grid sees."""

import numpy as np
from numba import njit, prange


@njit(parallel=True)
def sky(z, r, nd, maxd):
    ny, nx = z.shape
    o = np.zeros((ny, nx), np.float32)
    for i in prange(ny):
        for j in range(nx):
            s = 0.0
            for d in range(nd):
                th = 6.2831853 * d / nd
                dx = np.cos(th)
                dy = np.sin(th)
                mm = 0.0
                t = 1.5
                while t * r < maxd:
                    a = int(i + dy * t)
                    b = int(j + dx * t)
                    if a < 0 or b < 0 or a >= ny or b >= nx:
                        break
                    mm = max(mm, (z[a, b] - z[i, j]) / (t * r))
                    t *= 1.22
                s += 1 - mm / np.sqrt(1 + mm * mm)
            o[i, j] = s / nd
    return o
