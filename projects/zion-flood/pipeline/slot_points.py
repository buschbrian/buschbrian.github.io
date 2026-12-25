# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy", "laspy[lazrs]", "pyproj"]
# ///
"""Raw laser returns near each Narrows section, as offset across, distance along and height above low water."""
import os, glob
from pathlib import Path
import laspy, numpy as np
from laspy.copc import Bounds, CopcReader

ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
s = np.load(ROOT / "work/river_line.npz")
km, xy, n, bed = s["km"], s["xy"], s["n"], s["bed"]
ids = np.nonzero((km > -0.3) & (km < 14.2))[0]
ALONG, ACROSS, TOP = 6.0, 60.0, 45.0
got = {i: [] for i in ids}
for f in sorted(glob.glob(str(ROOT / "source/lidar/ql*/*.laz"))):
    with CopcReader.open(f) as r:
        h = r.header
        if f == sorted(glob.glob(str(ROOT / "source/lidar/ql*/*.laz")))[0]:
            crs = h.parse_crs()
            print("crs", crs.name if crs else None, "| units", [a.unit_name for a in crs.axis_info] if crs else None)
        for i in ids:
            x, y = xy[i]
            R = 61.0
            if x + R < h.mins[0] or x - R > h.maxs[0] or y + R < h.mins[1] or y - R > h.maxs[1]:
                continue
            p = r.query(Bounds(mins=np.array([x - R, y - R]), maxs=np.array([x + R, y + R])))
            if not len(p):
                continue
            dx, dy, z = np.asarray(p.x) - x, np.asarray(p.y) - y, np.asarray(p.z) - bed[i]
            o, a = dx * n[i, 0] + dy * n[i, 1], dx * n[i, 1] - dy * n[i, 0]
            c = np.asarray(p.classification)
            k = (np.abs(a) <= ALONG) & (np.abs(o) <= ACROSS) & (z > -4) & (z < TOP) & (c != 7) & (c != 18)
            nr = np.asarray(p.number_of_returns)
            got[i].append(np.c_[o[k], a[k], z[k], c[k], nr[k]].astype(np.float32))
    print(Path(f).name[23:50], flush=True)
P = [np.concatenate(got[i]) if got[i] else np.zeros((0, 5), np.float32) for i in ids]
at = np.r_[0, np.cumsum([len(p) for p in P])]
np.savez_compressed(ROOT / "work/slot_points.npz", ids=ids, bed=bed, at=at, p=np.concatenate(P))
print("sections", len(ids), "points", at[-1], "median per section", np.median(np.diff(at)), "empty", (np.diff(at) == 0).sum())
