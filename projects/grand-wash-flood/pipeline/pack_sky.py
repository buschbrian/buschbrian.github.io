# The sky as seen from Grand Wash: for each radar scan, how much cloud and rain stand in each direction, traced through storm.bin.gz.
# Writes sky.bin next to the page's code. It is small enough for Git. Needs only numpy and pack_storm.py's two files.
from paths import O
import numpy as np, json, gzip, os

m = json.load(open(O + "storm.json"))
n, nz = m["n"], m["nz"]
V = np.frombuffer(gzip.open(O + "storm.bin.gz").read(), "u1").reshape(-1, nz, n, n, 4).astype("f4") / 255
AZ, EL = 72, 24  # azimuth runs clockwise from north; the sine of the elevation is (row / 23) squared, so rows crowd low down
az = (np.arange(AZ) + 0.5) / AZ * 2 * np.pi
se = np.maximum((np.arange(EL) / (EL - 1)) ** 2, 0.004)
ce = np.sqrt(1 - se**2)
dx, dy, dz = ce[:, None] * np.sin(az), ce[:, None] * np.cos(az), np.repeat(se[:, None], AZ, 1)
ds = 0.125


def look(vol, x, y, z):
    u, v, w = x * 2 + n / 2 - 0.5, y * 2 + n / 2 - 0.5, (z - m["z0"] / 1000) / (m["dz"] / 1000)
    ok = (u > 0) & (v > 0) & (u < n - 1) & (v < n - 1) & (w < nz - 1)
    u, v, w = np.clip(u, 0, n - 1.001), np.clip(v, 0, n - 1.001), np.clip(w, 0, nz - 1.001)
    i, j, k = u.astype(int), v.astype(int), w.astype(int)
    a, b, c = (u - i)[..., None], (v - j)[..., None], (w - k)[..., None]
    q = 0
    for kk, wk in ((k, 1 - c), (k + 1, c)):
        for jj, wj in ((j, 1 - b), (j + 1, b)):
            for ii, wi in ((i, 1 - a), (i + 1, a)):
                q = q + vol[kk, jj, ii] * wk * wj * wi
    return q * ok[..., None]


out = []
for vol in V:
    T, Tr = np.ones((EL, AZ)), np.ones((EL, AZ))
    Lc, Lr = np.zeros((EL, AZ)), np.zeros((EL, AZ))
    for s in np.arange(ds / 2, 34, ds):
        c = look(vol, dx * s, dy * s, 1.65 + dz * s)
        rain = 0.099 * (np.exp(4.35 * c[..., 1]) - 1) * 0.6
        x = np.exp(-rain * ds) * np.where(c[..., 1] > 0.02, 1, 1)
        Lr += T * Tr * (1 - x) * c[..., 2]
        Tr *= x
        x = np.exp(-np.clip(c[..., 0] - 0.18, 0, 1) * 5 * ds)
        Lc += T * (1 - x) * c[..., 2]
        T *= x
    # red: cloud. green: sunlight in that cloud. blue: rain in front. alpha: sunlight in that rain
    out.append(np.stack([1 - T, Lc / np.maximum(1 - T, 1e-3), 1 - Tr, Lr / np.maximum(1 - Tr, 1e-3)], -1))
a = np.stack(out)
b = (a * 255).round().clip(0, 255).astype("u1")
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sky.bin"), "wb").write(b.tobytes())
w = se * np.gradient(se)
w = w / w.sum()
for t, f in zip(m["times"], a):
    q = (f * w[:, None, None]).sum(0)
    g = f[2:12].mean(0)
    print(round(t), "overhead cloud %.2f light %.2f" % (f[-6:, :, 0].mean(), f[-6:, :, 1].mean()), "| by quarter N E S W: light", np.roll(g[:, 1], 9).reshape(4, 18).mean(1).round(2), "rain", np.roll(g[:, 2], 9).reshape(4, 18).mean(1).round(2), "cloud", np.roll(g[:, 0], 9).reshape(4, 18).mean(1).round(2))
