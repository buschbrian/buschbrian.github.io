"""One lidar tile, cropped to the block plus a margin, in block meters. x east of 326600, y north of 4127900, z above 1337."""
import sys, numpy as np, laspy
src, out, t = sys.argv[1:4]
M = 60
P = []
with laspy.open(f"{src}/{t}.copc.laz") as f:
    for c in f.chunk_iterator(8_000_000):
        x = np.asarray(c.x) - 326600; y = np.asarray(c.y) - 4127900
        cl = np.asarray(c.classification)
        k = (x > -M) & (x < 1600 + M) & (y > -M) & (y < 3000 + M) & (cl != 7) & (cl != 18)
        P.append((np.c_[x[k], y[k], np.asarray(c.z)[k] - 1337].astype("f4"), cl[k].astype("u1"), np.asarray(c.return_number)[k].astype("u1"),
                  np.asarray(c.number_of_returns)[k].astype("u1"), np.asarray(getattr(c, "scan_angle_rank", getattr(c, "scan_angle", None)))[k].astype("f4"),
                  np.asarray(c.gps_time)[k], np.asarray(c.intensity)[k].astype("u2"), np.asarray(c.point_source_id)[k].astype("u2"), np.asarray(c.overlap)[k].astype("u1") if hasattr(c,"overlap") else np.zeros(k.sum(),"u1")))
A = [np.concatenate(a) for a in zip(*P)]
for n, a in zip(("xyz", "cls", "rn", "nr", "ang", "gps", "int", "src", "ovl"), A): np.save(f"{out}/{t}_{n}.npy", a)
print(t, len(A[0]), "classes", dict(zip(*[v.tolist() for v in np.unique(A[1], return_counts=True)])), "lines", np.unique(A[7]).tolist(), "angle", A[4].min(), A[4].max(), "ovl", A[8].mean().round(2), "gps", A[5].min(), A[5].max(), flush=True)
