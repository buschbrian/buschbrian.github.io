# KICX radar volumes on a 3D grid around the wash, and how high the beam really is there.
from paths import W
import xradar as xd, numpy as np, glob, re
from pyproj import Transformer, Geod

E0, N0 = 482000.0, 4235800.0
R0 = (-112.86218, 37.59105, 3231.0)  # KICX, feed height meters
X = np.arange(-50e3, 50.1e3, 1000.0)
Z = np.arange(1500.0, 17000.0, 500.0)
gx, gy = np.meshgrid(X, X)
lo, la = Transformer.from_crs(26912, 4326, always_xy=True).transform(gx + E0, gy + N0)
az, _, d = Geod(ellps="WGS84").inv(np.full(lo.shape, R0[0]), np.full(lo.shape, R0[1]), lo, la)
az %= 360
ka = 4 / 3 * 6371e3


def elev(z):
    return np.degrees(np.arctan2(np.cos(d / ka) - (ka + R0[2]) / (ka + z), np.sin(d / ka)))


i0 = 50
print("distance km", round(d[i0, i0] / 1e3, 1))
out = []
ts = []
for f in sorted(glob.glob(W + "source/kicx/*_V06")):
    m = re.search(r"_(\d\d)(\d\d)(\d\d)_V06$", f)
    t = int(m[1]) * 60 + int(m[2]) + int(m[3]) / 60 - 360
    if not 690 < t < 866:
        continue
    dt = xd.io.open_nexradlevel2_datatree(f)
    S = []
    for k in dt.children:
        if not k.startswith("sweep"):
            continue
        s = dt[k].ds
        if "DBZH" not in s:
            continue
        e = float(np.nanmedian(s["elevation"]))
        r = s["range"].values
        if r[-1] < 200e3:
            continue
        a = s["azimuth"].values
        o = np.argsort(a)
        v = np.nan_to_num(s["DBZH"].values[o], nan=-20)
        S.append(
            (
                e,
                a[o],
                r,
                v,
                float(
                    (s["time"].values.min() - np.datetime64("2022-06-23T06:00")).astype("timedelta64[s]").astype(int)
                    / 60
                ),
            )
        )
    S.sort(key=lambda q: q[0])
    U = []
    for q in S:
        if not U or q[0] - U[-1][0] > 0.2:
            U.append(q)
    if len(ts) == 0:
        print("tilts", [round(q[0], 2) for q in U])
        print(
            "beam over the wash: center km above sea, width km",
            [
                (
                    round(
                        (
                            np.sqrt(
                                d[i0, i0] ** 2
                                + (ka + R0[2]) ** 2
                                + 2 * d[i0, i0] * (ka + R0[2]) * np.sin(np.radians(q[0]))
                            )
                            - ka
                        )
                        / 1e3,
                        1,
                    ),
                    round(d[i0, i0] * np.radians(0.95) / 1e3, 1),
                )
                for q in U
            ][:7],
        )
    P = []
    for e, a, r, v, _ in U:
        ia = np.interp(az, np.r_[a[-1] - 360, a, a[0] + 360], np.arange(-1, len(a) + 1))
        i = np.floor(ia).astype(int)
        w = ia - i
        rr = (d / np.cos(np.radians(e)) - r[0]) / (r[1] - r[0])
        j = rr.astype(int).clip(0, v.shape[1] - 2)
        q = rr - j
        n = len(a)
        P.append(
            (v[i % n, j] * (1 - w) + v[(i + 1) % n, j] * w) * (1 - q)
            + (v[i % n, j + 1] * (1 - w) + v[(i + 1) % n, j + 1] * w) * q
        )
    P = np.stack(P)
    el = np.array([q[0] for q in U])
    V = np.zeros((len(Z),) + d.shape, "f4")
    for k, z in enumerate(Z):
        q = np.interp(elev(z), el, np.arange(len(el)))
        a = np.floor(q).astype(int).clip(0, len(el) - 2)
        w = q - a
        I, J = np.indices(d.shape)
        V[k] = P[a, I, J] * (1 - w) + P[a + 1, I, J] * w
        V[k][elev(z) > el[-1] + 0.5] = -20
    out.append(V)
    ts.append(U[0][4])
out = np.stack(out)
np.savez_compressed(W + "work/radar3d.npz", v=out.astype("f2"), t=np.array(ts), x=X, z=Z)
print(out.shape, "times", np.round(ts, 1).tolist())
c = out[:, :, i0 - 4 : i0 + 5, i0 - 4 : i0 + 5].max((2, 3))
for t, q in zip(ts, c):
    print(
        "%d:%02d" % (t // 60, t % 60),
        "max dBZ near wash by height 4,6,8,10,12,14 km",
        [int(q[int((h * 1e3 - 1500) / 500)]) for h in (4, 6, 8, 10, 12, 14)],
    )
