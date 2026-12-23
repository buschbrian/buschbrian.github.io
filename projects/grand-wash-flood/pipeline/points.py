# Cut the raw lidar points around the narrows.
from paths import W
import laspy, numpy as np

B = (482000, 4235800, 482620, 4236480)
P = []
for k in ("8235", "8236"):
    l = laspy.read(W + f"source/laz/{k}.laz")
    print(k, len(l.points), l.header.point_format.id, list(l.point_format.dimension_names)[:20])
    x, y, z = np.asarray(l.x), np.asarray(l.y), np.asarray(l.z)
    m = (x > B[0]) & (x < B[2]) & (y > B[1]) & (y < B[3])
    P.append(
        np.stack(
            [
                x[m] - B[0],
                y[m] - B[1],
                z[m] - 1600,
                np.asarray(l.classification)[m],
                np.asarray(l.intensity)[m],
                np.asarray(l.return_number)[m],
                np.asarray(l.number_of_returns)[m],
            ],
            1,
        ).astype("f4")
    )
P = np.concatenate(P)
np.save(W + "work/points.npy", P)
print(P.shape, "per m2", len(P) / ((B[2] - B[0]) * (B[3] - B[1])))
print("classes", dict(zip(*np.unique(P[:, 3], return_counts=True))))
print("int", np.percentile(P[:, 4], [1, 50, 99]))
