# Same radar rain as rain.npz, carried on from 2:00 to 3:30 pm local.
from paths import W
import numpy as np, rasterio, gzip, os, requests
from rasterio.windows import from_bounds
from concurrent.futures import ThreadPoolExecutor

U = "https://noaa-mrms-pds.s3.amazonaws.com/CONUS/PrecipRate_00.00/20220623/"
R = np.load(W + "work/rain.npz")
B = (-111.75, 37.95, -110.95, 38.55)
N = ["MRMS_PrecipRate_00.00_20220623-%02d%02d00.grib2" % divmod(m, 60) for m in range(20 * 60, 21 * 60 + 31, 2)]


def get(n):
    p = W + "source/mrms/" + n
    if os.path.exists(p + ".gz") and not os.path.exists(p):
        open(p, "wb").write(gzip.open(p + ".gz").read())
    if not os.path.exists(p):
        r = requests.get(U + n + ".gz", timeout=90)
        if not r.ok:
            return None
        open(p + ".gz", "wb").write(r.content)
        open(p, "wb").write(gzip.decompress(r.content))
    return p


with ThreadPoolExecutor(6) as ex:
    P = list(ex.map(get, N))
print("missing", [n for n, p in zip(N, P) if p is None])
out = list(R["cube"])
tm = list(R["times"])
for n, p in zip(N, P):
    if p is None:
        g = out[-1]
    else:
        d = rasterio.open(p)
        off = 360 if d.bounds.left > 0 else 0
        w = from_bounds(B[0] + off, B[1], B[2] + off, B[3], d.transform).round_offsets().round_lengths()
        g = d.read(1, window=w)
        g = np.where(g < 0, 0, g)
    assert g.shape == out[0].shape
    out.append(g)
    tm.append(n.split("-")[1][:4])
np.savez_compressed(W + "work/rain2.npz", cube=np.array(out, "f4"), times=tm, t=R["t"])
c = np.array(out)
i = slice(c.shape[1] // 2 - 12, c.shape[1] // 2 + 12)
print(
    len(out),
    tm[-1],
    "late rain, mean near center",
    [(tm[k], round(float(c[k, i, i].mean()), 1)) for k in range(148, len(out), 4)],
)
