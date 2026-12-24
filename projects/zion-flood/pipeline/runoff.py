"""Distributed rainfall-runoff model for the North Fork Virgin River above USGS 09405500.

Green-Ampt infiltration on soil, a thin store on bare rock, kinematic-wave routing
down the 90 m (or 30 m) drainage network (implicit, mass conserving). Import simulate().
"""
from pathlib import Path
import os, numpy as np
from numba import njit

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
KSAT = np.array([25.0, 10.0, 4.0, 1.5])      # mm/h by hydrologic group A-D, before calibration
SUCT = np.array([12.0, 25.0, 35.0, 40.0])    # mm, wetting-front suction x moisture deficit (dry)
PARAMS = dict(k=1.0, wet=0.5, nc=1.0, nh=1.0, rock_k=2.0, rock_store=1.5, soil_mm=200.0, conn=0.3, bank=0.0)
# conn: share of mapped rock whose runoff reaches a channel; the rest soaks into sand and talus on the way
PLATEAU_M, PLATEAU_K = 2400.0, 4.0            # basalt over cavernous Claron limestone (USGS SIR 2012-5199): rock there sheds
                                              # nothing and soil takes in water faster. Hypothesis, added after Aug 18, 2021 ran 10x high.
API_REF = 30.0                                # mm; wetness that shrinks the soil deficit by e at wet=1


@njit(nogil=True, cache=True)
def _run(cell, rain, ridx, step_s, sub, down, dx, aS, aC, ks, su, rock, rk, rstore, cap_mm, bank, watch):
    n = down.size
    nt = rain.shape[0]
    F, R, Q, Qin, U = np.zeros(n), np.zeros(n), np.zeros(n), np.zeros(n), np.zeros(n)
    dt = step_s / sub
    out = np.zeros((nt * sub, watch.size))
    vol = np.zeros(3)                              # rain, runoff made, bank loss (m3)
    for t in range(nt):
        for s in range(sub):
            Qin[:] = 0.0
            for j in range(n):                     # upstream to downstream
                p = rain[t, ridx[j]] * dt / 3600.0  # mm this step
                ex = 0.0
                if p > 0.0:
                    vol[0] += p * cell / 1000.0
                    cap = ks[j] * (1.0 + su[j] / max(F[j], 0.5)) * dt / 3600.0
                    inf = min(p, cap, max(cap_mm - F[j], 0.0))
                    F[j] += inf
                    pr = max(p - rk * dt / 3600.0, 0.0)   # joints, potholes and sand pockets
                    er = max(R[j] + pr - rstore, 0.0)
                    R[j] = min(R[j] + pr, rstore)
                    ex = (1.0 - rock[j]) * (p - inf) + rock[j] * er
                    vol[1] += ex * cell / 1000.0
                lat = ex * cell / 1000.0 / dt      # m3/s
                qi = Qin[j] + lat
                q0 = Q[j]
                if qi <= 1e-9 and q0 <= 1e-9:
                    Q[j] = U[j] = 0.0
                    continue
                if bank > 0.0 and aC[j] > 0.0:     # seepage into a channel bed that starts dry
                    los = min(qi, bank * aC[j])
                    qi = max(qi - los, 1e-12)
                    vol[2] += los * dt
                # area = a Q^0.6; with u = Q^0.2 the step is th u^5 + a u^3 = c, solved from above
                a, th = aS[j], dt / dx[j]
                c = th * qi + a * U[j] ** 3
                u = np.cbrt(c / a)
                for _ in range(40):
                    u2 = u * u
                    du = (u2 * u * (th * u2 + a) - c) / (u2 * (5.0 * th * u2 + 3.0 * a))
                    u -= du
                    if du < 1e-6 * u:
                        break
                U[j] = u
                x = u * u * u * u * u
                Q[j] = x
                if down[j] >= 0:
                    Qin[down[j]] += x
            for w in range(watch.size):
                out[t * sub + s, w] = Q[watch[w]]
    return out, vol


class Basin:
    def __init__(self, res=90):
        b = np.load(ROOT / f"work/basin{res}.npz")
        self.res = res
        m = b["mask"].ravel()
        order = b["order"][::-1]
        cells = order[m[order]]                     # upstream first
        pos = np.full(m.size, -1, np.int64)
        pos[cells] = np.arange(cells.size)
        to = b["to"].ravel()[cells]
        self.down = np.where(cells == int(b["out"]), -1, pos[np.maximum(to, 0)])
        self.dx = b["dist"].ravel()[cells].astype(float)
        self.km2 = b["acc"].ravel()[cells] * res * res / 1e6
        self.hsg, self.rock = b["hsg"].ravel()[cells], b["rock"].ravel()[cells].astype(float)
        self.rock = np.maximum(self.rock, b["cliff"].ravel()[cells])
        W = b["z"].shape[1]
        self.x = float(b["x0"]) + (cells % W + 0.5) * res
        self.y = float(b["y1"]) - (cells // W + 0.5) * res
        self.z, self.cells, self.pos, self.shape = b["zf"].ravel()[cells], cells, pos, b["z"].shape
        # slope over ~300 m of flow path, so single-cell steps do not set the wave speed
        j, L = np.arange(cells.size), np.zeros(cells.size)
        for _ in range(300 // res):
            nx = self.down[j]
            go = nx >= 0
            L += np.where(go, self.dx[j], 0)
            j = np.where(go, nx, j)
        self.S = np.clip((self.z - self.z[j]) / np.maximum(L, res), 0.003, 0.6)
        self.chan = self.km2 > 0.3
        self.width = np.where(self.chan, np.clip(4 * np.maximum(self.km2, 0.01) ** 0.3, 2, 32), float(res))

    def nearest(self, x, y, min_km2=1.0):
        d = np.hypot(self.x - x, self.y - y) + np.where(self.km2 >= min_km2, 0, 1e9)
        return int(np.argmin(d))

    def rain_share(self, t0, lapse):
        """Share of precipitation falling as rain at each cell: all rain above 1 C, all snow below 0 C."""
        return np.clip(t0 + lapse * self.z, 0, 1)

    def rain_index(self, r):
        c = ((self.x - float(r["x0"])) // float(r["res"])).astype(int)
        q = ((float(r["y0"]) - self.y) // float(r["res"])).astype(int)
        ny, nx = r["rate"].shape[1:]
        assert (c >= 0).all() and (q >= 0).all() and (c < nx).all() and (q < ny).all(), "rain grid does not cover basin"
        return q * nx + c

    def simulate(self, rate, dt_min, ridx, watch, api=0.0, routing_s=120, **kw):
        """rate [t,y,x] mm/h, or [t,cell] if already on basin cells. api: antecedent index, mm.
        Returns flow at watch cells (m3/s) and volumes (rain, runoff, bed loss; m3)."""
        p = PARAMS | kw
        dry = np.exp(-p["wet"] * api / API_REF)
        n = np.where(self.chan, 0.06 * p["nc"], 0.10 * p["nh"])
        aS = (n * self.width ** (2 / 3) / np.sqrt(self.S)) ** 0.6
        aC = np.where(self.chan, self.width * self.dx / 3.6e6, 0.0)     # m3/s per mm/h of bed seepage
        sub = max(1, int(round(dt_min * 60 / routing_s)))
        r = np.nan_to_num(rate.reshape(rate.shape[0], -1)).astype(float)
        q, v = _run(float(self.res ** 2), r, ridx, dt_min * 60.0, sub, self.down, self.dx, aS, aC, KSAT[self.hsg] * p["k"] * np.where(self.z > PLATEAU_M, PLATEAU_K, 1.0), SUCT[self.hsg] * dry,
                    self.rock * p["conn"] * (self.z <= PLATEAU_M), p["rock_k"], p["rock_store"], p["soil_mm"] * dry, p["bank"], np.asarray(watch, np.int64))
        return q, dt_min * 60.0 / sub, v
