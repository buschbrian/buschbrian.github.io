# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy","pyproj"]
# ///
"""Fit the 2024 map to the ground from six corners of Utah, then recover the camera that drew it. Writes 3d/data/paper.json."""
import json, os
from pathlib import Path
import numpy as np
from pyproj import Transformer

OUT = Path(os.environ["MULE_DEER"]) / "3d/data/paper.json"
CX, CY, W, H = 353_900, 4_126_900, 1545, 2000
CORNERS = [  # longitude, latitude, then the pixel on the 2024 map
    (-114.0417, 41.9937, 478.7, 226), (-111.0467, 42.0016, 1040.7, 322.7), (-111.0467, 40.9979, 1000, 548.7),
    (-109.0502, 41.0007, 1407, 610.7), (-109.0452, 36.9991, 1306, 1728.3), (-114.0506, 37.0004, 79.3, 1479.7),
]
lon, lat, u, v = np.array(CORNERS).T
x, y = Transformer.from_crs(4326, 26912, always_xy=True).transform(lon, lat)
ground, page = np.c_[(x - CX) / 1000, -(y - CY) / 1000], np.c_[u, v]

rows, rhs = [], []
for (gx, gz), (pu, pv) in zip(ground / 300, page / H):
    rows += [[gx, gz, 1, 0, 0, 0, -pu * gx, -pu * gz], [0, 0, 0, gx, gz, 1, -pv * gx, -pv * gz]]
    rhs += [pu, pv]
p, *_ = np.linalg.lstsq(np.array(rows), np.array(rhs), rcond=None)
m = np.diag([H / W, 1, 1]) @ np.append(p, 1).reshape(3, 3) @ np.diag([1 / 300, 1 / 300, 1])
q = np.c_[ground, np.ones(6)] @ m.T
print("largest miss, pixels", round(float(np.hypot(*(q[:, :2] / q[:, 2:] * [W, H] - page).T).max()), 2))
inv = np.linalg.inv(m)
inv /= inv[2, 2]

a, b, t = (np.array([[W, 0, -W / 2], [0, H, -H / 2], [0, 0, 1]]) @ np.array([[float(f"{k:.9g}") for k in r] for r in m])).T
focal = np.sqrt(-(a[0] * b[0] + a[1] * b[1]) / (a[2] * b[2]))
a, b, t = (np.diag([1 / focal, 1 / focal, 1]) @ k for k in (a, b, t))
scale = 1 / np.sqrt(np.linalg.norm(a) * np.linalg.norm(b))
a, b, t = a * scale, b * scale, t * scale
if t[2] < 0:
    a, b, t = -a, -b, -t
a /= np.linalg.norm(a)
b -= a * (a @ b)
b /= np.linalg.norm(b)
r = np.c_[a, np.cross(b, a), b]
eye = -r.T @ t
c = np.c_[r[0], -r[1], -r[2]]
turn = np.array([c[2, 1] - c[1, 2], c[0, 2] - c[2, 0], c[1, 0] - c[0, 1], 1 + np.trace(c)])
turn /= np.linalg.norm(turn)
print("camera, km above the ground", round(float(eye[1])))
json.dump(dict(m=[float(f"{k:.9g}") for k in m.ravel()], inv=[float(f"{k:.9g}") for k in inv.ravel()], w=W, h=H,
               cam=dict(p=[round(float(k), 4) for k in eye], q=[round(float(k), 7) for k in turn], tan=round(1000 / focal, 6))), open(OUT, "w"))
