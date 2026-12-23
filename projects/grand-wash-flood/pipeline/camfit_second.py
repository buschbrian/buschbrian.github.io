# Solve a second photo from rocks it shares with the first one.
from paths import W
import sys
from ray import *
import cv2

j = json.load(open(W + "work/cam_NP01.json"))
c = j["cam"]
A = cv2.imread(W + "source/photos/Capitol_Reef_NP01.jpg")
B = cv2.imread(sys.argv[1])
h1, w1 = A.shape[:2]
D = cast(H, *c[:3], *c[3:6], c[6], w1, h1)
print("photo 1", A.shape, "photo 2", B.shape)


def world(u, v, d, c, w, h):
    x, y, e, yaw, pit, rol, f = c
    a = (u - w / 2) / (f * h)
    b = (h / 2 - v) / (f * h)
    cr, sr = np.cos(rol), np.sin(rol)
    rt = a * cr + b * sr
    up = -a * sr + b * cr
    fw = np.cos(pit) - up * np.sin(pit)
    dz = np.sin(pit) + up * np.cos(pit)
    n = np.sqrt(rt**2 + fw**2 + dz**2)
    return np.stack(
        [
            x + (fw * np.sin(yaw) + rt * np.cos(yaw)) / n * d,
            y + (fw * np.cos(yaw) - rt * np.sin(yaw)) / n * d,
            e + dz / n * d,
        ],
        -1,
    )


s = cv2.SIFT_create(20000, contrastThreshold=0.015)
ka, da = s.detectAndCompute(cv2.cvtColor(A, 6), None)
kb, db = s.detectAndCompute(cv2.cvtColor(B, 6), None)
m = [a for a, b in cv2.BFMatcher().knnMatch(da, db, k=2) if a.distance < 0.78 * b.distance]
pa = np.array([ka[q.queryIdx].pt for q in m])
pb = np.array([kb[q.trainIdx].pt for q in m])
d = D[pa[:, 1].astype(int).clip(0, h1 - 1), pa[:, 0].astype(int).clip(0, w1 - 1)]
ok = np.isfinite(d) & (pa[:, 1] < h1 * 0.72)
X = world(pa[ok, 0], pa[ok, 1], d[ok], c, w1, h1)
pb = pb[ok]
h2, w2 = B.shape[:2]
print("matches", len(m), "usable", ok.sum())
best = None
for f in np.arange(0.75, 1.45, 0.025):
    K = np.array([[f * h2, 0, w2 / 2], [0, f * h2, h2 / 2], [0, 0, 1.0]])
    r = cv2.solvePnPRansac(X, pb, K, None, iterationsCount=6000, reprojectionError=9, flags=cv2.SOLVEPNP_EPNP)
    if r[0] and r[3] is not None and (best is None or len(r[3]) > best[0]):
        best = (len(r[3]), f, r[1], r[2], r[3].ravel())
n, f, rv, tv, inl = best
K = np.array([[f * h2, 0, w2 / 2], [0, f * h2, h2 / 2], [0, 0, 1.0]])
rv, tv = cv2.solvePnPRefineLM(X[inl], pb[inl], K, None, rv, tv)
R = cv2.Rodrigues(rv)[0]
C = (-R.T @ tv).ravel()
fw = R[2]
yaw = np.arctan2(fw[0], fw[1])
pit = np.arcsin(fw[2])
rt0 = np.array([np.cos(yaw), -np.sin(yaw), 0])
up0 = np.cross(rt0, fw)
rol = np.arctan2(R[0] @ up0, R[0] @ rt0)
im2, vs, _ = skyline(sys.argv[1])
sw, sh = im2.size
cols = np.arange(4, sw - 4, 4)
k = h2 / sh


def res(q):
    u, v, dd = proj(X[inl], q, w2, h2)
    hf = np.arctan(0.5 * sw / sh / q[6]) + 0.12
    a, b, _ = proj(horizon(top, q[0], q[1], q[2], q[3] - hf, q[3] + hf, 400), q, sw, sh)
    o = np.argsort(a)
    pv = np.interp(cols, a[o], b[o])
    t = vs[cols]
    r = np.where(t < 0, np.clip(pv, 0, 60) * 0.6, np.clip(pv - t, -60, 60))
    g = H[int(np.clip(q[1], -290, 890)) + 300, int(np.clip(q[0], -295, 1300)) + 300]
    return np.concatenate([u - pb[inl, 0], v - pb[inl, 1], r * k * 0.8, [(q[2] - g - 1.65) * 30]])


Q = [
    least_squares(res, s, diff_step=1e-3, x_scale=[5, 5, 2, 0.1, 0.1, 0.05, 0.1], loss="soft_l1", f_scale=3)
    for s in (
        [*C, yaw, pit, -rol, f],
        [*C, yaw, pit, rol, f],
        [-110, 140, 22, 1.55, 0.17, 0, 1.3],
        [-80, 145, 23, 1.58, 0.18, 0, 1.1],
    )
]
print([round(q.cost) for q in Q], [np.round(q.x, 2).tolist() for q in Q])
q = min(Q, key=lambda a: a.cost)
g = H[int(q.x[1]) + 300, int(q.x[0]) + 300]
print(
    "inliers",
    n,
    "miss px median",
    round(float(np.median(np.abs(q.fun[: 2 * len(inl)]))), 2),
    "of",
    h2,
    "skyline miss of 840",
    round(float(np.median(np.abs(q.fun[2 * len(inl) : -1])) / k / 0.8), 2),
    "cam",
    np.round(q.x, 3),
    "eye above ground",
    round(float(q.x[2] - g), 2),
)
w = int(w2 * 840 / h2)
json.dump({"cam": [float(k) for k in q.x], "size": (w, 840)}, open(W + "work/cam_NP11.json", "w"))
