"""Steady water surface along a stream from its cross-sections. Shared by flush_line.py and pine_creek.py."""
import numpy as np
from numba import njit

DO = 0.5                            # m between points across a section
HS = np.arange(0, 40.01, 0.05)   # m, stages


def table(zz, k, z0):
    """Area, wetted perimeter and width of the pool connected to the channel, for every stage."""
    w = z0 + HS
    left = np.maximum.accumulate(zz[k::-1])
    right = np.maximum.accumulate(zz[k:])
    nl, nr = np.searchsorted(left, w), np.searchsorted(right, w)
    lo_, hi_ = k - np.maximum(nl, 1) + 1, k + np.maximum(nr, 1) - 1
    idx = np.arange(len(zz))
    inside = (idx >= lo_[:, None]) & (idx <= hi_[:, None])
    d = np.where(inside, np.maximum(w[:, None] - np.where(np.isfinite(zz), zz, 1e6), 0), 0)
    pad = np.pad(d, ((0, 0), (1, 1)))
    step = np.hypot(np.diff(pad, axis=1), DO)
    P_ = np.where((pad[:, 1:] > 0) | (pad[:, :-1] > 0), step, 0).sum(1)
    W_ = (d > 0).sum(1) * DO
    # area that carries the flow: slow shallow water over a bank counts for little (standard compound-channel velocity head)
    A_ = (d ** (5 / 3)).sum(1) ** 1.5 / np.sqrt(np.maximum((d ** 3).sum(1), 1e-12)) * DO
    return d.sum(1) * DO, P_, W_.astype(float), (lo_ == 0) | (hi_ == len(zz) - 1), A_


def conveyance(tabs, slope):
    """Flow-carrying area, its growth with stage, and conveyance (at roughness factor 1) of each section."""
    A, P, C = (np.array([t[c] for t in tabs]) for c in (0, 1, 4))
    C = np.maximum.accumulate(C, axis=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        Rh = np.where(P > 0, A / P, 0)
    n = 0.39 * slope[:, None] ** 0.38 * np.maximum(Rh / 0.3048, 0.3) ** -0.16     # Jarrett (1984)
    # a thin sheet over a bank adds edge but almost no flow, so it must not lower what the channel carries
    return C, np.maximum(np.gradient(C, HS, axis=1), DO), np.maximum.accumulate(A * Rh ** (2 / 3) / n, axis=1)


@njit
def at_depth(T, b, i, t, h, dh):
    """Table value between sections b and i (fraction t) and between table rows."""
    j = min(int(h / dh), T.shape[1] - 2)
    r = h / dh - j
    return (1 - t) * (T[b, j] * (1 - r) + T[b, j + 1] * r) + t * (T[i, j] * (1 - r) + T[i, j + 1] * r)


@njit
def march(Q, A, W, K, bed, x, s0, hs, step):
    """Subcritical water surface, stepped upstream. Critical depth where the energy equation has no subcritical root.

    Steps are short because friction changes fast above a riffle: one 25 m step there makes a false pool.
    Friction between steps uses the average conveyance. Depths are bisected, so they do not jump between table rows.
    """
    dh, m = hs[1], len(hs)
    out = np.zeros(len(x))
    H1 = K1 = 0.0
    for i in range(len(x)):
        N = 1 if i == 0 else int(np.ceil((x[i] - x[i - 1]) / step))
        b = max(i - 1, 0)
        for s in range(1, N + 1):
            t = s / N
            z = bed[b] + t * (bed[i] - bed[b])
            g = (x[i] - x[b]) / N

            def froude(h):
                a = at_depth(A, b, i, t, h, dh)
                return Q / a / np.sqrt(9.81 * a / at_depth(W, b, i, t, h, dh)) if a > 0 else 1e9

            def miss(h):
                k = at_depth(K, b, i, t, h, dh)
                if i == 0:
                    return (Q / k) ** 2 - s0
                return H1 + g * (2 * Q / (K1 + k)) ** 2 - z - h - (Q / at_depth(A, b, i, t, h, dh)) ** 2 / 19.62

            j = 1
            while j < m - 1 and froude(hs[j]) > 1:
                j += 1
            lo, hi = hs[j - 1], hs[j]
            for _ in range(30):
                c = (lo + hi) / 2
                if froude(c) > 1:
                    lo = c
                else:
                    hi = c
            h = hi
            if miss(h) > 0:
                lo = h
                while j < m - 1 and miss(hs[j]) > 0:
                    lo = hs[j]
                    j += 1
                hi = hs[j]
                for _ in range(30):
                    c = (lo + hi) / 2
                    if miss(c) > 0:
                        lo = c
                    else:
                        hi = c
                h = hi
            H1, K1 = z + h + (Q / at_depth(A, b, i, t, h, dh)) ** 2 / 19.62, at_depth(K, b, i, t, h, dh)
        out[i] = h
    return out
