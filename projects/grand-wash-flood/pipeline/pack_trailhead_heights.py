# 1 m ground heights for placing things and for water depth in the trailhead scene.
from paths import W, O
import numpy as np, gzip

D = np.load(W + "work/dem1.npz")
X0, Y1 = int(D["x0"]) - 481000, int(D["y1"]) - 4235000
R = (-260, 440, -230, 400)
z = D["z"][Y1 - R[3] : Y1 - R[2], R[0] - X0 : R[1] - X0] - 1600
q = (z * 100).round().astype("<i4")
d = q.copy()
d[:, 1:] = q[:, 1:] - q[:, :-1]
assert abs(d[:, 1:]).max() < 32767
open(O + "lot_z.bin.gz", "wb").write(
    gzip.compress(q[:, 0].astype("<i4").tobytes() + d[:, 1:].astype("<i2").tobytes(), 9, mtime=0)
)
print(z.shape)
